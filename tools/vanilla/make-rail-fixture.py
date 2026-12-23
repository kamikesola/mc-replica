#!/usr/bin/env python3
"""
铁轨和矿车（v25）：铁轨怎么连、动力铁轨通电多远、矿车每 tick 在哪，让原版服务端跑一遍，给 tests/rails.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针）。写出 tests/fixtures/rails25.json。
  一辆矿车记的是 x,y,z,朝向；能装东西的后面再加里面一共几个。
"""
import math, random
from circuits import circ, run, save

RB, ST = 'redstone_block', 'stone'
D4 = {'north': (0, -1), 'south': (0, 1), 'west': (-1, 0), 'east': (1, 0)}
rail = lambda s='north_south', k='rail': f'{k}[shape={s}]'
P = lambda s='north_south', on=False: f'powered_rail[shape={s},powered={"true" if on else "false"}]'

# ---- 连接：随机的地形、随机的顺序，放完再拆几块、来几次信号
rnd = random.Random(20250125)
for i in range(150):
    n = rnd.randint(3, 10)
    cells, h = [(0, 0)], {(0, 0): 1}
    while len(cells) < n:
        c = rnd.choice(cells)
        d = rnd.choice(list(D4.values()))
        q = (c[0] + d[0], c[1] + d[1])
        if q in h or max(map(abs, q)) > 3: continue
        cells.append(q)
        h[q] = max(0, min(3, h[c] + rnd.choice([0, 0, 0, 0, 1, -1])))
    ground = [[x, y, z, ST] for (x, z), t in h.items() for y in range(t)]
    order = cells[:]
    rnd.shuffle(order)
    def kind():
        k = rnd.random()
        return 'rail' if k < .75 else rnd.choice(['powered_rail', 'activator_rail', 'detector_rail'])
    rails = [[x, h[x, z], z, rail(rnd.choice(['north_south', 'east_west']), kind())] for x, z in order]
    acts = []
    for t in range(3, 13):
        x, z = rnd.choice(cells)
        y = h[x, z]
        k = rnd.random()
        if k < .3: acts.append(f'{t}/set/{x},{y},{z}/air')
        elif k < .5: acts.append(f'{t}/set/{x},{y},{z}/{rail(rnd.choice(["north_south", "east_west"]), kind())}')
        elif k < .6 and y: acts.append(f'{t}/set/{x},{y - 1},{z}/air')
        else:
            free = [(x + a, z + b) for a, b in D4.values() if (x + a, z + b) not in h]
            if free:
                a, b = rnd.choice(free)
                acts += [f'{t}/set/{a},{y},{b}/{RB}', f'{t + 1}/set/{a},{y},{b}/air']
    acts.sort(key=lambda s: int(s.split('/')[0]))
    circ(f'join_{i}', 15, ground + rails, acts, 1)
# 丁字路口：拉杆换道
for i, (dx, dz) in enumerate(((0, -1), (0, 1), (-1, 0), (1, 0))):
    o = [q for q in ((0, -1), (0, 1), (-1, 0), (1, 0)) if q != (dx, dz)]
    circ(f'tee_{i}', 14, [[a, 0, b, rail()] for a, b in o] + [[0, 0, 0, rail()], [dx, 0, dz, 'lever[face=floor]']], [f'3/use/{dx},0,{dz}', f'7/use/{dx},0,{dz}'], 1)

# ---- 动力铁轨：一块电源管 8 格，坡上也传
for k in ('powered_rail', 'activator_rail'):
    circ(f'power_{k}', 16, [[x, 0, 0, rail('east_west', k)] for x in range(11)], [f'3/set/-1,0,0/{RB}', f'6/set/10,0,1/{RB}', '9/set/-1,0,0/air', '12/set/10,0,1/air'], 1)
    hill = [[x, y, 0, ST] for x in range(1, 5) for y in range(x)] + [[x, y, 0, ST] for x in range(5, 9) for y in range(9 - x)]
    circ(f'hill_{k}', 16, hill + [[x, x if x < 5 else 9 - x, 0, rail('east_west', k)] for x in range(10)], [f'3/set/-1,0,0/{RB}', '9/set/-1,0,0/air'], 1)
