#!/usr/bin/env python3
"""
活塞（v24）：2 tick 推出去、粘液块、短脉冲、推实体……让原版服务端跑一遍，给 tests/pistons.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针）。
  写出 tests/fixtures/pistons24.json 和 src/terrain/push.json（哪些方块推不动、推就碎、只能推不能拉）。
"""
import json, os, random
from circuits import circ, commands, root, run, runs_of, save, scenes, spot

RB = 'redstone_block'
DIRS = {'down': (0, -1, 0), 'up': (0, 1, 0), 'north': (0, 0, -1), 'south': (0, 0, 1), 'west': (-1, 0, 0), 'east': (1, 0, 0)}
OPP = {'down': 'up', 'up': 'down', 'north': 'south', 'south': 'north', 'west': 'east', 'east': 'west'}
pist = lambda f, sticky=False: f'{"sticky_" if sticky else ""}piston[facing={f}]'
at = lambda t: ','.join(map(str, t))
def pulse(p, on, off): return [f'{on}/set/{at(p)}/{RB}'] + ([f'{off}/set/{at(p)}/air'] if off else [])
# 活塞在 (0, Y0, 0)，后面放红石块
Y0 = 4
def simple(name, f, sticky, blocks, on=2, off=10, ticks=20, pad=0, extra=()):
    d = DIRS[f]
    back = (-d[0], Y0 - d[1], -d[2])
    circ(name, ticks, [[0, Y0, 0, pist(f, sticky)]] + [[k * d[0], Y0 + k * d[1], k * d[2], b] for k, b in blocks], pulse(back, on, off) + list(extra), pad)

# ---- 六个朝向，空着、推一个、拉一个
for f in DIRS:
    for st in (0, 1):
        simple(f'dir_{f}_{st}', f, st, [(1, 'stone')], pad=3)
simple('empty', 'east', 0, [], pad=3); simple('empty_sticky', 'east', 1, [], pad=3)
simple('gap', 'east', 1, [(2, 'stone')], pad=3); simple('gap2', 'east', 1, [(2, 'stone'), (3, 'dirt')], pad=3)
# ---- 最多 12 个
for n in (3, 11, 12, 13):
    simple(f'line_{n}', 'east', 1, [(k + 1, 'stone' if k % 2 else 'dirt') for k in range(n)], pad=2)
# ---- 短脉冲：没推完就断电
for n in (1, 2, 3, 4):
    simple(f'pulse_{n}', 'east', 1, [(1, 'stone')], 2, 2 + n, pad=3)
    simple(f'pulse_{n}_two', 'up', 1, [(1, 'stone'), (2, 'dirt')], 2, 2 + n, pad=3)
    simple(f'pulse_{n}_plain', 'east', 0, [(1, 'stone')], 2, 2 + n, pad=3)
    simple(f'pulse_{n}_again', 'east', 1, [(1, 'stone')], 2, 2 + n, 30, 3, pulse((-1, Y0, 0), 4 + n, 6 + 2 * n) + pulse((-1, Y0, 0), 14 + 2 * n, None))
    # 收到一半又来电
    simple(f'back_{n}', 'east', 1, [(1, 'stone')], 2, 10, 30, 3, pulse((-1, Y0, 0), 10 + n, 20))

