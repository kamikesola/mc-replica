# 用 TypeScript 复刻 Minecraft（v14）：注册表和 mod

> 本文是 mc-replica 系列的第 v14 篇。从这一版起，玩家可以自己扩展游戏：一个 mod 是 `mods/` 下的一个文件夹，
> 在 `mod.json` 里声明方块、物品、像素画纹理，在 `data/` 下放原版格式的配方、战利品表、方块标签、世界生成文件。
> 游戏启动时先读 mod，再建方块表、物品表——原版和 mod 走同一套注册流程。示例 mod「红宝石」加了 4 个方块、5 个物品、7 个配方和一种矿石。
> **装了 mod 以后，原版的地物位置一格都不变**（同一个区块带 / 不带 mod 生成，逐格比较）。开发日志见 [../notes/v14-notes.md](../notes/v14-notes.md)。

![](images/v14/01-rubies.jpg)

*示例 mod 的方块：红宝石矿石、深层红宝石矿石、红宝石块、红宝石灯（会发光），右边是原版的钻石矿石和石头。快捷栏里是 mod 的物品。*

## 一、这一版做了什么

| 内容 | 文件 |
| --- | --- |
| mod 的格式、当前加载的 mod、合并标签、命名空间工具 | `src/mod/content.ts`（新） |
| 读仓库里的 mod（`?mods=` 选择） | `src/mod/loader.ts`（新） |
| 两步启动：先 mod，再游戏 | `src/main.ts`（新）、`src/game.ts`（原来的 main.ts） |
| Worker 也两步启动 | `src/terrain/worker/generate.ts`（新）、`worker.ts`（原来的 generate.ts）、`pool.ts` |
| 方块、状态、碰撞箱、破坏时间、要工具 | `src/terrain/blocks.ts`、`states.ts` |
| 光照、爆炸抗性 | `src/terrain/light/LightEngine.ts`、`src/entity/explosion.ts` |
| 像素画纹理 | `src/terrain/textures/painters.ts` |
| 方块标签、工具 | `src/terrain/worldgen/feature/tags.ts`、`src/items/tools.ts` |
| 物品、名字 | `src/items/items.ts` |
| 合成、烧炼配方，战利品表 | `src/items/recipes.ts`、`smelting.ts`、`lootLoader.ts`、`loot.ts` |
| 世界生成：mod 的数据包、群系修改器 | `src/terrain/worker/datapacks.ts`、`pipeline.ts`、`worldgen/feature/biomeModifier.ts`（新） |
| 菜单里的 mod 列表、mod 物品的图标 | `src/ui/index.ts`、`icons.ts`、`index.html` |
| 示例 mod、写 mod 的说明 | `mods/rubies/`、`mods/README.md` |

## 二、为什么要先有注册表

到 v13 为止，方块、物品都是“写死”的：方块表在 `blocks.ts` 加载时从原版导出的 `blockList.json` 建好，
状态编号、碰撞箱、光照、纹理……几十张按状态编号的表都在各自的模块里，模块一加载就算好。
Worker 里也一样，每个 Worker 加载同样的模块、建同样的表。想加一个方块，只能改这些文件。

原版 Java 版的做法是**注册表**：游戏启动时有一个“注册阶段”，`Blocks`、`Items` 这些类把原版的东西一个个注册进去，
注册完冻结，再分配编号。Forge、Fabric 能让 mod 加方块，就是因为 mod 也能在这个阶段往注册表里加东西。

这一版照这个思路改，但没有把几十张表都改成“运行时才建”——那样每个用到它们的地方都要改。办法是**调整启动顺序**：

```text
v13：main.ts ──import──► blocks.ts（建表）、items.ts（建表）……

v14：main.ts ──► setMods(读到的 mod) ──► import('./game') ──► blocks.ts（建表时读 mod，原版在前、mod 接在后面）……
```

`mod/content.ts` 不 import 任何游戏模块，所以 `main.ts` 能在游戏模块加载之前先把 mod 交给它。
各个表在加载时问它“有哪些 mod 方块、mod 物品、mod 标签”，把它们接在原版后面。所有用到这些表的代码一行都不用改，
它们看到的只是表里多了几行。`setMods()` 只能在表建好之前调用，晚了会直接报错，避免“有的表有 mod、有的没有”。