circ('power_mix', 12, [[x, 0, 0, rail('east_west', 'powered_rail' if x != 3 else 'rail')] for x in range(8)], [f'3/set/-1,0,0/{RB}', '9/set/-1,0,0/air'], 1)
circ('power_cross', 12, [[x, 0, 0, P('east_west')] for x in range(4)] + [[4, 0, z, P()] for z in range(-3, 4)], [f'3/set/-1,0,0/{RB}', '9/set/-1,0,0/air'], 1)

# ---- 矿车
def line(n, y=0, k='rail', x0=0): return [[x0 + x, y, 0, rail('east_west', k)] for x in range(n)]
def cart(x, y, z, kind='minecart', v=(0, 0, 0), t=0, off=(.5, .0625, .5)): return f'{t}/ent/{x},{y},{z}/{kind}/{",".join(map(str, off))}/{",".join(map(str, v))}'
KINDS = ('minecart', 'chest_minecart', 'hopper_minecart', 'furnace_minecart', 'tnt_minecart')
for k in KINDS:
    circ(f'coast_{k}', 60, line(16), [cart(0, 0, 0, k, (.3, 0, 0))], 0)
    circ(f'free_{k}', 40, [], [cart(0, 2, 0, k, (.2, .1, .15), off=(.5, 0, .5))], 0)
for v in (.05, .4, .8, 2, 5): circ(f'speed_{str(v).replace(".", "_")}', 40, line(18), [cart(0, 0, 0, v=(v, 0, 0))], 0)
for v in ((.3, 0, .3), (-.2, 0, .1), (0, 0, .5)): circ(f'angle_{v[0]}_{v[2]}'.replace('.', '_').replace('-', 'm'), 30, line(12, x0=-3), [cart(3, 0, 0, v=v, off=(.3, .2, .8))], 0)
# 弯道、环线
ring = [[x, 0, z, ST.replace('stone', 'air')] for x, z in []] + [[x, 0, 0, rail('east_west')] for x in range(6)] + [[5, 0, z, rail()] for z in range(1, 6)] + [[x, 0, 5, rail('east_west')] for x in range(4, -1, -1)] + [[0, 0, z, rail()] for z in range(4, 0, -1)]
for v in (.2, .4, 1): circ(f'ring_{str(v).replace(".", "_")}', 120, ring, [cart(2, 0, 0, v=(v, 0, 0))], 0)
pr = [r if (r[0], r[2]) not in ((2, 0), (2, 5)) else [r[0], 0, r[2], P('east_west')] for r in ring]
circ('ring_power', 160, pr + [[2, 0, -1, RB], [2, 0, 6, RB]], [cart(1, 0, 0, v=(.1, 0, 0))], 0)
circ('ring_back', 100, ring, [cart(2, 0, 5, v=(.35, 0, 0))], 0)
# 坡
hill = [[x, y, 0, ST] for x in range(3, 6) for y in range(x - 2)] + [[x, y, 0, ST] for x in range(6, 9) for y in range(9 - x)]
top = lambda x: 0 if x < 3 else x - 2 if x < 6 else 9 - x if x < 9 else 0
track = hill + [[x, top(x), 0, rail('east_west')] for x in range(14)]
for v in (.2, .4, .8): circ(f'hill_v{str(v).replace(".", "_")}', 120, track, [cart(0, 0, 0, v=(v, 0, 0))], 0)
circ('hill_top', 80, track, [cart(5, 3, 0, off=(.5, .5625, .5))], 0)
circ('hill_powered', 100, [[a, b, c, s if 'rail' not in s else P('east_west')] for a, b, c, s in track] + [[-1, 0, 0, RB], [6, 0, 1, RB], [5, 3, 1, RB], [14, 0, 0, RB]], [cart(0, 0, 0)], 0)
for d, (dx, dz) in D4.items():
    st = [[k * dx, y, k * dz, ST] for k in range(1, 5) for y in range(k)]
    sh = 'east_west' if dx else 'north_south'
    circ(f'slope_{d}', 60, st + [[k * dx, k, k * dz, rail(sh)] for k in range(5)] + [[-k * dx, 0, -k * dz, rail(sh)] for k in range(1, 7)], [cart(3 * dx, 3, 3 * dz, off=(.5, .5625, .5))], 0)
