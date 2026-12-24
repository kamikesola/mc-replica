#!/usr/bin/env python3
"""
锻造台（v33）：让原版服务端的菜单自己算，给 tests/smithing33.test.ts 对照。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,BastionDump,SmithDump}.java
  python3 tools/vanilla/make-smith-fixture.py <服务端本体 jar> <库目录> <类目录>

写出 tests/fixtures/smith33.json：{种类: {名字: {in: 参数, out: 结果}}}，格式见 SmithDump.java。
服务端装上 tests/fixtures/pack33（自己写的几个配方，专门试配方的先后、不要模板的、mod 的纹饰）。
"""
import json, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 33)))
inputs = {}


def add(kind, name, *a):
    a = [str(x) for x in a]
    inputs.setdefault(kind, {})[name] = a
    commands.append(' '.join([kind, name, *a]))


def it(id, count=1, ench=None, damage=0, cost=0, name=None, trim=None):
    """SNBT，不能有空格"""
    c = {}
    if ench: c['minecraft:enchantments'] = {'levels': {'minecraft:' + k: v for k, v in ench.items()}}
    if damage: c['minecraft:damage'] = damage
    if cost: c['minecraft:repair_cost'] = cost
    if name: c['minecraft:custom_name'] = json.dumps({'text': name}, separators=(',', ':'), ensure_ascii=False)
    if trim: c['minecraft:trim'] = {'pattern': trim[0], 'material': trim[1]}
    return json.dumps({'id': id if ':' in id else 'minecraft:' + id, 'count': count, 'components': c}, ensure_ascii=False, separators=(',', ':'))


PATTERNS = 'bolt coast dune eye flow host raiser rib sentry shaper silence snout spire tide vex ward wayfinder wild'.split()
MATERIALS = dict(quartz='quartz', iron='iron_ingot', netherite='netherite_ingot', redstone='redstone', copper='copper_ingot', gold='gold_ingot', emerald='emerald', diamond='diamond', lapis='lapis_lazuli', amethyst='amethyst_shard', resin='resin_brick')
UP = 'netherite_upgrade_smithing_template'
T = lambda p: f'{p}_armor_trim_smithing_template'
KINDS = ['helmet', 'chestplate', 'leggings', 'boots']
ARMOR = [f'{m}_{k}' for m in ('leather', 'chainmail', 'iron', 'golden', 'diamond', 'netherite') for k in KINDS] + ['turtle_helmet']
TOOLS = [f'diamond_{t}' for t in ('sword', 'pickaxe', 'axe', 'shovel', 'hoe')]


def worn(id):
    """用过的、附过魔的、起过名字的……"""
    k = {}
    if rnd.random() < .5: k['damage'] = rnd.randrange(1, 50)
    if rnd.random() < .5: k['ench'] = {e: rnd.randrange(1, 4) for e in rnd.sample(['unbreaking', 'mending', 'protection', 'sharpness'], rnd.randrange(1, 3))}
    if rnd.random() < .3: k['name'] = rnd.choice(['老伙计', 'abc'])
    if rnd.random() < .3: k['cost'] = rnd.choice([1, 3, 7])
    if rnd.random() < .5 and id in ARMOR: k['trim'] = (rnd.choice(PATTERNS), rnd.choice(list(MATERIALS)))
    return it(id, **k)


add('accept', 'all')
n = 0
def smith(*a):
    global n
    add('smith', f's{n}', *a)
    n += 1
for i in TOOLS + [f'diamond_{k}' for k in KINDS]:
    smith(it(UP), it(i), it('netherite_ingot'))
    for _ in range(4): smith(it(UP, rnd.randrange(1, 9)), worn(i), it('netherite_ingot', rnd.randrange(1, 9)))
for p in PATTERNS: smith(it(T(p)), it(rnd.choice(ARMOR)), it(rnd.choice(list(MATERIALS.values()))))
for m in MATERIALS.values(): smith(it(T(rnd.choice(PATTERNS))), it(rnd.choice(ARMOR)), it(m))
for _ in range(150):
    b = worn(rnd.choice(ARMOR))
    t = json.loads(b)['components'].get('minecraft:trim')
    p, m = (t['pattern'], t['material']) if t and rnd.random() < .4 else (rnd.choice(PATTERNS), rnd.choice(list(MATERIALS)))  # 一样的再来一遍：不行
    smith(it(T(p)), b, it(MATERIALS[m], rnd.randrange(1, 4)))
odd = [UP, T('rib'), 'netherite_ingot', 'diamond', 'dirt', 'feather', 'ender_pearl', 'stick', 'bamboo', 'oak_planks', 'iron_sword', 'diamond_sword', 'diamond_hoe', 'iron_chestplate', 'elytra', 'carved_pumpkin', None, None]
for _ in range(250): smith(*[(lambda o: it(o, rnd.randrange(1, 3)) if o else '-')(rnd.choice(odd)) for _ in range(3)])
smith(it(UP), it('diamond_hoe'), it('netherite_ingot'))
smith(it(UP), it('diamond_sword'), it('netherite_ingot'))
smith('-', it('stick', 5), it('oak_planks', 2))
smith('-', it('iron_sword', damage=9), '-')
smith(it('feather'), it('iron_boots'), it('ender_pearl'))
smith(it('feather'), it('iron_boots', trim=('t33:sky', 't33:pearl')), it('ender_pearl'))
smith(it('feather'), it('iron_boots', trim=('t33:sky', 't33:pearl')), it('diamond'))
smith(it('feather'), it('iron_boots'), it('dirt'))  # 配方收，可是没有这种材料

