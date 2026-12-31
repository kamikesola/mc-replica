#!/usr/bin/env python3
"""
拴绳、羊驼、雪傀儡、流浪商人多久来一次（v51）：让原版服务端跑一遍，写出 tests/fixtures/lead51.json。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,CamelDump,LeadDump}.java
  python3 tools/vanilla/make-lead-fixture.py <服务端本体 jar> <库目录> <类目录>

SEED 换一批，OUT 写到别的文件，测试用 F51=<文件> 读它。
"""
import json, math, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 51)))
Y, S = -50, 20
scenes = {}
FLOOR = [(-S, S, Y - 1, Y - 1, -S, S, 'stone')]


def cells(regions):
    out = {}
    for x0, x1, y0, y1, z0, z1, s in regions:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                for z in range(z0, z1 + 1): out[x, y, z] = s
    return ';'.join(f'{x},{y},{z},{s}' for (x, y, z), s in out.items()) or '-'


def pull(name, regions, start, path):
    keys = ';'.join(','.join(f'{v:.3f}' for v in p) for p in path)
    commands.append(f"pull {name} {cells(regions)} {','.join(map(str, start))} {keys}")
    scenes[name] = [regions, list(start), keys]


# 牵着的人一路走，绳子时紧时松；有的走得太快就断了
for i in range(14):
    a, speed = rnd.uniform(-3.14, 3.14), rnd.choice([.12, .2, .25, .3, .45])
    x, y, z, path = .5 + math.cos(a) * rnd.uniform(4, 8), Y, .5 + math.sin(a) * rnd.uniform(4, 8), []
    for t in range(90):
        a += rnd.uniform(-.15, .15)
        x, z = max(-18, min(18, x + math.cos(a) * speed)), max(-18, min(18, z + math.sin(a) * speed))
        if rnd.random() < .05: y = Y + rnd.choice([0, 0, 2, 5, -2])
        path.append((x, y, z))
    extra = [[], [], [(x, x, Y, Y, z, z, 'stone') for x in range(-8, 9) for z in range(-8, 9) if rnd.random() < .08], [(-S, S, Y - 1, Y - 1, -S, S, 'ice')], [(4, 10, Y - 1, Y - 1, -S, S, 'water'), (4, 10, Y - 2, Y - 2, -S, S, 'stone')]][i % 5]
    pull(f'walk{i}', FLOOR + extra, (.5, Y, .5, round(rnd.uniform(-180, 180), 2)), path)
# 吊起来：人在头顶上
for i in range(4): pull(f'hang{i}', FLOOR, (.5, Y, .5, 0), [(.5 + rnd.uniform(-1, 1) * i, Y + 6.2 + i * .9 + t * .02 * i, .5) for t in range(70)])
# 一下子走远：断了
for i in range(4): pull(f'snap{i}', FLOOR, (.5, Y, .5, 0), [(.5 + max(0, t - 5) * rnd.choice([1.1, 1.5]), Y, .5 + rnd.uniform(-1, 1)) for t in range(30)])

for nbt in ('{}', '{Tame:1b}', '{Tame:1b,ChestedHorse:1b,Strength:3}', '{Tame:1b,Age:-20000}', '{Age:-20000}', '{Tame:1b,Age:3000}', '{Tame:1b,Health:5f}', '{Temper:28}', '{Tame:1b,body_armor_item:{id:red_carpet,count:1}}', '{Tame:1b,InLove:300}'):
    for item in ('-', '{id:wheat,count:3}', '{id:hay_block,count:3}', '{id:chest,count:2}', '{id:red_carpet,count:2}', '{id:moss_carpet,count:2}', '{id:saddle,count:1}', '{id:stick,count:3}'):
        for sneak in (0, 1): commands.append(f'tap {nbt} {item} {sneak} {rnd.randint(1, 99999)}')
for i in range(40):
    mk = lambda: f'{{Tame:1b,Strength:{rnd.randint(1, 5)},Variant:{rnd.randint(0, 3)},attributes:[{{id:max_health,base:{rnd.randint(15, 30)}}},{{id:movement_speed,base:{rnd.uniform(.11, .33):.4f}}},{{id:jump_strength,base:{rnd.uniform(.4, 1):.4f}}}]}}'
    commands.append(f'foal {mk()} {mk()} {rnd.randint(1, 99999)}')
for i in range(40): commands.append(f'born {rnd.randint(1, 99999)}')
for nbt in ('{Health:30f}', '{Health:30f,Age:-20000}'):
    for far in (2, 5.9, 6, 6.1, 7, 8.5, 12, 20):
        for soft in (1, .2): commands.append(f'fall {nbt} {far} {soft}')
for nbt in ('{}', '{Age:-20000}'):
    for a in (0, 37.5, 90, -120, 180): commands.append(f'seat {nbt} {a}')
for kind in ('spit', 'toss'):
    for i in range(40):
        a, far = rnd.uniform(-3.14, 3.14), rnd.uniform(1, 14)
        commands.append(f'{kind} 100.5,200,100.5,{rnd.uniform(-180, 180):.2f} {100.5 + math.cos(a) * far:.3f},{200 + rnd.uniform(-4, 4):.3f},{100.5 + math.sin(a) * far:.3f}')
for i in range(60):
    n = rnd.randint(2, 12)
    near = rnd.choice([3, 6, 10, 14])
    rows, tail = [], set()
    for k in range(n):
        free = [j for j in range(k) if j not in tail]
        lead = rnd.choice(free) if free and rnd.random() < .5 else -1
        tied = int(lead < 0 and rnd.random() < .35)
        if lead >= 0: tail.add(lead)
        rows.append(f'{100.5 + rnd.uniform(-near, near):.4f},{100.5 + rnd.uniform(-near, near):.4f},{tied},{lead}')
    commands.append('queue ' + ';'.join(rows))
# 一长队，看最多几只
commands.append('queue ' + ';'.join(f'{100.5 + k * 2.5:.2f},100.5,{int(k == 0)},{k - 1}' for k in range(12)) + ';130.5,102.5,0,-1')
for i in range(40):
    r = [(x, x, Y - 1, Y - 1, z, z, rnd.choice(['stone', 'grass_block', 'ice', 'stone_slab', 'oak_leaves', 'water', 'air', 'packed_ice', 'soul_sand', 'mud', 'barrier'])) for x in range(-2, 3) for z in range(-2, 3)]
    r += [(x, x, Y, Y, z, z, 'white_carpet') for x in range(-1, 2) for z in range(-1, 2) if rnd.random() < .15]
    at = (.5 + rnd.uniform(-.5, .5), Y + rnd.choice([0, 0, 0, .3]), .5 + rnd.uniform(-.5, .5))
    commands.append(f"trail trail{i} {cells(r)} {','.join(f'{v:.3f}' for v in at)}")
    scenes[f'trail{i}'] = [r, [round(v, 3) for v in at]]
for i in range(6): commands.append(f'visits {rnd.randint(1, 99999)} 1000000')

kinds = run('LeadDump')
out = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'lead51.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"scenes": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in scenes.items()) + '\n}')
    for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    f.write('}\n')
print('写出', out, {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB')
