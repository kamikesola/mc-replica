# 原版对照工具（v5）

用原版服务端生成存档，再和我们生成的区块逐格比较。原版 jar 和存档都不放进仓库。

## 1. 准备服务端

1. 下载和游戏同版本的 `server.jar`（地址在 `.minecraft/versions/<版本>/<版本>.json` 的 `downloads.server.url`），放进一个空文件夹
2. 在同一个文件夹里写 `server.properties`：

   ```properties
   level-seed=42
   online-mode=false
   generate-structures=false
   pause-when-empty-seconds=-1
   level-name=bare
   ```

   `pause-when-empty-seconds=-1` 很重要：1.21.2 起没人在线 60 秒后服务端会暂停，forceload 的区块就不生成了。
3. `eula.txt` 写 `eula=true`（表示你同意 Mojang 的 EULA）

## 2. 生成对照存档

```text
python3 tools/vanilla/make-world.py <服务端文件夹> bare bare <原版 worldgen 目录>
java -Xmx3G -jar server.jar nogui
```

服务端启动后在控制台输入（每条之间等几秒）：

```text
forceload add -64 -64 63 63
save-all flush
stop
```

`tools/vanilla/areas.txt` 是 v5 用到的 21 个群系样本区域（群系名、区块 x、区块 z），每个区域 forceload 以它为中心的 4×4 个区块。
`tools/vanilla/areas51.txt` 是 v5.1 加的 19 个区域（繁茂洞穴、溶洞、深暗之域、暖水海洋、冰刺之地、冻洋、樱花树林、苍白之园……），
用 `tools/vanilla/find-biomes.ts` 按种子 42 找出来。v5.1 的“完整地物”存档：

```text
python3 tools/vanilla/make-world.py <服务端文件夹> full full <原版 worldgen 目录>
cat tools/vanilla/areas.txt tools/vanilla/areas51.txt \
  | awk '{x=$2*16; z=$3*16; printf "forceload add %d %d %d %d\n", x-32, z-32, x+31, z+31}' > full-areas.txt
# 启动服务端，把 full-areas.txt 里的命令逐条输入控制台（每条等几秒），最后 save-all flush、stop
```

`make-world.py` 的模式：`bare`（不放地物、不雕刻）、`carvers`（只雕刻）、`ores` / `trees`（只留一类地物）、`full`（原版全部）、
`only:a,b`（v5.2：只留列出的 placed_feature，保留雕刻器；我们这边用 `diff-areas.ts --features a,b` 或 `FEATURES=a,b probe.ts` 对照）。

下界、末地（v5.2）：`tools/vanilla/areas52.txt` 里的区域名带 `nether:` / `end:` 前缀；forceload 要在对应维度执行：

```text
execute in minecraft:the_nether run forceload add <x1> <z1> <x2> <z2>
execute in minecraft:the_end run forceload add <x1> <z1> <x2> <z2>
```

存档里下界在 `DIM-1/`、末地在 `DIM1/`，比较工具会自己找。

## 3. 比较

