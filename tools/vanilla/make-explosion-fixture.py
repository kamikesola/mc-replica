#!/usr/bin/env python3
"""
爆炸伤害和箭（v11.1）：让原版服务端炸几次 TNT、射几支箭，记下结果给 tests/monsters.test.ts 对照。

  python3 tools/vanilla/make-explosion-fixture.py <服务端本体 jar> <库目录>

爆炸“炸掉哪些方块”每条射线的力量是随机的，没法对照；但对生物的伤害没有随机数：
距离、碰撞箱、挡在中间的方块（getSeenPercent 的几十条连线）决定一切。所以：
  超平坦世界（基岩、两层泥土、草方块，地面 y = -60），`tick freeze` 冻住
  几个场地，每个场地一个 TNT（引信 1，下一 tick 就炸，半径 4），周围放生物（没有 AI、生命值上限 200，炸不死），
  中间挡上石头、玻璃、台阶、栅栏
  `tick step 1` 一次 → 读每只生物的生命值：200 - 剩下的 = 受到的伤害
箭：给定位置和速度召唤出来，每 `tick step 1` 读一次位置（飞、落地插进草方块、进水、射中生物、撞墙）。

写出 tests/fixtures/explosion11.1.json：
  { "blocks": [[x, y, z, 方块名], ...]  放上去的方块（地面以外的）
    "explosions": [{ "center": [x, y, z], "radius": 4, "targets": [{ "type", "pos": [x, y, z], "width", "height", "eye", "damage" }] }]
    "arrows": [{ "start": [x, y, z], "motion": [vx, vy, vz], "path": [[x, y, z] | null, ...]（每 tick 以后的位置；没了是 null）,
                "hit": { "pos": [x, y, z], "width", "height", "damage" } | null }] }
"""
import json, os, queue, re, shutil, subprocess, sys, tempfile, threading, time

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs = sys.argv[1], sys.argv[2]

tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\ndifficulty=normal\nspawn-monsters=false\n')
cp = ':'.join([jar] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx1G', '-cp', cp, 'net.minecraft.server.Main', '--nogui'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
lines = queue.Queue()
threading.Thread(target=lambda: [lines.put(l.rstrip('\n')) for l in proc.stdout], daemon=True).start()


def wait_for(pat, timeout=300):
    end = time.time() + timeout
    while time.time() < end:
        try:
            l = lines.get(timeout=1)
        except queue.Empty:
            continue
        m = re.search(pat, l)
        if m:
            return m
    raise TimeoutError(pat)


def cmd(c, pat=r'.'):
    while not lines.empty():
        lines.get_nowait()
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(pat)


wait_for(r'Done \(')
cmd('gamerule doMobSpawning false', r'(now set|Gamerule)')
cmd('gamerule doDaylightCycle false', r'(now set|Gamerule)')
cmd('time set 6000', r'(Set the time|time)')
cmd('tick freeze', r'(frozen|freeze)')
cmd('forceload add -32 -32 320 32', r'(forceload|Marked|chunks)')
time.sleep(3)

BLOCKS = []


def place(x, y, z, name):
    cmd(f'setblock {x} {y} {z} {name}', r'(Changed the block|Could not set)')
    BLOCKS.append([x, y, z, name])


# ---------------------------------------------------------------- 场地
SIZES = {'villager': (0.6, 1.95, 1.62), 'cow': (0.9, 1.4, 1.3), 'pig': (0.9, 0.9, 0.765)}
EXPLOSIONS = []
tid = 0


def target(t, x, y, z):
    global tid
    tid += 1
    cmd(f'summon {t} {x} {y} {z} {{Tags:["t{tid}"],NoAI:1b,attributes:[{{id:"minecraft:max_health",base:200d}}],Health:200f}}', 'Summoned')
    w, h, e = SIZES[t]
    return {'tag': f't{tid}', 'type': t, 'pos': [x, y, z], 'width': w, 'height': h, 'eye': e}


def explosion(x, z, targets, setup=()):
    for b in setup:
        place(*b)
    ts = [target(*t) for t in targets]
    cmd(f'summon tnt {x} -60 {z} {{Fuse:1}}', 'Summoned')
    EXPLOSIONS.append({'center': [x, -60 + 0.98 * 0.0625, z], 'radius': 4, 'targets': ts})


# 1. 空地：不同距离、不同大小
explosion(0.5, 0.5, [('villager', 3.5, -60, 0.5), ('cow', 0.5, -60, 4.5), ('villager', -2.0, -60, -2.0), ('pig', 6.5, -60, 0.5), ('villager', 0.5, -60, -7.0), ('cow', -4.2, -60, 3.7)])
# 2. 一格高的石墙挡在前面：只露出上半身
explosion(40.5, 0.5, [('villager', 43.5, -60, 0.5), ('cow', 40.5, -60, 3.5), ('villager', 37.5, -60, 0.5), ('pig', 40.5, -60, -3.5)],
          [(42, -60, -1, 'stone'), (42, -60, 0, 'stone'), (42, -60, 1, 'stone'), (40, -60, 2, 'oak_slab[type=bottom]'), (41, -60, 2, 'oak_slab[type=bottom]'),
           (38, -60, 0, 'oak_fence'), (40, -60, -2, 'glass'), (40, -59, -2, 'glass')])
# 3. 半边墙：两格高的墙挡住一半
explosion(80.5, 0.5, [('villager', 83.5, -60, 0.5), ('villager', 80.5, -60, 3.7)],
          [(82, -60, 0, 'stone'), (82, -59, 0, 'stone'), (82, -60, 1, 'stone'), (82, -59, 1, 'stone'), (80, -59, 2, 'stone'), (79, -59, 2, 'stone')])

# ---------------------------------------------------------------- 箭
ARROWS = []
aid = 0


def arrow(x, y, z, motion, hit=None, setup=()):
    global aid
    aid += 1
    for b in setup:
        place(*b)
    h = target(*hit) if hit else None
    mx, my, mz = motion
    cmd(f'summon arrow {x} {y} {z} {{Tags:["a{aid}"],Motion:[{mx}d,{my}d,{mz}d]}}', 'Summoned')
    ARROWS.append({'tag': f'a{aid}', 'start': [x, y, z], 'motion': list(motion), 'path': [], 'hit': h})


# 飞一段落在草方块上
arrow(200.5, -55.0, 0.5, (0.8, 0.3, 0.1))
# 进水：挖一个水池
arrow(218.5, -57.0, 0.5, (0.6, -0.2, 0.0), setup=[(x, -61, z, 'water') for x in range(219, 230) for z in range(-2, 3)])
# 射中生物
arrow(238.5, -58.5, 0.5, (1.5, 0.0, 0.0), hit=('villager', 243.5, -60, 0.5))
# 斜着射进墙
arrow(260.5, -58.5, 0.5, (1.2, 0.1, 0.05), setup=[(265, y, z, 'stone') for y in range(-60, -55) for z in range(-2, 4)])
# 竖着往下射
arrow(280.5, -50.0, 0.5, (0.0, -1.0, 0.0))

time.sleep(1)
TICKS = 40
for t in range(TICKS):
    cmd('tick step 1', r'(step|Stepping)')
    time.sleep(0.15)
    if t == 0:
        for e in EXPLOSIONS:
            for tg in e['targets']:
                v = cmd(f'data get entity @e[tag={tg["tag"]},limit=1] Health', r'(entity data: ([\d.E-]+)f|No entity)')
                tg['damage'] = 200 - float(v.group(2)) if v.group(2) else None
    for a in ARROWS:
        v = cmd(f'data get entity @e[tag={a["tag"]},limit=1] Pos', r'(entity data: \[(-?[\d.E-]+)d, (-?[\d.E-]+)d, (-?[\d.E-]+)d\]|No entity)')
        a['path'].append([float(v.group(2)), float(v.group(3)), float(v.group(4))] if v.group(2) else None)
for a in ARROWS:
    if a['hit']:
        v = cmd(f'data get entity @e[tag={a["hit"]["tag"]},limit=1] Health', r'(entity data: ([\d.E-]+)f|No entity)')
        a['hit']['damage'] = 200 - float(v.group(2))
cmd('stop', r'(Stopping|Saving)')
proc.wait(timeout=120)
shutil.rmtree(tmp, ignore_errors=True)

for e in EXPLOSIONS:
    for t in e['targets']:
        del t['tag']
for a in ARROWS:
    del a['tag']
    if a['hit']:
        del a['hit']['tag']
out = os.path.join(root, 'tests/fixtures/explosion11.1.json')
with open(out, 'w') as f:
    json.dump({'blocks': BLOCKS, 'explosions': EXPLOSIONS, 'arrows': ARROWS}, f, indent=1)
    f.write('\n')
print('写出', out)
for e in EXPLOSIONS:
    print('爆炸', e['center'], [(t['type'], t['pos'], t['damage']) for t in e['targets']])
for a in ARROWS:
    print('箭', a['start'], a['path'][-1], a['hit'] and a['hit']['damage'])
