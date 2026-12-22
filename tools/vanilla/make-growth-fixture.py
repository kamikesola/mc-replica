#!/usr/bin/env python3
"""
作物、树苗、草……的随机刻（v17）：让原版服务端用固定种子跑，记下哪些格子变了，给 tests/growth.test.ts 对照。

  javac -cp <jar 和库> -d <类目录> tools/vanilla/GrowthDump.java
  python3 tools/vanilla/make-growth-fixture.py <服务端本体 jar> <库目录> <类目录>

超平坦世界（y = -61 草方块，-62、-63 泥土，-64 基岩），正午，randomTickSpeed 0（只有我们自己调的随机刻）。
写出 tests/fixtures/growth17.json：
  scenes:  { 名字: { pos, op, blocks: [[dx, dy, dz, 状态]] } }     位置都相对被 tick 的那一格
  results: [[名字, 种子, 调完以后随机数的 nextInt(), "dx,dy,dz=状态;……"]]
  survive: [[下面的方块, 方块, true/false]]
"""
import hashlib, json, os, queue, re, subprocess, sys, tempfile, threading, time

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs, classes = sys.argv[1:4]
Y = -60
scenes = {}
script = []


def scene(name, op, blocks, seeds=20, wait=0, dy=0):
    """blocks 相对 (0, 0, 0)；y = 0 是草方块上面那一格"""
    i = len(scenes)
    ox, oz = (i % 12) * 30, (i // 12) * 30
    scenes[name] = {'pos': [ox, Y + dy, oz], 'op': op, 'blocks': [[x, y - dy, z, s] for x, y, z, s in blocks]}
    for x, y, z, s in blocks:
        script.append(f'set {ox + x} {Y + y} {oz + z} {s}')
    return [f'{op} {name} {ox} {Y + dy} {oz} {seed} {wait}' for seed in range(seeds)]


runs = []
def add(*a, **k): runs.extend(scene(*a, **k))


def field(m, crop, rows=1, c=1):
    """(2c+1)² 的耕地，中间一格种 crop，rows 决定旁边种什么"""
    b = [[x, -1, z, f'farmland[moisture={m}]'] for x in range(-c, c + 1) for z in range(-c, c + 1)]
    b.append([0, 0, 0, crop])
    if rows == 'row': b += [[-1, 0, 0, crop], [1, 0, 0, crop]]
    if rows == 'cross': b += [[-1, 0, 0, crop], [0, 0, 1, crop]]
    if rows == 'diag': b += [[-1, 0, -1, crop]]
    return b


add('wheat_wet', 'random', field(7, 'wheat[age=3]'), 40)
add('wheat_dry', 'random', field(0, 'wheat[age=3]'), 40)
add('wheat_row', 'random', field(7, 'wheat[age=3]', 'row'), 40)
add('wheat_cross', 'random', field(7, 'wheat[age=3]', 'cross'), 60)
add('wheat_diag', 'random', field(7, 'wheat[age=3]', 'diag'), 60)
add('wheat_single', 'random', field(7, 'wheat[age=0]', c=0), 60)
add('wheat_ripe', 'random', field(7, 'wheat[age=7]'), 5)
add('carrots', 'random', field(7, 'carrots[age=6]'), 30)
add('potatoes', 'random', field(7, 'potatoes[age=0]'), 30)
add('beetroots', 'random', field(7, 'beetroots[age=2]'), 60)
add('melon_grow', 'random', field(7, 'melon_stem[age=3]'), 30)
add('melon_fruit', 'random', field(7, 'melon_stem[age=7]'), 60)
add('pumpkin_fruit_dirt', 'random', [[0, -1, 0, 'farmland[moisture=7]'], [0, 0, 0, 'pumpkin_stem[age=7]'], [1, 0, 0, 'stone'], [0, -1, 1, 'stone']], 90)
add('nether_wart', 'random', [[0, -1, 0, 'soul_sand'], [0, 0, 0, 'nether_wart[age=1]']], 40)
add('cane1', 'random', [[1, -1, 0, 'water'], [0, 0, 0, 'sugar_cane[age=15]']], 3)
add('cane1_young', 'random', [[1, -1, 0, 'water'], [0, 0, 0, 'sugar_cane[age=7]']], 3)
add('cane3', 'random', [[1, -1, 0, 'water'], [0, 0, 0, 'sugar_cane'], [0, 1, 0, 'sugar_cane'], [0, 2, 0, 'sugar_cane[age=15]']], 3, dy=2)
add('cane_mid', 'random', [[1, -1, 0, 'water'], [0, 0, 0, 'sugar_cane[age=15]'], [0, 1, 0, 'sugar_cane']], 3)
add('cactus2', 'random', [[0, -1, 0, 'sand'], [0, 0, 0, 'cactus'], [0, 1, 0, 'cactus[age=15]']], 3, dy=1)
add('cactus_blocked', 'random', [[0, -1, 0, 'sand'], [0, 0, 0, 'cactus[age=15]'], [1, 1, 0, 'stone']], 3)
add('farm_dry', 'random', [[0, -1, 0, 'farmland[moisture=4]']], 3, dy=-1)
add('farm_dry0', 'random', [[0, -1, 0, 'farmland[moisture=0]']], 3, dy=-1)
add('farm_dry0_crop', 'random', [[0, -1, 0, 'farmland[moisture=0]'], [0, 0, 0, 'wheat[age=2]']], 3, dy=-1)
add('farm_near', 'random', [[0, -1, 0, 'farmland[moisture=2]'], [4, -1, -4, 'water']], 3, dy=-1)
add('farm_far', 'random', [[0, -1, 0, 'farmland[moisture=2]'], [5, -1, 0, 'water']], 3, dy=-1)
add('farm_above', 'random', [[0, -2, 0, 'farmland[moisture=2]'], [3, -1, 0, 'water'], [0, -1, 0, 'air']], 3, dy=-2)
add('farm_waterlogged', 'random', [[0, -1, 0, 'farmland[moisture=2]'], [2, -1, 1, 'oak_slab[type=bottom,waterlogged=true]']], 3, dy=-1)
add('farm_covered', 'tick', [[0, -1, 0, 'farmland[moisture=2]'], [0, 0, 0, 'stone']], 2, dy=-1)
add('farm_gate', 'tick', [[0, -1, 0, 'farmland[moisture=2]'], [0, 0, 0, 'oak_fence_gate']], 2, dy=-1)
patch = [[x, -1, z, 'dirt'] for x in range(-3, 4) for z in range(-3, 4) if x or z]
add('grass_spread', 'random', patch, 40, dy=-1)
add('grass_spread_covers', 'random', patch + [[1, 0, 0, 'stone'], [0, 0, 1, 'snow[layers=1]'], [-1, 0, 0, 'oak_slab[type=bottom]'], [0, 0, -1, 'oak_leaves[persistent=true]'], [1, 0, 1, 'glass'],
     [-1, 0, -1, 'snow[layers=4]'], [1, 0, -1, 'oak_slab[type=top]']], 60, wait=0, dy=-1)
add('mycelium_spread', 'random', patch + [[0, -1, 0, 'mycelium']], 20, dy=-1)
for n, b in [('stone', 'stone'), ('slab', 'oak_slab[type=bottom]'), ('slab_top', 'oak_slab[type=top]'), ('snow1', 'snow[layers=1]'), ('snow3', 'snow[layers=3]'), ('snow8', 'snow[layers=8]'), ('glass', 'glass'), ('leaves', 'oak_leaves[persistent=true]'),
             ('water', 'water'), ('ice', 'ice'), ('stairs', 'oak_stairs[half=bottom]'), ('stairs_top', 'oak_stairs[half=top]'), ('path', 'dirt_path'), ('farmland', 'farmland'), ('tinted', 'tinted_glass'), ('carpet', 'white_carpet'), ('chest', 'chest')]:
    add('grass_under_' + n, 'random', [[0, 0, 0, b]], 2, dy=-1)
add('leaves7', 'random', [[0, 1, 0, 'oak_leaves[distance=7]']], 2, dy=1)
add('leaves7p', 'random', [[0, 1, 0, 'oak_leaves[distance=7,persistent=true]']], 2, dy=1)
add('leaves6', 'random', [[0, 1, 0, 'oak_leaves[distance=6]']], 2, dy=1)
add('leaves_tick', 'tick', [[0, 1, 0, 'oak_leaves[distance=1]'], [1, 1, 0, 'oak_leaves[distance=3]'], [0, 2, 0, 'oak_leaves[distance=5]']], 1, dy=1)
add('leaves_tick_log', 'tick', [[0, 1, 0, 'oak_leaves[distance=5]'], [1, 1, 0, 'birch_log'], [0, 2, 0, 'oak_leaves[distance=5]']], 1, dy=1)
add('leaves_tick_none', 'tick', [[0, 1, 0, 'oak_leaves[distance=1]'], [0, 2, 0, 'oak_leaves[distance=7]']], 1, dy=1)
for d in (2, 4, 5, 6):
    add(f'ice_glow{d}', 'random', [[0, -1, 0, 'ice'], [0, 0, 0, 'air'], [d - 1, 0, 0, 'glowstone']], 1, dy=-1)
    add(f'snow_glow{d}', 'random', [[0, 0, 0, 'snow[layers=2]'], [d, 0, 0, 'glowstone']], 1)
add('berry', 'random', [[0, 0, 0, 'sweet_berry_bush[age=1]']], 30)
add('berry_ripe', 'random', [[0, 0, 0, 'sweet_berry_bush[age=3]']], 5)
add('cocoa', 'random', [[1, 0, 0, 'jungle_log'], [0, 0, 0, 'cocoa[age=0,facing=east]']], 30)

SAP = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'cherry', 'dark_oak', 'pale_oak']
T = 150
add('sapling0', 'random', [[0, 0, 0, 'oak_sapling[stage=0]']], 30)
add('sapling_dark', 'random', [[0, 0, 0, 'oak_sapling[stage=1]']] + [[x, y, z, 'stone'] for x in range(-2, 3) for y in range(0, 4) for z in range(-2, 3) if max(abs(x), abs(z)) == 2 or y == 3], 30)
for s in SAP:
    add('tree_' + s, 'bone', [[0, 0, 0, s + '_sapling[stage=1]']], 40 if s not in ('dark_oak', 'pale_oak') else 6, wait=T)
