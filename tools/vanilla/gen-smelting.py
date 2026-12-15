#!/usr/bin/env python3
"""
烧炼配方和燃料表（v10.3）：

  python3 tools/vanilla/gen-smelting.py <服务端本体 jar> <库目录>

服务端本体 jar 和库目录来自官方 server.jar：把 server.jar 当 zip 解开，本体在
META-INF/versions/1.21.4/server-1.21.4.jar，库在 META-INF/libraries/（和 gen-blocks.py 一样）。

写出 src/items/smelting.json：

  recipes  data/minecraft/recipe/ 里 smelting / blasting / smoking 三种配方：[id, 原料物品们, 产物, 个数, tick, 经验]，
           原料的物品标签展开成物品名，按 id 排序（原版按 id 顺序找第一个对得上的配方）
  fuels    燃料表 [物品, tick]

燃料表在原版 1.21.4 里不是数据，是写在代码里的（FuelValues.vanillaBurnTimes），而且大部分按物品标签加
（“所有原木 300”），标签要等数据包加载以后才有内容，所以不能直接调用这个方法。做法是读它的字节码：

  1. 1.21.2 起燃烧时间写成“基准烧炼时间 × 倍数”（岩浆桶 i * 100、原木 i * 3 / 2……），i 由两个参数的重载传进来（200）。
     在 jar 里找有 “iload_2; bipush 100; imul” 的类：就是 FuelValues
  2. javap -c 读三个参数的那个方法，用一个小小的栈求值：getstatic 某个字段、算出秒数、invokevirtual add / remove
  3. FieldNames.java 启动原版，读出这些混淆字段的真名（物品名、标签名）
  4. 标签按 jar 里的 data/minecraft/tags/item/*.json 展开，按原版的顺序重放：后加的覆盖先加的，remove 删掉
"""
import json, os, re, subprocess, sys, tempfile, zipfile

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
jar_path, libs = sys.argv[1], sys.argv[2]
jar = zipfile.ZipFile(jar_path)

# ---------------------------------------------------------------- 物品标签
tag_cache = {}


def item_tag(tag):
    tag = tag.replace('minecraft:', '')
    if tag in tag_cache:
        return tag_cache[tag]
    j = json.loads(jar.read(f'data/minecraft/tags/item/{tag}.json'))
    out = []
    for v in j['values']:
        v = v if isinstance(v, str) else v['id']
        for x in (item_tag(v[1:]) if v.startswith('#') else ['minecraft:' + v.replace('minecraft:', '')]):
            if x not in out:
                out.append(x)
    tag_cache[tag] = out
    return out


def ingredient(j):
    """配方的原料：字符串（物品或 #标签）、列表、或 1.21.2 以前的 {item} / {tag}"""
    if isinstance(j, list):
        return [x for e in j for x in ingredient(e)]
    if isinstance(j, dict):
        return item_tag(j['tag']) if 'tag' in j else ['minecraft:' + j['item'].replace('minecraft:', '')]
    return item_tag(j[1:]) if j.startswith('#') else ['minecraft:' + j.replace('minecraft:', '')]


# ---------------------------------------------------------------- 配方
recipes = {'smelting': [], 'blasting': [], 'smoking': []}
for name in sorted(n for n in jar.namelist() if n.startswith('data/minecraft/recipe/') and n.endswith('.json')):
    j = json.loads(jar.read(name))
    kind = j['type'].replace('minecraft:', '')
    if kind not in recipes:
        continue
    res = j['result']
    result = res if isinstance(res, str) else res.get('id', res.get('item'))
    count = 1 if isinstance(res, str) else res.get('count', 1)
    default_time = 200 if kind == 'smelting' else 100
    rid = 'minecraft:' + name[len('data/minecraft/recipe/'):-5]
    recipes[kind].append([rid, ingredient(j['ingredient']), 'minecraft:' + result.replace('minecraft:', ''), count, j.get('cookingtime', default_time), j.get('experience', 0)])
print({k: len(v) for k, v in recipes.items()})

# ---------------------------------------------------------------- 燃料：找 FuelValues
PATTERN = bytes([0x1C, 0x10, 100, 0x68])  # iload_2; bipush 100; imul（岩浆桶 i * 100）
candidates = [n for n in jar.namelist() if n.endswith('.class') and PATTERN in jar.read(n)]
if len(candidates) != 1:
    sys.exit(f'没能唯一确定 FuelValues：{candidates}')
fuel_class = candidates[0][:-6]
print('FuelValues =', fuel_class)

