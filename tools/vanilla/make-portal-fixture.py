#!/usr/bin/env python3
"""
下界传送门（v28）：让原版服务端跑一遍，给 tests/portals28.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针，多编译 MonsterDump.java、PortalDump.java）。
  地形不存在夹具里：Java 和测试各有一份一样的公式（hash / terrain），按种子算出来。
"""
import json, os, random
from circuits import commands, root, run

rnd = random.Random(20261224)
Y = -60
inputs = {}
def add(kind, name, *args):
    inputs.setdefault(kind, {})[name] = list(args)
    commands.append(' '.join([kind, name, *map(str, args)]))
O = 'minecraft:obsidian'
def cell(axis, a, y, b): return (a, y, b) if axis == 'x' else (b, y, a)
def txt(cells): return ';'.join(f'{x},{y},{z},{s}' for (x, y, z), s in cells.items()) or '-'

def frame(axis, a0, y0, b, w, h, corners=True, inside=None, miss=()):
    """axis 方向从 a0 开始、宽 w 高 h 的洞外面一圈黑曜石"""
    c = {}
    for i in range(-1, w + 1):
        for j in range(-1, h + 1):
            edge = i in (-1, w) or j in (-1, h)
            corner = i in (-1, w) and j in (-1, h)
            if edge and (corners or not corner) and (i, j) not in miss: c[cell(axis, a0 + i, y0 + j, b)] = O
            elif not edge and inside: c[cell(axis, a0 + i, y0 + j, b)] = inside
    return c

# ---- 点门：大小、方向、点哪一格、缺角、缺一块、里面有东西；点着以后拆
k = 0
for axis in 'xz':
    for w, h in ((2, 3), (1, 3), (2, 2), (3, 3), (4, 5), (5, 4), (21, 21), (21, 3), (2, 21), (22, 3), (2, 22), (7, 9)):
        for _ in range(2 if w * h > 100 else 3):
            c = frame(axis, 5, Y + 1, 8, w, h, corners=rnd.random() < .5)
            i, j = rnd.randrange(w), rnd.randrange(h)
            broken = [cell(axis, 5 + rnd.randrange(w), Y + 1 + h, 8)] if rnd.random() < .4 else []
            broken += [rnd.choice([p for p in c])] if rnd.random() < .7 else []
            broken += [cell(axis, 5 + rnd.randrange(w), Y + 1 + rnd.randrange(h), 8)] if rnd.random() < .5 or not broken else []
            add('light', f'size{k}', ','.join(map(str, cell(axis, 5 + i, Y + 1 + j, 8))), txt(c), ';'.join(f'{x},{y},{z},air' for x, y, z in broken)); k += 1
    for _ in range(14):
        w, h = rnd.choice([(2, 3), (3, 4), (4, 4)])
        c = frame(axis, 5, Y + 1, 8, w, h)
        spot = cell(axis, 5 + rnd.randrange(w), Y + 1 + rnd.randrange(h), 8)
        kind = rnd.choice(['miss', 'inside', 'fire', 'crying', 'soul', 'half', 'water'])
        edge = [p for p in c]
        at = cell(axis, 5 + rnd.randrange(w), Y + 1 + rnd.randrange(h), 8)
        if kind == 'miss': del c[rnd.choice(edge)]
        if at != spot:
            if kind == 'inside': c[at] = rnd.choice(['minecraft:torch', 'minecraft:stone', 'minecraft:short_grass'])
            if kind == 'half': c[at] = f'minecraft:nether_portal[axis={axis}]'
            if kind == 'water': c[at] = 'minecraft:water'
        if kind == 'fire':
            # 底下那排先有一团火，门框最后一块后放（不然火自己就把门点着了）
            low = cell(axis, 5 + rnd.randrange(w), Y + 1, 8)
            last = cell(axis, 5, Y + 1 + h, 8)
            if low != spot:
                del c[last]
                c[low], c[last] = 'minecraft:fire', O
        if kind == 'crying': c[rnd.choice(edge)] = 'minecraft:crying_obsidian'
        # 旁边一格变成别的东西：门正面、门框外面不影响
        around = [cell(axis, 5 + rnd.randrange(w), Y + 1 + rnd.randrange(h), rnd.choice([7, 9])), rnd.choice(edge)]
        add('light', f'{kind}{k}', ','.join(map(str, spot)), txt(c), ';'.join(f'{x},{y},{z},{rnd.choice(["stone", "obsidian", "air"])}' for x, y, z in around)); k += 1