```text
npx tsx tools/vanilla/diff.ts <存档文件夹> -2 -2 1 1          # 逐格比较，列出最多的 40 种差别
FEATURES=0 npx tsx tools/vanilla/diff.ts <存档文件夹> ...     # 只比较地形（不放地物）
npx tsx tools/vanilla/make-feature-fixture.ts <trees 存档> <trees2 存档> <ores 存档> tools/vanilla/areas.txt <bare 存档>
                                                              # 重新生成 tests/fixtures/features.json
npx tsx tools/vanilla/diff-areas.ts <存档> tools/vanilla/areas.txt tools/vanilla/areas51.txt
                                                              # v5.1：按区域比较，最后列出每种方块的一致率
npx tsx tools/vanilla/probe.ts <存档> <cx> <cz> <方块名>     # v5.1：某种方块哪几格对不上，带六个邻居
npx tsx tools/vanilla/make-full-fixture.ts <full 存档> tools/vanilla/areas51.txt tools/vanilla/areas.txt
                                                              # v5.1：重新生成 tests/fixtures/features51.json
python3 tools/vanilla/gen-tags.py <解包的 jar 目录>          # v5.1：从原版 jar 展开方块标签，写 blockTags.json（v9 多了栅栏、墙、楼梯等 12 个）
npx tsx tools/vanilla/structures-to-json.ts <server.jar 或者解压出来的 data/minecraft/structure> datapacks/vanilla/structure
                                                              # v5.2：化石的结构模板（.nbt → JSON）
python3 tools/vanilla/gen-blocks.py <generated/reports/blocks.json> <server-1.21.4.jar> <libraries 目录>
                                                              # v8.1：原版全部方块（代替 v6 的 gen-light.py、v7 的 gen-states.py）：
                                                              #     方块名 → src/terrain/blockList.json，属性和取值 → stateDefs.json，
                                                              #     光照 → light/lightProps.json，碰撞箱和破坏时间 → blockShapes.json，
                                                              #     完整的光照状态表 → tools/vanilla/out/light-states.tsv（不进 git）
python3 tools/vanilla/gen-items.py <generated/reports/items.json> <1.21.4 的 jar>
                                                              # v10 / v10.1：物品表 → src/items/itemList.json，工具规则和耐久 → tools.json，
                                                              #     工作台配方（964 个，物品标签展开）→ recipes.json
npx tsx tools/vanilla/diff-light.ts <bare 存档> --range -3 -3 2 2 --bare
                                                              # v6：天空光、方块光逐格比较（bare 存档要加 --bare）
npx tsx tools/vanilla/diff-light.ts <full 存档> --vanilla-blocks --areas tools/vanilla/areas51.txt tools/vanilla/areas.txt
                                                              # v6：用原版存档里的方块算，只检验光照引擎；去掉 --vanilla-blocks 是端到端
npx tsx tools/vanilla/make-light-fixture.ts <bare 存档> <bare52 存档>
                                                              # v6：重新生成 tests/fixtures/light6.json
STATES=1 npx tsx tools/vanilla/diff-areas.ts <full 存档> tools/vanilla/areas.txt tools/vanilla/areas51.txt
                                                              # v7：同时比较完整状态（带属性），差别按状态列出
npx tsx tools/vanilla/make-state-fixture.ts <full 存档> tools/vanilla/areas.txt tools/vanilla/areas51.txt
                                                              # v7：重新生成 tests/fixtures/states7.json
npx tsx tools/vanilla/make-save-fixture.ts <full 存档> 17 -17 1
                                                              # v8：剪一个 9 个区块的小存档 → tests/fixtures/save8/
python3 tools/vanilla/extract-assets.py <客户端 1.21.4.jar>
                                                              # v7.1：方块模型和纹理 → resourcepacks/vanilla/（见 resourcepacks/README.md）
```

`blocks.json` 是原版服务端的数据报告：`java -DbundlerMainClass=net.minecraft.data.Main -jar server.jar --reports`，
输出在 `generated/reports/`。v7 起 `diff.ts` 比较的是区块“落定”之后的结果（树叶的 distance 要看周围 3×3 个区块，见
`src/terrain/worldgen/feature/settle.ts`），所以开着地物时会慢一些。

`gen-blocks.py` 要的 jar 是 bundler 里面那个真正的服务端（`META-INF/versions/1.21.4/server-1.21.4.jar`），
libraries 是 bundler 运行一次后解出来的 `libraries/` 目录。它会编译 `BlockDump.java` 并直接调用原版的类
（jar 是混淆过的：几个手查的名字写在 Java 文件的注释里，碰撞箱、破坏时间的方法用反射按“已知方块的值”认出来），所以需要 JDK。

原版存档里的光照偶尔是“没算完”的（保存时还有光照更新在排队）：`diff-light.ts` 会检查每格是否满足
“亮度 = max(光源, 邻居 − 代价)”，不满足的标成“原版没算完”，并给出去掉这些区块之后的一致率。

## 4. 查原版代码

server.jar 里的类名是混淆过的。用 JSON 里出现的字符串（比如 `mangrove_root_placement`）在解压出来的 class 文件里找，
再用 `javap -c -p 类名.class` 看字节码。v5 用这个办法确认了红树根放置器和 `Mth.sin` 的细节；
v5.1 用它核对了几乎每个新地物的随机数顺序（地物名在 `Feature` 注册类里，和 `new 类名` 挨着，可以批量对应）。
v6 的光照：`esr` = LightEngine、`est` = SkyLightEngine、`esi` = BlockLightEngine、`esk` = ChunkSkyLightSources、
`dwx` = BlockBehaviour（`i_` 是 getLightBlock 的默认实现、`e_` 是 propagatesSkylightDown）。

## 5. 烧炼配方、燃料表、熔炉对照（v10.3）

和 `gen-blocks.py` 一样，要用 bundler 里面那个服务端本体和它的库。官方 server.jar 改名成 .zip 解开（或者 `unzip server.jar -d server-extract`）：
本体在 `META-INF/versions/1.21.4/server-1.21.4.jar`，库在 `META-INF/libraries/` 下（层级很深，把所有 .jar 拷进一个 `libs/` 目录更方便）。
这些文件都被 `.gitignore` 忽略。

```bash
python3 tools/vanilla/gen-smelting.py        server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs
python3 tools/vanilla/make-furnace-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs
```

