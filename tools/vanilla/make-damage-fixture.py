#!/usr/bin/env python3
"""
受伤的原版对照数据（v10.4）：让原版服务端里的猪摔、淹、烧、挤，逐 tick 记下它的状态。

  python3 tools/vanilla/make-damage-fixture.py <服务端本体 jar> <库目录>

为什么是猪：没有客户端连上来，服务端里就没有玩家。摔落、溺水、着火、窒息、虚空、药水效果
都写在 LivingEntity / Entity 里，猪和玩家走的是同一段代码；只属于玩家的（饥饿、消耗度）不在这里测。

做法：超平坦世界，tick freeze 冻住，每个场景放好方块、召唤一头猪，然后一 tick 一 tick 地 step。
每 step 一次，把 “time query gametime” 和 “data get entity” 一起发过去（同一批控制台命令在同一个 tick 里执行），
游戏时间正好 +1 才记下来，所以每一行都对应确定的第几 tick。

猪带 AI，但移动速度属性设成 0：NoAI 的生物连重力都没有（试过，一动不动）。
带 AI 的猪在水里、岩浆里会往上游（FloatGoal），所以溺水和岩浆的场景头顶封一块玻璃。

写出 tests/fixtures/damage10.4.json，tests/vitals.test.ts 用我们的代码走同样的场景逐 tick 比较。
"""
import json, os, queue, re, shutil, subprocess, sys, tempfile, threading, time

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs = sys.argv[1], sys.argv[2]

G = -61  # 超平坦：基岩 -64，泥土 -63 -62，草方块 -61，地面 -60


def pig(x, y, z, health=100, max_health=100, extra=''):
    return (f'summon pig {x} {y} {z} {{Tags:["t"],Health:{health}f,PersistenceRequired:1b{extra},'
            f'attributes:[{{id:"minecraft:max_health",base:{max_health}d}},{{id:"minecraft:movement_speed",base:0d}}]}}')


def glass_column(X, Z, y0, y1):
    """X, Z 那一格四周（3×3 去掉中间）从 y0 到 y1 围一圈玻璃"""
    return [f'fill {X - 1} {y0} {Z - 1} {X + 1} {y1} {Z + 1} glass', f'fill {X} {y0} {Z} {X} {y1} {Z} air']


# 场景：名字 → (准备命令(X, Z), 走几 tick, 说明给测试的环境)
def fall(block, h=10, extra=''):
    def setup(X, Z):
        cmds = [f'setblock {X} {G} {Z} {block}'] if block else []
        return cmds + [pig(X + 0.5, -60 + h, Z + 0.5, extra=extra)]
    return setup


def bed(X, Z):
    return [f'setblock {X} -60 {Z} red_bed[facing=south,part=head]', f'setblock {X} -60 {Z - 1} red_bed[facing=south,part=foot]', pig(X + 0.5, -50, Z + 0.5)]


def dripstone(X, Z):
    return [f'setblock {X} -60 {Z} pointed_dripstone[vertical_direction=up,thickness=tip]', pig(X + 0.5, -50, Z + 0.5)]


def water_landing(X, Z):
    return glass_column(X, Z, -62, -61) + [f'fill {X} -62 {Z} {X} -61 {Z} water', pig(X + 0.5, -40, Z + 0.5)]


def drown(X, Z):
    # 两格深的水，头顶封玻璃：猪往上游也出不了水
    return glass_column(X, Z, -63, -61) + [f'fill {X} -63 {Z} {X} -62 {Z} water', f'setblock {X} -61 {Z} glass', pig(X + 0.5, -63, Z + 0.5)]


def lava(X, Z):
    return glass_column(X, Z, -61, -60) + [f'setblock {X} -61 {Z} lava', f'setblock {X} -60 {Z} glass', pig(X + 0.5, -61, Z + 0.5)]


def fire_ground(X, Z):
    return [pig(X + 0.5, -60, Z + 0.5, extra=',Fire:100s')]


def fire_water(X, Z):
    return glass_column(X, Z, -61, -61) + [f'setblock {X} -61 {Z} water', pig(X + 0.5, -61, Z + 0.5, extra=',Fire:100s')]


def cactus(X, Z):
    # 猪宽 0.9：中心放在 X+0.59，右边缘 X+1.04，伸进仙人掌那一格，但碰不到仙人掌的碰撞箱（缩进 1/16）
    return [f'setblock {X + 1} {G} {Z} sand', f'setblock {X + 1} -60 {Z} cactus', pig(X + 0.59, -60, Z + 0.5)]


