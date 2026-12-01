"""Wait for the private socket, then grant Nginx access without a shared group."""
import os
import stat
import subprocess
import time

socket = '/run/pixel-art/server.sock'
for _ in range(100):
    try:
        info = os.stat(socket, follow_symlinks=False)
        if stat.S_ISSOCK(info.st_mode) and info.st_uid == os.getuid():
            subprocess.run(['/usr/bin/setfacl', '-m', 'u:www-data:rw', socket], check=True)
            break
    except FileNotFoundError:
        pass
    time.sleep(0.1)
else:
    raise SystemExit('Pixel Art socket was not ready')
