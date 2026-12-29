#!/usr/bin/env python3
"""
船、盾牌、三叉戟（v38）：让原版服务端跑一遍，写出 tests/fixtures/boat38.json。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,SoundDump,BoatDump}.java
  python3 tools/vanilla/make-boat-fixture.py <服务端本体 jar> <库目录> <类目录>

SEED 换一批，OUT 写到别的文件，测试用 F38=<文件> 读它。
"""
import json, math, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 38)))
Y = -50
inputs = {'boat': {}, 'trident': {}}


def cells(regions):
    """[(x0, x1, y0, y1, z0, z1, 状态)…] 后面的盖住前面的 → 一格一格"""
    out = {}
    for x0, x1, y0, y1, z0, z1, s in regions:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                for z in range(z0, z1 + 1): out[x, y, z] = s
    return ';'.join(f'{x},{y},{z},{s}' for (x, y, z), s in out.items())


def boat(name, regions, at, v=(0, 0, 0), driver=1, n=160, keys=None):
    if keys is None:
        keys, k = [], '-'
        for t in range(n):
            if t % 12 == 0: k = rnd.choice(['f', 'f', 'f', 'fl', 'fr', 'l', 'r', 'b', 'bl', 'lr', 'flr', '-'])
            keys.append(k)
    else: keys = (keys * n)[:n]
    commands.append(f"boat {name} {cells(regions)} {','.join(map(str, at))} {','.join(map(str, v))} {driver} {';'.join(keys)}")
    inputs['boat'][name] = {'in': [regions, list(at), list(v), driver, ';'.join(keys)]}


S = 18
def pool(depth, floor='stone', top='water'): return [(-S, S, Y - 1 - depth, Y - 1 - depth, -S, S, floor), (-S, S, Y - depth, Y - 1, -S, S, top)]
def yaw(): return round(rnd.uniform(-180, 180), 2)


boat('drift', pool(2), (0.5, Y + 0.3, 0.5, yaw()), driver=0, n=80, keys=['-'])
boat('push', pool(2), (0.5, Y - 0.2, 0.5, yaw()), (0.4, 0, -0.3), driver=0, n=80, keys=['-'])
for i in range(4): boat(f'sail{i}', pool(2), (0.5, Y + 0.05, 0.5, yaw()), n=200)
boat('drop', pool(3), (0.5, Y + 6, 0.5, yaw()), n=120)
boat('sink', pool(4), (0.5, Y - 3, 0.5, yaw()), n=160)
boat('sink0', pool(4), (0.5, Y - 3, 0.5, yaw()), driver=0, n=120, keys=['-'])
for f in ('stone', 'ice', 'blue_ice', 'packed_ice', 'slime_block', 'sand', 'soul_sand', 'honey_block'):
    boat('on_' + f, [(-S, S, Y - 1, Y - 1, -S, S, f)], (0.5, Y + 0.01, 0.5, yaw()), n=140)
boat('ice_edge', [(-S, S, Y - 1, Y - 1, -S, 0, 'ice'), (-S, S, Y - 1, Y - 1, 1, S, 'stone')], (0.5, Y, -6.5, 0), n=120, keys=['f', 'f', 'f', 'fl'])
boat('ice_slab', [(-S, S, Y - 1, Y - 1, -S, S, 'blue_ice'), (3, 6, Y, Y, -S, S, 'stone_slab'), (-6, -3, Y, Y, -S, S, 'white_carpet')], (0.5, Y, 0.5, yaw()), n=140)
boat('shore', pool(2) + [(4, S, Y - 1, Y - 1, -S, S, 'sand'), (8, S, Y, Y, -S, S, 'sand')], (0.5, Y, 0.5, -90), n=140)
boat('shore2', pool(1) + [(-S, -3, Y - 1, Y - 1, -S, S, 'grass_block')], (2.5, Y, 0.5, 90), n=140)
boat('off_ledge', [(-S, S, Y - 4, Y - 4, -S, S, 'stone'), (-S, 2, Y - 1, Y - 1, -S, S, 'packed_ice')], (-3.5, Y, 0.5, -90), n=140, keys=['f'])
boat('wall', pool(2) + [(4, 4, Y - 2, Y + 1, -S, S, 'stone')], (0.5, Y, 0.5, -70), n=100, keys=['f'])
boat('lily', pool(1) + [(3, 3, Y, Y, -S, S, 'lily_pad')], (0.5, Y, 0.5, -90), n=60, keys=['f'])
# 一条往东流的河，每 7 格矮一阶
river = [(-S, S, Y - 1, Y - 1, -2, 2, 'stone'), (-S, S, Y, Y, -3, -3, 'stone'), (-S, S, Y, Y, 3, 3, 'stone')] + [(x, x, Y, Y, -2, 2, 'water' if x == -8 else f'water[level={min(7, max(1, x + 8))}]') for x in range(-8, 0)]
boat('river', river, (-6.5, Y + 0.6, 0.5, yaw()), n=120)
boat('river0', river, (-6.5, Y + 0.6, 0.5, yaw()), driver=0, n=120, keys=['-'])
boat('fall', pool(2) + [(0, 1, Y, Y + 6, 0, 1, 'water[level=8]')], (0.7, Y + 2, 0.7, yaw()), n=120)

