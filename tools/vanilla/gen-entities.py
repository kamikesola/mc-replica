#!/usr/bin/env python3
"""
生物的原版数据（v11）→ src/entity/entities.json

  python3 tools/vanilla/gen-entities.py <服务端本体 jar> <库目录> <items.json 报告>

  1. 大小（宽、高、眼高）、类别：EntityType 的注册代码（javap 读 `sized(w, h)`、`eyeHeight(e)`），
     所有在主世界区块生成时可能放的动物都要（马、兔子、狐狸……我们还没做，但它们会消耗随机数，种类和大小必须对）
  2. 生成规则：SpawnPlacements 的注册代码（放置类型、高度图、规则方法），规则方法里查的是哪个方块标签
  3. 属性（血量、速度……）：开一个原版服务端，召唤每种生物，`attribute … base get` 一个个问
  4. 动物爱吃什么（会跟着拿着它的玩家走）：物品标签 pig_food 等；武器的攻击力、攻击速度：items.json 的 attribute_modifiers
  v11.1：加上我们做了的怪物（僵尸、骷髅、苦力怕、蜘蛛：大小、放置类型、攻击力 / 护甲 / 跟踪距离）和箭的大小
  v27：加上史莱姆（写的是最小的那种，大的按倍数算，见 entity/slime.ts）、女巫、末影人
  v29：加上烈焰人（多亮都能刷：规则 any_light；不怕火：fireImmune）
  v30：加上僵尸猪灵、凋灵骷髅、岩浆怪、恶魂（除了凋灵骷髅都不看亮度，各有各的规则）
  v31：加上猪灵、猪灵蛮兵、疣猪兽、僵尸疣猪兽（猪灵和疣猪兽的规则一样：脚下不是下界疣块，不看亮度）
  v34：加上蠹虫（只从刷怪笼里刷，多亮都行）
  v36：加上潜影贝（只在末地城里）
  v39：加上马、驴、骡、狼、猫、豹猫（骡、猫不会在区块生成时放）
  v40：加上村民、铁傀儡、僵尸村民
"""
import json, os, queue, re, shutil, subprocess, sys, tempfile, threading, time, zipfile

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs, items_report = sys.argv[1], sys.argv[2], sys.argv[3]
z = zipfile.ZipFile(jar)


def javap(cls, verbose=False):
    return subprocess.run(['javap', '-v' if verbose else '-c', '-p', '-cp', jar, cls], capture_output=True, text=True, check=True).stdout


def find(*needles):
    return [n[:-6] for n in z.namelist() if n.endswith('.class') and all(x in z.read(n) for x in needles)]


def static_init(t):
    return t.split('static {};')[1]


# ---------------------------------------------------------------- 1. EntityType
et = next(c for c in find(b'armor_stand', b'polar_bear', b'zombified_piglin') if 'String pig\n' in javap(c))
init = static_init(javap(et))
FIELD = {}   # 混淆的字段名 → 实体名
TYPES = {}
for m in re.finditer(r'// String (\w+)\n((?:(?!// String).)*?)putstatic\s+#\d+\s+// Field (\w+):L' + et + ';', init, re.S):
    name, body, field = m.groups()
    FIELD[field] = name
    info = {}
    pend = []
    for l in body.splitlines():
        f = re.search(r'// float (-?[\d.E-]+)', l) or re.search(r'fconst_(\d)', l)
        if f:
            pend.append(float(f.group(1)))
            continue
        g = re.search(r'getstatic.*Field (\w+)\.(\w+):L\w+;', l)
        if g:
            pend.append(g.group(2))
            continue
        c = re.search(r'Method ' + re.escape(et) + r'\$a\.(\w+):\(([^)]*)\)', l)
        if c:
            meth, sig = c.groups()
            fl = [x for x in pend if isinstance(x, float)]
            if sig.endswith('FF') and len(fl) >= 2:
                info['width'], info['height'] = fl[-2], fl[-1]
            elif sig == 'F' and meth == 'b' and fl:
                info['eyeHeight'] = fl[-1]
            elif sig.startswith('L' + et + '$b;'):
                info['category'] = pend[-1]
            elif sig == '' and meth == 'c':  # fireImmune()
                info['fireImmune'] = True
            elif sig.startswith('[L'):  # immuneTo(Block...)：不怕的方块（狐狸不怕甜浆果丛、北极熊不怕细雪）
                info['immune'] = [p for p in pend if isinstance(p, str)]
            pend = []
    TYPES[name] = info
