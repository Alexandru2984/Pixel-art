"""Import only the existing Drive/crypt remotes into private service credentials."""
import argparse
import configparser
import os
from pathlib import Path
from offsite import STATE, REMOTE, encrypted_config

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source-config', type=Path, default=Path('/home/micu/.config/rclone/rclone.conf'))
parser.add_argument('--refresh-auth', action='store_true', help='Refresh Drive authorization while preserving the existing encryption parameters')
args = parser.parse_args()
if os.geteuid() != 0:
    raise SystemExit('Run credential setup with sudo')
os.umask(0o077)
source = encrypted_config(args.source_config, REMOTE)
crypt_name = REMOTE.split(':', 1)[0]
drive_name = source[crypt_name]['remote'].split(':', 1)[0]
if source[drive_name].get('type') != 'drive':
    raise SystemExit('The configured encrypted remote must wrap Google Drive')
STATE.mkdir(parents=True, mode=0o700, exist_ok=True)
if STATE.is_symlink() or STATE.stat().st_mode & 0o077 or STATE.stat().st_uid != 0:
    raise SystemExit('Service state directory must be private')
destination = STATE / 'rclone.conf'
selected = configparser.ConfigParser(interpolation=None)
for name in (drive_name, crypt_name):
    selected[name] = dict(source[name])
if destination.exists():
    existing = encrypted_config(destination, REMOTE)
    if dict(existing[crypt_name]) != dict(source[crypt_name]):
        raise SystemExit('Encryption parameters differ; refusing to replace recovery keys')
    if not args.refresh_auth:
        print('Existing private offsite credentials preserved')
        raise SystemExit(0)
pending = STATE / 'rclone.pending'
with pending.open('w') as stream:
    selected.write(stream)
pending.chmod(0o600)
os.replace(pending, destination)
print('Private Drive/crypt credentials installed; other remotes excluded')
