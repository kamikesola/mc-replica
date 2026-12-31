# 写一个 mod

mc-replica 的 mod 是 `mods/` 下的一个文件夹：在 `mod.json` 里声明方块、物品、纹理，
在 `data/` 下放原版格式的数据包文件（配方、战利品表、方块标签、世界生成），要自定义行为再加一个 JavaScript 脚本（v16）。
示例见 [rubies/](rubies/)（红宝石，只有数据）、[garden/](garden/)（魔法花园，带脚本）和 [buddy/](buddy/)（保镖，叫一个人来替他按键，v42；自己的界面，v45）。

启动时游戏先读 mod，再建方块表、物品表：mod 的东西和原版走同一套注册流程，接在原版后面。
存档里按名字存方块（`rubies:ruby_ore`），装上、卸掉、换 mod 都不会让别的方块错位；卸掉 mod 后，它的方块读进来是空气。

> 两种用法：放进仓库的 `mods/` 再构建（自带的 mod），或者打成 zip 在游戏菜单里装（v15，见下面的“在游戏里装”）。

## 文件夹

```text
mods/<id>/
  mod.json
  data/
    <id>/recipe/*.json                         合成、烧炼配方
    <id>/loot_table/blocks/*.json              方块挖掉掉什么
    <id>/enchantment/*.json                    附魔（v19）
    <id>/worldgen/configured_feature/*.json    地物
    <id>/worldgen/placed_feature/*.json        地物放在哪
    <id>/worldgen/biome_modifier/*.json        把地物加进已有的群系（我们的扩展，原版没有）
    <id>/worldgen/structure/*.json             结构：下界要塞（v29）、自己拼的（v32）、要塞（v34）
    <id>/worldgen/template_pool/**/*.json      零件池（v32）
    <id>/worldgen/processor_list/*.json        放零件的时候换掉一些方块（v32）
    <id>/structure/**/*.json 或 *.nbt          零件（v32）
    <id>/worldgen/structure_set/*.json         结构隔多远一座（v29），或者一圈一圈地放（v34）
    <id>/loot_table/chests/*.json              战利品箱里有什么（v29）
    <id>/trim_pattern/*.json、trim_material/*.json   盔甲纹饰的样式、材料（v33）
    minecraft/tags/block/*.json                往原版标签里加方块（用镐挖、要铁镐……）
    minecraft/tags/worldgen/structure/*.json   往原版的结构标签里加结构（v34，末影之眼找哪些）
    minecraft/tags/item/*.json                 往原版标签里加物品（v33，比如能镶纹饰的盔甲）
  assets/<id>/textures/block|item/*.png        PNG 纹理（v15）
  assets/<id>/textures/trims/entity/humanoid/*.png      纹饰的图案（v33，还有 humanoid_leggings/，只在 zip 里认）
  assets/<id>/sounds.json、assets/<id>/sounds/**/*.ogg  声音（v37，原版资源包的格式）
  main.js                                      脚本（v16，mod.json 里写 "script": "main.js"）
```

`<id>` 是 mod 的 id，也是命名空间：小写字母、数字、下划线，不能是 `minecraft`。
mod 只能注册自己命名空间下的方块和物品（`rubies:ruby_ore`）；`data/` 下可以往别的命名空间写（比如往 `minecraft` 的标签里加方块）。

## mod.json

```json
{
  "id": "rubies",
  "name": "红宝石",
  "version": "1.0.0",
  "description": "……",
  "blocks": [
    { "id": "rubies:ruby_ore", "name": "红宝石矿石", "textures": "rubies:ruby_ore", "hardness": 3, "resistance": 3, "requiresTool": true, "experience": [3, 7] },
    { "id": "rubies:ruby_lamp", "name": "红宝石灯", "textures": "rubies:ruby_lamp", "hardness": 0.3, "light": 15 }
  ],
  "items": [{ "id": "rubies:ruby", "name": "红宝石" }],
  "textures": { "rubies:ruby_ore": { "base": "stone", "palette": { "r": "#c4232f" }, "rows": ["................", "……共 16 行"] } }
}
```

### 方块

| 字段 | 意思 | 默认 |
| --- | --- | --- |
| `id` | 带命名空间的名字 | 必填 |
| `name` | 显示的名字 | id |
| `textures` | 一个纹理名（六个面一样），或 `{ "top", "side", "bottom" }` | 必填 |
| `shape` | `cube` 完整方块、`cross` 两片交叉的面（花草）、`slab` 贴地的薄片 | `cube` |
| `height` | `slab` 的高度（1/16 格） | 8 |
| `hardness` | 破坏时间（原版 destroyTime：石头 1.5，矿石 3，黑曜石 50，-1 挖不动） | 1.5 |
| `resistance` | 爆炸抗性（石头 6，黑曜石 1200） | 6 |
| `requiresTool` | 要用对的工具才掉东西（哪种工具算对看标签，见下面） | false |
| `experience` | 挖掉给多少经验：一个数，或者 `[最少, 最多]`（v18；钻石矿是 `[3, 7]`） | 0 |
| `light` | 发光亮度 0..15 | 0 |
| `lightBlock` | 挡光 0..15 | 完整方块 15，其他 0 |
| `falling` | 像沙子一样，脚下空了就往下掉（只有 `cube`，v22） | false |
| `redstone` | 往四面发多少红石信号：0..15，或者 `properties` 里的一个属性名（拿它的值当强度，`true` 是 15）（v23） | 不发 |
| `comparator` | 比较器从它读到多少，写法同上（v23） | 读不了 |
| `push` | 活塞推它会怎样：`normal` 推得动也拉得回来，`never` 推不动，`destroy` 推碎、掉东西，`push_only` 能推不能拉（v24） | 挖不动的 `never`，`cross` 的 `destroy`，其他 `normal` |
| `sticky` | 像粘液块（`slime`）或蜂蜜块（`honey`）那样，被活塞推拉时把贴着的方块一起带走；两种之间不粘（v24） | 不粘 |
| `sound` | 踩、挖、放是什么声音（v37）：`stone` `wood` `glass` `metal` `sand` `grass` `wool` `deepslate` `amethyst_block`……原版的 115 种都行（`src/sound/vanilla.json` 的 `types`） | 像石头；`cross` 像草，`falling` 像沙子 |
| `properties` / `default` | 方块状态的属性：`{ "lit": ["false", "true"] }` | 没有 |
| `item` | 自动注册同名的方块物品；`false` 不注册，`{ "maxStack": 16 }` 改堆叠数 | true |

### 物品

`{ "id", "name", "maxStack"（默认 64）, "texture"（默认和 id 同名的纹理） }`。方块物品不用写，方块自动带一个。

### 药水和酿造（v26）

```json
"potions": [
  { "id": "rubies:courage", "name": "勇气药水", "color": "#e0304a",
    "effects": [{ "id": "strength", "duration": 1800 }, { "id": "resistance", "amplifier": 1, "duration": 1800 }] }
],
"brewing": [{ "potion": "minecraft:awkward", "ingredient": "rubies:ruby", "result": "rubies:courage" }]
```