# 类别：MobCategory 的字段名 → 名字（pig 是 creature，zombie 是 monster）
cat_names = {TYPES['pig']['category']: 'creature', TYPES['zombie']['category']: 'monster'}
# Blocks 的字段 → 方块名（immuneTo 里引用的）
blocks_cls = next(c for c in find(b'sweet_berry_bush', b'powder_snow', b'grass_block') if 'String sweet_berry_bush\n' in javap(c) and 'String grass_block\n' in javap(c))
BLOCK_FIELD = dict((f, n) for n, f in re.findall(r'String (\w+)\n(?:(?!String ).)*?putstatic\s+#\d+\s+// Field (\w+):L', static_init(javap(blocks_cls)), re.S))

# ---------------------------------------------------------------- 2. SpawnPlacements
heightmap_cls = next(c for c in find(b'MOTION_BLOCKING_NO_LEAVES', b'OCEAN_FLOOR_WG') if 'String MOTION_BLOCKING_NO_LEAVES' in javap(c) and '$' in c)
HM = {f: n for n, f in re.findall(r'String (\w+)\n.*?putstatic\s+#\d+\s+// Field (\w+):', static_init(javap(heightmap_cls)), re.S)}
sp = next(c for c in find(heightmap_cls.encode()) if len(z.read(c + '.class')) < 30000 and javap(c).count('Field ' + et + '.') > 40 and 'Method a:(L' + et + ';' in javap(c))
spv = javap(sp, True)
bsm = {int(i): h for i, h in re.findall(r'\n\s+(\d+): #\d+ REF_invokeStatic [^\n]*\n\s+Method arguments:\n\s+#\d+ [^\n]*\n\s+#\d+ REF_\w+ ([^\n]+)', spv[spv.index('BootstrapMethods:'):])}
PLACEMENT = {}
for m in re.finditer(r'Field ' + et + r'\.(\w+):L' + et + r';\n\s+\d+: getstatic\s+#\d+\s+// Field (\w+)\.(\w+):\S+\n\s+\d+: getstatic\s+#\d+\s+// Field ' + re.escape(heightmap_cls) + r'\.(\w+):\S+\n\s+\d+: invokedynamic #\d+,\s+0\s+// InvokeDynamic #(\d+)', static_init(javap(sp))):
    PLACEMENT[FIELD[m.group(1)]] = (m.group(2), m.group(3), HM[m.group(4)], bsm[int(m.group(5))])
# 放置类型：ON_GROUND 是那个匿名类（多一个调整位置的方法），另外三个是 lambda
ptype_cls = PLACEMENT['pig'][0]
pinit = static_init(javap(ptype_cls))
on_ground = re.search(r'new\s+#\d+\s+// class ' + re.escape(ptype_cls) + r'\$1\n(?:.*\n)*?.*putstatic\s+#\d+\s+// Field (\w+):', pinit).group(1)

# 规则方法里查的方块标签：BlockTags 的字段 → 名字
tag_cls = next(c for c in find(b'animals_spawnable_on', b'wolves_spawnable_on') if 'String animals_spawnable_on' in javap(c))
TAG = {f: n for n, f in re.findall(r'String ([\w/]+)\n.*?putstatic\s+#\d+\s+// Field (\w+):', static_init(javap(tag_cls)), re.S)}
biome_tag_cls = next(c for c in find(b'polar_bears_spawn_on_alternate_blocks') if 'String polar_bears_spawn_on_alternate_blocks' in javap(c))
BTAG = {f: n for n, f in re.findall(r'String ([\w/]+)\n.*?putstatic\s+#\d+\s+// Field (\w+):', static_init(javap(biome_tag_cls)), re.S)}


def rule(handle):
    cls, meth = re.match(r'(\w+)\.(\w+):', handle).groups()
    t = javap(cls)
    body = next(x for x in re.split(r'\n(?=  \S[^\n]*\);\n    Code:)', t) if re.search(r'static boolean ' + meth + r'\(' + re.escape(et), x.splitlines()[0]))
    tags = [TAG[f] for f in re.findall(r'Field ' + re.escape(tag_cls) + r'\.(\w+):', body)]
    btags = [BTAG[f] for f in re.findall(r'Field ' + re.escape(biome_tag_cls) + r'\.(\w+):', body)]
    if btags:  # 北极熊：冻洋里看另一个标签，别的群系按普通动物
        return {'kind': 'polar_bear', 'biomeTag': btags[0], 'tag': tags[0]}
    if not tags and 'bipush' not in body and 'iconst_4' in body:  # 海龟：y < 海平面 + 4、下面是沙子
        return {'kind': 'turtle'}
    if len(tags) != 1:  # 炽足兽（下界、在岩浆里）：我们只在主世界放动物
        print(f'{handle}：看不懂的规则，记成 unknown')
        return {'kind': 'unknown'}
    return {'kind': 'tag', 'tag': tags[0]}


