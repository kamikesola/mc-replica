# mc-replica

用 TypeScript + three.js，一个版本一个 demo，逐步复刻 **Minecraft Java 版 1.21.4**（v0~v4 按 1.21.1 写，两版的世界生成数据相同，v5 起改为 1.21.4）。

当前版本：**v51 · 牵着走**。能走、能跑、能飞、能挖、能放方块；地形由原版数据包里的密度函数生成，随机数、噪声、密度函数都与原版逐位对齐。v1 起区块按原版的 section + 调色板存储，网格用贪婪合并，方块有了纹理；v2 起移动按原版每秒 20 tick 的公式计算，走、跑、跳、潜行、游泳的速度和高度都与原版一致；v3 起地下的水和岩浆按原版含水层生成，并且会流动；v4 起每个位置按原版的气候参数表选出生物群系，地表按原版 surface_rule 铺草、沙、陶瓦、雪，草、树叶和水按生物群系染色；v5 起按原版的地物规则放矿石、36 种树、巨型蘑菇、积雪和冰，并且用原版 1.21.4 服务端生成的存档逐格核对；v5.1 补上了洞穴和峡谷雕刻器，以及花草、湖、泉、冰刺、冰山、晶洞、滴水石、繁茂洞穴、幽匿、珊瑚、地牢等其余主世界地物；v5.2 加上化石、气泡柱，下界和末地的地形与原版逐格一致，并且有了它们的雕刻器和地物；v6 有了光照（天空光、方块光与原版存档逐格一致，原版的平滑光照和光照贴图）和昼夜（天空、日出日落、太阳月亮星星）；v7 有了方块状态（属性和编号与原版一致，地物写出的状态——树叶 distance、原木朝向、藤蔓的面、两格高植物……——与原版存档按完整状态逐格核对）；v7.1 读原版资源包里的方块模型和纹理（从你自己的客户端 jar 拷出来，没有就用程序画的纹理）；v8 有了存档（改过的方块、玩家位置、时间自动存进浏览器的 IndexedDB），还能导入原版存档（读 level.dat 和 .mca 区域文件，存档里没有的区块按它的种子接着生成）；v8.1 加进了原版全部 1095 种方块（属性、光照、碰撞箱、破坏时间都从原版导出），鼠标中键可以选方块；v9 放方块时按原版的规则定状态（楼梯的朝向和拐角、台阶叠放、栅栏和墙自动连接、门和床放两格、火把插在墙上……），右键能开关门；v9.1 有了红石（红石线的连接和强度、拉杆、按钮、红石火把、中继器、红石灯、门、活塞，强弱充能的规则照原版）；v10 有了生存模式：挖方块要时间（原版的硬度公式和裂纹），按原版的战利品表掉东西，地上的物品能捡起来，背包 36 格；v10.1 有了合成（背包里 2×2、工作台 3×3，原版 964 个工作台配方）和工具（镐斧锹剑剪刀的挖掘速度、用对工具才掉东西、耐久）；v10.2 把区块生成拆成原型、装饰、组装三种任务由主线程调度，每样只算一次，同样的区块 CPU 时间少了约 43%；v10.2.1 让含水层的格子状态跨区块共享、查生物群系的搜索先看近的，又少了约 22%（结果都和原来逐格相同）；v10.3 有了箱子（拼大箱子）、木桶、熔炉 / 高炉 / 烟熏炉，烧炼配方和燃料表从原版 jar 导出，熔炉每 tick 的结果和原版服务端逐 tick 对照一致，箱子、熔炉里的东西随存档保存，导入原版存档时也读进来；v10.4 有了生命值、饥饿和伤害：摔落（干草块、床、黏液块等减伤）、溺水、岩浆、着火、窒息、仙人掌、岩浆块、掉出世界，饥饿值 / 饱和度 / 消耗度和自然回血，按住右键吃 40 种食物，药水效果（生命恢复、中毒、伤害吸收……），死亡和重生，四种难度；伤害和原版服务端里的猪逐 tick 对照一致；v11 有了猪、牛、羊、鸡：区块生成时按原版规则放（种类、位置、朝向和原版服务端生成的世界逐只一致），会闲逛、跟着拿食物的玩家走、挨打会跑，能打（攻击冷却、暴击、击退）、剪羊毛、挤牛奶，死了按原版战利品表掉东西；v11.1 有了僵尸、骷髅、苦力怕、蜘蛛：晚上、暗处按原版规则刷出来，会追人、射箭、爆炸，白天晒太阳着火，爆炸对生物的伤害和箭的飞行与原版服务端逐个对照一致；v12 有了盔甲（四个盔甲格、护甲值和韧性减伤与原版服务端对照一致、掉耐久、护甲条）和弓（拉弓、暴击箭、捡箭）；v13 有了床（睡觉跳过夜晚、设重生点、在床边重生，下界的床会爆炸；起床站在哪与原版服务端对照一致）和梯子、藤蔓（爬的速度与原版服务端逐 tick 对照一致）；v14 起玩家可以写 mod：在 mods/ 下用 JSON 声明方块、物品、像素画纹理，放原版格式的配方、战利品表、标签、世界生成，启动时和原版走同一套注册流程（见 [mods/README.md](mods/README.md)）；v15 起在游戏菜单里选一个 zip 就能装 mod（可以带 PNG 纹理），原版数据包也能直接装，装的 mod 可以开关、删除，坏 mod 不会让游戏打不开；v16 起 mod 能带 JavaScript 脚本：右键方块、挖、放、用物品、吃、打生物、每 tick 的事件，随机刻，聊天栏命令（T 聊天、/ 输命令），读写世界和玩家，示例 mod「魔法花园」；v17 能种地：锄地、播种、骨粉，作物、树苗、甘蔗、草会自己长，砍了树树叶会腐烂，1661 次随机刻（含 612 棵树）与原版服务端同一个种子逐格一致；v18 能让动物生宝宝（喂食、求爱、幼崽、小羊混色），有了经验（挖矿、打怪、熔炉、繁殖掉经验球，等级和经验条，死了掉一部分），还能扔鸡蛋和雪球，经验球和投掷物的轨迹与原版服务端逐 tick 一致；v19 有了附魔：附魔台（书架、青金石、三个选项）、铁砧（修理、合并、附魔书、改名）、砂轮，和原版服务端的 1000 多组结果逐条相同，附魔的效果按原版的数据格式解释，mod 写一个 JSON 就能加一种；v20 有了天气：下雨、下雪（按群系和高度的温度）、雷暴，积雪、结冰、耕地变湿，闪电、避雷针、闪电苦力怕，火会蔓延也会被雨浇灭，天上有了云，200 多万 tick 的天气循环和 2495 次降水、火、闪电与原版服务端同一个种子逐个一致；v21 有了桶（倒水、倒岩浆、舀起来，台阶栅栏能含水，炼药锅）、TNT（打火石、红石、火、着火的箭点燃，一个接一个炸）和钓鱼（咬钩、开阔水面、宝藏、海之眷顾和饵钓），水会冲走掉落物；每种方块状态的桶、TNT 和浮标的每一 tick、8500 次钓鱼的结果与原版服务端逐个一致；v22 沙子、沙砾、混凝土粉末、铁砧会往下掉，发射器能射箭、倒水、点 TNT、放火焰弹，投掷器和漏斗能在箱子、熔炉之间搬东西（可以搭自动熔炉）；27866 个方块状态、338 次发射、21 种漏斗摆法与原版服务端逐个一致；v23 红石会看东西了：比较器读箱子有多满，侦测器盯着前面的方块，还有压力板、标靶、阳光探测器和中继器锁定，能搭物品分类机，150 个电路每一 tick 每一格与原版服务端一致；v24 活塞像原版那样 2 tick 推出去，粘液块、蜂蜜块带着一片方块走，人、生物、掉落物会被推开、弹飞，侦测器配活塞的飞行器能飞，462 个场景每一 tick 每一格与原版服务端一致；v25 能铺铁轨、坐矿车：铁轨自己拐弯爬坡，动力铁轨加速刹车，箱子、漏斗、熔炉、TNT 矿车能运货、推车、炸山，389 个场景每一 tick 每一格、每辆车的位置与原版服务端一致；v26 有了酿造台和 46 种药水，能喝、能扔、能留下药水云、能做药箭，效果会叠会藏，281 种配方、酿造台和效果的每一 tick 与原版服务端一致；v27 多了史莱姆、女巫、末影人：史莱姆死了会分裂，女巫看情况扔药水，末影人别盯着看，会传送、会搬方块，还能扔末影珍珠，史莱姆的每一跳、女巫扔的每一瓶、末影人传送的落点与原版服务端一致；v28 搭个黑曜石门框点着，就能去下界再回来，两个世界在同一个存档里，点门、拆门、找门、造门、从哪里出来与原版服务端一致；v29 下界有了要塞：同一个种子，在同一个地方，每块砖都和原版一样，刷怪笼里转着小怪，烈焰人连射三发火球，箱子里有战利品，酿造从头到尾都能在生存模式里做了；v30 下界多了僵尸猪灵、凋灵骷髅、岩浆怪、恶魂：恶魂的火球能打回去，惹了一只僵尸猪灵会来一群，主世界的传送门里偶尔也会走出一只，它们怎么飘、怎么跳、记仇多久、在哪刷与原版服务端一致；v31 下界有了猪灵和疣猪兽：给猪灵金锭，它看 6 秒，扔回来一样东西，穿一件金盔甲它就不打你，它们会打猎、会跳舞、怕灵魂火，离开下界会变成僵尸，还有弩，140 个场景里每一 tick 在想什么与原版服务端一致；v32 下界有了堡垒遗迹：一百多种零件拼起来，里面住着猪灵和蛮兵，公开版里是自己画的猪灵哨站，mod 也能画自己的结构，怎么拼、每一格是什么、箱子里有什么与原版服务端一致；v33 有了锻造台：钻石装备能升级成下界合金的，盔甲能镶纹饰，按 F5 能看见自己，482 组材料的结果和 103 段乱点以后每一格的东西与原版服务端一致；v34 能去末地了：扔末影之眼，跟着它找到要塞，凑齐十二只眼睛开门，要塞里有图书馆、牢房和会叫同伴的蠹虫，128 座要塞的位置、每一块怎么拼、每一格是什么与原版服务端一致；v35 有了末影龙：先打掉柱子上的水晶，等它落下来砍，打死了门才开，留下一个龙蛋和一座通到外面岛上的折跃门，放四个水晶还能把它叫回来，它每一 tick 飞到哪、什么时候落、挨一下掉多少血与原版服务端一致；v36 外面的岛上有了末地城，有的停着一条船，船上有一副鞘翅，张开就能滑翔，拿烟花能推着自己飞，城里的潜影贝会发追着人拐弯的导弹，打中了人会飘起来，它的壳能做潜影盒，挖下来里面的东西还在，60 座城怎么拼、滑翔时每一 tick 的速度与原版服务端一致；v37 有声音了：脚步、挖放、开门、叫声、水火雷雨，分左右和远近，全是程序现算的，什么时候响、响哪一个、多大声与原版服务端一致（只在客户端里的除外），也能换成自己电脑上的原版声音；v38 有了船、盾牌和三叉戟，还有副手：船能坐两个，动物碰到会自己上来，盾牌挡住前面来的，三叉戟扔出去能自己飞回来，下雨天还能带着人飞，船漂到哪、盾牌挡不挡得住、三叉戟每一 tick 在哪与原版服务端一致；v39 有了马、驴、骡、狼、猫和豹猫：野马骑到它服，装上鞍就能跑能跳，骨头喂狼、鱼喂猫会认主，跟着走、叫坐就坐、帮着打架，苦力怕见了猫绕着走，马每一 tick 跑到哪、宝宝像谁、右键什么会怎样与原版服务端一致。