def magma(X, Z):
    return [f'setblock {X} {G} {Z} magma_block', pig(X + 0.5, -60, Z + 0.5)]


def in_wall(X, Z):
    return [pig(X + 0.5, -60, Z + 0.5), f'setblock {X} -60 {Z} stone']


def void(X, Z):
    return [pig(X + 0.5, -140, Z + 0.5)]


def effect(name, amp, health, max_health=20, then=None):
    def setup(X, Z):
        c = [pig(X + 0.5, -60, Z + 0.5, health=health, max_health=max_health), f'effect give @e[tag=t] {name} 10 {amp} true']
        return c
    return setup


def effect_fall(name, amp, h):
    def setup(X, Z):
        return [pig(X + 0.5, -60 + h, Z + 0.5), f'effect give @e[tag=t] {name} 30 {amp} true']
    return setup


CASES = [
    ('从 10 格摔到草方块上', fall(None), 40, {'kind': 'fall', 'block': 'minecraft:grass_block'}),
    ('从 23 格摔到草方块上', fall(None, 23), 60, {'kind': 'fall', 'block': 'minecraft:grass_block'}),
    ('从 10 格摔到干草块上', fall('hay_block'), 40, {'kind': 'fall', 'block': 'minecraft:hay_block'}),
    ('从 10 格摔到蜂蜜块上', fall('honey_block'), 40, {'kind': 'fall', 'block': 'minecraft:honey_block'}),
    ('从 10 格摔到黏液块上', fall('slime_block'), 100, {'kind': 'fall', 'block': 'minecraft:slime_block'}),
    ('从 10 格摔到床上', bed, 70, {'kind': 'fall', 'block': 'minecraft:red_bed'}),
    ('从 10 格摔到石笋尖上', dripstone, 40, {'kind': 'fall', 'block': 'minecraft:pointed_dripstone'}),
    ('从 20 格掉进水里', water_landing, 40, {'kind': 'fall', 'block': 'minecraft:water'}),
    ('伤害吸收：从 10 格摔下', effect_fall('absorption', 0, 10), 40, {'kind': 'fall', 'block': 'minecraft:grass_block'}),
    ('抗性提升 II：从 23 格摔下', effect_fall('resistance', 1, 23), 60, {'kind': 'fall', 'block': 'minecraft:grass_block'}),
    ('溺水', drown, 420, {'kind': 'drown'}),
    ('岩浆', lava, 80, {'kind': 'lava'}),
    ('着火（地上）', fire_ground, 130, {'kind': 'fire'}),
    ('着火掉进水里', fire_water, 10, {'kind': 'fire_water'}),
    ('仙人掌', cactus, 50, {'kind': 'cactus'}),
    ('岩浆块', magma, 50, {'kind': 'magma'}),
    ('卡在方块里', in_wall, 50, {'kind': 'in_wall'}),
    ('掉出世界', void, 30, {'kind': 'void'}),
    ('生命恢复 II', effect('regeneration', 1, 5), 120, {'kind': 'effect'}),
    ('中毒', effect('poison', 0, 20), 240, {'kind': 'effect'}),
    ('凋零', effect('wither', 0, 20), 220, {'kind': 'effect'}),
]

tmp = tempfile.mkdtemp()
with open(os.path.join(tmp, 'eula.txt'), 'w') as f:
    f.write('eula=true\n')
with open(os.path.join(tmp, 'server.properties'), 'w') as f:
    f.write('online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\nspawn-protection=0\nmax-tick-time=-1\nspawn-monsters=false\nspawn-animals=false\nview-distance=3\nsimulation-distance=3\npause-when-empty-seconds=-1\ndifficulty=normal\n')
