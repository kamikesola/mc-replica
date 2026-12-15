#!/usr/bin/env python3
"""
熔炉的原版对照数据（v10.3）：让原版服务端真的烧一遍，逐个检查点记下熔炉的状态。

  python3 tools/vanilla/make-furnace-fixture.py <服务端本体 jar> <库目录>

（本体 jar 和库目录同 gen-smelting.py：官方 server.jar 解开后的 META-INF/versions/… 和 META-INF/libraries/）

做法：开一个超平坦的原版服务端，tick freeze 冻住；每个场景用 setblock 放一个带东西的熔炉，
然后 tick step 一点点往前走，每到一个检查点用 data get block 读方块实体、用 execute if block 看 lit。
冻住时方块实体不 tick，只有 step 的那几 tick 会走，所以第几 tick 是确定的。
tick rate 调到 1000，几千 tick 几秒就走完。

写出 tests/fixtures/furnace10.3.json，tests/containers.test.ts 用我们的 furnaceTick 走同样的 tick 逐项比较。
"""
import json, os, queue, re, shutil, subprocess, sys, tempfile, threading, time

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs = sys.argv[1], sys.argv[2]

# 场景：[名字, 方块, 三格（原料、燃料、产物）, 开始时的 cooking_total_time, 检查点]
# 玩家在界面里放原料时，原版会把 cooking_total_time 设成配方的时间（setItem）；setblock 直接写 NBT 不经过这一步，
# 所以多数场景在 NBT 里写上配方的时间（200 / 100），和玩家放进去的一样。最后一个场景故意写 0：原版的熔炉永远烧不完（见文章）
CASES = [
    ('煤炭烧 8 个粗铁', 'furnace', [('raw_iron', 8), ('coal', 1), None], 200, [0, 1, 2, 3, 199, 200, 201, 202, 400, 1599, 1600, 1601, 1602, 1610]),
    ('木板不够：一块 300 tick，原料先用完', 'furnace', [('raw_iron', 3), ('oak_planks', 2), None], 200, [0, 1, 200, 299, 300, 301, 302, 400, 599, 600, 601, 602, 605, 700]),
    ('燃料先用完：进度每 tick 退 2', 'furnace', [('raw_iron', 5), ('stick', 1), None], 200, [0, 1, 99, 100, 101, 102, 110, 140, 150, 160]),
    ('高炉：燃烧时间减半、100 tick 一个', 'blast_furnace', [('raw_gold', 5), ('coal', 1), None], 100, [0, 1, 99, 100, 101, 500, 799, 800, 801, 802]),
    ('烟熏炉：岩浆桶，用完剩空桶', 'smoker', [('beef', 2), ('lava_bucket', 1), None], 100, [0, 1, 2, 100, 200, 201, 300]),
    ('产物格满了：停住，燃料照烧', 'furnace', [('raw_iron', 4), ('coal', 1), ('iron_ingot', 62)], 200, [0, 1, 200, 400, 401, 600, 1600, 1601]),
    ('原料和产物对不上：不点火', 'furnace', [('raw_iron', 2), ('coal', 1), ('gold_ingot', 1)], 200, [0, 1, 50]),
    ('烟熏炉烧不了矿石：不点火', 'smoker', [('raw_iron', 2), ('coal', 1), None], 200, [0, 1, 50]),
    ('cooking_total_time 是 0：一直烧，永远烧不完', 'furnace', [('raw_iron', 2), ('coal', 1), None], 0, [0, 1, 199, 200, 201, 400, 1600, 1601]),
]

tmp = tempfile.mkdtemp()
with open(os.path.join(tmp, 'eula.txt'), 'w') as f:
    f.write('eula=true\n')
with open(os.path.join(tmp, 'server.properties'), 'w') as f:
    f.write('online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\nspawn-protection=0\nmax-tick-time=-1\nspawn-monsters=false\nspawn-animals=false\nview-distance=3\nsimulation-distance=3\npause-when-empty-seconds=-1\n')