# 两个方向的框叠在一起：先试 X
both = {**frame('x', 5, Y + 1, 8, 3, 3), **frame('z', 7, Y + 1, 6, 3, 3)}
for p in ((5, Y + 1, 8), (6, Y + 1, 8), (6, Y + 2, 8), (6, Y + 1, 7), (6, Y + 3, 9)):
    for q in ([], [(6, Y + 1, 8)]):
        c = {a: s for a, s in both.items() if a not in [(6, y, 8) for y in range(Y + 1, Y + 4)]}
        add('light', f'both{k}', ','.join(map(str, p)), txt(c), ';'.join(f'{x},{y},{z},air' for x, y, z in q) or '-'); k += 1

# ---- 打火石能不能点
k = 0
for axis in 'xz':
    c = frame(axis, 5, Y + 1, 8, 2, 3)
    for j in range(3):
        for i in range(2):
            for d in ('c', 'd', 'e', 'f', 'a'):
                add('can', f'c{k}', ','.join(map(str, cell(axis, 5 + i, Y + 1 + j, 8))), d, txt(c)); k += 1
    big = frame(axis, 5, Y + 1, 8, 4, 5)
    for i, j in ((1, 1), (1, 2), (0, 2), (3, 4), (2, 0)): add('can', f'c{k}', ','.join(map(str, cell(axis, 5 + i, Y + 1 + j, 8))), 'c', txt(big)); k += 1

# ---- 造门：几种地形
k = 0
for kind, n in (('hills', 16), ('spikes', 5), ('caves', 12), ('nethercaves', 8), ('nethertight', 3), ('nethersolid', 2)):
    for _ in range(n):
        nether = kind.startswith('nether')
        y = rnd.randint(4, 120) if nether else rnd.choice([rnd.randint(-60, -20), rnd.randint(-60, 100)])
        add('place', f'p{k}', kind, rnd.randint(1, 500), f'{rnd.randint(20, 28)},{y},{rnd.randint(20, 28)}', rnd.choice('xz')); k += 1

# 下界快到顶的地方：再高一格就放不下了，只能往下挪、硬造一个
for seed in range(4): add('place', f'p{k}', 'netherroof', seed, f'24,{rnd.randint(119, 126)},24', rnd.choice('xz')); k += 1

# ---- 找最近的门
for k in range(40):
    x, y, z = rnd.randint(-10, 20), rnd.randint(-55, -30), rnd.randint(-10, 20)
    r = rnd.choice([18, 40, 60])
    ps = {}
    for _ in range(rnd.choice([1, 2, 4, 8])):
        a = (x + rnd.randint(-r, r), rnd.choice([y, y + 1, y - 1, rnd.randint(-55, 60)]), z + rnd.randint(-r, r))
        ps[a] = 'minecraft:nether_portal[axis=x]'
    if k % 4 == 0: ps = {(x + 5, y + 3, z): 'minecraft:nether_portal[axis=x]', (x + 5, y - 3, z): 'minecraft:nether_portal[axis=x]', (x - 3, y, z + 5): 'minecraft:nether_portal[axis=x]'}
    if k % 5 == 0: ps = {(x + 16, y, z - 16): 'minecraft:nether_portal[axis=z]', (x + 17, y, z): 'minecraft:nether_portal[axis=z]'}
    commands.append('poi ' + txt(ps))
    add('near', f'n{k}', f'{x},{y},{z}', rnd.choice([0, 1]), txt(ps))

# ---- 一片不规则的传送门里最大的矩形
for k in range(60):
    axis = rnd.choice('xz')
    w, h, p = rnd.randint(1, 9), rnd.randint(1, 9), rnd.choice([.6, .8, .95])
    cs = {cell(axis, 5 + i, -50 + j, 8): f'minecraft:nether_portal[axis={axis if rnd.random() < .97 else "z" if axis == "x" else "x"}]' for i in range(w) for j in range(h) if rnd.random() < p}
    own = [a for a, s in cs.items() if f'axis={axis}' in s]
    if not own: continue
    add('rect', f'r{k}', ','.join(map(str, rnd.choice(own))), axis, txt(cs))

