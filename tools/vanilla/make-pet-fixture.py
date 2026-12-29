#!/usr/bin/env python3
"""
马、狼、猫（v39）：让原版服务端跑一遍，写出 tests/fixtures/pets39.json。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,BoatDump,PetDump}.java
  python3 tools/vanilla/make-pet-fixture.py <服务端本体 jar> <库目录> <类目录>

SEED 换一批，OUT 写到别的文件，测试用 F39=<文件> 读它。
"""
import json, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 7)))
Y = -50
S = 24
OWN = 'Owner:[I;0,1,0,2]'
OTHER = 'Owner:[I;0,1,0,9]'
inputs = {'ride': {}, 'warp': {}, 'off': {}}


def cells(regions):
    """[(x0, x1, y0, y1, z0, z1, 状态)…] 后面的盖住前面的 → 一格一格"""
    out = {}
    for x0, x1, y0, y1, z0, z1, s in regions:
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                for z in range(z0, z1 + 1): out[x, y, z] = s
    return ';'.join(f'{x},{y},{z},{s}' for (x, y, z), s in out.items()) or '-'


def yaw(): return round(rnd.uniform(-180, 180), 2)
def attrs(speed=None, jump=None):
    return '{SaddleItem:{id:saddle,count:1},Tame:1b,attributes:[{id:movement_speed,base:%.6fd},{id:jump_strength,base:%.6fd}]}' % (speed or rnd.uniform(.1125, .3375), jump or rnd.uniform(.4, 1))


def ride(name, regions, at, kind='horse', nbt=None, n=140, keys=None, turn=6):
    """keys：[(左右, 前后, 跳多大)]，一直轮；不写就随便按"""
    nbt = nbt or attrs(*((0.175, 0.5) if kind == 'donkey' else ()))
    steps, look, (l, f) = [], at[3], (0, 0)
    for t in range(n):
        jump = -1
        if keys: l, f, jump = keys[t % len(keys)]
        else:
            if t % 14 == 0: l, f = rnd.choice([(0, .98), (0, .98), (0, .98), (.98, .98), (-.98, .98), (.98, 0), (0, -.98), (0, 0)])
            if rnd.random() < .06: jump = rnd.choice([0, 20, 55, 89, 90, 100])
            look += rnd.uniform(-turn, turn)
        steps.append(f'{l},{f},{look:.2f},{jump}')
    commands.append(f"ride {name} {cells(regions)} {kind} {','.join(map(str, at))} {nbt} {';'.join(steps)}")
    inputs['ride'][name] = {'in': [regions, kind, list(at), nbt, ';'.join(steps)]}