# 动力铁轨：起步、刹车
for k in ('minecart', 'furnace_minecart', 'chest_minecart'):
    circ(f'boost_{k}', 70, [[-1, 0, 0, ST], [0, 0, 0, P('east_west')], [0, 0, 1, RB]] + line(5, x0=1) + [[6, 0, 0, P('east_west')], [6, 0, 1, RB]] + line(8, x0=7), [cart(0, 0, 0, k)], 0)
    circ(f'brake_{k}', 40, line(4) + [[4, 0, 0, P('east_west')], [5, 0, 0, P('east_west')]] + line(6, x0=6), [cart(0, 0, 0, k, (.4, 0, 0))], 0)
circ('boost_ns', 60, [[0, 0, 7, ST]] + [[0, 0, 6 - z, rail() if z else P()] for z in range(12)] + [[1, 0, 6, RB]], [cart(0, 0, 6)], 0)
circ('boost_none', 20, [[0, 0, 0, P('east_west')], [0, 0, 1, RB]] + line(4, x0=1), [cart(0, 0, 0)], 0)
circ('station', 90, [[-1, 0, 0, ST], [0, 0, 0, P('east_west')]] + line(6, x0=1) + [[7, 0, 0, P('east_west')], [8, 0, 0, ST], [0, 0, 1, 'lever[face=floor]'], [7, 0, 1, 'lever[face=floor]']], [cart(0, 0, 0), '3/use/0,0,1', '20/use/0,0,1', '50/use/7,0,1', '60/use/0,0,1'], 0)
# 出轨、撞墙、掉下去、水里
circ('leave', 60, line(4), [cart(0, 0, 0, v=(.6, 0, 0))], 0)
circ('wall', 30, line(6) + [[6, 0, 0, ST]], [cart(0, 0, 0, v=(.4, 0, 0))], 0)
circ('ledge', 60, [[x, y, 0, ST] for x in range(5) for y in range(3)] + line(5, 3), [cart(0, 3, 0, v=(.5, 0, 0))], 0)
circ('water', 40, [[x, 0, 0, f'rail[shape=east_west,waterlogged=true]'] for x in range(10)], [cart(0, 0, 0, v=(.4, 0, 0))], 0)
circ('water_chest', 40, [[x, 0, 0, f'rail[shape=east_west,waterlogged=true]'] for x in range(10)], [cart(0, 0, 0, 'chest_minecart', (.4, 0, 0))], 0)
circ('fall_on', 40, line(6), [cart(1, 3, 0, v=(.2, 0, 0))], 0)
circ('soul', 40, [[x, -1, 0, 'soul_sand'] for x in range(8)] + line(8), [cart(0, 0, 0, v=(.4, 0, 0))], 0)
circ('ice_free', 40, [[x, -1, z, 'packed_ice'] for x in range(-1, 9) for z in range(-1, 2)], [cart(0, 0, 0, v=(.4, 0, 0), off=(.5, 0, .5))], 0)
# 探测铁轨、激活铁轨
circ('detect', 70, line(5) + [[5, 0, 0, rail('east_west', 'detector_rail')]] + line(6, x0=6) + [[5, 0, 1, 'redstone_lamp'], [5, 0, -1, 'redstone_wire'], [4, 0, -1, 'redstone_wire']], [cart(0, 0, 0, v=(.4, 0, 0))], 0)
circ('detect_stop', 60, [[0, 0, 0, rail('east_west', 'detector_rail')], [1, 0, 0, ST], [-1, 0, 0, ST], [0, 0, 1, 'comparator[facing=north]'], [0, 0, 2, 'redstone_wire'], [0, 0, 3, 'redstone_wire']], [cart(0, 0, 0, 'chest_minecart', t=3)] + [f'{10 + k}/load/0,0,0/0/{k}/stone*64' for k in range(12)], 0)
circ('activate_tnt', 40, line(3) + [[3, 0, 0, 'activator_rail[shape=east_west]'], [3, 0, 1, RB]] + line(6, x0=4), [cart(0, 0, 0, 'tnt_minecart', (.3, 0, 0))], 0)
circ('activate_hopper', 60, [[0, 0, 0, 'activator_rail[shape=east_west]'], [0, 1, 0, 'chest[facing=north]'], [1, 0, 0, ST], [-1, 0, 0, ST]], ['0/fill/0,1,0/0/stone*30', cart(0, 0, 0, 'hopper_minecart'), f'10/set/0,0,1/{RB}', '20/set/0,0,1/air'], 0)
# 漏斗矿车从箱子下面过；漏斗从矿车里拿、往矿车里放
circ('hopper_run', 60, line(10) + [[x, 1, 0, 'chest[facing=north]'] for x in (3, 5)], ['0/fill/3,1,0/0/stone*20', '0/fill/5,1,0/3/dirt*20', cart(0, 0, 0, 'hopper_minecart', (.3, 0, 0))], 0)
circ('hopper_under', 70, [[0, 0, 0, 'hopper[facing=down]'], [0, 1, 0, rail('east_west')], [1, 1, 0, ST], [-1, 1, 0, ST]], [cart(0, 1, 0, 'chest_minecart'), '1/load/0,0,0/0/2/stone*5'], 0)
circ('hopper_into', 70, [[0, 1, 0, 'hopper[facing=down]'], [0, 0, 0, rail('east_west')], [1, 0, 0, ST], [-1, 0, 0, ST]], ['0/fill/0,1,0/0/stone*6', cart(0, 0, 0, 'chest_minecart')], 0)
# 熔炉矿车
circ('furnace', 80, line(20), [cart(0, 0, 0, 'furnace_minecart'), '2/fuel/0,0,0/0/50/1,0'], 0)
circ('furnace_ring', 120, ring, [cart(2, 0, 0, 'furnace_minecart'), '2/fuel/0,0,0/0/200/.9,.1'], 0)
circ('furnace_pull', 90, line(22), [cart(2, 0, 0, 'furnace_minecart'), cart(1, 0, 0, off=(.4, .0625, .5)), '2/fuel/0,0,0/0/100/1,0'], 0)
circ('furnace_push', 90, line(22), [cart(1, 0, 0, 'furnace_minecart'), cart(3, 0, 0), '2/fuel/0,0,0/0/100/1,0'], 0)
# 互相撞、撞牛、牛自己上车
for a, b in (('minecart', 'minecart'), ('chest_minecart', 'minecart'), ('minecart', 'hopper_minecart')):
    circ(f'bump_{a}_{b}', 80, line(20), [cart(0, 0, 0, a, (.4, 0, 0)), cart(6, 0, 0, b)], 0)
