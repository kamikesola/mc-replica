#!/usr/bin/env python3
"""
末影龙、末影水晶、复活、折跃门（v35）：让原版服务端跑一遍，给 tests/dragon35.test.ts 对照。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,EndDump,DragonDump}.java
  python3 tools/vanilla/make-dragon-fixture.py <服务端本体 jar> <库目录> <类目录>

SEED 换一批，WORLD 换世界种子（折跃门那边的地形跟着变），ONLY="fly hurt" 只跑几种，OUT 写到别的文件。
"""
import json, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 35)))
WORLD = os.environ.get('WORLD', '20261224')
inputs = {}
only = os.environ.get('ONLY', '').split()


def add(kind, name, *a):
    if only and kind not in only: return
    inputs.setdefault(kind, {})[name] = [str(x) for x in a]
    commands.append(' '.join([kind, name, *map(str, a)]))


def seed(): return rnd.choice([rnd.randrange(-2**63, 2**63), rnd.randrange(-10**6, 10**6)])


# 24 个路口的地面：三圈，分别 12、8、4 个
def columns():
    import math
    out = []
    for i in range(24):
        r, n, k = (60, 12, i) if i < 12 else (40, 8, i - 12) if i < 20 else (20, 4, i - 20)
        a = 2 * (-math.pi + math.pi / n * k)
        out.append((math.floor(r * math.cos(a)), math.floor(r * math.sin(a))))
    return out
COLS = columns()
def tops(n): return ';'.join(f'{x},{z},{rnd.randrange(60, 110)}' for x, z in rnd.sample(COLS, n)) if n else '-'


HOLD, STRAFE, APPROACH, LAND, TAKEOFF, FLAME, SCAN, ATTACK, CHARGE, DYING, HOVER = range(11)
def at(r=70): return f'{round(rnd.uniform(-r, r), 2)},{round(rnd.uniform(75, 110), 2)},{round(rnd.uniform(-r, r), 2)},{round(rnd.uniform(-180, 180), 1)}'
def walk(ticks, near):
    """玩家每隔一阵换个地方"""
    out, t = [], 0
    while t < ticks:
        r = near if rnd.random() < 0.7 else 90
        out.append(f'{t}:{round(rnd.uniform(-r, r), 2)},{rnd.choice([62, 63, 66, 70])},{round(rnd.uniform(-r, r), 2)}')
        t += rnd.randrange(40, 200)
    return ';'.join(out)

# 没有人的时候绕圈；有人的时候会吐火球；落下来、喷火、看看、吼、起飞、冲过去
for i in range(4): add('fly', f'alone{i}', seed(), at(), HOLD, rnd.choice([0, 3, 10]), 500, tops(i * 3), '-')
for i in range(6): add('fly', f'player{i}', seed(), at(), HOLD, rnd.choice([0, 0, 2, 10]), 900, tops(i), walk(900, 60))
for i in range(6): add('fly', f'perch{i}', seed(), at(), APPROACH, 0, 1100, tops(i), walk(1100, rnd.choice([12, 25])))
for i in range(3): add('fly', f'lonely{i}', seed(), at(), APPROACH, 0, 700, '-', '-')
for i in range(3): add('fly', f'takeoff{i}', seed(), f'0.5,68,0.5,{rnd.randrange(-180, 180)}', TAKEOFF, rnd.choice([0, 5]), 200, tops(4), walk(200, 40))
for i in range(2): add('fly', f'dying{i}', seed(), at(40), DYING, 0, 200, '-', '-')
add('fly', 'hover', seed(), at(), HOVER, 0, 40, '-', '-')

add('nodes', 'flat', '-')
add('nodes', 'tall', tops(12))
for i in range(30):
    a, b = rnd.randrange(24), rnd.randrange(24)
    extra = f'{rnd.randrange(-60, 60)},{rnd.randrange(60, 90)},{rnd.randrange(-60, 60)}' if i % 3 == 0 else '-'
    add('path', f'p{i}', rnd.choice([0, 7]), a, b, extra, tops(6))

KINDS = ['player', 'player', 'player', 'arrow', 'zombie', 'explosion', 'explosion']
for i in range(24):
    ph = rnd.choice([HOLD, HOLD, FLAME, SCAN, ATTACK, LAND])
    add('hurt', f'h{i}', ph, ';'.join(f'{rnd.randrange(8)}/{rnd.choice(KINDS)}/{rnd.choice([0, 0.01, 0.5, 1, 4, 7, 9.5, 30, 70, 150])}/{rnd.choice([0, 3, 10, 20])}' for _ in range(rnd.randrange(3, 12))))

SOLID = ['stone', 'end_stone', 'obsidian', 'bedrock', 'iron_bars', 'fire', 'oak_planks', 'crying_obsidian', 'end_portal_frame', 'reinforced_deepslate', 'light', 'glass', 'end_stone_bricks', 'cobblestone', 'command_block', 'barrier', 'end_portal', 'end_gateway', 'moving_piston', 'respawn_anchor', 'soul_fire']
for i in range(8):
    cells = [(x, y, z) for x in range(-1, 5) for y in range(-1, 4) for z in range(-1, 4)]
    n = rnd.choice([3, 20, 60])
    pool = SOLID if i % 2 else ['stone', 'fire', 'light']
    add('walls', f'w{i}', seed(), ';'.join(f'{x},{y},{z},{rnd.choice(pool)}' for x, y, z in rnd.sample(cells, n)))
for i in range(10): add('wing', f'g{i}', rnd.randrange(-180, 180), rnd.choice([HOLD, FLAME]), f'{round(rnd.uniform(-6, 6), 2)},{round(rnd.uniform(-1, 2), 2)},{round(rnd.uniform(-6, 6), 2)}')
for i in range(8): add('order', f'o{i}', seed())
add('respawn', 'all')
import math
for i in range(int(os.environ.get('GATES', 20))):
    a = 2 * (-math.pi + 0.15707963267948966 * i)
    add('gate', f'd{i}', math.floor(96 * math.cos(a)), 75, math.floor(96 * math.sin(a)))

out = {}
rows = run('DragonDump', 0, f'level-seed={WORLD}\n')
for kind, items in inputs.items():
    got = {r[0]: r[1:] for r in rows.get(kind, [])}
    for name in items: assert name in got, (kind, name)
    out[kind] = {name: {'in': items[name], 'out': got[name]} for name in items}
# 每 tick 一行太大：隔 7 tick 留一行，换阶段的前后都留（对不上的话后面都会跟着错，不用每 tick 都存）
for r in out.get('fly', {}).values():
    steps = r['out'][0].rstrip(';').split(';')
    keep = [i for i, s in enumerate(steps) if i % 7 == 0 or i < 3 or i == len(steps) - 1 or s.split(',')[4] != steps[i - 1].split(',')[4]]
    r['out'][0] = ';'.join(f'{i}:{steps[i]}' for i in keep)

path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'dragon35.json')
json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
print('写出', path, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, 'KB')
