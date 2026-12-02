"""Prepare committed source without touching the currently served frontend."""
from pathlib import Path
import json
import os
import shutil
import subprocess

repo = Path(__file__).resolve().parents[1]
runtime = Path('/opt/pixel-art/runtime/node-v24.23.0-linux-x64/bin')
env = dict(os.environ, PATH=str(runtime) + os.pathsep + os.environ['PATH'])
def run(*args, **kwargs):
    return subprocess.run(args, cwd=repo, env=env, check=True, **kwargs)

assert runtime.joinpath('node').is_file(), 'Install the checksum-verified private runtime first'
assert not run('git', 'status', '--porcelain', '--untracked-files=no', capture_output=True, text=True).stdout.strip(), 'Commit reviewed changes first'
revision = run('git', 'rev-parse', 'HEAD', capture_output=True, text=True).stdout.strip()
stage = repo / '.releases' / revision
assert not stage.exists(), 'Prepared release already exists; inspect it rather than overwriting it'
run('npm', '--prefix', 'frontend', 'run', 'build', '--', '--outDir', '../.preview-dist', '--emptyOutDir')
stage.mkdir(parents=True, mode=0o755)
(stage / 'backend').mkdir()
for source in (repo / 'backend').iterdir():
    if source.is_file() and (source.suffix == '.js' or source.name in {'package.json', 'package-lock.json'}):
        shutil.copy2(source, stage / 'backend' / source.name)
shutil.copytree(repo / '.preview-dist', stage / 'frontend' / 'dist')
shutil.copytree(repo / 'ops', stage / 'ops', ignore=shutil.ignore_patterns('__pycache__'))
run('npm', '--prefix', str(stage / 'backend'), 'ci', '--omit=dev', '--ignore-scripts')
run('npm', '--prefix', str(stage / 'backend'), 'audit', '--omit=dev')
schema = int(run('node', '-e', "process.stdout.write(String(require('./backend/storage').SCHEMA_VERSION))", capture_output=True, text=True).stdout)
(stage / 'release.json').write_text(json.dumps({'commit': revision, 'runtime': '24.23.0', 'schema': schema}) + '\n')
print('Prepared release ' + revision)
