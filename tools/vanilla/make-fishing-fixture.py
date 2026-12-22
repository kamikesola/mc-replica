#!/usr/bin/env python3
"""
点着的 TNT、桶、钓鱼（v21）：让原版服务端跑一遍，给 tests/fishing.test.ts、tests/tnt.test.ts、tests/buckets.test.ts 对照。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java
  python3 tools/vanilla/make-fishing-fixture.py <服务端本体 jar> <库目录> <类目录>

世界和 make-weather-fixture.py 一样是超平坦（y = -61 草方块）。写出：
  tests/fixtures/fishing21.json     场景 + 每一类的对照行
  src/terrain/forceSolid.json       原版写明了“算实心 / 不算实心”的方块（其他的看碰撞箱）
  src/items/fishingLoot.json        原版 gameplay/fishing 的四张战利品表（数据包里只放了方块和生物的，所以单独带上）
"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time, zipfile

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
jar, libs, classes = sys.argv[1:4]
Y = -60
scenes, script, runs = {}, [], []


def place(name, blocks):
    i = len(scenes)
    ox, oz = (i % 12) * 30, (i // 12) * 30
    scenes[name] = blocks
    for x, y, z, s in blocks: script.append(f'set {ox + x} {Y + y} {oz + z} {s}')
    return ox, oz


def box(x0, x1, y0, y1, z0, z1, s): return [[x, y, z, s] for x in range(x0, x1 + 1) for y in range(y0, y1 + 1) for z in range(z0, z1 + 1)]


# ---- 点着的 TNT 怎么掉、怎么滚、怎么被水冲
def tnt(name, blocks, starts):
    ox, oz = place('tnt_' + name, blocks)
    for i, (x, y, z, vx, vy, vz) in enumerate(starts):
        for kind in ('tnt', 'item'): runs.append(f'{kind} {name}:{i} {ox + x} {Y + y} {oz + z} {vx} {vy} {vz}')

prime = 0.20000000298023224
tnt('ground', [], [(0.5, 0, 0.5, -0.0123, prime, 0.0157), (0.5, 3, 0.5, 0.02, prime, 0), (0.3, 1, 0.5, 0.6, 0.5, -0.3), (0.5, 12, 0.5, 0, 0, 0)])
tnt('ice', box(-4, 8, -1, -1, -3, 3, 'packed_ice'), [(0.5, 0, 0.5, 0.4, 0.2, 0.05)])
tnt('slime', box(-4, 8, -1, -1, -3, 3, 'slime_block'), [(0.5, 4, 0.5, 0.1, 0, 0.02)])
tnt('soul', box(-4, 8, -1, -1, -3, 3, 'soul_sand'), [(0.5, 1, 0.5, 0.3, 0.2, 0)])
tnt('honey', box(-4, 8, -1, -1, -3, 3, 'honey_block'), [(0.5, 1, 0.5, 0.3, 0.2, 0)])
tnt('wall', [[1, 0, 0, 'stone'], [1, 1, 0, 'stone'], [0, 0, 1, 'cobblestone_slab[type=bottom]']], [(0.3, 0.5, 0.5, 0.3, 0.1, 0.2)])
tnt('web', box(-1, 1, 0, 3, -1, 1, 'cobweb'), [(0.5, 3.5, 0.5, 0.1, 0.1, 0)])
pool = box(-3, 3, -2, -1, -3, 3, 'water')
tnt('pool', pool, [(0.5, 2, 0.5, 0.05, 0.1, 0.02), (0.5, -1, 0.5, 0, 0, 0)])
stream = [[x, -1, 0, 'water' if x == 0 else f'water[level={x}]'] for x in range(0, 8)]
tnt('stream', stream, [(0.5, 0, 0.5, 0, 0, 0), (3.5, -1, 0.5, 0, 0.2, 0)])
tnt('fall', [[0, 0, 0, 'stone']] + [[x, y, z, 'glass'] for y in range(1, 5) for x, z in ((-1, 0), (1, 0), (0, -1), (0, 1))] + [[0, y, 0, 'water[level=8]'] for y in range(1, 5)], [(0.5, 3, 0.5, 0, 0, 0)])
tnt('lava', box(-2, 2, -1, -1, -2, 2, 'lava'), [(0.5, 1, 0.5, 0.05, 0, 0)])

# ---- 爆炸推开旁边点着的 TNT
ox, oz = place('push', [[4, 0, 0, 'stone'], [4, 1, 0, 'cobblestone_slab[type=bottom]']])
for i, (x, y, z) in enumerate([(1.5, 0, 0.5), (0.5, 1, 0.5), (0.7, 0.3, 0.6), (3.5, 2, 3.5), (6.5, 0, 0.5), (5.5, 0, 0.5), (0.5, 0, 7.9), (0.5, 0, 8.6), (-2.5, 0.02, -1.5)]):
    runs.append(f'push p{i} {ox + 0.5} {Y + 0.06125} {oz + 0.5} {ox + x} {Y + y} {oz + z}')

# ---- 桶
ox, oz = place('bucket', [[0, -1, 0, 'stone']])
runs.append(f'buckets {ox} {Y} {oz}')

# ---- 开阔水面
W3 = box(-3, 3, -2, -1, -3, 3, 'water')
opens = {'pool': W3, 'one': [[0, -1, 0, 'water']], 'shallow': box(-3, 3, -1, -1, -3, 3, 'water'), 'deep4': box(-3, 3, -4, -1, -3, 3, 'water'),
         'narrow': box(-1, 1, -4, -1, -1, 1, 'water'), 'lily': W3 + [[1, 0, 1, 'lily_pad']], 'lilies': W3 + box(-2, 2, 0, 0, -2, 2, 'lily_pad'), 'stone': W3 + [[2, 0, 2, 'stone']], 'out': W3 + [[3, 0, 3, 'stone']],
         'roof2': W3 + [[1, 1, 0, 'glass']], 'roof3': W3 + [[1, 2, 0, 'glass']], 'kelp': box(-3, 3, -4, -1, -3, 3, 'water') + [[1, -3, 1, 'kelp'], [1, -4, 1, 'dirt']], 'slab': W3 + [[2, -1, 0, 'oak_slab[type=bottom,waterlogged=true]']],
         'seagrass': W3 + [[1, -2, 0, 'seagrass']], 'flowing': W3 + [[1, 0, 1, 'water[level=1]']], 'grass': W3 + [[1, 0, 1, 'sugar_cane']], 'lava': W3 + [[2, -1, 2, 'lava']], 'carpet': W3 + [[0, 0, 1, 'white_carpet']], 'up3': box(-3, 3, -2, 1, -3, 3, 'water'),
         'sign': W3 + [[2, -1, 1, 'oak_sign[waterlogged=true]']]}
for n, b in opens.items():
    ox, oz = place('open_' + n, b)
    for dy in (-3, -2, -1, 0, 1): runs.append(f'open {n}@{dy} {ox} {Y + dy} {oz}')

# ---- 浮标：扔出去、落水、等鱼
def hook(name, blocks, eye, yaw, pitch, vel, ticks, seeds=1, luck=0, lure=0, dst=None):
    ox, oz = place('hook_' + name, blocks)
    for s in range(seeds): runs.append(f'hook {name}:{s} {luck} {lure} {s + 11} {ox + eye[0]} {Y + eye[1]} {oz + eye[2]} {yaw} {pitch} {ticks} ' + ' '.join(map(str, vel)))

deep = box(-4, 4, -4, -1, 2, 12, 'water')
hook('deep', deep, (0.5, 0, 0.5), 0, -10, (0.02, 0.25, 0.7), 1600, 6)
hook('lure', deep, (0.5, 0, 0.5), 0, -10, (0.02, 0.25, 0.7), 900, 3, 3, 300)
hook('shallow', box(-4, 4, -1, -1, 2, 12, 'water'), (0.5, 0, 0.5), 0, 5, (0, 0.2, 0.6), 1500, 3)
hook('roof', deep + box(-5, 5, 5, 5, 1, 13, 'stone'), (0.5, 0, 0.5), 0, 0, (0, 0.2, 0.6), 1500, 3)
hook('stream', [[x, -1, z, 'water' if x == -3 else f'water[level={x + 3}]'] for x in range(-3, 5) for z in range(3, 6)], (0.5, 0, 0.5), 0, 10, (0, 0.2, 0.5), 900, 2)
hook('tiny', [[0, -1, 4, 'water']], (0.5, 0, 0.5), 0, 20, (0, 0.1, 0.44), 900, 2)
hook('ground', [], (0.5, 0, 0.5), 0, 0, (0.1, 0.3, 0.7), 1290)
hook('wall', box(-3, 3, 0, 5, 6, 6, 'stone'), (0.5, 0, 0.5), 0, 0, (0.05, 0.3, 0.8), 300)
hook('fence', box(-3, 3, 0, 5, 6, 6, 'oak_fence[east=true,west=true]'), (0.5, 0, 0.5), 0, 0, (0.05, 0.3, 0.8), 200)
hook('lava', box(-4, 4, -2, -1, 2, 12, 'lava'), (0.5, 0, 0.5), 0, -10, (0.02, 0.25, 0.7), 200)
hook('fall', [[0, y, 4, 'water[level=8]'] for y in range(0, 6)] + [[0, 6, 4, 'water']], (0.5, 5, 0.5), 0, 0, (0, 0.1, 0.5), 200)

for yaw in (0, 37.5, -120, 181): 
    for pitch in (0, -35, 62, 89, -90): runs.append(f'launch {yaw} {pitch}')
for a in [(8.5, -60, 8.5, 8.5, -61, 14.5), (8.5, -58, 8.5, 1.25, -61, 3.5), (8.5, -60, 8.5, 9, -60, 9)]: runs.append('reel ' + ' '.join(map(str, a)))
for luck, op, n in ((0, 'true', 4000), (0, 'false', 1500), (3, 'true', 2500), (1, 'false', 500)): runs.append(f'loot {luck} {op} 0 {n}')

lines_ = script + script + ['wait 9000'] + ['rain 0 0'] + runs
tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\ndifficulty=normal\nmax-tick-time=-1\nserver-port=25597\n')
open(os.path.join(tmp, 'cmds.txt'), 'w').write('\n'.join(lines_) + '\n')
bare = os.path.join(tmp, 'server-unsigned.jar')
with zipfile.ZipFile(jar) as a, zipfile.ZipFile(bare, 'w') as b:
    for e in a.infolist():
        if re.match(r'META-INF/.*\.(SF|RSA|DSA)$', e.filename): continue
        d = a.read(e)
        if e.filename == 'META-INF/MANIFEST.MF': d = d.split(b'\r\n\r\n')[0] + b'\r\n\r\n'
        b.writestr(e.filename, d)
    tables = {n: json.loads(a.read(f'data/minecraft/loot_table/gameplay/{n}.json')) for n in ('fishing', 'fishing/fish', 'fishing/junk', 'fishing/treasure')}
cp = ':'.join([classes, bare] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx2G', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-Dfile.encoding=UTF-8', '-cp', cp, 'FishDump', 'cmds.txt', 'out.txt'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
q = queue.Queue()
def pump():
    for l in proc.stdout:
        if 'ERR ' in l or 'Dump' in l or l.startswith(('java.lang', 'Caused')): print(l.rstrip()[:300])
        q.put(l.rstrip('\n'))
    q.put('FISH EOF')
threading.Thread(target=pump, daemon=True).start()


def wait_for(pat, timeout=900):
    end = time.time() + timeout
    while time.time() < end:
        try: l = q.get(timeout=1)
        except queue.Empty: continue
        if re.search(pat, l): return l
        if 'FISH EOF' in l: raise RuntimeError('服务端退出了')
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
nz = (len(scenes) // 12 + 1) * 30
for z0 in range(-48, nz + 16, 128):
    cmd(f'forceload add -16 {z0} 224 {z0 + 127}', 'orce|arked')
    cmd(f'forceload add 225 {z0} 360 {z0 + 127}', 'orce|arked')
time.sleep(12)
open(os.path.join(tmp, 'go'), 'w').write('')
wait_for('FISH DONE')

kinds = {}
for l in open(os.path.join(tmp, 'out.txt'), encoding='utf-8'):
    p = l.rstrip('\n').split('\t')
    kinds.setdefault(p[0], []).append(p[1:])

# 桶：每个状态记成一个字（下面 word 的说明），同一种方块里连着一样的合起来
def word(state, r):
    ok, _, to = r.partition('=')
    if ok == 'false': return 'n'                                              # 倒不进去
    if to.startswith(('water[level=0]', 'lava[level=0]')): return 'f'          # 变成水源 / 岩浆源
    if to == '': return 's'                                                   # 倒进去了，看不出变化
    wet = state.replace('waterlogged=false', 'waterlogged=true')
    if to != wet and to == wet.replace('lit=true', 'lit=false'): return 'x'   # 含水了，火也灭了（蜡烛、营火）
    assert to == wet, (state, r)
    return 'w'                                                                # 含水了


def drawn(state, r):
    item, _, to = r.partition('=')
    if item == '-': return '-'
    if to == 'air': return item + ':air'
    assert to == state.replace('waterlogged=true', 'waterlogged=false'), (state, r)
    return item + ':dry'


byname = {}
for state, water, lava, take in kinds['bucket']:
    # 充能铁轨之类放在那里会自己变，倒之前就不是这个状态了，不影响能不能含水
    for a, b in (('powered=true', 'powered=false'),):
        if 'rail' in state: state, water, lava, take = (v.replace(a, b) for v in (state, water, lava, take))
    if water == 'true=' + state: water = 'true'
    w = f'{word(state, water)} {word(state, lava)} {drawn(state, take)}'
    l = byname.setdefault(state.partition('[')[0], [])
    if l and l[-1][0] == w: l[-1][1] += 1
    else: l.append([w, 1])
kinds['bucket'] = [[n, ','.join(f'{w}*{k}' for w, k in l)] for n, l in byname.items()]


# 战利品：[运气, 开阔水面] → 每个种子一条 "东西 掉的耐久 附魔"，附魔按抽到的顺序不重要，排个序
def loot(it):
    m = re.match(r'(\d+) (minecraft:\w+) (.*);$', it)
    dmg = re.search(r'minecraft:damage=>(\d+)', it)
    ench = sorted(f'{a}={b}' for a, b in re.findall(r'ResourceKey\[minecraft:enchantment / minecraft:(\w+)\]=.*?\}=>(\d+)', it))
    return ' '.join([m[2].replace('minecraft:', ''), m[1], dmg[1] if dmg else '0', ','.join(ench)]).strip()


# 位置、速度留 10 位小数就够比了
for k in ('tnt', 'item', 'hook'):
    for r in kinds[k]: r[2 if k != 'hook' else 4] = re.sub(r'-?\d+\.\d+(E-?\d+)?', lambda m: f'{round(float(m[0]), 10):.10f}'.rstrip('0').rstrip('.').replace('-0', '0') if abs(float(m[0])) < 1e-10 else repr(round(float(m[0]), 10)), r[2 if k != 'hook' else 4])
groups = {}
for luck, op, seed, it, rest in kinds['loot']: groups.setdefault((luck, op), []).append(loot(it) + '|' + rest)
kinds['loot'] = [[*k, *v] for k, v in groups.items()]
with open(os.path.join(root, 'src', 'items', 'fishingLoot.json'), 'w', encoding='utf-8') as f:
    f.write('{\n' + ',\n'.join(f'  "minecraft:gameplay/{k}": {json.dumps(v)}' for k, v in tables.items()) + '\n}\n')
solid = {k: sorted(n for a, n in kinds['solid'] if a == k) for k in ('on', 'off')}
del kinds['solid']
with open(os.path.join(root, 'src', 'terrain', 'forceSolid.json'), 'w') as f:
    f.write('{\n' + ',\n'.join(f'  "{k}": {json.dumps(v)}' for k, v in solid.items()) + '\n}\n')
print('写明实心', len(solid['on']), '写明不实心', len(solid['off']))
out = os.path.join(root, 'tests', 'fixtures', 'fishing21.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"scenes": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in scenes.items()) + '\n}')
    for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    f.write('}\n')
print('写出', out, len(scenes), '个场景', {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB')
