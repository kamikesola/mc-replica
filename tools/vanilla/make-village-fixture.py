#!/usr/bin/env python3
"""
村庄、村民、交易（v40）：让原版服务端跑一遍，给 tests/village40.test.ts 对照。

  python3 tools/vanilla/make-village-fixture.py <服务端本体 jar> <库目录> <类目录>

开两次服务端：一次真的主世界（村庄在哪、怎么拼、生成好的区块），一次平坦世界（村民、交易）。
主世界里只留村庄：别的结构装一个数据包关掉，不然矿井、废弃传送门会混进来。
SEED 换一批，WORLD 换世界种子，OUT 写到别的文件，ONLY="lay real" 只跑几种。
"""
import base64, json, os, random, sys, tempfile, zipfile, zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import circuits
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 40)))
WORLD = os.environ.get('WORLD', '20270401')
inputs = {}
only = os.environ.get('ONLY', '').split()


def add(kind, name, *a):
    if only and kind not in only: return
    inputs.setdefault(kind, {})[name] = [str(x) for x in a]
    commands.append(' '.join([kind, name, *map(str, a)]))


out = {}
def collect(rows):
    for kind, items in inputs.items():
        got = {r[0]: r[1:] for r in rows.get(kind, [])}
        for name in items: assert name in got, (kind, name)
        out.setdefault(kind, {}).update({name: {'in': items[name], 'out': got[name]} for name in items})
    inputs.clear()
    commands.clear()


def only_villages():
    pack = tempfile.mkdtemp()
    where = os.path.join(pack, 'minecraft', 'worldgen', 'structure_set')
    os.makedirs(where)
    with zipfile.ZipFile(sys.argv[1]) as jar:
        for e in jar.namelist():
            if e.startswith('data/minecraft/worldgen/structure_set/') and not e.endswith('/villages.json'):
                d = json.loads(jar.read(e))
                d['placement']['frequency'] = 0
                json.dump(d, open(os.path.join(where, os.path.basename(e)), 'w'))
    return pack


# ---- 真的主世界
R = int(os.environ.get('RANGE', 5))
for gx in range(-R, R):
    for gz in range(-R, R): add('lay', f'v{gx}_{gz}', gx, gz)
for i, a in enumerate(json.loads(os.environ.get('REAL', '[]'))): add('real', f'r{i}', *a)
if commands: collect(run('VillageDump', 0, f'level-seed={WORLD}\nlevel-type=minecraft\\:normal\ngenerate-structures=true\n', [(only_villages(), 'minecraft')]))
for c in out.get('real', {}).values(): c['out'][0] = base64.b64encode(zlib.compress(c['out'][0].encode(), 9)).decode()

# ---- 平坦世界
add('soft', 'all')
add('trades', 'all')
add('types', 'all')
add('plan', 'all')
add('faces', 'all')
for i in range(40):
    # 几天里不停地买、来问要不要补货
    game, day = rnd.randrange(1, 40000), rnd.randrange(1, 40000)
    ops = [f't{game}:{day}']
    for _ in range(60):
        k = rnd.random()
        if k < 0.35:
            step = rnd.choice([20, 300, 1200, 2400, 2401, 5000, 12000, 12001, 24000])
            game += step
            day += step if rnd.random() < 0.8 else rnd.randrange(24000)
            ops.append(f't{game}:{day}')
        elif k < 0.65: ops.append('u%d' % rnd.randrange(6))
        elif k < 0.9: ops.append('w')
        elif k < 0.97: ops.append('n%d' % rnd.randrange(-150, 120))
        else: ops.append('z')
    add('shop', f's{i}', rnd.choice(['farmer', 'cleric', 'mason', 'shepherd', 'fletcher']), rnd.randrange(1 << 40), ','.join(ops))
for i in range(40):
    ops = [rnd.choice(['a%d:%d' % (rnd.randrange(5), rnd.choice([1, 2, 3, 20, 25, 25, 40])), 'd', 'a4:2', 'x%d' % rnd.randrange(5)]) for _ in range(40)]
    add('gossip', f'g{i}', ','.join(ops))
for i in range(60):
    ops = [rnd.choice(['u', 'u', 'u', 'r', 'd', 'd', 's%d' % rnd.randrange(-20, 30), 'c']) for _ in range(40)]
    add('price', f'p{i}', rnd.choice([1, 3, 5, 12, 20, 32, 64]), rnd.choice([3, 12, 16]), rnd.choice([0.05, 0.2]), ','.join(ops))
TYPES = ['desert', 'jungle', 'plains', 'savanna', 'snow', 'swamp', 'taiga']
JOBS = ['armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher', 'leatherworker', 'librarian', 'mason', 'shepherd', 'toolsmith', 'weaponsmith']
for j in JOBS:
    for i in range(6): add('offers', f'{j}{i}', j, rnd.choice(TYPES), rnd.randrange(1 << 40))
if commands: collect(run('VillageDump', 0))

path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'village40.json')
json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
print('写出', path, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, 'KB')