FLOOR = [(-S, S, Y - 1, Y - 1, -S, S, 'stone')]
GO = [(0, .98, -1)]
for i in range(3): ride(f'flat{i}', FLOOR, (0.5, Y, 0.5, yaw()))
ride('ass', FLOOR, (0.5, Y, 0.5, yaw()), 'donkey')
ride('stairs', FLOOR + [(x, S, Y + x // 3 - 1, Y + x // 3 - 1, -S, S, 'stone') for x in (3, 6, 9)], (0.5, Y, 0.5, -90), keys=GO)
ride('slabs', FLOOR + [(3, 5, Y, Y, -S, S, 'stone_slab'), (6, 8, Y, Y, -S, S, 'stone'), (9, 9, Y, Y + 1, -S, S, 'stone')], (0.5, Y, 0.5, -90), keys=GO, n=90)
ride('fence', FLOOR + [(5, 5, Y, Y, -S, S, 'oak_fence')], (0.5, Y, 0.5, -90), nbt=attrs(.2, .7), keys=GO * 12 + [(0, .98, 100)] + GO * 40, n=100)
ride('over', FLOOR + [(9, 9, Y, Y, -S, S, 'oak_fence')], (0.5, Y, 0.5, -90), nbt=attrs(.3, 1), keys=GO * 14 + [(0, .98, 100)] + GO * 60, n=75)
ride('low', FLOOR + [(3, 6, Y + 1, Y + 1, -S, S, 'stone_slab[type=top]'), (7, S, Y + 1, Y + 1, -S, S, 'stone')], (0.5, Y, 0.5, -90), keys=GO, n=60)
for f in ('ice', 'soul_sand', 'honey_block', 'slime_block'): ride('on_' + f, [(-S, S, Y - 1, Y - 1, -S, S, f)], (0.5, Y, 0.5, yaw()), n=110)
ride('water', [(-S, S, Y - 1, Y - 1, -S, S, 'stone'), (3, 14, Y - 3, Y - 3, -S, S, 'stone'), (3, 14, Y - 2, Y - 1, -S, S, 'water')], (0.5, Y, 0.5, -90), keys=GO, n=140)
ride('deep', [(-S, S, Y - 5, Y - 5, -S, S, 'stone'), (-S, S, Y - 4, Y - 1, -S, S, 'water')], (0.5, Y + 1, 0.5, yaw()), n=100)
ride('cliff', [(-S, 2, Y - 1, Y - 1, -S, S, 'stone'), (3, S, Y - 13, Y - 13, -S, S, 'stone')], (0.5, Y, 0.5, -90), keys=GO, n=90)
ride('hop', FLOOR, (0.5, Y, 0.5, 30), nbt=attrs(.1, 1), keys=[(0, 0, 100)] + [(0, 0, -1)] * 40, n=80)
ride('bare', FLOOR, (0.5, Y, 0.5, 30), nbt='{Tame:1b}', keys=[(0, .98, 100)] + GO * 20, n=30)
# 从 NBT 读进来的效果不会自己去改速度属性（存档里属性那边另外记着），所以两边都写上
SLOW = ',modifiers:[{id:"minecraft:effect.slowness",amount:-0.30000001192092896d,operation:"add_multiplied_total"}]}'
ride('lame', FLOOR, (0.5, Y, 0.5, 30), nbt=attrs(.2, .7).replace('},{id:jump_strength', SLOW + ',{id:jump_strength')[:-1] + ',active_effects:[{id:jump_boost,amplifier:1,duration:900},{id:slowness,amplifier:1,duration:900}]}', n=80)

# ---- 右键
def use(kind, nbt, item, sneak=0, seeds=1):
    for _ in range(seeds): commands.append(f'use {kind} {nbt} {item} {sneak} {rnd.randrange(1 << 40)}')
def it(name, n=5, extra=''): return '{id:%s,count:%d%s}' % (name, n, extra)


HAY = ['sugar', 'wheat', 'apple', 'hay_block', 'golden_carrot', 'golden_apple', 'enchanted_golden_apple', 'carrot', 'stick']
SADDLE = 'SaddleItem:{id:saddle,count:1}'
for food in HAY:
    for nbt in ('{Tame:1b}', '{Tame:0b}', '{Tame:1b,Health:5.0f}', '{Tame:0b,Health:5.0f,Temper:50}', '{Tame:1b,Age:-20000}', '{Tame:0b,Age:-20000}', '{Tame:0b,Temper:99}', '{Tame:0b,Temper:100}', '{Tame:1b,Age:4000}', '{Tame:1b,InLove:300}'):
        use(rnd.choice(['horse', 'donkey']), nbt.replace('Health:5.0f', 'attributes:[{id:max_health,base:24d}],Health:5.0f'), it(food))
for kind in ('horse', 'donkey'):
    for nbt in ('{Tame:1b}', '{Tame:0b}', '{Tame:1b,%s}' % SADDLE, '{Tame:1b,Age:-20000}', '{Tame:0b,Age:-20000}', '{Tame:1b,ChestedHorse:1b}'):
        for item in ('-', it('saddle', 1), it('iron_horse_armor', 1), it('chest'), it('stick')):
            use(kind, nbt, item)
            if item in ('-', it('iron_horse_armor', 1)): use(kind, nbt, item, 1)
use('horse', '{Tame:1b,body_armor_item:{id:golden_horse_armor,count:1}}', it('diamond_horse_armor', 1))
for a in ('leather', 'golden', 'diamond'): use('horse', '{Tame:1b}', it(a + '_horse_armor', 1))

TAME = '{%s,Health:%s,attributes:[{id:max_health,base:40d}]%s}'
def tame(hp=40, extra='', who=OWN): return TAME % (who, f'{hp}.0f', extra)


for _ in range(12): use('wolf', '{}', it('bone'))
use('wolf', '{AngerTime:400}', it('bone'))
MEAT = ['beef', 'cooked_beef', 'chicken', 'cooked_mutton', 'rotten_flesh', 'rabbit_stew', 'cod', 'bread', 'stick', 'bone']
for m in MEAT:
    n = 1 if m == 'rabbit_stew' else 5
    for nbt in ('{}', tame(), tame(11), tame(39), tame(40, ',Sitting:1b'), tame(40, ',Age:-20000'), tame(12, ',Age:-20000'), tame(40, ',Age:3000'), tame(40, '', OTHER)): use('wolf', nbt, it(m, n))
ARMOR = ',body_armor_item:{id:wolf_armor,count:1%s}'
for nbt in (tame(), tame(40, ',Sitting:1b'), tame(40, '', OTHER), '{}', tame(40, ',Age:-9000'), tame(40, ARMOR % ''), tame(40, ARMOR % ',components:{damage:40}'), tame(40, ARMOR % ',components:{damage:3}' + ',Sitting:1b')):
    for item in ('-', it('red_dye'), it('blue_dye'), it('wolf_armor', 1), it('shears', 1), it('armadillo_scute')): use('wolf', nbt, item)

for _ in range(12): use('cat', '{}', it(rnd.choice(['cod', 'salmon'])))
def cat(hp=10, extra='', who=OWN): return '{%s,Health:%s.0f%s}' % (who, hp, extra)
for m in ('cod', 'salmon', 'cooked_cod', 'red_dye', 'white_dye', '-', 'stick'):
    for nbt in ('{}', cat(), cat(3), cat(9), cat(10, ',Sitting:1b'), cat(10, ',Age:-20000'), cat(3, ',Age:-20000'), cat(10, '', OTHER), cat(10, ',Age:3000')): use('cat', nbt, m if m == '-' else it(m))

# ---- 生宝宝、刚刷出来
def stat(): return '{Tame:1b,Variant:%d,attributes:[{id:max_health,base:%dd},{id:movement_speed,base:%.6fd},{id:jump_strength,base:%.6fd}]}' % (rnd.randrange(7) | rnd.randrange(5) << 8, rnd.randint(15, 30), rnd.uniform(.1125, .3375), rnd.uniform(.4, 1))
def ass(): return '{Tame:1b,attributes:[{id:max_health,base:%dd}]}' % rnd.randint(15, 30)
for i in range(24):
    a, b = rnd.choice([('horse', 'horse'), ('horse', 'horse'), ('horse', 'donkey'), ('donkey', 'horse'), ('donkey', 'donkey')])
    commands.append(f"foal {a} {stat() if a == 'horse' else ass()} {b} {stat() if b == 'horse' else ass()} {rnd.randrange(1 << 40)}")
WOLVES = ['pale', 'spotted', 'snowy', 'black', 'ashen', 'rusty', 'woods', 'chestnut', 'striped']
CATS = ['tabby', 'black', 'red', 'siamese', 'british_shorthair', 'calico', 'persian', 'ragdoll', 'white', 'jellie', 'all_black']
def pup(kind, who=OWN):
    v = rnd.choice(WOLVES if kind == 'wolf' else CATS)
    return '{%s,variant:%s,CollarColor:%db}' % (who, v, rnd.randrange(16))
for kind in ('wolf', 'cat'):
    for i in range(8): commands.append(f'foal {kind} {pup(kind)} {kind} {pup(kind)} {rnd.randrange(1 << 40)}')
for kind in ('horse', 'donkey', 'mule'):
    for i in range(12): commands.append(f'roll {kind} {rnd.randrange(1 << 40)}')
commands.append('biomes')

# ---- 挨打、摔
for i in range(40):
    kind = rnd.choice(['horse', 'wolf', 'wolf'])
    a = rnd.choice(['', *[f'body_armor_item:{{id:{m}_horse_armor,count:1}}' for m in ('leather', 'iron', 'golden', 'diamond')]]) if kind == 'horse' else rnd.choice(['', 'body_armor_item:{id:wolf_armor,count:1,components:{damage:%d}}' % rnd.choice([0, 0, 15, 30, 60, 63])])
    own = OWN + ',' if kind == 'wolf' else ''
    commands.append(f"hurt {kind} {{{own}Health:{40 if kind == 'wolf' else 30}.0f,attributes:[{{id:max_health,base:{40 if kind == 'wolf' else 30}d}}]{',' + a if a else ''}}} {rnd.choice(['mob_attack', 'mob_attack', 'mob_attack', 'fall', 'magic', 'on_fire', 'cactus', 'drown', 'generic_kill', 'explosion'])} {rnd.choice([1, 2.5, 4, 7, 12.5])}")
for kind in ('horse', 'donkey', 'wolf', 'cat', 'ocelot', 'cow'):
    for h in (3, 4.5, 6, 7.5, 12): commands.append(f'fall {kind} {{}} {h} {rnd.choice([1, 1, .2])}')

for who in ('creeper', 'ghast', 'armor_stand', 'zombie', 'skeleton', 'cow', 'horse', 'cat', 'wolf', 'ocelot', 'iron_golem', 'enderman'): commands.append(f'want {who} {{}}')
for who, nbt in (('horse', '{Tame:1b}'), ('donkey', '{Tame:1b}'), ('cat', '{%s}' % OWN), ('cat', '{%s}' % OTHER), ('wolf', '{%s}' % OWN), ('wolf', '{%s}' % OTHER)): commands.append(f'want {who} {nbt}')

for i in range(36): commands.append(f"buck {rnd.choice(['horse', 'donkey'])} {rnd.choice([0, 5, 30, 60, 95, 100])} {rnd.randrange(1 << 40)}")

GROUND = [(-6, 6, Y - 1, Y - 1, -6, 6, 'stone')]
for i in range(26):
    name, r = rnd.choice([('open', GROUND), ('hole', GROUND + [(-6, 0, Y - 1, Y - 1, -6, 6, 'air')]), ('leaves', [(-6, 6, Y - 1, Y - 1, -6, 6, 'oak_leaves')]), ('rough', GROUND + [(x, x, Y, Y, z, z, rnd.choice(['stone', 'stone_slab', 'cactus', 'oak_fence', 'water', 'white_carpet'])) for x in range(-4, 5) for z in range(-4, 5) if rnd.random() < .6]),
                          ('steps', GROUND + [(1, 6, Y, Y, -6, 6, 'stone')]), ('pond', [(-6, 6, Y - 2, Y - 2, -6, 6, 'stone'), (-6, 6, Y - 1, Y - 1, -6, 6, 'water'), (2, 2, Y - 1, Y - 1, -6, 6, 'stone')])])
    name += str(i)
    at, o, s = (rnd.choice([12.5, 15.5, 11.2]), Y, 0.5), (0.5, Y, 0.5), rnd.randrange(1 << 40)
    commands.append(f"warp {name} {cells(r)} {','.join(map(str, at))} {','.join(map(str, o))} {s}")
    inputs['warp'][name] = {'in': [r, list(at), list(o), str(s)]}

for kind in ('horse', 'donkey', 'mule', 'skeleton_horse'):
    for y in (0, 77.5, -140): commands.append(f'sit {kind} {{}} {y}')
SPOTS = {
    'flat': GROUND, 'air': [], 'water': [(-4, 4, Y - 1, Y - 1, -4, 4, 'water')],
    'wall': GROUND + [(1, 1, Y, Y + 2, -4, 4, 'stone')], 'walls': GROUND + [(1, 1, Y, Y + 2, -4, 4, 'stone'), (-1, -1, Y, Y + 2, -4, 4, 'stone')],
    'step': GROUND + [(1, 6, Y, Y, -6, 6, 'stone')], 'slab': GROUND + [(1, 6, Y, Y, -6, 6, 'stone_slab')], 'fence': GROUND + [(1, 1, Y, Y, -6, 6, 'oak_fence')],
    'roof': GROUND + [(1, 6, Y + 1, Y + 1, -6, 6, 'stone_slab[type=top]'), (-6, -1, Y + 1, Y + 1, -6, 6, 'stone')], 'low': [(-6, 6, Y - 2, Y - 2, -6, 6, 'stone'), (0, 0, Y - 1, Y - 1, 0, 0, 'stone')],
}
for spot, r in SPOTS.items():
    for i in range(4):
        at = (0.5, Y, 0.5, rnd.choice([0, 90, 180, yaw(), yaw()]))
        kind = rnd.choice(['horse', 'donkey'])
        commands.append(f"off {spot}{i} {cells(r)} {kind} {','.join(map(str, at))}")
        inputs['off'][f'{spot}{i}'] = {'in': [r, kind, list(at)]}
for b in ('stone', 'oak_planks', 'cherry_planks', 'crimson_planks', 'bamboo_planks', 'nether_bricks', 'grass_block', 'sand'):
    for on in (0, 1): commands.append(f'step horse {b} {on} 12')
commands.append('step donkey stone 1 12')

if __name__ == '__main__':
    rows = run('PetDump')
    out = dict(inputs)
    for k in ('ride', 'warp', 'off'):
        for n, o in rows[k]: out[k][n]['out'] = o
        miss = [n for n in out[k] if 'out' not in out[k][n]]
        if miss: print('没有结果', k, miss)
    for k in ('use', 'foal', 'roll', 'biome', 'hurt', 'fall', 'want', 'buck', 'sit', 'step'): out[k] = rows[k]
    path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'pets39.json')
    json.dump(out, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
    print('写出', path, os.path.getsize(path) // 1024, 'KB', {k: len(v) for k, v in out.items()})