cp = ':'.join([jar] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx1G', '-cp', cp, 'net.minecraft.server.Main', '--nogui'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
lines: 'queue.Queue[str]' = queue.Queue()
threading.Thread(target=lambda: [lines.put(l.rstrip('\n')) for l in proc.stdout], daemon=True).start()


def wait_for(pattern, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        try:
            l = lines.get(timeout=1)
        except queue.Empty:
            continue
        m = re.search(pattern, l)
        if m:
            return m
    raise TimeoutError(pattern)


def send(*cs):
    while not lines.empty():
        lines.get_nowait()
    proc.stdin.write(''.join(c + '\n' for c in cs))
    proc.stdin.flush()


def cmd(c, expect=None):
    send(c)
    return wait_for(expect) if expect else None


def blocks_of(cmds):
    """准备命令里放的方块（给测试搭一样的世界）：setblock / fill → [[x, y, z, 状态], ...]，后放的覆盖先放的"""
    out = {}
    for c in cmds:
        w = c.split()
        if w[0] == 'setblock':
            out[tuple(map(int, w[1:4]))] = w[4]
        elif w[0] == 'fill':
            x0, y0, z0, x1, y1, z1 = map(int, w[1:7])
            for x in range(min(x0, x1), max(x0, x1) + 1):
                for y in range(min(y0, y1), max(y0, y1) + 1):
                    for z in range(min(z0, z1), max(z0, z1) + 1):
                        out[(x, y, z)] = w[7]
    return [[*k, v if ':' in v.split('[')[0] else 'minecraft:' + v] for k, v in out.items()]


def snbt_to_json(s):
    s = re.sub(r'([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:', r'\1"\2":', s)
    s = re.sub(r'(?<![A-Za-z"])(-?\d+(?:\.\d+)?(?:E-?\d+)?)[bsLfdBSFD]\b', r'\1', s)
    s = re.sub(r'\[I;', '[', s)
    return json.loads(s)


def snapshot():
    """同一批命令：先报游戏时间，再读猪（猪死了就读不到）"""
    send('time query gametime', 'data get entity @e[tag=t,limit=1]')
    g = int(wait_for(r'The time is (\d+)').group(1))
    m = wait_for(r'(has the following entity data: (\{.*\})$|No entity was found)')
    return g, (snbt_to_json(m.group(2)) if m.group(2) else None)


def row(d):
    if d is None:
        return None
    return {
        'health': d['Health'], 'absorption': d['AbsorptionAmount'], 'fallDistance': d['FallDistance'],
        'air': d['Air'], 'fire': d['Fire'], 'hurtTime': d['HurtTime'], 'y': d['Pos'][1], 'vy': d['Motion'][1],
        'onGround': d['OnGround'] == 1, 'effects': {e['id']: [e.get('amplifier', 0), e['duration']] for e in d.get('active_effects', [])},
    }


wait_for(r'Done \(', 300)
cmd('gamerule doMobLoot false', r'(Gamerule|now set)')
cmd('tick freeze', r'(frozen|freeze)')
cmd('tick rate 1000', r'(rate|Set)')
# 先把所有场景的区块强制加载好，再走 100 tick：刚加载的区块要过几 tick 才开始让实体动（试过：猪会停 1~20 tick 不等）
for i in range(len(CASES)):
    X = 32 * i + 8
    cmd(f'forceload add {X - 8} 0 {X + 8} 16', r'(Marked|already|forceloaded)')
cmd('tick step 100', r'(Stepping|step)')
time.sleep(1)
out = []
for i, (name, setup, ticks, env) in enumerate(CASES):
    X, Z = 32 * i + 8, 8
    cmd('kill @e[tag=t]', r'(Killed|No entity)')
    cmds = setup(X, Z)
    for c in cmds:
        cmd(c, r'(Changed the block|Successfully filled|Summoned|Applied effect|Could not|filled|Gave)')
    g0, d = snapshot()
    rows = [row(d)]
    first = d
    g = g0
    for t in range(1, ticks + 1):
        cmd('tick step 1', r'(Stepping|step)')
        while True:
            g2, d = snapshot()
            if g2 == g + 1:
                break
            if g2 > g + 1:
                raise RuntimeError(f'{name}: 多走了 tick（{g} → {g2}）')
        g = g2
        rows.append(row(d))
    out.append({'name': name, 'env': env, 'blocks': blocks_of(cmds), 'start': {'x': first['Pos'][0], 'y': first['Pos'][1], 'z': first['Pos'][2]}, 'maxHealth': next(a['base'] for a in first['attributes'] if a['id'] == 'minecraft:max_health'), 'ticks': rows})
    last = next((r for r in reversed(rows) if r), None)
    print(f'{name}：{ticks} tick，最后 生命 {last and last["health"]} 吸收 {last and last["absorption"]} 氧气 {last and last["air"]} 火 {last and last["fire"]}')

cmd('stop')
proc.wait(timeout=60)
shutil.rmtree(tmp, ignore_errors=True)
os.makedirs(os.path.join(root, 'tests/fixtures'), exist_ok=True)
with open(os.path.join(root, 'tests/fixtures/damage10.4.json'), 'w') as f:
    f.write('[\n' + ',\n'.join(json.dumps(c, ensure_ascii=False, separators=(',', ':')) for c in out) + '\n]\n')
print('写出 tests/fixtures/damage10.4.json')