- `effects`：效果只能用原版的 39 种。`amplifier` 0 是 I 级（默认），`duration` 是 tick（默认 600，-1 是永远）
- `color` 不写就按效果的颜色混
- 一种药水自动有喝的、喷溅的、滞留的、药箭四种样子；火药、龙息照常能换瓶子
- 拿到手：`/give potion[potion_contents="rubies:courage"]`

### 纹理

16 行、每行 16 个字符的像素画，字符在 `palette` 里查颜色（`#rrggbb`，或者 `#rrggbb00` 表示透明）。

- 有 `base`（游戏自带的程序纹理，比如 `stone`、`deepslate`、`planks`，或者另一张 mod 纹理）：先画底图，`.` 和调色板里没有的字符保留底图
- 没有 `base`：`.` 是透明的，这张纹理按镂空画（`cross` 形状的花草、物品图标）

方块、物品的 `textures` 里既可以写 mod 的纹理 id，也可以直接写自带的程序纹理名。

### PNG 纹理（v15）

把 PNG 放在 `assets/<id>/textures/block/<名字>.png`（或 `item/`），就有了纹理 `<id>:<名字>`，和原版资源包的位置一样，不用在 `mod.json` 里写：

```text
gems/
  mod.json                                  方块的 "textures": "gems:gem_block"
  assets/gems/textures/block/gem_block.png
  assets/gems/textures/item/gem.png
```

- 16×16；宽 16、高是 16 的倍数的（动画纹理）取第一帧；32×32、64×64 这样的正方形缩小到 16×16；别的尺寸跳过，菜单里提示
- 透明度小于一半的像素算透明。有透明像素的纹理按镂空画（PNG 纹理没有底图）
- `mod.json` 的 `textures` 里有同名的，用 `mod.json` 的；`block/` 和 `item/` 都有，用 `block/` 的
- 支持各种 PNG（灰度、调色板、RGB、RGBA，8 / 16 位），不支持“隔行扫描”（交错）的，另存时关掉

## data/

都是原版 1.21.4 的格式：

- **配方** `recipe/`：`minecraft:crafting_shaped`、`crafting_shapeless`、`crafting_transmute`、`smelting`、`blasting`、`smoking`、`smithing_transform`、`smithing_trim`（v33）。原料写物品 id、id 的列表或 `#物品标签`
- **战利品表** `loot_table/blocks/<方块名>.json`：方块 `<ns>:<名字>` 用 `<ns>:blocks/<名字>`。没有表时挖掉的方块掉它自己。
  钓鱼用原版的四张表（`minecraft:gameplay/fishing`，以及它引用的 `fishing/fish`、`junk`、`treasure`），放 `data/minecraft/loot_table/gameplay/fishing/fish.json` 就能换掉（v21）
- **方块标签** `tags/block/`：`{ "values": [...] }`，和原版的标签合并（不覆盖）。挖掘用到的：
  `minecraft:mineable/pickaxe`（axe、shovel、hoe）决定用什么工具挖得快；
  `minecraft:needs_stone_tool` / `needs_iron_tool` / `needs_diamond_tool` 决定至少要什么等级（配合 `requiresTool`）
- **物品标签** `tags/item/`（v33）：和方块标签一样合并。`#别的标签` 会展开
- **村民的职业** `villager_profession/<名字>.json`（v40）：`{ "name": "珠宝匠", "station": "rubies:ruby_lamp", "color": "#b02038" }`。
  没工作的村民走到 `station` 这个方块旁边，就干这一行。`color` 是围裙的颜色，不写就随便挑一个。一个方块只能是一种职业的
- **村民的买卖** `villager_trade/<随便>.json`（v40）：一条，或者一个列表。原版没有这种文件，格式是自己定的。例子是 [rubies](rubies/data/rubies/villager_trade/jeweler.json)

  | 字段 | 意思 |
  | --- | --- |
  | `profession` | 谁卖。原版的职业也行，加进他可能挂出来的那些里 |
  | `level` | 几级才有，1 到 5，不写是 1。每升一级随机挂两条，所以每级写两条就都会出来 |
  | `want`、`and` | 要什么：`{ "id": "minecraft:emerald", "count": 3 }`。`and` 是第二样，可以不写 |
  | `give` | 给什么：`{ "id", "count", "enchantments": { "minecraft:fortune": 2 } }` |
  | `max_uses` | 卖几次要补货，不写是 12 |
  | `xp` | 村民得多少经验，不写是 1 |
  | `price_multiplier` | 抢手、名声对价钱影响多大，不写是 0.05。原版的装备是 0.2 |

  写错的那一条会跳过，浏览器控制台里说错在哪
- **信标**（v41），都不用写脚本，例子在 [rubies](rubies/data)：
  - 效果 `beacon_effect/<名字>.json`：`{ "effect": "minecraft:night_vision", "level": 2 }`，底座 2 层就能选夜视。`level` 写 4，是放进右边“再加一个”的那一排。原版没有这种文件，格式是自己定的
  - 能垫在下面的方块：`minecraft/tags/block/beacon_base_blocks.json`。能付的东西：`minecraft/tags/item/beacon_payment_items.json`。这两个是原版的标签
- **凋灵**（v41）用的也是原版的方块标签：`wither_summon_base_blocks` 能搭身子的，`wither_immune` 撞不碎、蓝头颅也炸不开的
- **盔甲纹饰**（v33）：完整的例子是 [rubies](rubies/data/rubies) 的“棱面”样式和红宝石材料
  - 材料 `trim_material/ruby.json`：`{ "asset_name": "ruby", "ingredient": "rubies:ruby", "description": { "text": "红宝石质", "color": "#d8283c" } }`。
    图案按 `color` 上色。还要在 `minecraft/tags/item/trim_materials.json` 里加上 `rubies:ruby`，锻造台才收
  - 样式 `trim_pattern/facet.json`：`asset_id`、`template_item`（模板是哪种物品）、`description`，和原版一样
  - 图案两种给法。`"art"`（我们的扩展）写几行字符画，画在盔甲每一面的正中间：`#` 普通，`+` 亮，`-` 暗，`.` 不画。
    或者在 zip 里放原版格式的灰度 PNG（64×32）：`assets/<id>/textures/trims/entity/humanoid/facet.png`，护腿在 `humanoid_leggings/`
  - 配方 `recipe/….json`：`{ "type": "minecraft:smithing_trim", "template": "rubies:facet_armor_trim_smithing_template", "base": "#minecraft:trimmable_armor", "addition": "#minecraft:trim_materials" }`