for s in ('spruce', 'jungle', 'dark_oak', 'pale_oak'):
    for n, (ax, az) in {'a': (0, 0), 'd': (-1, -1)}.items():
        add(f'tree2_{s}_{n}', 'bone', [[ax + i, 0, az + j, s + '_sapling[stage=1]'] for i in (0, 1) for j in (0, 1)], 24, wait=T)
for s in ('oak', 'birch', 'cherry'):
    add('tree_flower_' + s, 'bone', [[0, 0, 0, s + '_sapling[stage=1]'], [2, 0, 2, 'poppy']], 60, wait=T)
add('tree_blocked', 'bone', [[0, 0, 0, 'birch_sapling[stage=1]'], [0, 3, 0, 'stone']], 12, wait=T)
add('tree_low', 'bone', [[0, 0, 0, 'oak_sapling[stage=1]'], [0, 5, 0, 'glass']], 30, wait=T)
add('tree_near', 'bone', [[0, 0, 0, 'oak_sapling[stage=1]'], [2, 3, 0, 'stone'], [-1, 4, 1, 'glass'], [-2, 0, 0, 'short_grass']], 30, wait=T)

add('bone_wheat', 'bone', field(7, 'wheat[age=1]'), 20)
add('bone_wheat_max', 'bone', field(7, 'wheat[age=6]'), 5)
add('bone_beet', 'bone', field(7, 'beetroots[age=0]'), 20)
add('bone_stem', 'bone', field(7, 'melon_stem[age=3]'), 40)
add('bone_berry', 'bone', [[0, 0, 0, 'sweet_berry_bush[age=1]']], 3)
add('bone_cocoa', 'bone', [[1, 0, 0, 'jungle_log'], [0, 0, 0, 'cocoa[age=0,facing=east]']], 3)
add('bone_sapling0', 'bone', [[0, 0, 0, 'oak_sapling[stage=0]']], 5)

