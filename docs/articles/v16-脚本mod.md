# 用 TypeScript 复刻 Minecraft（v16）：脚本 mod

> 本文是 mc-replica 系列的第 v16 篇。v14、v15 的 mod 只能写数据：加方块、物品、配方、矿石，但方块不会“做”任何事。
> 这一版 mod 可以带一个 JavaScript 脚本：右键方块、挖、放、用物品、吃、打生物、每 tick 都有事件，能取消原版的动作；
> 能登记随机刻（方块自己慢慢变化）、加聊天栏命令、读写世界和玩家。
> 顺带有了随机刻系统（按原版的公式）和聊天栏（T 聊天、/ 输命令）。
> 示例 mod「魔法花园」：种魔豆，它自己慢慢长大，挖掉自动补种，魔杖能催熟、回血、打生物。
> 开发日志见 [../notes/v16-notes.md](../notes/v16-notes.md)，写 mod 的说明见 [mods/README.md](../../mods/README.md)。

![](images/v16/01-garden.jpg)

*魔法花园：豆芽、豆苗、豆丛三个阶段。左下角是 `/help` 列出的命令：前五条是内置的，`/garden`、`/grow` 是魔法花园加的，`/where` 是浏览器测试里装的另一个 mod 加的。*

## 一、这一版做了什么

| 内容 | 文件 |
| --- | --- |
| 脚本宿主：运行脚本、`mc` 对象、事件、命令、出错处理 | `src/mod/script.ts`（新） |
| 随机刻 | `src/terrain/randomTick.ts`（新） |
| 在游戏里发事件、给脚本的接口 | `src/control/index.ts` |
| 聊天栏 | `src/ui/index.ts`、`index.html`、`src/style.css` |
| mod 包里的脚本、装的时候提示 | `src/mod/content.ts`、`loader.ts`、`package.ts`、`boot.ts`、`src/ui/index.ts` |
| 示例 mod「魔法花园」 | `mods/garden/`（新） |
| 测试 | `tests/scripts.test.ts`（新） |

## 二、先定的一件事：脚本在哪儿跑

两条路：

- **主线程，和游戏一起跑**：脚本直接调游戏的函数，事件同步处理——右键方块时脚本当场决定要不要取消原版的动作。Java 版的 Forge、Fabric 都是这样：mod 和游戏是同一个程序。
- **沙箱 Worker**：脚本在单独的 Worker 里，碰不到页面和存档。但 Worker 和主线程只能发消息，事件全变成异步的：
  玩家右键门的那一刻，主线程得先把门开了（或者等一帧），脚本的“取消”要晚一个 tick 才到。整个 API 都要设计成消息，工作量大约翻倍。

选了主线程。“能取消原版动作”是事件系统最有用的部分（不让放 TNT、挖豆丛改成自动补种），异步做不到。
代价是脚本能做游戏能做的任何事，所以在游戏里装带脚本的 mod 时会先弹一个确认框说清楚，Mod 列表里也标着“带脚本”。
自带的 mod（仓库 `mods/` 下的）是构建时打包进去的，不问。

![](images/v16/03-mods.jpg)

## 三、运行脚本

`mod.json` 加一个字段 `"script": "main.js"`。自带的 mod 在构建时用 `import.meta.glob('/mods/*/**/*.js', { query: '?raw' })` 按文本读进来；
装的 mod 在打包时（`packageFromFiles`）读进 `ModPackage.script`，和别的东西一起存进 IndexedDB。

游戏的模块都加载好、界面也建好以后（脚本出错要在聊天栏里显示），`game.ts` 按 mod id 的顺序运行每个脚本：