# ---- 各种方块：推一下再拉一下，后面垫一块石头
KINDS = '''glass obsidian crying_obsidian bedrock chest[facing=south] ender_chest[facing=south] furnace barrel shulker_box hopper[facing=down] dispenser[facing=up] observer[facing=up] redstone_lamp redstone_wire redstone_torch
repeater comparator lever[face=floor] stone_button[face=floor] stone_pressure_plate rail powered_rail melon pumpkin carved_pumpkin jack_o_lantern slime_block honey_block white_glazed_terracotta oak_leaves[persistent=true] white_wool glowstone
tnt note_block bookshelf bell[attachment=floor] grindstone[face=floor] anvil iron_door oak_trapdoor oak_fence cobblestone_wall oak_fence_gate white_bed dandelion short_grass snow snow[layers=8] snow_block cake end_rod[facing=up] water lava
brown_mushroom scaffolding[distance=0] cobweb white_carpet moss_carpet moss_block dragon_egg lectern campfire amethyst_cluster[facing=up] budding_amethyst spawner enchanting_table end_portal_frame respawn_anchor lodestone netherite_block
beacon jukebox target daylight_detector hay_block bone_block oak_log barrier light[level=15] iron_bars oak_stairs oak_slab oak_slab[type=double] farmland dirt_path sea_lantern copper_bulb lightning_rod candle turtle_egg sponge azalea flowering_azalea
big_dripleaf small_dripleaf mangrove_roots sculk sculk_sensor sculk_shrieker reinforced_deepslate piston[facing=up] sticky_piston[facing=down] composter cauldron water_cauldron[level=2] flower_pot potted_cactus
chiseled_bookshelf decorated_pot sniffer_egg bamboo pointed_dripstone chain lantern kelp seagrass sea_pickle tube_coral tube_coral_block smithing_table loom stonecutter crafter heavy_core skeleton_skull white_banner oak_sign'''.split()
for i, b in enumerate(KINDS):
    under = [[1, Y0 - 1, 0, 'dirt'], [2, Y0 - 1, 0, 'dirt'], [3, Y0 - 1, 0, 'dirt']]
    circ(f'kind_{i}', 18, under + [[0, Y0, 0, pist('east', True)], [1, Y0, 0, b]], pulse((-1, Y0, 0), 2, 10), 1)
# 只能推不能拉；会碎的隔一格
for b in ('white_glazed_terracotta', 'dandelion', 'torch', 'melon'):
    n = b.split('_')[-1]
    circ(f'far_{n}', 18, [[k, Y0 - 1, 0, 'dirt'] for k in range(1, 5)] + [[0, Y0, 0, pist('east', True)], [2, Y0, 0, b]], pulse((-1, Y0, 0), 2, 10), 1)
    circ(f'behind_{n}', 18, [[k, Y0 - 1, 0, 'dirt'] for k in range(1, 5)] + [[0, Y0, 0, pist('east', True)], [1, Y0, 0, 'stone'], [2, Y0, 0, b]], pulse((-1, Y0, 0), 2, 10), 1)
# 上面、旁边靠着的零件
for b, dx, dy in (('torch', 0, 1), ('redstone_wire', 0, 1), ('stone_pressure_plate', 0, 1), ('repeater', 0, 1), ('dandelion', 0, 1), ('rail', 0, 1), ('wall_torch[facing=south]', 0, 0), ('ladder[facing=south]', 0, 0), ('stone_button[face=wall,facing=south]', 0, 0), ('oak_door', 0, 1)):
    n = b.split('[')[0]
    bl = [[0, Y0, 0, pist('east', True)], [1, Y0, 0, 'dirt'], [1, Y0 + dy, 0 if dy else 1, b]]
    circ(f'on_{n}', 18, bl, pulse((-1, Y0, 0), 2, 10), 2)

# ---- 半连接：上面那格旁边有信号；要有东西碰一下才知道
circ('quasi', 24, [[0, Y0, 0, pist('east', True)], [1, Y0, 0, 'stone']], [f'2/set/1,{Y0 + 1},0/{RB}', f'6/set/0,{Y0},1/stone', f'10/set/1,{Y0 + 1},0/air', f'14/set/0,{Y0},1/air'], 2)
circ('quasi_two', 24, [[0, Y0, 0, pist('east', True)], [1, Y0, 0, 'stone']], [f'2/set/0,{Y0 + 2},0/{RB}', f'6/set/0,{Y0},-1/dirt', f'12/set/0,{Y0 + 2},0/air', f'16/set/0,{Y0},-1/air'], 2)
circ('front_power', 16, [[0, Y0, 0, pist('east', True)]], [f'2/set/1,{Y0},0/{RB}', f'8/set/1,{Y0 + 1},0/{RB}'], 2)
# ---- 拆活塞、拆活塞头
circ('break_base', 20, [[0, Y0, 0, pist('east', True)], [1, Y0, 0, 'stone']], pulse((-1, Y0, 0), 2, None) + [f'10/set/0,{Y0},0/air'], 2)
circ('break_head', 20, [[0, Y0, 0, pist('east', True)], [1, Y0, 0, 'stone']], pulse((-1, Y0, 0), 2, None) + [f'10/set/1,{Y0},0/air'], 2)
circ('break_moving', 20, [[0, Y0, 0, pist('east', True)], [1, Y0, 0, 'stone']], pulse((-1, Y0, 0), 2, None) + [f'3/set/2,{Y0},0/air'], 2)

