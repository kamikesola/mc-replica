#!/usr/bin/env python3
"""
猪灵和疣猪兽（v31）：让原版服务端跑一遍，给 tests/piglin31.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针，多编译 MonsterDump、PortalDump、FortressDump、NetherDump、PiglinDump）。
  环境变量 SEED 换场景，OUT 写到别的文件（测试用 F31=<文件> 读它）。
  大脑的场景（mind）每 tick 把大家放回原来的位置，只比“在想什么”：走路、寻路两边不一样，比不了。
"""
import json, os, random
import circuits
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 20261231)))
inputs = {}
def add(kind, name, *args):
    inputs.setdefault(kind, {})[str(name)] = [str(a) for a in args]
    commands.append(' '.join([kind, str(name), *map(str, args)]))
def one(): return f'{rnd.uniform(.03, .97):.4f}'
def tape(n): return ','.join(f'{rnd.random():.4f}' for _ in range(n))
Y = -60
def at(x, z, y=Y): return f'{x:.2f},{y},{z:.2f}'
def who(kind, x, z, baby=False, main='-', off='-', chest='-'): return ':'.join([kind, at(x, z), 'b' if baby else 'a', main, off, chest])
S = lambda x, y, z, b: f'{x},{y},{z},{b}'
WALL = ';'.join(S(12, y, z, 'stone') for y in range(Y, Y + 4) for z in range(2, 16))
SWORD, BOW = 'golden_sword', 'crossbow'
def mind(name, ticks, player, cast, events='', blocks='-', t=None): add('mind', name, t or one(), ticks, player, blocks, ';'.join(cast), *([events] if events else []))

# ---- 玩家走过来
for w in (SWORD, BOW, '-'):
    for i, d in enumerate((2, 7, 12, 15.5, 17)):
        mind(f'meet_{w}{i}', 130, at(8.5 + d, 8.5), [who('piglin', 8.5, 8.5, main=w)])
mind('gold', 80, at(12.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD)])
mind('gold_off', 140, at(12.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD)], '40>gold:0;90>gold:1')
mind('gold_hit', 700, at(12.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD)], '30>hit:p')
mind('wall', 120, at(16.5, 8.5), [who('piglin', 8.5, 8.5, main=SWORD)], blocks=WALL)
mind('wall_hit', 300, at(16.5, 8.5), [who('piglin', 8.5, 8.5, main=SWORD)], '30>hit:p', WALL)
mind('leave', 200, at(12.5, 8.5), [who('piglin', 8.5, 8.5, main=SWORD)], '60>move:40,-60,8.5')
mind('mine', 100, at(12.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD), who('piglin', 6.5, 12.5)], '45>mine')
mind('chest', 100, at(12.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD)], '45>chest')
mind('chest_wall', 100, at(16.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD)], '45>chest', WALL)
mind('mine_wall', 100, at(16.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD)], '45>mine', WALL)
mind('baby', 80, at(12.5, 8.5), [who('piglin', 8.5, 8.5, True)], '40>hit:p')
mind('loved', 80, at(16.5, 8.5) + ':gold:gold_ingot', [who('piglin', 8.5, 8.5)], '50>hold:stone')

# ---- 金子
for i, (it, n) in enumerate([('gold_ingot', 1), ('gold_ingot', 3), ('gold_nugget', 5), ('golden_apple', 1), ('golden_helmet', 1), ('golden_sword', 1), ('porkchop', 2), ('iron_sword', 1), ('stone', 1), ('gold_block', 2), ('clock', 1)]):
    mind(f'item{i}', 330, '-', [who('piglin', 8.5, 8.5, main=rnd.choice([SWORD, BOW, '-']))], f'25>item:{it}*{n}:{at(12.5, 8.5)}')
    mind(f'near{i}', 330, at(8.5, 14.5) + ':gold', [who('piglin', 8.5, 8.5, main=rnd.choice([SWORD, BOW, '-']))], f'25>item:{it}*{n}:{at(9.4, 8.5)}')
    mind(f'baby{i}', 330, '-', [who('piglin', 8.5, 8.5, True)], f'25>item:{it}*{n}:{at(9.2, 8.5)}')
