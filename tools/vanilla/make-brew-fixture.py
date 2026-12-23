#!/usr/bin/env python3
"""
酿造和药水（v26）：药水有哪些、怎么酿、效果怎么叠怎么扣血、喷溅和滞留多远，让原版服务端跑一遍，给 tests/brewing.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针，多编译一个 BrewDump.java）。
  写出 src/items/potions.json（游戏自己要用的数据）和 tests/fixtures/brewing26.json（只给测试用）。
"""
import json, os, random
from circuits import commands, root, run

rnd = random.Random(20261222)
Y = -60
n = 0


def at():
    """每个场景隔开一块地方"""
    global n
    n += 1
    return 8 + (n % 14) * 24, 8 + (n // 14 % 14) * 24


commands.append('static')
commands.append('hop 0 -50 0')
for m in ('cow', 'zombie', 'spider'): commands.append(f'tip {m} 4.5 {Y} 4.5')
commands.append('seen')

# ---- 酿造台：随机往里放东西
BOTTLES = ['potion:water'] * 5 + ['potion:awkward'] * 4 + ['potion:swiftness', 'potion:night_vision', 'splash_potion:healing', 'glass_bottle', 'potion:long_poison', 'splash_potion:water', 'potion:mundane']
ING = ['nether_wart', 'nether_wart', 'sugar', 'redstone', 'glowstone_dust', 'gunpowder', 'dragon_breath', 'fermented_spider_eye', 'spider_eye', 'ghast_tear', 'magma_cream', 'golden_carrot', 'pufferfish', 'rabbit_foot', 'phantom_membrane', 'turtle_helmet', 'glistering_melon_slice', 'blaze_powder', 'slime_block', 'cobweb', 'stone', 'breeze_rod']
stands = {}
for i in range(120):
    acts = []
    for k in range(3):
        if rnd.random() < .8: acts.append((0, k, rnd.choice(BOTTLES)))
    acts.append((rnd.randint(0, 5), 3, rnd.choice(ING) + f'*{rnd.randint(1, 4)}'))
    if rnd.random() < .9: acts.append((rnd.randint(0, 8), 4, f'blaze_powder*{rnd.randint(1, 3)}'))
    for _ in range(rnd.randint(1, 7)):
        t = rnd.choice([rnd.randint(5, 1500), 400 + rnd.randint(-3, 8)])
        k = rnd.randint(0, 3)
        what = '-' if rnd.random() < .2 else rnd.choice(BOTTLES) if k < 3 else rnd.choice(ING) + f'*{rnd.randint(1, 3)}'
        acts.append((t, k, what))
    acts.sort(key=lambda a: a[0])
    s = ';'.join(f'{t}/{k}/{w}' for t, k, w in acts)
    stands[f's{i}'] = [1500, s]
    commands.append(f's{i}'.join(['stand ', f' 0 -50 0 1500 {s}']))

# ---- 效果：一串加、去、扣血
EFF = ['regeneration', 'poison', 'wither', 'instant_health', 'instant_damage', 'resistance', 'absorption', 'health_boost', 'fire_resistance', 'speed']
fx = {}
for i in range(160):
    acts = []
    pool = rnd.sample(EFF, rnd.randint(1, 4))
    for _ in range(rnd.randint(2, 9)):
        t, k = rnd.randint(0, 260), rnd.random()
        if k < .78:
            e = rnd.choice(pool)
            acts.append((t, 'add', f'{e},{rnd.choice([0, 0, 0, 1, 1, 2, 4])},{1 if e.startswith("instant") else rnd.choice([1, 5, 30, 60, 100, 200, 400, -1])}'))
        elif k < .86: acts.append((t, 'rm', rnd.choice(pool)))
        elif k < .95: acts.append((t, 'hurt', str(rnd.choice([1, 3, 5.5]))))
        else: acts.append((t, 'hp', str(rnd.choice([1, 4, 12, 20]))))
    acts.sort(key=lambda a: a[0])
    s = ';'.join('/'.join(map(str, a)) for a in acts)
    mob = rnd.choice(['cow', 'cow', 'zombie', 'spider'])
    x, z = at()
    fx[f'f{i}'] = [mob, 300, s]
    commands.append(f'fx f{i} {mob} {x + .5} {Y} {z + .5} 300 {s}')

# ---- 动：缓降、漂浮、跳跃提升的落地
moves = {}
def move(h, v, ticks, *eff):
    k = f'm{len(moves)}'
    x, z = at()
    moves[k] = [h, v, ticks, list(eff)]
    commands.append(f'move {k} {x + .5} {Y + h} {z + .5} {",".join(map(str, v))} {ticks} {"&".join(eff) or "-"}')
for h in (3.5, 6, 11, 18): move(h, [0, 0, 0], 60)
for h in (6, 11): move(h, [.2, .3, -.1], 160, 'slow_falling,0,400')
move(12, [0, -1, 0], 160, 'slow_falling,0,20')
for a in (0, 1, 4): move(.5, [0, 0, .1], 80, f'levitation,{a},50')
move(8, [.1, -.6, 0], 80, 'levitation,0,30')
move(9, [0, 0, 0], 80, 'levitation,0,30', 'slow_falling,0,45')
for a in (0, 1, 3): move(9, [0, 0, 0], 40, f'jump_boost,{a},200')
move(15, [0, 0, 0], 60, 'resistance,1,200')
move(15, [0, 0, 0], 60, 'absorption,1,200')
for _ in range(40):
    eff = rnd.sample(['slow_falling', 'levitation', 'jump_boost', 'resistance', 'health_boost', 'regeneration'], rnd.randint(1, 3))
    move(round(rnd.uniform(.5, 14), 2), [round(rnd.uniform(-.3, .3), 3), round(rnd.uniform(-.8, .6), 3), round(rnd.uniform(-.3, .3), 3)], 120, *[f'{e},{rnd.choice([0, 0, 1, 3])},{rnd.choice([5, 20, 40, 90, 200])}' for e in eff])

# ---- 喷溅
splashes = {}
POT = ['swiftness', 'healing', 'strong_harming', 'poison', 'long_regeneration', 'strong_healing', 'harming', 'turtle_master', 'slowness', 'water', 'awkward']
for i in range(60):
    p = rnd.choice(POT)
    who = []
    for _ in range(rnd.randint(1, 4)):
        q = [round(rnd.uniform(-4.6, 4.6), 3), round(rnd.choice([0, 0, rnd.uniform(-1, 2.5)]), 3), round(rnd.uniform(-4.6, 4.6), 3)]
        who.append([rnd.choice(['cow', 'zombie', 'chicken', 'pig'])] + q + ([200] if p == 'water' else []))
    hit = rnd.choice([-1, -1, 0])
    x, z = at()
    splashes[f'p{i}'] = [p, hit, who]
    commands.append(f'splash p{i} splash_potion:{p} {x + .5} {Y + 1} {z + .5} {hit} ' + '&'.join(','.join(map(str, w)) for w in who))

# ---- 滞留
clouds = {}
for i in range(24):
    p = rnd.choice(POT[:9])
    who = [[rnd.choice(['cow', 'zombie', 'pig']), round(rnd.uniform(-3.2, 3.2), 3), 0, round(rnd.uniform(-3.2, 3.2), 3), rnd.choice([1, 1, 5, 40, 200, 400])] for _ in range(rnd.randint(0, 3))]
    if not who: who = [['cow', 5, 0, 5, 1]]
    x, z = at()
    clouds[f'c{i}'] = [p, who]
    commands.append(f'cloud c{i} lingering_potion:{p} {x + .5} {Y} {z + .5} 640 ' + '&'.join(','.join(map(str, w)) for w in who))
throws = {}
for i in range(6):
    v = [round(rnd.uniform(-.4, .4), 3), round(rnd.uniform(-.1, .6), 3), round(rnd.uniform(-.4, .4), 3)]
    x, z = at()
    throws[f't{i}'] = v
    commands.append(f'throw t{i} {x + .5} {Y + 20} {z + .5} {",".join(map(str, v))} 25')

kinds = run('BrewDump', 352)

potions, effects = {}, {}
for name, base, color, *rest in kinds.pop('potion'):
    potions[name] = {'base': base, 'color': int(color), 'effects': [[e.split(',')[0], int(e.split(',')[1]), int(e.split(',')[2])] for e in (rest[0].split() if rest else [])]}
for name, color, instant, blend, *rest in kinds.pop('effect'):
    m = [a.split(',') for a in (rest[0].split() if rest else [])]
    effects[name] = {'color': int(color), 'mods': {a: [float(v), op] for a, v, op in m}}
mixes = kinds.pop('mix')
# 容器的（火药、龙息）和药水的（下界疣……）分开存；三种瓶子的配方一样，只留 potion 那份
brews = {}
for a, i, b in mixes:
    (ca, pa), (cb, pb) = a.split(':'), b.split(':')
    if ca != cb: brews.setdefault('bottle', {})[f'{ca}+{i}'] = cb
    elif ca == 'potion': brews.setdefault('potion', {}).setdefault(i, {})[pa] = pb
rows = lambda d: '{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in d.items()) + '\n}'
out = os.path.join(root, 'src', 'items', 'potions.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{\n"potions": ' + rows(potions) + ',\n"effects": ' + rows(effects) + ',\n"bottle": ' + json.dumps(brews['bottle']) + ',\n"brew": ' + rows(brews['potion']) + '\n}\n')
fix = os.path.join(root, 'tests', 'fixtures', 'brewing26.json')
data = {'stand': stands, 'fx': fx, 'move': moves, 'splash': splashes, 'cloud': clouds, 'throw': throws}
with open(fix, 'w', encoding='utf-8') as f:
    f.write('{\n"in": ' + rows({k: v for k, v in data.items()}) + ',\n"mix": ' + json.dumps(mixes))
    for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    f.write('\n}\n')
print('写出', out, os.path.getsize(out) // 1024, 'KB', fix, os.path.getsize(fix) // 1024, 'KB', {k: len(v) for k, v in kinds.items()}, len(potions), len(effects), len(mixes))