**编号每次启动重新分。** 原版方块的编号不变（`BlockType.stone` 还是 1），mod 方块接在后面；
但非默认状态的编号是从“方块总数”往后排的，多一个 mod 方块，原版的非默认状态编号都会往后挪。
这没关系：存档（v8 起）存的是完整状态名（`minecraft:oak_log[axis=x]`），读的时候再按名字换成编号。
同一个存档换了 mod、甚至卸掉 mod 都能打开；卸掉的 mod 的方块读进来是空气（和读不认识的原版方块一样，F3 里有计数）。

## 三、Worker 也要知道

地形生成、光照、网格都在 Worker 里算，它们用的也是这些表。Worker 的入口也拆成两步：

```text
pool.ts 建 Worker ──► postMessage({ mods }) ──► generate.ts：setMods(mods) ──► import('./worker')（原来的 Worker 代码）
```

加载期间到的请求先排队，加载完按顺序处理。mod 的内容全是纯数据（JSON），所以能原样 `postMessage` 过去——
这也是这一版的 mod 只能写数据、不能写代码的原因之一（函数没法传给 Worker）。

## 四、mod 能注册什么

`mod.json` 里的方块定义（写法见 `mods/README.md`）补全默认值以后，分到各张表里：

| mod.json | 进了哪里 |
| --- | --- |
| `id`、`properties` | `BLOCKS`、`BLOCK_BY_NAME`、状态表（`states.ts` 把 mod 的属性和原版 `stateDefs.json` 放在一起） |
| `shape`、`height` | 实心表、网格的形状；碰撞箱：完整方块是 1 号形状，薄片找一个一样高的原版碰撞箱 |
| `hardness`、`requiresTool` | `HARDNESS`、`NEEDS_TOOL`（挖掘时间、空手挖不掉东西） |
| `resistance` | 爆炸抗性 |
| `light`、`lightBlock` | `LIGHT_EMISSION`、`LIGHT_BLOCK`（Worker 里的光照引擎也用） |
| `textures` | 纹理数组的新层 |
| `item` | 物品表（同名的方块物品） |

物品（`items`）进物品表，名字（`name`）给界面显示。原版物品没有翻译文件，显示的是从 id 拼出来的英文名；mod 写了中文名就用中文名。

**命名空间。** 以前代码里有十几处默认所有东西都是 `minecraft:`（`item.slice(10)`、`` `minecraft:${名字}` ``、
`'minecraft:'.replace(…'minecraft:blocks/')`）。物品 ↔ 方块、战利品表的名字、图标这几处改成按命名空间处理：
`rubies:ruby_ore` 的战利品表是 `rubies:blocks/ruby_ore`。只在原版专用逻辑里出现的（比如红石、放置规则按原版名字判断）不受影响。

## 五、像素画纹理

没有资源包时，游戏的纹理全是 `painters.ts` 用代码画的。mod 不能写代码，所以纹理写成像素画：16 行、每行 16 个字符，字符在调色板里查颜色。

```json
"rubies:ruby_ore": { "base": "stone", "palette": { "R": "#f05a66", "r": "#c4232f", "d": "#7c0f19" },
                     "rows": ["................", "..dr............", "..dRr......dr...", "…共 16 行"] }
```

`base` 是底图：先按底图的画法画（种子也用底图的名字算，画出来和石头纹理一模一样），再把像素画涂上去，`.` 留着底图。
所以红宝石矿石是“石头 + 红点”，深层的是“深板岩 + 同样的红点”，只写一次图案。

没有底图时 `.` 是透明的。这套纹理里 alpha < 255 的像素有特别的意思（表示“这里要按群系染色”，草和树叶用），
所以像素画只认完全透明和完全不透明；有透明像素的纹理标成镂空（`CUTOUT`），和花草一样画。物品图标就用这一层画成平面图标。

## 六、数据：配方、战利品表、标签