mind('give', 200, at(10.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD)], '30>give:gold_ingot*4;60>give:gold_ingot*4;170>give:gold_nugget*4')
mind('give_hit', 500, at(10.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD)], '30>give:gold_ingot;80>hit:p;90>give:gold_ingot')
mind('give_baby', 60, at(10.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, True)], '30>give:gold_ingot')
mind('give_brute', 60, at(10.5, 8.5) + ':gold', [who('piglin_brute', 8.5, 8.5, main='golden_axe')], '30>give:gold_ingot')
mind('far_item', 500, '-', [who('piglin', 8.5, 8.5)], f'25>item:gold_ingot:{at(15.5, 8.5)}')

# ---- 怕的、恨的、打猎
for i, b in enumerate(('soul_torch', 'soul_lantern[hanging=false]', 'soul_campfire[lit=true]', 'soul_campfire[lit=false]', 'soul_fire', 'torch')):
    blk = ';'.join(([S(11, Y - 1, 8, 'soul_sand')] if b == 'soul_fire' else []) + [S(11, Y, 8, b.replace(',', '&'))])
    mind(f'fire{i}', 60, '-', [who('piglin', 8.5, 8.5)], blocks=blk)
for k in ('zombified_piglin', 'zoglin'):
    for i, d in enumerate((4, 7)):
        mind(f'rot_{k}{i}', 220, at(8.5, 13.5), [who('piglin', 8.5, 8.5, main=SWORD), who(k, 8.5 + d, 8.5)])
for baby in (False, True): mind(f'nemesis{int(baby)}', 220, '-', [who('piglin', 8.5, 8.5, baby, main='-' if baby else SWORD), who('wither_skeleton', 13.5, 8.5)])
for i, (n, m) in enumerate([(1, 1), (2, 1), (1, 3), (2, 2), (3, 4)]):
    cast = [who('piglin', 8.5 + 1.5 * j, 8.5, main=SWORD) for j in range(n)] + [who('hoglin', 8.5 + 3 * j, 14.5) for j in range(m)]
    mind(f'hunt{i}', 260, '-', cast, f'150>hit:{n}')
    mind(f'hunted{i}', 260, '-', [cast[n]] + cast[:n] + cast[n + 1:], '150>hit:1')
mind('kill', 700, '-', [who('piglin', 8.5, 8.5, main=SWORD), who('hoglin', 13.5, 8.5)], '80>die:1')
mind('kill_player_like', 300, '-', [who('piglin', 8.5, 8.5, main=SWORD), who('cow', 13.5, 8.5)], '40>hit:1')
mind('hoglet', 120, '-', [who('piglin', 8.5, 8.5, main=SWORD), who('hoglin', 13.5, 8.5, True)])
mind('gang', 160, at(20.5, 8.5) + ':gold', [who('piglin', 8.5, 8.5, main=SWORD), who('piglin', 10.5, 8.5, main=SWORD), who('piglin', 12.5, 8.5, True), who('piglin_brute', 14.5, 8.5, main='golden_axe')], '40>hit:p:1')

# ---- 蛮兵、疣猪兽、僵尸疣猪兽
for i, d in enumerate((2, 8, 11.5, 12.5)): mind(f'brute{i}', 120, at(8.5 + d, 8.5) + ':gold', [who('piglin_brute', 8.5, 8.5, main='golden_axe')])
mind('brute_hit', 200, '-', [who('piglin_brute', 8.5, 8.5, main='golden_axe'), who('zoglin', 14.5, 8.5), who('piglin', 8.5, 11.5)], '40>hit:1;80>hit:2')
for i, d in enumerate((1.8, 7, 15.5, 17)):
    mind(f'hog{i}', 130, at(8.5 + d, 8.5) + rnd.choice(['', ':gold']), [who('hoglin', 8.5, 8.5)])
    mind(f'hoglet{i}', 130, at(8.5 + d, 8.5), [who('hoglin', 8.5, 8.5, True)], '60>hit:p')
    mind(f'zog{i}', 130, at(8.5 + d, 8.5), [who('zoglin', 8.5, 8.5, rnd.random() < .4)], '60>hit:p')