cp = ':'.join([jar] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx1G', '-cp', cp, 'net.minecraft.server.Main', '--nogui'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
lines: 'queue.Queue[str]' = queue.Queue()
threading.Thread(target=lambda: [lines.put(l.rstrip('\n')) for l in proc.stdout], daemon=True).start()


def wait_for(pattern, timeout=120):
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


def cmd(c, expect=None, timeout=30):
    # 清掉之前没读的输出
    while not lines.empty():
        lines.get_nowait()
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(expect, timeout) if expect else None


wait_for(r'Done \(', 300)
X, Y, Z = 0, -50, 0
cmd('forceload add 0 0', r'(Marked|already)')
cmd('tick freeze', r'(frozen|freeze)')
cmd('tick rate 1000', r'(rate|Set)')


def snbt_to_json(s):
    """data get block 打印的 SNBT → JSON：键加引号，去掉数字的类型后缀"""
    s = re.sub(r'([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:', r'\1"\2":', s)
    s = re.sub(r'(?<![A-Za-z"])(-?\d+(?:\.\d+)?)[bsLfdBSFD]\b', r'\1', s)
    s = re.sub(r'\[I;', '[', s)
    return json.loads(s)


def read_state(block):
    m = cmd(f'data get block {X} {Y} {Z}', r'has the following block data: (\{.*\})$')
    d = snbt_to_json(m.group(1))
    items = [None, None, None]
    for it in d.get('Items', []):
        items[it['Slot']] = {'item': it['id'], 'count': it.get('count', 1)}
    lit = cmd(f'execute if block {X} {Y} {Z} minecraft:{block}[lit=true]', r'Test (passed|failed)').group(1) == 'passed'
    return {
        'items': items,
        'litTimeRemaining': d['lit_time_remaining'],
        'litTotalTime': d['lit_total_time'],
        'cookingTimeSpent': d['cooking_time_spent'],
        'cookingTotalTime': d['cooking_total_time'],
        'lit': lit,
    }, d


out = []
first_raw = None
for name, block, slots, total, checkpoints in CASES:
    cmd(f'setblock {X} {Y} {Z} minecraft:air', r'(Changed the block|Could not set)')
    items = ','.join(f'{{Slot:{i}b,id:"minecraft:{it}",count:{n}}}' for i, s in enumerate(slots) if s for it, n in [s])
    # 计时在原版里是 short（getShort），要写成 200s
    cmd(f'setblock {X} {Y} {Z} minecraft:{block}{{Items:[{items}],cooking_total_time:{total}s}}', r'Changed the block')
    t = 0
    rows = []
    for c in checkpoints:
        if c > t:
            cmd(f'tick step {c - t}', r'(Stepping|step)')
            # step 是按 tick rate 一 tick 一 tick 走的：等它走完（每 tick 1 ms，留足余量）
            time.sleep((c - t) / 1000 + 0.3)
            t = c
        st, raw = read_state(block)
        first_raw = first_raw or raw
        rows.append([c, st])
    out.append({'name': name, 'block': f'minecraft:{block}', 'cookingTotalTime': total, 'items': [{'item': f'minecraft:{s[0]}', 'count': s[1]} if s else None for s in slots], 'checkpoints': rows})
    print(name, '：', rows[-1][1])

cmd('stop')
proc.wait(timeout=60)
shutil.rmtree(tmp, ignore_errors=True)
print('方块实体的原始 NBT 例子：', first_raw)
os.makedirs(os.path.join(root, 'tests/fixtures'), exist_ok=True)
with open(os.path.join(root, 'tests/fixtures/furnace10.3.json'), 'w') as f:
    f.write('[\n' + ',\n'.join(json.dumps(c, ensure_ascii=False, separators=(',', ':')) for c in out) + '\n]\n')
print('写出 tests/fixtures/furnace10.3.json')
