# 架构说明（v6）

## 整体：和原项目一样，一个模块一个类

```ts
// src/main.ts
const core = new Core()                               // 场景、相机、渲染器
const player = new Player()                           // 玩家参数
const terrain = new Terrain(scene, camera)            // 区块
const control = new Control(scene, camera, player, terrain)  // 键盘、鼠标、相机；control.realm 是世界，control.me 是现在操作的人（v42）
const ui = new UI(core, terrain, control)             // 菜单、HUD、调试

terrain.init(seed, settings)                          // 让 Worker 换种子

;(function animate() {
  requestAnimationFrame(animate)
  control.update(dt)   // 1. 累计时间，满 0.05 秒跑一个 tick（按键 → 原版移动公式 → 碰撞）；插值放相机；射线选方块
  terrain.update()     // 2. 按玩家位置加载 / 卸载区块
  ui.update()          // 3. 刷新 FPS、物品栏、F3、噪声图
  renderer.render(scene, camera)
})()
```

模块之间的依赖是单向的：`UI → Control → Terrain`，`Control → Player`。Terrain 不知道玩家和界面的存在。v42 起 Control 中间又分了三层，见“好几个人（v42）”。v43 起 Terrain 分成两半：`terrain/ground.ts` 的 `Ground` 是地本身，不碰 three，`Terrain` 在它上面加了网格和镜头；`control/` 下的规则只认 `Ground`。

## 一个区块是怎么来的

```text
 Terrain.update()                         主线程
   │ 视距内缺哪个区块？离玩家最近的先要
   ▼
 ChunkGenerator.chunk(cx, cz)             terrain/generator.ts（v10.2，主线程调度）
   │ 拆成三种 Worker 任务（terrain/worker/tasks.ts），依赖好了才排队，按离玩家的距离发给空闲的 Worker：
   │   proto     周围 3×3 每个区块的原型（下面的 1 ~ 2.2）
   │   decorate  周围 3×3 每个区块的装饰（2.3，还要先有同一装饰区域里排在前面的装饰）
   │   assemble  原型 + 装饰 → 最终区块（2.3 叠加 ~ 3）
   │ 原型和装饰算好后存在主线程，谁要用就发给谁：每样只算一次
   ▼
 generate.ts → protoTask / decorateTask / assembleTask   （内部仍是 ChunkSource + generateChunk）
   │ 1. NoiseChunk 算 final_density       ← terrain/worldgen（v0 的核心成果）
   │    > 0 石头（或矿脉，v5）；≤ 0 交给含水层：空气 / 水 / 岩浆 / 石头墙（v3）
   │ 2. 地表（v4）：原版 surface_rule（SurfaceSystem）按生物群系换成草 / 土 / 沙 / 陶瓦 / 雪……
   │    没有 surface_rule 的 noise_settings（demo）仍用 v0~v3 的临时规则
   │ 2.2 雕刻器（v5.1）：洞穴、峡谷，周围 ±8 个区块起头的都算（v5.2 起下界也有）
   │ 2.3 地物（v5 / v5.1）：周围 3×3 个区块放的地物叠上来（见文末“区块的生成流程”）
   │ 2.5 每一列草 / 树叶 / 水的颜色：周围 5×5 列的生物群系颜色取平均，随区块一起传回主线程
   │ 3. 每 16 层切一个 section：
   │    PalettedContainer.fromValues()    ← terrain/chunk（调色板 + 位压缩）
   ▼
 { sections[24], blocks（不压缩）, tints }  （ArrayBuffer 直接转移，不复制）
   ▼
 Terrain.onChunk()                         主线程
   │ 还原成 Section，留一份不压缩的 flat；被玩家改过（edits）的写回去
   ▼
 Terrain.update()：周围 8 个区块都生成好了？（v6）
   ▼
 WorkerPool.call('light', {chunks: 3×3 份 flat})
   ▼
 generate.ts → meshChunk()                terrain/worker/surface.ts
   │ lightChunk()：3×3 个区块一起算天空光、方块光   ← terrain/light/LightEngine.ts
   │ meshSection() 贪婪网格 + 平滑光照              ← terrain/mesh/mesher.ts
   ▼
 { light（18×18 列）, meshes[24] }
   ▼
 Terrain：每个 section 生成一个 THREE.Mesh 加进场景；算的时候方块变了就作废重来
```

挖 / 放方块时：`Control` 用射线找到方块 → `Terrain.setBlock()` 改 section、记进 `edits` → 光照增量更新（`light/LightUpdater.ts`，v6）→ 在主线程重建这个方块周围 3×3×3、以及亮度变了的格子周围涉及的 section（可能跨区块）。

每帧（v6）：`Sky.update()` 按时间算光照贴图、天空色、雾色 → 先用单独的相机画天空（清屏色 = 雾色）→ 清深度 → 画地形。

## 区块的存储（v1）

```text
Chunk（16×16×384）
 └─ sections[24]：Section（16×16×16）
     ├─ nonAir           非空气方块数，0 时整段跳过
     └─ PalettedContainer
         ├─ bits = 0     单值：只有 palette[0]
         ├─ bits 4..8    间接：palette + BitStorage（存调色板下标）
         └─ bits > 8     直接：BitStorage 存方块状态编号（v7 起 12 位）
```

段内下标 `(y * 16 + z) * 16 + x`，和原版相同。`Chunk.index()`（整根柱子内的编号）只给 `edits` 当 key 用。

## 方块状态（v7）

每一格存的是**状态编号**（`Uint16`），不是方块编号。规则（`terrain/states.ts`）：方块 b 的默认状态编号就是 b；
其余状态排在所有方块后面，同一方块内部的顺序和原版状态 ID 一样。所有表（`SOLID`、`SHAPE`、`FACE_TEXTURES`、`FLUIDS`、
`LIGHT_BLOCK`……）都按状态查，长度 = `STATE_COUNT`；`BLOCK_OF[状态]` 是它的方块。
地物用字符串传状态（`minecraft:oak_log[axis=x]`，属性按名字排序，和原版存档一样），`WorldGenLevel.setBlock` 负责换成编号。
区块和周围 8 个都生成后有一步“落定”（`worldgen/feature/settle.ts`，目前是树叶的 distance），在 Worker 的 `light` 里和光照一起做。

## 原版全部方块（v8.1）

`blocks.ts` 里手写的 234 种（编号从 v1 起就定了）后面，按原版注册顺序接上其余的方块（`blockList.json`），一共 1109 种（含流体的各个状态）、27816 个状态，
调色板直接模式 15 位。新方块的属性全部来自原版：属性和取值（数据报告），光照、碰撞箱、破坏时间（`BlockDump.java` 从服务端导出），样子（资源包的模型）。
按状态的数据都按原版的状态顺序存，`states.vanillaIndex` 把我们的状态换算成原版的下标。玩家的碰撞用 `COLLISION`（`control/shapes.ts` 的 `collisionBoxes`）。

## 放方块（v9）

`terrain/placement.ts`，纯函数，世界通过 `PlaceWorld.get` 读：`placement` 算出要写的格子（门、床是两格），
`updateShape` 是“邻居变了我变成什么”，`neighborUpdates` 把变化一层层往外传。`Work.placeBlock` / `breakBlock` 调用它们，
写入走 `Terrain.setBlock`（重建网格、更新光照、记改动）。连接要看邻居“坚固的面”（`STURDY`，原版 isFaceSturdy）。

## 物品和生存模式（v10）

`src/items/`：`items.ts`（物品表、物品 ↔ 方块）、`inventory.ts`（背包）、`loot.ts` + `lootLoader.ts`（战利品表，主线程按需读）、
`entities.ts`（地上的物品的物理）、`render.ts`（画地上的物品、裂纹）、`mining.ts`（挖掘进度）。
`Control` 持有背包、游戏模式、地上的物品，每个 tick 推进挖掘和物品；UI 的物品栏 / 背包界面读 `control.inventory`。

v10.1：`recipes.ts`（`RecipeBook`：964 个工作台配方，`find(格子, 宽)` 先裁掉空行空列再逐个比）、`crafting.ts`（`CraftingGrid`：
合成格子、结果格的点击、Shift 连续合成、剩余物）、`tools.ts`（`miningSpeed` / `isCorrectTool` / `damageTool`，原版 tool 组件的规则）。
数据都由 `tools/vanilla/gen-items.py` 从数据报告和 jar 生成（`recipes.json`、`tools.json`，进 git）。合成格子归 UI 管（关界面时清空），
右键工作台由 `Person.onOpenScreen` 通知 UI 打开 3×3。`ItemStack.damage` 是用掉的耐久，背包的叠放比较 `sameItem`（物品和耐久都一样）。

## 箱子和熔炉（v10.3）

方块实体的数据和规则在 `items/containers.ts`（不碰 three.js、界面，测试直接调用）：`BlockEntity`（箱子 27 格；熔炉 3 格 + 4 个计时）、
`ContainerMenu`（界面的格子顺序和规则、Shift + 点，原版 ChestMenu / AbstractFurnaceMenu）、`moveItemStackTo`、`furnaceTick`（原版 serverTick）。
配方和燃料在 `items/smelting.ts`（`smelting.json` 由 `tools/vanilla/gen-smelting.py` 生成）。

放在哪：`terrain/blockEntities.ts` 的 `BlockEntities`，挂在 `Terrain.blockEntities` 上，区块 key → (区块内下标 → 数据)，和 `edits` 一样不随区块卸载。
`Terrain.writeBlock` 发现方块换成了别的方块时删掉它（状态变了不删：熔炉点着、箱子拼起来）；`Terrain.tick` 推进加载了的熔炉，点着 / 灭了时改 `lit`。
存档：`ChunkEdits.blockEntities`（有这个字段就以它为准）。原版存档：`anvil.decodeChunk` 读 `block_entities`（`blockEntityFromNbt`），
经 Worker 的 `vanillaChunk` 交给主线程，区块第一次加载时 `importVanilla`。

界面：右键 → `Desk.openContainer(x, y, z)`（v45，见“翻开的界面”）：大箱子按 `chestPartnerDir` 找另一半，
上面 27 格是 type=right 的那一半。打开着时容器和背包的格子都走 `ContainerMenu`。箱子放法、拼接在 `placement.ts`（`chestPlacement`、`chestShape`）。

## 生命值、饥饿、伤害（v10.4）

规则分两层，都不碰 three.js 和 DOM：

- `player/vitals.ts`：`Vitals`（生命值、伤害吸收、氧气、着火计时、摔落距离、无敌时间、药水效果）和 `FoodData`（饥饿值、饱和度、消耗度）。
  受伤 `hurt(类型, 数值)` 按原版 `LivingEntity.hurtServer`（创造模式免疫、抗火、无敌时间只吃差值、抗性提升、先扣金心）；
  `FoodData.tick` 按原版逐行写；效果 `tickEffects`。数在 `vitals.json`（`tools/vanilla/gen-vitals.py` 从字节码和数据导出）。
- `player/living.ts`：`livingTick(player, vitals, 输入, 世界)`，一个 tick 里按原版 `LivingEntity.tick` 的顺序：
  `movement.beginTick`（水、岩浆）→ 着火 / 岩浆 / 掉出世界 → 窒息 / 溺水 → 无敌时间倒数 → 药水效果 → `movement.moveTick` →
  摔落（看 `movement.onPosLegacy` 踩着的方块）/ 岩浆块 / 碰到的方块（仙人掌、火、营火、甜浆果丛、蜘蛛网）→ 玩家的饥饿和消耗度。

`movement.ts` 为此拆成 `beginTick` + `moveTick`（`tickPlayer` 还是两个连着调），并多记了 `jumped`、`movedY`、`eyeInWater`（眼高减 1/9）；
竖直方向撞到东西后看脚下的方块决定速度（黏液块反弹、床弹 0.66），`stuck` 是蜘蛛网和浆果丛的减速。
同一个 `livingTick` 在测试里拿来模拟原版的猪（`Player.fixedBody` 换成猪的大小，`Vitals.isPlayer = false`），和原版服务端逐 tick 对照。

游戏里：`Person.tick` 调 `livingTick`；右键先“用方块”（`placeBlock` 返回有没有做事），没做事就开始吃（`using`，按住右键每 tick 减 1，到 0 吃完）；
`vitals.dead` 时 `die()` 把背包撒出去、`onDeath` 让 UI 显示死亡界面，`respawn()` 回出生点。HUD 在 `ui/hud.ts`（自己画的 9×9 图标，不用资源包）。
存档：`PlayerSave.vitals`，`WorldMeta.difficulty`；导入原版存档时从 `level.dat` 的 `Player` 读 `Health`、`foodLevel`、`Air`、`active_effects` 等。

## 生物（v11）

`entity/` 下：

- `spawn.ts`：区块生成时放动物（原版 spawnMobsForChunkGeneration），纯函数，输入一个 `SpawnLevel`（方块、亮度、群系、刷怪表）。
  游戏里在 Worker 的 `light` 任务里跑（`Terrain.wantsSpawn` 决定要不要放，结果经 `Terrain.onSpawns` 交给 EntityManager），测试里直接跑
- `types.ts` + `entities.json`：生物的大小、放置类型、高度图、生成规则、属性、爱吃的东西，武器的攻击力（`tools/vanilla/gen-entities.py`）
- `mob.ts`：`Mob` = `Player`（物理，`fixedBody` 换成生物大小、`mobSpeed` 换成生物速度）+ `Vitals`（受伤）+ AI（goal 选择、寻路跟随）。
  每 tick 先 AI 出 `MoveInput`，再调 v10.4 的 `livingTick`
- `path.ts`：简化的 A*
- `index.ts`：`EntityManager`：所有生物、区块卸载时存起来、死了掉东西（战利品表从外面注入，Node 测试不带 Vite 的 glob）、准星选中（射线和碰撞箱）、存档
- `combat.ts`：攻击冷却、伤害、暴击（Melee.attack 用）
- `models.ts` / `textures.ts` / `render.ts`：原版部件和盒子 UV、程序画的贴图、three.js 渲染（main.ts 每帧 `MobRenderer.update`）

Control：`mobTarget`（比方块近时优先）；左键 `attack`，右键 `interactMob`（剪毛、挤奶）；`mobWorld()` 把方块、玩家、掉落物交给生物。
存档：`ChunkEdits.entities`（有这个字段就说明这个区块放过动物了），`WorldSave.save` 的第四个参数是 EntityManager。

### 怪物（v11.1）

- `monster.ts`：`Monster extends Mob`，换掉 `ai()`（找目标、近战、射箭、膨胀、扑），加 `beforeAi`（晒太阳、苦力怕膨胀、noActionTime）和
  `afterTick`（蜘蛛撞墙就爬）。它需要的世界是 `MobWorld.hostile`（`HostileWorld`：难度、天黑程度、光照、视线、打玩家、射箭、爆炸），Control 提供
- `natural.ts`：`spawnMonsters(NaturalWorld)` 每 tick 刷怪（EntityManager.tick 末尾调），`shouldDespawn` 每只每 tick 看要不要消失。
  群系的怪物表：Worker 的 `monsterSpawners` 任务按区块算好每个 4×4×4 小格的表，Control 缓存
