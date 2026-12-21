#!/usr/bin/env python3
"""
梯子和藤蔓（v13）：让原版服务端的盔甲架在梯子、藤蔓上掉下来 / 往墙上爬，每 tick 记下位置，给 tests/bed.test.ts 对照。

  python3 tools/vanilla/make-climb-fixture.py <服务端本体 jar> <库目录>

  盔甲架是 LivingEntity，走的是和玩家、生物一样的 travel（onClimbable、handleOnClimbable、撞墙往上 0.2），而且没有 AI、没有随机数。
  超平坦世界、`tick freeze`，搭几根梯子 / 藤蔓，召唤盔甲架（给定位置和速度），每 `tick step 1` 读一次 Pos，共 40 tick。

写出 tests/fixtures/climb13.json：{ "blocks": [[x, y, z, 方块状态], ...], "cases": [{ "name", "start", "motion", "path": [[x, y, z], ...] }] }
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
cmd('tick freeze', r'(frozen|freeze)')
cmd('forceload add -16 -16 64 16', r'(forceload|Marked|chunks)')
time.sleep(3)

BLOCKS = []


def place(x, y, z, st):
    cmd(f'setblock {x} {y} {z} {st}', r'(Changed the block|Could not set)')
    BLOCKS.append([x, y, z, st])


CASES = []


def stand(name, x, y, z, motion):
    i = len(CASES)
    mx, my, mz = motion
    cmd(f'summon armor_stand {x} {y} {z} {{Tags:["s{i}"],Motion:[{mx}d,{my}d,{mz}d]}}', 'Summoned')
    CASES.append({'name': name, 'start': [x, y, z], 'motion': list(motion), 'path': []})


# 1. 掉到一根梯子上：梯子贴着北边的石墙（facing=south），从 y = -60 到 -50
for y in range(-60, -49):
    place(0, y, -1, 'stone')
    place(0, y, 0, 'ladder[facing=south,waterlogged=false]')
stand('从高处掉到梯子上', 0.5, -44.0, 0.5, (0, 0, 0))
# 2. 站在梯子最下面往墙上推：撞到梯子的碰撞箱，往上爬
for y in range(-60, -49):
    place(10, y, -1, 'stone')
    place(10, y, 0, 'ladder[facing=south,waterlogged=false]')
stand('往梯子上推：爬上去', 10.5, -60.0, 0.6, (0.0, 0.0, -0.35))
# 3. 藤蔓（贴着北边的墙）
for y in range(-60, -49):
    place(20, y, -1, 'stone')
    place(20, y, 0, 'vine[north=true,east=false,south=false,west=false,up=false]')
stand('掉到藤蔓上，侧着推', 20.5, -46.0, 0.5, (0.04, 0, 0))
# 4. 斜着冲进梯子，水平速度被限制在 0.15
for y in range(-60, -49):
    place(30, y, -1, 'stone')
    place(30, y, 0, 'ladder[facing=south,waterlogged=false]')
stand('斜着冲进梯子', 29.2, -52.0, 0.5, (0.6, 0.2, -0.4))
# 5. 打开的活板门放在梯子上面，也能爬
for y in range(-60, -55):
    place(40, y, -1, 'stone')
    place(40, y, 0, 'ladder[facing=south,waterlogged=false]')
place(40, -55, -1, 'stone')
place(40, -55, 0, 'oak_trapdoor[facing=south,half=bottom,open=true,powered=false,waterlogged=false]')
stand('梯子上面的活板门', 40.5, -60.0, 0.6, (0.0, 0.0, -0.35))

time.sleep(1)
for t in range(40):
    cmd('tick step 1', r'(step|Stepping)')
    time.sleep(0.12)
    for i, c in enumerate(CASES):
        v = cmd(f'data get entity @e[tag=s{i},limit=1] Pos', r'entity data: \[(-?[\d.E-]+)d, (-?[\d.E-]+)d, (-?[\d.E-]+)d\]')
        c['path'].append([float(v.group(1)), float(v.group(2)), float(v.group(3))])
cmd('stop', r'(Stopping|Saving)')
proc.wait(timeout=120)
shutil.rmtree(tmp, ignore_errors=True)

out = os.path.join(root, 'tests/fixtures/climb13.json')
with open(out, 'w') as f:
    json.dump({'blocks': BLOCKS, 'cases': CASES}, f, indent=1)
    f.write('\n')
print('写出', out)
for c in CASES:
    print(c['name'], c['path'][0], c['path'][9], c['path'][-1])
