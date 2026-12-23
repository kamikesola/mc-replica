#!/usr/bin/env python3
"""
史莱姆、女巫、末影人（v27）：让原版服务端跑一遍，给 tests/monsters27.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针，多编译一个 MonsterDump.java）。
  生物的随机数换成固定的一条“纸带”（见 MonsterDump.java），两边用同一条，所以能一步一步对。
"""
import json, math, os, random
from circuits import commands, root, run

rnd = random.Random(20261223)
Y = -60
inputs = {}
def add(kind, name, *args):
    """name 不是 None 时，命令里带名字，参数另外记到 in 里"""
    if name is None: commands.append(' '.join([kind, *map(str, args)]))
    else:
        inputs.setdefault(kind, {})[name] = list(args)
        commands.append(' '.join([kind, name, *map(str, args)]))
f = lambda v: round(v, 3)

# ---- 史莱姆区块：几个种子，正负坐标、大坐标
for seed in (0, 1, -1, 12345, 8675309, -4962768465676381896, 2**62 + 12345, 20261223):
    pts = [(x, z) for x in range(-6, 6) for z in range(-6, 6)] + [(rnd.randint(-200000, 200000), rnd.randint(-200000, 200000)) for _ in range(150)]
    add('chunk', None, seed, ';'.join(f'{x},{z}' for x, z in pts))
for s in (1, 2, 3, 4, 8): add('size', None, s)
for a in (0.05, 0.4, 0.9):
    for b in (0.0, 0.01, 0.2, 0.6): add('spawn', None, f'{a},{b}')

# ---- 史莱姆：闲着跳、追人跳、撞墙、上台阶、在水里
WALL = ';'.join(f'{x},{y},{z},minecraft:stone' for x in range(4, 14) for z in (4, 13) for y in (-60, -59))
WALL += ';' + ';'.join(f'{x},{y},{z},minecraft:stone' for z in range(5, 13) for x in (4, 13) for y in (-60, -59))
POOL = WALL + ';' + ';'.join(f'{x},{y},{z},minecraft:water' for x in range(5, 13) for z in range(5, 13) for y in (-60, -59))
STEPS = ';'.join(f'{x},-60,{z},minecraft:stone' for x in range(12, 20) for z in range(0, 20))
k = 0
for size in (1, 2, 4):
    for tape in ('0.1', '0.35', '0.5', '0.62', '0.77', '0.93'):
        add('slime', f'idle{k}', size, f'8.5,{Y},8.5,{rnd.randint(-180, 180)}', tape, 260, '-', '-'); k += 1
    for _ in range(8):
        px, pz = f(8.5 + rnd.uniform(-9, 9)), f(8.5 + rnd.uniform(-9, 9))
        add('slime', f'chase{k}', size, f'8.5,{Y},8.5,{rnd.randint(-180, 180)}', f(rnd.random()), 200, f'{px},{Y},{pz}', '-'); k += 1
    for tape in ('0.2', '0.55', '0.85'):
        add('slime', f'walls{k}', size, f'8.5,{Y},8.5,40', tape, 200, '-', WALL); k += 1
        add('slime', f'pool{k}', size, f'8.5,{Y},8.5,40', tape, 160, '-', POOL); k += 1
        add('slime', f'steps{k}', size, f'8.5,{Y},8.5,-90', tape, 200, f'17.5,{Y + 1},8.5', STEPS); k += 1

# ---- 分裂、渗浆
for size in (1, 2, 3, 4, 5, 8):
    for _ in range(4):
        add('split', None, size, f'{f(rnd.uniform(0, 30))},{Y},{f(rnd.uniform(0, 30))}', ','.join(str(f(rnd.random())) for _ in range(9)))
for near in (0, 1, 5, 22, 23, 24, 30): add('ooze', None, near)

