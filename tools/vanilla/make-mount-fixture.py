#!/usr/bin/env python3
"""
骑猪、骑炽足兽（v49）：让原版服务端跑一遍，写出 tests/fixtures/mounts49.json。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,PetDump,MountDump}.java
  python3 tools/vanilla/make-mount-fixture.py <服务端本体 jar> <库目录> <类目录>

SEED 换一批，OUT 写到别的文件，测试用 F49=<文件> 读它。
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


def trot(name, kind, regions, at, n=120, turn=6, boost=.02, stick=1, nbt='{Saddle:1b}'):
    look, steps = at[3], []
    for t in range(n):
        look += rnd.uniform(-turn, turn)
        steps.append(f'{look:.2f},{1 if rnd.random() < boost else 0}')
    seed = rnd.randrange(1 << 40)
    commands.append(f"trot {name} {cells(regions)} {kind} {','.join(map(str, at))} {nbt} {stick} {seed} {';'.join(steps)}")
    scenes[name] = [regions, kind, list(at), nbt, stick, ';'.join(steps)]


def yaw(): return round(rnd.uniform(-180, 180), 2)


FLOOR = [(-S, S, Y - 1, Y - 1, -S, S, 'stone')]
STAIRS = FLOOR + [(x, S, Y + x // 3 - 1, Y + x // 3 - 1, -S, S, 'stone') for x in (3, 6, 9)]
LAKE = [(-S, S, Y - 4, Y - 4, -S, S, 'stone'), (-S, S, Y - 3, Y - 1, -S, S, 'lava')]
for kind in ('pig', 'strider'):
    for i in range(2): trot(f'{kind}_flat{i}', kind, FLOOR, (0.5, Y, 0.5, yaw()))
    trot(f'{kind}_stairs', kind, STAIRS, (0.5, Y, 0.5, -90), turn=2)
    trot(f'{kind}_slabs', kind, FLOOR + [(3, 5, Y, Y, -S, S, 'stone_slab'), (6, 8, Y, Y, -S, S, 'stone'), (9, 9, Y, Y + 1, -S, S, 'stone')], (0.5, Y, 0.5, -90), turn=1, n=90)
    trot(f'{kind}_fence', kind, FLOOR + [(5, 5, Y, Y, -S, S, 'oak_fence')], (0.5, Y, 0.5, -90), n=70)
    for f in ('ice', 'soul_sand', 'honey_block', 'slime_block', 'cobweb'): trot(f'{kind}_{f}', kind, [(-S, S, Y - 1, Y - 1, -S, S, f if f != 'cobweb' else 'stone')] + ([(4, 6, Y, Y, -S, S, f)] if f == 'cobweb' else []), (0.5, Y, 0.5, yaw() if f != 'cobweb' else -90), n=90, turn=3)
    trot(f'{kind}_cliff', kind, [(-S, 2, Y - 1, Y - 1, -S, S, 'stone'), (3, S, Y - 13, Y - 13, -S, S, 'stone')], (0.5, Y, 0.5, -90), n=90, turn=2)
    trot(f'{kind}_water', kind, [(-S, S, Y - 1, Y - 1, -S, S, 'stone'), (3, 14, Y - 3, Y - 3, -S, S, 'stone'), (3, 14, Y - 2, Y - 1, -S, S, 'water')], (0.5, Y, 0.5, -90), turn=1, n=120)
    trot(f'{kind}_nostick', kind, FLOOR, (0.5, Y, 0.5, yaw()), n=20, stick=0)
    trot(f'{kind}_nosaddle', kind, FLOOR, (0.5, Y, 0.5, yaw()), n=20, nbt='{}')
for i in range(2): trot(f'lake{i}', 'strider', LAKE, (0.5, Y, 0.5, yaw()), n=160)
trot('shore', 'strider', LAKE + [(6, S, Y - 1, Y - 1, -S, S, 'netherrack'), (10, S, Y, Y, -S, S, 'netherrack')], (0.5, Y, 0.5, -90), turn=1)
trot('enter', 'strider', LAKE + [(-S, 4, Y - 1, Y - 1, -S, S, 'netherrack')], (0.5, Y, 0.5, -90), turn=1)
trot('high', 'strider', LAKE + [(-S, 4, Y - 1, Y + 1, -S, S, 'netherrack')], (0.5, Y + 2, 0.5, -90), turn=1)
trot('sunk', 'strider', LAKE, (0.5, Y - 2.6, 0.5, yaw()), n=100)
trot('fall', 'strider', LAKE, (0.5, Y + 7, 0.5, yaw()), n=80)
trot('flows', 'strider', [(-S, S, Y - 2, Y - 2, -S, S, 'stone')] + [(x, x, Y - 1, Y - 1, -S, S, 'lava[level=%d]' % (max(0, min(7, x // 2))) if x < 16 else 'stone') for x in range(-S, S + 1)], (-4.5, Y, 0.5, -90), turn=1)
trot('deepflow', 'strider', [(-S, S, Y - 4, Y - 4, -S, S, 'stone'), (-S, S, Y - 3, Y - 2, -S, S, 'lava')] + [(x, x, Y - 1, Y - 1, -S, S, 'lava[level=%d]' % (2 * (abs(x) % 4))) for x in range(-S, S + 1)], (0.5, Y, 0.5, -90), turn=2)
trot('mixed', 'strider', LAKE + [(x, x, Y - 1, Y - 1, z, z, rnd.choice(['netherrack', 'magma_block', 'soul_sand', 'air', 'lava[level=2]'])) for x in range(-12, 13) for z in range(-12, 13) if rnd.random() < .3], (0.5, Y, 0.5, yaw()), n=200)

SADDLES = ['{}', '{Saddle:1b}', '{Age:-20000}', '{Age:-20000,Saddle:1b}', '{Age:3000}', '{InLove:300}', '{Saddle:1b,InLove:300}']
for kind, food in (('pig', ['carrot', 'potato', 'beetroot', 'warped_fungus']), ('strider', ['warped_fungus', 'crimson_fungus', 'carrot'])):
    for nbt in SADDLES:
        for item in ('-', 'saddle', 'stick', 'carrot_on_a_stick', *food):
            for sneak in (0, 1): commands.append(f"touch {kind} {nbt} {'-' if item == '-' else '{id:%s,count:%d}' % (item, 1 if item in ('saddle', 'carrot_on_a_stick') else 5)} {sneak}")
for kind in ('pig', 'strider'):
    for st, top in (('carrot_on_a_stick', 25), ('warped_fungus_on_a_stick', 100)):
        for d in (0, 5, top - 8, top - 7, top - 6, top - 2, top - 1): commands.append(f'flick {kind} {st} {d}')
    for nbt in ('{}', '{Age:-100}'):
        commands.append(f'size {kind} {nbt}')
        commands.append(f'sit {kind} {nbt} 37')
for kind in ('pig', 'strider'):
    for f in ('stone', 'lava', 'hay_block', 'slime_block', 'water', 'honey_block'):
        if kind == 'pig' and f == 'water': continue  # 掉过去了，一直掉到底
        for h in (2.5, 4, 4.5, 5.5, 7.25, 13, 21.6): commands.append(f'plunge {kind} {f} {h}')
GROUND = [(-5, 5, Y - 1, Y - 1, -5, 5, 'stone')]
for i in range(40):
    kind = rnd.choice(['pig', 'strider'])
    r = rnd.choice([GROUND, GROUND, [(-5, 5, Y - 2, Y - 2, -5, 5, 'stone'), (-5, 5, Y - 1, Y - 1, -5, 5, 'lava')] + [(x, x, Y - 1, Y - 1, z, z, 'stone') for x in range(-3, 4) for z in range(-3, 4) if rnd.random() < .5], GROUND + [(0, 0, Y - 1, Y - 1, 0, 0, 'stone')]])
    r = r + [(x, x, Y + y, Y + y, z, z, rnd.choice(['stone', 'stone', 'stone_slab', 'oak_fence', 'cactus', 'water', 'white_carpet'])) for x in range(-2, 3) for z in range(-2, 3) for y in (0, 1) if (x or z) and rnd.random() < .5]
    at, look = (0.5 + rnd.uniform(-.3, .3), Y, 0.5 + rnd.uniform(-.3, .3), yaw()), yaw()
    commands.append(f"drop off{i} {cells(r)} {kind} {','.join(map(str, at))} {look}")
    scenes[f'off{i}'] = [r, kind, list(at), look]

kinds = run('MountDump')
out = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'mounts49.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"scenes": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in scenes.items()) + '\n}')
    for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    f.write('}\n')
print('写出', out, {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB')