```ts
const fn = new Function('mc', `"use strict";${m.script}\n//# sourceURL=mods/${id}/${m.manifest.script}`)
fn(this.api(m))
```

- 每个 mod 拿到自己的 `mc` 对象，所以登记的事件、命令知道是哪个 mod 的（出错时报谁的错、命令的命名空间）
- `"use strict"` 和源代码放在同一行，报错的行号和文件里的对得上；`sourceURL` 让浏览器控制台、调试器里显示 `mods/garden/main.js`，能直接下断点
- 脚本跑到一半抛错：把这个 mod 已经登记的事件、随机刻、命令全部撤掉。只生效一半比完全不生效更难查

为什么不用 `<script type="module">` 或者 `import()`？那样脚本能 `import` 别的文件，但要给每个文件造一个 Blob URL、处理相对路径，
而且模块的顶层错误不好归到具体的 mod。一个 mod 一个文件先够用。

## 四、事件

| 事件 | 在哪儿发 | 能取消 |
| --- | --- | --- |
| `useBlock` | 右键方块，在原版的开门、开箱子、放方块之前 | 原版的都不做 |
| `placeBlock` | 放方块，状态算好、检查完不会卡进身体以后，写进世界之前 | 不放 |
| `breakBlock` | 挖掉方块之前（创造模式点一下、生存模式挖完） | 不挖掉、不掉东西、工具不掉耐久 |
| `useItem` | 右键没用在方块上：吃、拉弓、穿盔甲之前 | 不吃、不拉弓 |
| `eat` | 吃完 | — |
| `attack` | 左键打生物，伤害算完、还没扣血 | 当没打（攻击冷却也不重置）；还能改 `e.damage` |
| `tick` | 每个游戏 tick，动物、地形之后 | — |
| `chat` | 聊天栏里说话（不是命令） | 不显示 |

这些位置都是 Forge 对应事件的位置（`RightClickBlock`、`EntityPlaceEvent`、`BreakEvent`、`RightClickItem`、`LivingEntityUseItemEvent.Finish`、`AttackEntityEvent`、`ServerTickEvent`、`ServerChatEvent`）。
`useBlock` 在按着 Shift 时也发——原版按 Shift 时不“用方块”、直接放，但这个判断留给脚本（`mc.player.sneaking`）。

事件对象的 `cancelled` 是个 getter，`cancel()` 改它。一开始写成了 `Object.assign(payload, { get cancelled() {…}, cancel() {…} })`，
测试里取消永远不生效：`Object.assign` 会把 getter **读一次**、把结果 `false` 当成普通属性抄过去。改成 `Object.defineProperties`。

几个 mod 听同一个事件时按顺序调，前面的取消了，后面的照样被调，能从 `e.cancelled` 看到。这点和 Forge 不一样：Forge 默认不再通知后面的监听者，要在登记时写 `receiveCanceled = true` 才收得到。我们图简单都调，让后面的自己看。
没有 mod 听的事件，游戏这边连事件对象都不造（`listens()`），所以没有脚本 mod 时这一版不多花时间。

在 `Control` 里加事件是几行的事，比如挖方块：

```ts
if (this.scripts?.listens('breakBlock') && this.scripts.emit('breakBlock', { x: t.x, y: t.y, z: t.z, block: blockInfo(type), item: this.heldInfo() }).cancelled) return
```

`attack` 稍微挪了一下原来的代码：以前一进 `attack()` 就把攻击冷却清零，现在要等事件没被取消以后再清，取消了的那一下不算打过。

## 五、脚本看到的世界

脚本不直接碰 `Terrain`、`Inventory`，而是通过一个很小的接口 `GameBridge`（`Control.scriptBridge()` 实现）：
读写方块（状态编号）、掉落物、给物品、玩家、消息、加载着的区块、时间。`mc` 对象在它上面包一层，换成脚本好用的形式：

- 方块是 `{ id: 'minecraft:oak_stairs', props: { facing: 'east', half: 'top', … }, state: '完整的名字' }`。状态编号每次启动都可能变（v14 讲过：mod 的方块接在后面），脚本只见名字
- `setBlock` 走的是玩家放方块时的那个 `updateBlock`：会通知邻居，门、栅栏、红石照常反应
- 物品是 `{ id, count }` 的快照；改背包要用 `mc.player.give`、`consumeHeld`（生存模式才少，和原版一样）
- 不写命名空间就是 `minecraft:`；不认识的方块、物品、不是数字的坐标都抛错，错误信息写清楚是什么（会显示在聊天栏里）

这个接口的另一个用处是测试：`Control` 要 three.js 和浏览器，测试里给 `ScriptHost` 一个假的 `GameBridge` 就行（第九节）。

## 六、随机刻

原版的作物长大、草蔓延、树叶腐烂、冰融化都靠随机刻。原版 `ServerLevel.tickChunk`：

```java
for (LevelChunkSection section : chunk.getSections()) {
  if (section.isRandomlyTicking()) {                // 这个 section 里有会随机刻的方块
    for (int i = 0; i < randomTickSpeed; i++) {     // gamerule，默认 3
      BlockPos pos = this.getBlockRandomPos(x, y, z, 15);
      BlockState state = section.getBlockState(...);
      if (state.isRandomlyTicking()) state.randomTick(this, pos, this.random);
```

挑位置用的不是 `Random`，而是一个线性同余：

```ts
this.randValue = (Math.imul(this.randValue, 3) + 1013904223) | 0
const k = this.randValue >> 2
return [k & 15, (k >> 16) & 15, (k >> 8) & 15]
```

`Math.imul` 和 `| 0` 让乘法、加法都按 32 位整数回绕，和 Java 的 `int` 一样；`randValue` 的初值是一个随机数（原版 `RandomSource.create().nextInt()`）。
哪些区块：区块中心离玩家水平距离小于 128 格。1.21.4 里随机刻只在“刷怪候选区块”里跑（`ChunkMap.forEachSpawnCandidateChunk`），
过滤条件是有玩家离区块中心 `(x·16 + 8, z·16 + 8)` 的距离平方 `< 16384`。这两处都对着 1.21.4 服务端 jar 的字节码核对过（混淆后的类名见日志）。

原版跳过 section 靠一个计数（`tickingBlockCount`）。我们没有这个计数，看调色板：调色板里没有会随机刻的状态就跳过。
调色板只增不减（挖掉的方块还留在里面），所以这是“可能有”，挑中以后还会再看那一格。

每格方块平均 4096 / 3 ≈ 1365 tick（68 秒）被挑中一次。测试里跑了 8 万多 tick 数每格被挑中几次：平均正好 60，但最少 24、最多 111，
比真随机（大约 33..90）散得多——原版的 LCG 低位质量不好。这是原版的行为，测试里只检查总数和“每格都挑得到”。

原版方块自己的随机刻行为（小麦长大要看光照和耕地湿度、草蔓延要看上面的光……）这一版没做，
所以现在会随机刻的只有脚本用 `mc.onRandomTick` 登记的方块；一个都没登记时整个跳过。

## 七、聊天栏和命令

T 打开聊天栏，/ 打开时先填好一个 `/`（原版的两个按键）。打开时松开鼠标、输入框拿到焦点；回车发送，Esc 取消，上下键翻以前输入的。
有两个小坑：

- 按 T 的 `keydown` 里打开输入框、给它焦点，紧接着的 `keypress` 会把这个“t”打进输入框——要 `preventDefault()`
- 松开鼠标会触发“暂停，显示菜单”（v10 起的 unlock 处理），聊天栏打开时要跳过，和打开背包一样

不以 `/` 开头的是说话：发 `chat` 事件，没被取消就显示 `<玩家> 你好`。以 `/` 开头的按空格分开，第一个是命令名。
内置了几个原版命令的子集：`/help`、`/give`、`/tp`（支持 `~` 相对坐标）、`/time set|query`、`/gamerule randomTickSpeed`。
`/time set` 的 day / noon / night / midnight 是原版 `TimeCommand` 的 1000 / 6000 / 13000 / 18000。

mod 加的命令总能用 `/<mod id>:<名字>` 调；短名字 `/<名字>` 先到先得，内置的最先——和原版的 `/minecraft:give` 一个意思。

![](images/v16/02-chat.jpg)

## 八、出错

主线程跑脚本，最要紧的是一个 mod 写错了不能把游戏带崩：

- 加载时抛错：撤掉这个 mod 登记的所有东西，别的 mod 照常加载
- 事件、随机刻、命令里抛错：`try/catch` 包着每一次调用，聊天栏里报一次——同一个 mod 同一个地方只报一次，`tick` 里每 tick 都抛错也不会刷屏；
  Mod 列表里显示“脚本出错：tick：……”；完整的错误（带 `mods/garden/main.js:行号`）在控制台
- 死循环防不了：主线程卡住，页面不响应。这时用地址栏的 `?mods=`（v14 起就有）一个 mod 都不加载，打开菜单关掉它

## 九、示例 mod「魔法花园」

`mods/garden/`：三个方块（魔豆芽、魔豆苗、魔豆丛，交叉形状，豆丛发一点光）、两个物品（魔豆、魔杖）、两个配方、三张战利品表，加一个 120 行的 `main.js`：

| 用到的 | 做什么 |
| --- | --- |
| `useBlock` | 拿着魔豆右键泥土、草方块的**顶面**：种一棵豆芽；拿着魔杖右键豆芽、豆苗：长一级 |
| `onRandomTick` | 豆芽 → 豆苗 → 豆丛，每次被挑中 1/3 的机会（长满大约 7 分钟） |
| `breakBlock` | 挖豆丛：取消原版的挖掉，掉 2~4 颗魔豆、原地留一棵豆芽（自动补种）；按住 Shift 照常挖，走战利品表 |
| `useItem` + `tick` | 魔杖对着空气右键：回 2 颗心，冷却 2 秒（tick 里倒数） |
| `attack` | 魔杖打生物：伤害改成 6 |
| `eat` | 吃面包 1/5 的机会吃出一颗魔豆 |
| `command` | `/garden` 领 16 颗魔豆和一根魔杖；`/grow [半径]` 周围的魔豆一下子长成豆丛 |

## 十、测试

`tests/scripts.test.ts`（13 个）。`ScriptHost` 接的是假的 `GameBridge`：方块存在真的 `Chunk` 里（3×3 个区块的小岛，随机刻要遍历它们），玩家、背包、聊天栏是几个简单的对象。

- 随机刻：挑格子的公式和原版对照（用 BigInt 按 Java 的 int 规则算，6 个种子各 50 步，包括 ±2³¹ 附近）；每个 section 正好挑 `speed` 格；空气 section 跳过且 LCG 不多走；128 格的边界；8 万 tick 的分布
- 魔法花园：每个事件、随机刻、两个命令都走一遍（`Math.random` 临时换成固定值）；检查随机刻只动豆子、石头一格没变
- 内置命令、聊天、不认识的命令
- 写错的脚本：事件里每 tick 抛错只报一次、后面的 mod 照常；加载到一半抛错撤掉已登记的；不存在的事件名；API 传错参数
- 命令重名、`mc.world` 的读写、按堆叠分组掉东西；mod 包里的脚本（zip 里读出来、写了但没有文件、路径带 `..`）

浏览器里（Playwright）用真的鼠标事件、真的键盘打字走了一遍：生存模式种魔豆（魔豆 5 → 4）、侧面种不上、魔杖催熟两次、挖豆丛补种并掉 2~4 颗、
按 Shift 挖掉豆芽掉 1 颗（战利品表）、装一个带脚本的 zip（弹出确认框）后不许放 TNT 但石头能放、魔杖回血和冷却提示、魔杖打猪 10 → 4、
吃面包吃出魔豆、按 T 和 / 打 `/garden`、`/gamerule`、`/where`、说话被拦下、随机刻速度 1000 时 8 棵豆芽 3 秒内全长成豆丛、Esc 关掉聊天栏。

全部测试 296 个，285 个通过、11 个跳过（要原版 jar 或服务端的），0 个失败。

## 十一、还不能做的

- 脚本不能加新的生物、方块形状、界面
- 原版方块自己的随机刻（下一版 v17 的计划）
- 一个 mod 只能有一个脚本文件（不能 `import`）
- 脚本里的状态（比如魔杖的冷却）不存档；要存的东西现在只能放进世界的方块里
