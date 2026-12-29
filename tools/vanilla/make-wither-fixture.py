#!/usr/bin/env python3
"""
凋灵、信标（v41）：让原版服务端跑一遍，写出 tests/fixtures/wither41.json。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,VillageDump,WitherDump}.java
  python3 tools/vanilla/make-wither-fixture.py <服务端本体 jar> <库目录> <类目录>

SEED 换一批，OUT 写到别的文件，ONLY="fight call" 只跑几种，测试用 F41=<文件> 读它。
"""
import json, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 41)))
only = os.environ.get('ONLY', '').split()
inputs = {}


def add(kind, *words):
    if only and kind not in only: return
    commands.append(' '.join([kind] + [str(w) for w in words]))
    inputs.setdefault(kind, []).append([str(w) for w in words])


def n(a, b, k=2): return round(rnd.uniform(a, b), k)

# ---------------------------------------------------------------- 打起来：飞、三个头、吐头颅
Y = 200
FLOOR = ';'.join(f'{x},{Y - 1},{z},stone' for x in range(80, 122) for z in range(80, 122))
KINDS = ['pig', 'cow', 'sheep', 'creeper', 'iron_golem', 'spider', 'zombie', 'skeleton']
for i in range(22):
    floor = i % 4 == 0
    hp = rnd.choice([300, 300, 220, 150, 80, 12.5])
    invul = rnd.choice([0, 0, 0, 0, 25, 150]) if i > 3 else 0
    at = f"{n(98, 102)},{Y if floor else n(200, 206)},{n(98, 102)},{n(-180, 180)}"
    v = f"{n(-.3, .3)},{n(-.4, .4)},{n(-.3, .3)}" if i % 3 else '0,0,0'
    t = [f"{rnd.choice(KINDS)}@{n(88, 114)},{n(194, 212) if not floor else n(200, 206)},{n(88, 114)}" for _ in range(rnd.choice([0, 1, 1, 2, 3, 4]))]
    main = rnd.choice([0, 0, 0, -1]) if t else -1
    diff = rnd.choice(['easy', 'normal', 'hard'])
    ticks = 80 if invul == 0 else 45
    add('fight', f'f{i}', FLOOR if floor else '-', at, '{Health:%sf,Invul:%d}' % (hp, invul), v, diff, rnd.randrange(1 << 30), ticks, main, ';'.join(t) or '-')
# 中间有墙挡着；很远；闲很久（普通、困难会乱吐蓝色的）
wall = ';'.join(f'104,{y},{z},stone' for y in range(196, 210) for z in range(90, 111))
add('fight', 'wall', wall, f'100.5,{Y},100.5,0', '{Health:300f}', '0,0,0', 'hard', 5, 60, 0, 'pig@110.5,200,100.5')
for d in ('easy', 'normal', 'hard'): add('fight', f'bored-{d}', '-', f'100.5,{Y + 20},100.5,30', '{Health:290f}', '0,0,0', d, 77, 420, -1, '-')

# ---------------------------------------------------------------- 挨打、撞碎
STATES = ['{Health:300f}', '{Health:300f,Invul:100}', '{Health:150f}', '{Health:100f}']
for s in STATES:
    for t, by, direct in [('generic', '-', '-'), ('mob_attack', 'zombie', '-'), ('mob_attack', 'iron_golem', '-'), ('mob_attack', 'wither', '-'), ('player_attack', 'pig', '-'), ('arrow', 'pig', 'arrow'), ('arrow', 'skeleton', 'arrow'), ('mob_projectile', 'pig', 'breeze_wind_charge'),
                          ('drown', '-', '-'), ('lava', '-', '-'), ('in_fire', '-', '-'), ('fall', '-', '-'), ('explosion', '-', '-'), ('player_explosion', 'pig', '-'), ('magic', '-', '-'), ('wither', '-', '-'), ('out_of_world', '-', '-'), ('generic_kill', '-', '-'), ('freeze', '-', '-'), ('wither_skull', 'wither', 'wither_skull'), ('lightning_bolt', '-', '-'), ('cactus', '-', '-')]:
        add('hurt', s, t, by, direct, rnd.choice([4, 9, 20, 7.5]))
add('tough')
for i in range(10): add('smash', f's{i}', f'{n(500, 510)},{rnd.choice([200, 200, 201.5, n(199, 203)])},{n(500, 510)}')
for i in range(8): add('fly', f'k{i}', i % 2, f'{n(-1, 1)},{n(-1, 1)},{n(-1, 1)}', 40)
for k in ('pig', 'zombie', 'skeleton', 'iron_golem', 'spider', 'wither_skeleton'):
    for d in ('peaceful', 'easy', 'normal', 'hard'): add('hit', k, d, 200)
add('hit', 'pig', 'normal', 298, 3)
add('hit', 'pig', 'hard', 100, 8)
add('hit', 'pig', 'hard', 100, 8.5)