# 主世界群系里出现过的 creature
creatures = set()
for n in z.namelist():
    if n.startswith('data/minecraft/worldgen/biome/'):
        for s in json.loads(z.read(n)).get('spawners', {}).get('creature', []):
            creatures.add(s['type'].split(':')[1])
OUT = {}
for name in sorted(creatures):
    t = TYPES[name]
    p = PLACEMENT.get(name)
    if not p:
        print('没有生成规则（不在主世界区块生成里出现）', name)
        continue
    OUT[name] = {
        'width': t['width'], 'height': t['height'], 'eyeHeight': t.get('eyeHeight', round(t['height'] * 0.85, 6)),
        'placement': 'on_ground' if p[1] == on_ground else 'no_restrictions' if p[1] == 'a' else 'other:' + p[1],
        'heightmap': p[2], 'rule': rule(p[3]),
    }
    if t.get('immune'):
        OUT[name]['immune'] = ['minecraft:' + BLOCK_FIELD[f] for f in t['immune']]

# v39：不在区块生成里放的几种动物
ANIMALS = ('pig', 'cow', 'sheep', 'chicken', 'horse', 'donkey', 'mule', 'wolf', 'cat', 'ocelot', 'strider', 'camel', 'llama', 'trader_llama')
# v49：炽足兽在岩浆里放，规矩是它自己的
OUT['strider'].update({'placement': 'in_lava', 'rule': {'kind': 'strider'}, 'fireImmune': True})
PLACEMENT.setdefault('camel', [None, 'a', PLACEMENT['pig'][2], None])  # v50：只跟着沙漠村庄放
for name in ANIMALS:
    if name in OUT: continue
    t, p = TYPES[name], PLACEMENT[name]
    OUT[name] = {
        'width': t['width'], 'height': t['height'], 'eyeHeight': t.get('eyeHeight', round(t['height'] * 0.85, 6)),
        'placement': 'on_ground' if p[1] == on_ground else 'no_restrictions', 'heightmap': p[2], 'rule': {'kind': 'ocelot'} if name == 'ocelot' else {'kind': 'any'} if name == 'camel' else rule(p[3]),
    }
# v11.1：怪物。生成规则都是 Monster.checkMonsterSpawnRules（够暗、不是和平、脚下能站），不看方块标签；只有史莱姆自己一套（v27）
MONSTERS = ('zombie', 'skeleton', 'creeper', 'spider', 'slime', 'witch', 'enderman', 'blaze', 'zombified_piglin', 'wither_skeleton', 'magma_cube', 'ghast', 'piglin', 'piglin_brute', 'hoglin', 'zoglin', 'silverfish', 'shulker', 'zombie_villager', 'wither')
# v40：村里的（铁傀儡能打，要读攻击力）。村民没登记过，原版对没登记的一律说行
FOLK = ('villager', 'iron_golem', 'wandering_trader', 'snow_golem')
for n in FOLK: PLACEMENT.setdefault(n, [None, 'a', PLACEMENT['zombie'][2], None])
# 蛮兵没登记过（只跟着堡垒遗迹放）：原版对没登记的一律说行
PLACEMENT.setdefault('shulker', [None, 'a', PLACEMENT['zombie'][2], None])  # v36：只跟着末地城放
PLACEMENT.setdefault('wither', [None, 'a', PLACEMENT['zombie'][2], None])  # v41：要人叫出来
PLACEMENT.setdefault('piglin_brute', [None, 'a', PLACEMENT['zombie'][2], None])
RULES = {'slime': 'slime', 'blaze': 'any_light', 'zombified_piglin': 'zombified_piglin', 'magma_cube': 'any', 'ghast': 'ghast', 'piglin': 'piglin', 'hoglin': 'piglin', 'piglin_brute': 'any', 'zoglin': 'any_light', 'silverfish': 'any_light', 'shulker': 'any', 'wither': 'any'}
assert len({PLACEMENT[m][3] for m in MONSTERS if m not in RULES}) == 1 and PLACEMENT['blaze'][3] == PLACEMENT['zoglin'][3] != PLACEMENT['zombie'][3], '怪物的生成规则不一样了'
for name in MONSTERS:
    t, p = TYPES[name], PLACEMENT[name]
    OUT[name] = {
        'width': t['width'], 'height': t['height'], 'eyeHeight': t.get('eyeHeight', round(t['height'] * 0.85, 6)),
        'placement': 'on_ground' if p[1] == on_ground else 'no_restrictions' if p[1] == 'a' else 'other:' + p[1], 'heightmap': p[2], 'rule': {'kind': RULES.get(name, 'monster')},
    }
    if t.get('fireImmune'): OUT[name]['fireImmune'] = True