- `gen-smelting.py` → `src/items/smelting.json`。配方直接读 jar 里的 `data/minecraft/recipe/`。燃料表在原版 1.21.4 里写在代码里
  （FuelValues.vanillaBurnTimes，混淆后是 `duy`），而且大多按物品标签加，标签要等数据包加载才有内容，所以不调用这个方法，而是读它的字节码：
  用 `javap -c` 拿到“哪个字段、多少 tick、add 还是 remove”的序列（时间写成基准 200 × 倍数，脚本里有个小的栈求值），
  `FieldNames.java` 启动原版读出混淆字段的真名，标签按 jar 里的 JSON 展开后按顺序重放
- `make-furnace-fixture.py` → `tests/fixtures/furnace10.3.json`。开一个超平坦的服务端，`tick freeze` 冻住，每个场景 `setblock` 一个带东西的熔炉，
  `tick step` 一点点走，每个检查点 `data get block` 读方块实体、`execute if block … [lit=true]` 看状态。
  注意 1.21.2 起服务端没人时 60 秒后会暂停（`pause-when-empty-seconds`），脚本里关掉了；熔炉的计时在 NBT 里是 short（写 `200s`）

## 6. 生命值、饥饿、伤害（v10.4）

同样用解开的服务端本体和库，另外要一份数据报告（物品的食物组件在里面）：

```bash
java -cp "server-extract/META-INF/versions/1.21.4/server-1.21.4.jar:server-extract/libs/*" net.minecraft.data.Main --reports --output reports-out
python3 tools/vanilla/gen-vitals.py           server-extract/META-INF/versions/1.21.4/server-1.21.4.jar reports-out/reports/items.json
python3 tools/vanilla/make-damage-fixture.py  server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs
```

- `gen-vitals.py` → `src/player/vitals.json`。食物（饥饿值、饱和度、吃多久、效果、剩下的碗）来自 `items.json`；
  伤害类型的消耗度和标签来自 jar 里的 `data/minecraft/damage_type/` 和 `tags/damage_type/`；
  其余是代码里的常数，用 `javap -c` 读：`FoodData`（构造里的 20 / 5，`tick` 里的 4、10、6、18、80、10……按顺序核对，样子变了就报错）、
  `ServerPlayer.checkMovementStatistics`（疾跑 0.1、水里 0.01、走路 0）和 `jumpFromGround`（0.2 / 0.05）、`Block.playerDestroy`（0.005）、
  `MobEffects` 的注册表（名字、颜色、好坏）和生命恢复 / 中毒 / 凋零的间隔（`bipush N; iload_2; ishr`）
- `make-damage-fixture.py` → `tests/fixtures/damage10.4.json`。服务端里没有玩家，所以用猪：摔落、溺水、着火这些写在 `LivingEntity` / `Entity` 里，
  猪和玩家走同一段代码。21 个场景，每个 tick 记生命值、伤害吸收、氧气、着火计时、摔落距离、受伤动画、高度、效果。要点：
  - `NoAI` 的猪连重力都没有，所以用带 AI 的猪、移动速度属性设 0；带 AI 的猪在水里会往上游（随机的），溺水和岩浆的场景头顶封一块玻璃
  - `tick step 1` 之后把 `time query gametime` 和 `data get entity` 放在同一批命令里发，游戏时间正好加 1 才记下，保证每行对应确定的 tick
  - 刚 `forceload` 的区块要过几 tick 才开始让实体动，所以先把所有场景的区块加载好、走 100 tick 再开始

## 7. 动物（v11）、怪物（v11.1）

```bash
python3 tools/vanilla/gen-entities.py         server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs reports-out/reports/items.json
python3 tools/vanilla/make-entity-fixture.py  server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs datapacks/vanilla/worldgen
```

- `gen-entities.py` → `src/entity/entities.json`：
  - 大小：EntityType 的注册代码（`ldc "pig"` 后面的 `sized(w, h)`、`eyeHeight(e)`、`immuneTo(...)`）
  - 生成规则：SpawnPlacements 的注册代码（放置类型、高度图、规则方法；规则方法是 lambda，用 `javap -v` 的 BootstrapMethods 找到），
    再看规则方法里查的方块标签（BlockTags 的字段 → 名字）
  - 属性：服务端里召唤、`attribute <实体> <属性> base get`（冻住时 NBT 的 attributes 是空的）
  - 爱吃的东西（物品标签 pig_food 等）、武器的攻击力 / 攻击速度（items.json 的 attribute_modifiers）
- `make-entity-fixture.py` → `tests/fixtures/spawn11.json`：种子 42、完整地物（make-world.py 的 full 模式），forceload `areas.txt` 的 21 个区域，
  读存档里 full 区块的动物（`entities/*.mca`）。要点：
  - 先 `tick freeze`：forceload 的区块没人也会跑实体 tick，动物生成以后会走动
  - `execute if loaded` 在控制台没有输出，所以隔 20 秒 `save-all flush` 一次，自己读区域文件看区块的 Status

v11.1 加的：