# ---- 女巫
for t in ('magic', 'indirect_magic', 'own', 'generic'): add('resist', None, t)
k = 0
for _ in range(60):
    # 不取刚好 8 格、3 格左右的：扔之前会先走几步，我们的寻路走的路线和原版差一点
    a, d = rnd.uniform(0, 6.283), rnd.choice([1.5, 2.2, 3.8, 5, 6, 7.2, 8.8, 9, 9.9])
    hp = rnd.choice([20, 20, 8, 7.5, 3])
    fx = [e for e in ('slowness', 'poison', 'weakness') if rnd.random() < .35]
    # 纸带里的数都不小于 0.2：不会突然想喝药（那几条另外测）
    add('witch', f'throw{k}', f'8.5,{Y},8.5,0', f(rnd.choice([rnd.uniform(.2, .249), rnd.uniform(.5, .99)])), 140, f'{f(8.5 + d * math.cos(a))},{Y},{f(8.5 + d * math.sin(a))}', ','.join([str(hp)] + fx), '26', '-'); k += 1
SMALL = ';'.join(f'{x},{y},{z},minecraft:stone' for x in range(7, 10) for z in range(7, 10) for y in (-60, -59) if (x, z) != (8, 8))
WET = SMALL + ';8,-60,8,minecraft:water;8,-59,8,minecraft:water'
for tape in ('0.01', '0.04', '0.06', '0.14', '0.16', '0.3'):
    for hp, fire, blocks in ((26, 0, SMALL), (10, 0, SMALL), (26, 100, SMALL), (12, 100, SMALL), (20, 0, WET)):
        add('witch', f'drink{k}', f'8.5,{Y},8.5,0', tape, 150, '-', '20', f'{hp},{fire}', blocks); k += 1

# ---- 末影人：传送
for _ in range(120):
    x, z = f(rnd.uniform(0, 40)), f(rnd.uniform(0, 40))
    tx, ty, tz = f(rnd.uniform(0, 40)), f(rnd.choice([Y, Y + .5, Y + 7, Y + 20.25, Y - 1, Y - 3])), f(rnd.uniform(0, 40))
    bx, bz = int(tx), int(tz)
    b = rnd.choice(['-', '-', f'{bx},{Y},{bz},minecraft:stone', f'{bx},{Y},{bz},minecraft:water', f'{bx},{Y},{bz},minecraft:oak_slab[type=bottom&waterlogged=false]',
                    f'{bx},{Y},{bz},minecraft:oak_slab[type=bottom&waterlogged=true]', f'{bx},{Y + 2},{bz},minecraft:stone', f'{bx},{Y + 3},{bz},minecraft:stone', f'{bx},{Y},{bz},minecraft:short_grass',
                    f'{bx},{Y},{bz},minecraft:oak_leaves', f'{bx},{Y},{bz},minecraft:oak_fence', f'{bx},{Y + 1},{bz + 1},minecraft:stone', f'{bx},{Y},{bz},minecraft:lava', f'{bx},{Y - 1},{bz},minecraft:air;{bx},{Y - 2},{bz},minecraft:air'])
    add('tele', None, f'{x},{Y},{z}', f'{tx},{ty},{tz}', b)

# ---- 盯着看：角度从正中慢慢偏开
def aim(px, pz, ex, ez, dy, off, up):
    dx, dz = ex - px, ez - pz
    yaw = math.degrees(math.atan2(dz, dx)) - 90
    pitch = -math.degrees(math.atan2(dy, math.hypot(dx, dz)))
    return f(yaw + off), f(pitch + up)
for _ in range(220):
    px, pz, ex, ez = (f(rnd.uniform(0, 40)) for _ in range(4))
    py = Y + rnd.choice([0, 0, 2, 6])
    d = math.hypot(ex - px, ez - pz)
    lim = math.degrees(math.acos(max(-1, 1 - 0.025 / max(d, .1))))
    yaw, pitch = aim(px, pz, ex, ez, Y + 2.55 - py - 1.62, rnd.uniform(-1.6, 1.6) * lim, rnd.uniform(-.9, .9) * lim)
    head = rnd.choice(['-'] * 6 + ['carved_pumpkin', 'iron_helmet'])
    mx, mz = int((px + ex) / 2), int((pz + ez) / 2)
    b = rnd.choice(['-'] * 4 + [';'.join(f'{mx},{y},{mz},minecraft:{m}' for y in range(Y, Y + 7)) for m in ('stone', 'glass', 'oak_leaves', 'short_grass')])
    add('stare', None, f'{ex},{Y},{ez}', f'{px},{py},{pz},{yaw},{pitch}', head, b)