for i, b in enumerate(('warped_fungus', 'potted_warped_fungus', 'nether_portal[axis=x]', 'respawn_anchor[charges=0]', 'crimson_fungus')):
    mind(f'fungus{i}', 260, at(8.5, 13.5), [who('hoglin', 8.5, 8.5)], '130>hit:p', S(12, Y, 8, b))
mind('hog_pack', 200, at(20.5, 8.5), [who('hoglin', 8.5, 8.5), who('hoglin', 12.5, 8.5), who('hoglin', 8.5, 12.5, True)], '60>hit:p:1')
mind('zog_all', 160, '-', [who('zoglin', 8.5, 8.5), who('zoglin', 12.5, 8.5), who('creeper', 8.5, 12.5), who('cow', 14.5, 8.5)], '80>die:3')

# ---- 想不想捡、换不换
ITEMS = 'gold_ingot gold_ingot*64 gold_nugget gold_nugget*64 gold_block golden_apple clock golden_helmet golden_boots golden_chestplate iron_chestplate diamond_chestplate leather_chestplate leather golden_sword iron_sword wooden_sword diamond_sword golden_axe crossbow bow porkchop cooked_porkchop beef soul_torch soul_sand torch stone stick golden_hoe netherite_leggings bell raw_gold carved_pumpkin'.split()
BAGS = ['-', 'gold_nugget*60', 'gold_nugget*64', ','.join(['gold_block*64'] * 7 + ['gold_nugget*3']), ','.join(['gold_block*64'] * 8), 'porkchop*3']
for i in range(40):
    add('want', f'w{i}', int(rnd.random() < .25), rnd.choice(['-', SWORD, BOW, 'iron_sword', 'gold_ingot']), rnd.choice(['-', '-', 'gold_ingot', 'golden_apple', 'stone']),
        rnd.choice(['-', '-', 'golden_chestplate', 'iron_chestplate', 'diamond_chestplate']), rnd.choice(BAGS), rnd.choice(['-', '-', 'a', 'd', 'ad', 'e']), ','.join(ITEMS))
for i in range(24): add('ram', f'r{i}', rnd.choice(['hoglin', 'zoglin']), int(i % 6 == 5), tape(rnd.randrange(3, 9)), f'{8.5 + rnd.uniform(-2, 2):.3f},{8.5 + rnd.uniform(-2, 2):.3f}')
for i in range(40): add('dress', f'd{i}', rnd.choice(['piglin', 'piglin', 'piglin', 'piglin_brute', 'hoglin', 'zoglin']), tape(rnd.randrange(5, 13)), tape(3))
for i in range(160): add('barter', rnd.randrange(1, 10 ** 9))
for i in range(3):
    a = rnd.randrange(0, 10 ** 7)
    add('dance', a, a + 997 * 400)
for i, (w, b) in enumerate([(who('piglin', 8.5, 8.5, main=BOW), 'gold_nugget*7,golden_apple'), (who('piglin', 8.5, 8.5, main=SWORD, off='gold_ingot', chest='golden_chestplate'), '-'), (who('piglin', 8.5, 8.5, True), '-'), (who('piglin_brute', 8.5, 8.5, main='golden_axe'), '-'), (who('hoglin', 8.5, 8.5), '-'), (who('hoglin', 8.5, 8.5, True), '-')]):
    add('turn', f't{i}', w, b)
for kind in ('piglin', 'hoglin', 'piglin_brute', 'zoglin'):
    for below in ('netherrack', 'nether_wart_block', 'crimson_nylium', 'magma_block', 'glass', 'soul_sand', 'air'):
        # 僵尸疣猪兽不看亮度，但要不是和平
        add('rule', kind, rnd.choice(['normal', 'normal', 'peaceful']), below, 'air', '0.01')