# ---- 电路
W = 'redstone_wire'
circ('clock', 60, [[0, 0, 0, pist('east', True)], [1, 0, 0, RB], [1, 0, 1, W], [0, 0, 1, W], [-1, 0, 1, W], [-2, 0, 1, W], [-3, 0, 1, W], [-3, 0, 0, W], [-2, 0, 0, W], [-1, 0, 0, W]], [], 2)
circ('clock2', 60, [[0, 1, 0, pist('up', True)], [0, 2, 0, 'observer[facing=down]'], [0, 0, 0, 'stone']], [f'3/set/1,1,0/{RB}', '6/set/1,1,0/air'], 3)
circ('door', 40, [[1, 1, 0, pist('east', True)], [2, 1, 0, 'stone'], [6, 1, 0, pist('west', True)], [5, 1, 0, 'stone']], pulse((0, 1, 0), 3, 20) + pulse((7, 1, 0), 3, 20), 2)
circ('face', 40, [[1, 1, 0, pist('east', True)], [2, 1, 0, 'stone'], [5, 1, 0, pist('west', True)], [4, 1, 0, 'stone']], pulse((0, 1, 0), 3, 20) + pulse((6, 1, 0), 3, 22), 2)
circ('double', 50, [[0, 1, 0, pist('east', True)], [1, 1, 0, pist('east', True)], [2, 1, 0, 'stone'], [2, 2, 0, RB]], pulse((-1, 1, 0), 3, 25) + ['18/set/2,2,0/air'], 3)
circ('chain', 40, [[0, 1, 0, pist('east', True)], [1, 1, 0, RB], [3, 1, 1, pist('up')], [2, 1, 1, W], [2, 0, 1, 'stone'], [3, 2, 1, 'stone']], pulse((-1, 1, 0), 3, 20), 2)
circ('t_flip', 60, [[0, 1, 0, pist('east', True)], [1, 1, 0, RB], [2, 0, 0, 'stone'], [2, 1, 1, W], [2, 0, 1, 'stone']], [x for k in range(6) for x in pulse((-1, 1, 0), 3 + 8 * k, 4 + 8 * k)], 2)
circ('lamp', 40, [[0, 1, 0, pist('east', True)], [3, 1, 0, 'redstone_lamp'], [1, 1, 1, 'redstone_lamp'], [1, 1, 0, RB]], pulse((-1, 1, 0), 3, 20), 2)
circ('observer_move', 30, [[0, 2, 0, pist('east', True)], [1, 2, 0, 'observer[facing=up]'], [2, 1, 0, 'redstone_lamp'], [1, 1, 0, 'redstone_lamp']], pulse((-1, 2, 0), 3, 15), 2)
circ('observer_watch', 30, [[0, 1, 0, pist('east', True)], [1, 1, 0, 'stone'], [1, 1, 1, 'observer[facing=north]'], [2, 1, 1, 'observer[facing=north]'], [3, 1, 1, 'observer[facing=north]'], [0, 1, 1, 'observer[facing=north]']], pulse((-1, 1, 0), 3, 15), 2)
# 飞行器：后半截的活塞把前半截往前推，前半截的粘性活塞再把后半截拉过来；侦测器被推动了会亮一下，接着触发下一步
FLY = [[2, 0, 'slime_block'], [3, 0, 'slime_block'], [0, 1, 'slime_block'], [1, 1, 'slime_block'], [1, 0, 'piston[facing=east]'], [2, 1, 'sticky_piston[facing=west]'], [0, 0, 'observer[facing=west]'], [3, 1, 'observer[facing=east]']]
circ('fly1', 90, [[x, 5, z, s] for x, z, s in FLY], ['4/set/-1,5,0/stone', '5/set/-1,5,0/air'], 7)
circ('fly2', 90, [[x, 5, z, s] for x, z, s in FLY[::-1]] + [[7, 5, 0, 'obsidian'], [7, 5, 1, 'obsidian']], ['4/set/-1,5,0/stone', '6/set/-1,5,0/air'], 5)

# ---- 粘液块、蜂蜜块搭的结构：先几个说得清楚的
S, H = 'slime_block', 'honey_block'
def shape(name, blocks, f='east', off=12, st=True, pad=2):
    d = DIRS[f]
    circ(name, 24, blocks + [[0, Y0, 0, pist(f, st)]], pulse((-d[0], Y0 - d[1], -d[2]), 2, off), pad)