# ---- 末影人：被盯上到追过来的整个过程（纸带 0.5 时传送正好落在原地，别的会真的传走）
k = 0
for tape in ('0.5', '0.3', '0.7', '0.93'):
    for dist in (3, 6, 12, 15.5, 20, 40, 63, 66):
        ex, ez = 100.5, 100.5
        px = ex + dist
        y1, p1 = aim(px, ez, ex, ez, 2.55 - 1.62, 0, 0)
        look, away = f'{px},{Y},{ez},{y1},{p1}', f'{px},{Y},{ez},{y1 + 180},0'
        add('ender', f'stare{k}', f'{ex},{Y},{ez},0', tape, 120, f'1/{away};20/{look}', '-'); k += 1
        add('ender', f'glance{k}', f'{ex},{Y},{ez},0', tape, 120, f'1/{away};20/{look};{rnd.choice([21, 22, 23, 24, 25, 26, 27, 28])}/{away}', '-'); k += 1

# ---- 末影人：挨打
k = 0
for how in ('arrow', 'player', 'drown', 'generic', 'splash_potion:water', 'splash_potion:harming'):
    for tape in ('0.5', '0.05', '0.12', '0.8', '0.3', '0.3,0.2,0.6,0.7,0.9', '0.02,0.9,0.8,0.6,0.1'):
        add('hurt', f'h{k}', how, tape); k += 1

# ---- 末影人：拿方块、放方块
commands.append('holdable')
THINGS = ['minecraft:grass_block[snowy=false]', 'minecraft:dirt', 'minecraft:stone', 'minecraft:sand', 'minecraft:tnt[unstable=false]', 'minecraft:poppy', 'minecraft:cactus[age=5]', 'minecraft:melon', 'minecraft:oak_log[axis=y]', 'minecraft:carved_pumpkin[facing=east]', 'minecraft:mycelium[snowy=true]']
for _ in range(150):
    ex, ez = f(8 + rnd.random()), f(8 + rnd.random())
    b = []
    for x in range(5, 12):
        for z in range(5, 12):
            for y in range(3):
                if (x, z) != (8, 8) and rnd.random() < (.5 if y == 0 else .25):
                    s = rnd.choice(THINGS[:5] + THINGS[7:])
                    b.append(f"{x},{Y + y},{z},{s.replace(',', '&')}")
    add('take', None, f'{ex},{Y},{ez}', ','.join([str(f(rnd.uniform(0, .12)))] + [str(f(rnd.random())) for _ in range(3)]), ';'.join(b) or '-', '-')
for _ in range(150):
    ex, ez = f(8 + rnd.random()), f(8 + rnd.random())
    b = [f"{x},{Y + y},{z},{rnd.choice(['minecraft:dirt', 'minecraft:stone', 'minecraft:oak_slab[type=bottom&waterlogged=false]', 'minecraft:glass', 'minecraft:short_grass', 'minecraft:water'])}" for x in range(7, 10) for z in range(7, 10) for y in range(2) if rnd.random() < .3 and (x, z) != (8, 8)]
    add('put', None, f'{ex},{Y},{ez}', ','.join([str(f(rnd.uniform(0, .002)))] + [str(f(rnd.random())) for _ in range(3)]), ';'.join(b) or '-', rnd.choice(THINGS).replace(',', '&'))

kinds = run('MonsterDump', 0)
out = os.path.join(root, 'tests', 'fixtures', 'monsters27.json')
with open(out, 'w', encoding='utf-8') as g:
    g.write('{"in": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in inputs.items()) + '\n}')
    for k, v in kinds.items(): g.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    g.write('}\n')
print('写出', out, {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB')