这些本来就是原版的数据包格式（v10 起战利品表、v10.1 起配方都从原版 jar 导出），mod 直接写同样的 JSON：

- **配方**：`minecraft:crafting_shaped` 等合成配方并进配方表；`smelting` / `blasting` / `smoking` 并进熔炉的表
- **战利品表**：按名字登记，挖到 mod 方块时和原版一样按需读取。示例的矿石照原版钻石矿石写：精准采集掉矿石本身，否则掉红宝石（时运加成、爆炸衰减）
- **方块标签**：和原版的合并（原版数据包的规则：不写 `replace` 就是追加）

标签有一个坑：工具用的 `tools.json` 里，原版的标签是**展开过的**——`incorrect_for_stone_tool` 直接列出了所有要铁镐、钻石镐的方块，
没有保留“它包含 `#needs_iron_tool`”这层关系。mod 往 `needs_iron_tool` 里加红宝石矿石，展开过的 `incorrect_for_stone_tool` 不会自己跟着变。
所以 `content.ts` 记了原版 1.21.4 里这几条包含关系（木、金、石、铁四个 `incorrect_for_*_tool` 包含哪些 `needs_*_tool`），
mod 加进被包含的标签时，也加进包含它的标签。测试里：石镐、木镐、金镐挖不出红宝石矿石，铁镐、钻石镐能。

## 七、世界生成：群系修改器

地物（`configured_feature`、`placed_feature`）是原版数据包格式，mod 的 `data/` 作为一个数据包排在原版后面加载。难的是**怎么让它出现在已有的群系里**。

原版的群系文件里写着每个生成阶段有哪些地物。原版数据包要加地物，只能把群系文件整个复制一份改——两个 mod 都改平原，后加载的会把前一个覆盖掉。
NeoForge 为此加了“群系修改器”，我们照这个思路做了一个最小的版本：

```json
{ "type": "add_features", "biomes": "#minecraft:is_overworld", "features": ["rubies:ore_ruby"], "step": "underground_ores" }
```

生成区块时，每个群系的地物列表先用修改器处理一遍，再交给 v5 的地物排序（原版 `FeatureSorter`）。群系标签没有读进来，
`is_overworld` / `is_nether` / `is_end` 按正在生成的维度判断。

**原版的地物位置会不会变？** 原版每个地物的随机数种子由“装饰种子 + 它在这个阶段里的序号 + 阶段”决定。
修改器把 mod 的地物加在阶段列表的**最后**，每个群系都一样，排序以后原版地物的序号不变，所以它们的随机数、位置都不变。

测试照这个思路验证：子进程分别不带 mod、带“地物一格都不放”的 mod（`count` 改成 0）、带真正的 mod 生成同样的区块，逐格比较：

- 地物不放东西时，和不带 mod 一模一样——加进去的地物没有挤动原版的任何东西
- 真正的 mod：区块 0,0 只差在红宝石矿石上，而且都是替换了石头 / 深板岩 / 凝灰岩
- 区块 3,-2 是繁茂洞穴，后面的苔藓、黏土地物只能替换石头类方块，红宝石矿石占了几格，它们放的地方跟着变了。原版装别的矿石 mod 也一样

## 八、菜单里的 mod

![](images/v14/02-menu.jpg)

菜单多了“Mod”一栏：加载了哪些 mod、各注册了多少方块、物品、配方。创造模式下点物品，拿一组放进背包（游戏还没有创造模式物品栏，先用这个代替）。
地址栏 `?mods=rubies` 只加载这几个，`?mods=` 一个都不加载，不写就全部加载。

## 九、还没做的

- **在游戏里加载 mod**：现在 mod 要放进仓库的 `mods/` 再构建（和 `datapacks/` 一样）。v15 改成在游戏里拖进 zip，存在浏览器里
- **自定义行为**：右键方块做什么、每 tick 做什么、新的生物、新的方块形状，要写代码（v16 的脚本 mod）
- 资源包：有资源包时 mod 方块也用像素画（资源包里没有它的模型）；mod 还不能带 PNG 纹理和方块模型
- 群系修改器只有 `add_features`，群系标签只认三个维度标签