```bash
python3 tools/vanilla/gen-entities.py           ...（同上，多导出僵尸、骷髅、苦力怕、蜘蛛和箭的大小）
python3 tools/vanilla/gen-blocks.py             reports-out/reports/blocks.json server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs
python3 tools/vanilla/gen-vitals.py             server-extract/META-INF/versions/1.21.4/server-1.21.4.jar reports-out/reports/items.json
python3 tools/vanilla/make-explosion-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs
```

- `gen-blocks.py` 多一列爆炸抗性：`BlockDump.java` 在 Block 上找没有参数、返回 float、石头 6 / 黑曜石 1200 / 基岩 3600000 的方法，写进 `blockShapes.json` 的 `resistance`
- `gen-vitals.py` 多导出伤害类型的 `scaling`（随不随难度变）和 `no_knockback`、`is_explosion`、`is_projectile` 标签
- `make-explosion-fixture.py` → `tests/fixtures/explosion11.1.json`：超平坦世界、`tick freeze`，3 个 TNT（引信 1）周围放 12 只没有 AI、生命值上限 200 的生物，
  中间挡石墙、台阶、栅栏、玻璃；5 支给定位置和速度的箭。`tick step 1` 一次读生命值（爆炸伤害），之后每 `tick step 1` 读箭的位置，共 40 tick

## 8. 盔甲（v12）

```bash
python3 tools/vanilla/gen-items.py          reports-out/reports/items.json server-extract/META-INF/versions/1.21.4/server-1.21.4.jar
python3 tools/vanilla/make-armor-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs
```

- `gen-items.py` 多写一个 `src/items/armor.json`：带 `minecraft:equippable`、部位是头 / 胸 / 腿 / 脚的物品（34 种），
  `attribute_modifiers` 里的护甲、韧性、击退抗性，`damage_resistant`，`damage_on_hurt`
- `make-armor-fixture.py` → `tests/fixtures/armor12.json`：超平坦世界、`tick freeze`，19 只村民（没有 AI、生命值上限 200）穿上盔甲（`ArmorItems`），
  `tick step 1` 让装备的属性生效，再 `damage <它> <伤害> <类型>`，读生命值和盔甲的耐久（村民的盔甲不掉耐久：原版只有玩家会掉）

## 9. 梯子和床（v13）

```bash
python3 tools/vanilla/gen-tags.py           <解包的 jar 目录>
python3 tools/vanilla/make-climb-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs
python3 tools/vanilla/make-bed-fixture.py   server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs
```

- `gen-tags.py` 多导出三个方块标签：`climbable`（能爬）、`invalid_spawn_inside`（起床、重生不能站进去）、`fire`（危险方块）
- `make-climb-fixture.py` → `tests/fixtures/climb13.json`：超平坦世界、`tick freeze`，搭梯子、藤蔓、梯子上方的活板门，
  召唤 5 个给定位置和速度的盔甲架，每 `tick step 1` 读一次 Pos，共 40 tick
- `make-bed-fixture.py` → `tests/fixtures/bed13.json`：12 种床边的场景，召唤带 `SleepingX/Y/Z` 的村民（召唤出来就睡在床上），
  `damage <它> 0` 让它醒（`hurtServer` 一开头就 `stopSleeping`），读 Pos 和 Rotation

## 作物、树苗、草的随机刻（v17）

```text
javac -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/GrowthDump.java
python3 tools/vanilla/make-growth-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

写出 `tests/fixtures/growth17.json`。`GrowthDump` 在服务端进程里用固定种子直接调方块的 `randomTick`、骨粉、`canSurvive`，约 2 分半钟。

## 经验、经验球、投掷物（v18）

```bash
javac -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/XpDump.java
python3 tools/vanilla/make-xp-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

写出 `tests/fixtures/xp18.json`，约 1 分钟。和 `GrowthDump` 一样在服务端进程里跑：自己造经验球、鸡蛋、一个没联网的玩家，一 tick 一 tick 地推，记下位置；
再把每种矿石给多少经验、16 × 16 种羊毛混色、加经验以后的等级导出来。

## 附魔（v19）