- `arrow.ts`：`Arrow`，EntityManager.arrows；`ArrowWorld` 给方块和能射中的东西（玩家 + 生物，`mobTarget()` 把生物包成箭的目标）
- `explosion.ts`：纯函数：`explodedBlocks`（炸哪些方块，随机数从外面传）、`explosionHit`（对一个碰撞箱的伤害和推力）。Blast.explode 把它们用在
  玩家、生物、地上的物品和方块上，再调 `onExplode` 让 main.ts 画烟
- `clip.ts`：线段和方块碰撞箱（原版 `BlockGetter.clip` 的 DDA + `AABB.clip` 的“只看朝着的面、t > 0”）
- 伤害：`Vitals.hurt(类型, 伤害, 是谁)`：玩家被怪物伤到时按难度变（`scaleForDifficulty`），`armor` 字段减伤，`lastAttacker` 给死亡信息
- 天黑程度：`sky/formulas.ts` 的 `serverSkyDarken`（和客户端画天空用的 `skyDarken` 不是一回事）

### 盔甲和弓（v12）

- `items/armor.ts`：`ARMOR`（`armor.json`）、`armorStats`（四件加起来）、`damageAfterArmor`（减伤公式，Vitals 用）、`hurtArmor`（掉耐久）
- `Inventory.armor`：4 格（0 脚 … 3 头），`clickArmor` / `quickMoveArmor` / `equipFromHand`；`toJSON` 是 36 + 4 格
- `Vitals`：`armor`、`toughness` 由 Control 每 tick 从身上的盔甲算好；`onArmorHurt` 钩子让 Control 给盔甲掉耐久
- 弓：`items/bow.ts`（力度、视野）；Control 的 `using.kind === 'bow'`：按住时 `ticks` 增加，松开 `releaseBow` 造 `Arrow`
  （`pickup`、`crit`、`fromPlayer`），每 tick `pickUpArrows`

### 种地和随机刻（v17）

- `terrain/growth.ts`：`Growth`。`randomTick(x, y, z, s, r)` 按方块种类分派，消耗随机数的顺序和原版一样；`boneMeal`（能不能用、成功率）→ `performBoneMeal`；
  `changed(x, y, z)` 由 `Terrain.updateBlock` 每写一格调一次，给旁边的树叶、下面的耕地排计划刻，`tick()` 里执行。只通过 `GrowthWorld` 读写世界
- 亮度两种：`raw`（不减天黑，作物、茎、浆果）、`bright`（减，树苗、草）。没点亮的区块当成 0
- `terrain/saplings.ts`：`advanceTree` → 用地物的 `treeFeature` 长在一张临时表里，长不下、伸到没加载的区块就作废。`TREES` 是手抄的参数，测试里和数据包比
- `terrain/plants.ts`：`survives`、`NEEDS_SUPPORT`。`placement.updateShape` 开头检查，待不住返回空气；`Terrain.updateBlock` 看到“植物变空气”就 `onDrop`。
  `isSolidBlock` = 原版 `calculateSolid`（按碰撞箱外框），耕地、仙人掌、流体都用它
- `Terrain.updateBlock(…, now = false)`：不马上重建网格，等这一帧的 `flushRemesh`（一棵树几百格）
- `Control`：`useOnBlock`（锄头、骨粉）、`pickBerries`、`trample`（`LivingWorld.onLand`）、`pushUp`（耕地变泥土时抬 1/16 格）
- `items/builtinLoot.ts`：没有原版战利品表时庄稼、树叶、草掉什么
- `worldgen/feature/tree.ts`：`setDirtAt` 走 `setLog`（泥土算进原木集合）；`updateLeaves` 按 Java HashSet 的顺序取（`JavaPosSet`），所以结果和绝对坐标有关

### 大脑（v31）

猪灵、猪灵蛮兵、疣猪兽、僵尸疣猪兽用的是原版的 `Brain`，不是 `Monster` 那套写死的 AI：

| | 是什么 | 例子 |
| --- | --- | --- |
| 记忆 | 名字 → 值，可以带“还记多久” | `angry_at` 记 600 tick |
| 感觉 | 每 20 tick 看一次周围，写进记忆 | `senseMobs`、`sensePiglin` |
| 行为 | 看记忆决定做不做，做的时候改记忆 | `startAttacking`、`chase`、`melee` |
| 活动 | 一组行为；`choose(['admire_item', 'fight', …])` 按顺序挑第一个有资格的 | `fight` 要记得 `attack_target` |

- `brain.ts` 只管转，不认识任何一种生物。目标是 `Foe`：一只 `Mob`，或者 `'player'`
- 写行为用这几个：`once` 做一下就完，`lasting` 做一阵子，`when` 加个条件，`oneOf` 随机挑一个，`rest` 发呆
- `brainMob.ts` 是大脑要用的身体：`canTarget` 能不能当目标，`routeTo` 找路，`reaches` 够不够得着，`hit` 打。加一种新生物：继承 `BrainMob`，构造函数里装感觉和行为，写 `decide` 和 `attackedBy`
- 每种感觉第一次什么时候跑是随机的，之后隔 20 tick。所以同一群猪灵不会在同一 tick 一起反应
- `Mob.gear`：右手、左手、四件盔甲，`sure` 记哪些是捡来的（死了一定掉）。僵尸、骷髅还没有它，手里的在 `HOLDING`；`mainHand` 两种都管
- `EntityManager.convert`：`mob.becoming` 有值就换，`gear` 带过去，`belongings` 掉出来。mod 的 `convert` 事件从 `mayConvert` 进来
- `Monster.foe`：不用大脑的怪物也能把别的生物当目标。`quarry` 把它装成 `MobPlayer`，后面追、打的代码一行没改
- 猪灵要的东西都在 `MobWorld` 里：`nearMobs`、`items`、`toss`、`barter`、`piglinSafe`（在不在下界）、`gameTime`。测试给个假的就能跑
- 换东西的表 `gameplay/piglin_bartering` 放在 `items/chestLoot.json`，公开版也有；`LootTables.gift` 抽
- 弩：`items/crossbow.ts` 只有数字，拉弦和射在 `Control` 的 `tickUsing`、`loadCrossbow`、`shootCrossbow`。上好的箭存在 `ItemStack.charged`

### 下界的四种怪（v30）

| 怪 | 类 | 和父类不一样的 |
| --- | --- | --- |
| 恶魂 | `Ghast extends Monster` | `ai` 整个换掉，不寻路；`body.drifting` |
| 僵尸猪灵 | `ZombifiedPiglin extends Monster` | `notices` 只认惹过它的；`resent` 记仇、喊人 |
| 岩浆怪 | `MagmaCube extends Slime` | `hurts`、`sting`、`jumpWait`、`spring`、`setSize` |
| 凋灵骷髅 | `Monster` | 几个 `kind === 'wither_skeleton'` |

- `Player.drifting`：没有重力，每 tick 速度 × 0.91（原版 `FlyingMob.travel`）。会飞的怪物都可以用它
- 大火球是 `ThrownItem('fireball')`：`power` 是炸多大，`deflect(方向, 谁)` 打回去并换主人。`Aim.ballTarget` 是准星对着的那颗，`ballTargets` 让箭和雪球也能打到它。打中以后的事在 `Control.bigFireballHit`
- 被自己的火球打回来，伤害 1000，写在 `Ghast.hurtBy`，要先绕过 `fireImmune`
- 每种怪在哪能刷：`natural.ts` 的 `freeRule`（不看亮度的那几种）、`walks`（要不要看“走路价值”），刷怪笼也用。规则的名字在 `entities.json` 的 `rule.kind`
- `SpawnField`：原版的 `PotentialCalculator`。群系的 `spawn_costs` 由 Worker 的 `monsterSpawners` 带回主线程（`costs`），`NaturalWorld.cost` 查
- `Mob.kept`：不会自己消失，也不占刷怪上限（原版 `setPersistenceRequired`）。`EntityManager.convert` 把一只生物原地换成另一种
- 传送门自己刷怪：`growth.ts` 把 `nether_portal` 算进随机刻 → `terrain.hooks.portalMob` → `Spawning.portalMob`，规则是 `portal.ts` 的 `portalSpawn`
- 手里拿什么、加多少伤害：`types.ts` 的 `HOLDING`、`WEAPONS`；掉不掉：`heldDrop`

### 好几个人（v42）

以前的 `Control` 有三千五百多行：键盘、相机、世界、玩家全在一起。现在分成三层：

```text
control/index.ts    Control   键盘、鼠标、相机、视野。只有这一层碰浏览器
control/realm.ts    Realm     一个开着的世界：方块、生物、掉落物、爆炸、天气，和里面的每一个人；tick 的顺序
control/person.ts   Person    一个人：身子、血、背包、经验、手；实现了 Me

Realm 的零件                               Person 的零件
  bodies.ts      谁占着哪、压着什么            aim.ts     准星对着什么
  spawning.ts    怪从哪来、刷怪笼              work.ts    挖、放、右键方块、桶和瓶子
  crossing.ts    换维度、传送门、折跃门        sleep.ts   床和重生点
  dispensing.ts  发射器、往下掉的沙子          melee.ts、hands.ts、archery.ts……（v37 起就在外面）
  farewell.ts    带着药水效果死的
  fx.ts          只管看的：烟、颜色、小心心    puppet.ts  没有人坐在键盘前的那种玩家：命令和 mod 替他按键
  regard.ts      每只生物盯着哪个人            death.ts   死亡信息
  bridge.ts      给 mod 的接口
```

一个 tick（`Realm.tick`）：

```text
每个人的 brain 想一想（机器人把“想干什么”写进 input）
睡够了没有 → 每个人 bed.tick → 传送门
每个人 move()        走、摔、饿
龙、凋灵、生物、箭、烟花、展示框
每个人 vehicles.sit → 压力板 → 地形 → mod 的 tick
每个人 act()         挖、吃、拉弓
每个人 gather()      捡箭、捡经验；然后是地上的东西
```

- 人想干什么是一份 `Intent`：往前、往左、跳、蹲、跑、左键、右键。键盘（`Control.pressed`）、`Puppet`、以后的网络，写的都是它。点一下是 `leftClick()`、`rightTap()`
- 生物的脑子里还是只有一个玩家。`Regard` 每 tick 替每只生物挑好一个人，把“这个人眼前的世界”（`Person.mobWorld()`）递给它。`HostileWorld.attackPlayer` 这些也绑在这个人身上。只有一个人的时候直接返回原来那一份
- 人打到生物之前要叫 `regard.provoke(生物, 人)`，它才知道该找谁还手。近战在 `Melee` 里叫，箭和雪球走 `onHitTarget`，药水在 `Realm.drenched`
- `realm.people` 是这个维度里站好了的人，`living` 是还活着的，`everyone` 连别的维度的也算。写新东西的时候用 `living` 走一圈，或者用 `near(在哪)` 找最近的
- `realm.leader` 是坐在键盘前的，`realm.home` 是存档的主人，一般是同一个。`realm.seat(谁)` 把键盘交给别人，`Control.moveTo` 把界面也搬过去
- 别的维度也开着的时候（v47，见“几个世界一起开着”），每个 `Realm` 有自己的 `leader`；屏幕跟着的是 `worlds.shown.leader`
- 区块按镜头加载；别的人脚下另外留 7×7 个（`Terrain.anchors`）
- 存档：`WorldMeta.people` 一人一份（`savePeople`、`recallPeople`），自己的还在原来的地方，旧存档照样读
- 界面和画面照旧写 `control.vitals`、`control.entities`：`FROM_ME`、`FROM_REALM` 两张名单里的名字会转到 `me`、`realm` 身上
- `scripts.as(谁)`：从这里发出去的事件，`e.player` 就是他。`Person.scripts` 已经是这样的了
- `items/lootFiles.ts` 是唯一要打包工具才知道有哪些文件的地方，从 `lootLoader.ts` 分了出来，不然 `Realm` 在 node 里加载不了

### 两个窗口（v43）

```text
主人的窗口                                   客人的窗口
键盘 → Person.input → Realm.tick              键盘 → Person.input ─┐
                         │ onBeat                                │ Mirror.speak：act
                   Door.beat                                     ↓
          Watch.look：和上一刻差在哪  ── Link（字节）──→  Mirror.tick
   Remote.think ← act、say、want                        Shadow.apply：改成一样
                                                       Ground.receive：写格子
                                                            ↓
                                                  画面、声音照旧看 Realm
```

- `net/messages.ts`：有哪几种消息；`Link` 是一根线，只要能按顺序送字节。一共三种，各自的那一半写在一起（`BaseLink`：断了只说一次，断了以后不再送）：
  - `windows.ts`（v43）：同一个浏览器的两个窗口，BroadcastChannel
  - `rtc.ts`（v44）：两个浏览器直接连。`invite` 写邀请码，`reply` 读它、写回信，`accept` 收回信。消息用 `pieces.ts` 切成 16 KB 一块
  - `socket.ts`（v44）：连到服务器；那一头是 `server/socket.ts`，自己写的 WebSocket
- 不能信的都在 `Door.take`：话太多、太长、听不懂的请出去。`Door.check` 每 3 秒看一次：30 秒没声音的当他走了；3 秒没跟他说话的说一声 `alive`
- `net/codec.ts`：普通数据 ↔ 字节。收的那边不相信写着的长度，套得太深、不完整、多出来都报错，`Door` 就把人请出去
- `net/looks.ts`：每一类东西发哪些字段。`prevYaw<yaw` 是“上一刻的 yaw”，`age+` 是“每刻差不多多一样多”，`&riding` 是“指着另一样东西”。不是照抄的写在 `SPECIAL` 里
- `net/watch.ts`：`Watch`（主人）和 `Shadow`（客人）记着同样的上一刻，用同一个 `guess` 猜，只发猜错的。改 `guess` 两边一起变；改了字段或者消息，`messages.ts` 的 `VERSION` 加 1
- `net/door.ts`：客人是 realm 里的一个 `Person`，`brain` 是 `Remote`。走了以后收在 `realm.absent`，存档里是 `meta.absent`
- `net/mirror.ts`：装上 `realm.visit` 以后 `Realm.tick` 就不自己动了。自己的 `leftClick`、`respawn` 这些换成“告诉主人”（v46 起多数自己先做，见“自己先走”）
- 地：客人按种子自己造（`Ground.guestOf`），造一块问一次改过哪些；`receive` 只写格子、算光，不通知邻居、水、红石
- 只和坐在键盘前的人有关的（他身边的小声音、小颜色）包在 `realm.asideOf` 里，不发，客人那边自己做

加一种新生物：在 `looks.ts` 的 `SOME` 里写上它特有的、画出来要看的字段。`tests/looks43.test.ts` 会把画面读了但没发的列出来。
加一类新东西（不是生物）：`looks.ts` 的 `THINGS`、`post.ts` 的 `visible`、`mirror.ts` 的 `CLASSES` 和 `listOf` 各加一行。

不开浏览器（`server/`）：`host.ts` 的 `Host` 建 `Ground` 和 `Realm`，看着钟一秒 `tick` 20 下。`Ground.eye()` 返回 null，就只留每个人脚下 7×7 个区块。
没有主人的世界（v44，`realm.vacant`）：存档的主人还是 `realm.home`，但是不在 `people` 里，也不站出来。第一个进来的客人当 `leader`，他走了 `Realm.part` 换下一个；`realm.empty` 的时候 `Host` 不走 tick。`p.leads` 是“世界跟着他”，`p.seated` 是“真的有人坐在这台电脑前”，写新规则的时候分清要哪一个。
`server/site.ts` 开端口：发 `dist/` 里的网页，把 WebSocket 交给 `Door.admit`。

