#!/usr/bin/env python3
"""
下界要塞、刷怪笼、烈焰人（v29）：让原版服务端跑一遍，给 tests/fortress29.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针，多编译 MonsterDump、PortalDump、FortressDump）。
  要塞只存每个区块的指纹（方块按顺序算 FNV），对不上时设环境变量 FULL=/tmp/v- 可以把原版的方块全写出来看。
"""
import json, os, random
import circuits
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 20261229)))
inputs = {}
def add(kind, name, *args):
    inputs.setdefault(kind, {})[name] = [str(a) for a in args] # 种子有 64 位，写成字符串
    commands.append(' '.join([kind, name, *map(str, args)]))
def seed(): return rnd.choice([rnd.randrange(-2**63, 2**63), rnd.randrange(-10**6, 10**6)])
def tape(n): return ','.join(f'{rnd.random():.4f}' for _ in range(n))

# ---- 怎么拼：随便挑种子和区块
for i in range(int(os.environ.get('LAYOUTS', 60))): add('layout', f'l{i}', seed(), rnd.randrange(-40000, 40000), rnd.randrange(-40000, 40000))
# ---- 每一块的方块：整座放在高低不平的地上
for i in range(int(os.environ.get('BLOCKS', 4))): add('blocks', f'b{i}', seed(), rnd.randrange(-3, 4), rnd.randrange(-3, 4), rnd.randrange(1000))
# ---- 战利品箱
for t in ('nether_bridge', 'simple_dungeon'):
    for i in range(25): add('loot', f'{t}{i}', t, seed() or 1)

# ---- 刷怪笼（在 8,-30,8）
floor = ';'.join(f'{x},-31,{z},stone' for x in range(3, 14) for z in range(3, 14))
def cage(name, mob, tp, blocks=floor, player='8.5,-31,18.5', have=0, ticks=30, diff='normal', dark=11): add('cage', name, mob, tp, blocks, player, have, ticks, diff, dark)
for i in range(14): cage(f'any{i}', 'blaze', tape(rnd.randrange(7, 23)))
for i in range(4): cage(f'rows{i}', 'blaze', tape(17), floor, ticks=60)
for m in ('zombie', 'skeleton', 'spider'):
    for i in range(3): cage(f'{m}{i}', m, tape(rnd.randrange(7, 23)))
# 僵尸看亮度，所以它的考场上不能有挡光的东西：服务端的光照在别的线程里算，什么时候算完说不准
for i in range(4):
    junk = ';'.join(f'{x},{y},{z},{rnd.choice(["stone", "stone", "water", "soul_sand", "honey_block", "short_grass"])}' for x in range(3, 14) for z in range(3, 14) for y in (-30, -29) if rnd.random() < .2 and (x, y, z) != (8, -30, 8))
    cage(f'junk{i}', 'blaze', tape(19), floor + ';' + junk)
cage('far', 'blaze', tape(9), player='8.5,-31,24.6')
cage('edge', 'blaze', tape(9), player='8.5,-29.5,24.4')
for n in (4, 5, 6, 7): cage(f'have{n}', 'blaze', tape(11), have=n)
cage('peaceful', 'zombie', tape(11), diff='peaceful')
for i in range(2): cage(f'noon{i}', 'blaze', tape(11), dark=0)
for k in (4, 5, 6, 7, 8): cage(f'dusk{k}', 'blaze', tape(13), dark=k)
cage('air', 'blaze', tape(11), '-')

# ---- 烈焰人
for i in range(12):
    a = [8.5, -40, 8.5]; r = rnd.choice([1.5, 1.9, 2.1, 5, 12, 30, 47, 49]); import math
    t = rnd.random() * 6.28
    b = [a[0] + r * math.cos(t), a[1] + rnd.choice([0, 0, 1, -1.5]), a[2] + r * math.sin(t)]
    add('blaze', f'z{i}', ','.join(f'{v:.3f}' for v in a), ','.join(f'{v:.3f}' for v in b), tape(rnd.randrange(3, 14)), 300, '-')
wall = ';'.join(f'10,{y},{z},stone' for y in range(-41, -36) for z in range(4, 14))
add('blaze', 'hidden', '8.5,-40,8.5', '14.5,-40,8.5', tape(5), 60, wall)
for i in range(10): add('rise', f'r{i}', '8.5,-40,8.5', f'12.5,{-40 + rnd.choice([-3, 0, 1, 1.5, 3, 6, 9])},8.5', tape(rnd.randrange(3, 9)), rnd.choice([0, -0.3, 0.2]), 120)
add('fly', 'drift', '8.5,-20,8.5', '0,0,0', 140, ';'.join(f'{x},-33,{z},stone' for x in range(6, 11) for z in range(6, 11)))
add('fly', 'jump', '8.5,-60,8.5', '0,0.42,0', 40, '-')
pool = lambda b: ';'.join(f'{x},{y},{z},{b}' for x in range(6, 11) for z in range(6, 11) for y in range(-60, -57))
add('fly', 'water', '8.5,-59,8.5', '0,0,0', 45, pool('water'))
add('fly', 'lava', '8.5,-59,8.5', '0,0,0', 45, pool('lava'))
add('stats', 'stats')

# ---- 真的下界：起点（会看群系、堡垒遗迹），生成好的区块
K = int(os.environ.get('GRID', 12))
add('starts', 'real', -K, -K, 2 * K)
real = json.loads(os.environ.get('REAL', '[[21,21],[20,22],[22,20],[19,24],[23,25],[16,18],[21,24],[20,19]]'))
for i, (x, z) in enumerate(real): add('real', f'g{i}', x, z)

rows = run('FortressDump', 160, f"level-seed={os.environ.get('WORLD', '20261229')}\ngenerate-structures=true\n")
out = {}
for kind, items in inputs.items():
    got = {r[0]: r[1:] for r in rows.get(kind, [])}
    if kind == 'stats': out[kind] = rows['stats'][0]; continue
    for name in items: assert name in got, (kind, name)
    out[kind] = {name: {'in': items[name], 'out': got[name]} for name in items}
path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'fortress29.json')
json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
print('写出', path, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, 'KB')
