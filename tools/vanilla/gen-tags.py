#!/usr/bin/env python3
"""从原版 jar 解出来的 data/minecraft/tags/block/*.json 展开全部方块标签，写成 src/terrain/worldgen/feature/blockTags.json。
用法：python3 tools/vanilla/gen-tags.py <解包后的 jar 目录>"""
import json, os, sys
root = os.path.join(sys.argv[1], 'data/minecraft/tags/block')
# v32 起全都要：mod 写的处理器（tag_match、protected_blocks）可以用任何一个
NEEDED = sorted(os.path.relpath(os.path.join(d, f), root)[:-5].replace(os.sep, '/') for d, _, fs in os.walk(root) for f in fs if f.endswith('.json'))
cache = {}
def expand(tag):
    if tag in cache: return cache[tag]
    j = json.load(open(os.path.join(root, tag + '.json')))
    out = []
    for v in j['values']:
        v = v if isinstance(v, str) else v['id']
        if v.startswith('#'):
            out += [x for x in expand(v[1:].replace('minecraft:', '')) if x not in out]
        else:
            n = v.replace('minecraft:', '')
            if n not in out: out.append(n)
    cache[tag] = out
    return out
res = {}
for t in NEEDED: res[t] = expand(t)
json.dump(res, open('src/terrain/worldgen/feature/blockTags.json', 'w'), separators=(',', ':'))
print(len(res), 'tags', sum(len(v) for v in res.values()), 'entries')
