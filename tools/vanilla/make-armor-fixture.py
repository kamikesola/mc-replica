#!/usr/bin/env python3
"""
盔甲（v12）：让原版服务端给穿着各种盔甲的生物造成伤害，记下剩下的生命值和盔甲的耐久，给 tests/armor.test.ts 对照。

  python3 tools/vanilla/make-armor-fixture.py <服务端本体 jar> <库目录>

  超平坦世界、`tick freeze`；每种情况一只村民（没有 AI、生命值上限 200），穿上盔甲（ArmorItems），
  `tick step 1` 让装备的属性生效，再 `damage <它> <伤害> <类型>`，读 Health 和 ArmorItems 里每件的耐久（damage 组件）。
  减伤没有随机数：护甲值、韧性、伤害决定一切。

写出 tests/fixtures/armor12.json：[{ "armor": [脚, 腿, 胸, 头]（物品名或 null）, "base": 生物本身的护甲, "type", "amount",
  "health": 剩下的, "durability": [每件用掉的耐久] }]
"""
import json, os, queue, re, shutil, subprocess, sys, tempfile, threading, time

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar, libs = sys.argv[1], sys.argv[2]

tmp = tempfile.mkdtemp()
open(os.path.join(tmp, 'eula.txt'), 'w').write('eula=true\n')
open(os.path.join(tmp, 'server.properties'), 'w').write(
    'online-mode=false\nlevel-type=minecraft\\:flat\ngenerate-structures=false\npause-when-empty-seconds=-1\nview-distance=3\ndifficulty=normal\nspawn-monsters=false\n')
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


def cmd(c, pat=r'.'):
    while not lines.empty():
        lines.get_nowait()
    proc.stdin.write(c + '\n')
    proc.stdin.flush()
    return wait_for(pat)


wait_for(r'Done \(')
cmd('gamerule doMobSpawning false', r'(now set|Gamerule)')
cmd('time set 18000', r'(Set the time|time)')
cmd('tick freeze', r'(frozen|freeze)')
cmd('forceload add -16 -16 200 16', r'(forceload|Marked|chunks)')
time.sleep(3)

SETS = {
    'none': [None, None, None, None],
    'leather': ['leather_boots', 'leather_leggings', 'leather_chestplate', 'leather_helmet'],
    'gold': ['golden_boots', 'golden_leggings', 'golden_chestplate', 'golden_helmet'],
    'chain': ['chainmail_boots', 'chainmail_leggings', 'chainmail_chestplate', 'chainmail_helmet'],
    'iron': ['iron_boots', 'iron_leggings', 'iron_chestplate', 'iron_helmet'],
    'diamond': ['diamond_boots', 'diamond_leggings', 'diamond_chestplate', 'diamond_helmet'],
    'netherite': ['netherite_boots', 'netherite_leggings', 'netherite_chestplate', 'netherite_helmet'],
    'iron_chest': [None, None, 'iron_chestplate', None],
    'mixed': ['diamond_boots', None, 'iron_chestplate', 'turtle_helmet'],
}
CASES = [('none', 'mob_attack', 10), ('leather', 'mob_attack', 10), ('gold', 'mob_attack', 5), ('chain', 'arrow', 6), ('iron', 'mob_attack', 10), ('iron', 'mob_attack', 4),
         ('iron', 'mob_attack', 25), ('iron', 'mob_attack', 3), ('diamond', 'mob_attack', 10), ('diamond', 'mob_attack', 30), ('netherite', 'mob_attack', 30),
         ('netherite', 'lava', 10), ('iron', 'lava', 10), ('iron', 'fall', 10), ('iron', 'starve', 5), ('iron_chest', 'mob_attack', 1), ('mixed', 'explosion', 17.5),
         ('diamond', 'mob_attack', 2.5), ('leather', 'player_attack', 7)]

OUT = []
for i, (set_name, dtype, amount) in enumerate(CASES):
    armor = SETS[set_name]
    items = ','.join('{}' if a is None else f'{{id:"minecraft:{a}",count:1}}' for a in armor)
    x = i * 4
    cmd(f'summon villager {x} -60 0 {{Tags:["c{i}"],NoAI:1b,attributes:[{{id:"minecraft:max_health",base:200d}}],Health:200f,ArmorItems:[{items}]}}', 'Summoned')
    OUT.append({'armor': [a and f'minecraft:{a}' for a in armor], 'base': 0, 'type': dtype, 'amount': amount})
cmd('tick step 1', r'(step|Stepping)')
time.sleep(1)
for i, c in enumerate(OUT):
    cmd(f'damage @e[tag=c{i},limit=1] {c["amount"]} minecraft:{c["type"]}', r'(Applied|damage|Unable)')
for i, c in enumerate(OUT):
    v = cmd(f'data get entity @e[tag=c{i},limit=1] Health', r'(entity data: ([\d.E-]+)f|No entity)')
    c['health'] = float(v.group(2))
    v = cmd(f'data get entity @e[tag=c{i},limit=1] ArmorItems', r'entity data: (\[.*\])')
    # 每件：{components: {"minecraft:damage": 3}, count: 1, id: "..."} 或 {}
    parts = re.findall(r'\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}', v.group(1))
    dur = []
    for p in parts:
        m = re.search(r'"minecraft:damage": (\d+)', p)
        dur.append(int(m.group(1)) if m else 0)
    c['durability'] = dur
cmd('stop', r'(Stopping|Saving)')
proc.wait(timeout=120)
shutil.rmtree(tmp, ignore_errors=True)

out = os.path.join(root, 'tests/fixtures/armor12.json')
with open(out, 'w') as f:
    f.write('[\n' + ',\n'.join('  ' + json.dumps(c) for c in OUT) + '\n]\n')
print('写出', out)
for c in OUT:
    print(c)