- **升级配方**（v33）：`{ "type": "minecraft:smithing_transform", "template": …, "base": …, "addition": …, "result": { "id": … } }`。`template`、`addition` 可以不写，那一格就得空着。附魔、耐久、名字、纹饰都会留到新东西上
- **附魔** `enchantment/<名字>.json`（v19）：和原版数据包一样的格式，例子见 [rubies/…/insight.json](rubies/data/rubies/enchantment/insight.json)（挖矿经验翻几倍）。
  `description` 写显示的名字。认识的效果：`damage`、`knockback`、`damage_protection`、`damage_immunity`、`item_damage`、`attributes`、`post_attack`（`ignite`、`apply_mob_effect`、`damage_entity`、`change_item_damage`）、
  `ammo_use`、`projectile_spawned`（`ignite`）、`block_experience`、`repair_with_xp`、`prevent_equipment_drop`、`prevent_armor_change`。
  想让附魔台能出，在 `minecraft/tags/enchantment/in_enchanting_table.json` 里加上它；不加的话只能 `/enchant <id> [等级]` 或者用附魔书
- **世界生成** `worldgen/configured_feature/`、`worldgen/placed_feature/`：和原版数据包一样
- **结构**（v29）`worldgen/structure/`、`worldgen/structure_set/`：格式和原版一样。会造三种：下界要塞（`type` 写 `minecraft:fortress`）、有传送门的要塞（`minecraft:stronghold`，v34），
  和自己拼的（`minecraft:jigsaw`，v32，见下面“自己画结构”）。要塞能换地方、换疏密、换里面刷的怪。比如让沙漠里长出要塞：

  ```json
  // data/mymod/worldgen/structure/desert_fort.json
  {
    "type": "minecraft:fortress",
    "biomes": ["minecraft:desert"],
    "step": "surface_structures",
    "spawn_overrides": { "monster": { "bounding_box": "piece", "spawns": [{ "type": "minecraft:skeleton", "weight": 1, "minCount": 2, "maxCount": 4 }] } }
  }
  // data/mymod/worldgen/structure_set/desert_forts.json（真的文件里不能写注释）
  {
    "structures": [{ "structure": "mymod:desert_fort", "weight": 1 }],
    "placement": { "type": "minecraft:random_spread", "spacing": 20, "separation": 8, "salt": 20291229 }
  }
  ```

  想让下界的要塞密一点，就写一份 `data/minecraft/worldgen/structure_set/nether_complexes.json` 盖掉原来的。
  `biomes` 写群系的列表，或者 `#minecraft:is_nether`；`placement` 认 `random_spread` 和 `concentric_rings`（v34，见下面）；`salt` 随便写一个，别和其他结构集一样；`exclusion_zone` 能让它离别的结构远一点（v32）。要塞总在 y 48 到 70 之间。
- **一圈一圈地放、末影之眼找谁**（v34）：`placement` 写成这样，就绕着原点放 12 座，第一圈 3 座：

  ```json
  { "type": "minecraft:concentric_rings", "distance": 8, "spread": 3, "count": 12, "preferred_biomes": ["minecraft:plains"], "salt": 0 }
  ```

  `distance` 是第一圈有多远（乘 4 是大概的区块数），`preferred_biomes` 是放好以后往附近哪些群系挪，写 `#minecraft:stronghold_biased_to` 就是陆地。
  想让末影之眼也去找它，写 `data/minecraft/tags/worldgen/structure/eye_of_ender_located.json`：`{ "values": ["mymod:lighthouse"] }`。它飞向最近的一座，可能是你的，也可能是要塞。
- **自己画结构**（v32）：完整的例子是 [rubies](rubies/data/rubies) 的神坛。四种文件：

  零件 `structure/shrine/altar.json`，一层层从下往上画。每层是几行，行是 z，列是 x：

  ```json
  {
    "key": {
      "#": "stone_bricks",
      "C": { "block": "chest[facing=south]", "loot": "rubies:chests/shrine" },
      "P": { "mob": "piglin", "holding": "golden_sword", "yaw": 90 },
      "W": { "block": "spawner", "mob": "blaze" },
      "1": { "block": "jigsaw[orientation=south_up]", "name": "rubies:altar", "target": "rubies:path", "pool": "rubies:shrine/paths", "final": "stone_bricks" }
    },
    "layers": [["###", "###", "#1#"], ["C..", ".P.", " . "]]
  }
  ```

  空格是“别动原来的”，点是空气。生物还能写 `"baby": true`。
  也可以在原版里用结构方块存成 `.nbt`，放进 `structure/`，zip 装的时候会自动转。直接放进 `mods/` 文件夹的要先转一下：`npx tsx tools/vanilla/structures-to-json.ts <文件夹> <文件夹> <子文件夹>`。

  拼图方块是接口。两个接口面对面、`target` 和对方的 `name` 一样就能接上。`orientation` 前一半是朝哪边，后一半是哪边朝上；
  `pool` 写从哪个池子抽下一块，`final` 写拼完以后这一格变成什么。朝上朝下的接口写 `"joint": "rollable"`，下一块怎么转都行。

  末地城的 20 种零件也能换（v36）：放一个同名的，比如 `data/minecraft/structure/end_city/ship.json`。大小要和原版一样，不然接不上。

  零件池 `worldgen/template_pool/`、处理器 `worldgen/processor_list/`、结构 `worldgen/structure/`、结构集 `worldgen/structure_set/`，都是原版的格式。
  - 想贴着地面，写 `"project_start_to_heightmap": "WORLD_SURFACE_WG"`，`start_height` 写负几就往地下埋几格
  - `size` 是最多接几层，`max_distance_from_center` 是最远伸到哪，别超过 116
  - 处理器认得 `rule`、`block_ignore`、`block_rot`、`protected_blocks`、`nop`，别的跳过并在控制台说一声
  - 还不会：`terrain_adaptation`（除了 `none`）、`use_expansion_hack`、`pool_aliases`，写了整座都不造；`terrain_matching`、地物零件

  画的时候用 `/place template <id>` 看一块，`/place structure <id>` 看一整座，`/locate structure <id>` 找自己长出来的。
- **群系修改器** `worldgen/biome_modifier/`（我们的扩展）：

```json
{ "type": "add_features", "biomes": "#minecraft:is_overworld", "features": ["rubies:ore_ruby"], "step": "underground_ores" }
```

`biomes`：群系 id、id 的列表、`"*"`，或 `#minecraft:is_overworld` / `is_nether` / `is_end`。
`step`：原版的生成阶段（`underground_ores`、`vegetal_decoration`……）。地物加在那个阶段的最后，原版地物的位置不受影响。

## 在游戏里装（v15）

打开菜单，展开“Mod”：

- **添加 mod 或数据包（.zip）**：选一个或几个 zip。zip 里可以直接是 `mod.json`，也可以外面多套一层文件夹（`gems/mod.json`）
- **添加 mod 文件夹**：选一个文件夹（里面有 `mod.json` 或 `pack.mcmeta`）

装好后显示“装好了”，**重新加载页面后生效**。装的 mod 存在这个浏览器里（换浏览器、清网站数据就没了），
同 id 再装一次就是升级；和自带的 mod 同 id 时用装的。每个 mod 前面的勾选框是开关，装的 mod 有“删除”按钮。

