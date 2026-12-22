#!/usr/bin/env python3
"""
会掉的方块、发射器 / 投掷器、漏斗（v22）：让原版服务端跑一遍，给 tests/machines.test.ts 对照。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java tools/vanilla/MachineDump.java
  python3 tools/vanilla/make-machine-fixture.py <服务端本体 jar> <库目录> <类目录>

超平坦世界（y = -61 草方块）。写出 tests/fixtures/machines22.json。
"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time, zipfile

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
jar, libs, classes = sys.argv[1:4]
Y = -60
scenes, script, runs = {}, [], []
SPREAD = 7046029254386


def place(name, blocks):
    i = len(scenes)
    ox, oz = (i % 14) * 20, (i // 14) * 20
    scenes[name] = blocks
    for x, y, z, s in blocks: script.append(f'set {ox + x} {Y + y} {oz + z} {s}')
    return ox, oz


def box(x0, x1, y0, y1, z0, z1, s): return [[x, y, z, s] for x in range(x0, x1 + 1) for y in range(y0, y1 + 1) for z in range(z0, z1 + 1)]


# ---- 往下掉
def fall(name, block, h, blocks=(), seeds=1, cow=0):
    ox, oz = place('fall_' + name, list(blocks) + [[0, h, 0, block]])
    # 种子要隔得开：java.util.Random 挨着的小种子，第一个 nextFloat 全是 0.73 左右
    for s in range(seeds): runs.append(f'fall {name}:{s} {ox} {Y + h} {oz} {s * SPREAD} {cow}')

for h in (1, 3, 9, 22): fall(f'sand{h}', 'sand', h)
under = {'torch': [[0, 0, 0, 'torch']], 'slab': [[0, 0, 0, 'oak_slab[type=bottom]']], 'topslab': [[0, 0, 0, 'oak_slab[type=top]']], 'grass': [[0, 0, 0, 'short_grass']], 'snow1': [[0, 0, 0, 'snow[layers=1]']], 'snow3': [[0, 0, 0, 'snow[layers=3]']],
         'web': [[0, 1, 0, 'cobweb']], 'soul': [[0, -1, 0, 'soul_sand']], 'fence': [[0, 0, 0, 'oak_fence']], 'slime': [[0, -1, 0, 'slime_block']], 'water': [[0, 0, 0, 'water'], [0, 1, 0, 'water']], 'lava': [[0, -1, 0, 'lava']],
         'fire': [[0, 0, 0, 'fire']], 'carpet': [[0, 0, 0, 'white_carpet']], 'path': [[0, -1, 0, 'dirt_path']], 'farm': [[0, -1, 0, 'farmland']], 'hopper': [[0, 0, 0, 'hopper']], 'cactus': [[0, -1, 0, 'sand'], [0, 0, 0, 'cactus']],
         'leaves': [[0, 0, 0, 'oak_leaves[persistent=true]']], 'powdersnow': [[0, 0, 0, 'powder_snow']], 'chest': [[0, 0, 0, 'chest']], 'rail': [[0, 0, 0, 'rail']], 'ladder': [[0, 0, 0, 'ladder[facing=north]'], [0, 0, 1, 'stone'], [0, 1, 1, 'stone']],
         'tallgrass': [[0, 0, 0, 'tall_grass[half=lower]'], [0, 1, 0, 'tall_grass[half=upper]']], 'seagrass': [[0, 0, 0, 'seagrass'], [0, 1, 0, 'water']], 'bed': [[0, 0, 0, 'red_bed[part=foot,facing=north]'], [0, 0, -1, 'red_bed[part=head,facing=north]']]}
for n, b in under.items(): fall('sand_' + n, 'gravel' if n in ('slab', 'web') else 'sand', 5, b)
for n in ('water', 'lava', 'torch'): fall('powder_' + n, 'red_concrete_powder', 5, under[n])
fall('powder_side', 'blue_concrete_powder', 4, [[1, 0, 0, 'water']])
fall('powder_fast', 'lime_concrete_powder', 26, [[0, 3, 0, 'water']])
fall('powder_flow', 'red_concrete_powder', 5, [[0, 0, 0, 'water[level=3]']])
fall('egg', 'dragon_egg', 4)
fall('anvil', 'anvil[facing=west]', 3, seeds=12)
fall('anvil_high', 'anvil[facing=west]', 12, seeds=30)
fall('anvil_chipped', 'chipped_anvil[facing=north]', 12, seeds=8)
fall('anvil_damaged', 'damaged_anvil[facing=north]', 12, seeds=20)
for h in (2, 3, 4, 6, 20): fall(f'anvil_cow{h}', 'anvil[facing=west]', h, cow=1)
fall('sand_cow', 'sand', 6, cow=1)

fall('anvil_water', 'anvil[facing=west]', 14, [[0, y, 0, 'water'] for y in range(9)], seeds=8, cow=1)
fall('sand_flow', 'sand', 6, [[0, 2, 0, 'water[level=1]'], [1, 2, 0, 'water[level=3]'], [0, 1, 0, 'water[level=8]'], [0, 0, 0, 'water[level=8]']])

ox, oz = place('free', [])
runs.append(f'free {ox} {Y} {oz}')
ox, oz = place('touch', [])
for d in ((0, -1, 0), (0, 1, 0), (1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1)):
    for w in ('water', 'water[level=5]', 'water[level=8]', 'oak_slab[type=bottom,waterlogged=true]', 'oak_stairs[facing=east,waterlogged=true]', 'oak_leaves[persistent=true,waterlogged=true]', 'lava', 'seagrass', 'stone'):
        runs.append(f'touch t {ox} {Y + 3} {oz} {d[0]} {d[1]} {d[2]} {w}')

# ---- 发射器、投掷器
DIR = {'down': (0, -1, 0), 'up': (0, 1, 0), 'north': (0, 0, -1), 'south': (0, 0, 1), 'west': (-1, 0, 0), 'east': (1, 0, 0)}
def disp(name, items, front='air', facing='east', seeds=1, kind='dispenser', extra=()):
    d = DIR[facing]
    ox, oz = place('disp_' + name, [[0, 3, 0, f'{kind}[facing={facing},triggered=true]'], [d[0], 3 + d[1], d[2], front]] + list(extra))
    for s in range(seeds): runs.append(f'disp {name} {ox} {Y + 3} {oz} {s * SPREAD} {items}')

SHOT = ['stone*3', 'arrow*2', 'snowball', 'egg', 'experience_bottle', 'fire_charge*2', 'tnt*2']
for f in DIR:
    for it in SHOT: disp(f'{it.split("*")[0]}_{f}', it, facing=f, seeds=3)
FRONT = {'air': 'air', 'stone': 'stone', 'water': 'water', 'flow': 'water[level=2]', 'lava': 'lava', 'slab': 'oak_slab[type=bottom]', 'wetslab': 'oak_slab[type=bottom,waterlogged=true]', 'snow': 'powder_snow', 'grass': 'short_grass', 'torch': 'torch',
         'tnt': 'tnt', 'campfire': 'campfire[lit=false]', 'litcamp': 'campfire[lit=true]', 'candle': 'red_candle[lit=false]', 'wetcandle': 'red_candle[lit=false,waterlogged=true]', 'chest': 'chest', 'mud': 'dirt', 'cake': 'candle_cake[lit=false]'}
for n, b in FRONT.items():
    ex = [[1, 2, 0, 'grass_block' if n != 'air' else 'stone']]
    for it in ('bucket', 'bucket*3', 'water_bucket', 'lava_bucket', 'powder_snow_bucket', 'flint_and_steel', 'glass_bottle*2', 'arrow'):
        disp(f'{it.replace("*", "x")}@{n}', it, b, extra=ex)
for n, b, ex in (('wheat', 'wheat[age=2]', [[1, 2, 0, 'farmland']]), ('ripe', 'wheat[age=7]', [[1, 2, 0, 'farmland']]), ('stone', 'stone', []), ('sapling', 'oak_sapling', [[1, 2, 0, 'grass_block']])): disp('bone_' + n, 'bone_meal*4', b, extra=ex, seeds=1 if n in ('stone', 'ripe') else 0 + 1)
disp('full_bucket', 'bucket*2,stone*64,stone*64,stone*64,stone*64,stone*64,stone*64,stone*64,stone*64', 'water')
disp('helmet', 'iron_helmet')
disp('empty', '-')
disp('shears', 'shears')
disp('pick', 'stone*5,-,dirt*2,-,oak_log,-,-,cobblestone*64,apple', seeds=40)
for f in DIR: disp(f'drop_{f}', 'arrow*3', facing=f, kind='dropper', seeds=2)
for n, b in (('chest', 'chest'), ('barrel', 'barrel'), ('hopper', 'hopper'), ('furnace', 'furnace'), ('dispenser', 'dispenser')):
    disp('into_' + n, 'coal*2', b, kind='dropper')
disp('into_furnace_top', 'coal*2', 'furnace', facing='down', kind='dropper')
disp('into_furnace_side_bad', 'dirt*2', 'furnace', kind='dropper')
disp('into_furnace_below', 'coal*2', 'furnace', facing='up', kind='dropper')

# ---- 火焰弹飞出去
def ball(name, extra=(), facing='east', cow=0, seeds=2):
    ox, oz = place('ball_' + name, [[0, 3, 0, f'dispenser[facing={facing},triggered=true]']] + list(extra))
    for s in range(seeds): runs.append(f'ball {name}:{s} {ox} {Y + 3} {oz} {s * SPREAD} {cow}')

wall = lambda b: box(5, 5, 1, 5, -2, 2, b)
ball('far')
ball('wall', wall('stone'))
ball('planks', wall('oak_planks'))
ball('stairs', wall('oak_stairs[facing=west,half=bottom]'))
ball('tnt', wall('tnt'))
ball('glass', wall('glass'))
ball('water', box(1, 8, 2, 4, -1, 1, 'water'))
ball('floor', facing='down')
ball('grass', box(3, 5, 0, 4, -2, 2, 'short_grass') + wall('netherrack'))
ball('campfire', wall('campfire[lit=false]'))
ball('candle', wall('red_candle[lit=false]') + box(5, 5, 0, 0, -2, 2, 'stone'))
ball('cow', box(1, 6, 2, 2, -2, 2, 'stone'), cow=1)

# ---- 漏斗：{名字: 位置, 方块, 东西}，按列表的顺序 tick
def hop(name, parts, ticks=80, drops=(), extra=()):
    ox, oz = place('hop_' + name, [[*xyz, b] for xyz, b, _ in parts] + list(extra))
    for (x, y, z), b, items in parts:
        for i, it in items.items(): runs.append(f'fill {ox + x} {Y + y} {oz + z} {i} {it}')
    for x, y, z, it in drops: runs.append(f'drop {ox + x} {Y + y} {oz + z} {it}')
    runs.append(f'hop {name} {ticks} ' + ';'.join(f'{ox + x},{Y + y},{oz + z}' for (x, y, z), _, _ in parts))

C, H = 'chest[type=single]', lambda f, on='true': f'hopper[facing={f},enabled={on}]'
hop('down', [((0, 3, 0), C, {0: 'stone*5', 5: 'dirt*3'}), ((0, 2, 0), H('down'), {}), ((0, 1, 0), C, {})])
hop('down_rev', [((0, 1, 0), C, {}), ((0, 2, 0), H('down'), {}), ((0, 3, 0), C, {0: 'stone*5', 5: 'dirt*3'})])
chain = [((x, 2, 0), H('east'), {0: 'stone*6', 1: 'arrow*2'} if x == 0 else {}) for x in range(5)] + [((5, 2, 0), C, {})]
hop('chain', chain, 120)
hop('chain_rev', chain[::-1], 120)
hop('chain_mix', [chain[i] for i in (2, 0, 4, 1, 3, 5)], 120)
hop('stack', [((0, 4, 0), H('down'), {0: 'stone*4'}), ((0, 3, 0), H('down'), {}), ((0, 2, 0), H('down'), {}), ((0, 1, 0), 'barrel', {})], 100)
hop('locked', [((0, 3, 0), C, {0: 'stone*5'}), ((0, 2, 0), H('down', 'false'), {1: 'dirt*2'}), ((0, 1, 0), C, {})], 30)
hop('loop', [((0, 2, 0), H('east'), {0: 'stone*3'}), ((1, 2, 0), H('west'), {})], 70)
hop('furnace', [((0, 4, 0), C, {0: 'iron_ore*2', 1: 'dirt*2', 2: 'coal*2'}), ((0, 3, 0), H('down'), {}), ((0, 2, 0), 'furnace', {}), ((1, 2, 0), H('west'), {0: 'dirt', 1: 'coal*3', 2: 'bucket*2', 3: 'lava_bucket'}), ((0, 1, 0), H('down'), {}), ((0, 0, 0), C, {})], 110)
hop('furnace_out', [((0, 3, 0), 'furnace', {0: 'iron_ore*3', 1: 'bucket', 2: 'iron_ingot*4'}), ((0, 2, 0), H('down'), {}), ((0, 1, 0), C, {})], 70)
hop('furnace_fuel', [((0, 3, 0), 'furnace', {0: 'iron_ore*3', 1: 'coal*5', 2: 'iron_ingot*2'}), ((0, 2, 0), H('down'), {})], 50)
hop('full', [((0, 2, 0), H('down'), {0: 'stone*3', 1: 'dirt*3', 2: 'egg*2'}), ((0, 1, 0), C, {**{i: 'cobblestone*64' for i in range(27)}, 4: 'dirt*62', 9: 'egg*15'})], 90)
hop('hfull', [((0, 3, 0), C, {0: 'stone*9', 3: 'dirt*4', 6: 'iron_sword'}), ((0, 2, 0), H('down'), {0: 'stone*63', 1: 'gravel', 2: 'dirt*64', 3: 'sand', 4: 'arrow'}), ((0, 1, 0), 'stone', {})][:2], 40)
hop('double', [((0, 2, 0), H('down'), {0: 'stone*4', 1: 'dirt'}), ((0, 1, 0), 'chest[facing=north,type=left]', {i: 'cobblestone*64' for i in range(26)}), ((1, 1, 0), 'chest[facing=north,type=right]', {i: 'cobblestone*64' for i in range(26)})], 60)
hop('double_out', [((0, 2, 0), 'chest[facing=north,type=left]', {3: 'dirt*2'}), ((1, 2, 0), 'chest[facing=north,type=right]', {7: 'stone*2'}), ((0, 1, 0), H('down'), {})], 50)
hop('items', [((0, 1, 0), H('down'), {}), ((0, 0, 0), C, {})], 80, [(0.5, 1.9, 0.5, 'stone*5'), (0.3, 2.4, 0.6, 'dirt*3'), (1.6, 2.0, 0.5, 'gravel*3'), (0.5, 3.2, 0.5, 'arrow*3')])
hop('items_one', [((0, 1, 0), H('down'), {i: 'dirt*64' for i in range(4)})], 30, [(0.5, 1.9, 0.5, 'stone*50'), (0.5, 2.0, 0.5, 'stone*50')])
hop('items_block', [((0, 1, 0), H('down'), {})], 20, [(0.5, 2.1, 0.5, 'stone*5')], [[0, 2, 0, 'stone']])
hop('items_slab', [((0, 1, 0), H('down'), {})], 20, [(0.5, 2.6, 0.5, 'stone*5')], [[0, 2, 0, 'oak_slab[type=bottom]']])
hop('items_hive', [((0, 1, 0), H('down'), {})], 20, [(0.5, 2.1, 0.5, 'stone*5')], [[0, 2, 0, 'beehive']])
hop('sword', [((0, 3, 0), C, {0: 'iron_sword', 1: 'iron_sword', 2: 'ender_pearl*3'}), ((0, 2, 0), H('down'), {}), ((0, 1, 0), 'dropper', {})], 80)

lines_ = script + script + ['wait 9000'] + runs
tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\ndifficulty=normal\nmax-tick-time=-1\nserver-port=25598\n')
open(os.path.join(tmp, 'cmds.txt'), 'w').write('\n'.join(lines_) + '\n')
bare = os.path.join(tmp, 'server-unsigned.jar')
with zipfile.ZipFile(jar) as a, zipfile.ZipFile(bare, 'w') as b:
    for e in a.infolist():
        if re.match(r'META-INF/.*\.(SF|RSA|DSA)$', e.filename): continue
        d = a.read(e)
        if e.filename == 'META-INF/MANIFEST.MF': d = d.split(b'\r\n\r\n')[0] + b'\r\n\r\n'
        b.writestr(e.filename, d)
cp = ':'.join([classes, bare] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx2G', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-Dfile.encoding=UTF-8', '-cp', cp, 'MachineDump', 'cmds.txt', 'out.txt'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
q = queue.Queue()
def pump():
    for l in proc.stdout:
        if 'ERR ' in l or 'Dump' in l or l.startswith(('java.lang', 'Caused')): print(l.rstrip()[:300])
        q.put(l.rstrip('\n'))
    q.put('MACHINE EOF')
threading.Thread(target=pump, daemon=True).start()


def wait_for(pat, timeout=900):
    end = time.time() + timeout
    while time.time() < end:
        try: l = q.get(timeout=1)
        except queue.Empty: continue
        if re.search(pat, l): return l
        if 'MACHINE EOF' in l: raise RuntimeError('服务端退出了')
    raise TimeoutError(pat)


def cmd(c, pat):
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(pat, 60)


wait_for(r'Done \(')
for g in ('doMobSpawning false', 'randomTickSpeed 0', 'doWeatherCycle false', 'doDaylightCycle false', 'doFireTick false'): cmd('gamerule ' + g, 'now set')
cmd('time set 6000', 'time')
# 流体别自己流：摆的是什么样，跑的时候就是什么样
cmd('tick freeze', 'frozen|freez')
nz = (len(scenes) // 14 + 1) * 20
for z0 in range(-48, nz + 16, 128):
    cmd(f'forceload add -16 {z0} 224 {z0 + 127}', 'orce|arked')
    cmd(f'forceload add 225 {z0} 360 {z0 + 127}', 'orce|arked')
time.sleep(12)
open(os.path.join(tmp, 'go'), 'w').write('')
wait_for('MACHINE DONE')

kinds = {}
for l in open(os.path.join(tmp, 'out.txt'), encoding='utf-8'):
    p = l.rstrip('\n').split('\t')
    kinds.setdefault(p[0], []).append(p[1:])

# 每个状态：掉不掉、能不能替换，同一种方块里连着一样的合起来（和 fishing21.json 的 bucket 一样）
byname = {}
for state, free, rep in kinds.pop('free'):
    l = byname.setdefault(state.partition('[')[0], [])
    if l and l[-1][0] == free + rep: l[-1][1] += 1
    else: l.append([free + rep, 1])
kinds['free'] = [[n, ','.join(f'{w}*{k}' for w, k in l)] for n, l in byname.items()]
short = lambda t: re.sub(r'-?\d+\.\d{11,}(E-?\d+)?|-?\d+(\.\d+)?E-?\d+', lambda m: repr(round(float(m[0]), 10)), t)
for k in ('fall', 'disp', 'ball'): kinds[k] = [[short(c) for c in r] for r in kinds[k]]
out = os.path.join(root, 'tests', 'fixtures', 'machines22.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"scenes": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in scenes.items()) + '\n}')
    for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    f.write('}\n')
print('写出', out, len(scenes), '个场景', {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB')