![](docs/articles/images/v6/01-sunrise.jpg)

在线 demo 和版本列表：**https://kamikesola.github.io/mc-replica/**（公开版不含原版数据，地形是简化版，见下面“加载原版数据”）

| 版本 | 文章 | 在线 demo |
| --- | --- | --- |
| v10.3 | [熔炉和箱子](docs/articles/v10.3-熔炉和箱子.md) | [v10.3](https://kamikesola.github.io/mc-replica/v10.3/) |
| 回顾 | [v0–v10 回顾：从噪声到生存模式](docs/articles/v10-回顾：从噪声到生存模式.md) | |
| v10.2.1 | [生成提速](docs/articles/v10.2.1-生成提速.md) | [v10.2.1](https://kamikesola.github.io/mc-replica/v10.2.1/) |
| v10.2 | [整理与区块生成调度](docs/articles/v10.2-整理与区块生成调度.md) | [v10.2](https://kamikesola.github.io/mc-replica/v10.2/) |
| v10.1 | [合成和工具](docs/articles/v10.1-合成和工具.md) | [v10.1](https://kamikesola.github.io/mc-replica/v10.1/) |
| v10 | [生存模式：挖掘、掉落、背包](docs/articles/v10-生存模式.md) | [v10](https://kamikesola.github.io/mc-replica/v10/) |
| v9.1 | [红石](docs/articles/v9.1-红石.md) | [v9.1](https://kamikesola.github.io/mc-replica/v9.1/) |
| v9 | [放方块](docs/articles/v9-放方块.md) | [v9](https://kamikesola.github.io/mc-replica/v9/) |
| v8.1 | [原版全部方块](docs/articles/v8.1-原版全部方块.md) | [v8.1](https://kamikesola.github.io/mc-replica/v8.1/) |
| v8 | [存档](docs/articles/v8-存档.md) | [v8](https://kamikesola.github.io/mc-replica/v8/) |
| v7.1 | [方块模型](docs/articles/v7.1-方块模型.md) | [v7.1](https://kamikesola.github.io/mc-replica/v7.1/) |
| v7 | [方块状态](docs/articles/v7-方块状态.md) | [v7](https://kamikesola.github.io/mc-replica/v7/) |
| v6 | [光照与昼夜](docs/articles/v6-光照与昼夜.md) | [v6](https://kamikesola.github.io/mc-replica/v6/) |
| v5.2 | [下界、末地与收尾](docs/articles/v5.2-下界、末地与收尾.md) | [v5.2](https://kamikesola.github.io/mc-replica/v5.2/) |
| v5.1 | [其余地物与洞穴](docs/articles/v5.1-其余地物与洞穴.md) | [v5.1](https://kamikesola.github.io/mc-replica/v5.1/) |
| v5 | [地物：矿石与树](docs/articles/v5-地物：矿石与树.md) | [v5](https://kamikesola.github.io/mc-replica/v5/) |
| v4 | [生物群系与地表规则](docs/articles/v4-生物群系与地表规则.md) | [v4](https://kamikesola.github.io/mc-replica/v4/) |
| v3 | [含水层与流体](docs/articles/v3-含水层与流体.md) | [v3](https://kamikesola.github.io/mc-replica/v3/) |
| v2 | [20 TPS 原版物理与手感](docs/articles/v2-原版物理与手感.md) | [v2.0](https://kamikesola.github.io/mc-replica/v2.0/) |
| v1 | [区块存储、贪婪网格与纹理](docs/articles/v1-区块存储与贪婪网格.md) | [v1](https://kamikesola.github.io/mc-replica/v1/) |
| v0 | [功能与实现：噪声层、AABB、方块高亮](docs/articles/v0-功能与实现.md) | [v0](https://kamikesola.github.io/mc-replica/v0/) |

每版的改动见 [CHANGELOG.md](CHANGELOG.md)。

## 运行

```bash
npm install
npm run dev            # 打开终端里给出的地址
npm test               # 对拍测试 + 密度函数 + 原版数据（没放原版数据时自动跳过）+ 游戏逻辑 + 区块存储与网格 + 移动物理 + 流体
npm run world          # 不开浏览器，在命令行里开一个世界（v43），打字就是命令，stop 存好再关
npm run world -- --port 8000 --public   # 开服务器（v44），朋友用浏览器打开就能进来；先 npm run build:public 打包网页
npm run build          # 类型检查并打包到 dist/（会包含 datapacks/ 里的数据，只适合自己用）
npm run build:public   # 公开部署用：不打包 datapacks/ 里的原版数据
```

需要 Node 18+。`npm run parity` 会重新生成对拍数据，需要 JDK 17+。`npx tsx tools/bench-v1.ts` 输出 v0 / v1 的内存和网格对比；`npx tsx tools/bench-gen.ts` 输出区块生成各阶段的耗时（v10.2）；`npx tsx tools/aquifer-probe.ts` 列出地下湖的坐标（需要原版数据）。

**操作**：WASD 移动 · 空格 跳/上升 · Shift 潜行/下降 · 双击 W 或按住 R 疾跑 · 双击空格飞行 · F 主手副手对换 · 左键挖 · 右键放 · 1–9/滚轮 选方块 · F3 调试信息 · F5 第三人称 · M 噪声图 · G 贪婪网格开关 · K 线框 · T 聊天 · / 命令（/help） · Esc 菜单

地址栏参数：`?seed=42&settings=minecraft:overworld&distance=6`（也可以在菜单的“世界设置”里改）。

## 加载原版数据

把你自己 1.21.4 客户端 jar 里的世界生成数据放进 `datapacks/<随便起个名字>/`，两种结构都认：

```text
datapacks/vanilla/worldgen/noise/...                    ← 直接从 jar 的 data/minecraft/ 里拷出来
datapacks/vanilla/data/minecraft/worldgen/noise/...     ← 标准数据包结构
```

要有生物群系颜色和正确的温度，`worldgen/biome/` 也要拷（v4）；没有的话群系都按平原的温度和颜色算，地表规则照常。要有矿石和树，`worldgen/configured_feature/` 和 `worldgen/placed_feature/` 也要拷（v5）；要有洞穴和峡谷，再拷 `worldgen/configured_carver/`（v5.1）。要有化石（v5.2）和堡垒遗迹（v32），再拷 `worldgen/processor_list/`、`worldgen/template_pool/`，并把 jar 里的结构模板转成 JSON：

```bash
npx tsx tools/vanilla/structures-to-json.ts server.jar datapacks/vanilla/structure
```

没有原版数据时，会用仓库自带的 `demo:overworld_lite` 和 `demo:nether_lite`（自己写的简化地形，后一个是 v28 的下界）。详见 [datapacks/README.md](datapacks/README.md)。

要用原版的方块模型和纹理（v7.1），再从同一个 jar 里拷出 `assets/minecraft/` 下的 `blockstates/`、`models/block/`、`textures/block/`，
放进 `resourcepacks/vanilla/assets/minecraft/`（`python3 tools/vanilla/extract-assets.py <jar>` 可以一步做完）。详见 [resourcepacks/README.md](resourcepacks/README.md)。

## 代码结构

沿用了 [vyse12138/minecraft-threejs](https://github.com/vyse12138/minecraft-threejs) 的组织方式：一个模块一个类，`game.ts` 把它们 new 出来，然后跑动画循环（v14 起 `main.ts` 先读 mod 再加载它）。

```text
src/
  main.ts              入口（v14）：先读 mod（mod/），再加载 game.ts；v15 加载失败时显示错误和“关掉所有 mod”
  game.ts              new Core / Player / Terrain / Control / UI / Sky，animate 循环；v16 运行 mod 脚本（ScriptHost）
  mod/                 mod（v14）：content.ts 格式和当前加载的 mod，loader.ts 读 mods/ 下的 mod；
                       v15 zip.ts / png.ts（读 ZIP、PNG），package.ts（文件 → mod，数据包），storage.ts（装的 mod 存在 IndexedDB），
                       boot.ts（启动时选哪些 mod）；v16 script.ts（脚本的 mc 对象、事件、命令）
  core/                场景、相机、渲染器
  player/              玩家状态和原版物理常数；v10.4 vitals.ts（生命值、饥饿、氧气、着火、药水效果），v26 effects.ts（效果怎么叠、改什么属性）、
                       living.ts（一个 tick 里什么时候受什么伤）；v13 bed.ts（睡觉、跳过夜晚、起床站在哪）；v18 xp.ts（经验等级）
  entity/              生物（v11）：spawn.ts 区块生成时放动物、mob.ts 一只动物（身体 + AI）、path.ts 寻路、
                       index.ts 所有动物、combat.ts 打的数、models.ts / textures.ts / render.ts 模型和渲染；
                       v11.1 monster.ts 怪物的 AI、natural.ts 晚上刷怪、arrow.ts 箭、explosion.ts 爆炸、clip.ts 线段和方块求交；
                       v18 orb.ts 经验球、thrown.ts 扔出去的鸡蛋 / 雪球 / 附魔之瓶、breed.ts 小羊的颜色；
                       v21 move.ts 不是活物的东西怎么动、tnt.ts 点着的 TNT、fishing.ts 浮标；v22 fallingBlock.ts 往下掉的方块；v25 cart.ts 矿车；v26 splash.ts 药水砸碎以后、swirls.ts 小漩涡；
                       v27 slime.ts、witch.ts、enderman.ts 三种怪物，bestiary.ts 哪种生物用哪个类，teleport.ts 传送到哪落脚；v29 blaze.ts 烈焰人，spawner.ts 刷怪笼；
                       v30 ghast.ts 恶魂，piglin.ts 僵尸猪灵（岩浆怪在 slime.ts，凋灵骷髅在 monster.ts）；
                       v31 brain.ts 大脑，brainParts.ts 大家都用得上的感觉和行为，brainMob.ts 用大脑的生物，piglins.ts 猪灵和蛮兵，hoglin.ts 疣猪兽；
                       v35 dragon/ 末影龙：dragon.ts 龙自己，phases.ts 11 个阶段，graph.ts 空中的路口，crystal.ts 末影水晶，fight.ts 一整场战斗，render.ts 画出来；
                       v36 shulker.ts 潜影贝和它的导弹，rocket.ts 烟花，itemFrame.ts 展示框，cityRender.ts 画它们；
                       v38 boat.ts 船，fleet.ts 所有能坐的东西，trident.ts 三叉戟，crowd.ts 挤开，gearRender.ts 画它们；
                       v39 goals.ts 目标系统，critter.ts 用目标的动物，tamable.ts 会认主的，wolf.ts、cat.ts、horse.ts，petModels.ts、petArt.ts、petRender.ts 画它们；
                       v49 mount.ts 能骑的生物都有什么，pig.ts、strider.ts，striderSpawn.ts 炽足兽怎么来，mountModels.ts 画它们；
                       v50 ridden.ts 马和骆驼一样的地方，camel.ts，camelModel.ts 画它；
                       v51 leash.ts 拴绳，bronco.ts 马和羊驼一样的地方，llama.ts，harness.ts 发射器给它们装东西，llamaModel.ts、ropeRender.ts 画它们
  village/             村庄里的人（v40）：villager.ts 村民，life.ts 他们会做的每件事，village.ts 一天的安排，poi.ts 床、钟、工作方块在哪、谁占着，
                       trades.ts、shop.ts 买卖和涨价，gossip.ts 名声，golem.ts 铁傀儡，zombieVillager.ts 僵尸村民，modTrades.ts mod 的职业和买卖；
                       v51 trader.ts 流浪商人，caravan.ts 他什么时候来，snowman.ts 雪傀儡，outsiders.ts 画他们
  wither/              凋灵（v41）：wither.ts 它自己，summon.ts 灵魂沙和头搭对了没有，models.ts、art.ts、render.ts 样子
  beacon/              信标（v41）：beacon.ts 几层、给什么，beam.ts 光柱一段一段什么颜色，render.ts 画光柱
  control/             index.ts 键盘、鼠标、镜头；realm.ts 一个开着的世界；person.ts 一个人（v42）；移动（movement.ts）、碰撞（physics.ts）、选方块（raycast.ts）、挖放；v28 travel.ts 走到另一个维度；v35 dragons.ts 把末影龙、水晶、折跃门接到游戏里；
                       v36 projectiles.ts 扔出去的东西，flight.ts 鞘翅和烟花，frames.ts 展示框；
                       v37 me.ts 正在操作的这个人，melee.ts 打，archery.ts 弓和弩，angler.ts 钓鱼，nearby.ts 身边随便看几格；
                       v38 vehicles.ts 坐车坐船，hands.ts 按住右键的事，guard.ts 盾牌，spear.ts 三叉戟；v39 animals.ts 右键生物；v40 village.ts 交易、敲钟、搭铁傀儡，mobSight.ts 生物看见的世界；
                       v41 bosses.ts 叫凋灵、血条，beacons.ts 信标，blast.ts 爆炸；
                       v42 aim.ts 准星，work.ts 挖和放，sleep.ts 床，bodies.ts 谁占着哪，spawning.ts 怪从哪来，crossing.ts 换维度，dispensing.ts 发射器，
                       regard.ts 每只生物盯着谁，puppet.ts 没人坐在键盘前的玩家，bridge.ts 给 mod 的接口，fx.ts 只管看的
                       v43 session.ts 打开、存、换维度；v45 desk.ts 一个人面前翻开的界面：背包、箱子、工作台、交易……
                       v47 worlds.ts 一起开着的几个世界，journey.ts 一个人在去别的维度的路上；v48 helm.ts 船和马听开它的人的
  net/                 两边说的话（v43）：messages.ts 有哪几种，codec.ts 变成字节，looks.ts 每一类东西发哪些字段，watch.ts 只说猜错的，
                       door.ts 主人这边，mirror.ts 客人这边，windows.ts 两个窗口之间的线；
                       v44 rtc.ts 两个浏览器直接连、邀请码，socket.ts 连到服务器，pieces.ts 切块、各种线共同的那一半；
                       v46 ahead.ts 客人自己先走，foresee.ts 先改方块，remote.ts 主人照着他的一步一步做；v47 post.ts 盯着一个世界；
                       v48 drive.ts 自己开着的船、马也先走，shell.ts 先走的身子不疼不饿
  server/              不开浏览器的游戏（v43）：main.ts 是 npm run world，host.ts 一秒走 20 下，threads.ts、thread.ts 造地形的线程，folderStore.ts 存在文件夹里；
                       v44 socket.ts WebSocket 的服务器这一头，site.ts 发网页
  sound/               声音（v37）：bus.ts 响了一声，tables.ts 谁用哪种声音，body.ts 脚步，mobs.ts 叫声，surroundings.ts 周围的，
                       engine.ts 放出来，library.ts 声音文件，subtitles.ts 字幕，synth/ 用公式算声音
  terrain/
    ground.ts          Ground（v43）：区块的加载 / 卸载 / 读写方块、光照、流体、红石；没有画面也能跑
    index.ts           Terrain：Ground 加上网格、材质、镜头
    generator.ts       区块生成的调度器（v10.2）：原型 / 装饰 / 组装三种任务，每样只算一次
    blockEntities.ts   方块实体放在哪（v10.3）：箱子、熔炉里的东西，存档、读原版存档的 NBT
    chunk/             区块存储：section + 调色板 + 位压缩（对应原版 PalettedContainer）
    blocks.ts          方块种类、每个面的纹理；方块状态的编号和按状态的表（v7）
    states.ts          方块状态：属性、取值、编号（v7，stateDefs.json 从原版数据报告生成）
    placement.ts       放方块的状态、方块更新（v9，原版 getStateForPlacement / updateShape）
    redstone.ts        红石：信号、红石线、火把、中继器、活塞、计划刻（v9.1）；比较器、侦测器、压力板（v23）
    piston.ts          活塞：推不推得动、粘液块带着哪些、正在动的方块、推实体（v24）
    rails.ts           铁轨：连成什么形状、动力铁轨通电多远（v25）
    randomTick.ts      随机刻（v16，原版 ServerLevel.tickChunk）
    growth.ts          被随机刻挑中做什么：作物、树苗、草、树叶……，骨粉（v17）；saplings.ts 树苗长成树；plants.ts 植物待不待得住
    fire.ts            火（v20）：变老、蔓延、烧掉、被雨浇灭
    falling.ts         哪些方块会往下掉、什么时候掉（v22）
    portal.ts          下界传送门（v28）：门框、找门、造门、从哪里出来、站多久
    gateway.ts         末地折跃门（v35）：开在哪、通到哪、人出来站在哪
    worldgen/structure/ 结构（v29）：放在哪（structures.ts）、下界要塞怎么拼（fortress.ts）、一块的坐标系（piece.ts）；v32 一块块拼（jigsaw.ts）、结构模板和处理器（template.ts）、模板文件的几种写法（templateFile.ts）；v34 要塞（stronghold.ts）、一圈一圈地放（rings.ts）、地形让位置（beard.ts）
    mesh/              贪婪网格（面剔除 + 平滑光照 + 合并）、纹理数组材质（光照贴图、圆柱雾）
    models/            原版方块模型：读资源包、烘焙（blockstates → 四边形）、网格用的表（v7.1）
  save/                存档（v8）：IndexedDB、NBT、原版区域文件（.mca）、原版方块 → 我们的方块；v28 dimension.ts 一个存档里的几个维度
  items/               物品（v10）：物品表、背包、战利品表、地上的物品、挖掘进度；v10.1 配方、合成格子、工具；
                       v10.3 containers.ts（箱子 / 熔炉的数据、界面规则、熔炉每 tick）、smelting.ts（烧炼配方、燃料表）；
                       v19 enchant.ts（附魔的数据、效果、附魔台）、anvil.ts（铁砧、砂轮的规则）、station.ts（三个界面的格子）；
                       v12 armor.ts（盔甲：护甲值、减伤、耐久）、bow.ts（弓的力度）；v21 bucket.ts（桶、炼药锅）；
                       v22 dispenser.ts（发射器、投掷器）、hopper.ts（漏斗、容器的统一接口）；v26 potions.ts（药水和酿造配方）；
                       v33 smithing.ts（锻造台的配方）、trims.ts（盔甲纹饰的样式和材料）
    light/             光照引擎（天空光、方块光）、挖放方块时的增量更新；光照属性表从原版 jar 导出
    textures/          用代码画的方块纹理
    fluid/             流体流动（计划刻）
    highlight/         准星选中方块的线框
    worker/            地形 Worker：原型 / 装饰 / 组装三种任务（tasks.ts）；光照 → 网格；Worker 池
    worldgen/          世界生成引擎：随机数、噪声、密度函数（与原版逐位对齐）
  sky/                 昼夜：时间、天空色、雾色、光照贴图的公式（formulas.ts）；天空、太阳月亮星星的渲染；v20 clouds.ts 云
  weather/             天气（v20）：cycle.ts 什么时候下，precipitation.ts 下在哪、积雪结冰，lightning.ts 闪电，
                       index.ts 每 tick 把它们连起来，render.ts 雨雪和闪电的画面
  ui/
    index.ts           菜单、准星、物品栏
    hud.ts             心、饥饿值、氧气泡、药水效果（v10.4）
    debug/             F3 调试屏、噪声图面板
  utils/
```

每个文件开头都有注释说明它负责什么。整体流程和设计见 [docs/architecture.md](docs/architecture.md)。

## 正确性

- `tools/parity/Parity.java` 用 Java 原生 `long` / `double` / `float` 把随机数、噪声、样条写一遍，TS 测试逐个比较 IEEE 754 原始位，不允许任何误差。
- `LegacyRandomSource` 与 `java.util.Random` 比较 1000 组输出；MD5 以 JDK 为基准。
- 有原版数据时：7 个 noise_settings 全部解析、无警告；仓库手抄的噪声参数与原版逐项相同。
- **还没做**：和游戏本体逐点对数。在游戏里按 F3，用同种子、同坐标对比 `NoiseRouter` 一行即可。

**和原版一致的**：“哪里是石头、哪里是空气”；section 调色板的存储规则；移动物理；含水层和流体流动的规则；生物群系的选择和地表规则；矿脉、矿石、树、积雪的位置和形状，以及三个维度的其余地物、雕刻器、光照、方块状态（用原版服务端生成的存档逐格核对，见 `tools/vanilla/`）。**还不是原版的**：方块模型（楼梯、台阶、栅栏、滴水石锥、珊瑚扇的形状），原版纹理（草色图是近似的）。这些按下面的路线逐版补上。

## 版本路线

| 版本 | 主题 |
| --- | --- |
| v0 | 随机数、噪声、密度函数 → 原版地形，能走能挖 |
| v1 | 区块 section + 调色板存储、贪婪网格、方块纹理 |
| v2 | 20 TPS 固定步长、原版移动 / 碰撞 / 游泳公式、视角摇晃 |
| v3 | 含水层、流体状态与流动 |
| v4 | 生物群系、地表规则、生物群系颜色 |
| v5 | 地物：矿石、树、积雪 |
| v5.1 | 雕刻器（洞穴、峡谷）和其余主世界地物 |
| v5.2 | 化石、气泡柱；下界和末地的地形、雕刻器、地物 |
| v6 | 光照、昼夜 |
| v7 | 方块状态 |
| v7.1 | JSON 方块模型、原版纹理 |
| v8 | 存档：IndexedDB，读取原版 `.mca` |
| v8.1 | 原版全部方块：属性、光照、碰撞箱 |
| v9 | 放方块时按原版规则定状态、方块更新、开关门 |
| v9.1 | 红石：红石线、拉杆、按钮、火把、中继器、红石灯、活塞 |
| v10 | 生存模式：挖掘时间、战利品表、掉落物、背包 |
| v10.1 | 合成和工具：工作台、配方、镐斧锹的挖掘速度 |
| v10.2 | 整理与区块生成调度：原型 / 装饰 / 组装三种任务，每样只算一次 |
| v10.2.1 | 生成提速：含水层格子跨区块共享、查群系先看近的 |
| v10.3 | 熔炉和箱子：烧炼配方、燃料、方块实体（箱子、熔炉的物品存档） |
| v10.4 | 生命值、饥饿、伤害、吃东西、药水效果、死亡和重生 |
| v11 | 动物：猪牛羊鸡、区块生成时放（和原版逐只一致）、AI、打、掉东西、剪毛挤奶 |
| v11.1 | 怪物：僵尸、骷髅、苦力怕、蜘蛛，夜里刷怪，箭和爆炸（和原版逐个对照） |
| v12 | 盔甲和弓：盔甲格、减伤（和原版对照）、耐久、护甲条；拉弓、暴击、捡箭 |
| v13 | 床、睡觉和梯子：跳过夜晚、重生点、下界的床爆炸；爬梯子和藤蔓（和原版对照） |
| v14 | 注册表和 mod：数据 mod（方块、物品、纹理、配方、战利品表、标签、世界生成），示例 mod「红宝石」 |
| v15 | 在游戏里加载 mod：zip / 文件夹、PNG 纹理、原版数据包、开关和删除、坏 mod 兜底 |
| v16 | 脚本 mod：方块、物品、tick 事件，随机刻，聊天栏和命令，读写世界；示例 mod「魔法花园」 |
| v17 | 种地和随机刻：锄地、播种、骨粉、作物、树苗、草蔓延、树叶腐烂（和原版逐格对照） |
| v18 | 动物繁殖和经验：喂食、求爱、幼崽、小羊混色；经验球、等级、经验条；鸡蛋、雪球（和原版对照） |
| v19 | 附魔：附魔台、铁砧、砂轮，28 种附魔的效果，横扫攻击；mod 附魔（和原版逐条对照） |
| v20 | 天气：下雨、下雪、打雷，积雪结冰，会蔓延的火，避雷针，云（和原版逐格对照） |
| v21 | 桶、TNT 和钓鱼：倒水舀水、含水的方块、炼药锅，连环爆炸，咬钩和宝藏，水冲走掉落物（和原版逐个对照） |
| v22 | 沙子、发射器和漏斗：会往下掉的方块，发射器、投掷器，漏斗和自动熔炉，火焰弹（和原版逐个对照） |
| **v23** | 比较器、侦测器和压力板：物品分类机，标靶、阳光探测器，零件没了支撑会掉（150 个电路和原版逐 tick 对照） |
| **v24** | 活塞和粘液块：2 tick 推出去、粘液块和蜂蜜块、推着人走、飞行器（462 个场景和原版逐 tick 对照） |
| **v25** | 铁轨和矿车：四种铁轨、道岔、五种矿车、坐车下车（389 个场景和原版逐 tick 对照） |
| **v26** | 酿造和药水：酿造台、46 种药水、喷溅和滞留、药箭、效果会叠会藏（和原版逐 tick 对照） |
| **v27** | 史莱姆、女巫、末影人：分裂、扔药水、对视和传送、搬方块，末影珍珠（换掉随机数以后和原版逐 tick 对照） |
| **v28** | 下界传送门：点门、拆门、找门、造门，两个维度一个存档（和原版逐个对照） |
| **v29** | 下界要塞和烈焰人：要塞、刷怪笼、战利品箱、火球（位置、每块砖、箱子里的东西和原版逐个对照） |
| **v30** | 下界的居民：僵尸猪灵、凋灵骷髅、岩浆怪、恶魂，火球能打回去，传送门里走出僵尸猪灵（换掉随机数以后和原版逐个对照） |
| **v31** | 猪灵和疣猪兽：以物易物、金盔甲、打猎、僵尸化，弩，怪物互相打（每一 tick 在想什么和原版逐个对照） |
| **v32** | 堡垒遗迹：一块块拼起来的结构，里面住着猪灵和蛮兵；公开版里有自己画的哨站；mod 能画自己的结构（拼法、每一格、箱子和原版逐格对照） |
| **v33** | 锻造台、下界合金装备、盔甲纹饰，第三人称和背包里的人像（材料和点法和原版逐个对照） |
| **v34** | 要塞、末影之眼、末地传送门、蠹虫；公开版里有简化的末地；结构能一圈一圈地放，地形给它让位置（位置、拼法、每一格和原版逐个对照） |
| **v35** | 末影龙、末影水晶、龙息、复活、龙蛋、折跃门（怎么飞、怎么挨打、复活的每一步、折跃门通到哪和原版逐个对照） |
| **v36** | 末地城、潜影贝、鞘翅、烟花、潜影盒、末影箱、展示框；脚本事件都写着是谁做的（怎么拼、每一格、导弹和滑翔的每一 tick 和原版逐个对照） |
| **v37** | 声音：脚步、挖放、叫声、水火雷雨，分左右远近；全是算出来的，也能用自己的原版文件；音量、字幕（什么时候响、响什么和原版对照） |
| **v38** | 船、盾牌、三叉戟、副手（船每一 tick 在哪、盾牌挡不挡得住、三叉戟怎么飞和原版对照） |
| **v39** | 马、驴、骡、狼、猫、豹猫：骑马、认主、马铠和狼铠、生宝宝；生物的目标系统（怎么跑怎么跳、右键什么会怎样、宝宝像谁和原版对照） |
| **v40** | 村庄、村民、交易、铁傀儡、僵尸村民；mod 能加职业和买卖（村庄怎么拼、每一格、挂出来的买卖、价钱和名声和原版对照） |
| **v41** | 凋灵、凋灵玫瑰、下界之星、信标；mod 能加信标的效果、屏幕上面的血条（怎么飞、往哪吐、什么伤得到、光柱什么颜色和原版对照） |
| **v42** | 联机准备（一）：主控类拆成世界、人、键盘三层，一个世界里能有好几个人；`/player` 叫人来、换人操作，mod 能替他们按键 |
| **v43** | 联机准备（二）：同一台电脑上开两个窗口，两个人一起玩；`npm run world` 在命令行里开世界；操作和变化变成能发出去的消息 |
| **v44** | 连上网：发一个邀请链接，两个浏览器直接连；或者 `npm run world -- --port 8000` 自己开服务器 |
| **v45** | 客人也能翻背包：箱子、工作台、熔炉、附魔、交易……来做客的朋友都能用；mod 能翻开自己的界面 |
| **v46** | 不用等：客人走路、挖、放、点背包当场就有反应，再和主人对账 |
| **v47** | 各走各的：几个维度一起开着，主人去下界，朋友在主世界接着玩 |
| **v48** | 说走就走：客人划船、骑马也不用等一个来回 |
| **v49** | 踩着岩浆走：骑猪、炽足兽，下界会刷炽足兽（怎么走、下来站哪、右键会怎样、摔多疼、生成时放在哪和原版对照） |
| **v50** | 两个人的骆驼：两个人坐，会坐下，会跑，会冲刺（怎么走、下来站哪、右键会怎样和原版对照） |
| **v51** | 牵着走：拴绳、羊驼排队、流浪商人、雪傀儡，发射器装鞍（绳子怎么拽、右键会怎样、谁跟在谁后面、商人第几刻来和原版对照）（本版） |
| v52 | 计划：海里的生物：鱼、鱿鱼、海豚、海龟，拿桶能装鱼 |

## 版权说明

- 代码采用 MIT 协议。项目结构参考了 vyse12138/minecraft-threejs（MIT）。
- Minecraft 是 Mojang AB 的商标。本项目与 Mojang、Microsoft 无关。
- 原版的纹理、声音、音乐和数据文件归 Mojang 所有，本仓库不包含它们（方块纹理是 `src/terrain/textures/painters.ts` 用代码画的）；`data/minecraft/` 下只有少量手抄的数值参数。原版数据请从你自己的客户端里取，放进被 git 忽略的 `datapacks/`；原版的方块模型和纹理放进同样被忽略的 `resourcepacks/`（v7.1）。公开部署请用 `npm run build:public`。