**原版数据包**也能装：没有 `mod.json`、有 `pack.mcmeta` 的包当成只有 `data/` 的 mod，id 从文件名来（`More Recipes.zip` → `more_recipes`）。
我们实现了的部分起作用（配方、战利品表、标签、世界生成），函数（`.mcfunction`）、进度这些还不起作用。

**装了打不开怎么办**：装不了的包（JSON 写错、PNG 不对……）在装的时候就会报错；检查不过的 mod 启动时跳过，菜单里写原因；
如果游戏整个没加载起来（比如方块用了一个不存在的纹理），会显示“游戏没能启动”和错误信息，点“关掉所有 mod 并重新加载”，再到菜单里一个个打开找是哪个。

## 脚本（v16）

`mod.json` 里写 `"script": "main.js"`（mod 文件夹里的一个 `.js` 文件），游戏加载好以后运行一次。
方块、物品、纹理、配方还是写在 `mod.json` 和 `data/` 里，脚本只管“行为”：登记事件、随机刻、命令，读写世界和玩家。完整的例子见 [garden/main.js](garden/main.js)。

```js
// 拿着魔豆右键泥土的顶面：种一棵豆芽
mc.on('useBlock', (e) => {
  if (e.item?.id === 'garden:magic_bean' && e.face === 'up' && e.block.id === 'minecraft:dirt') {
    mc.world.setBlock(e.x, e.y + 1, e.z, 'garden:bean_sprout')
    mc.player.consumeHeld(1)
    e.cancel() // 不再做原版的事（放方块、吃东西）
  }
})
// 豆芽的随机刻：1/3 的机会长大
mc.onRandomTick('garden:bean_sprout', (e) => {
  if (Math.random() < 1 / 3) mc.world.setBlock(e.x, e.y, e.z, 'garden:bean_plant')
})
mc.command('hello', (args) => `你好，${args[0] ?? '玩家'}`, { usage: '[名字]', description: '打个招呼' })
```

> **脚本和游戏本身一样运行**（和 Java 版的 Forge、Fabric mod 一样）：能改世界、背包、存档，也能联网。
> 所以在游戏里装带脚本的 mod 时会先问一句。只装你信任的人做的 mod。

### 自己的声音（v37）

`assets/<id>/sounds.json` 和原版资源包的一样，名字前面是你的命名空间：

```json
{
  "ding": { "sounds": ["mymod:ding", { "name": "mymod:ding2", "volume": 0.6, "pitch": 1.2, "weight": 3 }] },
  "wand.heal": { "sounds": [{ "name": "block.amethyst_cluster.hit", "type": "event", "pitch": 1.4 }] }
}
```

- `"mymod:ding"` 是 `assets/mymod/sounds/ding.ogg`。不写命名空间就是 `minecraft`
- `"type": "event"` 不用文件，拿另一个声音来改
- 一个名字写了几段，每次随机抽一段，`weight` 大的容易抽到
- 想换掉游戏自己的声音，写在 `assets/minecraft/sounds.json` 里，加上 `"replace": true`

脚本里 `mc.world.playSound('mymod:ding', x, y, z)`。示例见 `mods/garden/`。

### 事件：`mc.on(名字, (e) => …)`

每个事件都有 `e.player`（v36）：是谁做的，用法和 `mc.player` 一样；不是玩家做的是 `null`。v42 起世界里可以有好几个人，`mc.player` 是坐在键盘前的那个，`e.player` 才分得清是谁做的，新写的脚本请用它。

