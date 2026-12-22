#!/usr/bin/env python3
"""
经验、经验球、投掷物、羊毛混色（v18）：让原版服务端自己算，给 tests/xp.test.ts 对照。

  javac -cp <jar 和库> -d <类目录> tools/vanilla/XpDump.java
  python3 tools/vanilla/make-xp-fixture.py <服务端本体 jar> <库目录> <类目录>

运行方式和 make-growth-fixture.py 一样（在服务端进程里跑我们的类）。写出 tests/fixtures/xp18.json。
"""
import json, os, queue, re, subprocess, sys, tempfile, threading, time, zipfile

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs, classes = sys.argv[1:4]
tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\nmax-tick-time=-1\nserver-port=25598\n')
# jar 是签过名的，类都在默认包里，我们的类混不进去：拷一份去掉签名
bare = os.path.join(tmp, 'server-unsigned.jar')
with zipfile.ZipFile(jar) as a, zipfile.ZipFile(bare, 'w') as b:
    for e in a.infolist():
        if re.match(r'META-INF/.*\.(SF|RSA|DSA)$', e.filename): continue
        d = a.read(e)
        if e.filename == 'META-INF/MANIFEST.MF': d = d.split(b'\r\n\r\n')[0] + b'\r\n\r\n'
        b.writestr(e.filename, d)
cp = ':'.join([classes, bare] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx2G', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-cp', cp, 'XpDump', 'out.txt'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
lines = queue.Queue()
def pump():
    for l in proc.stdout:
        if 'ERR' in l or 'Exception' in l or '\tat ' in l: print(l.rstrip())
        lines.put(l.rstrip('\n'))
    lines.put('XP EOF')
threading.Thread(target=pump, daemon=True).start()


def wait_for(pat, timeout=300):
    end = time.time() + timeout
    while time.time() < end:
        try:
            l = lines.get(timeout=1)
        except queue.Empty:
            continue
        if re.search(pat, l): return l
        if 'XP EOF' in l: raise RuntimeError('服务端退出了')
    raise TimeoutError(pat)


def cmd(c, pat):
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(pat)


wait_for(r'Done \(')
cmd('gamerule doMobSpawning false', 'now set')
cmd('forceload add -16 -16 160 31', 'orce|arked')
time.sleep(8)
open(os.path.join(tmp, 'go'), 'w').write('')
wait_for('XP DONE')

num = lambda s: [float(x) for x in s.split(',')]
d = {'split': [], 'block': {}, 'dye': {}, 'feed': [], 'give': [], 'orb': [], 'pull': [], 'throw': []}
for l in open(os.path.join(tmp, 'out.txt'), encoding='utf-8'):
    k, *p = l.split()
    if k == 'split':
        # 只记变化的地方：[从多少开始, 第一个球多大]
        v = [int(x) for x in p]
        d['split'] = [[i + 1, x] for i, x in enumerate(v) if i == 0 or v[i - 1] != x]
    elif k == 'block': d['block'][p[0]] = [int(p[1]), int(p[2])]
    elif k == 'dye': d['dye'][p[0] + ' ' + p[1]] = p[2]
    elif k == 'feed': d['feed'] = [[int(x) for x in q.split(':')] for q in p]
    elif k == 'give': d['give'].append([int(p[0]), int(p[1]), float(p[2]), int(p[3]), int(p[4])])
    elif k in ('orb', 'pull'): d[k].append({'start': num(p[1]), 'path': [num(x) for x in p[2:]]})
    elif k == 'throw': d[k].append({'kind': p[0], 'start': num(p[1]), 'path': [num(x) for x in p[2:]]})
out = os.path.join(root, 'tests', 'fixtures', 'xp18.json')
with open(out, 'w', encoding='utf-8') as f:
    f.write('{\n' + ',\n'.join(f'"{k}": ' + json.dumps(v, separators=(',', ':')) for k, v in d.items()) + '\n}\n')
print('写出', out, {k: len(v) for k, v in d.items()}, os.path.getsize(out) // 1024, 'KB')
