"""Encrypted, verified recovery points; never reads or restores the live database."""
import argparse
import configparser
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import tempfile

STATE = Path('/var/lib/pixel-art-offsite')
REMOTE = 'gdrive-vps-crypt:apps/pixel-art'
SNAPSHOT = re.compile(r'\d{8}T\d{6}\.\d{6}Z\.sqlite')
MAX_AGE = dt.timedelta(hours=36)


def now():
    return dt.datetime.now(dt.timezone.utc)


def timestamp(name):
    return dt.datetime.strptime(name, '%Y%m%dT%H%M%S.%fZ.sqlite').replace(tzinfo=dt.timezone.utc)


def fresh(value):
    if not -dt.timedelta(minutes=5) <= now() - value <= MAX_AGE:
        raise RuntimeError('Recovery point or verification is older than 36 hours, or in the future')


def encrypted_config(file, remote):
    if not re.fullmatch(r'[A-Za-z0-9_-]+:[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*', remote):
        raise ValueError('A dedicated remote subdirectory is required')
    if file.is_symlink() or not file.is_file() or file.stat().st_mode & 0o077:
        raise ValueError('Rclone credentials must be a private regular file')
    config = configparser.ConfigParser(interpolation=None)
    with file.open() as stream:
        config.read_file(stream)
    crypt = config[remote.split(':', 1)[0]]
    if (crypt.get('type') != 'crypt' or not crypt.get('password')
            or crypt.getboolean('no_data_encryption', fallback=False)
            or crypt.get('filename_encryption', 'standard') != 'standard'
            or not crypt.getboolean('directory_name_encryption', fallback=True)):
        raise ValueError('Content, filenames and directories must be encrypted')
    return config


def digest(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def inspect_database(file, rehearse=False):
    db = sqlite3.connect(file.resolve().as_uri() + ('?mode=rw' if rehearse else '?mode=ro'), uri=True)
    try:
        db.execute('PRAGMA trusted_schema=OFF')
        db.execute('PRAGMA foreign_keys=ON')
        if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)] or db.execute('PRAGMA foreign_key_check').fetchall():
            raise RuntimeError('Downloaded database failed integrity or foreign-key checks')
        counts = {table: db.execute('SELECT count(*) FROM ' + table).fetchone()[0] for table in ('users', 'rooms')}
        if rehearse:
            # This is the disposable downloaded copy, never the source snapshot.
            db.execute('DELETE FROM sessions')
            db.execute('DELETE FROM invites')
            db.commit()
            if db.execute('SELECT count(*) FROM sessions').fetchone()[0] or db.execute('SELECT count(*) FROM invites').fetchone()[0]:
                raise RuntimeError('Restore session revocation failed')
        return counts
    finally:
        db.close()


class Rclone:
    def __init__(self, config):
        self.config = config

    def __call__(self, *arguments):
        print('Pixel Art offsite: ' + str(arguments[0]), flush=True)
        result = subprocess.run([
            'rclone', '--config', str(self.config), '--log-level', 'ERROR', '--stats', '0',
            '--retries', '3', '--low-level-retries', '3', '--contimeout', '15s',
            '--timeout', '1m', '--transfers', '2', '--checkers', '2', '--buffer-size', '4M',
            *map(str, arguments),
        ], check=False, capture_output=True, text=True, timeout=600,
            env={k: v for k, v in os.environ.items() if not k.startswith('RCLONE_')})
        if result.returncode:
            # Never put provider responses or credentials into the service journal.
            raise RuntimeError('Rclone ' + str(arguments[0]) + ' failed, exit ' + str(result.returncode))
        return result.stdout