造地形的活都在 `terrain/worker/handlers.ts`；谁来跑是一个 `Crew`：浏览器的 `WorkerPool`，node 的 `ThreadCrew`。

### 几个世界一起开着（v47）

```text
Worlds（control/worlds.ts）     有哪些人、mod、时间、天气、游戏规则、走在两边中间的生物
  realms[0]  Realm 主世界 ── Ground ── 房间 0 ┐
  realms[1]  Realm 下界   ── Ground ── 房间 1 ┤ 同一组 Worker，请求里写着是哪一间的
  shown      屏幕上的是哪一个（坐在键盘前的人在的那个）
  now        正在走的是哪一个；here = now ?? shown

p 要走：Crossing.leave → worlds.send
  这边没有别人、那边也没开着   turn：整个世界换过去，和以前一样
  别的情况                     go：open 那边（没开就 openSide）→ move：p.realm 换掉 → receive → trySpawn
没有人的世界：writeOut 存好以后 close。存不上就不关
```

- `Person.realm` 会变。拿着人的代码每次都从 `me.realm` 问，不要在构造函数里把 `realm`、`terrain`、`world` 存下来
- `realm.members` 是归这个世界管的人（死了的、刚到还没站出来的也算），`people` 是站好了的，`everyone` 是所有世界的
- 一个人走到哪一步了在 `Person.journey`。路上存档，存的是出发的地方（`journey.from`）
- 时间、天气、规则由 `Worlds.share` 指到同一份。时间只有第一个世界在走，别的 `terrain.follows` 是 `true`。加一条新的游戏规则：在 `share` 的 `law` 里也写上
- 龙、展示框按维度存，`Worlds.gather` 从每个开着的世界里收上来；没开着的用上一次收的
- 存档：每个世界一个 `WorldSave`，用 `beside(维度)` 从第一个分出来，`meta` 是同一份。`save(…, more)` 几个维度一次存完
- mod 的接口只有一个 `Bridge`，对着的是 `worlds.here`。声音也一样：`here` 不是屏幕上的那个就不放出来
- 画面：`game.ts` 里的 `terrain` 是一个替身（`follow.ts`），总是屏幕上的那一片。`Terrain.hide` 扔掉网格、留着方块，`show` 一帧补一点。新的画面回调写在 `game.ts` 的 `dress` 里，每个世界都会接上
- 联机：`Door` 给每个世界派一个 `Post`（`net/post.ts`）。客人那边不知道有几个世界，换维度就是主人又说了一次 `welcome`

### 自己先走（v46）

```text
客人的一刻                                        主人的一刻
Mirror.tick 收到 Beat（ack = 做到他的第几步）      Remote.think 从队里拿一步，照着做
  Ahead.before  退回主人上一次说的样子               没到 → resting，站着等
  Shadow.apply  装上这一次变了的                     多了 → 先垫着，一刻最多补一步
  Ahead.after   记下来，把 ack 以后的几步重走一遍   Beat.ack = 做到第几步
Ahead.step      读键盘，编上号，自己走一步，寄 act
```

- 两边走的是同一段 `player/living.ts` 的 `livingTick`。改了走路、挖放、吃东西的规则，两边一起变，不用另外写
- 随机数、别的生物、只有主人知道的东西都不能用来猜。要新猜一样，问自己：客人手上的数据够不够算得一模一样
- `Ahead.do(f)` 是走之前做的事（换手、点格子），走着走着发生的（吃完了）记在这一步的 `after` 里，重走的时候一起重做
- 先改的方块：`foresee.ts` 的 `clicked`、`dug` 说得准的才改，说不准返回 `'wait'`。每一格记着是第几步改的，重走的时候看那一步当时的样子
- 界面：`Desk.rehearse` 照着发来的格子摆一份自己点。`page.kind` 不在里面的就等主人
- 点的时候带上 `Claim`（点的是哪），主人的 `Aim.believe` 看够不够得着、隔没隔墙，不信就照自己这边的准星算
- 自己先走了、主人不同意，`Ahead.corrected` 加一，画面用 `shift(t)` 慢慢挪过去。改完规则看看测试里这个数有没有变多
- 自己的声音：`Realm.acting` 是这会儿在动的是谁，`messages.ts` 里 `OWN_SOUND` 那几种不说给本人听

### 开着的船、马也先走（v48）

- `Vehicles.driving`：听他的那一样。船是第一个上来的划，马要装了鞍。是 `null` 就还是听主人的（坐后面、矿车、没驯服的马）
- 客人这边 `net/drive.ts`：`step` 是 `Person.move` 后半段加上世界里的那一下（`steer` → `Boat.tick` / `Horse.tick` → `sit`），接在 `livingTick` 后面。改了船、马的规则，两边一起变
- `mark` 记住主人说的样子，`restore` 放回去。记的是对象上的每个数，所以给 `Boat`、`Horse` 加字段不用改这里；但是下一步要用到的，得加进 `looks.ts` 的 `oars`、`reins`，不然客人不知道主人那边是多少。`tests/far.ts` 的 `under` 也加上，测试会每一步比
- 马的 tick 里能掷骰子的地方，客人这边永远掷不中（`NEVER`）。新加的要是管往哪走，就不能在有人骑着的时候掷
- 主人这边 `control/helm.ts`：`EntityManager`、`Fleet` 轮到一样东西动的时候先问 `helm`。开它的人在等下一步（`resting`）就 `hold`；`Remote` 一刻补两步的时候 `stroke` 多动一下
- 谁坐在哪：`person` 带着 `vehicles.riding` 和第几个，客人这边 `Drive.seats` 每次装完照着排好 `riders`
- 画：`Control.steering` 给出“自己开着的、几点、差多少”，画船、生物、人的三处照着它画

### 翻开的界面（v45）

```text
鼠标 → UI.press ─→ Desk.press（主人自己）
                └→ Mirror：写在 act 里 ─→ Remote.play ─→ Desk.press（客人在主人那边的那个人）
                                                              │ 挪东西、算规则
UI.syncScreen ←─ page、cells、dials ←─ 当场算出来的 / Shadow 写进 desk.shown 的
```

- `control/desk.ts`：每个 `Person` 一个 `Desk`。`watched` 是有没有人看着他的屏幕（`attach`：键盘前的人、来做客的），没人看就不翻开
- `Page` 是普通的数据，能原样发出去；格子在 `cells`，每刻都在走的进度在 `dials`。分成三样是为了少发：熔炉在烧的时候只有 `dials` 在变
- `Page.id`：全部人合着数，第几次翻开。`press` 带着它，对不上就不算
- `Realm.tick` 的最后 `Desk.tick`：方块没了、走远了、村民死了就合上。`close` 把手上的、格子里的还回背包，死、走、换维度之前都先调它
- `Desk.loose` 是这会儿不在背包里的东西，`puppet.ts` 的 `belongings` 存档的时候加上
- 客人发来的先过 `messages.ts` 的 `readPress`，`Desk.click` 里再看一遍格子在不在
- `Ground.setOpened(谁, 哪几格)`：几个人能开着同一个箱子

加一种新界面：`PageKind` 加一个名字，`Desk` 里加一个 `openXxx`，要额外画的写进 `Page`；`ui/index.ts` 的 `AREAS` 和 `showScreen` 各加一行。客人那边不用动。
按钮之类点了才算的东西别每刻重写 `innerHTML`，先比一比变了没有：按下和松开之间换掉了，这一下就点空了。

### 凋灵、信标（v41）

```text
wither/wither.ts       Wither 继承 Monster：飞、三个头、撞方块、什么伤得到。随机数走 this.dice，测试里换掉
wither/summon.ts       findPattern 找一个摊平的图案（原版 BlockPattern）；witherAt 灵魂沙和头搭对了没有
wither/models.ts、art.ts、render.ts   样子；SkullRenderer 画飞着的头颅
beacon/beacon.ts       几层、给什么、一 tick 做什么；读 mod 的 beacon_effect                 不认识玩家
beacon/beam.ts         光柱一段一段的颜色和长短
beacon/render.ts       画光柱
items/beaconMenu.ts    界面的格子和选什么；ui/beacon.ts 画出来
control/bosses.ts      放上最后一个头 → 叫凋灵；凋灵玫瑰；屏幕上面有哪几条血条
control/beacons.ts     信标给附近的人加效果，右键打开界面
control/blast.ts       爆炸（以前在 control/index.ts）
control/bars.ts        一条血条长什么样；ui/bars.ts 画出来
```

- 凋灵两边的头不走目标系统，和原版一样写在 `think` 里：各自记着盯着谁、第几 tick 再想、闲了几回。中间的头用怪物共用的 `foe`
- 伤不伤得到分两层。`Vitals.ward` 问“这种伤害行不行”，卡在墙里、掉出世界也要过它；`hurtBy` 再看是谁打的
- 死了算谁的：`Mob` 记着最后打它的那只（100 tick 内），死的时候叫它一声 `killed`。凋灵玫瑰靠这个
- `Blast` 只认 `BlastHost`。`cap` 给每一格的抗性封顶，蓝头颅用；`mob` 是算在谁头上
- 信标的光柱每 tick 往上看 10 格，放在 `WeakMap` 里，不存档。存的只有层数和两个效果
- 要加血条：往 `Bosses.bars` 里加，或者放进 `extra`（mod 就是这样）

### 村庄、村民、交易（v40）

```text
village/villager.ts    Villager 继承 BrainMob：兜里的东西、睡觉、生孩子、变僵尸村民、存档
village/life.ts        村民会做的每一件事（行为）和看见什么（感觉），wire() 把它们装进大脑
village/village.ts     VillageWorld：村民要世界帮的忙；plan() 几点该干什么；judge() 做了什么名声怎么变
village/poi.ts         Poi：床、钟、工作方块在哪，占着几个位子（原版 PoiManager）            按区块，区块卸了就忘
village/professions.ts 15 种职业、哪里人、升级要多少经验；addProfession 加新的
village/trades.ts      Listing（可能挂出来的）→ Offer（一条买卖）；price() 现在要几个         不认识村民
village/shop.ts        Shop：一个村民的铺子。补货、抢手程度、升级、关张
village/gossip.ts      Gossip：对谁有好感、恶感，过一天淡一点，村民之间互相传
village/golem.ts       IronGolem；golemAt 看铁块和南瓜摆得对不对
village/zombieVillager.ts  治好要多久；models.ts、art.ts、render.ts 样子和贴图
village/modTrades.ts   读 mod 的 villager_profession、villager_trade
control/village.ts     玩家这边：右键开张、敲钟、搭铁傀儡，实现 VillageWorld
items/tradeMenu.ts     交易界面的格子；ui/trade.ts 画出来
control/mobSight.ts    生物看见的世界（以前是 Person.mobWorld）
```

- 村民用 v31 的大脑：一个活动是一组行为，几点钟换哪个活动由 `plan` 说。害怕、躲起来不看钟点，随时插进来
- 加一种会做的事：在 `life.ts` 写一个行为，放进 `wire` 里它该在的那个活动
- 床和工作方块是抢的。`Poi.take` 占一个位子，`leave` 让出来。村民死了、变了、方块拆了都要让
- 价钱里只有“特价”跟人有关。开界面的时候按这个人的名声算好（`Shop.greet`），关上就清掉。以后两个人先后来买，各算各的
- 名声记的是名字，和狼、猫的主人一样
- `trades.json` 是 `gen-trades.py` 从原版服务端里读出来的，不是手抄的
- 生物在 `tick` 里把自己变成另一种（治好了、被咬了），新的要等这一轮走完才加进名单，见 `EntityManager.ticking`
- `demo:village` 的房子是 `data/demo/structure/village/` 里的文字模板，和 v32 的哨站一样写法

### 能骑的生物（v49）

```text
entity/mount.ts        Mount：听不听、坐哪、右键马上骑不骑得上；Lured：要拿着杆子才听的，甩一下、摔着了背上的怎么疼
entity/pig.ts          Pig：没人骑的时候还是 Mob 的那一套
entity/strider.ts      Strider：脚下的地（ground）、冷不冷、浮上来、去找岩浆
entity/striderSpawn.ts 背着谁、自己刷；生成区块时放的在 spawn.ts
entity/mountModels.ts  模型和贴图
entity/ridden.ts       v50 Ridden：马和骆驼一样的地方（原版的 AbstractHorse）：鞍、背包、攒力气、背上的人一起摔、掉东西
entity/camel.ts        v50 Camel：两个位子、坐下站起来、冲刺和歇着、自己想干什么
entity/camelModel.ts   v50 骆驼的模型和贴图
```

- 加一种能骑的：写一个类实现 `Mount`，到 `bestiary.ts` 登记。`Vehicles`、`Fleet`、`helm.ts`、`Drive`、`regard.ts` 都用 `isMount` 问，不用改。下来站哪按种类分，在 `fleet.ts` 的 `leaveSpot`
- `heeds(主手, 副手)` 决定 `Vehicles.driving` 是不是它；`Vehicles.wheel` 是坐在开它的位子上，不管这会儿听不听。联机的时候“下一步会怎么动”发给 `wheel` 上的人，手上一换成杆子就能接着算
- 每一步带着 `slot`，重走的时候放回去
- `Mob.ground(world)`：它眼里的地。炽足兽把岩浆面的下半格当成方块，只有脚在上面的时候
- `Mob.feet`：寻路的时候什么地方站得住（`path.ts` 的 `onLava`）
- `Mob.steers`：骑在一只能骑的生物上、坐在最前面，找的路是给底下那只走的；`Mob.led` 是底下那只，这时候自己不拿主意
- 骑在生物背上的生物跟着底下那只存（`MobSave.riders`），不单独存
- `Player.beast`：不是人。水流推它不一样，走完以后只重新看水、不看岩浆
- v50：`seats` 是能坐几个；`riders[0]` 牵着走，前面的下来了后面的往前挪。`seat(姿势, 谁)` 要说清楚问的是谁坐在哪；`thuds` 按人记，摔疼了每个人都告诉到
- v50：骆驼的姿势只有两个数：`sits` 和 `poseAge`。正在坐下、正在站起来都是算出来的，动画和背上的人坐多高也是。联机只发这两个数，`sits` 一变客人那边重新算身子多高
- v50：`sinceDash` 数到 55 才能再冲，`cooling` 是还差多少。发一个从零往上数的，客人自己接着数，不用每刻都发
- v50：起跳、冲刺的力气放在 `MoveInput.kick` 里，由 `movement.ts` 在“很小的速度抹成零”之后加上，和原版的先后一样
- v50：两个人一起骑，客人牵着的时候自己先走一步，背上别的人要跟着先走的那只画（`net/drive.ts`）；`net/looks.ts` 的 `hump` 是只告诉骑着它的人的

### 拴绳、羊驼、流浪商人、雪傀儡（v51）