tmp = tempfile.mkdtemp()
unsigned = os.path.join(tmp, 'server.jar')  # 去掉签名，否则和我们自己的类放在一起会报“签名不一致”（同 gen-blocks.py）
with zipfile.ZipFile(jar_path) as zin, zipfile.ZipFile(unsigned, 'w', zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if not re.match(r'META-INF/.*\.(SF|RSA|DSA|EC)$', item.filename):
            zout.writestr(item, zin.read(item.filename))
cp = ':'.join([unsigned] + [os.path.join(d, f) for d, _, fs in os.walk(libs) for f in fs if f.endswith('.jar')])

code = subprocess.run(['javap', '-c', '-p', '-cp', unsigned, fuel_class], check=True, capture_output=True, text=True).stdout
methods = re.split(r'\n(?=  \S[^\n]*\);\n    Code:)', code)

# 两个参数的重载：sipush 基准时间，再调用三个参数的
two = next(m for m in methods if re.match(r'\s*public static \S+ \w+\([^,()]+, [^,()]+\);', m))
base = int(re.search(r'sipush\s+(\d+)', two).group(1))
body = next(m for m in methods if re.match(r'\s*public static \S+ \w+\([^,()]+, [^,()]+, int\);', m))

# 小小的栈求值：常数、iload_2（基准时间）、imul / idiv / iadd / isub；遇到 invokevirtual 按参数个数分 add / remove
ops = []
field = None
stack = []
for line in body.splitlines():
    if m := re.search(r'getstatic\s+#\d+\s+// Field (\S+):', line):
        field = m.group(1).replace('/', '.')
    elif m := re.search(r'\b(?:sipush|bipush)\s+(-?\d+)', line):
        stack.append(int(m.group(1)))
    elif m := re.search(r'\biconst_(m1|\d)\b', line):
        stack.append(-1 if m.group(1) == 'm1' else int(m.group(1)))
    elif re.search(r'\biload_2\b', line):
        stack.append(base)
    elif m := re.search(r'\b(imul|idiv|iadd|isub)\b', line):
        b, a = stack.pop(), stack.pop()
        stack.append({'imul': a * b, 'idiv': int(a / b), 'iadd': a + b, 'isub': a - b}[m.group(1)])
    elif m := re.search(r'invokevirtual\s+#\d+\s+// Method \S+:\((\S*?)\)', line):
        params = re.findall(r'L[^;]+;|[IJFDZBCS]', m.group(1))
        if len(params) == 2 and params[1] == 'I':
            ops.append(('add', field, stack.pop()))
        elif len(params) == 1 and params[0].startswith('L'):
            ops.append(('remove', field, None))
        field = None
        assert not stack, line
print(f'vanillaBurnTimes（基准 {base} tick）：{len(ops)} 步（add {sum(o[0] == "add" for o in ops)}，remove {sum(o[0] == "remove" for o in ops)}）')

# 字段的真名
fields = sorted({o[1] for o in ops})
subprocess.run(['javac', '-proc:none', '-d', tmp, '-cp', cp, os.path.join(here, 'FieldNames.java')], check=True)
out = subprocess.run(['java', '-cp', tmp + ':' + cp, 'FieldNames', *fields], check=True, capture_output=True, text=True, cwd=tmp).stdout
names = {}
for line in out.splitlines():
    # 原版启动后会接管标准输出，每行前面加上日志头 "[时间] [main/INFO]: [STDOUT]: "
    line = line.split('[STDOUT]: ', 1)[-1]
    if '\t' not in line:
        continue
    f, v = line.split('\t', 1)
    t = re.match(r'TagKey\[minecraft:item / (minecraft:\S+)\]', v)
    if t:
        names[f] = ('tag', t.group(1))
        continue
    i = re.search(r'(minecraft:)?([a-z0-9_]+)\}?$', v)
    names[f] = ('item', 'minecraft:' + i.group(2))

fuels = {}
for op, f, v in ops:
    kind, name = names[f]
    items = item_tag(name) if kind == 'tag' else [name]
    for it in items:
        if op == 'add':
            fuels.pop(it, None)  # 原版是有序的 map：覆盖的值留在原来的位置；这里只关心值，重新放到最后也一样
            fuels[it] = v
        else:
            fuels.pop(it, None)
print(f'{len(fuels)} 种燃料；例：岩浆桶 {fuels.get("minecraft:lava_bucket")}，煤炭 {fuels.get("minecraft:coal")}，'
      f'橡木原木 {fuels.get("minecraft:oak_log")}，绯红菌柄 {fuels.get("minecraft:crimson_stem")}，木棍 {fuels.get("minecraft:stick")}')

with open(os.path.join(root, 'src/items/smelting.json'), 'w') as fp:
    fp.write('{"recipes":{\n')
    fp.write(',\n'.join(f'"{k}":[\n' + ',\n'.join(json.dumps(r, separators=(',', ':')) for r in v) + '\n]' for k, v in recipes.items()))
    fp.write('},\n"fuels":[\n' + ',\n'.join(json.dumps([k, v]) for k, v in fuels.items()) + '\n]}\n')
print('写出 src/items/smelting.json')
