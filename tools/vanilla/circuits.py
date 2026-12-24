"""红石电路对照用的帮手（v23、v24 的 make-*-fixture.py 都用）：攒电路、开一个原版服务端跑 CircuitDump、收结果。"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time, zipfile

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
Y = -60
scenes, commands = {}, []


def circ(name, ticks, blocks, acts=(), pad=0):
    """blocks：第 0 tick 按顺序摆的方块 [x, y, z, 状态]；acts：'tick/动作/x,y,z/…'；pad：记录的范围往外多看几格"""
    i = len(scenes)
    ox, oz = 8 + (i % 14) * 24, 8 + (i // 14) * 24
    a = [f'0/set/{x},{y},{z}/{s}' for x, y, z, s in blocks] + list(acts)
    at = [list(map(int, t.split('/')[2].split(','))) for t in a if t.split('/')[1] not in ('kill', 'ent', 'ride', 'load', 'fuel')] or [[0, 0, 0]]
    lo, hi = [min(p[k] for p in at) - pad for k in range(3)], [max(p[k] for p in at) + pad for k in range(3)]
    lo[1] = max(lo[1], 0)
    scenes[name] = {'ticks': ticks, 'box': lo + hi, 'acts': a}
    commands.append(f"circ {name} {ox} {Y} {oz} {ticks} {','.join(map(str, lo + hi))} {';'.join(a)}")


def spot(k):
    """电路后面第 k 块空地"""
    i = len(scenes) + k
    return f'{8 + (i % 14) * 24} {Y + 5} {8 + (i // 14) * 24}'


def runs_of(rows):
    byname = {}
    for state, flags in rows:
        l = byname.setdefault(state.partition('[')[0], [])
        if l and l[-1][0] == flags: l[-1][1] += 1
        else: l.append([flags, 1])
    return [[n, ';'.join(f'{w}*{k}' for w, k in l)] for n, l in byname.items()]


def run(main='CircuitDump', depth=0, props='', packs=()):
    """跑完所有 commands，返回 {种类: [[列…]…]}；props：server.properties 里另外要写的几行；packs：装哪些数据包：(目录, 命名空间)（v32）"""
    jar, libs, classes = sys.argv[1:4]
    tmp = tempfile.mkdtemp()
    open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
    for src, ns in packs:
        subprocess.run([os.path.join(root, 'node_modules', '.bin', 'tsx'), os.path.join(root, 'tools', 'vanilla', 'data-to-pack.ts'), os.path.join(root, src), ns, os.path.join(tmp, 'world', 'datapacks', ns)], check=True)
    open(os.path.join(tmp, 'server.properties'), 'w').write(
        'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\ndifficulty=normal\nmax-tick-time=-1\nserver-port=25599\n' + props)
    open(os.path.join(tmp, 'cmds.txt'), 'w').write('\n'.join(commands) + '\n')
    bare = os.path.join(tmp, 'server-unsigned.jar')
    with zipfile.ZipFile(jar) as a, zipfile.ZipFile(bare, 'w') as b:
        for e in a.infolist():
            if re.match(r'META-INF/.*\.(SF|RSA|DSA)$', e.filename): continue
            d = a.read(e)
            if e.filename == 'META-INF/MANIFEST.MF': d = d.split(b'\r\n\r\n')[0] + b'\r\n\r\n'
            b.writestr(e.filename, d)
    cp = ':'.join([classes, bare] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
    proc = subprocess.Popen(['java', '-Xmx2G', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-Dfile.encoding=UTF-8', '-cp', cp, main, 'cmds.txt', 'out.txt'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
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
    nz = max((len(scenes) // 14 + 2) * 24, depth)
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
    return kinds


def save(name, kinds):
    out = os.path.join(root, 'tests', 'fixtures', name)
    with open(out, 'w', encoding='utf-8') as f:
        f.write('{"scenes": {\n' + ',\n'.join(json.dumps(k) + ': ' + json.dumps(v) for k, v in scenes.items()) + '\n}')
        for k, v in kinds.items(): f.write(f',\n"{k}": [\n' + ',\n'.join(json.dumps(r) for r in v) + '\n]')
        f.write('}\n')
    print('写出', out, len(scenes), '个电路', {k: len(v) for k, v in kinds.items()}, os.path.getsize(out) // 1024, 'KB')
