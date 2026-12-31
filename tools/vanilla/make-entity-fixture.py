#!/usr/bin/env python3
"""
区块生成时放的动物（v11）：让原版服务端生成一些区块，读出每个区块里的动物，给 tests/spawn.test.ts 对照。

  python3 tools/vanilla/make-entity-fixture.py <服务端本体 jar> <库目录> <原版 worldgen 目录>

原版在区块生成的 spawn 阶段（ChunkGenerator.spawnOriginalMobs → NaturalSpawner.spawnMobsForChunkGeneration）
按区块的装饰种子放动物：种类、数量、位置、朝向都由这个种子决定。之后的颜色（羊）、是不是幼崽用的是另一个随机数，不比。

做法：种子 42、关掉结构（和 v5.1 的 full 存档一样），forceload tools/vanilla/areas.txt 的 21 个区域（每个 4×4 区块）。
没有玩家在线，服务端不会按 tick 刷新生物，所以存档里的动物全是区块生成时放的；
`tick freeze` 冻住实体，不然 forceload 的区块里动物生成以后会走动。
读存档：region/*.mca 里区块的 Status（只要 minecraft:full 的），entities/*.mca 里的实体（id、Pos、Rotation）。

v49：最后多写一个 nether，就看下界的（炽足兽）：三片 16×16 个区块，写出 tests/fixtures/spawn49.json：
有炽足兽的区块全留下，没有的每 64 个留一个。

写出 tests/fixtures/spawn11.json：[{ "chunk": [cx, cz], "mobs": [[类型, x, y, z, 朝向], ...] }, ...]
"""
import gzip, io, json, os, queue, re, shutil, struct, subprocess, sys, tempfile, threading, time, zlib

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs, worldgen = sys.argv[1], sys.argv[2], sys.argv[3]
nether = sys.argv[4:] == ['nether']

# ---------------------------------------------------------------- 最小的 NBT 读取
def read_nbt(b):
    p = 0

    def u(fmt):
        nonlocal p
        v = struct.unpack_from('>' + fmt, b, p)
        p += struct.calcsize('>' + fmt)
        return v[0]

    def string():
        nonlocal p
        n = u('H')
        s = b[p:p + n].decode('utf-8', 'replace')
        p += n
        return s

    def payload(t):
        nonlocal p
        if t == 1: return u('b')
        if t == 2: return u('h')
        if t == 3: return u('i')
        if t == 4: return u('q')
        if t == 5: return u('f')
        if t == 6: return u('d')
        if t == 7:
            n = u('i'); v = b[p:p + n]; p += n; return v
        if t == 8: return string()
        if t == 9:
            et = u('b'); n = u('i'); return [payload(et) for _ in range(n)]
        if t == 10:
            out = {}
            while True:
                tt = u('b')
                if tt == 0: return out
                k = string(); out[k] = payload(tt)
        if t == 11:
            n = u('i'); return [u('i') for _ in range(n)]
        if t == 12:
            n = u('i'); return [u('q') for _ in range(n)]
        raise ValueError(t)

    t = u('b'); string()
    return payload(t)


def region_chunks(path):
    data = open(path, 'rb').read()
    for i in range(1024):
        off = int.from_bytes(data[i * 4:i * 4 + 3], 'big')
        if not off:
            continue
        n, comp = struct.unpack_from('>IB', data, off * 4096)
        raw = data[off * 4096 + 5: off * 4096 + 4 + n]
        yield read_nbt(zlib.decompress(raw) if comp == 2 else gzip.decompress(raw) if comp == 1 else raw)


# ---------------------------------------------------------------- 服务端
tmp = tempfile.mkdtemp()
subprocess.run([sys.executable, '-I', os.path.join(here, 'make-world.py'), tmp, 'full', 'full', worldgen], check=True)
with open(os.path.join(tmp, 'eula.txt'), 'w') as f:
    f.write('eula=true\n')
