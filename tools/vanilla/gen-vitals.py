#!/usr/bin/env python3
"""
生命值、饥饿、伤害用到的原版数据（v10.4）→ src/player/vitals.json

  python3 tools/vanilla/gen-vitals.py <服务端本体 jar> <items.json 报告>

本体 jar 同 gen-smelting.py；items.json 是 `net.minecraft.data.Main --reports` 生成的物品报告（见 README §5）。

导出三样东西：
  1. 食物：40 种食物的饥饿值、饱和度、吃多久、总能吃吗、吃完给什么效果、剩下什么（碗、玻璃瓶）——来自 items.json
  2. 伤害类型：消耗度、标签（火、摔落、无视无敌……）——来自 jar 里的 data/minecraft/damage_type 和 tags
  3. 常数：饥饿的阈值和间隔、各种动作的消耗度、药水效果的间隔和颜色——从字节码里读（javap），
     每个数都在固定的位置上找，找不到就报错，不会悄悄用错的数
"""
import json, os, re, subprocess, sys, zipfile

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, items_report = sys.argv[1], sys.argv[2]
z = zipfile.ZipFile(jar)


def javap(cls):
    return subprocess.run(['javap', '-c', '-p', '-cp', jar, cls], capture_output=True, text=True, check=True).stdout


def methods(text):
    return re.split(r'\n(?=  \S[^\n]*\);\n    Code:)', text)


def classes_with(*needles):
    return [n[:-6] for n in z.namelist() if n.endswith('.class') and all(x in z.read(n) for x in needles)]


def consts(code):
    """一段字节码里按顺序出现的数字常数（bipush / sipush / ldc float / iconst / fconst）"""
    out = []
    for l in code.splitlines():
        m = re.search(r'(?:bipush|sipush)\s+(-?\d+)', l) or re.search(r'// (?:float|int|double) (-?[\d.E-]+)', l) or re.search(r'[if]const_(m?\d)', l)
        if m:
            v = m.group(1).replace('m', '-')
            out.append(float(v) if '.' in v or 'E' in v else int(v))
    return out


def expect(name, got, want):
    if got != want:
        raise SystemExit(f'{name}：字节码的样子变了，期望 {want}，实际 {got}')


# ---------------------------------------------------------------- 1. FoodData（字段 foodExhaustionLevel 只在它的 NBT 里出现）
food_cls, = classes_with(b'foodExhaustionLevel', b'foodTickTimer')
fm = methods(javap(food_cls))
ctor = next(m for m in fm if re.match(rf'\s*public {food_cls}\(\);', m))
expect('FoodData 构造', consts(ctor)[:2], [20, 5.0])
# tick(ServerPlayer)：唯一一个出现 bipush 80 的方法
tick = next(m for m in fm if 'bipush        80' in m)
c = consts(tick)
# 期望的顺序：消耗度 > 4 → 减 4，饱和度 > 0 → 减 1 | 饱和度 > 0、饥饿值 ≥ 20、每 10 tick、最多 6 | ≥ 18、每 80 tick、6 | 饿：每 80 tick、简单停在 10
want = [4.0, 4.0, 0, 1, 0, 1, 0, 0, 20, 1, 10, 6.0, 6.0, 0, 18, 1, 80, 1, 6.0, 0, 1, 80, 10.0, 1, 1, 0, 0]
expect('FoodData.tick', c, want)
add_exh = next(m for m in fm if re.match(r'\s*public void a\(float\);', m))
cap = [v for v in consts(add_exh) if v == 40.0]
expect('FoodData.addExhaustion 上限', cap, [40.0])
FOOD = {
    'maxFood': 20, 'startSaturation': 5.0, 'exhaustionPerPoint': 4.0,
    'saturatedRegenFood': 20, 'saturatedRegenInterval': 10, 'saturatedRegenMax': 6.0,
    'regenFood': 18, 'regenInterval': 80, 'regenExhaustion': 6.0,
    'starveInterval': 80, 'starveEasyFloor': 10.0, 'exhaustionCap': 40.0,
}

