#!/usr/bin/env python3
"""
声音（v37）：让原版服务端跑一遍。

  javac -proc:none -cp <jar 和库> -d <类目录> tools/vanilla/{WeatherDump,…,CityDump,SoundDump}.java
  python3 tools/vanilla/make-sound-fixture.py <服务端本体 jar> <库目录> <类目录>

写出两个文件：
  src/sound/vanilla.json         每种方块、门、生物用哪些声音，多大声（只有名字和数，没有声音文件）
  tests/fixtures/sound37.json    走路、落地、下水的时候第几 tick 响、响什么，给 tests/sound37.test.ts 对照

SEED 换一批（只写 fixture，写到 OUT）。
"""
import json, os, random, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from circuits import commands, root, run

seed = int(os.environ.get('SEED', 37))
rnd = random.Random(seed)
types = json.load(open(os.path.join(root, 'src', 'entity', 'entities.json')))['types']
KINDS = [k for k in types if not k.startswith('minecart')] if isinstance(types, dict) else types

commands.append('tables')
for k in KINDS: commands.append(f'mob {k}')

Y = -50
FLOORS = {
    'stone': ['stone'], 'mix': ['stone', 'oak_planks', 'gravel', 'sand', 'white_wool', 'grass_block', 'glass', 'gold_block', 'soul_sand', 'netherrack'],
    'fence': ['oak_fence', 'cobblestone_wall', 'oak_slab', 'dirt_path', 'farmland'], 'odd': ['honey_block', 'hay_block', 'white_bed', 'chest', 'copper_grate', 'moss_block', 'deepslate', 'amethyst_cluster', 'slime_block'],
}
CARPETS = ['white_carpet', 'snow[layers=1]', 'snow[layers=3]', 'moss_carpet', 'pink_petals', 'rail', 'short_grass', 'nether_sprouts', 'lily_pad']


def walk(name, who, floor, top=None, sneak=0, water=0, speed=0.2, jump=0.0, ladder=False, n=120):
    cells = []
    for x in range(-2, 14):
        for z in range(-2, 14):
            cells.append(f'{x},{Y - 1},{z},{rnd.choice(FLOORS[floor])}')
            if water:
                for k in range(water): cells.append(f'{x},{Y + k},{z},water')
            elif top and rnd.random() < top[1]: cells.append(f'{x},{Y},{z},{rnd.choice(top[0])}')
    if ladder:
        cells = [f'{x},{y},8,stone' for x in range(4, 9) for y in range(Y - 1, Y + 14)] + [f'{x},{y},7,ladder[facing=north]' for x in range(4, 9) for y in range(Y, Y + 14)]
    if water:  # 四周围起来，水不会流走
        cells += [f'{a},{Y + k},{b},glass' for k in range(water) for i in range(-3, 15) for a, b in ((-3, i), (14, i), (i, -3), (i, 14))]
    x = z = 6.5
    vy = 0.0
    moves = []
    dx = dz = 0.0
    for t in range(n):
        if t % 15 == 0:
            import math
            a = rnd.uniform(0, math.tau)
            k = rnd.choice([0, 1, 1, 1.4]) * speed
            dx, dz = math.cos(a) * k, math.sin(a) * k
            if not 0 < x + dx * 15 < 12: dx = -dx
            if not 0 < z + dz * 15 < 12: dz = -dz
        x += dx; z += dz
        if ladder:
            moves.append(f'{rnd.uniform(-.05, .05):.3f},{0.118 if t % 60 < 45 else -0.15},0')
            continue
        if jump and rnd.random() < jump: vy = rnd.choice([0.42, 0.42, 0.9, 1.3])
        moves.append(f'{dx:.4f},{vy:.4f},{dz:.4f}')
        vy = max((vy - 0.08) * 0.98, -3) if vy > -0.0785 or jump else -0.0784
        if water and not jump: vy = rnd.choice([-0.05, 0, 0.05, 0.1])
    at = '6.5,%d,7.4' % Y if ladder else f'6.5,{Y + rnd.choice([0, 0, 3]) + (4 if water and jump else 0)},6.5'
    commands.append(f"walk {name} {who} {';'.join(cells)} {at} {sneak} {';'.join(moves)}")
    inputs[name] = [who, ';'.join(cells), at, str(sneak), ';'.join(moves)]