# ---------------------------------------------------------------- 叫出来
# 第一次用到这个区块的时候还数不到里面的生物，先空叫一次
add('call', 'warm', '600,200,600,stone', '600,200,600', 'peaceful')
DIRS = {'down': (0, -1, 0), 'up': (0, 1, 0), 'north': (0, 0, -1), 'south': (0, 0, 1), 'west': (-1, 0, 0), 'east': (1, 0, 0)}
def body(right, up, at):
    """头在上面一排的中间是 at，right 是一排的方向，up 是上面"""
    p = lambda a, b: tuple(at[k] + right[k] * a + up[k] * b for k in range(3))
    return [(p(a, 0), 'wither_skeleton_skull') for a in (-1, 0, 1)], [(p(a, -1), 'soul_sand') for a in (-1, 0, 1)] + [(p(0, -2), 'soul_sand')], [p(-1, -2), p(1, -2)]
i = 0
for r in DIRS:
    for u in DIRS:
        if DIRS[r] == DIRS[u] or DIRS[r] == tuple(-c for c in DIRS[u]) : continue
        heads, sand, corner = body(DIRS[r], DIRS[u], (600, 200, 600))
        cells = heads + [(c, rnd.choice(['soul_sand', 'soul_soil'])) for c, _ in sand]
        if i % 3 == 1: cells = [(c, rnd.choice(['wither_skeleton_skull', 'wither_skeleton_wall_skull']) if 'skull' in b else b) for c, b in cells]
        why = ['ok', 'ok', 'gap', 'corner', 'wrong', 'ok', 'peaceful', 'zombie'][i % 8]
        if why == 'gap': cells.pop(rnd.randrange(3, 7))
        if why == 'corner': cells.append((rnd.choice(corner), 'dirt'))
        if why == 'wrong': cells[4] = (cells[4][0], 'sand')
        if why == 'zombie': cells[0] = (cells[0][0], 'zombie_head')
        last = rnd.choice(heads)[0]
        add('call', f'{r}-{u}-{why}', ';'.join(f'{x},{y},{z},{b}' for (x, y, z), b in cells), ','.join(map(str, last)), 'peaceful' if why == 'peaceful' else 'normal')
        i += 1
heads, sand, _ = body((1, 0, 0), (0, 1, 0), (600, -62, 600))
add('call', 'low', ';'.join(f'{x},{y},{z},{b}' for (x, y, z), b in heads + sand), '600,-62,600', 'normal')

# ---------------------------------------------------------------- 信标
METAL = ['iron_block', 'gold_block', 'diamond_block', 'emerald_block', 'netherite_block']
for i in range(24):
    full = rnd.randrange(0, 5)
    cells = []
    for l in range(1, full + 1):
        cells += [[700 + x, 200 - l, 700 + z, rnd.choice(METAL)] for x in range(-l, l + 1) for z in range(-l, l + 1)]
    if cells and i % 2: rnd.choice(cells)[3] = rnd.choice(['stone', 'raw_iron_block', 'copper_block', 'iron_block'])
    add('base', f'b{i}', ';'.join(','.join(map(str, c)) for c in cells) or '-', '700,200,700')
add('base', 'low', ';'.join(f'{700 + x},-64,{700 + z},iron_block' for x in range(-1, 2) for z in range(-1, 2)), '700,-63,700')
COL = ['air', 'glass', 'white_stained_glass', 'red_stained_glass', 'blue_stained_glass_pane', 'lime_stained_glass', 'black_stained_glass_pane', 'tinted_glass', 'oak_leaves', 'water', 'stone', 'bedrock', 'oak_slab', 'ice', 'beacon', 'glowstone', 'red_stained_glass', 'yellow_stained_glass']
for i in range(26): add('beam', f'c{i}', ';'.join(rnd.choice(COL if rnd.random() < .6 or i > 20 else COL[:7]) for _ in range(rnd.randrange(1, 14))))
for l in range(0, 5):
    for a, b in [('speed', '-'), ('haste', 'regeneration'), ('strength', 'strength'), ('-', 'regeneration')]:
        r = l * 10 + 10
        for q in [(0, 1, 0), (r + .9, 0, 0), (r + 1.4, 0, 0), (-r - .2, 5, 0), (-r - .4, 5, 0), (0, -r - 1.7, 0), (0, -r - 1.9, 0), (3, r + 30, 0), (0, 290, 2)][:: 1 if l in (1, 4) else 3]: add('give', l, a, b, ','.join(map(str, q)))
add('solid')

rows = run('WitherDump')
res = {}
for kind, l in inputs.items():
    got = rows.get(kind, [])
    if len(got) != len(l): print(kind, '少了', len(l), len(got))
    res[kind] = [{'in': a, 'out': b[1:]} for a, b in zip(l, got)]
dest = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'wither41.json')
with open(dest, 'w') as f: f.write('{\n' + ',\n'.join(json.dumps(k) + ': [\n' + ',\n'.join(json.dumps(x) for x in v) + '\n]' for k, v in res.items()) + '\n}\n')
print('写出', dest, {k: len(v) for k, v in res.items()}, os.path.getsize(dest) // 1024, 'KB')