```text
entity/leash.ts        牵着：一只生物的 tie 是一个名字（p:谁 / k:哪根栅栏 / m:哪只生物），tug 每一刻算绳子拽不拽、断不断
control/leads.ts       Leads：右键牵、松、拴到栅栏上，绳结，名字指的那一头在哪（holder）
entity/bronco.ts       Bronco：马和羊驼一样的地方：驯服、脾气、本事、背箱子、吃东西、宝宝像谁
entity/llama.ts        Llama、TraderLlama：排队、吐口水、力气几点背几格；llamaModel.ts 画它
entity/ropeRender.ts   绳子和绳结
entity/harness.ts      发射器给动物装鞍、箱子、地毯、马铠、狼甲
village/trader.ts      Trader：喝药水、躲僵尸、往人那边走、到时候走人
village/caravan.ts     Caravans：什么时候来，只抽签、算时间，不碰世界；control/arrivals.ts 替它看地、放生物
village/snowman.ts     SnowGolem：扔雪球、铺雪、怕热怕水
village/outsiders.ts   流浪商人和雪傀儡的样子
```

- 生物不存“牵着我的那个对象”，只存名字，每一刻去问 `MobWorld.holder`。存档、发给客人的都是同一个字符串，对方不在就等，等 100 刻还不在就断
- 绳结不存档。拴着的生物读回来，发现那一格还是栅栏，绳结就自己长回来
- 跟着走是改 `path`，闲逛也改 `path`。`Mob.heel` 记着自己找的是哪一条，被换掉了就重新找
- 有人骑着、听他的，绳子不拽，只管断不断
- `Seller`（`village/shop.ts`）：能做买卖的。村民和流浪商人都是，`level` 是 `null` 就是不分级。`tradeMenu.ts`、`desk.ts` 只认它
- 一层一层：`Ridden`（能骑的那一半马）→ `Bronco`（会驯服的）→ `Horse`、`Llama`。骆驼直接接在 `Ridden` 上
- 隔着一段扔东西的目标是 `llama.ts` 里的 `Spit`，羊驼和雪傀儡都用，扔什么是传进去的
- `ThrownItem` 里口水先走再变慢，别的先变慢再走，和原版一样
- 羊驼的背包一点力气一列、一列三格，界面按 `Page.wears === 'carpet'` 换排法

### 马、狼、猫（v39）

```text
entity/goals.ts       Goal、Goals：目标系统。谁先谁后，谁占着走、看、跳、盯人，每 2 tick 挑一次
entity/critter.ts     Critter 继承 Mob：用目标的动物。浮水、吓跑、生宝宝、跟人、闲逛、扑、咬……都在这里
entity/tamable.ts     Tamable 继承 Critter：认主、坐下、跟着、传送过去、帮主人打
entity/wolf.ts        Wolf；cat.ts Cat、Ocelot；horse.ts Horse（马、驴、骡，也是 Vehicle）
entity/petModels.ts   模型和一层一层的衣服（鞍、马铠、项圈、狼铠）；petArt.ts 贴图；petRender.ts 姿势
control/animals.ts    右键生物：喂、剪、挤、认主，给 mod 的 MobHandle                   从 Control 搬出来
items/horseMenu.ts    马背上的格子
```

- 加一种新的动物：`types.ts` 的 `ANIMAL_KINDS` 加名字，写一个类继承 `Critter`（能认主的继承 `Tamable`），在构造函数里排目标，在 `bestiary.ts` 登记。猪牛羊鸡没登记，还是 `Mob` 自己
- 右键它会怎样，由它的 `use(world, hand)` 说。返回 `Used`：用掉几个、掉几点耐久、还给你什么、要不要坐上去、打不打开。扣东西是 `Animals` 的事
- 主人记的是名字（`owner: string`），不是“玩家”。坐在键盘前的叫 `PLAYER_ID`，v42 起别的人用自己的名字
- 马是 `Vehicle`，坐上去、下来、镜头、存档坐回去和船走同一条路。`horse.reins` 是人按着什么，和 `boat.oars` 一样
- `MoveInput.deg`：被人骑着的，朝向是原版的度数，正弦查原版的表，输入不再乘 0.98
- `Player.ledge`：走出边缘的那一 tick 还算踩着刚才那一格。在冰上、灵魂沙上才看得出来
- `Vitals.safeFall`、`fallScale`：摔多高才疼、疼打几折。`Vitals.soak`：有东西替它挨（狼铠）
- 掷骰子走 `critter.dice`，和原版对照的时候换成按种子的

### 船、盾牌、三叉戟（v38）

```text
entity/vehicle.ts     Vehicle：能坐的东西都有什么（riders、drop、strike…）；谁坐下去沉多少（sitting）
entity/boat.ts        Boat：在水里、水下、地上、空中，浮多高、滑多远、桨怎么划            只看 BoatWorld
entity/fleet.ts       Fleet：所有矿车和船。每 tick、谁坐在哪、按区块存取、打坏、下来站哪
entity/trident.ts     Trident 继承 Arrow：打中弹回来、忠诚往回飞、激流推多快
entity/crowd.ts       生物、玩家叠在一起互相推开
control/vehicles.ts   玩家这边：放下、坐上去、划、下来、打坏                               只认 Me
control/hands.ts      按住右键的事：吃、弓、弩、盾、三叉戟。先主手，没用处才副手
control/guard.ts      Guard：挡不挡得住、掉多少耐久、被斧头打掉歇多久
control/spear.ts      Spear：松手扔出去还是把人推出去，引雷，捡回来
```

- 加一种能坐的东西（v39 的马）：实现 `Vehicle`，人坐上去、下来、镜头、存档坐回去都不用改
- `riders` 是一个名单，里面可以是 `Mob` 也可以是 `Player`，不假定只有一个玩家。第一个说了算；玩家坐上来排在第一个
- 船的按键是 `boat.oars`，每 tick 由坐在第一个的人写进去。以后联机，这就是要发给服务器的东西
- 坐在船上的动物跟着船存（`BoatSave.riders`），不跟着自己的区块存，不然读档会多一头
- 副手是 `inventory.slots[36]`（`OFFHAND`）。`Hands.both()` 按主手、副手的顺序给；谁先用上就是谁
- 伤害挡不挡得住，`Vitals.shield` 问 `Guard`。`Vitals` 不认识盾牌，只知道有人说“这下算了”
- 第一人称的盾牌画在最前面一层很薄的深度里（`depthRange`），怪物贴到脸上也盖不住它

### 声音（v37）

```text
sound/bus.ts            sound(id, 在哪, 音量, 音高, 类别)：规则只说响了一声；ears.hear 是谁在听
sound/tables.ts         方块、门、生物用哪些声音（vanilla.json，从原版服务端读的）
sound/blocks.ts         挖、放、敲；changed()：状态变了（门、按钮、拉杆）；event()：服务端只发编号的那些
sound/body.ts           BodyNoise：走多远响一声、游泳、落水、摔。挂在 Player.noise 上，生物也有
sound/mobs.ts           MobNoise：多久叫一次、疼、死。叫什么看 Mob.mood
sound/self.ts things.ts dragon.ts surroundings.ts   玩家自己、东西、龙、周围
sound/library.ts        一个名字用哪一段：mod → 资源包 → 合成
sound/mix.ts            多响、多远（纯函数）
sound/engine.ts         Web Audio；synth/worker.ts 在 Worker 里合成
sound/live.ts           接到游戏上，只有 game.ts 用
```

- 规则和播放分开：`sound()` 没人听的时候什么也不做，所以规则照样能在 Worker、Node 里跑。测试把 `ears.hear` 换成记下来。以后联机，服务器换成发出去
- 用的是 `Math.random`，不碰世界的随机数，免得和原版对照的那些规则跟着变
- 门、按钮、拉杆不在“谁按的”那边写，写在 `Terrain.updateBlock` → `blocks.changed`，所以红石、生物、脚本弄的都会响
- 每 tick 说一遍“还在响”的（风声、矿车、水下）用 `engine.hum`，这一 tick 没说的就停
- 合成（`synth/`）是纯函数：`make(名字, 第几种)` → 样本，每次一样。`dsp.ts` 四种基本的，`materials.ts` 按材料，`voices.ts` 按嗓子，`things.ts` 其余的
- 新加一种生物：`tables.ts` 里没有的要在 `vanilla.json` 里补，`voices.ts` 加一副嗓子（没加就按 `LIKE` 挑个像的），`subtitles.ts` 不用改
- `Me`（`control/me.ts`）：打人、射箭、钓鱼只认它。v42 起每个 `Person` 是一个 `Me`

### 末地城、鞘翅（v36）

```text
worldgen/structure/endCity.ts   20 种零件怎么拼（layEndCity）、一块的每一格（placeCity）   纯函数
worldgen/structure/cityArt.ts   自己画的 20 种零件，和原版一样大。没有原版的才用
entity/shulker.ts               潜影贝（Shulker）、导弹（ShulkerBullet）                  只看 MobWorld
player/glide.ts                 滑翔时这一 tick 的速度、撞墙多疼                          纯函数
entity/rocket.ts                烟花：能飞多久、推人的公式                                只看碰撞箱
control/flight.ts               张开、掉耐久、撞墙、烟花推谁                              只认 Flyer，不认 Control
control/frames.ts               展示框，按维度存                                          只看 FramesHost
control/projectiles.ts          扔出去的东西碰到了怎么办（以前在 Control 里）
```

- 从这一版起，新功能不写进 `Control`。每样一个文件，要用到什么写成一个小接口（`FlightHost`、`FramesHost`、`ProjectilesHost`），`Control` 只负责接线
- 鞘翅不默认只有一个人：`Flight.fly(f: Flyer)` 要传是谁在飞。以后联机，每个玩家一份 `Flyer`
- 拼法只看零件多大，不看里面是什么。自己画的零件和原版一样大，所以没有原版数据，拼出来的城形状也一样
- 两块叠在一起时，后放的会改变旁边楼梯的拐角，放完一块重新算一遍（`bendStairs`）
- 末地的地形只有 128 格高，维度有 256 格，城会超过 128。区块按维度的高度建（`worldHeight`），`below_top` 这类放置规则还按地形的高度算（`genHeight`）
- 潜影贝的碰撞箱跟着壳长，人能站在上面。`ShapeFn.solids` 把这种会挡人的生物告诉碰撞计算
- 飞得比区块生成得快时，`Flight.waits` 让人停在原地等，速度留着。没加载的区块碰撞上当作实心，不等的话会撞死
- 脚本事件的 `e.player`：游戏这边传 `player: true`，或者从事件的种类、`entity`、`by` 看出来（`script.ts` 的 `byPlayer`）

### 末影龙（v35）

```text
entity/dragon/graph.ts     24 个路口，A* 找路                     纯函数
entity/dragon/phases.ts    11 个阶段：往哪飞、多快、什么时候换      只看 Dragon 和 DragonWorld
entity/dragon/dragon.ts    飞、摆好 8 块、撞方块、挨打、死          不是 Mob
entity/dragon/crystal.ts   末影水晶
entity/dragon/fight.ts     放门、数水晶、开门、龙蛋、复活            只看 FightWorld
terrain/gateway.ts         折跃门开的顺序、通到哪、出来站在哪        纯函数
control/dragons.ts         上面这些接到游戏里，存档                  Control 每 tick 调一次
entity/dragon/render.ts    画
```

- 龙不是 `Mob`：没有重力，不寻路，不沾药水，由 8 块拼成。准星、箭、扔的东西、爆炸认的是 `DragonPart` 和 `Crystal`，由 `Dragons.pick`、`targets`、`blast` 接进去。`targets` 给同一块的永远是同一个对象，穿透的箭靠它认得打过谁
- `History` 记着过去 64 tick 的高度和朝向。8 块的位置、画的时候每一节脖子和尾巴，看的都是它
- 主岛中间要一直加载着：`Terrain.keep = 5`，人离 (0, 128, 0) 192 格以内才留。没齐就不动（`Dragons.ready`）
- 水晶和 `/summon` 的龙不跟着区块存，按维度放在 `WorldMeta.dragons` 里，战斗也在里面。没有这一项（v34 以前的存档）就当第一次来
- 折跃门第一次有人走，才问 Worker 那边在哪（`gateway` 任务，`linkGateway`）。改哪些方块先记着，那边的区块好了才放；没放上就存盘的，当作没走过
- 走折跃门借用换维度的那一套：`arrival = { kind: 'gateway' }`，`trySpawn` 里等区块。生物和掉落物放进 `travelers`，和传送门一样放出来
- 不在记录里的折跃门是地形自带的，都回出生平台

### 要塞和末地传送门（v34）

```text
rings.ts        128 座要塞在哪：一圈一圈放好，再挪到附近合适的群系      用到哪座才算哪座
stronghold.ts   一座怎么拼（layStronghold）、一块的每一格（placeStrongholdPiece）
beard.ts        要塞周围的密度加一点，洞穴到墙边就收住
endPortal.ts    框架齐了没有、出生平台、回去的门                          纯函数
enderEye.ts     末影之眼怎么飞
silverfish.ts   蠹虫：叫同伴、钻回石头里
```

- 找群系要按原版的顺序搜，不能先看近的：几种群系一样合适的时候，原版留下的是最后碰到的那个。`Climate.ts` 的 `OrderedSearch` 只给这里用，平时生成地形还是原来那个快的
- 地形和结构互相要对方：要塞改地形（`beardAt`），贴着地面的结构要问地面多高（`surface`）。所以 `ChunkSource` 有两份原型：`bare` 是没让过位置的，回答“地面多高”；`proto` 是让过的，拿去盖方块。附近没有要塞时两份是同一个
- 结构写过的格子记在 `Decoration.made` 里，邻居区块的地物不能盖掉它
- 去末地：`Bodies.touchBlocks` 碰到传送门 → `fallThrough` → 这一 tick 结束时 `tickEndPortals` 换维度，不用等。`changeDimension` 的 `{ kind: 'at' }` 是去一个固定的位置，到了先 `layPlatform`
- 回去的门：v35 起归 `DragonFight` 管，打死龙才开
- 星空是着色器画的（`mesh/materials.ts`），10 层随机点按不同的深浅错开，不用贴图
- 公开版的简化末地 `demo:end_lite`：一个圆的岛，黑曜石柱用原版的算法。没有地物数据，柱子由 `ChunkSource` 直接放

### 锻造台、纹饰、玩家的样子（v33）

```text
smithing.json   27 个配方、18 种样式、11 种材料、用到的物品标签      gen-smithing.py 从 jar 里取
smithing.ts     三样东西 → 做出什么                                  纯函数，mod 的配方也在这里合进来
trims.ts        样式表、材料表、说明里的字、这件盔甲用什么颜色
trimArt.ts      图案：每种样式一个函数，算出 64×32 的一张深浅图
station.ts      格子和点法：四种台子共用一个 StationMenu
```

- 纹饰记在 `ItemStack.trim`，和附魔一样跟着东西走：存档、`sameItem`、升级都带着
- 上色：深浅图 0 是不画，1 到 8 从亮到暗，`trimShades` 给出 8 种颜色。材料和盔甲是同一种时压暗一点
- `MobRenderer.wear`：盔甲一层，纹饰用同样的盒子再画一层。位置一模一样，后画（`renderOrder` 1）就盖在上面
- 加一种样式：`trimArt.ts` 的 `MOTIFS` 里加一个 `(u, v, w, h) => 画不画`

玩家：

- `player/figure.ts` 的 `Figure`：身子朝哪、腿走到哪一步、手挥到哪。每 tick 一次，不碰画面，所以能单独测
- `entity/playerRender.ts`：`PlayerModel` 搭模型、摆姿势；`PlayerRenderer` 是第三人称看见的自己；`Doll` 是界面里的人像，有自己的一小块画布
- 镜头：`Control.cameraRoom` 往后退 4 格，镜头四周八个角都不能进墙
- 准星选方块、打东西还是从眼睛出发，和镜头在哪没关系