| 事件 | 什么时候 | e 里有 | 能 `e.cancel()` |
| --- | --- | --- | --- |
| `useBlock` | 右键方块，在原版的开门、开箱子、放方块之前 | `x y z`、`face`（`up` `down` `north` `south` `west` `east`）、`block`、`item` | 能：原版的都不做 |
| `placeBlock` | 放方块之前（门、床这种两格的给第一格） | `x y z`、`block`（要放的）、`item` | 能：不放 |
| `breakBlock` | 挖掉方块之前（生存、创造都发） | `x y z`、`block`、`item` | 能：不挖掉、不掉东西、工具不掉耐久 |
| `useItem` | 右键用手上的东西：没对着方块，或者方块什么都没做；在吃、拉弓、穿盔甲之前 | `item`（可能是 null） | 能：不吃、不拉弓 |
| `eat` | 吃完一个东西 | `item` | 不能 |
| `attack` | 左键打生物、矿车（v25），算完伤害、还没扣血 | `target`（`type` `x` `y` `z` `health`）、`item`、`damage`（能改） | 能：当没打 |
| `tick` | 每个游戏 tick（一秒 20 次） | `tick`（第几个） | 不能 |
| `chat` | 在聊天栏里说话（不是命令） | `text` | 能：不显示 |
| `weather` | 天气变了（v20） | `weather`：`'clear'` `'rain'` `'thunder'` | 不能 |
| `fish` | 钓上来了，还没飞过来（v21） | `x y z`（浮标在哪） `items`（能改：换成别的、清空） `rod` `openWater` | 能：什么都没有，鱼竿照样掉耐久 |
| `dispense` | 发射器、投掷器要喷了，已经挑好了是哪个东西（v22） | `x y z` `face`（朝哪） `block` `item` `consume` | 能：不喷。想自己做别的反应就 cancel，`e.consume = 1` 用掉一个 |
| `piston` | 活塞要推、粘性活塞要拉方块了（v24） | `x y z`（活塞） `face`（朝哪） `extending`（推还是收） `blocks`（一起动的方块，每个有 `x y z id props`） | 能：不推；收的时候 cancel 是空着手收回来 |
| `brew` | 酿造台酿好了一次（v26） | `x y z` `bottles`（三个瓶子，每个是 `item` 或 `null`） | 不能 |
| `smith` | 锻造台做好了一件，东西已经拿走了（v33） | `x y z`（锻造台在哪） `items`（用掉的模板、装备、材料，没有的是 `null`） `result` | 不能 |
| `enderEye` | 扔末影之眼，已经找到了，还没飞出去（v34） | `x y z`（往哪飞，能改） `structure`（找到的是哪种结构） | 能：不扔，也不用掉 |
| `endPortal` | 十二只眼睛齐了，要开末地传送门了（v34） | `x y z`（正中间） | 能：不开，眼睛还在上面 |
| `dragonPhase` | 末影龙要换阶段了（v35） | `from` `to`（`holding` 绕圈、`strafing` 吐火球、`approach` 要落地、`landing`、`scanning` 坐着看、`attacking` 吼、`flaming` 喷龙息、`takeoff`、`charging` 冲过去、`dying`、`hover`） `x y z` `health` | 能：不换，接着做原来的事。`dying` 拦不住 |
| `dragonDeath` | 战斗里的那条龙没了，要开门了（v35；`/summon` 放的不算） | `first`（是不是第一次） `egg` `gateway`（给不给龙蛋、开不开折跃门，能改） | 能：都不给。回去的门照开 |
| `dragonRespawn` | 门的四边摆好了水晶，要复活龙了（v35） | 没有 | 能：不复活，水晶还在 |
| `crystal` | 末影水晶挨了一下（v35） | `x y z` `byPlayer` `blast`（是被别的爆炸炸到的，只会没了，不再炸一次） | 能：没事 |
| `glide` | 要张开鞘翅了（v36） | `x y z` | 能：不张开 |
| `itemFrame` | 动了展示框（v36） | `x y z` `face`（朝哪） `action`（`'place'` 挂上去、`'insert'` 放东西、`'rotate'` 转、`'hit'` 打；箭射到的也算） `item` | 能：当没动 |
| `sound` | 要响一声了（v37） | `id`（`'entity.creeper.primed'`，原版的省掉 `minecraft:`） `x y z` `volume` `pitch` `source`；`id`、`volume`、`pitch` 能改 | 能：不响。在这个事件里放的声音不会再触发它 |
| `gateway` | 玩家、生物、掉落物、珍珠碰到折跃门了（v35） | `x y z`（门在哪） `to`（那边的门，第一次走还不知道，是 `null`） | 能：不走 |
| `splash` | 喷溅药水、滞留药水砸碎了，还没起作用（v26） | `x y z`（碎在哪） `item`（`item.potion` 是哪种） | 能：没有效果，也没有药水云 |
| `useCart` | 右键矿车、船（v38），坐上去、打开箱子、加煤之前（v25） | `cart`（`type` `x` `y` `z`） `item` | 能：什么都不做 |
| `board` | 一只生物碰到船，要坐上来了（v38） | `vehicle`（`type` `x` `y` `z`） `entity`（`'minecraft:cow'`……） | 能：不让上 |
| `shield` | 举着的盾牌要挡住一下（v38） | `damage` `type`（哪种伤害，`'mob_attack'`……） `attacker`（谁打的，没有是 `null`） | 能：没挡住，照样掉血 |
| `tame` | 马、狼、猫要认主了（喂了骨头和鱼，或者骑到它服）（v39） | `entity`（`'minecraft:wolf'`……） `x` `y` `z` | 能：不认，喂的东西照样没了 |
| `mount` | 要骑上马、驴、骡了（v39）；猪、炽足兽（v49）、骆驼（v50）、羊驼（v51）也算 | `entity` `x` `y` `z` `tame`（驯服了没有；猪、炽足兽、骆驼总是 `true`） | 能：不上去 |
| `leash` | 拿拴绳牵起一只、松开、拴到栅栏上（v51） | `entity` `action`（`'tie'` 牵起来、`'untie'` 松开、`'knot'` 拴到栅栏上） `x` `y` `z` | 能：什么都不做，绳子也不用掉 |
| `dismount` | 按了 Shift，要从船、车、马上下来了（v48） | `vehicle`（`type` `x` `y` `z`） | 能：下不来 |
| `tradeOpen` | 右键村民、流浪商人（v51），要做买卖了（v40） | `entity` `profession`（`'minecraft:farmer'`……，流浪商人是 `'minecraft:wandering_trader'`） `level`（流浪商人不分级，是 `null`） `x` `y` `z` | 能：不开张 |
| `trade` | 做成了一笔（v40） | 同上，还有 `paid`（付了什么，一个或两个物品） `got`（得了什么） | 不能 |
| `hire` | 一个村民找到了工作（v40） | `entity` `profession` `x` `y` `z` | 不能 |
| `witherSummon` | 灵魂沙和头搭好了，凋灵要出来了（v41；`/summon` 不算） | `x` `y` `z` | 能：不出来，搭的东西还在 |
| `join`、`leave` | 有人来了、走了（v42；不算坐在键盘前的） | `name` | 不能 |
| `death` | 有人死了（v42，坐在键盘前的也算） | `name` `message` `x` `y` `z` | 不能 |
| `beacon` | 信标要给一个玩家效果了，4 秒一次（v41） | `x` `y` `z` `levels` `effects`（每个是 `{ id, amplifier, seconds }`，可以改、可以加、可以清空） | 能：这次不给 |
| `trident` | 三叉戟要扔出去了（v38） | `item` `riptide`（`true` 是激流，扔的是人） | 能：不扔 |
| `spawn` | 要自己刷出一只怪物了（v27；刷怪蛋、`/summon`、存档里的不算） | `entity`（`'minecraft:slime'`……） `x y z` `spawner`（刷怪笼刷的是笼子的 `{ x, y, z }`，自己刷的是 `null`，v29） | 能：不刷 |
| `teleport` | 要传送了：末影人躲东西、追人，紫颂果，末影珍珠（v27；`/tp` 不算） | `entity`（玩家是 `'minecraft:player'`） `from` `to`（各有 `x y z`） | 能：留在原地 |
| `convert` | 一种生物要变成另一种：猪被雷劈成僵尸猪灵（v30），猪灵、蛮兵、疣猪兽离开下界 15 秒（v31） | `from` `to`（`'minecraft:pig'`……） `x y z` | 能：不变，猪照常挨雷；猪灵、疣猪兽要再待 15 秒才会又问一次 |
| `barter` | 猪灵看完金锭，要扔东西回来了（v31） | `x y z`（猪灵在哪） `items`（扔什么，每个是 `{ id, count, potion }`，可以改、可以换掉） | 能：什么都不给 |
| `deflect` | 恶魂的大火球要被打回去了（v30） | `x y z`（火球在哪） `by`（谁打的，`'minecraft:player'`……；发射器射的箭是 `null`） | 能：打不回去 |
| `portal` | 门框里点着了火，要开传送门了（v28） | `x y z`（最小的角） `axis`（`'x'` 或 `'z'`） `width` `height` | 能：不开 |
| `dimension` | 玩家、生物、掉落物要去另一个维度了（v28；死了回主世界重生不算） | `entity`（玩家是 `'minecraft:player'`，掉落物是 `'minecraft:item'`） `from` `to`（`'overworld'` `'nether'` `'end'`） | 能：留在这边 |
| `lightning` | 要落雷了（v20） | `x y z`（落在哪） | 能：不落 |

`block` 是 `{ id: 'minecraft:oak_stairs', props: { facing: 'east', … }, state: 'minecraft:oak_stairs[facing=east,…]' }`，
`item` 是 `{ id, count }`，药水和药箭还有 `potion`（v26），镶了纹饰的盔甲还有 `trim: { pattern, material }`（v33），装了东西的潜影盒有 `contents`，烟花有 `flight`（1 到 3，v36）（快照，改它没用；要改背包用 `mc.player` 的方法）。几个 mod 听同一个事件时按 mod id 的顺序调，
前面的 cancel 了后面的照样会被调，能从 `e.cancelled` 看到。

### 随机刻：`mc.onRandomTick(方块, (e) => …)`