boat('honey_wall', [(-S, S, Y - 1, Y - 1, -S, S, 'stone'), (1, 1, Y, Y + 11, -2, 3, 'honey_block')], (0.374, Y + 8, 0.5, 0), (0.05, 0, 0), driver=0, n=80, keys=['-'])

for kind in ('oak_boat', 'bamboo_raft', 'oak_chest_boat'):
    for who in ('player', 'pig', 'zombie', 'player,pig', 'player,zombie', 'cow,chicken', 'player,spider'):
        if 'chest' in kind and ',' in who: continue
        commands.append(f'seat {kind} {rnd.choice([0, 37.5, -120, 180, yaw()])} {who}')

KINDS = 'player pig cow sheep chicken zombie skeleton creeper spider slime witch enderman blaze ghast magma_cube wither_skeleton zombified_piglin piglin piglin_brute hoglin zoglin silverfish endermite shulker cave_spider'.split()
for k in KINDS: commands.append('attach ' + k)
for i in range(12): commands.append(f'nudge {rnd.uniform(-.9, .9):.4f} {rnd.uniform(-.9, .9):.4f}')
commands += ['nudge 0.005 -0.009', 'nudge 0 0.4', 'nudge 0 0']
SPOTS = {
    'flat': [(-4, 4, Y - 1, Y - 1, -4, 4, 'stone')], 'water': [(-4, 4, Y - 2, Y - 2, -4, 4, 'stone'), (-4, 4, Y - 1, Y - 1, -4, 4, 'water')], 'air': [],
    'low': [(-4, 4, Y - 2, Y - 2, -4, 4, 'stone')], 'slab': [(-4, 4, Y - 1, Y - 1, -4, 4, 'stone'), (-4, 4, Y, Y, -4, 4, 'stone_slab'), (-1, 1, Y, Y, -1, 1, 'air')],
    'roof': [(-4, 4, Y - 1, Y - 1, -4, 4, 'stone'), (-4, 4, Y + 1, Y + 1, -4, 4, 'stone_slab[type=top]'), (-1, 0, Y + 1, Y + 1, -1, 0, 'air')],
    'shore': [(-4, 4, Y - 2, Y - 2, -4, 4, 'stone'), (-4, 4, Y - 1, Y - 1, -4, 4, 'water'), (1, 4, Y - 1, Y - 1, -4, 4, 'stone')],
    'wall': [(-4, 4, Y - 1, Y - 1, -4, 4, 'stone'), (1, 1, Y, Y + 2, -4, 4, 'stone')], 'fence': [(-4, 4, Y - 1, Y - 1, -4, 4, 'stone'), (1, 1, Y - 1, Y - 1, -4, 4, 'oak_fence')],
    'fences': [(-4, 4, Y - 1, Y - 1, -4, 4, 'stone'), (1, 2, Y, Y, -4, 4, 'oak_fence'), (-2, -1, Y, Y, -4, 4, 'cobblestone_wall')],
}
inputs['leave'] = {}
for spot, r in SPOTS.items():
    for i in range(6):
        at, who, face = (0.5, Y + rnd.choice([0, -0.47, 0.1]), 0.5, yaw()), rnd.choice(['player', 'player', 'pig', 'zombie', 'chicken']), rnd.choice([0, 90, yaw(), yaw()])
        commands.append(f"leave {spot}{i} {cells(r) or '-'} {','.join(map(str, at))} {who} {face}")
        inputs['leave'][f'{spot}{i}'] = {'in': [r, list(at), who, face]}

