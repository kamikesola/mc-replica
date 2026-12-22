#!/usr/bin/env python3
"""
附魔台、铁砧、砂轮、附魔加成（v19）：让原版服务端的菜单自己算，给 tests/enchant.test.ts 对照。

  javac -cp <jar 和库> -d <类目录> tools/vanilla/XpDump.java tools/vanilla/EnchDump.java
  python3 tools/vanilla/make-ench-fixture.py <服务端本体 jar> <库目录> <类目录>

运行方式和 make-xp-fixture.py 一样。写出 tests/fixtures/ench19.json：[[命令……, 结果]]，格式见 EnchDump.java。
"""
import json, os, queue, random, re, subprocess, sys, tempfile, threading, time, zipfile

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs, classes = sys.argv[1:4]
Y = -60
cases = []
add = lambda *a: cases.append([str(x) for x in a])


def it(id, count=1, ench=None, damage=0, cost=0, name=None):
    """SNBT"""
    c = {}
    if ench: c['minecraft:stored_enchantments' if id == 'enchanted_book' else 'minecraft:enchantments'] = {'levels': {'minecraft:' + k: v for k, v in ench.items()}}
    if damage: c['minecraft:damage'] = damage
    if cost: c['minecraft:repair_cost'] = cost
    if name: c['minecraft:custom_name'] = json.dumps({'text': name})
    return json.dumps({'id': 'minecraft:' + id, 'count': count, 'components': c}, ensure_ascii=False)


