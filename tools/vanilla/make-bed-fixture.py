#!/usr/bin/env python3
"""
起床站在哪（v13）：让原版服务端的村民在各种床边上起床，记下它站到了哪、脸朝哪，给 tests/bed.test.ts 对照。

  python3 tools/vanilla/make-bed-fixture.py <服务端本体 jar> <库目录>

  村民和玩家走的是同一个 LivingEntity.stopSleeping → BedBlock.findStandUpPosition → DismountHelper.findSafeDismountLocation，
  只是身体高 1.95（玩家 1.8），而且不看 #invalid_spawn_inside（只有玩家看）。所以这里的场景都避开了这两点。

  超平坦世界、`tick freeze`。每个场景：摆好床和周围的方块，召唤一个带 SleepingX/Y/Z 的村民（读档时直接是睡着的），
  `damage` 它 0 点（原版 hurtServer 一开头就 stopSleeping，伤害是 0 也一样），马上读 Pos 和 Rotation。

写出 tests/fixtures/bed13.json：
  { "cases": [{ "name", "head": [x, y, z], "facing", "yaw", "blocks": [[x, y, z, 方块状态], ...], "pos": [x, y, z], "yRot" }] }
  blocks 里包括床本身；没写到的地方是超平坦（y = -61 草方块，往下泥土、基岩，往上空气）
"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs = sys.argv[1], sys.argv[2]

tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\n')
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
cmd('time set 18000', r'time')
cmd('tick freeze', r'(frozen|freeze)')
cmd('forceload add -16 -16 160 16', r'(forceload|Marked|chunks)')
time.sleep(3)

STEP = {'north': (0, -1), 'south': (0, 1), 'west': (-1, 0), 'east': (1, 0)}
CW = {'north': 'east', 'east': 'south', 'south': 'west', 'west': 'north'}
OPP = {'north': 'south', 'south': 'north', 'west': 'east', 'east': 'west'}


def surround(facing, side):
    """只用来摆场景：原版 bedSurroundStandUpOffsets 的 10 个位置（相对床头）"""
    dx, dz = STEP[facing]
    sx, sz = STEP[side]
    return [(sx, sz), (sx - dx, sz - dz), (sx - 2 * dx, sz - 2 * dz), (-2 * dx, -2 * dz), (-sx - 2 * dx, -sz - 2 * dz),
            (-sx - dx, -sz - dz), (-sx, -sz), (-sx + dx, -sz + dz), (dx, dz), (sx + dx, sz + dz)]


def side_of(facing, yaw):
    """只用来摆场景：原版 Direction.isFacingAngle 选左边还是右边"""
    import math
    d1 = CW[facing]
    x, z = STEP[d1]
    f = yaw * math.pi / 180
    return OPP[d1] if x * -math.sin(f) + z * math.cos(f) > 0 else d1


CASES = []
Y = -60


def case(name, facing, yaw, extra=lambda hx, hz, offs: [], bunk=False):
    i = len(CASES)
    hx, hz = 12 * i, 0
    dx, dz = STEP[facing]
    hy = Y + 1 if bunk else Y
    blocks = []
    if bunk:
        blocks += [[hx, Y, hz, f'red_bed[facing={facing},part=head,occupied=false]'], [hx - dx, Y, hz - dz, f'red_bed[facing={facing},part=foot,occupied=false]']]
    blocks += [[hx, hy, hz, f'red_bed[facing={facing},part=head,occupied=false]'], [hx - dx, hy, hz - dz, f'red_bed[facing={facing},part=foot,occupied=false]']]
    offs = [(hx + ox, hz + oz) for ox, oz in surround(facing, side_of(facing, yaw))]
    blocks += extra(hx, hz, offs)
    for x, y, z, st in blocks:
        cmd(f'setblock {x} {y} {z} {st}', r'(Changed the block|Could not set)')
    cmd(f'summon villager {hx + 0.5} {hy + 0.6875} {hz + 0.5} {{Tags:["b{i}"],NoAI:1b,Rotation:[{yaw}f,0f],SleepingX:{hx},SleepingY:{hy},SleepingZ:{hz}}}', 'Summoned')
    cmd(f'damage @e[tag=b{i},limit=1] 0', r'(Applied|damage|Unable)')
    pos = cmd(f'data get entity @e[tag=b{i},limit=1] Pos', r'has the following entity data: \[(.*)\]').group(1)
    rot = cmd(f'data get entity @e[tag=b{i},limit=1] Rotation', r'has the following entity data: \[(.*)\]').group(1)
    p = [float(v.rstrip('d')) for v in pos.split(', ')]
    yrot = float(rot.split(', ')[0].rstrip('f'))
    CASES.append({'name': name, 'head': [hx, hy, hz], 'facing': facing, 'yaw': yaw, 'blocks': blocks, 'pos': p, 'yRot': yrot})
    print(name, p, yrot)


def wall(cells, h=2):
    return [[x, Y + k, z, 'stone'] for x, z in cells for k in range(h)]


case('空地，朝北，脸朝南', 'north', 0)
case('空地，朝北，脸朝西', 'north', 90)
case('空地，朝东', 'east', 0)
case('前两个位置被墙挡住', 'south', 180, lambda hx, hz, o: wall(o[:2]))
case('四周全被围住 → 站到床上', 'west', 0, lambda hx, hz, o: wall(o))
case('第一个位置是下半台阶', 'north', 0, lambda hx, hz, o: [[o[0][0], Y, o[0][1], 'stone_slab[type=bottom,waterlogged=false]']])
case('第一个位置有甜浆果丛（危险，先跳过）', 'north', 0, lambda hx, hz, o: [[o[0][0], Y, o[0][1], 'sweet_berry_bush[age=0]']])
case('四周全是甜浆果丛、床上方被挡住 → 只好站进浆果丛', 'east', 0,
     lambda hx, hz, o: [[x, Y, z, 'sweet_berry_bush[age=0]'] for x, z in o] + [[hx, Y + 1, hz, 'stone'], [hx - 1, Y + 1, hz, 'stone']])
case('上下铺：睡上铺，站到下铺旁边的地上', 'north', 0, bunk=True)
case('第一个位置是关着的下半活板门', 'south', 0, lambda hx, hz, o: [[o[0][0], Y, o[0][1], 'oak_trapdoor[facing=north,half=bottom,open=false,powered=false,waterlogged=false]']])
case('第一个位置头顶有上半台阶（站不下）', 'west', 270, lambda hx, hz, o: [[o[0][0], Y + 1, o[0][1], 'stone_slab[type=top,waterlogged=false]']])
case('第一个位置是梯子（梯子不算地面，往下找）', 'north', 0,
     lambda hx, hz, o: [[o[0][0] + 1, Y, o[0][1], 'stone'], [o[0][0], Y, o[0][1], 'ladder[facing=west,waterlogged=false]']])

out = os.path.join(root, 'tests', 'fixtures', 'bed13.json')
json.dump({'cases': CASES}, open(out, 'w'), ensure_ascii=False, indent=1)
print('写出', out)
proc.stdin.write('stop\n')
proc.stdin.flush()
proc.wait(60)