SHIELD = '{id:shield,count:1}'
WORN = '{id:shield,count:1,components:{damage:330}}'
for i in range(90):
    a = rnd.uniform(0, math.tau)
    d = rnd.choice([0.3, 1, 2, 6])
    kind, by = rnd.choice([('mob_attack', 'zombie'), ('mob_attack', 'zombie:iron_axe'), ('mob_attack', 'piglin_brute:golden_axe'), ('mob_attack', 'zombie:iron_sword'), ('arrow', 'arrow'), ('player_explosion', 'creeper'), ('magic', 'zombie'), ('indirect_magic', 'zombie'), ('fireball', 'zombie'), ('thorns', 'zombie'), ('fall', '-'), ('explosion', '-'), ('falling_anvil', 'zombie'), ('sting', 'zombie'), ('mob_projectile', 'zombie'), ('trident', 'zombie')])
    commands.append(f"block {kind} {yaw()} {rnd.choice([3, 4, 5, 5, 9, 40])} {100.5 + math.cos(a) * d:.3f},{200 + rnd.choice([0, 0, 3])},{100.5 + math.sin(a) * d:.3f} {rnd.choice([1, 2.9, 3, 4.5, 7.99, 15])} {by} {rnd.choice([SHIELD, SHIELD, SHIELD, WORN])}")
# 正好 90° 的边上
for y, x, z in ((0, 101.5, 200.5), (0, 101.5, 100.5), (0, 100.5, 101.5), (0, 100.5, 99.5), (90, 100.5, 101.5), (0, 100.5, 100.5)):
    commands.append(f'block mob_attack {y} 20 {x},200,{z} 4 zombie {SHIELD}')

T = '{id:trident,count:1}'
def loyal(n): return '{id:trident,count:1,components:{enchantments:{levels:{loyalty:%d}}}}' % n


def trident(name, regions, at, v, nbt, owner, n=90):
    commands.append(f"trident {name} {cells(regions) or '-'} {','.join(map(str, at))} {','.join(f'{c:.6f}' for c in v)} {nbt} {','.join(map(str, owner))} {n}")
    inputs['trident'][name] = {'in': [regions, list(at), [round(c, 6) for c in v], nbt, list(owner), n]}


def aim(p, y, s=2.5):
    p, y = math.radians(p), math.radians(y)
    return (-math.sin(y) * math.cos(p) * s, -math.sin(p) * s, math.cos(y) * math.cos(p) * s)


FLOOR = [(-S, S, Y - 1, Y - 1, -S, S, 'stone')]
for i, p in enumerate((0, -30, 40, -80)): trident(f'fly{i}', FLOOR, (0.5, Y + 1.5, 0.5), aim(p, yaw()), T, (0.5, Y, 0.5), 60)
trident('water', pool(4), (0.5, Y + 0.5, 0.5), aim(25, yaw()), T, (0.5, Y, 0.5), 60)
trident('water2', pool(6), (0.5, Y - 3, 0.5), aim(-10, yaw()), T, (0.5, Y, 0.5), 60)
for n in (1, 2, 3):
    trident(f'back{n}', FLOOR, (0.5, Y + 1.5, 0.5), aim(rnd.choice([10, -20]), yaw()), loyal(n), (0.5, Y, 0.5), 90)
    trident(f'home{n}', FLOOR + [(3, 3, Y, Y + 5, -S, S, 'glass')], (6.5, Y + 1.5, 0.5), aim(20, 90 + rnd.uniform(-20, 20)), loyal(n), (-4.5, Y, 2.5), 90)
trident('up', FLOOR, (0.5, Y + 1.5, 0.5), aim(-89, 0), loyal(3), (0.5, Y, 0.5), 140)

for v in ('zombie', 'cow', 'cod', 'turtle', 'axolotl', 'guardian'):
    for n in (1, 3, 5): commands.append(f'impale {n} {v}')
for i, (nbt, v, d) in enumerate([(T, 'cow', 4), (T, 'zombie', 4), (loyal(1), 'cow', 5), ('{id:trident,count:1,components:{enchantments:{levels:{impaling:5}}}}', 'turtle', 4)]): commands.append(f's{i}'.join(['strike ', f' {nbt} {v} {d}']))

for i in range(40):
    commands.append(f"spin {rnd.choice([0, 1, 2, 3, 3])} {yaw()} {round(rnd.uniform(-90, 90), 1)} {rnd.randint(0, 1)} {rnd.uniform(-.3, .3):.3f},{rnd.uniform(-.4, .2):.3f},{rnd.uniform(-.3, .3):.3f} {rnd.choice([5, 9, 10, 11, 30])} {rnd.choice([0, 1, 1])}")

if __name__ == '__main__':
    rows = run('BoatDump')
    out = dict(inputs)
    for k in ('boat', 'trident', 'leave'):
        for n, o in rows[k]: out[k][n]['out'] = o
        miss = [n for n in out[k] if 'out' not in out[k][n]]
        if miss: print('没有结果', k, miss)
    for k in ('seat', 'block', 'spin', 'attach', 'strike', 'impale', 'nudge'): out[k] = rows[k]
    path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'boat38.json')
    json.dump(out, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
    print('写出', path, os.path.getsize(path) // 1024, 'KB', {k: len(v) for k, v in out.items()})