GROUND = ['grass_block', 'dirt', 'coarse_dirt', 'podzol', 'farmland', 'sand', 'red_sand', 'gravel', 'stone', 'clay', 'mud', 'moss_block', 'soul_sand', 'soul_soil', 'netherrack', 'crimson_nylium', 'mycelium', 'snow_block', 'oak_planks', 'glass',
          'dirt_path', 'oak_leaves', 'terracotta', 'sugar_cane', 'cactus', 'bamboo', 'air', 'oak_slab[type=bottom]', 'oak_slab[type=top]']
PLANT = ['wheat', 'carrots', 'beetroots', 'melon_stem', 'attached_pumpkin_stem[facing=north]', 'nether_wart', 'sugar_cane', 'cactus', 'sweet_berry_bush', 'oak_sapling', 'dandelion', 'short_grass', 'fern', 'dead_bush', 'wither_rose', 'tall_grass[half=lower]',
         'sunflower[half=lower]', 'brown_mushroom', 'crimson_fungus', 'crimson_roots', 'nether_sprouts', 'azalea', 'bamboo', 'moss_carpet', 'white_carpet', 'pink_petals', 'torchflower_crop', 'pitcher_crop[half=lower]', 'mangrove_propagule[hanging=false]', 'snow[layers=1]', 'lily_pad']