### 拼零件的结构（v32）

要塞是代码画的，堡垒遗迹是数据拼的。三层：

```text
Structures   放在哪：网格、群系、让开别的结构        structures.ts
Jigsaw       怎么拼：从第一块开始，一个接口接一块      jigsaw.ts
Template     每一块：格子、箱子、生物、处理器          template.ts
```

- `Jigsaw.lay` 只算“哪一块、在哪、转了多少”，不碰方块。`placeJigsaw` 每个区块各放各的，只写自己 16×16 里的
- 处理器的随机数种子是这一格的坐标，所以一块零件横跨四个区块也对得上。箱子的种子从区块的随机数里抽，顺序是 y、x、z
- `turnState.ts`：整张“状态 → 转 90° 以后的状态”的表，两万七千种状态一次算好
- `templateFile.ts`：模板文件的三种写法。手画的和 `.nbt` 都先变成压缩的那种
- 模板里的生物走 `Decoration.mobs` → `ChunkData.mobs` → `Chunk.made`，区块第一次点亮时 `EntityManager.putMade` 放下。放过没有，和动物用同一个记录（`wantsSpawn`）
- `demo:` 开头的结构集只在 `demo:` 的世界设置里生效，原版的世界不会多出东西
- `Terrain.place`（`/place`、脚本）：Worker 用 `Structures.buildAt` 在一片空气里造好，主线程写进世界
- v40 多会了几样，都是村庄要的：
  - `project_start_to_heightmap`：第一块放在地面上。地面多高由 `groundSampler` 用密度函数现算，不用先把区块生成出来
  - `terrain_matching`：路和庄稼地一格一格贴着地面铺（`StructureLevel.ground`）
  - `terrain_adaptation`：`beard.ts` 在密度里加一点或减一点，房子底下有土、门口不埋住。它在“原型”那一步就要知道附近有哪些村庄
  - `use_expansion_hack`、零件里的地物（树、干草堆）
- 还不会的写法一律不造：`pool_aliases`

加一个处理器：`template.ts` 的 `processors` 里加一个 `case`，返回 `(状态, 这一格) => 新状态`，不放返回 -1。

### 结构、刷怪笼、战利品箱（v29）

结构在“装饰”那一步放，和地物一起走原来的三段任务，调度器一行没改：

```text
decorate(cx, cz) ─► applyBiomeDecoration
                      每一步：先 structures(step)，再放这一步的地物
                      Structures.stepsAt：周围 8 个区块里的起点，盒子碰到这个区块的
                      placePiece：每一块从头跑一遍，只写落在自己 16×16 里的
assemble ──► ChunkData.made：[x, y, z, 刷怪笼 | 战利品箱]
light ─────► settleFences：3×3 个区块都在了，栅栏按邻居算连哪边
```

- `worldgen/structure/structures.ts`：`Structures` 每个 `ChunkSource` 一个。结构集、结构从注册表读（`structure_set`、`structure_def`），没有就用代码里自带的下界那一套。`minecraft:fortress` 用代码拼，`minecraft:jigsaw` 见上面；没有堡垒遗迹的零件时，只算它占不占位置
- 没有地物的世界（公开版）只要有结构，`hasFeatures` 也是 `true`，会多走装饰这一步
- 加一种结构：在 `generate` 里按 `type` 拼出 `pieces`，`placePiece` 里写每一块。坐标系、镜像、打桩在 `piece.ts` 的 `Pen`
- 放下的刷怪笼、箱子通过 `StructureNotes` 记到 `Decoration[].entities`，地牢（`monsterRoom`）用的也是它。`Terrain.onChunk` 收到 `made`：以前没记过、玩家没动过的才放进 `blockEntities`
- `ChestEntity.loot`：表名和种子。`BlockEntities.get / getOrCreate / remove` 碰到它才摇（`unpack`），`has`、`save` 不会。所以漏斗、比较器、挖掉、打开都算“碰到”
- `entity/spawner.ts`：规则，世界走 `SpawnerWorld`。每 tick 由 `Terrain.tickBlockEntities` 通过 `hooks.cage` 叫 `Spawning.cage`。画在 `MobRenderer.updateCages`，里面的小怪是一只真的 `Mob`，只摆姿势不 tick
- 要塞里刷什么：Worker 的 `monsterSpawners` 顺便带上附近要塞的盒子（`fortress`），主线程用 `inFortress` 判断换不换表
- 维度的亮度规矩在 `HostileWorld.ambient`、`spawnLight`，v28 的下界漏了，这一版补上
- `Vitals.fireImmune`：不怕火的生物只要在 `entities.json` 里有 `fireImmune` 就行

### 下界传送门和几个维度（v28）

一个人玩的时候同时只开着一个维度，换维度就是整个换掉（好几个人的时候见“几个世界一起开着”）：

```text
Crossing.leave ──► worlds.send ──► turn ──► onTravel（session.ts 的 travel）
                    1. 存旧的（失败就 Crossing.stay，留在原地）
                    2. WorldSave.enter：读新维度改过的区块
                    3. Crossing.swapWorld：地上的东西按维度收着；entities.load
                    4. terrain.init：Worker 换 noise_settings
                    5. Crossing.arrive(附近的传送门)
Person.trySpawn ─► tryArrive（每帧）：等区块 → PortalArrival.finish 找门或者造门 → 等点亮 → 放人
```

这段时间 `control.spawned` 是 `false`，不跑 tick，也不自动保存。

- `terrain/portal.ts`：规则，对应原版 `PortalShape`、`PortalForcer`、`NetherPortalBlock`、`PortalProcessor`。读世界走 `PortalWorld {get, minY, maxY}`，写世界由调用的人给一个 `put`
- 点门：不管火是谁放的，`Terrain.updateBlock` 看见新的火就调 `light`。传送门方块用 `fillPortal` 放，不通知邻居。拆门走 `placement.updateShape`，`neighborUpdates` 碰到传送门不减深度
- `control/travel.ts`：`PortalArrival` 只认 `ArrivalWorld`，测试里用一个 `Map` 就能跑一个来回
- `save/dimension.ts`：`WorldMeta.settings` 是老家的维度，`WorldMeta.dimension` 是人现在在哪。老家的区块键不变，别的维度加前缀（`nether:3,-2`）。`enter` 不写存储，下一次 `save` 才把新维度和新位置一起写进去，所以换到一半关掉页面，人还在原来那边
- 传送门在哪：没有单独存索引。门只能是玩家点的或者走过来时造的，翻一遍 `edits` 就全了（`ownPortals`）；导入的原版存档还要读附近的区域文件（Worker 的 `vanillaPortals`）
- 走进门的生物变成 `Traveler`，存在 `WorldMeta.travelers` 里，玩家到了那边由 `releaseTravelers` 放出来
- 按维度变的东西都从 `terrain.info.settings` 看：时间、天气、床、水会不会蒸发。v28 加了 `fluids.hot`（岩浆快慢）。人在下界时主世界的天气照样往前走
- 加一个维度：`formulas.ts` 的 `dimensionOf` 认得它，`otherSide` 说从哪去哪，有 `minecraft:<名字>` 的 noise_settings。没有原版数据时的备用地形在 `worker.ts` 的 `init` 里挑

### 史莱姆、女巫、末影人（v27）

- `entity/bestiary.ts`：`createMob`、`loadMob` 按种类挑类。加一种怪物：`MONSTER_KINDS` 加名字，AI 继承 `Monster` 写一个文件并在这里登记，`models.ts` 补模型，`gen-entities.py` 的 `MONSTERS` 补名字重新导出
- `Monster` 里 `updateTarget`、`meleeTick`、`idleTick`、`lookAround` 是给子类用的积木；子类重写 `ai`。“每 2 tick 才跑一次的目标”用 `this.ticks <= 1 || this.ticks % 2 === 0` 判断，和原版 `GoalSelector` 一样
- `Mob` 新加的口子：`offspring`（尸体消失时留下的）、`dropsOnDeath`（战利品表以外的）、`persistent`（不会自己消失）、`dodges`（射不中，箭接着飞：`hurtByArrow` 返回 `'missed'`）、`restore`（读自己的存档字段，`MobSave.size`、`carried`）
- `HostileWorld` 新加的可选方法：`throwItem`、`teleport`（返回 false 就不许，mod 的事件从这里走）、`dropBlock`、`sparkle`；`MobPlayer` 多了 `look`、`health`、`velocity`、`hasEffect`
- 末影人把 `vitals.hurt` 包了一层：不是活物造成的伤害有 9/10 的概率传送。在 `livingTick` 里挨的伤先记着，走完这一 tick 再传送
- `entity/teleport.ts` 的 `landing`：末影人和紫颂果共用
- `Vitals.resist`：这种伤害打几折（女巫）；`Player.stepHeight`：走多高的台阶不用跳（末影人 1 格）
- 刷怪：`NaturalWorld.slimy`（Worker 按群系给出，和怪物表一起缓存）、`seed`、`moonPhase`、`allow`
- `Person.cooldowns`：物品冷却，物品名 → 还剩几 tick，`UI` 每帧读它画快捷栏上的白层
- 部件可以有 `parent`，`buildModel` 按数组顺序接，父部件要写在前面

### 酿造和药水（v26）

- `items/potions.json`：药水、配方、每种效果改的属性，由 `make-brew-fixture.py` 从原版导出，游戏直接用它。`items/potions.ts` 把 mod 的 `potions`、`brewing` 接在后面；`ItemStack.potion` 是种类，瓶子没写就是水（`potionStack` 会把水瓶的这一项去掉，好和老存档的叠在一起）
- `player/effects.ts`：只有规则。`updateEffect` 对应原版 `MobEffectInstance.update`，`hidden` 是藏在后面的那一串；`effectAttributes` 给出 `[属性, 多少, 怎么加]`，和 `enchantAttributes` 同一个格式，都交给 `attributeValue` 算
- `Vitals`：`maxHealth` 是算出来的（`baseHealth` + 生命提升）；`undead`、`immuneTo` 决定哪些效果加不上；`applyInstant` 是瞬间治疗、伤害。存档里一个效果是 `[等级, 剩余, 等级, 剩余……]`，后面的是藏着的
- `living.ts` 的 `feelEffects` 每 tick 把效果写到 `Player` 上（`speedFactor`、`jumpBoost`、`levitation`、`slowFalling`），`movement.ts` 只认这几个字段，不知道有药水
- 酿造台是 `kind: 'brewing'` 的方块实体，`brewTick` 对应原版 `serverTick`；`Terrain.tickBlockEntities` 把 `has_bottle_*` 写回方块状态，酿好了走 `hooks.brewed`
- `entity/splash.ts`：`splash`、`EffectCloud`、`tipHit` 只认 `Drenched`（位置、大小、`Vitals`、怎么扣血），玩家和生物由 `Realm.drenched` 包成一样的。`EntityManager.gone` 是死了的生物从世界里拿走的那一刻，蓄风、盘丝在这时候起作用
- 画面：`Control.sight` 告诉 `Sky` 夜视多亮、失明多近；反胃在 `Control.render` 里直接改投影矩阵；`entity/swirls.ts` 用一个 `THREE.Points` 画所有小漩涡
- 图标按 `iconKey`（物品 + 颜色）缓存，`stackIcon` 能画两层

### 铁轨和矿车（v25）

- `terrain/rails.ts`：规则，不碰红石队列。`Rail` 对应原版 `RailState`（连着哪两头、看四周定形状、让邻居连过来），`railPower` 是动力铁轨顺着传的那一段。读写世界走 `RailWorld {get, set}`
- `Redstone.railShape`：刚放下的铁轨用 `railsNow`，每写一格就把引起的通知当场处理完再继续；别的时候用 `rails`，照常排队。`Pending.signal` 记“是不是有信号的方块通知的”，三岔口只听它；同一块铁轨第二次被这样通知时单独再排一次（键后面加 `AGAIN`）
- `entity/cart.ts`：`Minecart` 对应原版 `AbstractMinecart` + `OldMinecartBehavior`，不碰 three.js，要什么都从 `CartWorld` 拿。`rider` 是坐着的那个（`Mob` 或者 `Player`），反过来的 `Mob.riding` / `Vehicles.riding` 由外面维护
- `EntityManager.tickCarts`：生物动完以后，先让挤着车的推一下，再走车，最后 `seatRiders` 把坐着的放到车上。区块卸载时车和坐着的生物一起存进 `storedCarts`；坐着的生物不进 `entities`，只存在 `CartSave.rider` 里
- `Control`：`rideCart` / `leaveCart` / `sit`。`Player.riding` 是真的时候 `livingTick` 跳过移动，位置在 `entities.tick` 之后由车定，所以上一 tick 的位置到这一 tick 的位置照常插值
- 存档：`ChunkEdits.carts`；`PlayerSave.riding` 只记“坐着”，读档后头 20 tick 里找 2 格内最近的空车坐上去
- 画：`CartRenderer`，车身斜度用 `trackAhead` 看前后 0.3 格；里面的方块用 `Terrain.blockMesh`
- `raycast` 的 `hitTest` 能返回高度（0..1）：贴着地的矮盒子。现在只有铁轨用

### 活塞和粘液块（v24）

- `terrain/piston.ts`：规则，不碰 three.js。`pushReaction / isPushable`（名单在 `push.json`，从原版导出）、`resolvePush`（一起动的是哪些）、`Moving`（正在动的方块，也是方块实体 `kind: 'piston'`）、`movingShape`（它的碰撞箱）、`pushEntities`（推实体）
- `Redstone`：`checkPiston` 只排一个事件，`tick` 里计划刻跑完才 `runEvents`。`moveBlocks` 先把方块全写好再通知。`tickMoving` 由 `Terrain.tickBlockEntities` 叫，每 tick 走半格
- `changed` 的 `direct`：曼哈顿距离 2 以内都会重新算，但只有原版真的会通知到的（`notifies`）才是 `direct`；活塞、发射器只认 `direct`。加新的红石零件时，它通知谁写在 `notifies` 里
- `ShapeFn.reach`：碰撞箱会伸到旁边一格（正在动的方块）时，`collectColliders` 往外多看一格。没有东西在动时是 0
- `Terrain.movings`：正在动的方块，每 tick 更新，`PistonRenderer` 按 `partialTick` 插值着画。格子里的 `moving_piston` 自己不画（形状 `none`）
- `entity/move.ts` 的 `moveBy`：给一个位移走一步（`moveEntity` 是用速度走）。`pushBody` 把任何有位置、速度的东西包成能被推的，`Bodies.pushables` 列出附近所有的
- `control/ground.ts`：摩擦、快慢、跳多高、贴着蜂蜜块滑，玩家、生物、掉落物共用
- 存档：`Moving.block` 存方块名，读回来重新查编号

### 比较器、侦测器和压力板（v23）

