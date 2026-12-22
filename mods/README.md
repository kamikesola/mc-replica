# 写一个 mod

mc-replica 的 mod 是 `mods/` 下的一个文件夹，不用写代码：在 `mod.json` 里声明方块、物品、纹理，
在 `data/` 下放原版格式的数据包文件（配方、战利品表、方块标签、世界生成）。示例见 [rubies/](rubies/)（红宝石）。

启动时游戏先读 mod，再建方块表、物品表：mod 的东西和原版走同一套注册流程，接在原版后面。
存档里按名字存方块（`rubies:ruby_ore`），装上、卸掉、换 mod 都不会让别的方块错位；卸掉 mod 后，它的方块读进来是空气。

> mod 只能写数据（JSON 和 PNG）。写 JavaScript 加自定义行为是 v16。
>
> 两种用法：放进仓库的 `mods/` 再构建（自带的 mod），或者打成 zip 在游戏菜单里装（v15，见下面的“在游戏里装”）。

## 文件夹

```text
mods/<id>/
  mod.json
  data/
    <id>/recipe/*.json                         合成、烧炼配方
    <id>/loot_table/blocks/*.json              方块挖掉掉什么
    <id>/worldgen/configured_feature/*.json    地物
    <id>/worldgen/placed_feature/*.json        地物放在哪
    <id>/worldgen/biome_modifier/*.json        把地物加进已有的群系（我们的扩展，原版没有）
    minecraft/tags/block/*.json                往原版标签里加方块（用镐挖、要铁镐……）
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
    { "id": "rubies:ruby_ore", "name": "红宝石矿石", "textures": "rubies:ruby_ore", "hardness": 3, "resistance": 3, "requiresTool": true },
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
| `light` | 发光亮度 0..15 | 0 |
| `lightBlock` | 挡光 0..15 | 完整方块 15，其他 0 |
| `properties` / `default` | 方块状态的属性：`{ "lit": ["false", "true"] }` | 没有 |
| `item` | 自动注册同名的方块物品；`false` 不注册，`{ "maxStack": 16 }` 改堆叠数 | true |

### 物品

`{ "id", "name", "maxStack"（默认 64）, "texture"（默认和 id 同名的纹理） }`。方块物品不用写，方块自动带一个。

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

- **配方** `recipe/`：`minecraft:crafting_shaped`、`crafting_shapeless`、`crafting_transmute`、`smelting`、`blasting`、`smoking`。原料写物品 id、id 的列表或 `#物品标签`
- **战利品表** `loot_table/blocks/<方块名>.json`：方块 `<ns>:<名字>` 用 `<ns>:blocks/<名字>`。没有表时挖掉的方块掉它自己
- **方块标签** `tags/block/`：`{ "values": [...] }`，和原版的标签合并（不覆盖）。挖掘用到的：
  `minecraft:mineable/pickaxe`（axe、shovel、hoe）决定用什么工具挖得快；
  `minecraft:needs_stone_tool` / `needs_iron_tool` / `needs_diamond_tool` 决定至少要什么等级（配合 `requiresTool`）
- **世界生成** `worldgen/configured_feature/`、`worldgen/placed_feature/`：和原版数据包一样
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

## 加载哪些 mod

默认加载 `mods/` 下所有的和装的（关掉的除外）。地址栏 `?mods=rubies,foo` 只加载这几个，`?mods=` 一个都不加载。菜单里“Mod”一栏能看到加载了什么；
创造模式下点那里的物品，拿一组放进背包。

## 还不能做的

- 自定义行为（右键方块做什么、每 tick 做什么）、新的生物、新的方块形状（v16 的脚本 mod）
- 有资源包时 mod 方块也用 mod 自己的纹理（资源包里没有它的模型）
- 方块模型（`assets/<id>/models/`）：形状只能用上面那几种
- 装、删、开关 mod 后要重新加载页面
