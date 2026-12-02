"""Exercise real rclone encryption locally; no cloud credentials or live data."""
import datetime as dt
from contextlib import closing
import fcntl
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import time
import unittest
from unittest import mock
import offsite as O


@unittest.skipUnless(shutil.which('rclone'), 'rclone is required for encrypted round-trip checks')
class OffsiteTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='pixel-crypt-test-')
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.snapshots = self.root / 'snapshots'
        self.snapshots.mkdir(mode=0o700)
        (self.snapshots / '.backup.lock').touch(mode=0o600)
        self.state = self.root / 'state'
        self.state.mkdir(mode=0o700)
        self.config = self.state / 'rclone.conf'
        password = subprocess.run(['rclone', 'obscure', 'synthetic-only-recovery-key'], check=True, capture_output=True, text=True).stdout.strip()
        self.config.write_text('[test-crypt]\ntype = crypt\nremote = ' + str(self.root / 'ciphertext') + '\npassword = ' + password + '\n')
        self.config.chmod(0o600)
        self.remote = 'test-crypt:pixel-art'
        self.runner = O.Rclone(self.config)
        self.latest = self.snapshots / O.now().strftime('%Y%m%dT%H%M%S.%fZ.sqlite')
        with closing(sqlite3.connect(self.latest)) as db:
            db.executescript('''
              PRAGMA foreign_keys=ON;
              CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,password_hash TEXT);
              CREATE TABLE rooms(id INTEGER PRIMARY KEY,owner_id INTEGER REFERENCES users(id),state_json TEXT,width INTEGER DEFAULT 16,height INTEGER DEFAULT 16,layers_json TEXT,animation_json TEXT,frames_count INTEGER DEFAULT 1);
              CREATE TABLE sessions(token_hash TEXT,user_id INTEGER REFERENCES users(id));
              CREATE TABLE invites(token_hash TEXT,room_id INTEGER REFERENCES rooms(id));
              INSERT INTO users VALUES(1,'synthetic_artist','synthetic-password-hash');
              INSERT INTO rooms(id,owner_id,state_json) VALUES(1,1,'["#abcdef",null]');
              INSERT INTO sessions VALUES('synthetic-session-hash',1);
              INSERT INTO invites VALUES('synthetic-invite-hash',1);
            ''')
            hidden = [{'id': 'base', 'name': 'Hidden artwork', 'visible': False, 'locked': True, 'state': ['#abcdef'] + [None] * 255, 'versions': [0] * 256}]
            db.execute('UPDATE rooms SET state_json=?,layers_json=?', (json.dumps([None] * 256), json.dumps(hidden)))
            frames = [{'id': 'base', 'name': 'First', 'duration': 125, 'layers': hidden}, {'id': '11111111-1111-4111-8111-111111111111', 'name': 'Secret sketch', 'duration': 240, 'layers': hidden}]
            db.execute('UPDATE rooms SET animation_json=?,frames_count=2', (json.dumps(frames),))
            db.execute('PRAGMA user_version=3')
            db.commit()
        self.original = O.digest(self.latest)

    def upload(self, runner=None):
        return O.upload(self.snapshots, self.state, self.config, self.remote, rclone=runner or self.runner, release=self.root / 'no-live-release.json')

    def seed_history(self):
        history = self.root / 'history'
        history.mkdir()
        for i in range(32):
            name = (O.now() - dt.timedelta(hours=i + 1)).strftime('%Y%m%dT%H%M%S.%fZ.sqlite')
            shutil.copyfile(self.latest, history / name)
        (history / 'keep.txt').write_text('Unmanaged objects must survive retention')
        self.runner('copy', history, self.remote + '/snapshots')

    def listing(self):
        return json.loads(self.runner('lsjson', self.remote + '/snapshots', '--files-only', '--max-depth', '1'))

    def test_encrypted_round_trip_retention_and_restore_revocation(self):
        self.seed_history()
        unrelated = self.root / 'unrelated.txt'
        unrelated.write_text('Another project must survive')
        self.runner('copyto', unrelated, 'test-crypt:another-project/keep.txt')
        inspect = O.inspect_database
        rehearsals = []
        def verify(file, rehearse=False):
            result = inspect(file, rehearse)
            if rehearse:
                with closing(sqlite3.connect(file)) as db:
                    rehearsals.append((db.execute('SELECT count(*) FROM sessions').fetchone()[0], db.execute('SELECT count(*) FROM invites').fetchone()[0]))
                    hidden = json.loads(db.execute('SELECT layers_json FROM rooms').fetchone()[0])
                    self.assertFalse(hidden[0]['visible'])
                    self.assertEqual(hidden[0]['state'][0], '#abcdef')
                    frames = json.loads(db.execute('SELECT animation_json FROM rooms').fetchone()[0])
                    self.assertEqual(len(frames), 2)
                    self.assertEqual(frames[1]['duration'], 240)
                    self.assertEqual(frames[1]['layers'][0]['state'][0], '#abcdef')
                    self.assertFalse(frames[1]['layers'][0]['visible'])
                    self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 3)
            return result
        with mock.patch.object(O, 'inspect_database', side_effect=verify), mock.patch.dict(os.environ, {'RCLONE_CRYPT_NO_DATA_ENCRYPTION': 'true'}):
            status = self.upload()
        self.assertEqual(status['retained'], 30)
        self.assertEqual(status['records'], {'users': 1, 'rooms': 1})
        self.assertEqual(rehearsals, [(0, 0)])
        self.assertEqual(O.digest(self.latest), self.original)
        self.assertEqual(len([e for e in self.listing() if O.SNAPSHOT.fullmatch(e['Path'])]), 30)
        self.assertEqual(self.runner('cat', self.remote + '/snapshots/keep.txt'), 'Unmanaged objects must survive retention')
        self.assertEqual(self.runner('cat', 'test-crypt:another-project/keep.txt'), 'Another project must survive')
        metadata = json.loads(self.runner('cat', self.remote + '/metadata/latest.json'))
        self.assertEqual(metadata['sha256'], self.original)
        self.assertEqual((self.state / 'last-success.json').stat().st_mode & 0o777, 0o600)
        # Provider timestamps can differ without changing any encrypted bytes.
        for file in (self.root / 'ciphertext').rglob('*'):
            if file.is_file():
                os.utime(file, (0, 0))
        retried = self.upload()
        self.assertEqual(retried['snapshot'], status['snapshot'])
        self.assertEqual(retried['retained'], 30)
        for file in (self.root / 'ciphertext').rglob('*'):
            if file.is_file():
                self.assertEqual(file.read_bytes()[:8], b'RCLONE\x00\x00')
                self.assertNotIn('.sqlite', file.name)
        O.check(self.state)

    def test_corrupt_download_never_prunes_or_replaces_success(self):
        self.seed_history()
        success = self.state / 'last-success.json'
        success.write_text('previous verified success')
        calls = []
        def corrupt(*arguments):
            calls.append(arguments[0])
            result = self.runner(*arguments)
            if arguments[0] == 'copyto':
                Path(arguments[2]).write_bytes(b'damaged download')
            return result
        with self.assertRaisesRegex(RuntimeError, 'differs'):
            self.upload(corrupt)
        self.assertNotIn('deletefile', calls)
        self.assertEqual(success.read_text(), 'previous verified success')
        self.assertEqual(len([e for e in self.listing() if O.SNAPSHOT.fullmatch(e['Path'])]), 33)
        self.assertEqual(O.digest(self.latest), self.original)

    def test_network_failure_keeps_previous_success_and_local_snapshot(self):
        success = self.state / 'last-success.json'
        success.write_text('previous verified success')
        def fail(*arguments):
            self.assertEqual(arguments[0], 'copy')
            raise RuntimeError('simulated unavailable provider')
        with self.assertRaisesRegex(RuntimeError, 'unavailable'):
            self.upload(fail)
        self.assertEqual(success.read_text(), 'previous verified success')
        self.assertEqual(O.digest(self.latest), self.original)
        self.assertEqual(list(self.state.glob('verify-*')), [])

    def test_same_size_cloud_corruption_is_detected_before_retention(self):
        self.upload()
        success = (self.state / 'last-success.json').read_text()
        encoded = self.runner('backend', 'encode', 'test-crypt:', 'pixel-art/snapshots/' + self.latest.name).strip()
        ciphertext = self.root / 'ciphertext' / encoded
        data = bytearray(ciphertext.read_bytes())
        data[40] ^= 1
        ciphertext.write_bytes(data)
        calls = []
        def record(*arguments):
            calls.append(arguments[0])
            return self.runner(*arguments)
        with self.assertRaisesRegex(RuntimeError, 'cryptcheck'):
            self.upload(record)
        self.assertNotIn('deletefile', calls)
        self.assertNotIn('copyto', calls)
        self.assertEqual((self.state / 'last-success.json').read_text(), success)
        self.assertEqual(O.digest(self.latest), self.original)

    def test_plaintext_destinations_unsafe_roots_and_public_credentials_rejected(self):
        for remote in ('test-crypt:', 'test-crypt:../pixel-art', 'test-crypt:pixel-art/../other', '/tmp/plaintext'):
            with self.assertRaises(ValueError):
                O.encrypted_config(self.config, remote)
        original = self.config.read_text()
        for setting in ('no_data_encryption = true', 'filename_encryption = off', 'directory_name_encryption = false'):
            self.config.write_text(original + setting + '\n')
            with self.assertRaises(ValueError):
                O.encrypted_config(self.config, self.remote)
        self.config.write_text(original.replace('type = crypt', 'type = local'))
        with self.assertRaises(ValueError):
            O.encrypted_config(self.config, self.remote)
        self.config.write_text(original)
        self.config.chmod(0o644)
        with self.assertRaises(ValueError):
            O.encrypted_config(self.config, self.remote)

    def test_stale_snapshot_and_stale_verification_fail_closed(self):
        stale = (O.now() - dt.timedelta(days=2)).strftime('%Y%m%dT%H%M%S.%fZ.sqlite')
        self.latest.rename(self.snapshots / stale)
        with self.assertRaisesRegex(RuntimeError, '36 hours'):
            self.upload(lambda *args: self.fail('Stale data must not start network operations'))
        status = {'verifiedAt': O.now().isoformat(), 'snapshot': stale, 'restoreRehearsed': True}
        success = self.state / 'last-success.json'
        success.write_text(json.dumps(status))
        with self.assertRaisesRegex(RuntimeError, '36 hours'):
            O.check(self.state)
        status['snapshot'] = self.latest.name
        status['verifiedAt'] = (O.now() - dt.timedelta(days=2)).isoformat()
        success.write_text(json.dumps(status))
        with self.assertRaisesRegex(RuntimeError, '36 hours'):
            O.check(self.state)

    def test_local_rotation_waits_for_staging_lock(self):
        with (self.snapshots / '.backup.lock').open('rb') as lock:
            fcntl.flock(lock, fcntl.LOCK_SH)
            process = subprocess.Popen(['python3', '-B', str(Path(__file__).with_name('backup.py')), '--source', str(self.latest), '--destination', str(self.snapshots)], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            try:
                time.sleep(0.2)
                self.assertIsNone(process.poll(), 'Snapshot rotation must wait for readers')
                fcntl.flock(lock, fcntl.LOCK_UN)
                _, error = process.communicate(timeout=10)
                self.assertEqual(process.returncode, 0, error.decode())
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait()
                process.stderr.close()
        self.assertEqual(len(list(self.snapshots.glob('*.sqlite'))), 2)


if __name__ == '__main__':
    unittest.main()