和原版一样：每个 tick，玩家周围（区块中心 128 格以内）每个 16×16×16 的 section 随机挑 3 格（`/gamerule randomTickSpeed`），
挑到登记过的方块就调一次，`e` 是 `{ x, y, z, block }`。一格平均 68 秒被挑中一次。原版方块（小麦、草方块……）也能登记：先做原版的，再调你的，`e.block` 是原版动作之前的样子。

### 红石信号：`mc.onSignal(方块, (e) => …)`（v23）

你的方块周围的红石信号变了就调一次，`e` 是 `{ x, y, z, block, power }`，`power` 是 0..15。只能听 mod 自己的方块。做一盏灯：

```js
mc.onSignal('mymod:lamp', (e) => mc.world.setBlock(e.x, e.y, e.z, 'mymod:lamp', { lit: e.power > 0 }))
```

### 命令：`mc.command(名字, (args, ctx) => 回复, { usage, description })`

聊天栏（按 T，或者按 / 直接输命令）里输 `/名字 参数…`，`args` 是按空格分开的参数；返回字符串就显示在聊天栏里，
也可以 `ctx.reply(文字)` 回好几行。v29 起也能写成 `async` 函数，等结果出来了再显示。名字只能用小写字母、数字、下划线。和内置命令或者别的 mod 重名时，短名字先到先得，
你的命令总能用 `/<mod id>:<名字>` 调。内置的：`/help`、`/give <物品> [数量]`（药水写成 `potion[potion_contents=swiftness]`，带纹饰的盔甲写成 `iron_helmet[trim={pattern:rib,material:gold}]`，中间别有空格）、`/effect give <效果> [秒数或 infinite] [等级]`、`/effect clear [效果]`（v26）、`/xp <数量> [points 或 levels]`、`/enchant <附魔> [等级]`、`/tp <x> <y> <z>`（`~` 相对坐标）、`/dimension [overworld|nether|end] [x y z]`（v28；不写坐标就去对应的地方）、
`/playsound <声音> [x y z] [音量] [音高]`（v37）、`/locate structure <结构>`（v29；`stronghold`（v34）、`end_city`（v36，要在末地里）、`fortress`、`bastion_remnant`、`demo:outpost`，还有 mod 的）、`/place <structure|template> <名字> [x y z] [none|clockwise_90|180|counterclockwise_90]`（v32）、`/time set <day|noon|night|midnight|数字>`、`/time query`、`/weather <clear|rain|thunder> [时长]`（`600`、`30s`、`2d`）、`/summon <生物|矿车|tnt|end_crystal|lightning_bolt> [x y z] [史莱姆、岩浆怪多大|末影人拿着的方块]`、
`/gamerule <规则> [值]`（`randomTickSpeed`、`doWeatherCycle`、`doDaylightCycle`、`doFireTick`、`snowAccumulationHeight`、`tntExplosionDropDecay`、`mobGriefing`（v27：关了以后生物不改方块）、`doMobSpawning`（v30：关了以后不自己刷怪，刷怪笼照刷）、`playersNetherPortalDefaultDelay`、`playersNetherPortalCreativeDelay`（v28：站在传送门里多少 tick 才走））。

### 世界和玩家

