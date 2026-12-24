#!/usr/bin/env python3
"""
堡垒遗迹、拼零件的结构（v32）：让原版服务端跑一遍，给 tests/bastion32.test.ts 对照。

  用法和 make-circuit-fixture.py 一样（同一套 Java 探针，多编译 MonsterDump、PortalDump、FortressDump、NetherDump、PiglinDump、BastionDump）。
  方块只存每个区块的指纹（FNV），对不上时设环境变量 FULL=/tmp/v- 可以把原版的方块全写出来看。
  环境变量 SEED 换场景，OUT 写到别的文件（测试用 F32=<文件> 读它），ONLY 只跑名字这样开头的命令。
"""
import json, os, random
import circuits
from circuits import commands, root, run

rnd = random.Random(int(os.environ.get('SEED', 20270101)))
inputs = {}
def add(kind, name, *args):
    inputs.setdefault(kind, {})[str(name)] = [str(a) for a in args] # 种子有 64 位，写成字符串
    commands.append(' '.join([kind, str(name), *map(str, args)]))
def seed(): return rnd.choice([rnd.randrange(-2**63, 2**63), rnd.randrange(-10**6, 10**6)])

B = 'bastion_remnant'
for i in range(int(os.environ.get('LAYOUTS', 40))): add('lay', f'l{i}', B, seed(), rnd.randrange(-40000, 40000), rnd.randrange(-40000, 40000))
for i in range(int(os.environ.get('BLOCKS', 6))): add('fill', f'b{i}', B, seed(), rnd.randrange(-3, 4), rnd.randrange(-3, 4), rnd.randrange(1000), 'auto')
add('turn', 'all')
# 乱七八糟的零件：接口的先后、从指定的接口开始、模板自己带的水、各种处理器（tests/fixtures/pack32，随机造的）
for k, T in (('m', 't32:mess'), ('n', 't32:named')):
    for i in range(int(os.environ.get('LAYOUTS', 12))): add('lay', f'{k}{i}', T, seed(), rnd.randrange(-40000, 40000), rnd.randrange(-40000, 40000))
    for i in range(4): add('fill', f'{k}{i}', T, seed(), rnd.randrange(-3, 4), rnd.randrange(-3, 4), rnd.randrange(1000), 'auto', 'wet' if i % 2 else 'calm')
# 我们自己画的哨站（data/demo/structure/outpost）：原版装上同一个数据包，拼出来、放下去应该一样
O = 'demo:outpost'
for i in range(int(os.environ.get('LAYOUTS', 40))): add('lay', f'o{i}', O, seed(), rnd.randrange(-40000, 40000), rnd.randrange(-40000, 40000))
for i in range(int(os.environ.get('BLOCKS', 6))): add('fill', f'p{i}', O, seed(), rnd.randrange(-3, 4), rnd.randrange(-3, 4), rnd.randrange(1000), 'auto', *(['wet'] if i % 2 else []))
for t in ('bastion_bridge', 'bastion_hoglin_stable', 'bastion_other', 'bastion_treasure'):
    for i in range(25): add('loot', f'{t}{i}', t, seed() or 1)

if __name__ == '__main__':
    if os.environ.get('ONLY'): commands[:] = [c for c in commands if any(c.startswith(o) for o in os.environ['ONLY'].split(','))]
    rows = run('BastionDump', 160, f"level-seed={os.environ.get('WORLD', '20261229')}\ngenerate-structures=true\n", [('data', 'demo'), ('tests/fixtures/pack32', 't32')])
    out = {}
    for kind, items in inputs.items():
        got = {r[0]: r[1:] for r in rows.get(kind, [])}
        if not os.environ.get('ONLY'):
            for name in items: assert name in got, (kind, name)
        out[kind] = {name: {'in': items[name], 'out': got[name]} for name in items if name in got}
    path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'bastion32.json')
    json.dump(out, open(path, 'w'), ensure_ascii=False, indent=0)
    print('写出', path, {k: len(v) for k, v in out.items()}, os.path.getsize(path) // 1024, 'KB')
