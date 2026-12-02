"""Publish only Pixel Art; call as root with the prepared full commit SHA."""
from pathlib import Path
import ipaddress
import json
import os
import pwd
import re
import shutil
import sqlite3
import subprocess
import sys
import time
from release_policy import assert_compatible, protected_signature, own_database_files

assert os.geteuid() == 0, 'Run deployment with sudo'
assert len(sys.argv) == 2 and re.fullmatch('[a-f0-9]{40}', sys.argv[1]), 'Supply the prepared full commit SHA'
revision = sys.argv[1]
repo = Path(__file__).resolve().parents[1]
stage = repo / '.releases' / revision
assert stage.resolve().parent == (repo / '.releases').resolve()
assert json.loads((stage / 'release.json').read_text())['commit'] == revision
base = Path('/opt/pixel-art')
release = base / 'releases' / revision
state = Path('/var/lib/pixel-art')
backups = Path('/srv/backups/pixelart')
service = 'pixelart-canary.service'
vhost = Path('/etc/nginx/sites-available/pixelart.micutu.com-canary')
enabled = Path('/etc/nginx/sites-enabled/pixelart.micutu.com-canary')
vhost = enabled.resolve() if enabled.exists() else vhost
guard = Path('/etc/nginx/conf.d/pixel-art-origin.conf')

def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)

def connected():
    result = run('ss', '-Htn', 'state', 'established', '( sport = :3000 )', capture_output=True, text=True)
    return bool(result.stdout.strip())

base.mkdir(parents=True, exist_ok=True)
backups.mkdir(parents=True, exist_ok=True, mode=0o700)
try:
    account = pwd.getpwnam('pixelart')
except KeyError:
    run('useradd', '--system', '--user-group', '--home-dir', '/var/lib/pixel-art', '--no-create-home', '--shell', '/usr/sbin/nologin', 'pixelart')
    account = pwd.getpwnam('pixelart')
previous = base.joinpath('current').resolve() if base.joinpath('current').is_symlink() else None
old_database = state / 'database.sqlite' if (state / 'database.sqlite').exists() else repo / 'backend/database.sqlite'
assert_compatible(stage / 'release.json', old_database)
if previous is None:
    assert not connected(), 'Active legacy clients: postpone cutover'
    # The legacy implementation writes cached canvases every 30 seconds.
    for _ in range(31):
        assert not connected(), 'A legacy client connected: postpone cutover'
        time.sleep(1)


assert not release.exists(), 'This release is already installed'
release.parent.mkdir(parents=True, exist_ok=True)
shutil.copytree(stage, release)
for root, dirs, files in os.walk(release):
    os.chown(root, 0, 0)
    for name in files:
        file = Path(root) / name
        if not file.is_symlink():
            os.chown(file, 0, 0)
            file.chmod(file.stat().st_mode & ~0o022)

old_vhost = vhost.read_bytes()
old_unit = Path('/etc/systemd/system/' + service).read_bytes()
old_guard = guard.read_bytes() if guard.exists() else None
networks = re.findall(r'^\s*set_real_ip_from\s+([^;]+);', Path('/etc/nginx/conf.d/cloudflare-realip.conf').read_text(), re.M)
assert networks, 'Trusted proxy network list is unavailable'
trusted = [str(ipaddress.ip_network(n.strip(), strict=False)) for n in networks]
guard_text = "map $http_upgrade $pixel_art_connection_upgrade { default upgrade; '' close; }\nmap $upstream_http_content_type $pixel_art_html_cache_control { default $upstream_http_cache_control; ~*^text/html \"no-cache, no-transform\"; }\n" + 'geo $realip_remote_addr $pixel_art_origin_allowed {\n default 0;\n' + ''.join(' ' + n + ' 1;\n' for n in trusted) + '}\n'

run('systemctl', 'stop', service)
try:
    run('python3', str(repo / 'ops/backup.py'), '--source', str(old_database))
    before = protected_signature(old_database)
    state.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.chown(state, account.pw_uid, account.pw_gid)
    state.chmod(0o700)
    database = state / 'database.sqlite'
    if old_database != database:
        with sqlite3.connect(old_database.as_uri() + '?mode=ro', uri=True) as src:
            with sqlite3.connect(database) as dst:
                src.backup(dst)
    own_database_files(database, account.pw_uid, account.pw_gid)
    # Migrate and verify while the service is stopped, before public clients can reconnect.
    run('runuser', '-u', 'pixelart', '--', '/opt/pixel-art/runtime/node-v24.23.0-linux-x64/bin/node', '-e',
        'const {openDatabase}=require(process.argv[1]);openDatabase(process.argv[2]).close()', str(release / 'backend/storage.js'), str(database))
    assert protected_signature(database, before['columns']) == before, 'Migration changed existing account/artwork data'
    own_database_files(database, account.pw_uid, account.pw_gid)
    candidate = base / 'next'
    candidate.symlink_to(release)
    os.replace(candidate, base / 'current')
    shutil.copy2(release / 'ops/pixelart-canary.service', '/etc/systemd/system/' + service)
    guard.write_text(guard_text)
    vhost.write_bytes((release / 'ops/nginx.conf').read_bytes())
    run('nginx', '-t')
    run('systemctl', 'daemon-reload')
    run('systemctl', 'start', service)
    run('curl', '--unix-socket', '/run/pixel-art/server.sock', '--fail', '--silent', '--show-error', 'http://localhost/api/health')
    run('systemctl', 'reload', 'nginx')
    for name in ['pixel-art-backup.service','pixel-art-backup.timer','pixel-art-health.service','pixel-art-health.timer',
                 'pixel-art-offsite.service','pixel-art-offsite.timer','pixel-art-offsite-check.service','pixel-art-offsite-check.timer']:
        shutil.copy2(release / 'ops' / name, Path('/etc/systemd/system') / name)
    run('systemctl', 'daemon-reload')
    run('systemctl', 'enable', '--now', 'pixel-art-backup.timer', 'pixel-art-health.timer')
    if Path('/var/lib/pixel-art-offsite/rclone.conf').is_file():
        run('systemctl', 'enable', '--now', 'pixel-art-offsite.timer', 'pixel-art-offsite-check.timer')
    run('systemctl', 'start', 'pixel-art-backup.service', 'pixel-art-health.service')
    print('\nPublished ' + revision + '; existing users and rooms preserved')
except Exception:
    # Retain the current database for recovery; never restore over newer writes.
    subprocess.run(['systemctl', 'stop', service])
    vhost.write_bytes(old_vhost)
    if old_guard is None:
        guard.unlink(missing_ok=True)
    else:
        guard.write_bytes(old_guard)
    compatible_previous = False
    if previous is not None:
        try:
            assert_compatible(previous / 'release.json', state / 'database.sqlite')
            compatible_previous = True
        except Exception:
            print('Previous release cannot read this schema; Pixel Art remains stopped for recovery', file=sys.stderr)
    if compatible_previous:
        candidate = base / 'rollback'
        candidate.symlink_to(previous)
        os.replace(candidate, base / 'current')
        Path('/etc/systemd/system/' + service).write_bytes(old_unit)
        subprocess.run(['systemctl', 'daemon-reload'])
        subprocess.run(['systemctl', 'start', service])
    subprocess.run(['nginx', '-t'])
    subprocess.run(['systemctl', 'reload', 'nginx'])
    raise