# ---------------------------------------------------------------- 点来点去：0..2 三个格子，3 结果，4..30 背包，31..39 物品栏
bag = [it(UP, 3), it(T('rib'), 2), it('netherite_ingot', 5), it('diamond', 60), it('diamond', 30), it('gold_ingot', 64), it('dirt', 40), it('stick', 7), it('oak_planks', 9), it('feather', 3)]
gear = ['diamond_chestplate', 'iron_boots', 'diamond_sword', 'netherite_helmet', 'elytra', 'iron_sword']
for i in range(40):
    at = {}
    for s in rnd.sample(range(4, 40), rnd.randrange(8, 20)): at[s] = rnd.choice(bag) if rnd.random() < .6 else worn(rnd.choice(gear))
    if i % 2:
        k = rnd.randrange(3)
        at[0] = it([UP, T('eye'), 'feather'][k], rnd.randrange(1, 4))
        at[1] = worn(['diamond_chestplate', 'iron_boots', 'iron_leggings'][k])
        at[2] = it(['netherite_ingot', 'emerald', 'ender_pearl'][k], rnd.randrange(1, 4))
    if i % 8 == 7:  # 背包满的：Shift 点结果放不下
        for s in range(4, 40): at.setdefault(s, it('dirt', 64))
    acts = []
    for _ in range(12):
        r = rnd.random()
        s = 3 if r < .2 else rnd.randrange(3) if r < .5 else rnd.choice(sorted(at)) if r < .85 else rnd.randrange(40)
        acts.append(f'q{s}' if rnd.random() < .45 else f'p{s},{rnd.randrange(2)}')
    add('clicks', f'c{i}', ';'.join(f'{s}={v}' for s, v in sorted(at.items())), ';'.join(acts))

# ---------------------------------------------------------------- 身子往哪转（背包里的人像、第三人称）
for i in range(12):
    yaw, go, steps = rnd.uniform(-400, 400), rnd.uniform(-3.2, 3.2), []
    import math
    for t in range(40):
        yaw += rnd.gauss(0, 12) if i % 3 else rnd.choice([0, 0, 0, 90, -170])
        if rnd.random() < .1: go = rnd.uniform(-3.2, 3.2)
        v = 0 if (t // 10) % 4 == 3 else rnd.choice([.04, .13, .215, .28])
        steps.append(f'{v * math.cos(go):.6f},{v * math.sin(go):.6f},{yaw:.4f},{int(rnd.random() < .15)}')
    add('turn33', f't{i}', round(rnd.uniform(-180, 180), 3), ';'.join(steps))

# ---------------------------------------------------------------- 附魔台（2 格）、铁砧、砂轮（3 格）也这么点一遍
bag = [it('lapis_lazuli', 20), it('lapis_lazuli', 60), it('book', 5), it('dirt', 40), it('diamond', 30), it('stick', 7), it('enchanted_book')]
for kind, size in (('enchanting_table', 2), ('anvil', 3), ('grindstone', 3)):
    for i in range(20):
        at = {}
        for s in rnd.sample(range(size, size + 36), rnd.randrange(6, 18)): at[s] = rnd.choice(bag) if rnd.random() < .6 else worn(rnd.choice(gear))
        if i % 3 == 1: at[0] = worn('diamond_sword')
        if i % 3 == 2: at[0], at[1] = worn('iron_boots'), it('lapis_lazuli', 3) if size == 2 else worn('iron_boots')
        if i % 8 == 7:
            for s in range(size, size + 36): at.setdefault(s, it('dirt', 64))
        if kind == 'anvil':  # 名字框是客户端填的，服务端这里没有：不试改过名的
            for s in at: at[s] = json.dumps({**json.loads(at[s]), 'components': {k: v for k, v in json.loads(at[s])['components'].items() if 'name' not in k}}, ensure_ascii=False, separators=(',', ':'))
        acts = []
        for _ in range(12):
            r = rnd.random()
            s = rnd.randrange(size) if r < .3 else rnd.choice(sorted(at)) if r < .8 else rnd.randrange(size + 36)
            acts.append(f'q{s}' if rnd.random() < .6 else f'p{s},{rnd.randrange(2)}')
        add('moves33', f'{kind}{i}', ';'.join(f'{s}={v}' for s, v in sorted(at.items())), ';'.join(acts), kind)

# 一次出好几个的结果：右键拿不走一半；左键拿走一份；Shift 点一直做到材料用完
for i, acts in enumerate(['p3,1;p3,0;p3,1;p3,0;q3;q3', 'q3;p3,0', 'p3,0;q3;p20,0;p20,1']):
    add('moves33', f'stick{i}', f"1={it('stick', 5)};2={it('oak_planks', 4)};10={it('arrow', 60)}", acts, 'smithing_table')

if __name__ == '__main__':
    rows = run('SmithDump', 0, '', [('tests/fixtures/pack33', 't33')])
    out = {}
    for kind, items in inputs.items():
        got = {r[0]: r[1:] for r in rows.get(kind, [])}
        for name in items: assert name in got, (kind, name)
        out[kind] = {name: {'in': items[name], 'out': got[name]} for name in items}
    path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'smith33.json')
    json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
    print('写出', path, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, 'KB')