```bash
python3 tools/vanilla/gen-enchantments.py <generated/reports/items.json> <1.21.4 的 jar>      # → src/items/enchantments.json
javac -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/XpDump.java tools/vanilla/EnchDump.java
python3 tools/vanilla/make-ench-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

第二步写出 `tests/fixtures/ench19.json`，约 1 分钟：在服务端进程里打开真的附魔台、铁砧、砂轮菜单，放东西进去，读出结果和要花的等级。

## 桶、TNT、钓鱼（v21）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java
python3 tools/vanilla/make-fishing-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

不到 1 分钟。写出 `tests/fixtures/fishing21.json`，还有 `src/terrain/forceSolid.json`（写明算不算实心的方块）、`src/items/fishingLoot.json`（钓鱼的四张战利品表）。
在服务端进程里直接放出点着的 TNT、掉落物、浮标，一 tick 一 tick 记位置；每个方块状态各倒一次水、一次岩浆、舀一次；钓鱼的表用 0、1、2……的种子各抽一次。
跑之前 `/tick freeze`，不然摆好的水会自己流开。

## 红石电路（v23）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump}.java
python3 tools/vanilla/make-circuit-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

不到 1 分钟。写出 `tests/fixtures/circuits23.json` 和 `src/terrain/support.json`（方块顶面托不托得住火把、中继器）。
每个电路是一串“第几 tick 在哪做什么”，加一个电路只要在 `make-circuit-fixture.py` 里写一行 `circ(...)`，测试会自己跟上。

## 活塞（v24）

```bash
python3 tools/vanilla/make-piston-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

和上面用同一个探针（`CircuitDump`），公共的部分在 `circuits.py`。写出 `tests/fixtures/pistons24.json` 和 `src/terrain/push.json`（哪些方块推不动、推就碎、只能推）。
动作多了 `ent`（放一头牛或者点着的 TNT，每 tick 记位置）。想多试一些随机的机器，改脚本里的种子和 `range(120)` 就行。

## 下界传送门（v28）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java tools/vanilla/MachineDump.java tools/vanilla/CircuitDump.java tools/vanilla/BrewDump.java tools/vanilla/MonsterDump.java tools/vanilla/PortalDump.java
python3 tools/vanilla/make-portal-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

半分钟左右。写出 `tests/fixtures/portals28.json`。造门用的地形不存在夹具里：`PortalDump.terrain` 和测试里各有一份一样的公式，按种子现算。
找门的场景要分两步：先 `poi` 摆门，再 `near` 去找。原版登记兴趣点是排队的，同一个任务里查不到。

## 凋灵、信标（v41）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump,SoundDump,BoatDump,PetDump,VillageDump,WitherDump}.java
python3 tools/vanilla/make-wither-fixture.py <服务端本体 jar> <库目录> <类目录>
```

二十秒左右。写出 `tests/fixtures/wither41.json`。环境变量 `SEED` 换一批，`ONLY="fight call"` 只跑几种，`OUT` 写到别的文件，测试用 `F41=<文件>` 读它。

- jar 要用去掉签名的那份，见下面 v37
- 凋灵想事情以前，把它的随机数换成按种子的，所以能比“第几 tick 从哪个头往哪吐”。找目标、闲逛、中间那个头的目标系统关掉了，目标由外面指定
- 刚加载的区块里，偶尔列不出刚生出来的凋灵，那一项写成 `-`。测试认得，只比哪些方块清掉了

## 村庄、村民、交易（v40）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump,SoundDump,BoatDump,PetDump,VillageDump}.java
python3 tools/vanilla/make-village-fixture.py <服务端本体 jar> <库目录> <类目录>
python3 tools/vanilla/gen-trades.py tests/fixtures/village40.json src/village/trades.json
```

一分钟左右。写出 `tests/fixtures/village40.json`；第三条从里面读出买卖表 `src/village/trades.json`，平时不用跑。
环境变量 `SEED` 换一批，`WORLD` 换世界种子，`ONLY="offers price"` 只跑几种，`OUT` 写到别的文件，测试用 `F40=<文件>`、`WORLD=<种子>` 读它。

- jar 要用去掉签名的那份，见下面 v37
- 盖好的区块要自己指定看哪几个：`REAL='[[区块x, 区块z, 最低y, 最高y], …]'`。不写就没有这一项，仓库里那份看了 30 个
- 原版相邻的区块谁先长树不固定，所以比的时候树和花草只看“是不是植物”

## 骑猪、骑炽足兽（v49）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump,SoundDump,BoatDump,PetDump,MountDump}.java
python3 tools/vanilla/make-mount-fixture.py <服务端本体 jar> <库目录> <类目录>
python3 tools/vanilla/make-entity-fixture.py <服务端本体 jar> <库目录> datapacks/vanilla/worldgen nether
```

第一个半分钟，写出 `tests/fixtures/mounts49.json`：骑着走、下来站哪、右键、甩杆子、多大、坐多高、掉下来疼多少。环境变量 `SEED` 换一批，`OUT` 写到别的文件，测试用 `F49=<文件>` 读它。
第二个三分钟左右，写出 `tests/fixtures/spawn49.json`：种子 42、关掉结构，下界三片 16×16 个区块里生成时放的炽足兽。

- 每 tick 之前要替世界先记一次“上一刻在哪”，不然走路的动画是错的，炽足兽背上的人坐多高也跟着错

## 拴绳、羊驼、雪傀儡、流浪商人（v51）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump,SoundDump,BoatDump,PetDump,MountDump,CamelDump,LeadDump}.java
python3 tools/vanilla/make-lead-fixture.py <服务端本体 jar> <库目录> <类目录>
```