# ---------------------------------------------------------------- 2. 玩家动作的消耗度
# ServerPlayer：继承 Player、有 checkMovementStatistics（6 个 sqrt*100 再 round 的分支）
sp = javap('are')
expect('ServerPlayer', bool(re.search(r'class are extends coy', sp)), True)
move = next(m for m in methods(sp) if m.lstrip().startswith('public void b(double, double, double);'))
mult = []
for l in move.splitlines():
    if re.search(r'Method G:\(F\)V', l):
        mult.append(None)
for seg in re.split(r'Method G:\(F\)V', move)[:-1]:
    tail = seg.splitlines()[-12:]
    ks = [x for x in consts('\n'.join(tail)) if isinstance(x, float) or x in (0,)]
    mult.append(ks)
mult = [m for m in mult if m is not None]
# 6 个分支：游泳、眼睛在水下、在水里、（爬梯子不扣）、疾跑、潜行、走
per_m = [ks[-2] if len(ks) >= 2 else ks[-1] for ks in mult]
expect('ServerPlayer.checkMovementStatistics', per_m, [0.01, 0.01, 0.01, 0.1, 0, 0])
jump = next(m for m in methods(sp) if re.match(r'\s*public void s\(\);', m))
expect('ServerPlayer.jumpFromGround', [v for v in consts(jump) if isinstance(v, float)], [0.2, 0.05])
EXHAUSTION = {'swim': 0.01, 'sprint': 0.1, 'crouch': 0.0, 'walk': 0.0, 'jump': 0.05, 'sprintJump': 0.2}
djn = javap('djn')
destroy = next(m for m in methods(djn) if '(dgj, coy, ji, dwy, dua, cwq)' in m.splitlines()[0])
expect('Block.playerDestroy', [v for v in consts(destroy) if isinstance(v, float)], [0.005])
EXHAUSTION['mine'] = 0.005

# ---------------------------------------------------------------- 3. 药水效果：名字、颜色、好坏、间隔
reg, = [c for c in classes_with(b'regeneration', b'absorption', b'darkness') if 'String regeneration' in javap(c) and 'String wither' in javap(c)]
init = javap(reg).split('static {};')[1]
EFFECTS = {}
for m in re.finditer(r'// String (\w+)\n\s+\d+: new\s+#\d+\s+// class (\w+)\n(?:.*\n){0,4}?.*getstatic.*Field \w+\.(\w+):L\w+;\n.*// int (\d+)', init):
    name, cls, cat, color = m.groups()
    EFFECTS[name] = {'color': '#%06x' % int(color), 'cls': cls}
if 'regeneration' not in EFFECTS or 'wither' not in EFFECTS:
    raise SystemExit('MobEffects 的注册表没解析出来')
# 好坏：同一个枚举（BENEFICIAL / HARMFUL / NEUTRAL）三个值，用“生命恢复是好的、中毒是坏的”定下来
cats = {}
for m in re.finditer(r'// String (\w+)\n\s+\d+: new\s+#\d+\s+// class \w+\n(?:.*\n){0,4}?.*getstatic.*Field \w+\.(\w+):L\w+;', init):
    cats[m.group(1)] = m.group(2)
good, bad = cats['regeneration'], cats['poison']
for k, e in EFFECTS.items():
    e['kind'] = 'good' if cats[k] == good else 'bad' if cats[k] == bad else 'neutral'
# 间隔：shouldApplyEffectTickThisTick(int duration, int amplifier) 里 “bipush N; iload_2; ishr”
for k in ('regeneration', 'poison', 'wither'):
    t = javap(EFFECTS[k]['cls'])
    m = re.search(r'bipush\s+(\d+)\n\s+\d+: iload_2\n\s+\d+: ishr', t)
    if not m:
        raise SystemExit(f'{k} 的间隔没找到')
    EFFECTS[k]['interval'] = int(m.group(1))
