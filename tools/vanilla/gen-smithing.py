#!/usr/bin/env python3
"""
锻造台的配方、盔甲纹饰的样式和材料（v33）：jar 里的 data/minecraft/{recipe,trim_pattern,trim_material,tags/item} → src/items/smithing.json。

  python3 tools/vanilla/gen-smithing.py <服务端本体 jar>

按原版读的顺序排（先比路径再比命名空间）：几个配方都对得上时用最前面那个。
"""
import json, os, sys, zipfile

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
jar = zipfile.ZipFile(sys.argv[1])
read = lambda p: json.loads(jar.read('data/minecraft/' + p))
ls = lambda d: sorted(n[len('data/minecraft/' + d):-5] for n in jar.namelist() if n.startswith('data/minecraft/' + d) and n.endswith('.json'))
tags = {}


def tag(t):
    out = []
    for v in read(f'tags/item/{t}.json')['values']:
        out += tag(v[len('#minecraft:'):]) if v.startswith('#') else [v]
    return out


recipes = {}
for n in ls('recipe/'):
    j = read(f'recipe/{n}.json')
    t = j['type'].replace('minecraft:smithing_', '')
    if t not in ('transform', 'trim'): continue
    r = {'type': t}
    for k in ('template', 'base', 'addition'):
        if k not in j: continue
        r[k] = j[k]
        for s in j[k] if isinstance(j[k], list) else [j[k]]:
            if s.startswith('#'): tags[s[1:]] = tag(s[len('#minecraft:'):])
    if t == 'transform': r['result'] = j['result']
    recipes['minecraft:' + n] = r
patterns = {'minecraft:' + n: {k: v for k, v in read(f'trim_pattern/{n}.json').items() if k in ('asset_id', 'template_item', 'decal')} for n in ls('trim_pattern/')}
materials = {}
for n in ls('trim_material/'):
    j = read(f'trim_material/{n}.json')
    materials['minecraft:' + n] = {'asset_name': j['asset_name'], 'ingredient': j['ingredient'], 'description': {'color': j['description']['color']}, **({'override_armor_assets': j['override_armor_assets']} if j.get('override_armor_assets') else {})}
row = lambda d: '{\n' + ',\n'.join(f'{json.dumps(k)}:{json.dumps(v, separators=(",", ":"))}' for k, v in d.items()) + '\n}'
out = os.path.join(root, 'src', 'items', 'smithing.json')
open(out, 'w').write('{\n"recipes":' + row(recipes) + ',\n"patterns":' + row(patterns) + ',\n"materials":' + row(materials) + ',\n"itemTags":' + row(tags) + '\n}\n')
print('写出', out, len(recipes), '个配方', len(patterns), '种样式', len(materials), '种材料')
