#!/usr/bin/env python3
"""
末地城、潜影贝、导弹、鞘翅、烟花（v36）：让原版服务端跑一遍，给 tests/city36.test.ts 对照。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,DragonDump,CityDump}.java
  python3 tools/vanilla/make-city-fixture.py <服务端本体 jar> <库目录> <类目录>

SEED 换一批，WORLD 换世界种子（末地城放在哪跟着变），ONLY="glide bullet" 只跑几种，OUT 写到别的文件，FULL=/tmp/v- 把每一格写出来。
"""
import json, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 36)))
WORLD = os.environ.get('WORLD', '20261228')
inputs = {}
only = os.environ.get('ONLY', '').split()


def add(kind, name, *a):
    if only and kind not in only: return
    inputs.setdefault(kind, {})[name] = [str(x) for x in a]
    commands.append(' '.join([kind, name, *map(str, a)]))


def seed(): return rnd.choice([rnd.randrange(-2**63, 2**63), rnd.randrange(-10**6, 10**6)])


for i in range(60): add('city', f'c{i}', seed(), rnd.randrange(-20000, 20000), rnd.randrange(60, 80), rnd.randrange(-20000, 20000), i % 4)
for i in range(6): add('built', f'b{i}', seed(), rnd.randrange(-20, 20), 5, rnd.randrange(-20, 20), i % 4, rnd.randrange(1000))
# 换种子的时候碰到过的两座：旗帜挂在区块边上；后放的一块盖掉了前面拐弯的楼梯
add('built', 'b6', 449422, 4, 5, 6, 2, 940)
add('built', 'b7', -169647482801821381, -17, 5, 18, 3, 961)
# 放在哪：每 20×20 个区块抽一个
n = 0
for gx in range(-7, 7):
    for gz in range(-7, 7):
        if max(abs(gx), abs(gz)) < 3: continue
        add('site', f's{n}', gx, gz)
        n += 1

at = (8, -50, 8)
def around(k):
    """旁边随便摆几块"""
    out = []
    for _ in range(k):
        x, y, z = rnd.randrange(-8, 9), rnd.randrange(-4, 9), rnd.randrange(-8, 9)
        if (x, y, z) == (0, 0, 0): continue
        out.append(f'{8 + x},{-50 + y},{8 + z},' + rnd.choice(['stone', 'stone', 'purpur_block', 'glass', 'oak_slab', 'end_rod', 'purpur_stairs[facing=east]']))
    return ';'.join(out)
for i, (dx, dy, dz) in enumerate([(0, -1, 0), (0, 1, 0), (0, 0, -1), (0, 0, 1), (-1, 0, 0), (1, 0, 0)]):
    add('stick', f'f{i}', seed(), '8.5,-50,8.5', f'{8 + dx},{-50 + dy},{8 + dz},stone')
add('stick', 'two', seed(), '8.5,-50,8.5', '8,-51,8,stone;8,-50,7,stone;8,-49,8,stone')
add('stick', 'low', seed(), '8.5,-50,8.5', '8,-49,8,stone;8,-51,8,oak_slab')
for i in range(20): add('stick', f'r{i}', seed(), '8.5,-50,8.5', around(rnd.choice([60, 250, 500])))
for d in ('down', 'up', 'north', 'south', 'west', 'east'):
    add('lid', d, d, ','.join(map(str, [30] * 9 + [100] * 25 + [0] * 24 + [100] * 6 + [30] * 6)))
for i in range(12): add('fire', f'f{i}', seed(), [3, 10, 19, 19.9, 20.1, 25][i % 6], 400)
for i in range(24):
    x, y, z = (rnd.uniform(-12, 12) for _ in range(3))
    add('bullet', f'b{i}', seed(), '8.5,-50,8.5', rnd.choice('xyz'), f'{8.5 + x:.3f},{-44 + y / 2:.3f},{8.5 + z:.3f}', '-' if i % 3 == 0 else around([0, 60, 200][i % 3]) or '-', 200)
for i in range(16):
    v = ','.join(f'{rnd.uniform(-1, 1) * k:.4f}' for k in (1, 1.5, 1))
    looks = ';'.join(f'{t}:{rnd.uniform(-180, 180):.2f},{rnd.choice([rnd.uniform(-90, 90), rnd.uniform(-30, 30)]):.2f}' for t in sorted({0, *(rnd.randrange(200) for _ in range(5))}))
    add('glide', f'g{i}', v, 200, looks, '-' if i % 2 else ';'.join(f'{rnd.randrange(20, 160)},{rnd.randrange(10, 50)}' for _ in range(3)))
for i in range(9): add('rocket', f'r{i}', 1 + i % 3, '8.5,-50,8.5', '-' if i < 6 else f'{8},{-48 + i},{8},stone')
for i in range(25): add('loot', f'l{i}', 'end_city_treasure', seed() or 1)

if __name__ == '__main__':
    rows = run('CityDump', 160, f'level-seed={WORLD}\ngenerate-structures=true\n')
    out = {'world': WORLD}
    for kind, items in inputs.items():
        got = {r[0]: r[1:] for r in rows.get(kind, [])}
        miss = [n for n in items if n not in got]
        if miss: print('没有结果', kind, miss)
        out[kind] = {name: {'in': items[name], 'out': got[name]} for name in items if name in got}
    path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'city36.json')
    json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
    print('写出', path, {k: len(v) for k, v in out.items() if k != 'world'}, os.path.getsize(path) // 1024, 'KB')