# ---------------------------------------------------------------- 附魔台：周围摆不同的书架
ring = [(x, y, z) for x in range(-2, 3) for z in range(-2, 3) for y in (0, 1) if abs(x) == 2 or abs(z) == 2]
tables = {}
def table(name, shelves, blocks=()):
    i = len(tables)
    ox, oz = (i % 8) * 10, (i // 8) * 10
    tables[name] = [ox, Y, oz]
    for x, y, z in shelves: add('block', ox + x, Y + y, oz + z, 'bookshelf')
    for x, y, z, b in blocks: add('block', ox + x, Y + y, oz + z, b)
for n in (0, 1, 5, 9, 15, 32): table(f's{n}', ring[:n])
table('blocked', ring, [(1, 0, 0, 'torch'), (-1, 0, 0, 'stone'), (0, 0, 1, 'short_grass'), (0, 1, -1, 'oak_slab'), (1, 1, 1, 'water')])
table('corner', [(2, 0, 2), (2, 0, 1), (-2, 1, -2)], [(1, 0, 1, 'stone')])
ITEMS = ['diamond_sword', 'bow', 'book', 'golden_helmet', 'iron_pickaxe', 'leather_boots', 'fishing_rod', 'trident', 'crossbow', 'mace', 'diamond_chestplate', 'wooden_axe', 'turtle_helmet', 'iron_leggings', 'stone_hoe', 'shears', 'dirt']
rnd = random.Random(19)
for t, (x, y, z) in tables.items():
    for item in ITEMS:
        for k in range(12 if t in ('s15', 's0') else 3):
            add('table', x, y, z, rnd.randrange(-2**31, 2**31), it(item))
add('table', *tables['s15'], 5, it('diamond_sword', ench={'sharpness': 1}))
add('table', *tables['s15'], 5, it('enchanted_book', ench={'sharpness': 1}))
add('table', *tables['s15'], 5, it('book', 7))

# ---------------------------------------------------------------- 铁砧
B = lambda cost=0, **e: it('enchanted_book', ench=e, cost=cost)
S = lambda **k: it('diamond_sword', **k)
P = lambda **k: it('iron_pickaxe', **k)
anvil = [
    (S(), '-', '勇者之剑'), (S(name='勇者之剑'), '-', '勇者之剑'), (S(name='勇者之剑'), '-', ' '), (S(cost=7), '-', 'a'), (S(cost=63), '-', 'a'),
    (it('dirt', 32), '-', '土'), (it('dirt', 64), B(sharpness=1), ''), ('-', S(), ''),
    (P(damage=200), it('iron_ingot', 1), ''), (P(damage=200), it('iron_ingot', 10), ''), (P(damage=20), it('iron_ingot', 10), ''), (P(damage=62), it('iron_ingot', 10), 'x'), (P(damage=250, cost=3), it('iron_ingot', 2, cost=1), ''),
    (P(), it('iron_ingot'), ''), (P(damage=100), it('gold_ingot'), ''), (P(damage=1), it('iron_ingot'), ''), (it('shield', damage=300), it('oak_planks', 3), ''), (it('elytra', damage=400), it('phantom_membrane', 3), ''),
    (P(damage=200), P(damage=220), ''), (P(damage=200), P(damage=10), ''), (P(damage=10), P(damage=240), ''), (P(), P(), ''), (P(damage=200), it('diamond_pickaxe'), ''), (P(damage=100, ench={'efficiency': 3}), P(damage=100, ench={'efficiency': 3, 'unbreaking': 2}), ''),
    (P(ench={'efficiency': 5}), P(ench={'efficiency': 5}), ''), (P(ench={'fortune': 3}), P(ench={'silk_touch': 1}), ''), (P(ench={'fortune': 3}), P(ench={'silk_touch': 1, 'unbreaking': 3}), ''),
    (S(), B(sharpness=5), ''), (S(ench={'sharpness': 5}), B(sharpness=5), ''), (S(ench={'sharpness': 4}), B(sharpness=4), ''), (S(ench={'sharpness': 4}), B(sharpness=3), ''), (S(ench={'sharpness': 1}), B(smite=5), ''),
    (S(), B(efficiency=5), ''), (S(), B(efficiency=5, looting=3), ''), (it('diamond_axe'), B(sharpness=3), ''), (it('diamond_axe'), B(knockback=1), ''), (S(), B(mending=1, unbreaking=3, looting=3, fire_aspect=2, knockback=2, sweeping_edge=3), ''),
    (B(sharpness=3), B(sharpness=3), ''), (B(sharpness=3), B(protection=4), ''), (B(sharpness=3, cost=3), B(smite=3, cost=7), ''), (B(protection=4), S(), ''), (it('book'), B(sharpness=3), ''),
    (S(cost=31), B(sharpness=5), ''), (S(cost=31), B(sharpness=5, cost=15), ''), (S(cost=1), B(sharpness=5, cost=15), '屠龙'), (it('bow'), B(infinity=1), ''), (it('bow', ench={'infinity': 1}), B(mending=1), ''),
    (it('diamond_chestplate', damage=100, ench={'protection': 4}), it('diamond', 2), ''), (it('diamond_boots', ench={'frost_walker': 2}), B(depth_strider=3), ''), (it('carrot_on_a_stick', damage=5), it('carrot_on_a_stick', damage=9), ''),
]
for a in anvil: add('anvil', *a)
books = ['sharpness', 'smite', 'protection', 'fire_protection', 'unbreaking', 'efficiency', 'mending', 'thorns', 'fortune', 'silk_touch', 'looting', 'vanishing_curse', 'power', 'infinity']
MAX = dict(sharpness=5, smite=5, protection=4, fire_protection=4, unbreaking=3, efficiency=5, mending=1, thorns=3, fortune=3, silk_touch=1, looting=3, vanishing_curse=1, power=5, infinity=1)
for i in range(250):
    base = rnd.choice(['diamond_sword', 'iron_pickaxe', 'bow', 'golden_chestplate', 'enchanted_book', 'shears'])
    pick = lambda n: {k: rnd.randint(1, MAX[k]) for k in rnd.sample(books, n)}
    a = it(base, ench=pick(rnd.randint(0 if base != 'enchanted_book' else 1, 2)), damage=0 if base == 'enchanted_book' else rnd.randint(0, 60), cost=rnd.choice([0, 0, 1, 3, 7, 15]))
    second = rnd.choice([base, 'enchanted_book', 'enchanted_book'])
    b = it(second, ench=pick(1), damage=0 if second == 'enchanted_book' else rnd.randint(0, 60), cost=rnd.choice([0, 0, 1, 3]))
    add('anvil', a, b, rnd.choice(['', '', '名字']))

# ---------------------------------------------------------------- 砂轮
E = {'sharpness': 3, 'vanishing_curse': 1}
for a in [(S(ench=E, cost=7, damage=30), '-'), (S(), '-'), ('-', S(ench={'sharpness': 3})), (S(damage=1000), S(damage=1200)), (S(damage=1000, ench=E), S(damage=1200, ench={'binding_curse': 1, 'looting': 2})), (S(damage=3), S(damage=3)),
          (B(sharpness=3), '-'), (B(sharpness=3, vanishing_curse=1), '-'), (B(sharpness=3), B(sharpness=3)), (S(), P()), (it('dirt'), '-'), (it('dirt', 2), '-'), (P(damage=250), P(damage=250)), (S(name='名字', ench={'sharpness': 1}), '-')]:
    add('grind', *a)

# ---------------------------------------------------------------- 打人、挨打、属性
W = [('sharpness', 5), ('smite', 5), ('bane_of_arthropods', 5), ('knockback', 2), ('impaling', 5), ('power', 5), ('punch', 2)]
for e, m in W:
    for l in range(1, m + 1):
        for v in ('zombie', 'skeleton', 'spider', 'pig', 'cow', 'creeper'):
            for how in ('melee', 'arrow'):
                if v in ('cow', 'creeper', 'skeleton') and l != m: continue
                add('hit', it('bow' if e in ('power', 'punch') else 'trident' if e == 'impaling' else 'diamond_sword', ench={e: l}), v, how, 7)
FULL = lambda e, l: [it(f'diamond_{p}', ench={e: l}) for p in ('boots', 'leggings', 'chestplate', 'helmet')]
for src in ('player_attack', 'mob_attack', 'arrow', 'explosion', 'player_explosion', 'fall', 'in_fire', 'on_fire', 'lava', 'hot_floor', 'magic', 'out_of_world', 'sonic_boom', 'starve', 'cactus', 'fireball', 'drown', 'thorns'):
    for e, m in (('protection', 4), ('fire_protection', 4), ('blast_protection', 4), ('projectile_protection', 4)):
        add('armor', src, '', *FULL(e, m))
    add('armor', src, '', it('diamond_boots', ench={'protection': 2, 'feather_falling': 4}), '-', it('iron_chestplate', ench={'blast_protection': 3}), it('diamond_sword', ench={'protection': 4}))
    add('armor', src, '', it('diamond_boots', ench={'frost_walker': 1}), '-', '-', '-')
for e, m, i, s in [('efficiency', 5, 'iron_pickaxe', 'mainhand'), ('aqua_affinity', 1, 'iron_helmet', 'head'), ('respiration', 3, 'iron_helmet', 'head'), ('depth_strider', 3, 'iron_boots', 'feet'), ('swift_sneak', 3, 'iron_leggings', 'legs'),
                   ('blast_protection', 4, 'iron_boots', 'feet'), ('fire_protection', 4, 'iron_boots', 'feet'), ('sweeping_edge', 3, 'iron_sword', 'mainhand')]:
    for l in range(1, m + 1): add('attr', it(i, ench={e: l}), s)
add('attr', it('iron_pickaxe', ench={'efficiency': 3}), 'head')
add('attr', it('iron_helmet', ench={'aqua_affinity': 1}), 'mainhand')
add('costs')

tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\nspawn-monsters=false\nmax-tick-time=-1\nserver-port=25597\n')
open(os.path.join(tmp, 'cases.txt'), 'w', encoding='utf-8').write('\n'.join('\t'.join(c) for c in cases) + '\n')
bare = os.path.join(tmp, 'server-unsigned.jar')
with zipfile.ZipFile(jar) as a, zipfile.ZipFile(bare, 'w') as b:
    for e in a.infolist():
        if re.match(r'META-INF/.*\.(SF|RSA|DSA)$', e.filename): continue
        d = a.read(e)
        if e.filename == 'META-INF/MANIFEST.MF': d = d.split(b'\r\n\r\n')[0] + b'\r\n\r\n'
        b.writestr(e.filename, d)
cp = ':'.join([classes, bare] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])
proc = subprocess.Popen(['java', '-Xmx2G', '--add-opens', 'java.base/java.lang=ALL-UNNAMED', '-Dfile.encoding=UTF-8', '-cp', cp, 'EnchDump', 'cases.txt', 'out.txt'], cwd=tmp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
lines = queue.Queue()
def pump():
    for l in proc.stdout:
        if 'ERR ' in l or 'EnchDump' in l or l.startswith(('java.lang', 'Caused')): print(l.rstrip()[:300])
        lines.put(l.rstrip('\n'))
    lines.put('ENCH EOF')
threading.Thread(target=pump, daemon=True).start()


def wait_for(pat, timeout=300):
    end = time.time() + timeout
    while time.time() < end:
        try:
            l = lines.get(timeout=1)
        except queue.Empty:
            continue
        if re.search(pat, l): return l
        if 'ENCH EOF' in l: raise RuntimeError('服务端退出了')
    raise TimeoutError(pat)


def cmd(c, pat):
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(pat)


wait_for(r'Done \(')
cmd('forceload add -16 -16 100 40', 'orce|arked')
time.sleep(6)
open(os.path.join(tmp, 'go'), 'w').write('')
wait_for('ENCH DONE')

res = open(os.path.join(tmp, 'out.txt'), encoding='utf-8').read().split('\n')
out = os.path.join(root, 'tests', 'fixtures', 'ench19.json')
rows = [c + [r] for c, r in zip(cases, res) if c[0] != 'block']
with open(out, 'w', encoding='utf-8') as f:
    f.write('{"tables": ' + json.dumps({'at': tables, 'blocks': [c[1:] for c in cases if c[0] == 'block']}) + ',\n"rows": [\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in rows) + '\n]}\n')
print('写出', out, len(rows), '条', os.path.getsize(out) // 1024, 'KB', '出错', sum(r[-1] == 'ERR' for r in rows))
