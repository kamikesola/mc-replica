#!/usr/bin/env python3
"""
骆驼（v50）：让原版服务端跑一遍，写出 tests/fixtures/camel50.json。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,MountDump,CamelDump}.java
  python3 tools/vanilla/make-camel-fixture.py <服务端本体 jar> <库目录> <类目录>

SEED 换一批，OUT 写到别的文件，测试用 F50=<文件> 读它。
"""
import json, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 7)))
Y = -50
S = 24
scenes = {}


def cells(regions):
    out = {}
    for x0, x1, y0, y1, z0, z1, s in regions:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                for z in range(z0, z1 + 1): out[x, y, z] = s
    return ';'.join(f'{x},{y},{z},{s}' for (x, y, z), s in out.items()) or '-'


def yaw(): return round(rnd.uniform(-180, 180), 2)


def ride(name, regions, at, n=140, turn=5, riders=1, nbt='{SaddleItem:{id:saddle,count:1}}', acts=(), dash=.04, walk=.85, sprint=.4):
    look, tilt, keys, going, fast = at[3], 0, [], 1, 0
    acts = dict(acts)
    for t in range(n):
        look += rnd.uniform(-turn, turn)
        tilt = max(-90, min(90, tilt + rnd.uniform(-8, 8)))
        if rnd.random() < .06: going = 1 if rnd.random() < walk else rnd.choice([0, -1])
        if rnd.random() < .06: fast = 1 if rnd.random() < sprint else 0
        left = rnd.choice([0, 0, 0, 0, 1, -1])
        jump = rnd.randint(0, 100) if rnd.random() < dash and t else -1
        keys.append(f'{left * .98:g},{going * .98:g},{look:.2f},{tilt:.2f},{jump},{1 if fast and going > 0 else 0},{acts.get(t, 0)}')
    commands.append(f"hump {name} {cells(regions)} {','.join(map(str, at))} {nbt} {riders} {';'.join(keys)}")
    scenes[name] = [regions, list(at), nbt, riders, ';'.join(keys)]


FLOOR = [(-S, S, Y - 1, Y - 1, -S, S, 'stone')]
for i in range(4): ride(f'flat{i}', FLOOR, (0.5, Y, 0.5, yaw()), riders=1 + i % 2)
for i in range(4): ride(f'sit{i}', FLOOR, (0.5, Y, 0.5, yaw()), n=260, riders=1 + i % 2, acts={rnd.randint(5, 30): 1, 120 + rnd.randint(0, 30): rnd.choice([1, 2, 3]), 200: rnd.choice([1, 3])}, walk=.5)
ride('stairs', FLOOR + [(x, S, Y + x // 3 - 1, Y + x // 3 - 1, -S, S, 'stone') for x in (3, 6, 9)], (0.5, Y, 0.5, -90), turn=2)
ride('fence', FLOOR + [(5, 5, Y, Y, -S, S, 'oak_fence'), (10, 10, Y, Y + 1, -S, S, 'stone')], (0.5, Y, 0.5, -90), turn=1, walk=1)
for f in ('ice', 'soul_sand', 'honey_block', 'slime_block', 'sand', 'cobweb'): ride(f, [(-S, S, Y - 1, Y - 1, -S, S, f if f != 'cobweb' else 'stone')] + ([(4, 6, Y, Y, -S, S, f)] if f == 'cobweb' else []), (0.5, Y, 0.5, yaw() if f != 'cobweb' else -90), turn=3, dash=.08)
ride('cliff', [(-S, 2, Y - 1, Y - 1, -S, S, 'stone'), (3, S, Y - 10, Y - 10, -S, S, 'stone')], (0.5, Y, 0.5, -90), n=100, turn=2, walk=1)
ride('water', [(-S, S, Y - 1, Y - 1, -S, S, 'stone'), (3, 14, Y - 3, Y - 3, -S, S, 'stone'), (3, 14, Y - 2, Y - 1, -S, S, 'water')], (0.5, Y, 0.5, -90), turn=1, walk=1, acts={90: 1})
ride('nosaddle', FLOOR, (0.5, Y, 0.5, yaw()), n=40, nbt='{}')
ride('alone', FLOOR, (0.5, Y, 0.5, yaw()), n=130, riders=0, acts={3: 1, 60: 2})
ride('fallsit', FLOOR, (0.5, Y + 5, 0.5, yaw()), n=80, acts={2: 1})

SAD = '{SaddleItem:{id:saddle,count:1}%s}'
for nbt in ('{}', SAD % '', '{Age:-20000}', '{Age:3000}', '{InLove:300}', '{Health:20f}', '{Health:20f,Age:3000}', SAD % ',Health:31f,InLove:300'):
    for item in ('-', '{id:saddle,count:1}', '{id:cactus,count:5}', '{id:stick,count:3}', '{id:iron_horse_armor,count:1}'):
        for sneak in (0, 1):
            for sit in (0, 1): commands.append(f'tap {nbt} {item} {sneak} {sit}')
for nbt in ('{}', '{Age:-100}'):
    for sit in (0, 1): commands.append(f'measure {nbt} {sit}')
for hp in (1, 5, 0): commands.append(f'bump {hp}')
GROUND = [(-6, 6, Y - 1, Y - 1, -6, 6, 'stone')]
for i in range(30):
    r = GROUND + [(x, x, Y + y, Y + y, z, z, rnd.choice(['stone', 'stone', 'stone_slab', 'oak_fence', 'water', 'white_carpet'])) for x in range(-4, 5) for z in range(-4, 5) for y in (0, 1) if max(abs(x), abs(z)) > 1 and rnd.random() < .45]
    at = (0.5 + rnd.uniform(-.1, .1), Y, 0.5 + rnd.uniform(-.1, .1), yaw())
    commands.append(f"off off{i} {cells(r)} {','.join(map(str, at))} {i % 2}")
    scenes[f'off{i}'] = [r, list(at), i % 2]

kinds = run('CamelDump')
out = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'camel50.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"scenes": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in scenes.items()) + '\n}')
    for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    f.write('}\n')
print('写出', out, {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB')