- 都在 `terrain/redstone.ts`。它要从外面知道的（容器多满、压力板上有几个、天多亮、谁开着陷阱箱）全在 `RedstoneWorld` 的可选方法里，`Terrain` 填，测试里换成假的
- 计划刻：`schedule(x, y, z, 延迟, 优先级)`，按“位置 + 方块”去重。`tick` 把到期的按 到期时间 → 优先级 → 约的先后 排好，跑一个就 `process` 一次；还没轮到的在 `running` 里，不能重复约
- 侦测器不走 `changed`，走 `observed`：`Terrain.writeBlock` 每改写一格叫一次
- 比较器的强度存在方块实体（`kind: 'comparator'`，没有格子）。`analogOf` 读方块状态，`fullnessOf` 算容器；容器里的东西变了统一走 `Terrain.blockEntityChanged` → `analogChanged`。`isContainer` 才是能右键打开的
- 右键改了比较器、阳光探测器以后要叫 `Redstone.used`，放下以后叫 `placed`（原版的 setPlacedBy）
- `Bodies.touchBlocks` 每 tick 看每个实体碰到的格子（`TOUCHABLE` 表），碰到压力板、按钮就 `touched`；松开是计划刻自己回头看
- 支撑：`plants.ts` 的 `attached`，顶面托不托得住在 `support.json`（1 正中间，2 四边）。`NEEDS_SUPPORT` 现在也包括这些零件
- 计划刻不存档：区块读进来时 `WAKES` 里的状态重新约一次

### 沙子、发射器和漏斗（v22）

- `terrain/falling.ts`：`Falling`，和 `Fire` 一样自己管计划刻，但入口在 `Terrain.writeBlock`（活塞、流体、爆炸改方块也要惊动沙子）。脚下空了 → `Terrain.fall` 拿掉方块、调 `hooks.fall` → `Control` 往 `EntityManager.falling` 里加实体。粉末碰水变硬也在 `changed` 里
- `entity/fallingBlock.ts`：`FallingBlock` 走 `move.ts`，通过 `FallingBlockWorld` 看世界。不存档；`EntityManager.settle` 在存档前让它们落到底，自动保存会先等它们掉完（`game.ts`）
- `items/hopper.ts`：`ContainerView` 是所有容器给机器看的样子（从哪一面能碰到哪几格、收不收、让不让拿）。`containerAt` 建一个（大箱子两半合起来），`addItem` 往里塞。漏斗、投掷器、mod 都只认它，新的容器只要改 `view`
- `hopperTick` 在 `Terrain.tickBlockEntities` 里按方块实体的顺序跑。漏斗放下就建方块实体（`writeBlock`），别的容器还是第一次打开时才建
- `items/dispenser.ts`：`dispense(世界, 方块实体, …)` 只管规则，射出去、放实体、剪羊毛这些通过 `DispenseWorld` 交给 `Control`。桶直接用 `bucket.ts` 的 `pour / scoop`。加一种新的反应就在这里加一段
- 红石：`Redstone.neighborChanged` 改发射器的 `triggered`、漏斗的 `enabled`（只写方块，不再通知周围），4 tick 后 `scheduledTick` 调 `hooks.dispense`
- `ThrownItem` 的 `small_fireball`：没有重力，沿着飞的方向加速。`onHit` 多了砸到什么（生物，或者哪个方块的哪一面）
- `mesh/boxes.ts`：没有资源包时用几个小盒子拼的方块（形状 `boxes`），每个状态算一次、存着。`Terrain.blockMesh` 用平常的网格生成画单独一个方块，掉在半空的沙子用它

### 桶、TNT 和钓鱼（v21）

- `entity/move.ts`：不是活物的东西共用的移动（原版 `Entity.move` 里它们用得到的部分）：`moveEntity`（碰撞、粘液块、灵魂沙）、`fluidPush`（水流推，返回泡了多深）、`stuckIn`（蜘蛛网）、`pushOut`（卡在方块里）。经验球、掉落物、TNT、浮标都走它；玩家和生物还是 `control/movement.ts`。`MoverSize.below`：掉落物、经验球看脚下 0.999999 格，别的看 0.500001 格
- `items/bucket.ts`：纯函数。`pour(状态, 水/岩浆)`、`scoop(状态)`、`useCauldron(状态, 物品)` 只说结果，写世界、换手上的东西在 `Work.useBucket / useCauldronAt / swapHeld`（挤牛奶也用 `swapHeld`）
- `terrain/forceSolid.json`：原版写明“算实心 / 不算实心”的方块（导出的），`plants.isSolidBlock` 先看它再看碰撞箱。桶、流体、耕地、仙人掌共用
- 点 TNT 的入口：`EntityManager.primeTnt`。红石（`Redstone.neighborChanged`）和火（`Fire.burnOut`）拿掉方块以后调 `Terrain.hooks.prime`；玩家、着火的箭走 `Realm.primeAt`；被炸到的在 `Blast.explode` 里直接点，引线 `chainFuse`
- `Blast.explode(…, { decay: false })`：TNT 炸掉的方块全都掉东西。掉落物先并成堆（最多 16 个一堆）再放出来，网格等这一帧结束一起重建
- `entity/fishing.ts`：`FishingHook` 只通过 `HookWorld` 看世界，随机数从外面给（测试里换成原版的种子）。`Angler.hook` 是甩出去的那一个，`tickHook` 每 tick 看该不该收
- 钓上来什么：`LootTables.fishing`，表在 `items/fishingLoot.json`（原版格式，数据包和 mod 的同名表优先）。给了 `rng` 就和原版一样消耗随机数
- 画：`TntRenderer`、`HookRenderer`、`PuffFx` 在 `entity/render.ts`。贴图一律 `NoColorSpace`：画面直接写 sRGB，标了 sRGB 会偏暗

### 天气和火（v20）

- `weather/index.ts`：`WeatherSystem`，由 `Terrain` 拿着，`Terrain.tick` 最先跑它。只通过 `WeatherWorld` 读写世界；游戏那边要插手的（难度、随机刻速度、闪电伤人、mod 拦截）在 `Terrain.hooks`，`Control` 填
- `weather/cycle.ts`：`Weather`。`raining / thundering` 是开关，`rainLevel / thunderLevel` 是程度；规则看 `isRaining`、`isThundering`，画面看 `levels(partialTick)`。存档存开关和倒计时（`WorldMeta.weather`），规则在 `WorldMeta.rules`
- 雨落到哪：`Chunk.top`（原版 MOTION_BLOCKING 高度），第一次问时整个区块算一遍，之后 `Chunk.set` 跟着改。哪些方块不挡雨在 `passRain.json`（原版导出）
- 下雨还是下雪：主线程不知道群系，`Terrain.climateAt` 第一次问一个区块时让 Worker 算（`climate` 任务：每一列地面的群系和气候），算好之前是 null，当成不下。数据包里没有群系文件时用 `climates.json`
- `Terrain.weather.rainingAt`（原版 isRainingAt）是大家共用的入口：耕地、火、`livingTick`（灭火）、怪物晒太阳、箭
- 天黑的程度 `Realm.skyDarken` 乘上了雨和雷，睡觉、刷怪、晒太阳都看它，所以这些地方几乎没改；只有雷暴刷怪单独看 `HostileWorld.thundering`
- `weather/lightning.ts`：`LightningBolt` 不是实体，在 `WeatherSystem.bolts` 里，不存档。`struck`（Control）管伤人。避雷针通电后 `Redstone.schedule` 8 tick 关掉
- `terrain/fire.ts`：`Fire`，和 `Growth` 一样自己管计划刻，`Terrain.updateBlock` 每写一格调 `changed`。存档不存计划刻，区块加载时看到火就重新安排。变老走 `setQuiet`（不重建网格）。能不能待住、贴着哪几面在 `placement.updateShape` 里
- 画：`weather/render.ts`、`sky/clouds.ts` 直接往画面写 sRGB（和天空盘一样自己写着色器）。绘制顺序：水 1 → 云 4、5 → 雨雪 6 → 闪电 7

### 附魔（v19）

- 数据：`items/enchantments.json`（`tools/vanilla/gen-enchantments.py` 从 jar 导出，保持原版的 JSON 格式）+ mod 的 `data/<ns>/enchantment/`。
  `items/enchant.ts` 只解释“效果”（add / multiply / set / remove_binomial……）和“条件”（伤害类型、生物标签、手上的东西、概率），不认识任何一种具体的附魔。
  游戏里只通过这几个函数问它：`enchantDamage`、`enchantKnockback`、`damageProtection`、`durabilityLoss`、`enchantAttributes` + `attributeValue`、`postAttack`、`ammoUse`、`enchantBlockXp`、`xpRepair`、`hasEnchantEffect`
- `ItemStack` 多了 `ench`、`name`、`repairCost`。拆分、复制都走 `withCount`，能不能叠看 `sameItem`；掉耐久只走 `tools.ts` 的 `wear`（耐久附魔在这里）
- 附魔台：`tableOptions(随机数, 种子, 物品, 书架数)`。玩家有一个 `enchantSeed`（存档），附一次换一个，所以没附之前选项不会变。
  铁砧、砂轮：`anvilResult`、`grindResult`，纯函数。`items/station.ts` 的 `StationMenu` 是四种台子共用的格子和花费（v33 加了锻造台），东西关掉界面就还
- 谁用：`Melee.attack`（锋利、击退、横扫、火焰附加）、`hurtByMob`（荆棘）、`releaseBow` 和 `Arrow.weapon`（力量、冲击、火矢、无限）、`updateArmor`（每 tick 把属性写到 `Player.sneakMultiplier / waterEfficiency`、`Vitals.oxygenBonus / burningTime`）、
  `Vitals.equipment`（保护类、免疫）、`mend`（经验修补）、`die`（消失诅咒）、`Inventory.stuckOn`（绑定诅咒）、`LootTables` 和 `builtinLoot`（时运、精准采集、抢夺：传整组物品进去）

### 动物繁殖和经验（v18）

- `player/xp.ts`：`Experience`（等级、进度、总数、分数）。进度是 float，每一步都 `fround`
- `entity/orb.ts`：`ExperienceOrb.tick(OrbWorld)`、`awardXp`（拆成球、和旁边的并）、`blockXp`（挖矿给多少；mod 方块的 `experience` 也在这里查）。
  `entity/thrown.ts`：`ThrownItem`。两种都由 `EntityManager` 拿着（`orbs`、`thrown`，和箭一样不存档），`dropXp(x, y, z, 点数)` 是唯一的入口
- 谁给经验：`Work.breakBlock`、`EntityManager.tick`（死的时候看 `killedByPlayer`）、`dropFurnaceXp`（`FurnaceEntity.used` 记着烧了什么，`ContainerMenu` 的 `onFurnaceTake` 或者挖掉熔炉时结账）、`EntityManager.breed`、`Person.die`。
  玩家每 2 tick 捡一份（`Person.pickUpXp`）
- 繁殖：`Mob.feed` → `love`（600 tick）→ AI 的 `breed` 目标（优先级在恐慌和被诱惑中间）→ `MobWorld.love.breed`。`age` > 0 是冷却。受伤清空 `love`（`vitals.onHurt`）。
  `ageUp(秒, forced)` 是催熟，`forcedAge` 照原版
- `entity/breed.ts`：`mixWool` 用合成表（`recipeBook`）算颜色
- 存档：`ChunkEdits.strays` 是还没放过动物的区块里的生物（`EntityManager.strays`），和 `entities`（同时表示“放过了”）分开
- 画：`entity/render.ts` 的 `OrbRenderer`、`ThrownRenderer`、`SparkleFx`（小心心，`Fx.onSparkle`）；经验条在 `ui/hud.ts`

### 脚本 mod（v16）

- `mod/script.ts`：`ScriptHost`。`load(mods())` 按 id 顺序用 `new Function('mc', 源代码)` 运行每个 mod 的脚本，给它一个自己的 `mc` 对象；
  加载到一半抛错时撤掉这个 mod 已经登记的东西。`emit(事件, 字段)` 按登记顺序调处理函数，返回带 `cancelled` 的事件对象；
  处理函数抛错时每个 mod 每个地方只在聊天栏报一次（`onError` → mod 列表）。`input(文字)` 是聊天栏：`/` 开头走命令。
- 游戏这边只通过 `GameBridge`（`Bridge.scriptBridge()`）：读写方块（状态编号）、掉落物、给物品、玩家、消息、区块、时间。脚本看到的方块是 `{ id, props, state }`
- 事件在 `control/work.ts`、`person.ts` 里发：`placeBlock`（右键）开头 `useBlock`，放之前 `placeBlock`；`breakBlock` 开头；鼠标右键没用掉时 `useItem`（在吃、拉弓之前）；
  `tickUsing` 吃完 `eat`；`attack` 算完伤害、还没扣血时（能改 `damage`）；`tick()` 里 `scripts.tick()`（`tick` 事件 + 随机刻）。没人听的事件不准备事件对象
- `terrain/randomTick.ts`：`RandomTicker`，原版 `ServerLevel.tickChunk` 的随机刻：区块中心离玩家 < 128 格，每个 section 挑 `speed` 格，原版的 LCG；
  用调色板跳过没有会随机刻的方块的 section。v17 起会随机刻的 = `growth.ts` 的 `RANDOM_TICKING` + `mc.onRandomTick` 登记的（`GameBridge.vanillaTicking`、`vanillaRandomTick`）
- 聊天栏：`ui/index.ts` 的 `initChat`、`openChat`、`closeChat`（T、/、回车、Esc、上下键），`#chatInput`
- 装带脚本的 mod：`installMods` 里 `confirm(scriptWarning(…))`；`ModCatalogEntry.script`、`scriptError`

### 在游戏里装 mod（v15）

- `mod/zip.ts`：`readZip(数据, 过滤)` 读中央目录，只认不压缩和 deflate；`inflate` 用 `DecompressionStream`（PNG 也用它）
- `mod/png.ts`：`decodePng` → RGBA；五种滤波，颜色类型 0/2/3/4/6，位深 1–16，tRNS；不支持隔行。不用 canvas：Node 测试里也能跑，没有颜色管理
- `mod/package.ts`：`packageFromFiles(文件, 文件名)` → `{ pkg, warnings }`。`mod.json` 或 `pack.mcmeta`（数据包，id = `slugId(文件名)`）；
  `data/**/*.json` 原样；`assets/<ns>/textures/{block,item}/*.png` → `to16` → `ModTextureDef.rgba`（base64）；`stripRoot` 去掉外面套的文件夹；最后 `validateMod`
- `mod/storage.ts`：IndexedDB `mc-replica-mods` / `mods`（`InstalledMod`）；关掉的 id 在 localStorage `mc-replica:disabled-mods`（自带的也能关，游戏没加载起来时也能改）
- `mod/boot.ts`：`chooseMods(自带, 装的, 关掉的, ?mods=)` → `{ mods, catalog }`，纯函数。同 id 用装的；检查不过的进 `catalog[].error`；按 id 排序
- `main.ts`：`chooseMods` → `setMods` + `setModCatalog` → `import('./game')`，失败时 `showBootError`（样式内联，`disableAll` 后刷新）。
  `worker/generate.ts`：`import('./worker')` 失败时所有请求回 `{ ok: false, error }`
- 启动时检查：`blocks.ts`（方块的纹理名不存在）、`painters.ts`（纹理的底图不存在）在模块加载时抛错，正好被 `main.ts` 接住
- `FACE_TEXTURES` 是 `Uint16Array`（纹理层号会超过 255）
- 菜单：`ui/index.ts` 的 `renderMods`（按 `modCatalog()` 画，开关、删除）、`installMods`、`bindModInstall`（`#modZip`、`#modDir`）

### mod 和注册（v14）