circ('bump_head', 80, line(16), [cart(0, 0, 0, v=(.4, 0, 0)), cart(12, 0, 0, v=(-.3, 0, 0))], 0)
circ('train', 90, line(22), [cart(5 - k, 0, 0, off=(.5 + k * .02, .0625, .5), v=(.3 if k == 4 else 0, 0, 0)) for k in range(5)], 0)
circ('train_ring', 120, ring, [cart(1 + k, 0, 0, v=(.3, 0, 0)) for k in range(3)], 0)
circ('ride', 60, line(16), [cart(0, 0, 0, v=(.3, 0, 0)), '0/ent/2,0,2/cow/.5,0,.5', '1/ride/0,0,0/1/0'], 0)
circ('ride_hill', 100, track, [cart(0, 0, 0, v=(.6, 0, 0)), '0/ent/2,0,3/cow/.5,0,.5', '1/ride/0,0,0/1/0'], 0)
circ('pick_cow', 60, line(16), [cart(0, 0, 0, v=(.35, 0, 0)), '0/ent/6,0,0/cow/.5,.0625,.5'], 0)
circ('chest_cow', 60, line(16), [cart(0, 0, 0, 'chest_minecart', v=(.35, 0, 0)), '0/ent/6,0,0/cow/.5,.0625,.5'], 0)
circ('piston_cart', 40, [[0, 0, 0, 'piston[facing=east]']] + line(8, x0=1), [cart(1, 0, 0), f'3/set/-1,0,0/{RB}', '10/set/-1,0,0/air'], 1)
# 随机的线路：随手铺，有动力铁轨、坡、弯，放一两辆车
for i in range(80):
    x, y, z = 0, 0, 0
    h = {(0, 0): 0}
    path = [(0, 0)]
    d = rnd.choice(list(D4.values()))
    for _ in range(rnd.randint(8, 22)):
        if rnd.random() < .35: d = rnd.choice([(d[1], d[0]), (-d[1], -d[0])])
        q = (path[-1][0] + d[0], path[-1][1] + d[1])
        if q in h or max(map(abs, q)) > 7: continue
        t = h[path[-1]]
        h[q] = max(0, min(4, t + rnd.choice([0, 0, 0, 1, -1])))
        path.append(q)
    ground = [[x, y, z, ST] for (x, z), t in h.items() for y in range(t)]
    rails, power = [], []
    for x, z in path:
        k = rnd.random()
        s = rnd.choice(['north_south', 'east_west'])
        if k < .2:
            rails.append([x, h[x, z], z, P(s)])
            if rnd.random() < .7:
                f = [(x + a, z + b) for a, b in D4.values() if (x + a, z + b) not in h]
                if f: power.append([f[0][0], h[x, z], f[0][1], RB])
        else: rails.append([x, h[x, z], z, rail(s, 'detector_rail' if k < .25 else 'rail')])
    cs = []
    for k in range(rnd.randint(1, 2)):
        x, z = path[min(k * 4 + 1, len(path) - 1)]
        cs.append(cart(x, h[x, z], z, rnd.choice(KINDS[:4]), (round(rnd.uniform(-.6, .6), 2), 0, round(rnd.uniform(-.6, .6), 2)), off=(.5, .3, .5)))
    circ(f'track_{i}', 100, ground + rails + power, cs, 0)