半分钟以内，写出 `tests/fixtures/lead51.json`：绳子拽着羊驼走，右键，宝宝像谁，摔多疼、坐在哪，吐口水、扔雪球，排队，铺雪，流浪商人第几刻来。环境变量 `SEED` 换一批，`OUT` 写到别的文件，测试用 `F51=<文件>` 读它。

- 口水从嘴边出去，看的是身子朝哪，不是头朝哪，两个都要设
- 流浪商人来不来看 `doTraderSpawning`、`doMobSpawning`，量的那一会儿要打开
- 没有人的时候原版也算“来过了”，所以不用真的放人，抽中的是哪一刻也量得出来

## 骆驼（v50）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump,SoundDump,BoatDump,PetDump,MountDump,CamelDump}.java
python3 tools/vanilla/make-camel-fixture.py <服务端本体 jar> <库目录> <类目录>
```

半分钟以内，写出 `tests/fixtures/camel50.json`：骑着走、跑、冲、坐下、站起来，右键，多大、坐多高，脸朝着东西被推一下，下来站哪。环境变量 `SEED` 换一批，`OUT` 写到别的文件，测试用 `F50=<文件>` 读它。

- 骆驼的脑子要关掉（`customServerAiStep` 空着），不然它自己会走、会坐
- 坐下、站起来记的是“哪一刻开始的”，世界的时间太小会算错，先拨到十万刻
- 换几批种子很值得：在蛛网里落得太慢、冲进水里的那一刻，是换到第 6 批才碰上的

## 马、狼、猫（v39）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump,SoundDump,BoatDump,PetDump}.java
python3 tools/vanilla/make-pet-fixture.py <服务端本体 jar> <库目录> <类目录>
```

半分钟左右。写出 `tests/fixtures/pets39.json`。环境变量 `SEED` 换一批，`OUT` 写到别的文件，测试用 `F39=<文件>` 读它。

- jar 要用去掉签名的那份，见下面 v37
- 生物自己的随机数换成按种子的，所以能比“第几 tick 把人甩下来”“宝宝跑多快”
- 骑着的马和划着的船一样，让服务端当成自己的来算。这时候不算摔伤，摔多高掉多少血另外比

## 船、盾牌、三叉戟（v38）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump,SoundDump,BoatDump}.java
python3 tools/vanilla/make-boat-fixture.py <服务端本体 jar> <库目录> <类目录>
```

二十秒左右。写出 `tests/fixtures/boat38.json`。环境变量 `SEED` 换一批，`OUT` 写到别的文件，测试用 `F38=<文件>` 读它。

- jar 要用去掉签名的那份，见下面 v37
- 有人划的船，原版是在客户端算的，服务端只收结果。代码两边是同一份，所以导出的时候让服务端把这条船当成自己的来算，每 tick 告诉它按着哪几个键

## 声音（v37）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump,SoundDump}.java
python3 tools/vanilla/make-sound-fixture.py <服务端本体 jar> <库目录> <类目录>
```

写出 `src/sound/vanilla.json`（谁用哪种声音，只有名字和数）和 `tests/fixtures/sound37.json`（22 段路）。环境变量 `SEED` 换一批，`OUT` 写到别的文件（这时候不写 `vanilla.json`），测试用 `F37=<文件>` 读它。

- jar 有签名，要先去掉（解压出来重新打包，不要 `META-INF/*.SF`、`*.RSA`），不然默认包里加不进自己的类
- 走路：让原版的玩家、僵尸在铺好的地上走，把 `Level.playSound` 收到的都记下来

`extract-sounds.py` 是另一回事：从你自己的 `.minecraft/assets` 里把声音文件拷进 `resourcepacks/vanilla/`，不进 git。

## 末地城、潜影贝、鞘翅、烟花（v36）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump,CityDump}.java
python3 tools/vanilla/make-city-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

写出 `tests/fixtures/city36.json`。环境变量 `SEED` 换一批，`WORLD` 换世界种子，`ONLY="glide rocket"` 只跑几种，`OUT` 写到别的文件，测试用 `F36=<文件>` 读它。

- 怎么拼：调原版的 `EndCityPieces.startHouseTower`，把每一块的名字、位置、方向、盒子写出来
- 每一格：真的末地，区块一个一个按顺序放。区块边上有的梯子、旗帜，原版放完又掉了（靠着的那块还没生成）。我们的留着，测试里照原版的办法去掉再比
- 滑翔：假的玩家，每 tick 转一点头，有的段中间放烟花

## 末影龙、末影水晶、折跃门（v35）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump,DragonDump}.java
python3 tools/vanilla/make-dragon-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