- `mod/content.ts`：mod 的格式（`ModManifest`、`ModBlockDef`、`ModItemDef`、`ModTextureDef`）和当前加载的 mod（`setMods` / `mods`）。
  **不能 import 任何游戏模块**。帮手：`modBlocks()` / `modBlock(name)`（补全默认值）、`modItems()`、`modTextures()`、
  `modData(dir)`（`data/<ns>/<dir>/…` → `[<ns>:<路径>, JSON]`）、`mergeModBlockTags(table)`（含 `VANILLA_TAG_INCLUDES`）、`splitId`、`blockLootTable`
- 启动：`main.ts` → `setMods(selectMods(bundledMods(), ?mods=))` → `import('./game')`。Worker：`pool.ts` 建 Worker 后先发 `{ mods }`，
  `worker/generate.ts` 收到后 `setMods` 再 `import('./worker')`，期间的请求排队
- 注册：各张表在模块加载时读 mod，接在原版后面。`states.ts`（属性）、`blocks.ts`（BLOCKS、COLLISION、HARDNESS、NEEDS_TOOL）、
  `LightEngine.ts`、`explosion.ts`（RESISTANCE）、`painters.ts`（`MOD_PAINTERS`，像素画；`MOD_CUTOUT`）、`tags.ts`、`tools.ts`、
  `items.ts`（MAX_STACK、名字）、`recipes.ts`（`modCraftingRecipes`）、`smelting.ts`、`lootLoader.ts`
- 世界生成：`datapacks.ts` 把每个 mod 的 `files` 当成一个数据包排在最后；`Registry.biomeModifier`；
  `pipeline.ts` 算每个群系的地物列表时先过 `applyBiomeModifiers`（`worldgen/feature/biomeModifier.ts`）
- 测试：`setMods` 必须在表建好之前，所以 `tests/mods.test.ts` 开头 `setMods` 后全部动态 import；
  `tests/helpers/genChunks.ts` 在子进程里按给的 mod 生成区块，`tests/loadMods.ts` 从磁盘读 mod

### 床和梯子（v13）

- `player/bed.ts`：纯函数，不碰画面。`bedAt`（点到哪一半都换成床头 + 朝向）、`checkSleep`（原版 `startSleepInBed` 的检查顺序，返回问题和要不要设重生点）、
  `tickSleepCounter` / `sleepOverlayAlpha`、`nextMorning`、`findStandUpPosition` + `safeDismount`（原版 `BedBlock` / `DismountHelper`）、`lookAtYaw`
- Control：`useBed`（右键床；下界、末地 → `explode(null, …, { fire, damage: 'bad_respawn_point' })`）、`startSleeping` / `stopSleeping` / `wakeUp`、
  每 tick 开头 `tickSleep`（跳过夜晚 → 计数、天亮醒 → 床没了就起来）；`sleeping` 时 `readInput` 是空的、不挖不用、镜头朝床脚。
  `respawnPoint`（存进 `PlayerSave.spawn`），`respawn` 时 `bedRespawn` 等区块加载好再在 `trySpawn` 里找站的地方。
  `onMessage(文字, 'actionbar' | 'chat')`、`onSleep(躺下了吗)` 给 UI
- `Vitals.beforeHurt`：过了免疫这几关、真要扣血之前（原版在这里 `stopSleeping`），Control 用它把人叫醒
- 梯子：`movement.ts` 的 `climbableAt`（`#climbable` 或梯子上方同朝向打开的活板门），ground travel 里在 `move` 前后各看一次；
  `living.ts` 清摔落距离、记 `Vitals.lastClimbable`（死亡信息）。`Player.minorHorizontalCollision` 单独一个字段
- 画法：`blocks.ts` 的 shape 多了 `bed`（5）、`ladder`（6），`mesher.ts` 的 `bedBlock` / `ladderBlock`

## 红石（v9.1）

`terrain/redstone.ts`：`Redstone` 有一个待处理队列（neighborChanged）和计划刻表。`Terrain.updateBlock` 写入后调用 `changed` + `process`，
`Terrain.tick` 调用 `tick`（到期的计划刻 → 再 process）。信号查询（`signalAt`、`bestNeighborSignal`）照原版的强弱充能规则；
红石线的形状由 `placement.updateShape` 调 `wireShape`。

## 方块模型（v7.1）

有原版资源包（`resourcepacks/`）时，方块的样子来自原版模型：

1. 主线程读资源包（`terrain/models/pack.ts`，只读用到的方块状态文件和它们引用的模型、parent），
   烘焙成“每个状态 → 部分 → 带权重的候选 → 四边形”（`models/bakery.ts`），发给每个 Worker（Worker 方法 `models`）。
2. 两边都调用 `setModels`（`models/index.ts`）生成网格要查的表：`USE_MODEL`、`OCCLUDES`（挡不挡邻居）、`SKIPS_SAME`、
   `SPLIT`（每个候选拆成“能贪婪合并的整面”和“其他四边形”）、`FACE_LOOKS`（面的样子：纹理层、染色字段、纹理映射 M·D + c）。
3. `meshSection`：整面照样贪婪合并；其他四边形逐个输出（`modelQuads`），平滑光照按顶点位置插值。
   多候选的模型按世界坐标挑（`Mth.getSeed` + LegacyRandomSource，和原版一样），所以 `meshSection` 要知道 section 的世界坐标（`origin`）。

纹理数组 = 程序画的纹理（v1~v7）+ 资源包的纹理。没有资源包、或者状态没有模型（箱子）时用 v7 的画法。

## 存档（v8）

`src/save/`：

- `store.ts`：IndexedDB（测试里用内存版）。worlds 一个世界一条；chunks 是改过的区块（键 `世界id|cx,cz`）；files 是导入的原版存档的文件
- `WorldSave.ts`：打开着的世界。打开时读出改动交给 `Terrain.edits`（区块加载时写回去，v0 起就是这样），
  `writeBlock` 记下改过的区块，`main.ts` 每 10 秒调用 `save`
- 原版存档：`Terrain.load` 先看区域文件里有没有这个区块（`anvil.regionChunk`，主线程只切片），有就发给 Worker 解码（`vanillaChunk`），
  没有或没生成完就照常生成。原版方块到我们的方块的对应在 `blockMap.ts`

## 网格与材质（v1）

- 一个 section 两个网格：不透明、半透明（水、冰）。每个顶点 20 字节（v7.1）：`position` Uint16×3（坐标 ×256）+ `uv` Int16×2（纹理坐标 ×256，v7.1）+ `info` Uint16×4（方向、纹理层、AO、染色字段）+ `light` Uint8×2（v6：天空光、方块光，各是 4 格之和）。
- 光照（v6）：顶点着色器用 `light` 查 16×16 的光照贴图（每帧按时间更新），再乘方向明暗和 AO。雾是原版的圆柱形雾。
- 所有方块共用一个 `ShaderMaterial`，纹理在一个 `DataArrayTexture` 里。v7.1 之前纹理坐标在着色器里按位置算，之后顶点里直接存（模型的面可以转 90°、只用一小块纹理）。
- 生物群系颜色（v4）：草、树叶、水的纹理是灰度的，要染色的像素 alpha = 0 作标记；着色器按世界 x, z 从三张 512×512 的颜色图（每列一个像素，按区块写入）取颜色相乘。网格不用为颜色重建。
- 包围球写死为 section 的外接球（位置放大存储，three 自动算的不对）。

## 各目录

| 目录 | 文件 | 职责 |
| --- | --- | --- |
| `core/` | `index.ts` | 场景、相机、渲染器、雾（空气里的雾由 sky/ 每帧给） |
| `sky/` | `formulas.ts` | 昼夜和光照贴图的公式（v6）：timeOfDay、skyDarken、天空色、雾色、日出日落、星星位置、lightmap |
| | `index.ts` | 天空的渲染：天空盘、日出日落扇形、太阳、月亮、星星；每帧更新光照贴图 |
| `player/` | `index.ts` | 玩家状态（位置、上一 tick 位置、速度、姿势、水深……）、原版物理常数 `PHYSICS`、姿势表 `POSES` |
| | `vitals.ts` | 生命值、饥饿、氧气、着火、药水效果的数据和规则（v10.4） |
| | `living.ts` | 一个活物的完整 tick：移动 + 什么时候受什么伤（v10.4） |
| `entity/` | `spawn.ts` 等 | 生物（v11）：区块生成时放动物、AI、寻路、打、模型渲染；怪物、刷怪、箭、爆炸（v11.1），见上面“生物（v11）” |
| `control/` | `index.ts` | 键鼠输入、20 TPS 循环 + 插值、镜头（眼高、摇晃、视野）、挖放方块、出生点 |
| | `movement.ts` | 一个 tick 的移动：原版的加速度、摩擦、跳跃、飞行、游泳、潜行、疾跑 |
| | `physics.ts` | AABB 按轴裁剪碰撞、抬步、潜行防掉落 |
| | `raycast.ts` | DDA 射线选方块 |
| `terrain/` | `index.ts` | 区块加载 / 卸载、`getBlock` / `setBlock`、改动记录、主线程重建网格 |
| | `chunk/Chunk.ts` | 一根区块柱：24 个 section + 每个 section 的网格；不压缩的方块 flat、光照 light（v6） |
| | `light/LightEngine.ts` | 光照引擎（v6）：光照属性表、每个面挡住哪几块（v40，`FACES`）、天空光源、按亮度分桶的扩散、区块光照、网格用的光照邻域 |
| | `light/LightUpdater.ts` | 挖放方块后的增量更新（v6）：熄灭 + 点亮 |
| | `light/lightProps.json` | 每种方块的 [lightBlock, lightEmission]，`tools/vanilla/gen-blocks.py` 从原版 jar 导出（v8.1 起所有方块，按状态） |
| | `chunk/Section.ts` | 16³ 的一段，非空气计数 |
| | `chunk/PalettedContainer.ts` | 调色板容器：单值 / 间接 / 直接三种模式，自动扩容 |
| | `chunk/BitStorage.ts` | 位压缩数组，值不跨整数 |
| | `blocks.ts` | 方块种类、每个面的纹理、是否实心、物品栏；v8.1 起原版全部方块，碰撞箱 `COLLISION`、破坏时间 `HARDNESS` |
| | `blockList.json`、`blockShapes.json` | 原版全部方块名；每个状态的碰撞箱和破坏时间（v8.1，`tools/vanilla/gen-blocks.py` 从原版 jar 导出） |
| | `mesh/mesher.ts` | 贪婪网格：面剔除 + 顶点 AO + 平滑光照（v6）+ 合并；Worker 和主线程共用 |
| | `mesh/materials.ts` | 纹理数组 ShaderMaterial：不透明 / 水 / 线框；生物群系颜色图；光照贴图、圆柱雾（v6） |
| | `textures/painters.ts` | 用代码画 16 张纹理 |
| | `textures/index.ts` | 纹理数组 |
| | `fluid/FluidTicker.ts` | 流体流动：计划刻、getNewLiquid、spread、岩浆遇水 |
| | `highlight/` | 选中方块的线框 |
| | `generator.ts` | 区块生成的调度器（v10.2）：原型 / 装饰 / 组装三种任务，结果存在主线程，每样只算一次 |
| | `worker/tasks.ts` | 三种任务的实现（v10.2）：把收到的原型、装饰放进 ChunkSource 的缓存，再调用原来的代码 |
| | `worker/generate.ts` | Worker 入口：init / proto / decorate / assemble / chunk / light / skyColors / f3 / slice |
| | `worker/surface.ts` | 区块原型（密度 → 方块 → 矿脉 → 地表）；装配（+ 地物 + 颜色 + section 压缩）；meshChunk：光照 + 网格（v6） |
| | `worker/pipeline.ts` | 区块源（v5）：缓存原型和装饰结果；4×4 区块的装饰区域 |
| | `worker/pool.ts` | Worker 池，请求交给最空闲的 Worker（v10.2 起区块生成不再按区域固定分配，原版存档的解码仍然是） |
| | `worker/protocol.ts` | 主线程 ↔ Worker 的消息类型 |
| | `worker/datapacks.ts` | 读取 `data/` 和 `datapacks/` |
| | `worldgen/` | 世界生成引擎，见下 |
| `ui/` | `index.ts` | 菜单、准星、物品栏、加载提示、死亡界面 |
| | `hud.ts` | 心、饥饿值、氧气泡、右上角的药水效果（v10.4） |
| | `icons.ts` | 物品栏的立体方块图标 |
| | `debug/f3.ts` | F3 调试屏（NoiseRouter 一行、内存 / 网格统计、Client Light、时间）；G、K 键 |
| | `debug/noiseMap.ts` | M 键噪声图面板 |

## worldgen：v0 的核心

不依赖 DOM 和 three，Worker 和 Node 测试直接用。从底到上：

| 目录 | 内容 |
| --- | --- |
| `math/` | 原版 `Mth` 的函数、MD5 |
| `random/` | `LegacyRandomSource`（= java.util.Random）、`XoroshiroRandomSource`、位置随机工厂 |
| `noise/` | `ImprovedNoise` → `PerlinNoise` → `NormalNoise`，`BlendedNoise`，`SimplexNoise`，`PerlinSimplexNoise`（v4，群系温度 / 草色噪声） |
| `registry/` | 数据包注册表：文件路径 → 资源 ID |
| `aquifer/` | 含水层：格子中心点、水位、压力墙、全局流体、预估地表高度 |
| `biome/` | 生物群系（v4）：气候参数表（`Climate`、`OverworldBiomeBuilder`）、方块坐标 → 群系的抖动缩放（`BiomeManager`）、群系 JSON 里的温度 / 颜色（`Biome`） |
| `ore/` | 矿脉（v5，噪声阶段） |
| `feature/` | 地物（v5）：世界接口和各种提供者（`core`）、放置修饰器（`placement`）、矿石 / 圆盘 / 积雪 / 巨型蘑菇 / 选择器（`features`）、树（`tree`）、地物排序和区块装饰（`decorate`）、方块标签（`tags`，v5.1 起由 `blockTags.json` 生成）；v5.1：植物（`vegetation`）、湖 / 泉 / 冰 / 晶洞 / 滴水石 / 地牢（`terrain`）、幽匿（`sculk`）、珊瑚（`coral`）；v5.2：化石（`fossil`）、下界（`nether`）、末地（`end`） |
| `carver/` | 雕刻器（v5.1）：洞穴、峡谷；下界洞穴（v5.2） |
| `surface/` | 地表规则（v4）：规则 JSON → 函数（`SurfaceRules`）、逐列应用 + 恶地石柱 / 冰山 / 陶瓦条纹（`SurfaceSystem`） |
| `density/` | 密度函数的各种类型、JSON 解析、样条（float）、`RandomState`、`NoiseChunk`、`PointCache` |
| `Worldgen.ts` | 总入口 |

```text
 JSON 文件 ──Registry──► 未绑定种子的树 ──RandomState(种子)──► 可求值的树
                                                              ├─ compute()     单点（= 游戏 F3）
                                                              └─ NoiseChunk    区块（= 生成方块，带插值）
```

**解析和种子分离**：数据包只解析一次，换种子时用 `mapAll(visitor)` 把噪声节点换成带真实噪声的节点。原版也是这样做的。

**同一个 visitor 机制用了三次**：`RandomState` 接种子、`NoiseChunk` 换成插值 / 缓存、`PointCache` 换成单点缓存。

## 测试