shape('slime_wall', [[1, Y0, 0, S], [1, Y0 + 1, 0, 'stone'], [1, Y0, 1, 'dirt'], [1, Y0, -1, 'oak_log'], [1, Y0 - 1, 0, 'glass']])
shape('honey_wall', [[1, Y0, 0, H], [1, Y0 + 1, 0, 'stone'], [1, Y0, 1, 'dirt'], [1, Y0, -1, 'oak_log'], [1, Y0 - 1, 0, 'glass']])
shape('slime_honey', [[1, Y0, 0, S], [1, Y0 + 1, 0, H], [1, Y0 + 2, 0, 'stone'], [1, Y0, 1, S], [1, Y0, 2, 'dirt'], [2, Y0, 0, H]])
shape('slime_blocked', [[1, Y0, 0, S], [1, Y0 + 1, 0, 'stone'], [2, Y0 + 1, 0, 'obsidian']])
shape('slime_obsidian', [[1, Y0, 0, S], [1, Y0 + 1, 0, 'obsidian'], [1, Y0, 1, 'white_glazed_terracotta'], [1, Y0 - 1, 0, 'chest[facing=south]']])
shape('slime_torch', [[1, Y0, 0, S], [1, Y0 + 1, 0, 'stone'], [2, Y0 + 1, 0, 'torch'], [2, Y0, 0, 'dandelion'], [1, Y0, 1, 'dirt'], [2, Y0, 1, 'melon']])
shape('slime_12', [[1 + k, Y0, 0, S] for k in range(4)] + [[1 + k, Y0 + 1, 0, 'stone'] for k in range(4)] + [[1 + k, Y0, 1, 'dirt'] for k in range(4)])
shape('slime_13', [[1 + k, Y0, 0, S] for k in range(4)] + [[1 + k, Y0 + 1, 0, 'stone'] for k in range(4)] + [[1 + k, Y0, 1, 'dirt'] for k in range(4)] + [[1, Y0, -1, 'stone']])
shape('slime_self', [[1, Y0, 0, S], [1, Y0 + 1, 0, S], [0, Y0 + 1, 0, S], [-1, Y0 + 1, 0, 'stone']])
# 再随机搭一批
rnd = random.Random(20241224)
POOL = [S] * 7 + [H] * 5 + ['stone'] * 4 + ['white_glazed_terracotta', 'melon', 'obsidian', 'glass', 'oak_leaves[persistent=true]', 'redstone_lamp', 'oak_slab', 'white_wool']
for i in range(48):
    f = rnd.choice(list(DIRS))
    d = DIRS[f]
    n = rnd.randint(3, 13)
    cells = [d]
    while len(cells) < n:
        c = rnd.choice(cells)
        e = rnd.choice(list(DIRS.values()))
        q = tuple(c[k] + e[k] for k in range(3))
        if q in cells or q in ((0, 0, 0), (-d[0], -d[1], -d[2])) or max(map(abs, q)) > 3: continue
        cells.append(q)
    blocks = [[x, y + Y0, z, S if j == 0 and i % 3 else rnd.choice(POOL)] for j, (x, y, z) in enumerate(cells)]
    rnd.shuffle(blocks)
    shape(f'rand_{i}', blocks, f, st=i % 4 != 3)
# 随机的机器：活塞、粘液块、侦测器、灯，红石块按几下
rnd = random.Random(777)
for i in range(120):
    cells = [(0, 0, 0)]
    n = rnd.randint(5, 10)
    while len(cells) < n:
        c = rnd.choice(cells)
        e = rnd.choice(list(DIRS.values()))
        q = tuple(c[k] + e[k] for k in range(3))
        if q in cells or max(map(abs, q)) > 2: continue
        cells.append(q)
    def one():
        k = rnd.random()
        f = rnd.choice(list(DIRS))
        if k < .4: return pist(f, rnd.random() < .6)
        if k < .6: return rnd.choice([S, H])
        if k < .75: return f'observer[facing={f}]'
        return rnd.choice(['stone', 'redstone_lamp', 'glass', RB if rnd.random() < .5 else 'stone', 'torch', 'redstone_wire', 'melon', 'white_glazed_terracotta', f'repeater[facing={rnd.choice(["north", "south", "east", "west"])}]', 'redstone_torch', 'oak_trapdoor', 'dispenser[facing=up]'])
    blocks = [[x, y + Y0, z, one()] for x, y, z in cells]
    free = [q for q in ((x, y, z) for x in range(-3, 4) for y in range(-3, 4) for z in range(-3, 4)) if q not in cells and any(tuple(q[k] + e[k] for k in range(3)) in cells for e in DIRS.values())]
    a, b = rnd.sample(free, 2)
    a, b = (a[0], a[1] + Y0, a[2]), (b[0], b[1] + Y0, b[2])
    circ(f'mach_{i}', 40, blocks, pulse(a, 3, 12) + pulse(b, 15, 18) + pulse(a, 24, 25), 5)

