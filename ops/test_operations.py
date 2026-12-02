"""Black-box recovery checks against temporary data and a spare Unix socket."""
from pathlib import Path
import http.client
import json
import os
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import unittest
from release_policy import assert_compatible, protected_signature, own_database_files

REPO = Path(__file__).resolve().parents[1]

class RecoveryTests(unittest.TestCase):
    def test_sqlite_permissions_cover_sidecars_and_refuse_symbolic_links(self):
        with tempfile.TemporaryDirectory(prefix='pixel-wal-owner-') as name:
            database = Path(name) / 'data.sqlite'
            for suffix in ('', '-wal', '-shm'):
                Path(str(database) + suffix).write_bytes(b'synthetic')
            own_database_files(database, os.getuid(), os.getgid())
            for suffix in ('', '-wal', '-shm'):
                self.assertEqual(Path(str(database) + suffix).stat().st_mode & 0o777, 0o600)
            target = Path(name) / 'unrelated'
            target.write_bytes(b'protected')
            target.chmod(0o640)
            sidecar = Path(str(database) + '-wal')
            sidecar.unlink()
            sidecar.symlink_to(target)
            with self.assertRaises(OSError):
                own_database_files(database, os.getuid(), os.getgid())
            self.assertEqual(target.stat().st_mode & 0o777, 0o640)
            self.assertEqual(target.read_bytes(), b'protected')

    def test_release_policy_refuses_database_downgrades(self):
        with tempfile.TemporaryDirectory(prefix='pixel-schema-policy-') as name:
            directory = Path(name)
            database, manifest = directory / 'schema.sqlite', directory / 'release.json'
            with sqlite3.connect(database) as db:
                db.execute('PRAGMA user_version=2')
            manifest.write_text(json.dumps({'schema': 1}))
            with self.assertRaisesRegex(RuntimeError, 'downgrade'):
                assert_compatible(manifest, database)
            manifest.write_text(json.dumps({'schema': 2}))
            assert_compatible(manifest, database)
            manifest.write_text(json.dumps({'schema': True}))
            with self.assertRaises(RuntimeError):
                assert_compatible(manifest, database)

    def test_protected_signature_covers_room_permissions_and_hidden_pixels(self):
        with tempfile.TemporaryDirectory(prefix='pixel-protected-') as name:
            database = Path(name) / 'data.sqlite'
            with sqlite3.connect(database) as db:
                db.executescript("CREATE TABLE users(id INTEGER,username TEXT,password_hash TEXT); CREATE TABLE rooms(id INTEGER,visibility TEXT,state_json TEXT,layers_json TEXT); INSERT INTO users VALUES(1,'synthetic','protected hash'); INSERT INTO rooms VALUES(1,'private','[null]','hidden layer pixels');")
            before = protected_signature(database)
            with sqlite3.connect(database) as db:
                db.execute('ALTER TABLE rooms ADD COLUMN new_setting INTEGER DEFAULT 0')
            self.assertEqual(protected_signature(database, before['columns']), before)
            with sqlite3.connect(database) as db:
                db.execute("UPDATE rooms SET visibility='public'")
            self.assertNotEqual(protected_signature(database, before['columns']), before)

    def test_schema_migration_preserves_legacy_rows_and_refuses_future_data(self):
        with tempfile.TemporaryDirectory(prefix='pixel-layer-migration-') as name:
            database = Path(name) / 'legacy.sqlite'
            with sqlite3.connect(database) as db:
                db.executescript("CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,password_hash TEXT,created_at TEXT); CREATE TABLE rooms(id INTEGER PRIMARY KEY,name TEXT,owner_id INTEGER,width INTEGER,height INTEGER,state_json TEXT,visibility TEXT,created_at TEXT); INSERT INTO users VALUES(1,'Legacy','synthetic hash','2026-01-01');")
                grid = json.dumps([['#ABCDEF'] * 16 for _ in range(16)])
                db.execute('INSERT INTO rooms VALUES(1,?,1,16,16,?,?,?)', ('Kept', grid, 'private', '2026-01-01'))
            before = protected_signature(database)
            runtime = os.environ.get('PIXEL_NODE', shutil.which('node'))
            command = [runtime, '-e', 'const {openDatabase}=require(process.argv[1]);openDatabase(process.argv[2]).close()', str(REPO / 'backend/storage.js'), str(database)]
            subprocess.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            self.assertEqual(protected_signature(database, before['columns']), before)
            with sqlite3.connect(database) as db:
                self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], 3)
                self.assertIsNone(db.execute('SELECT layers_json FROM rooms').fetchone()[0])
                db.execute('PRAGMA user_version=4')
            self.assertNotEqual(subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE).returncode, 0)
            self.assertEqual(protected_signature(database, before['columns']), before)

    def test_socket_setting_cannot_replace_a_regular_file(self):
        with tempfile.TemporaryDirectory(prefix='pixel-socket-guard-') as name:
            directory = Path(name)
            protected = directory / 'keep.txt'
            protected.write_text('synthetic data must survive')
            runtime = os.environ.get('PIXEL_NODE', shutil.which('node'))
            env = dict(os.environ, NODE_ENV='production', PUBLIC_ORIGIN='https://pixel.test', SOCKET_PATH=str(protected), DATABASE_PATH=str(directory / 'test.sqlite'))
            result = subprocess.run([runtime, str(REPO / 'backend/server.js')], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=10)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(protected.read_text(), 'synthetic data must survive')

    def test_backup_copies_committed_wal_and_retains_fourteen(self):
        with tempfile.TemporaryDirectory(prefix='pixel-backup-test-') as name:
            directory = Path(name)
            database = directory / 'source.sqlite'
            snapshots = directory / 'snapshots'
            with sqlite3.connect(database) as source:
                source.execute('PRAGMA journal_mode=WAL')
                source.execute('CREATE TABLE sample(value TEXT)')
                source.execute('INSERT INTO sample VALUES(?)', ('synthetic committed data',))
                source.commit()
                for _ in range(16):
                    subprocess.run(['python3', '-B', str(REPO / 'ops/backup.py'), '--source', str(database), '--destination', str(snapshots)], check=True, stdout=subprocess.DEVNULL)
                copies = sorted(snapshots.glob('*.sqlite'))
                self.assertEqual(len(copies), 14)
                with sqlite3.connect(copies[-1]) as restored:
                    self.assertEqual(restored.execute('SELECT value FROM sample').fetchone()[0], 'synthetic committed data')
                    self.assertEqual(restored.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
                self.assertEqual(copies[-1].stat().st_mode & 0o777, 0o600)
                self.assertEqual(list(snapshots.glob('*.partial')), [])

    def test_cli_starts_private_socket_and_stops_cleanly(self):
        with tempfile.TemporaryDirectory(prefix='pixel-unix-test-') as name:
            directory = Path(name)
            sock = directory / 'server.sock'
            runtime = os.environ.get('PIXEL_NODE', shutil.which('node'))
            env = dict(os.environ, NODE_ENV='production', PUBLIC_ORIGIN='https://pixel.test', SOCKET_PATH=str(sock), DATABASE_PATH=str(directory / 'test.sqlite'))
            process = subprocess.Popen([runtime, str(REPO / 'backend/server.js')], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            try:
                for _ in range(100):
                    if sock.exists():
                        break
                    if process.poll() is not None:
                        self.fail('Isolated server did not start: ' + process.stderr.read().decode())
                    time.sleep(0.05)
                self.assertTrue(sock.exists())
                self.assertEqual(sock.stat().st_mode & 0o777, 0o660)
                connection = http.client.HTTPConnection('localhost')
                connection.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                connection.sock.connect(str(sock))
                connection.request('GET', '/api/health')
                response = connection.getresponse()
                self.assertEqual(response.status, 200)
                self.assertEqual(json.loads(response.read())['status'], 'ok')
                connection.close()
            finally:
                process.terminate()
                process.wait(timeout=12)
                process.stderr.close()
            self.assertEqual(process.returncode, 0)

if __name__ == '__main__':
    unittest.main()