| | |
| --- | --- |
| `mc.world.getBlock(x, y, z)` | `block`；区块没加载是 `null` |
| `mc.world.setBlock(x, y, z, 方块, 属性?)` | 方块可以带属性（`'oak_log[axis=x]'`），也可以另给 `{ axis: 'x' }`；会通知邻居（门、红石照常反应）。区块没加载返回 `false` |
| `mc.world.dropItem(x, y, z, 物品, 数量?)` | 在这格方块中间掉东西（和挖方块掉的一样） |
| `mc.world.dropXp(x, y, z, 点数)` | 在这格方块中间掉经验球（v18） |
| `mc.world.time` | 时间（tick，能写） |
| `mc.world.randomTickSpeed` | 随机刻速度（能写） |
| `mc.world.dimension` | 现在说的是哪个维度：`'overworld'` `'nether'` `'end'`（v28）。事件里是出事的那个，命令里是你在的那个（v47） |
| `mc.world.in(维度, 函数)` | 对着另一个维度做事：函数里面的 `mc.world` 就是那边。那边没开着（没有人在）返回 `false`，函数不会跑（v47） |
| `mc.world.open` | 开着哪几个维度（v47） |
| `mc.world.getBeacon(x, y, z)` | 这一格的信标：`{ levels, primary, secondary }`；不是信标返回 `null`（v41） |
| `mc.world.setBeacon(x, y, z, primary, secondary?)` | 换信标的效果，不用付钱；写 `null` 是不要（v41） |
| `mc.bossBar(id, { text, progress, color })` | 屏幕上面加一条血条，同一个 `id` 再写一次就是改它，写 `null` 拿掉（v41）。`progress` 是 0 到 1，`color` 有 `pink` `blue` `red` `green` `yellow` `purple` `white` |
| `mc.world.getSpawner(x, y, z)` | 这一格的刷怪笼：`{ entity, delay }`；不是刷怪笼返回 `null`（v29） |
| `mc.world.setSpawner(x, y, z, 生物, { delay }?)` | 改成刷这一种；`delay` 是还有多少 tick 刷下一批（v29） |
| `mc.world.findStructure(结构, x, z)` | 离这里最近的结构，返回 `Promise`：`{ id, x, z }`，这个维度没有就是 `null`（v29） |
| `await mc.world.placeStructure(id, x, y, z)` | 在这个区块造一座（v32），返回 `{ blocks, skipped, mobs }`：放了几格、没加载跳过几格、几只生物。高度按结构自己的，不看 `y`。没有这个结构会报错 |
| `await mc.world.placeTemplate(id, x, y, z, { rotation }?)` | 放一个零件（v32）。`rotation`：`'none'`、`'clockwise_90'`、`'180'`、`'counterclockwise_90'`。拼图方块会变成 `final` |
| `mc.world.weather`、`mc.world.setWeather(天气, tick 数?)` | 现在的天气，能写：`'clear'` `'rain'` `'thunder'`；时长不给就按原版的范围随机（v20） |
| `mc.world.isRainingAt(x, y, z)` | 这一格淋不淋得到雨：在下雨、头顶没东西、不是下雪的地方（v20） |
| `mc.world.strikeLightning(x, y, z, { visualOnly }?)` | 劈一道闪电；`visualOnly: true` 只有样子，不伤人不点火（v20） |
| `mc.world.playSound(id, x, y, z, { volume, pitch, source }?)` | 响一声（v37）；默认 `volume` 1、`pitch` 1、`source` `'blocks'`（还有 `'hostile'` `'neutral'` `'players'` `'weather'` `'ambient'`，决定归哪个滑块管） |
| `mc.world.summon(生物, x, y, z, { size, carrying }?)` | 放一只生物：`pig` `cow` `sheep` `chicken` `zombie` `skeleton` `creeper` `spider`（v20），`slime` `witch` `enderman`（v27；`size` 是史莱姆多大，1..127；`carrying` 是末影人拿着的方块），`blaze`（v29），`zombified_piglin` `wither_skeleton` `magma_cube` `ghast`（v30；岩浆怪也能写 `size`），`piglin` `piglin_brute` `hoglin` `zoglin`（v31），`ender_dragon` 是末影龙，不归战斗管，死了不开门；`end_crystal` 是末影水晶（v35），`tnt` 是点着的 TNT（v21），`minecart` `chest_minecart` `hopper_minecart` `furnace_minecart` `tnt_minecart` 是矿车（v25） |
| `mc.world.explode(x, y, z, 威力?, { fire }?)` | 炸一下，威力默认 4（TNT），最大 32；`fire: true` 炸完点火（v21） |
| `mc.world.fall(x, y, z)` | 让这一格往下掉，什么方块都行（箱子里的东西会没）；是空的、是水、没加载返回 `false`（v22） |
| `mc.world.getItems(x, y, z)` | 箱子、熔炉、漏斗……里的东西：一格一个 `item` 或 `null`；大箱子是 54 格；不是容器返回 `null`（v22） |
| `mc.world.setItem(x, y, z, 第几格, 物品, 数量?)` | 改容器的一格，物品写 `null` 是清空；不是容器会抛错（v22） |
| `mc.world.insertItem(x, y, z, 物品, 数量?)` | 往容器里塞，返回塞不下几个（v22） |
| `mc.world.getSignal(x, y, z)` | 这一格从周围收到多强的红石信号，0..15（v23） |
| `mc.world.getCarts(x, y, z, 半径?)` | 附近的矿车，近的在前，半径默认 1（v25）。每辆有 `type`、`x y z`、`vx vy vz`（格 / tick）、`rider`（谁坐着，空的是 `null`）、`removed`，能 `setVelocity(x, y, z)`、`eject()` 把人请下来 |
| `mc.world.getBoats(x, y, z, 半径?)` | 附近的船（v38），和 `getCarts` 一样用。矿车和船都多了 `riders`：坐着的所有人，第一个说了算 |
| `mc.world.getMobs(x, y, z, 半径?)` | 附近的生物，近的在前，半径默认 16（v30），见下面 |
| `mc.world.callTrader()` | 马上来一个流浪商人，牵着两只羊驼，站在 48 格以内；没地方站、不在主世界、被 `spawn` 事件拦住返回 `false`（v51） |
| `mc.world.shootFireball(x, y, z, 方向, { power, small }?)` | 吐一颗恶魂的大火球；方向是 `{ x, y, z }`，长短不管；`power` 是炸多大，默认 1，0 到 32；`small: true` 是烈焰人那种小的（v30） |
| `mc.world.splashPotion(x, y, z, 药水, { lingering }?)` | 在这里砸碎一瓶喷溅药水；`lingering: true` 留下药水云（v26） |
| `mc.player.x / y / z` | 脚的位置 |
| `mc.player.health / maxHealth / food` | 生命值（20 = 10 颗心）、饥饿值 |
| `mc.player.mode / sneaking / heldItem` | `'creative'` 或 `'survival'`、按着 Shift 没有、手上的东西 |
| `mc.player.offhandItem` | 副手的东西，没有是 `null`（v38） |
| `mc.player.give(物品, 数量?)` | 放进背包，放不下的扔在脚下 |
| `mc.player.heal(n) / setHealth(n)` | 回血、设生命值 |
| `mc.player.level`、`mc.player.totalXp` | 经验等级、一共得过多少点（v18） |
| `mc.player.enchantHeld(附魔, 等级?)` | 给手上的东西附魔，附不上就抛错（v19）；`mc.player.heldItem` 和事件里的 `item` 有 `enchantments`、`name` |
| `mc.player.giveXp(点数)`、`mc.player.giveLevels(级数)` | 直接加经验 / 等级，负数是扣（v18） |
| `mc.player.effects` | 身上的药水效果：`[{ id, amplifier, duration }]`，`duration` 是 tick，-1 是永远（v26） |
| `mc.player.addEffect(效果, tick 数?, 等级?)` | 加一个效果，默认 600 tick、0 级（I 级）；身上有更强的返回 `false`（v26） |
| `mc.player.removeEffect(效果)`、`mc.player.clearEffects()` | 去掉一个、全部去掉（v26） |
| `mc.player.consumeHeld(n?)` | 生存模式下手上的东西少 n 个（创造模式不少，和原版一样） |
| `mc.player.teleport(x, y, z)` | 传送 |
| `mc.player.gliding`、`mc.player.velocity` | 是不是在滑翔；现在的速度 `{ x, y, z }`，格 / tick（v36） |
| `mc.player.setVelocity(x, y, z)` | 改速度：往上弹一下、推一把（v36） |
| `mc.player.changeDimension(维度, { x, y, z }?)` | 去另一个维度，这一 tick 跑完才走；不写坐标就在对应的位置附近找地方站。去不了（已经在那边、正在路上、死了、被拦了）返回 `false`（v28） |
| `mc.player.message(文字) / actionBar(文字)` | 聊天栏、快捷栏上方的提示，只有这个人看得见（v45）；`mc.message` 是说给大家听 |
| `mc.players` | 每一个人，第一个是存档的主人（v42） |
| `mc.addPlayer(名字, { x, y, z, mode }?)` | 叫一个人来，返回他；不写就站在你这里、和你一样的模式。名字用过了、不合规矩会抛错（v42） |
| `mc.exists(id)` | 有没有这个物品或方块 |
| `mc.message(文字)`、`mc.log(…)` | 聊天栏、浏览器控制台（F12） |
| `mc.mod` | `{ id, name, version }` |

两个窗口一起玩的时候（v43），脚本只在主人的窗口里跑。客人也是 `mc.players` 里的一个，他做的事一样会发事件，`e.player` 就是他。两边装的 mod 要一样，不然不让进。

`mc.players` 里的、`mc.addPlayer` 返回的、事件里的 `e.player`，都能用上面 `mc.player` 的那些，再加上（v42）：

| | |
| --- | --- |
| `name`、`bot` | 叫什么；是不是没有人坐在键盘前（叫来的那种） |
| `guest`、`ping` | 是不是从别的窗口、别的电脑来做客的；他的消息一个来回多少毫秒，不是客人的是 0（v46） |
| `dimension`、`changeDimension(维度, { x, y, z }?)` | 在哪个维度；去另一个，谁都能去，不只是你（v47） |
| `vehicle`、`dismount()` | 坐着的船、车、马（v48），没坐着是 `null`：`type` `x y z` `vx vy vz` `riders`、`seat`（第几个位子，0 是最前面）、`driving`（是不是他在开）、`setVelocity(x, y, z)`、`eject()`；请他下来，没坐着返回 `false` |
| `press({ forward, left, jump, sneak, sprint, dig, use })` | 一直按着哪些键，写哪个改哪个。`forward` 1 往前、-1 往后，`left` 1 往左、-1 往右；`dig` 是左键，`use` 是右键 |
| `click('left' \| 'right')`、`jump()` | 点一下鼠标、跳一下 |
| `lookAt(x, y, z)`、`select(第几格)` | 看过去；换快捷栏，0 到 8 |
| `follow(名字)`、`stop()` | 跟着谁走，`null` 是不跟了；松开所有的键 |
| `say(文字)`、`leave()` | 在聊天栏里说话；离开游戏 |