expect('效果间隔', [EFFECTS[k]['interval'] for k in ('regeneration', 'poison', 'wither')], [50, 25, 40])
hunger = javap(EFFECTS['hunger']['cls'])
expect('饥饿效果', [v for v in consts(hunger) if isinstance(v, float)][:1], [0.005])
for e in EFFECTS.values():
    del e['cls']

# ---------------------------------------------------------------- 4. 伤害类型
DAMAGE = {}
for n in sorted(z.namelist()):
    m = re.match(r'data/minecraft/damage_type/(\w+)\.json$', n)
    if m:
        d = json.loads(z.read(n))
        DAMAGE[m.group(1)] = {'exhaustion': d['exhaustion'], 'message': d['message_id'], 'tags': []}
        # v11.1：随难度变不变（怪物打人、箭：只在“不是玩家的活物”造成时变；爆炸：总是变）
        if d.get('scaling', 'when_caused_by_living_non_player') != 'never':
            DAMAGE[m.group(1)]['scaling'] = d.get('scaling', 'when_caused_by_living_non_player')
for n in sorted(z.namelist()):
    m = re.match(r'data/minecraft/tags/damage_type/(\w+)\.json$', n)
    if m and m.group(1) in ('is_fire', 'is_fall', 'is_drowning', 'bypasses_invulnerability', 'bypasses_cooldown', 'bypasses_effects', 'bypasses_resistance', 'bypasses_armor', 'no_knockback', 'is_explosion', 'is_projectile',
                              'bypasses_enchantments', 'burn_from_stepping'):  # v19
        for v in json.loads(z.read(n))['values']:
            if not v.startswith('#'):
                DAMAGE[v.split(':')[1]]['tags'].append(m.group(1))

# ---------------------------------------------------------------- 5. 食物（items.json）
FOODS = {}
for name, it in json.load(open(items_report)).items():
    c = it['components']
    # v11：牛奶桶不是食物（没有 food 组件），但也是“按住右键喝”的，喝完清掉所有效果
    if 'minecraft:food' not in c and name != 'minecraft:milk_bucket':
        continue
    f = c.get('minecraft:food', {'nutrition': 0, 'saturation': 0.0, 'can_always_eat': True})
    cons = c.get('minecraft:consumable', {})
    e = {'nutrition': f['nutrition'], 'saturation': f['saturation'], 'ticks': round(cons.get('consume_seconds', 1.6) * 20)}
    if f.get('can_always_eat'):
        e['canAlwaysEat'] = True
    if cons.get('animation') == 'drink':
        e['drink'] = True
    for oe in cons.get('on_consume_effects', []):
        t = oe['type'].split(':')[1]
        if t == 'apply_effects':
            e.setdefault('effects', []).extend([x['id'].split(':')[1], x.get('amplifier', 0), x['duration'], oe.get('probability', 1.0)] for x in oe['effects'])
        elif t == 'remove_effects':
            e['removeEffects'] = [x.split(':')[1] for x in ([oe['effects']] if isinstance(oe['effects'], str) else oe['effects'])]
        elif t == 'teleport_randomly':
            e['teleport'] = oe.get('diameter', 16.0)
        elif t == 'clear_all_effects':
            e['clearEffects'] = True
    if 'minecraft:use_remainder' in c:
        e['remainder'] = c['minecraft:use_remainder']['id']
    FOODS[name] = e

out = {'food': FOOD, 'exhaustion': EXHAUSTION, 'effects': EFFECTS, 'damage': DAMAGE, 'foods': FOODS}
path = os.path.join(root, 'src/player/vitals.json')
with open(path, 'w') as f:
    json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    f.write('\n')
print(f'写出 {path}：{len(FOODS)} 种食物、{len(DAMAGE)} 种伤害、{len(EFFECTS)} 种效果')