一两分钟。写出 `tests/fixtures/dragon35.json`。
环境变量 `SEED` 换一批，`WORLD` 换世界种子（折跃门那边的地形跟着变），`ONLY="fly hurt"` 只跑几种，`GATES` 跑几座折跃门，`OUT` 写到别的文件，测试用 `F35=<文件>` 读它。

- 飞：龙放在平坦世界里，随机数换成我们给的种子。玩家隔一阵换个地方
- 飞的记录隔 7 tick 留一行，换阶段的前后都留
- 折跃门：真的末地，20 座都让原版走一遍

## 要塞、末影之眼、末地传送门、蠹虫（v34）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump,EndDump}.java
python3 tools/vanilla/make-end-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

两到四分钟。写出 `tests/fixtures/end34.json`。开两次服务端：一次平坦世界，一次真的主世界（装一个数据包，把要塞以外的结构都关掉）。
环境变量 `SEED` 换一批，`WORLD` 换真的主世界的种子，`REAL='[[cx,cz],…]'` 换比哪些区块（换了 `WORLD` 就要一起换，先从输出的 `rings` 里挑一座要塞），`ONLY` 只跑几种，`OUT` 写到别的文件，测试用 `F34=<文件>` 读它。

- 每一格：先用同一个算式造一片有洞的石头，再让原版往里盖，因为要塞的墙遇到空气不砌
- 蠹虫钻不钻、叫醒几块，每次都给一个新的种子，记下结果

## 锻造台和盔甲纹饰（v33）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump,SmithDump}.java
python3 tools/vanilla/make-smith-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
python3 tools/vanilla/gen-smithing.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar    # 配方、样式、材料 → src/items/smithing.json
```

一分钟左右。写出 `tests/fixtures/smith33.json`。环境变量 `SEED` 换一批，`OUT` 写到别的文件，测试用 `F33=<文件>` 读它。
服务端会装上 `tests/fixtures/pack33`：几个专门刁难人的配方（和原版抢同样的材料、不要模板、一次出三个），一种自己的样式和材料。

- 菜单是服务端的：直接 `new SmithingMenu`，往格子里放东西，调 `clicked`，每点一下把所有格子写出来。附魔台、铁砧、砂轮也这么点
- 铁砧的名字框由客户端填，服务端这里没有，所以铁砧不试改过名的东西
- 身子往哪转（`turn33`）：`tickHeadTurn` 是原版跑的；要转向哪是照 `LivingEntity.tick` 抄的那几行，不是原版跑的

## 堡垒遗迹和拼零件的结构（v32）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/{WeatherDump,FishDump,MachineDump,CircuitDump,BrewDump,MonsterDump,PortalDump,FortressDump,NetherDump,PiglinDump,BastionDump}.java
python3 tools/vanilla/make-bastion-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

一分钟以内。写出 `tests/fixtures/bastion32.json`。服务端会装上两个数据包：`data/demo`（哨站）和 `tests/fixtures/pack32`（随机造的零件），都由 `data-to-pack.ts` 现转。
环境变量 `SEED`、`LAYOUTS`、`BLOCKS`、`OUT`、`FULL=/tmp/v-` 和要塞的一样，测试用 `F32=<文件>` 读它。

想把自己画的结构拿到原版里看：

```bash
npx tsx tools/vanilla/data-to-pack.ts data demo <存档>/datapacks/demo
npx tsx tools/vanilla/data-to-pack.ts mods/rubies/data rubies <存档>/datapacks/rubies    # 用了 mod 方块的那些格子原版不认识
```

`gen-tags.py` 重新跑过，v32 起带上全部 186 个方块标签。

## 猪灵、猪灵蛮兵、疣猪兽、僵尸疣猪兽（v31）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java tools/vanilla/MachineDump.java tools/vanilla/CircuitDump.java tools/vanilla/BrewDump.java tools/vanilla/MonsterDump.java tools/vanilla/PortalDump.java tools/vanilla/FortressDump.java tools/vanilla/NetherDump.java tools/vanilla/PiglinDump.java
python3 tools/vanilla/make-piglin-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

一分钟左右。写出 `tests/fixtures/piglin31.json`。环境变量 `SEED` 换一批场景，`OUT` 写到别的文件，测试用 `F31=<文件>` 读它；`ONLY="mind gold_hit,ram"` 只跑名字这样开头的。测试加 `LOUD=1` 会说从第几 tick 开始、差在哪。

- 大脑的场景每 tick 把大家放回原位，只比“在想什么”。放回去的时候要给一点往下的速度、标成站在地上，不然原版以为自己悬空，不肯找路
- 世界时间要自己往前拨：所有 tick 都在同一个服务端任务里跑，时间不动，“做 30 到 60 tick”的行为就永远做不完
- 大脑里还有自己的随机数生成器（打乱行为顺序用的），也要换成纸带

`gen-entities.py` 重新跑过，多了这四种（猪灵、疣猪兽共用规则 `piglin`）。

## 僵尸猪灵、凋灵骷髅、岩浆怪、恶魂（v30）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java tools/vanilla/MachineDump.java tools/vanilla/CircuitDump.java tools/vanilla/BrewDump.java tools/vanilla/MonsterDump.java tools/vanilla/PortalDump.java tools/vanilla/FortressDump.java tools/vanilla/NetherDump.java
python3 tools/vanilla/make-nether-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

一分钟以内。写出 `tests/fixtures/nether30.json`。随机数用 v27 的“纸带”。环境变量 `SEED` 换一批场景，`OUT` 写到别的文件，测试用 `F30=<文件>` 读它：

```bash
SEED=7 OUT=/tmp/n7.json python3 tools/vanilla/make-nether-fixture.py …
F30=/tmp/n7.json npx tsx --test tests/nether30.test.ts
```

`gen-entities.py` 重新跑过，多了这四种（规则 `any`、`ghast`、`zombified_piglin`）。

## 下界要塞、刷怪笼、烈焰人（v29）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java tools/vanilla/MachineDump.java tools/vanilla/CircuitDump.java tools/vanilla/BrewDump.java tools/vanilla/MonsterDump.java tools/vanilla/PortalDump.java tools/vanilla/FortressDump.java
python3 tools/vanilla/make-fortress-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

一分钟以内。写出 `tests/fixtures/fortress29.json`。每座要塞的方块只存每个区块的指纹；对不上时设 `FULL=/tmp/v-`，会把原版的方块一格一行写出来。
环境变量 `SEED`（场景的种子）、`WORLD`（下界的种子）、`LAYOUTS`、`BLOCKS`、`GRID` 能换着试，`OUT` 写到别的文件，测试用 `F29=<文件>` 读它。

`gen-entities.py` 重新跑过，多了烈焰人（`fireImmune`、规则 `any_light`）。

## 史莱姆、女巫、末影人（v27）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java tools/vanilla/MachineDump.java tools/vanilla/CircuitDump.java tools/vanilla/BrewDump.java tools/vanilla/MonsterDump.java
python3 tools/vanilla/make-monster-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

半分钟左右。写出 `tests/fixtures/monsters27.json`。
生物的随机数换成一条固定的“纸带”（`MonsterDump.Tape`）：一串 0..1 的数循环着用，`nextInt(n)` 是 `floor(数 × n)`。测试里用同一条。
想多试一些场景，改脚本里 `random.Random(20261223)` 的种子。

## 酿造和药水（v26）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java tools/vanilla/MachineDump.java tools/vanilla/CircuitDump.java tools/vanilla/BrewDump.java
python3 tools/vanilla/make-brew-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

半分钟左右。写出 `src/items/potions.json`（游戏自己用的：药水、配方、效果的颜色和属性）和 `tests/fixtures/brewing26.json`（给测试的）。
效果的先后原版按 HashMap 排，每次启动可能不一样：两种效果赶在同一 tick 的场景，重跑出来会有个别不同。

## 铁轨和矿车（v25）

```bash
python3 tools/vanilla/make-rail-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

