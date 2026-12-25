#!/usr/bin/env python3
"""
要塞、末影之眼、末地传送门、蠹虫（v34）：让原版服务端跑一遍，给 tests/end34.test.ts 对照。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,SmithDump,EndDump}.java
  python3 tools/vanilla/make-end-fixture.py <服务端本体 jar> <库目录> <类目录>

开两次服务端：一次平坦世界（要塞怎么拼、每一格、别的场景），一次真的主世界（128 座要塞在哪、生成好的区块）。
真的主世界里只留要塞：别的结构装一个数据包关掉（frequency 写 0），不然村庄、矿井会混进来。
FULL=/tmp/v- 把原版的方块全写出来；ONLY=real 只跑一种。
"""
import json, os, random, sys, tempfile, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import circuits
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 34)))
WORLD = os.environ.get('WORLD', '20261224')
inputs = {}
only = os.environ.get('ONLY', '').split()


def add(kind, name, *a):
    if only and kind not in only: return
    inputs.setdefault(kind, {})[name] = [str(x) for x in a]
    commands.append(' '.join([kind, name, *map(str, a)]))


def seed(): return rnd.choice([rnd.randrange(-2**63, 2**63), rnd.randrange(-10**6, 10**6)])


out = {}
def collect(rows):
    for kind, items in inputs.items():
        got = {r[0]: r[1:] for r in rows.get(kind, [])}
        for name in items: assert name in got, (kind, name)
        out[kind] = {name: {'in': items[name], 'out': got[name]} for name in items}
    inputs.clear()
    commands.clear()


# ---- 平坦世界
for i in range(int(os.environ.get('LAYOUTS', 60))): add('layout', f'l{i}', seed(), rnd.randrange(-40000, 40000), rnd.randrange(-40000, 40000))
# 一万多座里才有一座，抽到的一块正好贴着最深能到的那一层
add('layout', 'deep', 1350, 5, -7)
for i in range(int(os.environ.get('BLOCKS', 5))): add('blocks', f'b{i}', seed(), rnd.randrange(-3, 4), rnd.randrange(-3, 4), rnd.randrange(1000))
FACE = ['north', 'south', 'west', 'east']
IN = ['south'] * 3 + ['west'] * 3 + ['north'] * 3 + ['east'] * 3
RING = [(i - 1, -2) for i in range(3)] + [(2, i - 1) for i in range(3)] + [(1 - i, 2) for i in range(3)] + [(-2, 1 - i) for i in range(3)]
# 朝里的十二种点法；四面各朝一个方向的 256 种；差一个的
for i, (x, z) in enumerate(RING): add('frames', f'in{i}', f'{x},{z}', ','.join(IN))
for i in range(256):
    q = [FACE[i >> (2 * k) & 3] for k in range(4)]
    x, z = RING[rnd.randrange(12)]
    add('frames', f'side{i}', f'{x},{z}', ','.join(q[k // 3] for k in range(12)))
# 原版的图案转 8 个方向都算数（框架乱朝着也行）：每个方向 × 最后放的是哪一个
VEC = {'north': (0, -1), 'south': (0, 1), 'west': (-1, 0), 'east': (1, 0)}
for up in FACE:
    for f in (1, -1):
        (ux, uz), rows = VEC[up], ['?vvv?', '>???<', '>???<', '>???<', '?^^^?']
        cx, cz = f * uz, -f * ux
        where = {}
        for j, row in enumerate(rows):
            for i, ch in enumerate(row):
                if ch != '?': where[(cx * (i - 2) - ux * (j - 2), cz * (i - 2) - uz * (j - 2))] = {'v': 'north', '>': 'west', '<': 'east', '^': 'south'}[ch]
        for i, (x, z) in enumerate(RING): add('frames', f'turn_{up}{f}_{i}', f'{x},{z}', ','.join(where[c] for c in RING))
for i in range(6):
    f = list(IN)
    f[i * 2] = rnd.choice([d for d in FACE if d != f[i * 2]])
    x, z = RING[rnd.randrange(12)]
    add('frames', f'off{i}', f'{x},{z}', ','.join(f))
add('podium', 'on', 'true')
add('podium', 'off', 'false')
for i in range(12):
    far = rnd.choice([3, 11, 30, 900])
    add('eye', f'e{i}', *[round(rnd.uniform(100, 101), 3), round(rnd.uniform(-20, 40), 3), round(rnd.uniform(100, 101), 3)], 100 + rnd.randrange(-far, far + 1), rnd.choice([0, 0, 40]), 100 + rnd.randrange(-far, far + 1))
for i in range(12):
    spots = {(rnd.randrange(-12, 13), rnd.randrange(-6, 7), rnd.randrange(-12, 13)) for _ in range(rnd.choice([4, 30, 120]))}
    add('friends', f'f{i}', seed(), ';'.join(','.join(map(str, c)) for c in sorted(spots)))
HOSTS = ['stone', 'deepslate[axis=x]', 'cobblestone', 'stone_bricks', 'mossy_stone_bricks', 'cracked_stone_bricks', 'chiseled_stone_bricks', 'dirt', 'air', 'andesite']
for i in range(40): add('hide', f'h{i}', seed(), rnd.choice([0, 0.4, 0.5, 0.6]), ';'.join(rnd.choice(HOSTS) for _ in range(6)))
add('arrive', 'player', 'player')
add('arrive', 'pig', 'pig')
if commands: collect(run('EndDump', 160))

# ---- 真的主世界
add('rings', 'world')
for i in range(12): add('near', f'n{i}', *[rnd.randrange(-6000, 6000), rnd.choice([64, 200, -30]), rnd.randrange(-6000, 6000)])
add('near', 'home', 0, 70, 0)
for i, (x, z) in enumerate(json.loads(os.environ.get('REAL', '[[-84,-44],[-85,-44],[-86,-45],[-83,-43],[-85,-45],[-84,-47]]'))): add('real', f'g{i}', x, z)
if commands:
    pack = tempfile.mkdtemp()
    where = os.path.join(pack, 'minecraft', 'worldgen', 'structure_set')
    os.makedirs(where)
    with zipfile.ZipFile(sys.argv[1]) as jar:
        for e in jar.namelist():
            if e.startswith('data/minecraft/worldgen/structure_set/') and not e.endswith('strongholds.json'):
                d = json.loads(jar.read(e))
                d['placement']['frequency'] = 0
                json.dump(d, open(os.path.join(where, os.path.basename(e)), 'w'))
    collect(run('EndDump', 0, f'level-seed={WORLD}\nlevel-type=minecraft\\:normal\ngenerate-structures=true\n', [(pack, 'minecraft')]))

path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'end34.json')
json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
print('写出', path, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, 'KB')