按键的那几个只能对叫来的人用，坐在键盘前的人自己按。他们和你走同一套规则：会饿、会摔、会死，挖方块一样要时间。
例子是 [buddy/](buddy/)：七十多行，教一个人跟着你、替你打怪、血少了吃面包，还有一个自己的界面。

### 自己的界面（v45）

```js
const menu = mc.openMenu(e.player, {
  title: '商店',
  rows: 2,                                   // 1 到 6 排，一排 9 格
  items: { 0: 'bread', 4: { item: 'diamond', count: 3, name: '买' } },
  onClick: ({ slot, right, shift, item, menu }) => {
    if (slot === 4) {
      e.player.give('diamond', 3)
      menu.set(4, null)
      menu.title = '卖完了'
    }
  },
  onClose: () => {}
})
```

点了哪格告诉你，格子里的东西拿不走。`menu` 有 `set(第几格, 物品)`、`title`、`open`、`close()`。
来做客的人也能用，脚本还是只在主人那边跑。没有人看着他的屏幕（叫来的人）、他死了、在睡觉，返回 `null`。

每个玩家还有：`screen` 是现在翻开着哪种界面（没有是 `null`），`closeScreen()` 合上它。

| 事件 | |
| --- | --- |
| `openScreen` | 要翻开一个界面了：`e.screen` 是 `inventory`、`crafting_table`、`chest`、`furnace`、`brewing`、`enchanting_table`、`anvil`、`grindstone`、`smithing_table`、`horse`、`trade`、`beacon`、`menu`，`e.x / y / z` 是那个方块；`cancel()` 就不开 |
| `closeScreen` | 合上了：`e.screen` |

`getMobs` 拿到的每只生物（v30）：

| | |
| --- | --- |
| `type`、`x y z`、`health`、`maxHealth` | 是什么、在哪、血量；读到的都是现在的 |
| `baby`、`size` | 是不是小的；史莱姆、岩浆怪多大（别的是 `null`） |
| `holding` | 右手拿着什么，空手是 `null`（v31） |
| `tame`、`sitting`、`variant` | 认主了没有（骆驼总是 `true`）；主人有没有叫它坐着，骆驼是它自己坐着没有（v50）；狼猫是哪种花色，`'snowy'`、`'calico'`……，羊驼是 `'creamy'`、`'white'`、`'brown'`、`'gray'`（v51），别的是 `null`（v39） |
| `stats` | 马、驴、骡的本事：`{ speed, jump, health }`，别的是 `null`（v39） |
| `profession`、`level` | 村民、僵尸村民是干什么的、几级（1 到 5），别的是 `null`（v40） |
| `trades` | 村民、流浪商人（v51）挂着的买卖，每条是 `{ want, and, give, uses, maxUses }`，`want.count` 是现在的价钱；别的是 `null`（v40） |
| `hunting`、`removed` | 在不在追玩家；死了、不在了是 `true` |
| `provoke()`、`calm()` | 惹它、让它算了。动物惹不起来，创造模式也惹不起来，返回 `false` |
| `setTame()`、`sit(on?)` | 让马狼猫、羊驼认玩家当主人（不发 `tame`）；让认了主的狼猫坐下、`sit(false)` 站起来（v39）；骆驼也行，正在坐下或者站起来的、泡在水里的、小的叫不动（v50）。做不到返回 `false` |
| `leashedTo` | 牵在谁手里：人的名字，拴在栅栏上是 `[x, y, z]`，跟着别的生物是 `'mob'`，没牵着是 `null`（v51） |
| `setLeash(to)` | `true` 牵到这个玩家手里，`[x, y, z]` 拴到那根栅栏上，`null` 解开（不掉绳子）。不发 `leash`。不能牵的、那里不是栅栏返回 `false`（v51） |
| `setStats({ speed, jump, health })` | 改马、羊驼的本事，写哪个改哪个。原版的马速度 0.11 到 0.34，跳 0.4 到 1，血 15 到 30（v39） |
| `setProfession(id)` | 给村民换个职业，原来挂着的都没了。不是村民、没有这种职业返回 `false`（v40） |
| `reputation()` | 玩家在这个村民心里的名声，越高越便宜；不是村民是 `null`（v40） |
| `saddled`、`setSaddled(on?)` | 装着鞍没有（马驴骡、猪、炽足兽、骆驼，别的是 `false`）；给它装上，`setSaddled(false)` 卸下来。小的、没驯服的马装不上，返回 `false`（v49） |
| `hurt(n)` | 掉 n 点血；刚挨过打的那半秒伤不到，返回 `false` |
| `setVelocity(x, y, z)` | 推一把（格 / tick） |
| `remove()` | 拿走，不掉东西 |

末影龙也在里面（v35），`type` 是 `minecraft:ender_dragon`：`provoke()` 让它去吐火球，`calm()` 让它回去绕圈，`hurt(n)` 算玩家打在头上，`hunting` 是正在吐火球或者冲过来。
战斗里的那条被 `remove()` 了，算打死，会开门。

例子是示例 mod 里的 `/sorry`：让 40 格以内的僵尸猪灵都消气。

方块、物品的名字不写命名空间就是 `minecraft:`。能写物品的地方都能写 `potion[potion_contents=swiftness]`（v26）。传错东西（不认识的方块、不是数字的坐标）会抛错。

### 出错了

- 脚本加载时抛错：这个 mod 登记的东西全部撤掉，聊天栏和 Mod 列表里显示错误，别的 mod 照常
- 事件、随机刻、命令里抛错：聊天栏里报一次（同一个地方不重复报），Mod 列表里显示，游戏照常；详细的错误在浏览器控制台里（报错的文件名是 `mods/<id>/main.js`）
- 死循环会让游戏卡住（脚本和游戏在同一个线程里）：在地址栏加 `?mods=` 打开（一个 mod 都不加载），在菜单里关掉它，再去掉 `?mods=`

## 加载哪些 mod

默认加载 `mods/` 下所有的和装的（关掉的除外）。地址栏 `?mods=rubies,foo` 只加载这几个，`?mods=` 一个都不加载。菜单里“Mod”一栏能看到加载了什么；
创造模式下点那里的物品，拿一组放进背包。

## 还不能做的

- 新的生物、新的方块形状、新的界面、新的盔甲
- 脚本里改原版方块、物品已有的行为以外的东西（比如怪物的 AI）
- 有资源包时 mod 方块也用 mod 自己的纹理（资源包里没有它的模型）
- 方块模型（`assets/<id>/models/`）：形状只能用上面那几种
- 装、删、开关 mod 后要重新加载页面