# ---- 后来补的（改坏一处代码、测试却没发现的那些地方）。放在最后，前面的随机数不变
mind('hit_kin', 120, '-', [who('piglin', 8.5, 8.5, main=SWORD), who('piglin', 12.5, 8.5, main=SWORD)], '40>hit:1')
for i, (x, y) in enumerate(((9, Y - 4), (9, Y - 5), (8, Y + 4), (16, Y), (17, Y))): mind(f'fire_far{i}', 60, '-', [who('piglin', 8.5, 8.5)], blocks=S(x, y, 8, 'soul_lantern[hanging=false]'))
mind('fire_mid', 60, '-', [who('piglin', 8.5, 8.5)], blocks=S(11, Y, 8, 'soul_lantern[hanging=false]'), t='0.5051')
mind('rot_edge', 120, at(8.5, 13.5), [who('piglin', 8.5, 8.5, main=SWORD), who('zombified_piglin', 15, 8.5)])
for i, d in enumerate((5, 9)): mind(f'farther{i}', 140, at(12.5, 8.5), [who('piglin', 8.5, 8.5, main=SWORD), who('cow', 8.5, 8.5 + d)], '60>hit:1')
for i, (n, m) in enumerate([(1, 1), (1, 2), (1, 3), (2, 3), (2, 4)]):
    mind(f'brawl{i}', 200, '-', [who('hoglin', 8.5, 8.5)] + [who('hoglin', 8.5, 14.5)] * (n - 1) + [who('piglin', 10.2, 8.5 + 1.2 * j, main=SWORD) for j in range(m)], f'60>hit:{n};120>hit:{n}')
    mind(f'brawl_kin{i}', 200, '-', [who('hoglin', 8.5, 14.5)] + [who('hoglin', 8.5, 8.5)] * (n - 1) + [who('piglin', 10.2, 8.5 + 1.2 * j, main=SWORD) for j in range(m)], (f'60>hit:{n}:1;120>hit:{n}:1' if n > 1 else ''))
mind('hog_kin_hit', 120, '-', [who('hoglin', 8.5, 8.5), who('hoglin', 12.5, 8.5)], '40>hit:1')
mind('hog_farther', 140, at(12.5, 8.5), [who('hoglin', 8.5, 8.5), who('cow', 8.5, 13.5)], '60>hit:1')
mind('hog_ram', 140, at(10.2, 8.5), [who('hoglin', 8.5, 8.5)] + [who('piglin', 8.5 + 1.5 * j, 14.5) for j in range(3)])
mind('fungus_edge', 60, '-', [who('hoglin', 8.5, 8.5)], blocks=S(16, Y, 8, 'warped_fungus'), t='0.3')
mind('hog_calm_kin', 140, at(12.5, 13.5), [who('hoglin', 16.5, 8.5), who('hoglin', 8.5, 8.5)], '40>hit:p:1', S(20, Y, 8, 'warped_fungus'))
# v32：蛮兵守着家：在家旁边溜达、离远了往回走、太远了不管（80 tick 以后钉在原地的会以为自己卡住，不比）
for i, h in enumerate((8, 8, 9, 11, 12, 13, 13, 40, 40, 90, 107, 108, 120)):
    mind(f'brute_home{i}', 80, '-', [who('piglin_brute', 8.5, 8.5, main='golden_axe') + f':{h},-60,8'], t=tape(rnd.choice([5, 6, 7, 9])) + '/0.3') # 每只自己的随机数还有别的用处，只能给一个数
add('turn', 't_admire', who('piglin', 8.5, 8.5, main=SWORD, off='gold_ingot'), 'admire')

if __name__ == '__main__':
    if os.environ.get('ONLY'): commands[:] = [c for c in commands if any(c.startswith(o) for o in os.environ['ONLY'].split(','))]
    rows = run('PiglinDump', 160, 'level-seed=20261231\n')
    out = {}
    for kind, items in inputs.items():
        if kind == 'rule': out[kind] = rows.get('rule', []); continue
        got = {r[0]: r[1:] for r in rows.get(kind, [])}
        if not os.environ.get('ONLY'):
            for name in items: assert name in got, (kind, name)
        out[kind] = {name: {'in': items[name], 'out': got[name]} for name in items if name in got}
    path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'piglin31.json')
    json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
    print('写出', path, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, 'KB')