with open(os.path.join(tmp, 'server.properties'), 'w') as f:
    f.write('level-seed=42\nonline-mode=false\ngenerate-structures=false\npause-when-empty-seconds=-1\nlevel-name=full\nmax-tick-time=-1\nview-distance=3\nsimulation-distance=3\n')
cp = ':'.join([jar] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx2G', '-cp', cp, 'net.minecraft.server.Main', '--nogui'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
lines = queue.Queue()
threading.Thread(target=lambda: [lines.put(l.rstrip('\n')) for l in proc.stdout], daemon=True).start()


def wait_for(pattern, timeout=600):
    end = time.time() + timeout
    while time.time() < end:
        try:
            l = lines.get(timeout=1)
        except queue.Empty:
            if proc.poll() is not None:
                raise RuntimeError('服务端退出了')
            continue
        m = re.search(pattern, l)
        if m:
            return m
    raise TimeoutError(pattern)


def cmd(c, expect):
    while not lines.empty():
        lines.get_nowait()
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(expect)


wait_for(r'Done \(', 900)
# forceload 的区块就算没人也会跑实体 tick：动物生成以后会走动。冻住，只让区块生成
cmd('tick freeze', r'(frozen|freeze)')
areas = [('', 0, 0), ('', 40, 40), ('', -60, 30)] if nether else [l.split() for l in open(os.path.join(here, 'areas.txt')) if l.strip()]
wanted = set()
for name, cx, cz in areas:
    x, z = int(cx) * 16, int(cz) * 16
    r = 8 if nether else 2
    cmd(('execute in the_nether run ' if nether else '') + f'forceload add {x - r * 16} {z - r * 16} {x + r * 16 - 1} {z + r * 16 - 1}', r'(Marked|already)')
    for dx in range(-r, r):
        for dz in range(-r, r):
            wanted.add((int(cx) + dx, int(cz) + dz))
world = os.path.join(tmp, 'full', *(['DIM-1'] if nether else []))


def full_chunks():
    out = set()
    for f in os.listdir(os.path.join(world, 'region')):
        for c in region_chunks(os.path.join(world, 'region', f)):
            if c.get('Status') == 'minecraft:full':
                out.add((c['xPos'], c['zPos']))
    return out


# forceload 是异步的：隔一会儿存一次盘，看想要的区块是不是都到 full 了
for _ in range(120):
    time.sleep(20)
    cmd('save-all flush', r'Saved the game')
    n = len(wanted & full_chunks())
    print(f'{n} / {len(wanted)} 个区块生成完', flush=True)
    if n == len(wanted):
        break
cmd('save-all flush', r'Saved the game')
proc.stdin.write('stop\n')
proc.stdin.flush()
proc.wait(timeout=300)

# ---------------------------------------------------------------- 读存档
full = full_chunks()
mobs = {}
for f in os.listdir(os.path.join(world, 'entities')):
    for c in region_chunks(os.path.join(world, 'entities', f)):
        pos = tuple(c['Position'])
        for e in c.get('Entities', []):
            mobs.setdefault(pos, []).append([e['id'], *e['Pos'], e['Rotation'][0]])
out = [{'chunk': list(k), 'mobs': sorted(mobs.get(k, []), key=lambda m: (m[1], m[3], m[2]))} for k in sorted(wanted) if k in full]
shutil.rmtree(tmp, ignore_errors=True)
if nether:
    out = [c for i, c in enumerate(out) if c['mobs'] or i % 64 == 0]
name = 'spawn49' if nether else 'spawn11'
with open(os.path.join(root, f'tests/fixtures/{name}.json'), 'w') as f:
    f.write('[\n' + ',\n'.join(json.dumps(c, separators=(',', ':')) for c in out) + '\n]\n')
print(f'写出 tests/fixtures/{name}.json：{len(out)} 个区块，{sum(len(c["mobs"]) for c in out)} 只动物（想要 {len(wanted)} 个区块）')