探针同上，2 分钟左右。写出 `tests/fixtures/rails25.json`。动作多了 `ride`（第几个骑到第几个上）、`load`（往车里放东西）、`fuel`（熔炉矿车）；矿车每 tick 记位置、朝向、装了几个。
只看某几个场景：`ONLY='track_1' npx tsx --test tests/rails.test.ts`。

## 会掉的方块、发射器、漏斗（v22）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java tools/vanilla/FishDump.java tools/vanilla/MachineDump.java
python3 tools/vanilla/make-machine-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

不到 1 分钟，写出 `tests/fixtures/machines22.json`。摆 293 个小场景，在服务端进程里让方块掉下来、让发射器喷一次、让漏斗一 tick 一 tick 地跑，记下结果再还原。
种子要隔得开：`java.util.Random` 挨着的小种子（0、1、2……），第一个 `nextFloat` 全是 0.73 左右。

## 天气（v20）

```bash
javac -proc:none -cp "<server-1.21.4.jar>:<libs 下所有 jar>" -d <类目录> tools/vanilla/WeatherDump.java
python3 tools/vanilla/make-weather-fixture.py server-extract/META-INF/versions/1.21.4/server-1.21.4.jar server-extract/libs <类目录>
```

约 1 分半钟。写出 `tests/fixtures/weather20.json`（天气循环、降水、火、闪电的对照），`src/terrain/flammable.json`（方块多容易烧）、
`src/weather/passRain.json`（不挡雨的方块）、`src/weather/climates.json`（群系的温度）。和 `GrowthDump` 一样在服务端进程里跑：
把世界的随机数换成固定种子的，直接调天气循环、降水、火的计划刻、闪电，记下变了的格子和用掉的随机数个数，再还原。