# 激活铁轨把牛抖下去：站到哪（周围随手放些方块、台阶、坑）
ED = ['stone', 'stone', 'smooth_stone_slab[type=bottom]', 'air', 'oak_fence', 'ladder[facing=north]', 'glass', 'snow[layers=3]', 'oak_trapdoor[half=bottom,open=true]', 'oak_trapdoor[half=top,open=false]']
def act(shape): return f'activator_rail[shape={shape}]'
for i in range(60):
    along = rnd.random() < .5  # 东西向
    way = rnd.choice([1, -1])
    at = lambda k: (k * way, 0) if along else (0, k * way)
    sh = 'east_west' if along else 'north_south'
    y0 = rnd.choice([1, 1, 2])
    bl = {}
    for x in range(-4, 5):
        for z in range(-4, 5):
            t = rnd.random()
            for y in range(y0): bl[x, y, z] = ST
            if t < .25: bl[x, y0 - 1, z] = 'air'
            elif t < .3 + (i % 4) * .15: bl[x, y0, z] = rnd.choice(ED)
            if t > .3 and rnd.random() < .1 + (i % 3) * .1: bl[x, y0 + 1, z] = rnd.choice(['stone', 'glass', 'smooth_stone_slab[type=top]'])
    slope = rnd.random() < .2
    for k in range(-3, 4):
        x, z = at(k)
        up = 1 if slope and k > 0 else 0
        for y in range(y0 + up): bl[x, y, z] = ST
        for y in range(y0 + up, y0 + 3): bl.pop((x, y, z), None)
        bl[x, y0 + up, z] = act(sh) if k == 1 and not slope or k == 2 and slope else rail(sh)
    r = [[*p, s] for p, s in bl.items() if 'rail' not in s and s != 'air'] + [[*at(k)[:1], y0 + (1 if slope and k > 0 else 0), at(k)[1], bl[at(k)[0], y0 + (1 if slope and k > 0 else 0), at(k)[1]]] for k in range(-3, 4)]
    a = at(2 if slope else 1)
    v = (.4 * way, 0, 0) if along else (0, 0, .4 * way)
    x, z = at(-3)
    circ(f'eject_{i}', 30, r + [[a[0], y0 - 1 + slope, a[1], RB]], [cart(x, y0, z, v=v), '0/ent/9,0,9/cow/.5,0,.5', '1/ride/0,0,0/1/0'], 0)