surv = []
for i, g in enumerate(GROUND):
    x, z = i * 3, -20
    script.append(f'set {x} {Y - 1} {z} {g}')
    for p in PLANT:
        surv.append(f'survive {g} {x} {Y} {z} {p}')
# 甘蔗旁边有水
script += [f'set 0 {Y - 1} -30 sand', f'set 1 {Y - 1} -30 water', f'set 6 {Y - 1} -30 sand', f'set 7 {Y} -30 stone']
surv += [f'survive sand+water 0 {Y} -30 sugar_cane', f'survive sand+stone 6 {Y} -30 cactus']

tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\nmax-tick-time=-1\nserver-port=25599\n')
open(os.path.join(tmp, 'scenes.txt'), 'w').write('\n'.join(script + ['wait 6000'] + surv + runs) + '\n')
# jar 是签过名的，类都在默认包里，我们的类混不进去：拷一份去掉签名
import zipfile
bare = os.path.join(tmp, 'server-unsigned.jar')
with zipfile.ZipFile(jar) as a, zipfile.ZipFile(bare, 'w') as b:
    for e in a.infolist():
        if re.match(r'META-INF/.*\.(SF|RSA|DSA)$', e.filename): continue
        d = a.read(e)
        if e.filename == 'META-INF/MANIFEST.MF': d = d.split(b'\r\n\r\n')[0] + b'\r\n\r\n'
        b.writestr(e.filename, d)
cp = ':'.join([classes, bare] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx2G', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-cp', cp, 'GrowthDump', 'scenes.txt', 'out.txt'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
lines = queue.Queue()
def pump():
    for l in proc.stdout:
        if 'ERR ' in l or 'Exception' in l: print(l.rstrip())
        lines.put(l.rstrip('\n'))
    lines.put('GROWTH EOF')
threading.Thread(target=pump, daemon=True).start()


def wait_for(pat, timeout=900):
    end = time.time() + timeout
    while time.time() < end:
        try:
            l = lines.get(timeout=1)
        except queue.Empty:
            continue
        if re.search(pat, l): return l
        if 'GROWTH EOF' in l: raise RuntimeError('服务端退出了')
    raise TimeoutError(pat)


def cmd(c, pat):
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(pat)


wait_for(r'Done \(')
for g in ('doMobSpawning false', 'randomTickSpeed 0', 'doWeatherCycle false', 'doDaylightCycle false'):
    cmd('gamerule ' + g, 'now set')
cmd('time set 6000', 'time')
nz = (len(scenes) // 12 + 1) * 30
for z0 in range(-48, nz + 16, 128):
    cmd(f'forceload add -16 {z0} 224 {z0 + 127}', 'orce|arked')
    cmd(f'forceload add 225 {z0} 360 {z0 + 127}', 'orce|arked')
time.sleep(15)
open(os.path.join(tmp, 'go'), 'w').write('')
wait_for('GROWTH DONE')


def slim(b):
    """一棵树几百格，全写出来有 7 MB：超过 12 格的只留格数和 sha1（属性按名字排序，每格一项，按字符串排序，分号连起来）"""
    cells = [c for c in b.split(';') if c]
    if len(cells) <= 12: return b
    norm = sorted(re.sub(r'\[(.*)\]', lambda m: '[' + ','.join(sorted(m.group(1).split(','))) + ']', c) for c in cells)
    return f"#{len(cells)}:{hashlib.sha1(';'.join(norm).encode()).hexdigest()[:16]}"


results, survive = [], []
for l in open(os.path.join(tmp, 'out.txt'), encoding='utf-8'):
    p = l.rstrip('\n').split('\t')
    if len(p) == 3: survive.append([p[0], p[1], p[2] == 'true'])
    else: results.append([p[0], int(p[1]), int(p[2]), slim(p[3].replace('minecraft:', ''))])
out = os.path.join(root, 'tests', 'fixtures', 'growth17.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"scenes": ' + json.dumps(scenes) + ',\n"survive": ' + json.dumps(survive) + ',\n"results": [\n' + ',\n'.join(json.dumps(r) for r in results) + '\n]}\n')
print('写出', out, len(scenes), '个场景', len(results), '次', os.path.getsize(out) // 1024, 'KB')
