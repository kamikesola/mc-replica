#!/usr/bin/env python3
"""
天气（v20）：让原版服务端用固定种子跑天气循环、降水（积雪、结冰、炼药锅、耕地）、火、闪电，给 tests/weather.test.ts 对照。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/WeatherDump.java
  python3 tools/vanilla/make-weather-fixture.py <服务端本体 jar> <库目录> <类目录>

超平坦世界（y = -61 草方块，-62、-63 泥土，-64 基岩），所有随机刻关掉。
写出：
  tests/fixtures/weather20.json   scenes（摆了什么）+ 每一类的对照行
  src/terrain/flammable.json      每种方块多容易点着、多容易烧掉（FireBlock.bootStrap 里登记的数）
  src/weather/passRain.json       不挡雨的方块
  src/weather/climates.json       每种群系的温度、会不会下雨（数据包里没有群系文件时用）
"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time, zipfile

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs, classes = sys.argv[1:4]
Y = -60
scenes, script, runs = {}, [], []
phase = {'dry': [], 'rain': [], 'rain3': [], 'rain8': []}
biomes = []


def place(name, blocks, biome=None):
    """blocks 相对 (0, 0, 0)；y = 0 是草方块上面那一格。返回世界坐标"""
    i = len(scenes)
    ox, oz = (i % 12) * 30, (i // 12) * 30
    scenes[name] = {'blocks': blocks, **({'biome': biome} if biome else {})}
    for x, y, z, s in blocks: script.append(f'set {ox + x} {Y + y} {oz + z} {s}')
    if biome: biomes.append(f'fillbiome {ox - 14} -64 {oz - 14} {ox + 14} -45 {oz + 14} minecraft:{biome}')
    return ox, oz


def run(name, op, blocks, seeds, when, biome=None, dy=0):
    ox, oz = place(name, blocks, biome)
    scenes[name]['dy'] = dy
    for w in when:
        for s in range(seeds): phase[w].append(f'run {op} {name}@{w} {ox} {Y + dy} {oz} {s}')


# ---- 火：脚下、旁边、上面是什么；多老；下不下雨
F = lambda age=0, **k: 'fire[age=%d%s]' % (age, ''.join(f',{a}=true' for a in k))
D, W = ['dry'], ['dry', 'rain']
for a in (0, 3, 4, 9, 15): run(f'fire_stone_{a}', 'tick', [[0, -1, 0, 'stone'], [0, 0, 0, F(a)]], 6, W)
for a in (0, 9, 15): run(f'fire_netherrack_{a}', 'tick', [[0, -1, 0, 'netherrack'], [0, 0, 0, F(a)]], 6, W)
for a in (0, 5, 10, 15): run(f'fire_planks_{a}', 'tick', [[x, -1, z, 'oak_planks'] for x in (-1, 0, 1) for z in (-1, 0, 1)] + [[0, 0, 0, F(a)]], 40, W)
house = [[x, y, z, 'oak_planks'] for x in range(-2, 3) for y in range(-1, 4) for z in range(-2, 3) if max(abs(x), abs(z)) == 2 or y == -1]
run('fire_house', 'tick', house + [[0, 0, 0, F(1)]], 60, W)
run('fire_roof', 'tick', house + [[x, 3, z, 'stone'] for x in range(-2, 3) for z in range(-2, 3)] + [[0, 0, 0, F(1)]], 60, ['rain'])
run('fire_forest', 'tick', [[1, 0, 0, 'oak_log'], [1, 1, 0, 'oak_log'], [1, 2, 0, 'oak_log']] + [[x, y, z, 'oak_leaves[persistent=true]'] for x in (-1, 0, 1, 2) for y in (3, 4) for z in (-1, 0, 1)] + [[0, 0, 0, F(4, east=1)]], 60, D)
run('fire_wool', 'tick', [[1, 0, 0, 'white_wool'], [-1, 0, 0, 'hay_block'], [0, 0, 1, 'bookshelf'], [0, -1, 0, 'coal_block'], [0, 1, 0, 'dried_kelp_block'], [0, 0, -1, 'oak_slab[type=bottom]'], [0, 0, 0, F(2)]], 60, W)
run('fire_float', 'tick', [[0, 1, 0, 'oak_planks'], [0, 2, 0, F(1)], [1, 2, 0, 'bookshelf'], [0, 3, 0, 'oak_fence']], 40, D, dy=2)
run('fire_side', 'tick', [[1, 2, 0, 'oak_planks'], [0, 2, 0, F(6, east=1)]], 40, D, dy=2)
run('fire_side15', 'tick', [[1, 2, 0, 'oak_planks'], [0, 2, 0, F(15, east=1)]], 40, D, dy=2)
run('fire_grass', 'tick', [[x, 0, z, 'short_grass'] for x in (-1, 0, 1) for z in (-1, 0, 1) if x or z] + [[0, 0, 0, F(0)]], 40, D)
run('fire_tall', 'tick', [[0, -1, 0, 'oak_planks'], [0, 0, 0, F(3)]] + [[1, y, 0, 'white_wool'] for y in range(0, 6)], 60, D)
run('fire_jungle', 'tick', house + [[0, 0, 0, F(1)]], 60, D, biome='jungle')
run('fire_soul', 'tick', [[0, -1, 0, 'soul_sand'], [0, 0, 0, F(2)]], 3, D)

# ---- 火放下去是什么状态
for n, b in {
    'stone': [[0, -1, 0, 'stone']], 'soul_sand': [[0, -1, 0, 'soul_sand']], 'soul_soil': [[0, -1, 0, 'soul_soil']], 'planks': [[0, -1, 0, 'oak_planks'], [1, 0, 0, 'oak_planks']],
    'air_wall': [[0, -1, 0, 'air'], [1, 0, 0, 'oak_planks'], [0, 0, -1, 'white_wool']], 'air_up': [[0, -1, 0, 'air'], [0, 1, 0, 'oak_planks'], [-1, 0, 0, 'stone']],
    'air': [[0, -1, 0, 'air']], 'leaves': [[0, -1, 0, 'oak_leaves[persistent=true]'], [0, 0, 1, 'oak_planks']], 'slab': [[0, -1, 0, 'cobblestone_slab[type=bottom]'], [0, 0, 1, 'oak_planks']],
    'wet': [[0, -1, 0, 'air'], [0, 0, 1, 'oak_slab[type=bottom,waterlogged=true]']]
}.items():
    ox, oz = place('state_' + n, b)
    phase['dry'].append(f'firestate {n} {ox} {Y} {oz}')

# ---- 降水：积雪、结冰、炼药锅
SN, PL = 'snowy_plains', 'plains'
R4 = ['dry', 'rain', 'rain3', 'rain8']
def pool(r, top=-1): return [[x, top, z, 'water'] for x in range(-r, r + 1) for z in range(-r, r + 1)]
for b in (SN, PL, 'desert'):
    run(f'snow_stone_{b}', 'precip', [[0, -1, 0, 'stone']], 2, R4, b)
    run(f'snow_pool1_{b}', 'precip', pool(0), 1, W, b)
for l in (1, 2, 3, 7, 8): run(f'snow_on{l}', 'precip', [[0, 0, 0, f'snow[layers={l}]']], 1, R4, SN)
run('snow_grass', 'precip', [], 1, W, SN)
run('snow_pool3', 'precip', pool(1), 1, W, SN)
run('snow_pool_edge', 'precip', [[x - 1, y, z, s] for x, y, z, s in pool(1)], 1, W, SN)
run('snow_glow', 'precip', [[0, -1, 0, 'water'], [2, 0, 0, 'glowstone']], 1, W, SN)
run('snow_glow6', 'precip', [[0, -1, 0, 'water'], [7, 0, 0, 'glowstone']], 1, W, SN)
for n in ('ice', 'packed_ice', 'oak_leaves[persistent=true]', 'dirt_path', 'farmland', 'oak_slab[type=bottom]', 'oak_slab[type=top]', 'oak_slab[type=bottom,waterlogged=true]', 'oak_stairs[half=top]', 'glass', 'soul_sand', 'mud', 'snow_block', 'lava', 'white_carpet', 'oak_fence', 'hopper', 'chest'):
    run('snow_top_' + re.sub(r'[^a-z0-9]+', '_', n), 'precip', [[0, -1, 0, n]], 1, W, SN)
for n in ('short_grass', 'dandelion', 'oak_sapling', 'torch', 'fire', 'rail', 'oak_sign'):
    run('snow_in_' + n, 'precip', [[0, 0, 0, n]], 1, W, SN)
for b in (SN, PL, 'desert'):
    for c in ('cauldron', 'water_cauldron[level=1]', 'water_cauldron[level=3]', 'powder_snow_cauldron[level=2]', 'powder_snow_cauldron[level=3]', 'lava_cauldron'):
        run(f"cauldron_{re.sub('[^a-z0-9]+', '_', c)}_{b}", 'precip', [[0, 0, 0, c]], 60, ['rain'], b)

# ---- 耕地淋雨（随机刻）
for n, b, bio in [('open', [], None), ('roof', [[0, 5, 0, 'stone']], None), ('glass', [[0, 5, 0, 'glass']], None), ('leaves', [[0, 5, 0, 'oak_leaves[persistent=true]']], None), ('crop', [[0, 0, 0, 'wheat[age=2]']], None), ('desert', [], 'desert'), ('snow', [], SN), ('string', [[0, 5, 0, 'tripwire']], None)]:
    run('farm_' + n, 'random', [[0, -1, 0, 'farmland[moisture=3]']] + b, 1, W, bio, dy=-1)
    ox, oz = [((len(scenes) - 1) % 12) * 30, ((len(scenes) - 1) // 12) * 30]
    for w in W: phase[w].append(f'israin farm_{n}@{w} {ox} {Y} {oz}')

# ---- 闪电：点火、避雷针、铜
run('bolt_grass', 'bolt', [], 40, W)
run('bolt_planks', 'bolt', [[x, -1, z, 'oak_planks'] for x in (-1, 0, 1) for z in (-1, 0, 1)], 40, D)
run('bolt_stairs', 'bolt', [[x, -1, z, 'stone'] for x in (-1, 0, 1) for z in (-1, 0, 1)] + [[1, 0, 0, 'stone'], [1, 0, 1, 'stone'], [0, 0, -1, 'oak_fence']], 40, D)
run('bolt_rod', 'bolt', [[0, -2, 0, 'oxidized_copper'], [0, -1, 0, 'lightning_rod[facing=up]']], 10, D)
cu = ['copper_block', 'exposed_copper', 'weathered_copper', 'oxidized_copper', 'oxidized_cut_copper', 'waxed_oxidized_copper', 'weathered_cut_copper_stairs[facing=east]', 'exposed_cut_copper_slab[type=top]', 'oxidized_copper_grate[waterlogged=true]']
plate = [[x, y, z, cu[(x * 7 + z * 3 + y * 5) % 9]] for x in range(-3, 4) for z in range(-3, 4) for y in (-2, -1)]
run('bolt_copper', 'bolt', plate + [[0, -1, 0, 'oxidized_copper']], 40, D)
run('bolt_copper_rod', 'bolt', plate + [[0, -1, 0, 'oxidized_cut_copper'], [0, 0, 0, 'lightning_rod[facing=up]']], 20, D, dy=1)
ROD = 'lightning_rod[facing=up]'
for n, b in {'none': [], 'near': [[5, 0, 3, ROD]], 'two': [[9, 0, 0, ROD], [0, 3, 8, ROD]], 'covered': [[5, 0, 0, ROD], [5, 4, 0, 'stone'], [11, 0, 0, ROD]], 'glass': [[5, 0, 0, ROD], [5, 4, 0, 'glass']], 'side': [[6, 1, 0, 'lightning_rod[facing=east]']], 'tower': [[0, y, 0, 'stone'] for y in range(6)] + [[3, 0, 0, ROD]]}.items():
    ox, oz = place('target_' + n, b)
    phase['rain'].append(f'target {n} {ox} {Y + (6 if n == "tower" else 0)} {oz}')

pure = ['odds', 'motion', 'biomes', 'darken']
for s in range(6): pure.append(f'cycle {s} 0 0 0 0 0 {600000 if s < 2 else 300000}')
pure += ['cycle 1 500 9000 700 1 1 60000', 'cycle 2 0 6000 6000 0 1 40000', 'cycle 3 0 6000 6000 1 1 40000', 'cycle 4 0 1 1 0 0 30000', 'cycle 5 1 0 0 0 0 200000', 'cycle 6 0 50 300 1 0 40000']

lines_ = script + ['wait 9000'] + pure + ['rain 0 0'] + phase['dry'] + ['rain 1 0'] + phase['rain'] + ['layers 3'] + phase['rain3'] + ['layers 8'] + phase['rain8']

tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\ndifficulty=normal\nmax-tick-time=-1\nserver-port=25596\n')
open(os.path.join(tmp, 'cmds.txt'), 'w').write('\n'.join(lines_) + '\n')
bare = os.path.join(tmp, 'server-unsigned.jar')
with zipfile.ZipFile(jar) as a, zipfile.ZipFile(bare, 'w') as b:
    for e in a.infolist():
        if re.match(r'META-INF/.*\.(SF|RSA|DSA)$', e.filename): continue
        d = a.read(e)
        if e.filename == 'META-INF/MANIFEST.MF': d = d.split(b'\r\n\r\n')[0] + b'\r\n\r\n'
        b.writestr(e.filename, d)
cp = ':'.join([classes, bare] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx2G', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-Dfile.encoding=UTF-8', '-cp', cp, 'WeatherDump', 'cmds.txt', 'out.txt'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
q = queue.Queue()
def pump():
    for l in proc.stdout:
        if 'ERR ' in l or 'WeatherDump' in l or l.startswith(('java.lang', 'Caused')): print(l.rstrip()[:300])
        q.put(l.rstrip('\n'))
    q.put('WEATHER EOF')
threading.Thread(target=pump, daemon=True).start()


def wait_for(pat, timeout=900):
    end = time.time() + timeout
    while time.time() < end:
        try: l = q.get(timeout=1)
        except queue.Empty: continue
        if re.search(pat, l): return l
        if 'WEATHER EOF' in l: raise RuntimeError('服务端退出了')
    raise TimeoutError(pat)


def cmd(c, pat):
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(pat, 60)


wait_for(r'Done \(')
for g in ('doMobSpawning false', 'randomTickSpeed 0', 'doWeatherCycle false', 'doDaylightCycle false', 'doMobLoot false', 'doFireTick false'): cmd('gamerule ' + g, 'now set')
cmd('time set 6000', 'time')
nz = (len(scenes) // 12 + 1) * 30
for z0 in range(-48, nz + 16, 128):
    cmd(f'forceload add -16 {z0} 224 {z0 + 127}', 'orce|arked')
    cmd(f'forceload add 225 {z0} 360 {z0 + 127}', 'orce|arked')
time.sleep(12)
for b in biomes: print(cmd(b, 'iome')[-60:]) if b == biomes[0] else cmd(b, 'iome')
open(os.path.join(tmp, 'go'), 'w').write('')
wait_for('WEATHER DONE')

kinds = {}
for l in open(os.path.join(tmp, 'out.txt'), encoding='utf-8'):
    p = l.rstrip('\n').split('\t')
    kinds.setdefault(p[0], []).append(p[1:])
odds = {a: [int(i), int(b)] for a, i, b in sorted(kinds.pop('odds'))}
with open(os.path.join(root, 'src', 'terrain', 'flammable.json'), 'w') as f:
    f.write('{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in odds.items()) + '\n}\n')
with open(os.path.join(root, 'src', 'weather', 'passRain.json'), 'w') as f:
    f.write('[\n' + ',\n'.join(f'  {json.dumps(a)}' for a, in sorted(kinds.pop('motion'))) + '\n]\n')
with open(os.path.join(root, 'src', 'weather', 'climates.json'), 'w') as f:
    f.write('{\n' + ',\n'.join(f'  {json.dumps(b[0])}: [{float(b[1]):g}, {b[2]}, {json.dumps(b[3])}]' for b in kinds['biome']) + '\n}\n')
out = os.path.join(root, 'tests', 'fixtures', 'weather20.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"scenes": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in scenes.items()) + '\n}')
    for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    f.write('}\n')
print('写出', out, len(scenes), '个场景', {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB；会烧的方块', len(odds))
