"""Consistent local backup. Run as root; never copies a live SQLite file directly."""
import argparse
import datetime
import fcntl
from contextlib import closing
import os
from pathlib import Path
import sqlite3

parser = argparse.ArgumentParser()
parser.add_argument('--source', default='/var/lib/pixel-art/database.sqlite')
parser.add_argument('--destination', default='/srv/backups/pixelart/snapshots')
args = parser.parse_args()
os.umask(0o077)
directory = Path(args.destination)
directory.mkdir(parents=True, exist_ok=True, mode=0o700)
lock = (directory / '.backup.lock').open('a')
fcntl.flock(lock, fcntl.LOCK_EX)
name = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
temporary = directory / (name + '.partial')
final = directory / (name + '.sqlite')
try:
    with closing(sqlite3.connect(Path(args.source).resolve().as_uri() + '?mode=ro', uri=True)) as source:
        with closing(sqlite3.connect(temporary)) as target:
            source.backup(target)
            if target.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Backup integrity check failed')
    os.chmod(temporary, 0o600)
    os.replace(temporary, final)
    for old in sorted(directory.glob('*.sqlite'), reverse=True)[14:]:
        old.unlink()
    print('Pixel Art backup verified; up to 14 snapshots retained')
finally:
    temporary.unlink(missing_ok=True)
    lock.close()
