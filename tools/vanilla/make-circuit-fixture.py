#!/usr/bin/env python3
"""
红石电路（v23）：比较器、侦测器、压力板、中继器锁定……让原版服务端跑一遍，给 tests/circuits.test.ts 对照。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump}.java
  python3 tools/vanilla/make-circuit-fixture.py <服务端本体 jar> <库目录> <类目录>

超平坦世界（y = -61 草方块）。写出 tests/fixtures/circuits23.json。
"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time, zipfile

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
jar, libs, classes = sys.argv[1:4]
Y = -60
scenes, runs = {}, []


def circ(name, ticks, blocks, acts=(), box=None):
    """blocks：第 0 tick 按顺序摆的方块 [x, y, z, 状态]；acts：'tick/动作/x,y,z/…'"""
    i = len(scenes)
    ox, oz = 8 + (i % 14) * 24, 8 + (i // 14) * 24
    a = [f'0/set/{x},{y},{z}/{s}' for x, y, z, s in blocks] + list(acts)
    at = [list(map(int, t.split('/')[2].split(','))) for t in a if t.split('/')[1] != 'kill']
    lo, hi = [min(p[k] for p in at) for k in range(3)], [max(p[k] for p in at) for k in range(3)]
    b = lo + hi
    scenes[name] = {'ticks': ticks, 'box': b, 'acts': a}
    runs.append(f"circ {name} {ox} {Y} {oz} {ticks} {','.join(map(str, b))} {';'.join(a)}")


W = 'redstone_wire'
RB = 'redstone_block'
comp = lambda f, m='compare': f'comparator[facing={f},mode={m}]'
rep = lambda f, d=1: f'repeater[facing={f},delay={d}]'
line = lambda x0, x1, z=0, y=0: [[x, y, z, W] for x in range(x0, x1 + 1)]
lamp = 'redstone_lamp'

# ---- 比较器：后面 × 旁边 × 两种模式，中途再右键换一次模式
BACK = {'block': RB, 'cake': 'cake', 'cake3': 'cake[bites=3]', 'comp5': 'composter[level=5]', 'air': 'air'}
SIDE = {'none': [], 'rb': [[0, 0, 1, RB]], 'w10': [[0, 0, 6, RB]] + [[0, 0, z, W] for z in range(5, 0, -1)], 'w14': [[0, 0, 2, RB], [0, 0, 1, W]], 'rep': [[0, 0, 2, RB], [0, 0, 1, rep('south')]], 'both': [[0, 0, -2, RB], [0, 0, -1, W], [0, 0, 4, RB], [0, 0, 3, W], [0, 0, 2, W], [0, 0, 1, W]]}
for m in ('compare', 'subtract'):
    for b, bs in BACK.items():
        for s, ss in SIDE.items():
            circ(f'comp_{m}_{b}_{s}', 16, [[-1, 0, 0, bs]] + ss + line(1, 3) + [[4, 0, 0, lamp], [0, 0, 0, comp('west', m)]], ['8/use/0,0,0'])
for d, (x, z) in {'north': (0, -1), 'south': (0, 1), 'east': (1, 0)}.items():
    circ(f'comp_face_{d}', 8, [[x, 0, z, 'cake'], [-x, 0, -z, W], [0, 0, 0, comp(d)]])
# 隔着一个方块读；换蛋糕；拿掉
circ('comp_through', 24, [[-2, 0, 0, 'cake']] + [[-1, 0, 0, 'stone']] + line(1, 3) + [[0, 0, 0, comp('west')]], ['6/set/-2,0,0/cake[bites=4]', '12/set/-1,0,0/glass', '18/set/-1,0,0/stone'])
circ('comp_through_rb', 20, [[-2, 0, 0, 'cake[bites=5]'], [-1, 0, 0, 'stone'], [-1, 1, 0, 'lever[face=floor,facing=north]']] + line(1, 3) + [[0, 0, 0, comp('west')]], ['6/use/-1,1,0', '12/use/-1,1,0'])
circ('comp_change', 40, [[-1, 0, 0, 'composter']] + line(1, 3) + [[0, 0, 0, comp('west')]], [f'{4 + 4 * i}/set/-1,0,0/composter[level={i + 1}]' for i in range(8)])
# 减法时钟、保持电路
loop = [[1, 0, 0, W], [1, 0, 1, W], [0, 0, 1, W]]
circ('comp_clock', 40, loop + [[0, 0, 0, comp('west', 'subtract')], [-1, 0, 0, 'lever[face=floor,facing=north]']], ['5/use/-1,0,0', '33/use/-1,0,0'])
circ('comp_hold', 40, [[1, 0, 0, W], [2, 0, 0, comp('west')], [3, 0, 0, W], [3, 0, 1, W], [2, 0, 1, comp('east')], [1, 0, 1, W], [0, 0, 0, comp('west')], [-1, 0, 0, 'cake[bites=2]']], ['10/set/-1,0,0/air', '26/set/3,0,1/air'])
circ('comp_chain', 20, [[-1, 0, 0, 'cake[bites=1]']] + [[x, 0, 0, comp('west')] for x in range(4)] + line(4, 6), ['8/set/-1,0,0/cake[bites=6]'])
# 一闪而过的信号
for k in (1, 2, 3):
    circ(f'comp_pulse{k}', 14, line(1, 2) + [[0, 0, 0, comp('west')]], ['4/set/-1,0,0/redstone_block', f'{4 + k}/set/-1,0,0/air'])

# ---- 中继器：短脉冲、锁定、串着
for d in (1, 2, 3, 4):
    for k in (1, 2, 5):
        circ(f'rep_pulse{d}_{k}', 26, line(1, 2) + [[0, 0, 0, rep('west', d)]], ['3/set/-1,0,0/redstone_block', f'{3 + k}/set/-1,0,0/air'])
lock = [[-1, 0, 0, 'lever[face=floor,facing=north]'], [0, 0, 0, rep('west')], [1, 0, 0, W], [0, 0, 1, rep('south')], [0, 0, 2, 'lever[face=floor,facing=north]']]
circ('rep_lock', 60, lock, ['5/use/-1,0,0', '12/use/0,0,2', '20/use/-1,0,0', '30/use/0,0,2', '40/use/0,0,2', '46/use/-1,0,0', '52/use/0,0,2'])
circ('rep_lock_comp', 30, [[-1, 0, 0, 'lever[face=floor,facing=north]'], [0, 0, 0, rep('west', 2)], [1, 0, 0, W], [0, 0, 1, comp('south')], [0, 0, 2, 'lever[face=floor,facing=north]']], ['5/use/0,0,2', '10/use/-1,0,0', '20/use/0,0,2'])
circ('rep_wire_nolock', 14, [[0, 0, 0, rep('west')], [0, 0, 1, W], [0, 0, 2, RB], [1, 0, 0, W]], ['6/set/-1,0,0/redstone_block'])
circ('rep_chain', 40, [[x, 0, 0, rep('west', x % 4 + 1)] for x in range(5)] + [[5, 0, 0, W], [-1, 0, 0, 'lever[face=floor,facing=north]']], ['3/use/-1,0,0', '6/use/-1,0,0'])
circ('rep_loop', 50, [[0, 0, 0, rep('west')], [1, 0, 0, W], [1, 0, 1, W], [0, 0, 1, rep('east')], [-1, 0, 1, W], [-1, 0, 0, W]], ['5/set/-1,0,-1/redstone_block', '7/set/-1,0,-1/air'])

# ---- 侦测器
OPP = {'west': (-1, 0, 0), 'east': (1, 0, 0), 'north': (0, 0, -1), 'south': (0, 0, 1), 'up': (0, 1, 0), 'down': (0, -1, 0)}
for f, (x, y, z) in OPP.items():
    c = (0, 2, 0)
    circ(f'obs_{f}', 20, [[0, 2, 0, f'observer[facing={f}]'], [-x, 2 - y, -z, lamp]], [f'4/set/{x},{2 + y},{z}/stone', f'10/set/{x},{2 + y},{z}/stone', f'12/set/{x},{2 + y},{z}/dirt', f'13/set/{x},{2 + y},{z}/air'])
circ('obs_wire', 26, [[-1, 0, 0, W], [0, 0, 0, 'observer[facing=west]']] + line(1, 3) + [[-3, 0, 0, W], [-2, 0, 0, W]], ['5/set/-4,0,0/redstone_block', '14/set/-4,0,0/air'])
circ('obs_chain', 20, [[x, 0, 0, 'observer[facing=west]'] for x in range(4)] + [[4, 0, 0, W]], ['4/set/-1,0,0/stone'])
circ('obs_clock', 30, [[0, 0, 0, 'observer[facing=east]'], [-1, 0, 0, W], [1, 0, 0, 'observer[facing=west]'], [2, 0, 0, W]])
circ('obs_powered', 14, [[0, 0, 0, 'observer[facing=west,powered=true]'], [1, 0, 0, W]])
circ('obs_repeater', 24, [[-1, 0, 0, rep('north', 2)], [0, 0, 0, 'observer[facing=west]'], [1, 0, 0, W]], ['4/set/-1,0,-1/redstone_block', '14/use/-1,0,0', '20/set/-1,0,-1/air'])
circ('obs_through', 14, [[0, 0, 0, 'observer[facing=west]'], [1, 0, 0, 'stone'], [2, 0, 0, W], [1, 0, 1, lamp], [1, 1, 0, W]], ['4/set/-1,0,0/dirt'])
circ('obs_removed', 14, [[0, 0, 0, 'observer[facing=west]'], [1, 0, 0, W]], ['4/set/-1,0,0/dirt', '7/set/0,0,0/air'])
circ('obs_door', 20, [[-1, 0, 0, 'oak_door[half=lower]'], [-1, 1, 0, 'oak_door[half=upper]'], [0, 1, 0, 'observer[facing=west]'], [1, 1, 0, lamp], [0, 0, 0, 'stone']], ['4/use/-1,0,0'])

# ---- 压力板、按钮
for p in ('stone_pressure_plate', 'oak_pressure_plate', 'polished_blackstone_pressure_plate', 'light_weighted_pressure_plate', 'heavy_weighted_pressure_plate'):
    n = p.replace('_pressure_plate', '')
    base = [[0, 0, 0, 'stone'], [0, 1, 0, p], [1, 0, 0, W], [2, 0, 0, W], [0, 0, 1, lamp], [1, 1, 0, lamp]]
    circ(f'plate_{n}_item', 50, base, ['3/put/0,1,0/item/1', '14/kill/0,1,0'])
    circ(f'plate_{n}_cow', 60, base, ['3/put/0,1,0/cow/2', '30/kill/0,1,0'])
    circ(f'plate_{n}_arrow', 40, base, ['3/put/0,1,0/arrow/1', '6/kill/0,1,0'])
for k in (3, 9, 14, 20, 40):
    circ(f'plate_gold_{k}', 30, [[0, 0, 0, 'light_weighted_pressure_plate'], [1, 0, 0, W]], [f'2/put/0,0,0/item/{k}', '12/kill/0,0,0'])
    circ(f'plate_iron_{k}', 30, [[0, 0, 0, 'heavy_weighted_pressure_plate'], [1, 0, 0, W]], [f'2/put/0,0,0/item/{k}', '12/kill/0,0,0'])
for b in ('oak_button', 'stone_button'):
    circ(f'{b}_arrow', 80, [[0, 0, 0, f'{b}[face=floor,facing=north]'], [1, 0, 0, W]], ['3/put/0,0,0/arrow/1', '45/kill/0,0,0'])
    circ(f'{b}_use', 50, [[0, 0, 0, f'{b}[face=floor,facing=north]'], [1, 0, 0, W]], ['3/use/0,0,0', '8/use/0,0,0'])

# ---- 标靶
for i, (e, v) in enumerate((('arrow', '0.5,0.5,0'), ('arrow', '0.2,0.6,0'), ('snowball', '0.5,0.5,0'), ('egg', '0.9,0.4,0'))):
    circ(f'target_{i}', 40, [[0, 0, 0, 'target'], [1, 0, 0, W], [2, 0, 0, W], [0, 0, 1, lamp]], [f'3/hit/0,0,0/{e}/2/{v}', f'8/hit/0,0,0/{e}/2/0.5,0.5,0'])

# ---- 火把：快速时钟会烧坏
circ('torch_burn', 300, [[0, 0, 0, 'stone'], [1, 1, 0, 'stone'], [0, 1, 0, W], [1, 0, 0, 'redstone_wall_torch[facing=east]']], ['210/set/2,0,0/stone', '230/set/2,0,0/air'])
circ('torch_not', 20, [[0, 0, 0, 'stone'], [1, 0, 0, 'redstone_wall_torch[facing=east]'], [2, 0, 0, W], [-1, 0, 0, 'lever[face=floor,facing=north]']], ['4/use/-1,0,0', '10/use/-1,0,0'])

# ---- 比较器读容器：漏斗往木桶里送，比较器跟着变；物品分类机
circ('read_barrel', 100, [[0, 0, 0, 'barrel[facing=up]'], [0, 1, 0, 'hopper[facing=down]'], [1, 0, 0, comp('west')]] + line(2, 4), ['2/fill/0,1,0/0/ender_pearl*16', '2/fill/0,1,0/1/ender_pearl*4'])
T = [[0, 1, 1, 'stone'], [0, 1, 2, 'stone'], [0, 1, 3, 'stone'], [0, 0, 4, 'stone'], [0, 0, 2, 'stone'], [1, 2, 0, 'stone']]
circ('sorter', 260, T + [[0, 0, 0, 'barrel[facing=up]'], [0, 1, 0, 'hopper[facing=down]'], [0, 2, 0, 'hopper[facing=east]'], [0, 3, 0, 'barrel[facing=up]'], [0, 2, 1, comp('north')], [0, 2, 2, W], [0, 2, 3, W], [0, 1, 4, W], [0, 0, 3, rep('south')], [0, 0, 1, 'redstone_wall_torch[facing=north]']],
     ['1/fill/0,2,0/0/stone*41', '1/fill/0,2,0/1/dirt', '1/fill/0,2,0/2/dirt', '1/fill/0,2,0/3/dirt', '1/fill/0,2,0/4/dirt', '12/fill/0,3,0/0/stone*12', '12/fill/0,3,0/1/cobblestone*8'])
def ana(name, block, fills, extra=()):
    circ(f'ana_{name}', 8, list(extra) + [[0, 0, 0, block], [1, 0, 0, comp('west')], *line(2, 3)], [f'2/fill/0,0,0/{i}/{t}' for i, t in fills])
ana('one', 'chest', [(0, 'stone')]); ana('pearls', 'chest', [(i, 'ender_pearl*16') for i in range(13)]); ana('swords', 'barrel', [(i, 'iron_sword') for i in range(20)])
ana('full', 'chest', [(i, 'stone*64') for i in range(27)]); ana('almost', 'chest', [(i, 'stone*64') for i in range(26)] + [(26, 'stone*63')])
ana('hopper', 'hopper[facing=west]', [(0, 'stone*64'), (1, 'dirt*20')]); ana('disp', 'dispenser[facing=up]', [(i, 'arrow*30') for i in range(9)]); ana('furnace', 'furnace', [(0, 'iron_ore*20'), (1, 'coal*3')])
ana('blocked', 'chest', [(0, 'stone*64')], [[0, 1, 0, 'stone']]); 
circ('ana_big', 12, [[1, 0, 0, comp('west')], *line(2, 3)], ['1/raw/0,0,0/chest[facing=south,type=left]', '1/raw/-1,0,0/chest[facing=south,type=right]'] + [f'2/fill/0,0,0/{i}/stone*64' for i in range(20)] + [f'6/fill/-1,0,0/{i}/stone*64' for i in range(9)])

i = len(scenes)
at = lambda k: f'{8 + (k % 14) * 24} {Y + 5} {8 + (k // 14) * 24}'
runs += [f'sig {at(i)}', f'day {at(i + 1)}', f'hold {at(i + 2)}', 'target']

# 一条命令里没有空格的地方，方块状态里的 / 和 ; 都不会出现
lines_ = runs
tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\ndifficulty=normal\nmax-tick-time=-1\nserver-port=25599\n')
open(os.path.join(tmp, 'cmds.txt'), 'w').write('\n'.join(lines_) + '\n')
bare = os.path.join(tmp, 'server-unsigned.jar')
with zipfile.ZipFile(jar) as a, zipfile.ZipFile(bare, 'w') as b:
    for e in a.infolist():
        if re.match(r'META-INF/.*\.(SF|RSA|DSA)$', e.filename): continue
        d = a.read(e)
        if e.filename == 'META-INF/MANIFEST.MF': d = d.split(b'\r\n\r\n')[0] + b'\r\n\r\n'
        b.writestr(e.filename, d)
cp = ':'.join([classes, bare] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx2G', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-Dfile.encoding=UTF-8', '-cp', cp, 'CircuitDump', 'cmds.txt', 'out.txt'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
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
# 时间我们自己走
cmd('tick freeze', 'frozen|freez')
nz = (len(scenes) // 14 + 2) * 24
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

# 每个状态的信号：同一种方块里连着一样的合起来
def runs_of(rows):
    byname = {}
    for state, flags in rows:
        l = byname.setdefault(state.partition('[')[0], [])
        if l and l[-1][0] == flags: l[-1][1] += 1
        else: l.append([flags, 1])
    return [[n, ';'.join(f'{w}*{k}' for w, k in l)] for n, l in byname.items()]
kinds['sig'] = runs_of(kinds['sig'])
# 顶面托不托得住小东西：游戏里要用，另存一份（只写不是全 0 的方块）
top = {n: [[int(w, 2), int(k)] for w, k in (r.split('*') for r in t.split(';'))] for n, t in runs_of([[s, f[1] + f[0]] for s, f in kinds['hold']])}
with open(os.path.join(root, 'src', 'terrain', 'support.json'), 'w', encoding='utf-8') as f:
    f.write('{\n' + ',\n'.join(json.dumps(n) + ': ' + json.dumps(l, separators=(',', ':')) for n, l in sorted(top.items()) if any(w for w, _ in l)) + '\n}\n')
kinds['hold'] = runs_of([[s, f[2:]] for s, f in kinds['hold']])
out = os.path.join(root, 'tests', 'fixtures', 'circuits23.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"scenes": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in scenes.items()) + '\n}')
    for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
    f.write('}\n')
print('写出', out, len(scenes), '个电路', {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB')
