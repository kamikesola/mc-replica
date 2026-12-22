#!/usr/bin/env python3
"""
附魔（v19）：从数据报告和原版 jar 生成 src/items/enchantments.json。

  python3 tools/vanilla/gen-enchantments.py <generated/reports/items.json> <1.21.4 的 jar>

  enchantments  42 种附魔，data/minecraft/enchantment/*.json 原来的格式（去掉声音、粒子和我们用不上的效果），标签展开
  table         附魔台能出的（#in_enchanting_table），顺序和原版一样——加权随机按这个顺序数，换了顺序结果就不一样
  order         说明文字里的顺序（#tooltip_order）
  itemTags      #enchantable/* 这些标签有哪些物品
  value         物品的“附魔能力”（minecraft:enchantable 组件：金 22 / 25，书 1……），没有的上不了附魔台
  repair        铁砧上能用什么材料修（minecraft:repairable 组件）
  entityTags    亡灵、节肢这些生物标签
  transmitter   书架和附魔台中间能隔着的方块（#enchantment_power_transmitter）
"""
import json, os, sys, zipfile

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
items = json.load(open(sys.argv[1]))
jar = zipfile.ZipFile(sys.argv[2])
P = 'data/minecraft/'


def tag(kind, name):
    out = []
    for v in json.loads(jar.read(f'{P}tags/{kind}/{name.replace("minecraft:", "")}.json'))['values']:
        v = v if isinstance(v, str) else v['id']
        for x in tag(kind, v[1:]) if v.startswith('#') else [v]:
            if x not in out: out.append(x)
    return out


KEEP = ['damage', 'knockback', 'damage_protection', 'damage_immunity', 'item_damage', 'attributes', 'post_attack', 'ammo_use', 'projectile_spawned',
        'block_experience', 'repair_with_xp', 'prevent_equipment_drop', 'prevent_armor_change']
used, enchants = set(), {}
for n in sorted(jar.namelist()):
    if not n.startswith(P + 'enchantment/') or not n.endswith('.json'): continue
    d = json.loads(jar.read(n))
    id = 'minecraft:' + n.split('/')[-1][:-5]
    e = {k: d[k] for k in ('supported_items', 'primary_items', 'weight', 'max_level', 'min_cost', 'max_cost', 'anvil_cost', 'slots') if k in d}
    for k in ('supported_items', 'primary_items'):
        if k in e: used.add(e[k][1:])
    if 'exclusive_set' in d: e['exclusive_set'] = tag('enchantment', d['exclusive_set'][1:]) if d['exclusive_set'].startswith('#') else [d['exclusive_set']]
    fx = {'minecraft:' + k: d['effects']['minecraft:' + k] for k in KEEP if 'minecraft:' + k in d.get('effects', {})}
    # 召唤闪电、风爆这些还没做
    if 'minecraft:post_attack' in fx and id in ('minecraft:channeling', 'minecraft:wind_burst'): del fx['minecraft:post_attack']
    if fx: e['effects'] = fx
    enchants[id] = e
ENT = sorted({x[1:] for x in __import__('re').findall(r'"type": "(#minecraft:[a-z_]+)"', json.dumps(enchants))})
out = {
    'enchantments': enchants,
    'table': tag('enchantment', 'in_enchanting_table'),
    'curse': tag('enchantment', 'curse'),
    'order': tag('enchantment', 'tooltip_order'),
    'itemTags': {t: tag('item', t) for t in sorted(used | {'minecraft:enchantable/armor'})},
    'value': {k: v['components']['minecraft:enchantable']['value'] for k, v in items.items() if 'minecraft:enchantable' in v['components']},
    'repair': {k: (lambda r: tag('item', r[1:]) if r.startswith('#') else [r])(v['components']['minecraft:repairable']['items']) for k, v in items.items() if 'minecraft:repairable' in v['components']},
    'entityTags': {t: tag('entity_type', t) for t in ENT},
    'transmitter': tag('block', 'enchantment_power_transmitter'),
}
p = os.path.join(root, 'src/items/enchantments.json')
open(p, 'w').write('{\n' + ',\n'.join(f'"{k}": ' + json.dumps(v, separators=(',', ':')) for k, v in out.items()) + '\n}\n')
print(len(enchants), '种附魔', len(out['value']), '种物品能上附魔台', len(out['repair']), '种能修', os.path.getsize(p) // 1024, 'KB', ENT, out['transmitter'])