for name in FOLK:
    t, p = TYPES[name], PLACEMENT[name]
    OUT[name] = {'width': t['width'], 'height': t['height'], 'eyeHeight': t.get('eyeHeight', round(t['height'] * 0.85, 6)), 'placement': 'on_ground', 'heightmap': p[2], 'rule': {'kind': 'any'}}
# 箭（骷髅射的）：只要大小
ARROW = {'width': TYPES['arrow']['width'], 'height': TYPES['arrow']['height']}

# ---------------------------------------------------------------- 3. 属性：召唤出来读
tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write('online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\n')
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


def cmd(c, pat):
    while not lines.empty():
        lines.get_nowait()
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(pat)


wait_for(r'Done \(')
cmd('tick freeze', r'(frozen|freeze)')
for name in ANIMALS + MONSTERS + FOLK:
    cmd(f'summon {name} 0 -60 0 {{Tags:["a"],NoAI:1b{",Size:0" if name in ("slime", "magma_cube") else ""}}}', 'Summoned')
    # 召唤出来没走过 tick 的生物，NBT 里的 attributes 是空的，所以一个个问
    OUT[name]['attributes'] = {}
    extra = ('attack_damage', 'armor', 'follow_range', 'attack_knockback', 'knockback_resistance') if name in MONSTERS or name in FOLK or name in ('wolf', 'cat', 'ocelot', 'llama', 'trader_llama') else ()
    for a in ('max_health', 'movement_speed', 'step_height', 'safe_fall_distance', 'jump_strength', 'gravity') + extra:
        v = cmd(f'attribute @e[tag=a,limit=1] minecraft:{a} base get', r'(?:is|为) (-?[\d.E-]+)|has no attribute')
        if v.group(1): OUT[name]['attributes'][a] = float(v.group(1)) # 恶魂没有攻击力
        
    OUT[name]['health'] = float(cmd('data get entity @e[tag=a,limit=1] Health', r'entity data: ([\d.]+)f').group(1))
    # 用 Size 指定大小召唤出来的史莱姆血量不会跟着改（还是 20）；自己刷出来的都是满的
    if name in ('slime', 'magma_cube'): OUT[name]['health'] = OUT[name]['attributes']['max_health']
    cmd('kill @e[tag=a]', r'(Killed|No entity)')
cmd('stop', r'(Stopping|Saving)')
proc.wait(timeout=120)
shutil.rmtree(tmp, ignore_errors=True)

# ---------------------------------------------------------------- 4. 食物标签、武器
def item_tag(t):
    out = []
    for v in json.loads(z.read(f'data/minecraft/tags/item/{t}.json'))['values']:
        out += item_tag(v[11:]) if v.startswith('#') else [v]
    return out


for name in ANIMALS:
    OUT[name]['food'] = item_tag({'donkey': 'horse', 'mule': 'horse', 'trader_llama': 'llama'}.get(name, name) + '_food')
weapons = {}
for item, it in json.load(open(items_report)).items():
    mods = it['components'].get('minecraft:attribute_modifiers', {}).get('modifiers', [])
    m = {x['type'].split(':')[1]: x['amount'] for x in mods if x.get('slot') == 'mainhand' and x['operation'] == 'add_value'}
    if 'attack_damage' in m or 'attack_speed' in m:
        weapons[item] = [m.get('attack_damage', 0.0), m.get('attack_speed', 0.0)]
OUT = {'types': OUT, 'arrow': ARROW, 'weapons': weapons}

path = os.path.join(root, 'src/entity/entities.json')
os.makedirs(os.path.dirname(path), exist_ok=True)
with open(path, 'w') as f:
    json.dump(OUT, f, indent=1)
    f.write('\n')
print(f'写出 {path}：{len(OUT["types"])} 种生物')
print(f'{len(weapons)} 种武器 / 工具有攻击力')