| 文件 | 内容 |
| --- | --- |
| `tests/parity.test.ts` | 与 Java 参照实现逐位对拍 |
| `tests/density.test.ts` | 自带数据包的解析、共享、错误信息、NoiseChunk |
| `tests/vanilla.test.ts` | 原版数据（没有就跳过） |
| `tests/game.test.ts` | 射线、碰撞、区块生成 |
| `tests/chunk.test.ts` | 位压缩、调色板、贪婪网格、纹理 |
| `tests/fluid.test.ts` | 流体流动规则、流体表面高度、含水层（原版数据） |
| `tests/movement.test.ts` | 移动速度、跳跃、飞行、潜行、抬步、碰撞、游泳，对照原版数值 |
| `tests/feature.test.ts` | 地物排序、HashSet 顺序；矿脉、矿石、树和原版存档逐格对照（v5）；其余地物按类别和原版完整存档对照（v5.1） |
| `tests/biome.test.ts` | 气候参数表、温度 / 草色、地表规则的每种条件、原版数据生成的区块（v4） |
| `tests/spawn.test.ts` | 区块生成时放的动物和原版服务端的世界逐只对照（v11）；下界的炽足兽（v49） |
| `tests/mobs.test.ts` | 动物的身体、打、击退、AI、寻路、战利品表、存档（v11） |
| `tests/armor.test.ts` | 盔甲减伤和原版服务端对照；掉耐久、盔甲格、存档；弓的力度、玩家射的箭（v12） |
| `tests/bed.test.ts` | 爬梯子、起床站在哪和原版服务端对照；睡觉的检查顺序、跳过夜晚、sleepCounter（v13） |
| `tests/mods.test.ts` | 示例 mod 的方块、物品、纹理、标签、工具、配方、战利品表、群系修改器；带 / 不带 mod 生成区块逐格比较（v14） |
| `tests/growth.test.ts` | 作物、树苗、草、树叶……和原版服务端同一个种子逐格对照（含 612 棵树）；canSurvive 对照；树的参数；树叶腐烂、支撑没了、播种、内置战利品表、水冲不掉耕地（v17） |
| `tests/xp.test.ts` | 经验等级、经验球和投掷物的轨迹、挖矿经验、羊毛混色、喂幼崽和原版服务端对照；繁殖、冷却、熔炉经验、打死生物给多少（v18） |
| `tests/enchant.test.ts` | 附魔台、铁砧、砂轮、伤害、减伤、属性和原版服务端对照（1384 条）；三个界面、耐久、时运、抢夺（v19） |
| `tests/fishing.test.ts` | 点着的 TNT、掉落物、浮标逐 tick 和原版服务端对照；每个状态的倒和舀、开阔水面、甩竿、收线、8500 次钓鱼的战利品；炼药锅、掉落物合并（v21） |
| `tests/machines.test.ts` | 会掉的方块、发射器、投掷器、火焰弹、漏斗和原版服务端对照（27866 个状态、505 次运行）；红石怎么触发、读原版存档、小盒子模型（v22） |
| `tests/rails.test.ts` | 389 个铁轨和矿车场景逐 tick、每辆车的位置和下车点和原版服务端对照；打碎、TNT 矿车、存档、放铁轨放车、准星、发射器（v25） |
| `tests/brewing.test.ts` | 281 种配方、120 座酿造台、160 串效果、57 只猪的落地、60 瓶喷溅、24 团药水云、药箭、属性，和原版服务端对照；界面、存档、合成药箭、发射器（v26） |
| `tests/monsters27.test.ts` | 2352 个史莱姆区块、69 个史莱姆场景、24 次分裂、90 个女巫场景、120 次传送、220 个对视角度、64 个翻脸过程、42 次挨打、300 次拿放方块，随机数换成同一条“纸带”后和原版服务端对照；刷怪规则、存档、掉落（v27） |
| `tests/portals28.test.ts` | 108 个门框（点着、拆掉）、70 次点火、50 次造门、40 次找门、60 片不规则的门、180 次进出、10 串计时，和原版服务端对照；走一个来回、两个维度的存档、原版存档里的门、简化的下界（v28） |
| `tests/fortress29.test.ts` | 61 座要塞怎么拼、4 座要塞的每一格、576 个格子里是要塞还是堡垒遗迹、8 个生成好的下界区块、46 个刷怪笼场景、烈焰人开火和飞、50 个战利品箱，和原版服务端对照；简化下界里的要塞、mod 改要塞、地牢、存档（v29） |
| `tests/nether30.test.ts` | 36 个岩浆怪、46 个恶魂、15 个僵尸猪灵、15 颗大火球、13 次传送门刷怪、121 行方块规则、20 组电荷、雷劈猪、手里的东西，随机数换成“纸带”后和原版服务端对照；自己刷、刷怪笼、存档、掉落（v30） |
| `tests/piglin31.test.ts` | 140 个场景里每一 tick 在想什么、拿着什么、射和扔出去的东西，40 只猪灵想不想捡 34 样东西，24 次疣猪兽顶人，40 只刚刷出来的穿什么，160 次以物易物，7 次僵尸化，方块规则，和原版服务端对照；存档、掉落、繁殖、怪物还手、弩、和平模式（v31） |
| `tests/bastion32.test.ts` | 40 座堡垒遗迹、40 座哨站、24 座随机零件怎么拼，20 座的每一格、86 个箱子的种子、307 只生物，全部方块的全部状态转三次，100 个战利品箱，和原版服务端对照。堡垒遗迹的要有原版零件才跑 |
| `tests/smithing33.test.ts` | 每种物品放得进哪一格、482 组材料做出什么、四种台子乱点 103 段、身子往哪转 12 段，和原版服务端对照；纹饰的图案和颜色，纹饰跟着盔甲走，方块侧面的贴图 |
| `tests/end34.test.ts` | 61 座要塞怎么拼、5 座的每一格、128 座在哪、6 个生成好的区块、370 种框架摆法、12 只末影之眼逐 tick、蠹虫叫醒哪几块（12 次）往哪钻（40 次）、出生平台、回去的门，和原版服务端对照；简化的末地（v34）。在哪、生成好的区块要有原版数据才跑 |
| `tests/dragon35.test.ts` | 25 段飞行、30 条路、24 串挨打、8 次撞方块、10 次扇翅膀、8 个种子的折跃门顺序、20 座折跃门通到哪、复活的每一步，和原版服务端对照；一整场战斗，复活到一半停下（v35）。折跃门通到哪要有原版数据才跑 |
| `tests/city36.test.ts` | 60 座末地城怎么拼、8 座的每一格、171 个地方有没有城，潜影贝贴哪一面、开壳、开火、导弹怎么拐，16 段滑翔，9 次烟花，25 个宝箱，和原版服务端对照；鞘翅的耐久和撞墙、区块没生成时停下、展示框、潜影盒、烟花的配方（v36）。每一格和有没有城要有原版数据才跑 |
| `tests/boat38.test.ts` | 28 段船（漂、划、上岸、冰上、河里、沉下去），60 次下船站哪，17 种坐法，13 段三叉戟，4 次打中生物，96 次挡，40 次激流，15 次互相推开，和原版服务端对照（v38） |
| `tests/wither41.test.ts` | 26 段凋灵打架的每一 tick（在哪、三个头盯着谁往哪转、什么时候往哪吐），88 次挨打，撞碎哪些方块，头颅怎么飞，25 种搭法，25 个底座，26 根光柱，每种状态挡不挡光柱，108 个人得到什么 |
| `tests/witherPlay41.test.ts` | 接到游戏里的那一层：叫出来、11 秒以后炸、打谁、头颅砸中（和原版对照）、蓝头颅、凋灵玫瑰、下界之星、存档；信标亮和灭、付钱、升到 II、mod 事件；爆炸点火、掉东西 |
| `tests/people42.test.ts` | 真的世界、真的人，在 node 里跑（`tests/realm.ts` 搭的，只有地形是假的）：来和走、按键、跟着走、怪物盯谁、狗认主、箭和剑打人、谁捡到归谁、睡觉、挖和放、爆炸、刷怪、坐船、死了回来、换人操作、存档、换维度、mod 接口、`/player`、保镖 mod |
| `tests/realm42.test.ts` | 从主控类里搬出来的老规则，以前只能在浏览器里试：生物看哪个人、矿车、雷、床、末影珍珠、捡经验、横扫和击退、准星、吃喝、换维度之前收手、读档站哪儿；还有公开版的盔甲贴图归谁画 |
| `tests/mounts49.test.ts` | 骑着猪、炽足兽走 38 段，40 次下来，210 次右键，28 次甩杆子，77 次掉下来，和原版服务端逐 tick 对照 |
| `tests/mountsPlay49.test.ts` | 接到游戏里的那一层：装鞍、听不听、甩杆子、冷、存档、下界里刷、背着谁、谁带路；隔着延迟骑，每一步比到最后一位；mod、声音 |
| `tests/camel50.test.ts` | 骑着骆驼走 21 段 3210 刻，160 次右键，30 次下来，和原版服务端逐 tick 对照 |
| `tests/camelPlay50.test.ts` | 接到游戏里的那一层：两个人坐、换人牵、坐下站起来、冲和歇、疾跑、一起摔、鞍、存档、自己想干什么、翻栅栏；隔着延迟骑，每一步比到最后一位；mod、声音 |
| `tests/ride48.test.ts` | 隔着延迟划船、骑马（`tests/far.ts` 的线）：每一步两边比到最后一位，一刻补两步、停着等，上去下来，两个人一条船，睡莲，沉船，声音，mod |
| `tests/net43.test.ts` | 主人和客人都在 node 里，中间的线真的变成字节：进门、按键、混战 160 刻每刻逐个字段比、背包只告诉本人、乱说话的请出去、走了再来、换维度 |
| `tests/looks43.test.ts` | 让画面的代码在假画布（`tests/screen.ts`）上跑一遍，读过的字段都得在 `net/looks.ts` 里 |
| `tests/ground43.test.ts` | 没有浏览器的世界：造地形、存在文件夹里再打开；主人和客人各造各的地，方块和光照逐格相同 |
| `tests/online44.test.ts` | 切块、邀请码、网址跑不到外面去、WebSocket 的长短和坏帧；真的开服务器、真的连进来：密码、人满、换人带头、去下界、再来东西还在 |
| `tests/steady.ts` | 让随机数每次都一样；`MC_SEED=3 npm test` 换一组。写新测试先叫它（`tests/realm.ts` 的 `open()` 已经叫了） |
| `tests/village40.test.ts` | 100 个格子里有没有村庄、每一块在哪，30 个盖好的区块的每一格、箱子、生物，78 个村民从新手到大师挂出来的买卖，60 串价钱，40 串名声，40 间铺子几天的买卖，65 个群系的人穿什么，一天的安排，全部方块状态六个面挡不挡光，和原版服务端对照；公开版的村庄（v40）。前两项要有原版数据才跑 |
| `tests/villagePlay40.test.ts` | 接到游戏里的那一层：找工作、上班、睡觉、开门、种地、生孩子、敲钟、逃跑、叫铁傀儡、交易界面、升级、补货、名声、搭铁傀儡、变僵尸村民和治好、存档、mod（v40） |
| `tests/pets39.test.ts` | 19 段骑马，40 次下马，404 次右键，40 窝宝宝，36 匹刚生成的马，65 个群系的狼，40 次挨打，30 次摔，36 次骑野马，26 次传送，17 段蹄声，和原版服务端逐个对照（v39） |
| `tests/petsPlay39.test.ts` | 接到游戏里的那一层：骑、跳跃条、马背上的格子、认主、坐下、帮主人打、谁怕谁、睡觉送礼物、豹猫怎么刷、目标系统、存档、mod（v39） |
| `tests/hands38.test.ts` | 接到游戏里的那一层：副手、换手、先用哪只手、放船坐船划船、动物上船、打坏、存档、读档坐回去、盾被打掉、忠诚、引雷、发射器、mod（v38） |
| `tests/sound37.test.ts` | 22 段路每一步响什么、多大声，和原版服务端对照；状态变了响哪一声，多久叫一次，周围的声音，远近，`sounds.json`，字幕；每个会响的名字都合得出来、不爆音（v37） |
| `tests/dragons35.test.ts` | 接到游戏里的那一层：打水晶、放水晶、爆炸、龙息、准星、折跃门、存档、v34 的存档、原版的 `DragonFight`（v35）；`tests/dragonMods35.test.ts` 是 mod 里挖不动的方块 |
| `tests/structures32.test.ts` | 手画的模板、mod 包里的 `.nbt`、让开要塞、还不会的不造、神坛贴着地面、生物只放一次、存档、`/place` |
| `tests/pistons.test.ts` | 462 个活塞场景逐 tick、实体的位置、每个状态推不推得动和原版服务端对照；掉落、推到一半存档、世界边界、mod 拦截（v24）。重放用的小世界在 `tests/circuitBench.ts`，和电路的测试共用 |
| `tests/circuits.test.ts` | 150 个红石电路逐 tick、每个状态的信号和支撑、阳光探测器、标靶和原版服务端对照；零件掉落、红石线的点、陷阱箱（v23） |
| `tests/weather.test.ts` | 天气循环、降水、天黑程度、积雪结冰、火、闪电和原版服务端对照；着火和下雨、雷暴刷怪、闪电苦力怕、避雷针的红石、存档、颜色（v20） |
| `tests/scripts.test.ts` | 随机刻的挑格子公式和原版对照、范围、跳过；示例 mod「魔法花园」的每个事件和命令；内置命令、聊天；脚本出错、命令重名、mc.world；包里的脚本（v16）。用假的世界（真的 Chunk） |
| `tests/modzip.test.ts` | 读 ZIP、PNG（各种格式和滤波）、纹理缩放、包 → mod、数据包、装不了的包、启动时选 mod；用 zip 里的 mod 和数据包完整启动（v15）。测试用的 zip / PNG 由 `tests/helpers/fileFormats.ts` 现场生成 |
| `tests/monsters.test.ts` | 爆炸伤害、箭的飞行和原版服务端逐个对照；天黑程度、刷怪规则、难度、护甲；四种怪物的行为、刷怪和消失、存档（v11.1） |
| `tests/vitals.test.ts` | 摔落、溺水、岩浆、着火、窒息、仙人掌、岩浆块、掉出世界、药水效果和原版服务端的猪逐 tick 对照；饥饿、消耗度、吃东西、存档（v10.4） |

## 区块的生成流程（v5）

```text
proto(cx, cz)            密度 → 方块（含水层、矿脉）→ 地表规则 → 雕刻器（v5.1）    protoChunk()
decoration(cx, cz)       复制周围 3×3 个原型 → 先叠上同一装饰区域里排在前面的区块的装饰
                         → 按原版顺序放这个区块的地物（每步、每个地物一个种子）→ 记下改了哪些格子
withDecorations(cx, cz)  原型 + 周围 3×3 个区块的装饰（按区域、区域内先 z 后 x 的顺序叠）→ 气泡柱（v5.2）
generateChunk(cx, cz)    18×18 列（中间是 withDecorations，外圈来自邻居）→ 颜色 → section + 网格
                         + 挨着空气的水 / 岩浆记下来，加载后流一次（泉、湖，v5.1）
```

原版对照工具在 `tools/vanilla/`：读原版存档（.mca / NBT）、逐格比较、生成测试数据，用法见那里的 README。