# ---- 从哪里进、从哪里出
f = lambda v: round(v, 4)
for k in range(140):
    mob = rnd.choice(['pig', 'zombie', 'chicken', 'enderman', 'item', 'cow', 'slime', 'ghast', 'spider'])
    a, b = rnd.choice('xz'), rnd.choice('xz')
    w1, h1 = rnd.choice([(2, 3), (2, 3), (5, 6), (21, 21)])
    w2, h2 = rnd.choice([(2, 3), (2, 3), (5, 6), (3, 4)])
    p = cell(a, f(5 + rnd.uniform(-.3, w1 + .3)), f(-55 + rnd.choice([0, 0, rnd.uniform(0, h1)])), f(8 + rnd.uniform(-.2, 1.2)))
    q = cell(b, 5, -55, 8)
    block = {}
    for _ in range(rnd.choice([0, 1, 3, 5])):
        c = cell(b, rnd.randint(4, 5 + w2), -55 + rnd.randint(-1, 2), rnd.choice([7, 8, 8, 9]))
        if c != q: block[c] = rnd.choice(['minecraft:stone', 'minecraft:oak_slab[type=bottom]', 'minecraft:oak_fence', 'minecraft:oak_stairs'])
    for i in range(-1, w2 + 1): block[cell(b, 5 + i, -56, 8)] = O
    for j in range(h2): block[cell(b, 4, -55 + j, 8)] = block[cell(b, 5 + w2, -55 + j, 8)] = O
    A = cell(a, 5, -55, 8)
    add('exit', f'e{k}', mob, ','.join(map(str, [*A, w1, h1, a])), ','.join(map(str, p)), ','.join(map(str, [*q, w2, h2, b])), txt({c: s.replace(',', '&') for c, s in block.items()}))

# 正好卡在方块里：往上能挪 1 格
for k in range(140, 180):
    b = rnd.choice('xz')
    A = cell(b, 5, -55, 8)
    p = cell(b, f(6 + rnd.uniform(.2, .8)), -55, f(8 + rnd.uniform(.2, .8)))
    s = rnd.choice(['minecraft:stone', 'minecraft:oak_slab[type=bottom]', 'minecraft:oak_stairs', 'minecraft:chest', 'minecraft:oak_fence', 'minecraft:snow[layers=5]'])
    add('exit', f'e{k}', rnd.choice(['item', 'chicken', 'slime', 'pig', 'zombie']), ','.join(map(str, [*A, 2, 3, b])), ','.join(map(str, p)), ','.join(map(str, [*A, 2, 3, b])), txt({cell(b, 6, -55, 8): s, **({cell(b, 5, -55, 8 + rnd.choice([-1, 1])): 'minecraft:stone'} if k % 3 else {})}))

for creative in (0, 1):
    for s in ('1' * 90, '1' * 40 + '0' * 5 + '1' * 70, '1' * 30 + '0' * 12 + '1' * 85, '10' * 60, '1' * 79 + '0' + '1' * 8):
        commands.append(f'wait {creative} {s}')
for t in ('player', 'pig', 'item', 'enderman', 'minecart', 'arrow'): commands.append(f'delay {t}')

kinds = run('PortalDump', 0)
out = {}
for kind, rows in kinds.items():
    if kind == 'wait': out[kind] = [[int(c), s, r.split()] for c, s, r in rows]
    elif kind == 'delay': out[kind] = {n: int(v) for n, v in rows}
    else: out[kind] = {r[0]: {'in': inputs[kind][r[0]], 'out': r[1] if len(r) == 2 else r[1:]} for r in rows}
for kind, m in inputs.items(): assert len(m) == len(out.get(kind, {})), (kind, len(m), len(out.get(kind, {})))
path = os.path.join(root, 'tests/fixtures/portals28.json')
json.dump(out, open(path, 'w'), separators=(',', ':'))
print({k: len(v) for k, v in out.items()}, os.path.getsize(path))
