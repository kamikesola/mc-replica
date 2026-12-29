#!/usr/bin/env python3
"""
村民会挂出来的买卖（v40）→ src/village/trades.json

用法：python3 tools/vanilla/gen-trades.py tests/fixtures/village40.json src/village/trades.json
输入是 make-village-fixture.py 里的 trades 那一段（VillageDump 把 VillagerTrades.TRADES 一条一条读出来的）。

每一条的写法（种类跟着参数走，见 src/village/trades.ts）：
  ["buy", 东西, 几个, 最多几次, 经验, 涨价系数]            村民收：换 1 个绿宝石
  ["sell", 东西, 几个, 几个绿宝石, 最多几次, 经验, 涨价系数]  村民卖
  ["swap", 要的东西, 几个, 几个绿宝石, 给的东西, 几个, 最多几次, 经验, 涨价系数]
  ["enchanted", 东西, 起价, 最多几次, 经验, 涨价系数]      带附魔的
  ["book", 经验]                                        随便一种附魔书
  ["dyed", 东西, 几个绿宝石, 最多几次, 经验]               染过的皮甲
  ["arrows", 要的箭, 几支, 给的箭, 几支, 几个绿宝石, 最多几次, 经验]
  ["stew", 效果, 多久, 经验, 涨价系数]                    迷之炖菜
  ["boat", {村民的种类: 船}, 几个, 最多几次, 经验]          收的船看村民是哪里人
  ["map", 几个绿宝石, 去哪, 最多几次, 经验]                 探险家地图
"""
import json, re, sys

rows = {}
text = json.load(open(sys.argv[1]))['trades']['all']['out'][0].replace('\\n', '\n').strip()
num = lambda s: float(s) if '.' in s else int(s)
mc = lambda s: 'minecraft:' + s
stack = lambda s: (mc(s.split()[1]), int(s.split()[0]))
for line in text.split('\n'):
    who, level, kind, *rest = line.split('|')
    if who == 'wandering_trader':
        continue
    f = dict(p.split('=', 1) for p in rest)
    n = lambda k: num(f[k])
    if kind == 'b':
        item, count = stack(f['a'])
        out = ['buy', item, count, n('b'), n('c'), n('e')] if f['d'] == '1' else sys.exit(line)
    elif kind == 'i':
        item, count = stack(f['a'])
        out = ['sell', item, count, n('b'), n('c'), n('d'), n('e')]
    elif kind == 'h':
        a, an = stack(f['a']); b, bn = stack(f['c'])
        out = ['swap', a, an, n('b'), b, bn, n('d'), n('e'), n('f')]
    elif kind == 'e':
        out = ['enchanted', stack(f['a'])[0], n('b'), n('c'), n('d'), n('e')]
    elif kind == 'd':
        out = ['book', n('a')]
    elif kind == 'a':
        out = ['dyed', mc(f['a']), n('b'), n('c'), n('d')]
    elif kind == 'k':
        out = ['arrows', mc(f['f']), n('g'), stack(f['a'])[0], n('b'), n('c'), n('d'), n('e')]
    elif kind == 'j':
        e = re.search(r'mob_effect / (\w+)\].*duration=(\d+)', f['a'])
        out = ['stew', mc(e[1]), int(e[2]), n('b'), n('c')]
    elif kind == 'c':
        out = ['boat', {k: mc(v) for k, v in (p.split(':') for p in f['a'].split())}, n('b'), n('c'), n('d')]
    elif kind == 'l':
        out = ['map', n('a'), re.search(r'filled_map\.(\w+)', line)[1], n('e'), n('f')]
    else:
        sys.exit('没见过的：' + line)
    levels = rows.setdefault(mc(who), [[] for _ in range(5)])
    levels[int(level) - 1].append(out)
with open(sys.argv[2], 'w') as o:
    o.write('{\n' + ',\n'.join(f'{json.dumps(k)}: ' + json.dumps(v, separators=(',', ':')) for k, v in sorted(rows.items())) + '\n}\n')
print(len(rows), '种职业', sum(len(l) for v in rows.values() for l in v), '条')