# ---- 推实体
def ents(name, blocks, es, on=2, off=12, f='east', ticks=24, st=True):
    d = DIRS[f]
    circ(name, ticks, blocks + [[0, Y0, 0, pist(f, st)]], [f'0/ent/{x},{y},{z}/{t}/{dx},{dy},{dz}' for (x, y, z), t, (dx, dy, dz) in es] + pulse((-d[0], Y0 - d[1], -d[2]), on, off), 3)
MID = (.5, 0, .5)
for f, d in DIRS.items():
    p = lambda k: (k * d[0], Y0 + k * d[1], k * d[2])
    for b in ('stone', S, H, 'oak_slab'):
        n = b.split('_')[0]
        ents(f'cow_{f}_{n}', [[*p(1), b]], [(p(2), 'cow', MID)], f=f)
        ents(f'tnt_{f}_{n}', [[*p(1), b]], [(p(2), 'tnt', MID)], f=f)
    ents(f'cow_{f}_head', [], [(p(1), 'cow', MID)], f=f)
    ents(f'cow_{f}_edge', [[*p(1), 'stone']], [(p(2), 'cow', (.9, .3, -.2))], f=f)
    ents(f'cow_{f}_wall', [[*p(1), 'stone'], [*p(3), 'obsidian']], [(p(2), 'cow', MID)], f=f)
# 站在上面：蜂蜜块带着走，粘液块、石头不带
for b in ('stone', S, H):
    n = b.split('_')[0]
    for t in ('cow', 'tnt'):
        ents(f'{t}_top_{n}', [[1, Y0, 0, b]], [((1, Y0 + 1, 0), t, (.5, -.0625 if b == H else 0, .5))])
        ents(f'{t}_top_{n}_edge', [[1, Y0, 0, b]], [((1, Y0 + 1, 0), t, (1.1, -.0625 if b == H else 0, .5))])
# 收回来的时候挡在中间；活塞头上站着
ents('cow_between', [[1, Y0, 0, 'stone']], [((1, Y0, 0), 'cow', (3.0, 0, .5))], 2, 12)
ents('cow_under', [[0, Y0 + 0, 1, 'stone']], [((0, Y0 + 1, 0), 'cow', MID)], f='up')
ents('cow_slime_side', [[1, Y0, 0, S], [1, Y0, 1, S], [1, Y0 + 1, 0, 'stone']], [((2, Y0, 1), 'cow', (.6, .5, .5)), ((2, Y0 + 1, 0), 'cow', (.5, 0, .5))])
ents('tnt_fly', [[0, Y0 + 1, 0, S]], [((0, Y0 + 2, 0), 'tnt', MID)], 6, 14, 'up', 50)

commands.append(f'push {spot(2)}')
kinds = run()
# 每种方块：推的时候、（粘液块）带着的时候、横着粘的时候动不动
rows = runs_of(kinds['push'])
never, destroy, only, odd = [], [], [], []
for n, t in rows:
    runs = [r.split('*') for r in t.split(';')]
    if n in ('piston', 'sticky_piston'): continue
    if len(runs) > 1: odd.append((n, t))
    v = runs[0][0]
    if n in ('air', 'cave_air', 'void_air') or v[:3] == '111': continue
    {'000': never, '100': destroy, '110': only}[v[:3]].append(n)
print('同一种方块里不一样的', odd)
with open(os.path.join(root, 'src', 'terrain', 'push.json'), 'w', encoding='utf-8') as f:
    f.write('{\n' + ',\n'.join(f'"{k}": ' + json.dumps(sorted(v)) for k, v in (('never', never), ('destroy', destroy), ('pushOnly', only))) + '\n}\n')
kinds['push'] = rows
save('pistons24.json', kinds)
