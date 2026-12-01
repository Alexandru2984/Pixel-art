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

REPO = Path(__file__).resolve().parents[1]

class RecoveryTests(unittest.TestCase):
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
