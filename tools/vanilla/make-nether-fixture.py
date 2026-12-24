#!/usr/bin/env python3
"""
下界的居民（v30）：让原版服务端跑一遍，给 tests/nether30.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针，多编译 MonsterDump、PortalDump、FortressDump、NetherDump）。
  环境变量 SEED 换场景，OUT 写到别的文件（测试用 F30=<文件> 读它）。
  整只生物跑起来的场景，纸带上只有一个数：原版每 tick 还会为了叫不叫一声抽随机数，这样先后就不影响了。
"""
import json, math, os, random
import circuits
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 20261230)))
inputs = {}
def add(kind, name, *args):
    inputs.setdefault(kind, {})[name] = [str(a) for a in args]
    commands.append(' '.join([kind, name, *map(str, args)]))
def tape(n): return ','.join(f'{rnd.random():.4f}' for _ in range(n))
def one(): return f'{rnd.uniform(.02, .98):.4f}'
def at(x, y, z): return f'{x:.3f},{y:.3f},{z:.3f}'
S = lambda x, y, z, b: f'{x},{y},{z},{b}'

KINDS = ('zombified_piglin', 'wither_skeleton', 'magma_cube', 'ghast')
for k in KINDS: add('stats', k)

# ---- 岩浆怪
Y = -60
WALL = ';'.join(S(12, y, z, 'stone') for y in (Y, Y + 1, Y + 2) for z in range(4, 14))
LAVA = ';'.join(S(x, y, z, 'lava') for x in range(5, 13) for z in range(5, 13) for y in (Y, Y + 1, Y + 2))
WATER = LAVA.replace('lava', 'water')
STEPS = ';'.join(S(x, Y + max(0, (x - 9) // 2), z, 'stone') for x in range(10, 18) for z in range(4, 14))
for size in (1, 2, 4):
    for i in range(3): add('cube', f'idle{size}{i}', size, f'8.5,{Y},8.5,{rnd.randint(-180, 180)}', one(), 260, '-', '-')
    for i in range(3): add('cube', f'chase{size}{i}', size, f'8.5,{Y},8.5,{rnd.randint(-180, 180)}', one(), 200, f'{8.5 + rnd.uniform(-9, 9):.2f},{Y},{8.5 + rnd.uniform(-9, 9):.2f}', '-')
    add('cube', f'wall{size}', size, f'8.5,{Y},8.5,-90', one(), 160, f'16.5,{Y},8.5', WALL)
    add('cube', f'steps{size}', size, f'8.5,{Y},8.5,-90', one(), 200, f'17.5,{Y + 3},8.5', STEPS)
    for i in range(2): add('cube', f'lava{size}{i}', size, f'8.5,{Y},8.5,{rnd.randint(-180, 180)}', one(), 160, '-', LAVA)
    add('cube', f'water{size}', size, f'8.5,{Y},8.5,30', one(), 120, '-', WATER)
    add('cube', f'fall{size}', size, f'8.5,{Y + 40},8.5,30', one(), 120, '-', '-')

# ---- 恶魂
for i in range(8): add('ghast', f'drift{i}', at(8.5 + rnd.random(), -40, 8.5) + ',0', '-', one(), 160, '-')
for i in range(12):
    r = rnd.choice([8, 20, 40, 55, 63, 66]); t = rnd.random() * 6.28
    add('ghast', f'fight{i}', '8.5,-35,8.5,0', at(8.5 + r * math.cos(t), -35 + rnd.uniform(-3.5, 3.5), 8.5 + r * math.sin(t)), one(), 170, '-')
SCREEN = ';'.join(S(18, y, z, 'stone') for y in range(-50, -25) for z in range(-4, 22))
add('ghast', 'hidden', '8.5,-38,8.5,0', '30.5,-38,8.5', '0.5', 90, SCREEN)
add('ghast', 'low', '8.5,-60,8.5,0', '30.5,-60,8.5', '0.2', 90, '-')
for i in range(24): add('float', f'f{i}', at(8.5, rnd.choice([-60, -52, -40, -30]), 8.5), tape(rnd.randrange(3, 14)), 60, rnd.choice(['-', SCREEN]))

# ---- 僵尸猪灵
for i in range(8): add('anger', f'a{i}', at(8.5 + rnd.uniform(3, 12), Y, 8.5), one(), rnd.choice([1, 40, 230, 300]), 900, i % 4 == 3 and 1 or 0, '-')
add('anger', 'hidden', f'16.5,{Y},8.5', one(), 400, 500, 0, ';'.join(S(12, y, z, 'stone') for y in range(Y, Y + 4) for z in range(4, 14)))
for i in range(6):
    more = [at(8.5 + rnd.choice([-1, 1]) * rnd.choice([3, 30, 34.5, 35.2, 35.4, 36]), Y + rnd.choice([0, 0, 9, 9.9, 10.1, 12]), 8.5 + rnd.uniform(-34, 34)) for _ in range(8)]
    add('gang', f'g{i}', ';'.join(more))

# ---- 大火球
BOX = ';'.join(S(12, y, z, 'stone') for y in range(-58, -45) for z in range(4, 14))
POOL = ';'.join(S(x, y, z, 'water') for x in range(9, 14) for z in range(4, 14) for y in range(-55, -48))
for i in range(5): add('ball', f'free{i}', '8.5,-50,8.5', at(rnd.uniform(-1, 1), rnd.uniform(-.2, 1), rnd.uniform(-1, 1)), -1, '0,0', 40, '-')
for i in range(6): add('ball', f'back{i}', '8.5,-50,8.5', at(rnd.uniform(-1, 1), rnd.uniform(0, 1), rnd.uniform(-1, 1)), rnd.randrange(2, 12), f'{rnd.randint(-180, 180)},{rnd.randint(-60, 20)}', 40, '-')
for i in range(3): add('ball', f'wall{i}', at(7.5, -50, 8.5 + rnd.random()), at(1, rnd.uniform(-.3, .3), rnd.uniform(-.3, .3)), -1, '0,0', 40, BOX)
add('ball', 'pool', '6.5,-52,8.5', '1,0,0.1', -1, '0,0', 30, POOL)

# ---- 传送门走出来的
def gate(y0, below='stone', h=3): return ';'.join([S(x, y0 - 1, 8, below) for x in (8, 9)] + [S(x, y, 8, 'nether_portal[axis=x]') for x in (8, 9) for y in range(y0, y0 + h)])
for name, diff, t, y, below in (
        ('normal0', 'normal', '0.0004,0.5', 0, 'obsidian'), ('normal1', 'normal', '0.0009,0.3', 2, 'obsidian'), ('normal2', 'normal', '0.0011,0.3', 1, 'obsidian'),
        ('easy0', 'easy', '0.0004,0.9', 1, 'obsidian'), ('easy1', 'easy', '0.0006,0.9', 1, 'obsidian'), ('hard2', 'hard', '0.0014,0.7', 2, 'obsidian'), ('hard3', 'hard', '0.0016,0.7', 2, 'obsidian'),
        ('peace', 'peaceful', '0.0001,0.7', 2, 'obsidian'), ('glass', 'hard', '0.0001,0.7', 1, 'glass'), ('magma', 'hard', '0.0001,0.7', 1, 'magma_block'), ('wart', 'hard', '0.0001,0.7', 1, 'nether_wart_block'), ('slab', 'hard', '0.0001,0.7', 1, 'stone_slab'), ('air', 'hard', '0.0001,0.7', 1, 'air')):
    add('gate', name, diff, t, f'{rnd.choice([8, 9])},{-50 + y},8', gate(-50, below))

# ---- 能不能刷
k = 0
for kind in KINDS:
    for below in ('netherrack', 'nether_wart_block', 'warped_wart_block', 'magma_block', 'soul_sand', 'glass', 'glowstone', 'nether_bricks', 'air', 'lava'):
        for feet in ('air', 'fire', 'lava', 'crimson_roots', 'soul_fire', 'nether_wart'):
            if feet != 'air' and rnd.random() < .6: continue
            # 凋灵骷髅看亮度，服务端的光在别的线程里算，测试里单独测；这里只看站不站得下
            add('rule', kind, rnd.choice(['normal', 'normal', 'normal', 'peaceful']), below, feet, rnd.choice(['0.01', '0.03', '0.0499', '0.051', '0.5']))
# ---- 挤不挤
for i in range(20):
    pts = [(rnd.randrange(-60, 60), rnd.randrange(30, 100), rnd.randrange(-60, 60), rnd.choice([.7, 1.0, 0])) for _ in range(rnd.randrange(1, 14))]
    q = rnd.choice([pts[0][:3], (rnd.randrange(-60, 60), rnd.randrange(30, 100), rnd.randrange(-60, 60))])
    add('field', f'c{i}', ';'.join(','.join(map(str, p)) for p in pts), ','.join(map(str, q)) + f',{rnd.choice([.7, 1.0, 0])}')

for d in ('peaceful', 'easy', 'normal', 'hard'):
    for baby in (0, 1): add('strike', f'{d}{baby}', d, baby)
for kd in ('zombified_piglin', 'wither_skeleton'): add('slash', kd)
for i in range(24): add('held', f'h{i}', rnd.choice(['skeleton', 'zombified_piglin', 'wither_skeleton']), rnd.choice([0, 0, 1, 3]), f'{rnd.choice([.01, .08, .0849, .0851, .094, .1149, .1151, .5])},{rnd.random():.4f},{rnd.random():.4f}')

if __name__ == '__main__':
    # rule 的名字会重，用整行当名字
    rows = run('NetherDump', 160, 'level-seed=20261230\n')
    out = {}
    for kind, items in inputs.items():
        got = {r[0]: r[1:] for r in rows.get(kind, [])}
        if kind == 'rule': out[kind] = rows['rule']; continue
        for name in items: assert name in got, (kind, name)
        out[kind] = {name: {'in': items[name], 'out': got[name]} for name in items}
    path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'nether30.json')
    json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
    print('写出', path, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, 'KB')
