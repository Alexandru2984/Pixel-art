"""Read-only schema compatibility and protected account/artwork verification."""
from contextlib import closing
import hashlib
import json
import os
import sqlite3
import stat


def own_database_files(database, uid, gid):
    """Return SQLite files to the service account after stopped-service checks.

    Read-only SQLite connections can create WAL sidecars. Do not follow links in
    a directory writable by the application account when operating as root.
    """
    for suffix in ('', '-wal', '-shm', '-journal'):
        path = str(database) + suffix
        try:
            descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        except FileNotFoundError:
            if not suffix:
                raise
            continue
        try:
            if not stat.S_ISREG(os.fstat(descriptor).st_mode):
                raise RuntimeError('SQLite path must be a regular file')
            os.fchown(descriptor, uid, gid)
            os.fchmod(descriptor, 0o600)
        finally:
            os.close(descriptor)


def assert_compatible(manifest, database):
    schema = json.loads(manifest.read_text()).get('schema')
    if type(schema) is not int or schema < 1:
        raise RuntimeError('Release schema declaration is invalid')
    with closing(sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        current = db.execute('PRAGMA user_version').fetchone()[0]
    if schema < current:
        raise RuntimeError('Release is older than the database schema; refusing a downgrade')


def protected_signature(database, columns=None):
    records, counts = {}, {}
    with closing(sqlite3.connect(database.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)] or db.execute('PRAGMA foreign_key_check').fetchone() is not None:
            raise RuntimeError('Database integrity or foreign-key checks failed')
        if columns is None:
            columns = {table: [r[1] for r in db.execute('PRAGMA table_info(' + table + ')')] for table in ('users', 'rooms')}
        for table in ('users', 'rooms'):
            names = ','.join('"' + name.replace('"', '""') + '"' for name in columns[table])
            records[table] = db.execute('SELECT ' + names + ' FROM ' + table + ' ORDER BY id').fetchall()
            counts[table] = len(records[table])
    return {'columns': columns, 'counts': counts, 'sha256': hashlib.sha256(json.dumps(records, sort_keys=True).encode()).hexdigest()}
