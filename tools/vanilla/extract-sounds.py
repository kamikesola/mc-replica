#!/usr/bin/env python3
"""
v37：从你自己电脑上的 .minecraft 里拷出原版的声音，放进 resourcepacks/vanilla/（不进 git）。

    python3 tools/vanilla/extract-sounds.py [.minecraft 目录] [输出目录，默认 resourcepacks/vanilla]

声音不在客户端 jar 里，在 .minecraft/assets/ 里：indexes/<编号>.json 写着每个文件的哈希，文件本身是 objects/<前两位>/<哈希>。
要先用官方启动器打开过一次 1.21.4，这些文件才会下载下来。
不写目录的话，按系统找默认的（Windows：%APPDATA%\\.minecraft）。唱片和背景音乐用不上，不拷。
"""
import json
import os
import shutil
import sys
from pathlib import Path

VERSION = '1.21.4'


def default_dir() -> Path:
    if sys.platform == 'win32':
        return Path(os.environ.get('APPDATA', Path.home())) / '.minecraft'
    if sys.platform == 'darwin':
        return Path.home() / 'Library' / 'Application Support' / 'minecraft'
    return Path.home() / '.minecraft'


def index_file(mc: Path) -> Path:
    """1.21.4 用的是哪份索引：版本的 json 里写着；没有就用最新的一份"""
    version = mc / 'versions' / VERSION / f'{VERSION}.json'
    if version.exists():
        f = mc / 'assets' / 'indexes' / f"{json.loads(version.read_text('utf8'))['assetIndex']['id']}.json"
        if f.exists():
            return f
    found = sorted((mc / 'assets' / 'indexes').glob('*.json'), key=lambda p: p.stat().st_mtime)
    if not found:
        sys.exit(f'{mc} 里没有 assets/indexes/*.json：先用官方启动器打开一次 {VERSION}')
    print(f'没找到 {VERSION} 的索引，用最新的 {found[-1].name}')
    return found[-1]


def main() -> None:
    if len(sys.argv) > 1 and sys.argv[1] in ('-h', '--help'):
        print(__doc__)
        return
    mc = Path(sys.argv[1]) if len(sys.argv) > 1 else default_dir()
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parents[2] / 'resourcepacks' / 'vanilla'
    objects = json.loads(index_file(mc).read_text('utf8'))['objects']
    n = missing = 0
    for name, o in objects.items():
        if name != 'minecraft/sounds.json' and not (name.startswith('minecraft/sounds/') and name.endswith('.ogg')):
            continue
        if name.startswith(('minecraft/sounds/music/', 'minecraft/sounds/records/')):
            continue
        src = mc / 'assets' / 'objects' / o['hash'][:2] / o['hash']
        if not src.exists():
            missing += 1
            continue
        target = out / 'assets' / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)
        n += 1
    print(f'拷出 {n} 个文件 → {out}' + (f'；{missing} 个还没下载' if missing else ''))


if __name__ == '__main__':
    main()