inputs = {}
for who in ('zombie', 'player'):
    w = who[0]
    walk(w + '_stone', who, 'stone')
    walk(w + '_mix', who, 'mix', speed=0.28)
    walk(w + '_fence', who, 'fence', jump=0.03)
    walk(w + '_odd', who, 'odd', jump=0.03)
    walk(w + '_carpet', who, 'mix', top=(CARPETS, 0.8))
    walk(w + '_jump', who, 'mix', jump=0.08, top=(CARPETS, 0.3), n=200)
    walk(w + '_wade', who, 'mix', water=1, speed=0.12)
    walk(w + '_swim', who, 'mix', water=4, speed=0.15)
    walk(w + '_dive', who, 'stone', water=3, jump=0.06, n=200)
    walk(w + '_ladder', who, 'stone', ladder=True)
    walk(w + '_sneak', who, 'mix', sneak=1, speed=0.06, jump=0.02)

if __name__ == '__main__':
    rows = run('SoundDump', 160)
    out = {name: {'in': i, 'out': None} for name, i in inputs.items()}
    for n, o in rows['walk']: out[n]['out'] = o
    miss = [n for n in out if out[n]['out'] is None]
    if miss: print('没有结果', miss)
    path = os.environ.get('OUT') or os.path.join(root, 'tests', 'fixtures', 'sound37.json')
    json.dump({'walk': out}, open(path, 'w'), ensure_ascii=False, indent=0)
    print('写出', path, os.path.getsize(path) // 1024, 'KB')
    if 'OUT' in os.environ: sys.exit()

    # 表：SoundType 起个名字（一般就是破坏的声音里那个词），石头是默认的，不写
    kinds, blocks, odd = {}, {}, []
    for name, types in rows['block']:
        t = types.split(';')
        if len(t) > 1: odd.append(name)
        v, p, *ev = t[0].split(',')
        key = tuple([float(v), float(p), *ev])
        if key not in kinds:
            base = ev[0].split('.')[1] if '.' in ev[0] else 'none'
            n, i = base, 2
            while n in kinds.values(): n = f'{base}{i}'; i += 1
            kinds[key] = n
        blocks.setdefault(kinds[key], []).append(name)
    if odd: print('不同状态声音不一样的', odd)
    table = {n: list(k) for k, n in kinds.items()}
    first = max(blocks, key=lambda n: len(blocks[n]))
    sets, uses = {}, {}
    for name, sid, ev, gate in rows['set']:
        cc, co, tc, to, poff, pon, boff, bon = ev.split(',')
        sets[sid] = {'door': [co, cc], 'trapdoor': [to, tc], 'plate': [pon, poff], 'button': [bon, boff], **sets.get(sid, {})}
        if gate != '-':
            g = gate.split(',')
            sets[sid]['gate'] = [g[1], g[0]]
        uses.setdefault(sid, []).append(name)
    mobs = {}
    for k, amb, every, vol, hurt, dead, swim, splash, small, big, source in rows['mob']:
        mobs[k] = {'ambient': amb, 'every': int(every), 'volume': round(float(vol), 4), 'hurt': hurt, 'death': dead, 'swim': swim, 'splash': splash, 'fall': [small, big], 'source': source}
    path = os.path.join(root, 'src', 'sound', 'vanilla.json')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        f.write('{\n')
        f.write('"default": ' + json.dumps(first) + ',\n"types": {\n' + ',\n'.join(f'  {json.dumps(n)}: {json.dumps(v)}' for n, v in table.items()) + '\n},\n')
        f.write('"blocks": {\n' + ',\n'.join(f'  {json.dumps(n)}: {json.dumps(" ".join(v))}' for n, v in blocks.items() if n != first) + '\n},\n')
        f.write('"sets": {\n' + ',\n'.join(f'  {json.dumps(n)}: {json.dumps(v)}' for n, v in sets.items()) + '\n},\n')
        f.write('"setOf": {\n' + ',\n'.join(f'  {json.dumps(n)}: {json.dumps(" ".join(v))}' for n, v in uses.items()) + '\n},\n')
        f.write('"mobs": {\n' + ',\n'.join(f'  {json.dumps(n)}: {json.dumps(v)}' for n, v in mobs.items()) + '\n}\n}\n')
    print('写出', path, len(table), '种', os.path.getsize(path) // 1024, 'KB')