# 开过去捎上牛：差一点点就先撞上停住了，所以多试几种速度、距离
for i in range(16):
    v = round(.3 + (i % 8) * .06, 2)
    circ(f'pick_{i}', 40, line(16), [cart(0, 0, 0, v=(v, 0, 0)), f'0/ent/{2 + i // 8},0,0/cow/{rnd.choice([.3, .5, .7])},{rnd.choice([0, .0625])},{rnd.choice([.3, .5, .8])}'], 0)

# 另外跑几千个随机场景时发现的两个：探测铁轨响得太晚；同一块铁轨前后被通知了两次
def found(name, s, cs):
    r = [p.split('/') for p in s.split()]
    r = [[*map(int, p.split(',')), k] for p, k in r]
    circ(name, 60, [[x, 0, z, ST] for x, y, z, _ in r if y] + r, cs, 0)
found('press_in_move', '0,0,0/rail[shape=north_south] -1,0,0/powered_rail[shape=east_west] -2,0,0/detector_rail[shape=east_west] -3,0,0/rail[shape=north_south] -4,0,0/powered_rail[shape=east_west] -5,0,0/rail[shape=north_south] -6,1,0/detector_rail[shape=north_south] -6,1,-1/rail[shape=north_south] -5,1,-1/rail[shape=east_west] -1,0,-1/redstone_block',
      [cart(-1, 0, 0, 'furnace_minecart', (.49, 0, -.21), off=(.5, .3, .5)), cart(-5, 0, 0, v=(-.07, 0, -.33), off=(.5, .3, .5))])
found('told_twice', '0,0,0/rail[shape=north_south] 0,0,-1/rail[shape=north_south] -1,0,-1/rail[shape=north_south] -2,0,-1/powered_rail[shape=north_south] -3,0,-1/powered_rail[shape=east_west] -4,0,-1/rail[shape=north_south] -5,1,-1/rail[shape=east_west] -6,1,-1/rail[shape=north_south] -6,1,-2/detector_rail[shape=north_south] -5,1,-2/rail[shape=east_west] -4,1,-2/detector_rail[shape=north_south] -3,0,-2/redstone_block',
      [cart(0, 0, -1, 'furnace_minecart', (.36, 0, -.34), off=(.5, .3, .5)), cart(-4, 0, -1, 'hopper_minecart', (-.23, 0, .39), off=(.5, .3, .5))])

if __name__ == '__main__': save('rails25.json', run())