def upload(snapshots, state, config, remote=REMOTE, rclone=None, release=Path('/opt/pixel-art/current/release.json')):
    encrypted_config(config, remote)
    state.mkdir(parents=True, exist_ok=True, mode=0o700)
    if state.is_symlink() or state.stat().st_mode & 0o077 or state.stat().st_uid != os.geteuid():
        raise ValueError('Offsite state directory must be private')
    rclone = rclone or Rclone(config)
    with (state / 'upload.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with tempfile.TemporaryDirectory(prefix='verify-', dir=state) as work:
            work = Path(work)
            staged = work / 'snapshots'
            staged.mkdir(mode=0o700)
            # A local backup can rotate while networking runs; stage immutable copies first.
            with (snapshots / '.backup.lock').open('rb') as local_lock:
                fcntl.flock(local_lock, fcntl.LOCK_SH)
                files = sorted(p for p in snapshots.iterdir() if SNAPSHOT.fullmatch(p.name))
                if not files:
                    raise RuntimeError('No completed local snapshots')
                fresh(timestamp(files[-1].name))
                file = files[-1]
                if file.is_symlink() or not file.is_file():
                    raise ValueError('Snapshot must be a regular file')
                shutil.copy2(file, staged / file.name)
            latest = staged / files[-1].name
            counts = inspect_database(latest)
            sha256 = digest(latest)
            target = remote + '/snapshots'
            # Provider timestamps can drift; cryptcheck below validates every byte.
            rclone('copy', staged, target, '--immutable', '--size-only', '--no-update-modtime')
            rclone('cryptcheck', staged, target, '--one-way')
            downloaded = work / 'restored.sqlite'
            rclone('copyto', target + '/' + latest.name, downloaded, '--ignore-times')
            if digest(downloaded) != sha256:
                raise RuntimeError('Downloaded recovery point differs from the local snapshot')
            if inspect_database(downloaded, rehearse=True) != counts:
                raise RuntimeError('Restored account/artwork counts differ')
            entries = json.loads(rclone('lsjson', target, '--files-only', '--max-depth', '1'))
            names = [e['Path'] for e in entries if not e.get('IsDir') and SNAPSHOT.fullmatch(e['Path'])]
            if latest.name not in names or len(set(names)) != len(names) or len(names) > 500:
                raise RuntimeError('Unexpected recovery listing; refusing retention changes')
            # Retention is allowed only after upload, cryptcheck and a successful restore.
            obsolete = sorted(names, reverse=True)[30:]
            if latest.name in obsolete:
                raise RuntimeError('Refusing to delete the verified recovery point')
            for name in obsolete:
                rclone('deletefile', target + '/' + name, '--drive-use-trash=true')
            status = {
                'verifiedAt': now().isoformat(), 'snapshot': latest.name, 'sha256': sha256,
                'records': counts, 'remote': remote, 'retained': len(names) - len(obsolete),
                'restoreRehearsed': True,
            }
            if release.is_file():
                status['release'] = json.loads(release.read_text())
            metadata = work / 'metadata'
            metadata.mkdir(mode=0o700)
            (metadata / 'latest.json').write_text(json.dumps(status, sort_keys=True) + '\n')
            rclone('copyto', metadata / 'latest.json', remote + '/metadata/latest.json', '--ignore-times')
            rclone('cryptcheck', metadata, remote + '/metadata', '--one-way')
            pending = state / 'last-success.partial'
            pending.write_text(json.dumps(status, sort_keys=True) + '\n')
            pending.chmod(0o600)
            os.replace(pending, state / 'last-success.json')
            print('Pixel Art encrypted offsite backup and downloaded restore verified; ' + str(status['retained']) + ' recovery points retained')
            return status


def check(state):
    status = json.loads((state / 'last-success.json').read_text())
    fresh(dt.datetime.fromisoformat(status['verifiedAt']))
    if not SNAPSHOT.fullmatch(status['snapshot']) or not status.get('restoreRehearsed'):
        raise RuntimeError('No verified offsite recovery point')
    fresh(timestamp(status['snapshot']))
    print('Pixel Art offsite recovery point and verification are fresh')


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--snapshots', type=Path, default=Path('/srv/backups/pixelart/snapshots'))
    parser.add_argument('--state', type=Path, default=STATE)
    parser.add_argument('--config', type=Path, default=STATE / 'rclone.conf')
    parser.add_argument('--remote', default=REMOTE)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    try:
        if args.check:
            check(args.state)
        else:
            upload(args.snapshots, args.state, args.config, args.remote)
    except Exception as error:
        # Error class is useful for triage without leaking configuration/provider data.
        print('Pixel Art offsite verification failed: ' + type(error).__name__, flush=True)
        raise SystemExit(1)


if __name__ == '__main__':
    main()
