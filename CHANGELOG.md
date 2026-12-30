# 更新记录

每个版本对应一个 git tag 和一篇文章。数字来自 `tools/` 下的脚本或 `tests/` 里的测试，可以自己复现。

## v42 · 好几个人

文章：[docs/articles/v42-好几个人.md](docs/articles/v42-好几个人.md) · 日志：[docs/notes/v42-notes.md](docs/notes/v42-notes.md)

联机准备的第一半。还不能联网。

**新增**

- 一个世界里能有好几个人。怪物、箭、爆炸、闪电、压力板、刷怪笼、信标、经验球、掉落物都认每一个人
- `/player` 命令：叫人来、让他跟着你走、替他按键、给他东西、换成你来操作他。输入 `/player` 看全部用法
- 叫来的人和你走同一套规则：会饿、会摔、会死，挖方块要时间，睡觉要床。他们跟着存档
- 人能打人，剑、箭都算，盾牌挡得住。死亡信息写着是谁干的
- 别人头上有名字；两个人能坐一条船，先上来的划
- 睡觉要大家都睡熟才天亮；游戏规则 `playersSleepingPercentage`
- 每个人脚下都留着 7×7 个区块，人走远了那边照样动
- mod：`mc.players`、`mc.addPlayer`，替叫来的人按键（`press`、`click`、`lookAt`、`follow`……），事件 `join`、`leave`、`death`，事件里的 `e.player` 分得清是谁
- 示例 mod [buddy](mods/buddy/)：输入 `/buddy` 叫来一个保镖
- `tools/replay.js`：两个版本走同一段操作，比结果是不是一模一样

**改动**

- `control/index.ts` 从 3576 行变成 376 行，只剩键盘、鼠标、相机。世界在 `control/realm.ts`，人在 `control/person.ts`，每样规则各有自己的文件
- 世界不再碰浏览器，能在 node 里跑。以前只能打开浏览器试的规则，补上了测试
- 只有一个人的时候，行为和 v41 一样：五组怪物各 2000 tick，人、怪物、背包、随机数全都相同
- 死了以后躺着不动，掉在脚边的东西不会再自己回到背包里
- 公开版里头盔、胸甲、靴子、鞘翅又看得见了（v39 到 v41 是透明的，只有护腿画得出来）

**已知问题**

- 同时只能开着一个维度。坐在键盘前的人去了下界，别人停在原地等他回来；别人自己走不了传送门
- 一只生物同一时刻只看得见一个人。原版的狼能一边跟着主人一边防着别人，我们的只看得见主人
- 不坐在键盘前的人打不开箱子，不能和村民做买卖
- 所有人长得一样，靠名字分
- 换成别人操作的时候不能换维度，要先回到自己身上

## v41 · 凋灵、信标

文章：[docs/articles/v41-凋灵、信标.md](docs/articles/v41-凋灵、信标.md) · 日志：[docs/notes/v41-notes.md](docs/notes/v41-notes.md)

**新增**

- 凋灵（`src/wither/`）：四块灵魂沙、三个凋灵骷髅头搭出来。三个头各打各的，吐头颅，血剩一半箭就射不中了，挨了打会把身边的方块撞碎。和平难度叫不出来
- 凋灵的头颅：黑的，和慢一点、炸得开黑曜石的蓝的。砸中了凋零
- 凋灵玫瑰：死在凋灵手里的，原地开一朵。碰着凋零
- 下界之星，打死凋灵掉一颗
- 信标（`src/beacon/`）：底座 1 到 4 层，付一个锭或者宝石选效果。光柱会被染色玻璃染上颜色
- 公开版的草地上多了信标台（`demo:wayshrine`）。默认的世界里，出生点旁边就有一座
- 屏幕上面的血条能同时有好几条，凋灵的是紫色的。附近有凋灵，天会暗下来
- 信标、绿宝石块、下界合金块、凋灵玫瑰有了自己画的样子
- 凋灵和信标的声音、字幕
- mod：事件 `witherSummon`、`beacon`，`mc.bossBar` 加血条，`mc.world.getBeacon` / `setBeacon`。不用脚本也能加：信标的效果（`beacon_effect`）、能垫的方块、能付的东西（两个原版的标签）
- 和原版服务端对照：26 段凋灵打架，88 次挨打，27 次砸中，25 种搭法，25 个底座，26 根光柱，等等

**改动**

- 爆炸从 `control/index.ts` 搬到了 `src/control/blast.ts`
- 生物最后被谁打的、死了算谁的，现在记下来了

**已知问题**

- 凋灵没有目标的时候怎么闲逛，是自己写的，和原版不一样
- 它只会直着飞，不会绕开墙。被挡住了，要等挨一下打才会把墙撞碎
- 信标的效果在原版里冒的颗粒更少更淡，我们没有分
- 没有资源包的时候，普通玻璃还是画成一整块冰的样子，看不穿
- 公开版以前的存档里，草地上也会多出信标台。正好和你盖的东西重在一起的话，你动过的格子不变，没动过的会变成信标台
- 样子、声音、公开版的信标台是自己做的，不是原版的

## v40 · 村庄、村民、交易

文章：[docs/articles/v40-村庄、村民、交易.md](docs/articles/v40-村庄、村民、交易.md) · 日志：[docs/notes/v40-notes.md](docs/notes/v40-notes.md)

**新增**

- 村庄：平原、沙漠、热带草原、雪地、针叶林五种，房子顺着地势盖。要有原版数据
- 公开版里是自己画的一种村庄（`demo:village`）。默认的世界里最近的一座在 (96, 48)
- 村民（`src/village/`）：15 种职业，看工作方块。早上上班，下午到钟那里聚一聚，天黑回家睡觉。会开木门、种地、分吃的、生孩子，看见僵尸就跑
- 交易：右键村民打开。5 个等级，卖光了要等他去工作方块旁边补货。买得多会涨价，打他也会涨价，治好过他就便宜
- 铁傀儡：村民害怕的时候会叫来，也能自己用四块铁、一个雕刻过的南瓜搭。铁锭能修
- 僵尸村民：村民被僵尸打死会变。虚弱加金苹果能治好，职业和买卖都还在
- 敲钟，32 格以内的村民都躲回屋里
- 钟、堆肥桶、讲台、砂轮、切石机、织布机、制箭台、制图台、高炉、烟熏炉、木桶、炼药锅有了自己画的样子。以前没有资源包的时候，画的是十字，或者一块木板、石头
- 染了色的皮甲、村民卖的迷之炖菜（吃了有效果）
- 三十多种声音：村民哼哼、干活、答应和不答应，铁傀儡的脚步，钟
- `/locate structure #village`、`/place structure demo:village`
- mod：新的职业和买卖，写两种数据文件就行，不用脚本（`villager_profession`、`villager_trade`）。事件 `tradeOpen`、`trade`、`hire`。`getMobs` 拿到的多了 `profession`、`level`、`trades`、`setProfession`、`reputation`。示例 mod 红宝石里有一个珠宝匠
- 和原版服务端对照：100 个地方有没有村庄、每块零件在哪，30 个盖好的区块，全部职业从新手到大师挂出来的买卖，等等

**改动**

- 给生物看世界的那一块（`mobWorld`）、猪灵扔东西、猫送礼物，从 `control/index.ts` 搬到了 `src/control/mobSight.ts`
- 结构会了 `terrain_adaptation`（把地填平、挖开）、贴着地面的零件、零件里的树

**修正**

- 楼梯、放在上半格的台阶不挡光，用它们盖的屋顶底下是亮的。现在每个方块的每一面挡不挡光，都和原版一样
- 刚生成的雪，会盖在台阶、栅栏这些原版不让盖的地方
- 有原版数据的世界里，把我们自己画的哨站也数了进去，排在它后面的结构，箱子里的东西和原版不一样
- 海泡菜总是含着水的，干的放不出来

**已知问题**

- 没有袭击、流浪商人、掠夺者前哨站、僵尸围村
- 制图师不卖探险家地图，因为地图上的那些建筑还没有
- 村民不会用堆肥桶堆肥，孩子不会在床上蹦，铁傀儡不会送花，僵尸不会砸门
- 走哪条路、站着看谁，是自己算的，和原版不一样
- 有原版数据的时候，第一次走到村庄附近会多等零点几秒
- 以前转过结构模板的，要把转换命令再跑一次，才有村庄（见 `datapacks/README.md`）
- 样子、声音、公开版的村庄是自己做的，不是原版的

## v39 · 马、狼、猫

文章：[docs/articles/v39-马、狼、猫.md](docs/articles/v39-马、狼、猫.md) · 日志：[docs/notes/v39-notes.md](docs/notes/v39-notes.md)

**新增**

- 马、驴、骡（`src/entity/horse.ts`）：每一匹跑多快、跳多高、多少血都不一样。骑到它服，装上鞍就听人的。驴和骡能背箱子，马能穿马铠
- 狼（`src/entity/wolf.ts`）：九种花色，看群系。骨头喂熟了跟着人、帮着打架；能染项圈、穿狼铠
- 猫和豹猫（`src/entity/cat.ts`）：猫用生鱼喂熟，11 种花色，会趴床、坐箱子，早上叼来东西。豹猫在丛林里刷，喂熟了只是不怕人
- 叫狼和猫坐下、站起来；走远了自己传送过来
- 生宝宝：马加驴是骡子，宝宝的本事在爸妈中间
- 苦力怕躲猫和豹猫，骷髅躲狼
- 骑马的时候，经验条换成跳跃条，饥饿值换成马的血。按住空格攒力气，松开才跳
- 生物的目标系统（`src/entity/goals.ts`），以后的动物都用它
- **公开版的主世界有动物了**：猪、牛、羊、鸡、马、驴、狼。以前一只都没有
- 三十多种叫声、蹄声和装备的声音；染料、生肉熟肉、狼铠这些东西有了图标
- mod：事件 `tame`、`mount`；`getMobs` 拿到的多了 `tame`、`sitting`、`variant`、`stats`、`setTame`、`sit`、`setStats`
- 和原版服务端对照：19 段骑马，404 次右键，40 窝宝宝，40 次下马，26 次传送，65 个群系，等等

**改动**

- 右键生物的事从 `control/index.ts` 搬到了 `src/control/animals.ts`

**修正**

- 贴着水下的墙游，会一直往上蹿。现在要快到水面了才爬得上去
- 在黏液块上走路没有变慢
- 从冰、灵魂沙的边上走出去的那一下，快慢不对

**已知问题**

- 村庄还没做，猫要用 `/summon cat` 或者刷怪蛋
- 没有拴绳。没有羊驼、骷髅马、狐狸、兔子
- 犰狳没做，狼铠和修它的鳞甲只能从创造模式或者 `/give` 拿
- 以前去过的地方不会补上马和狼，要走到新的地方
- 走哪条路是自己算的，和原版不一样
- 样子和声音是照着尺寸自己做的，不是原版的

## v38 · 船、盾牌、三叉戟

文章：[docs/articles/v38-船、盾牌、三叉戟.md](docs/articles/v38-船、盾牌、三叉戟.md) · 日志：[docs/notes/v38-notes.md](docs/notes/v38-notes.md)

**新增**

- 船（`src/entity/boat.ts`）：九种木头的船和竹筏，都有带箱子的，一共 20 种。能坐两个，动物碰到船会自己上来。冰上滑得很快
- 盾牌（`src/control/guard.ts`）：右键举着，挡住前面来的。挡一下掉耐久，被斧头砍中要歇 5 秒
- 三叉戟（`src/entity/trident.ts`、`src/control/spear.ts`）：扔出去、捅，忠诚、激流、引雷、穿刺都有用
- 副手：背包里多一格，快捷栏左边看得见。按 F 主手副手对换
- 生物和人挤在一起会互相推开（`src/entity/crowd.ts`）。以前怪物能走进人身子里
- `/summon oak_boat`（别的船也行）；F3 多了船的数量；船、盾牌、三叉戟的声音
- mod：事件 `board`、`shield`、`trident`；`mc.world.getBoats`；`mc.player.offhandItem`；`useCart` 右键船也会发
- 和原版服务端对照：28 段船，13 段三叉戟，96 次挡，60 次下船，40 次激流，等等

**改动**

- **按键变了**：F 以前是飞，现在是换手。飞用双击空格
- 矿车和船收在 `src/entity/fleet.ts` 和 `src/control/vehicles.ts`，吃东西、拉弓、举盾这些按住右键的事收在 `src/control/hands.ts`，不再写在 `control/index.ts` 里

**已知问题**

- 溺尸还没做，三叉戟只能从创造模式或者 `/give` 拿
- 盾牌上不能印旗帜的图案
- 气泡柱推不动船
- 第一人称只画盾牌，手和别的东西还是不画
- 副手拿着方块，第三人称看是一张平的图
- 很多生物挤在一格里不会挤死
- 放方块的时候不看那里有没有船和生物

## v37 · 声音

文章：[docs/articles/v37-声音.md](docs/articles/v37-声音.md) · 日志：[docs/notes/v37-notes.md](docs/notes/v37-notes.md)

**新增**

- 声音（`src/sound/`）：脚步、挖和放、开门开箱、红石、生物的叫声、打人、射箭、吃喝、水、火、岩浆、爆炸、打雷、下雨、洞里的怪声、末影龙
- 分左右和远近。音量 1 传 16 格，恶魂 80 格外听得见，打雷哪里都听得见
- 声音都是程序算出来的（`src/sound/synth/`），仓库里没有原版的声音文件
- 想用原版的：`tools/vanilla/extract-sounds.py` 从自己的 `.minecraft` 里拷到 `resourcepacks/`，不会提交
- 菜单里多了“声音”：总音量、六类各自的音量、字幕。存在浏览器里
- `/playsound <声音> [x y z] [音量] [音高]`
- mod：方块能写 `sound`；`assets/<id>/sounds.json` 加 `.ogg`；`mc.world.playSound`；`sound` 事件能改能拦
- 和原版服务端对照：115 种方块声音，门和按钮，每种生物的声音，22 段路每一步响什么

**改动**

- 打人、射箭、钓鱼从 `control/index.ts` 搬到 `melee.ts`、`archery.ts`、`angler.ts`，只认“正在操作的这个人”（`me.ts`）
- 工具用坏了，九个地方的写法收成一处

**已知问题**

- 声音像不像原版只能靠耳朵听，还没有调过
- 没有背景音乐、唱片、音符盒
- 挖方块、发射器这些的音量音高，雨声、洞里的怪声，都在客户端里，没有和原版对照过
- 下界的群系只有底噪，没有零散的小声音

## v36 · 末地城和鞘翅

文章：[docs/articles/v36-末地城和鞘翅.md](docs/articles/v36-末地城和鞘翅.md) · 日志：[docs/notes/v36-notes.md](docs/notes/v36-notes.md)

**新增**

- 末地城（`src/terrain/worldgen/structure/endCity.ts`）：外面的岛上才有，有的停着一条船。公开版里也有，20 种零件是自己画的（`cityArt.ts`）；装了原版数据就用原版的
- 潜影贝（`src/entity/shulker.ts`）：贴在墙上，开壳发导弹，打中了会飘起来。关着的时候箭打不动
- 鞘翅（`src/player/glide.ts`、`src/control/flight.ts`）：空中再按一下跳就张开。船上有一副
- 烟花火箭：一张纸加一到三个火药。滑翔的时候用，推自己一把；站着用，飞上天
- 潜影盒：17 种颜色，挖下来里面的东西还在。末影箱
- 展示框、荧光展示框：能放、能转、能打下来
- `/locate structure end_city`、`/summon shulker`、`/summon firework_rocket`
- mod：**每个脚本事件都有 `e.player`**，是谁做的，不是玩家做的是 `null`；新事件 `glide`、`itemFrame`；`mc.player` 多了 `gliding`、`velocity`、`setVelocity`；能用同名的零件换掉末地城里的一块
- 没有资源包时，紫珀块、末地石砖、染色玻璃、末地烛、末影箱、旗帜、各种头有了自己的样子
- 和原版服务端对照：60 座城怎么拼，8 座的每一格，171 个地方有没有城，潜影贝、导弹、滑翔、烟花、宝箱

**改动**

- 投掷物、鞘翅、展示框各有自己的文件（`src/control/projectiles.ts`、`flight.ts`、`frames.ts`），不再写进 `control/index.ts`

**已知问题**

- 以前去过的末地区块里，城会有，潜影贝和船上的鞘翅不会补
- 烟花没有颜色和爆炸，弩也还不能射烟花
- 潜影盒打开的时候，盖子不会动
- 导入的原版存档里，展示框不读
- 比较器读不了展示框
- 简化的末地里没有紫颂树
- 旗帜上的图案、通关以后的字幕还没做

## v35 · 末影龙

文章：[docs/articles/v35-末影龙.md](docs/articles/v35-末影龙.md) · 日志：[docs/notes/v35-notes.md](docs/notes/v35-notes.md)

**新增**

- 末影龙（`src/entity/dragon/`）：绕着柱子飞，吐火球，落到门上喷龙息，血没了飞回去碎掉。身子分 8 块，打头最疼
- 末影水晶：给龙回血，碰一下就炸。自己做的能放在黑曜石、基岩上
- 一整场战斗（`fight.ts`）：血条、经验、龙蛋；门的四边放四个水晶能把龙叫回来
- 折跃门（`src/terrain/gateway.ts`）：每打死一次开一座，一共 20 座，通到一千格以外的岛。玩家、生物、掉落物、珍珠都能过
- 玻璃瓶能装龙息，滞留药水不用再靠创造模式
- 龙蛋碰一下就跳走
- `/summon ender_dragon`、`/summon end_crystal`
- mod：脚本事件 `dragonPhase`、`dragonDeath`、`dragonRespawn`、`crystal`、`gateway`；`getMobs` 能找到龙；mod 里挖不动的方块龙也撞不碎
- 读原版存档：龙死没死、哪几座折跃门开过，会带过来
- 和原版服务端对照：25 段飞行（一万七千多 tick）、24 串挨打、复活每一步、20 座折跃门通到哪

**改动**

- 回去的门要打死龙才开。v34 的存档进去以后门会关上，重新来一条龙
- 和龙打的时候雾变浓，和原版一样

**已知问题**

- 导入的原版存档里，还活着的龙不读，重新出来一条满血的
- 折跃门刚开、刚有人走过时的紫色光柱没有画
- 滞留药水的云伤不到龙
- 末地城（v36 做了）、通关以后的字幕还没做

## v34 · 要塞和末地传送门

文章：[docs/articles/v34-要塞和末地传送门.md](docs/articles/v34-要塞和末地传送门.md) · 日志：[docs/notes/v34-notes.md](docs/notes/v34-notes.md)

**新增**

- 要塞（`src/terrain/worldgen/structure/stronghold.ts`、`rings.ts`）：11 种房间和走廊，三种战利品箱，一间传送门房。公开版里也有
- 地形给要塞让位置（`beard.ts`）：洞穴到了墙边就收住
- 末影之眼：往最近的要塞飞，五次里碎一次
- 末地传送门：十二只眼睛齐了就开。玩家、生物、掉落物都能掉进去。到了末地脚下现铺一块黑曜石
- 简化的末地（`demo:end_lite`）：公开版也能去了。一座岛，十根黑曜石柱，满地末影人
- 蠹虫（`src/entity/silverfish.ts`）：刷怪笼里有，虫蛀的石头里也有；挨了打叫醒附近的，没事做就钻回石头
- mod：结构能一圈一圈地放（`concentric_rings`），能让末影之眼找自己的结构；脚本事件 `enderEye`、`endPortal`；`/locate structure stronghold`
- 没有资源包时，石砖一家、铁门、木门、蜘蛛网、传送门框有了自己的样子
- 和原版服务端对照：128 座要塞在哪，61 座怎么拼，5 座的每一格，370 种框架摆法

**已知问题**

- 还没有末影龙，所以回去的门一来就开着，柱子上也没有末影水晶（v35 做了）
- 折跃门（v35 做了）、末地城、通关以后的字幕还没做
- 真的主世界里，有的区块有几格和原版不一样（对照的 6 个区块，每个 20480 格里最多 7 格），都在洞壁上的小东西边上，是相邻区块谁先放的问题

## v33 · 锻造台、下界合金和盔甲纹饰

文章：[docs/articles/v33-锻造台、下界合金和盔甲纹饰.md](docs/articles/v33-锻造台、下界合金和盔甲纹饰.md) · 日志：[docs/notes/v33-notes.md](docs/notes/v33-notes.md)

**新增**

- 锻造台（`src/items/smithing.ts`、`station.ts`）：钻石装备升级成下界合金的，附魔、耐久、名字、纹饰都留着
- 盔甲纹饰（`src/items/trims.ts`、`src/entity/trimArt.ts`）：18 种样式 × 11 种材料，画在身上和图标上。图案是自己画的
- 第三人称：F5 切换，从背后看、从前面看。走路、挥手、潜行、拉弓、上弦、坐车的样子都有
- 背包里有自己的人像，锻造台里能先看试穿的样子
- mod：锻造配方、纹饰的样式和材料、物品标签；`/give iron_helmet[trim={pattern:rib,material:gold}]`；脚本事件 `smith`。示例 mod `rubies` 多了红宝石纹饰和一种“棱面”样式
- 没有资源包时，工作台、锻造台有了自己的样子，以前是一整块木板
- 和原版服务端对照：482 组材料，103 段乱点

**修正**

- 所有生物左侧面的贴图转了 90°（v11 就有）
- Shift 点：附魔台、铁砧、砂轮里放不进去的东西，以前会在背包和物品栏之间挪；原版的附魔台、铁砧不动，砂轮只有两格都满了才挪
- 附魔台里 Shift 点出来的东西先放物品栏最后一格，和原版一样

**已知问题**

- 切石机、制图台、织布机还没做
- 联机才用得上的东西没有：别人看到的你、名字牌
- 皮肤不能换

## v32 · 堡垒遗迹

文章：[docs/articles/v32-堡垒遗迹.md](docs/articles/v32-堡垒遗迹.md) · 日志：[docs/notes/v32-notes.md](docs/notes/v32-notes.md)

**新增**

- 拼零件的结构（`src/terrain/worldgen/structure/`）：`template.ts` 结构模板和处理器，`jigsaw.ts` 一块接一块地拼
- 堡垒遗迹：四种都有，里面的猪灵、蛮兵、疣猪兽、刷怪笼、四种战利品箱。要原版的零件数据
- 猪灵哨站（`data/demo/structure/outpost/`）：自己画的，放在公开版的简化下界里
- 蛮兵记得自己从哪来，走远了会往回走（`home` 记忆）
- 命令 `/place structure|template`；`/locate` 能找堡垒遗迹、哨站和 mod 的结构
- mod：自己画结构。零件可以是手画的 JSON，也可以是原版结构方块存的 `.nbt`；脚本多了 `mc.world.placeStructure`、`placeTemplate`；示例 mod `rubies` 多了一座神坛
- 没有资源包时，磨制黑石和它的砖、磁石、灯笼、铁链有了自己的样子，生肉、熟肉、锻造模板、猪步舞唱片有了图标
- `tools/vanilla/structures-to-json.ts` 能直接读 `server.jar`；`data-to-pack.ts` 把自己画的结构变成原版能装的数据包
- 和原版服务端对照：104 座怎么拼，20 座的每一格

**修正**

- 没有资源包时，石头类的台阶和楼梯画成了木板

**已知问题**

- 村庄、前哨站、远古城市、试炼密室还不能造：它们要让地形跟着变，或者零件要跟着地面起伏
- 下界合金升级模板拿到了没处用，锻造台还没做
- 小猪灵不骑疣猪兽，猪灵不开门

## v31 · 猪灵和疣猪兽

文章：[docs/articles/v31-猪灵和疣猪兽.md](docs/articles/v31-猪灵和疣猪兽.md) · 日志：[docs/notes/v31-notes.md](docs/notes/v31-notes.md)

**新增**

- 猪灵、猪灵蛮兵（`src/entity/piglins.ts`）：给金锭换东西；穿一件金盔甲就不打你；开箱子、挖金子会惹怒它们；打猎、跳舞、怕灵魂火；拿剑或者拿弩
- 疣猪兽、僵尸疣猪兽（`src/entity/hoglin.ts`）：把人顶飞；怕诡异菌；喂绯红菌生小的
- 离开下界 15 秒，猪灵变成僵尸猪灵，疣猪兽变成僵尸疣猪兽，手里的、身上的东西留着
- 大脑（`src/entity/brain.ts`、`brainMob.ts`、`brainParts.ts`）：感觉、记忆、行为，以后的村民也用它
- 弩：上弦、快速装填、多重射击、穿透
- 怪物会互相打：僵尸、骷髅、苦力怕、蜘蛛、凋灵骷髅挨了别的生物的打会还手；凋灵骷髅见了猪灵就打
- 生物身上能有盔甲，左手能拿东西；捡来的死了一定掉
- mod：事件 `barter`，`convert` 多了猪灵和疣猪兽，`getMobs` 的生物多了 `holding`；`/summon` 多四种
- 没有资源包时，金块、粗金块、铁块、钻石块、哭泣的黑曜石、镶金黑石有了自己的样子，还有下界砖、红砖、光灵箭的图标
- 和原版服务端对照：140 个场景里每一 tick 在想什么

**修正**

- 和平模式下怪物不会把玩家当目标

**已知问题**

- 小猪灵不骑疣猪兽，猪灵不开门
- 自己刷出来的僵尸、骷髅身上还是没有盔甲
- 堡垒遗迹还没做，蛮兵只能用刷怪蛋和 `/summon` 放

## v30 · 下界的居民

文章：[docs/articles/v30-下界的居民.md](docs/articles/v30-下界的居民.md) · 日志：[docs/notes/v30-notes.md](docs/notes/v30-notes.md)

**新增**

- 恶魂（`src/entity/ghast.ts`）：飘来飘去，蓄力吐大火球；火球能用左键、箭、雪球打回去
- 僵尸猪灵（`src/entity/piglin.ts`）：不惹不理人，打一只来一群，记仇 20 到 39 秒
- 岩浆怪、凋灵骷髅；凋灵骷髅只在要塞里，砍中了凋零 10 秒
- 主世界的传送门自己会走出僵尸猪灵；雷劈中的猪变成僵尸猪灵
- 灵魂沙峡谷、诡异森林按原版的 `spawn_costs` 刷得稀
- 拿着东西的怪物会掉手里的（骷髅的弓也会了）；闪电苦力怕炸凋灵骷髅掉头颅
- 游戏规则 `doMobSpawning`
- mod：`mc.world.getMobs`、`shootFireball`，事件 `convert`、`deflect`；`/summon magma_cube` 能写大小；示例 mod 多了 `/sorry`
- 和原版服务端对照：四种怪怎么动、怎么记仇、火球、传送门、刷怪规则，换 7 个种子各跑了一套

**修正**

- 小火球画大了一倍
- 被火球碰到的怪物，不再都算“被玩家打了”
- 怪物挨了打去报仇，看不见你以后记 15 秒（以前 3 秒）
- 烈焰人喊同伴的范围，东、南、上三边多一格
- 最小的史莱姆在浅水里往上浮，不再从地上起跳
- 扔出去的东西进没进水，看整个碰撞箱

**已知问题**

- 绯红森林很冷清：猪灵、疣猪兽还没做
- 怪物身上没有盔甲，手里的东西不带附魔

## v29 · 下界要塞和烈焰人

文章：[docs/articles/v29-下界要塞和烈焰人.md](docs/articles/v29-下界要塞和烈焰人.md) · 日志：[docs/notes/v29-notes.md](docs/notes/v29-notes.md)

**新增**

- 下界要塞（`src/terrain/worldgen/structure/`）：同一个种子，位置和每块砖跟原版一样。去过的下界也会有
- 烈焰人（`src/entity/blaze.ts`）：蓄力、三连发火球、飘着飞、挨打了叫同伴；掉烈焰棒，酿造从头到尾能在生存模式里做了
- 刷怪笼（`src/entity/spawner.ts`）：里面转着小怪，刷怪蛋能改它；主世界地牢里的也通了
- 战利品箱：要塞和地牢的箱子有东西了，第一次碰才摇，同一个种子每一格都和原版一样
- 公开版的简化下界里也有要塞
- `/locate structure fortress`
- mod：`structure`、`structure_set`、箱子的战利品表能改能加；`spawn` 事件多了 `spawner`，`mc.world.getSpawner`、`setSpawner`、`findStructure`；命令可以写成 `async`
- 和原版服务端对照：60 座要塞的拼法、4 座的每一格、576 个格子、46 个刷怪笼场景、50 个战利品箱

**修正**

- 没开存档就进游戏，创造模式也会掉血、会死
- 下界刷怪按下界的亮度规矩来（v28 用的是主世界的）
- 没有资源包时，栅栏、楼梯、墙、玻璃板按真的形状画，不再是两片交叉的纸

**已知问题**

- 要塞里没有凋灵骷髅、岩浆怪、僵尸猪灵，比原版冷清
- 堡垒遗迹没做，它的位置空着
- 在去过的下界盖过东西的话，可能和新长出来的要塞叠在一起

## v28 · 下界传送门

文章：[docs/articles/v28-下界传送门.md](docs/articles/v28-下界传送门.md) · 日志：[docs/notes/v28-notes.md](docs/notes/v28-notes.md)

**新增**

- 下界传送门（`src/terrain/portal.ts`）：黑曜石围出 2×3 到 21×21 的框，打火石、火焰弹、闪电都能点着；拆掉一块框，整扇门就没了
- 在主世界和下界之间走（`src/control/travel.ts`）：坐标 ÷8、×8，附近有门用最近的，没有就造一座，从门的同一个位置出来
- 一个存档里能放几个维度（`src/save/dimension.ts`）：在下界退出，再进来还在下界。旧存档不用转换
- 生物和掉落物也能走进传送门；死在下界回主世界重生
- 站在门里画面扭曲、变紫，门边冒紫色的小点
- 公开版也有下界了：自己写的简化地形 `demo:nether_lite`，有岩浆海、荧石、灵魂沙、石英和金矿
- 下界的岩浆流得更快更远，和水一样能流 7 格
- `/dimension nether`；游戏规则 `playersNetherPortalDefaultDelay`、`playersNetherPortalCreativeDelay`
- mod：`portal`、`dimension` 事件，`mc.world.dimension`、`mc.player.changeDimension`
- 和原版服务端对照：108 个门框、50 次造门、180 次进出，还有找门、计时

**修正**

- 导入的原版存档没有玩家、出生点又离原点很远时，一直停在加载画面
- 浏览器不让用 IndexedDB 时，世界改为放在内存里，照样能去下界（关掉页面就没了）

**已知问题**

- 矿车、箭、扔出去的东西走不进传送门；坐在矿车上也不行
- 没有僵尸猪灵，传送门不会自己冒出生物；下界要塞、烈焰人留到后面
- 走进门的生物要等玩家也过去才出来；掉落物只在这次玩的时候记着

## v27 · 史莱姆、女巫、末影人

文章：[docs/articles/v27-更多怪物.md](docs/articles/v27-更多怪物.md) · 日志：[docs/notes/v27-notes.md](docs/notes/v27-notes.md)

**新增**

- 史莱姆（`src/entity/slime.ts`）：1、2、4 三种大小，靠跳走路，碰到就掉血，死了分裂；沼泽（看月相）和史莱姆区块里刷
- 女巫（`src/entity/witch.ts`）：按距离和血量挑药水扔，自己会喝药，魔法伤害只受 15%
- 末影人（`src/entity/enderman.ts`）：对视、传送、躲箭、怕水、搬方块；方块跟着存档，死了会掉出来
- 末影珍珠：扔到哪人到哪，摔 5 点；珍珠和紫颂果有 1 秒冷却，快捷栏上看得见
- 渗浆药水起作用了：死的时候放出两只史莱姆
- 游戏规则 `mobGriefing`；`/summon slime ~ ~ ~ 4`、`/summon enderman ~ ~ ~ tnt`
- 和原版服务端对照：换掉生物的随机数源，史莱姆的每一跳、女巫扔的每一瓶、末影人的每次传送都能一步步比
- mod：`spawn`、`teleport` 事件，`mc.world.summon` 的 `size`、`carrying`

**修正**

- 视线、箭正好斜着穿过两格的棱时，先碰到哪一格和原版不一样
- 药水砸到玩家时，死亡信息和难度倍率认得是谁扔的

**已知问题**

- 蠹虫、末影螨、女巫小屋、烈焰人还没做，寄生药水仍然没有作用
- 飞着的末影珍珠不存档

## v26 · 酿造和药水

文章：[docs/articles/v26-酿造和药水.md](docs/articles/v26-酿造和药水.md) · 日志：[docs/notes/v26-notes.md](docs/notes/v26-notes.md)

**新增**

- 酿造台：20 秒酿一次，烈焰粉当燃料；漏斗能进料、出货，比较器读得出来
- 46 种药水和全部 281 种酿造配方；喷溅药水、滞留药水和药水云、药箭（滞留药水 + 8 支箭）
- 效果会叠、会藏起来（`src/player/effects.ts`），改移动、攻击、挖掘、生命上限、重力；生物也有效果，会存档；亡灵的治疗和伤害反过来
- 夜视、失明、反胃的画面，身上冒的小漩涡，隐身的生物看不见
- 空瓶装水、水瓶灭火、泥土变泥巴；发射器能发射药水和药箭
- 命令 `/effect give`、`/effect clear`；`/give potion[potion_contents=swiftness]`
- 和原版服务端对照：酿造台、效果、落地、喷溅、药水云逐 tick 相同
- mod：`mod.json` 的 `potions` 和 `brewing`，`brew`、`splash` 事件，`mc.player.addEffect`、`mc.world.splashPotion`

**修正**

- 伤害吸收每次都补满金心；等级低、时间长的效果不再丢掉
- 怪物发现玩家的距离最少 2 格；戴着同类的头，距离减半

**已知问题**

- 烈焰人和下界要塞还没做，生存模式里烈焰棒只能用命令拿
- 渗浆、寄生喝了没有作用（要史莱姆和蠹虫）
- 药水云不存档

## v25 · 铁轨和矿车

文章：[docs/articles/v25-铁轨和矿车.md](docs/articles/v25-铁轨和矿车.md) · 日志：[docs/notes/v25-notes.md](docs/notes/v25-notes.md)

**新增**

- 铁轨（`src/terrain/rails.ts`）：自己拐弯、爬坡，三岔口有信号就换道；动力铁轨加速和刹车，信号传 8 格；探测铁轨车压上去发信号，比较器读得出车里有多满；激活铁轨
- 五种矿车（`src/entity/cart.ts`）：矿车能坐，空车会捎上路过的生物；箱子矿车、漏斗矿车能和漏斗互相搬东西；熔炉矿车烧煤推车；TNT 矿车
- 矿车互相推，活塞、水、爆炸推得动；发射器能放车；箭射、剑砍、火烧、雷劈会碎；跟着区块存，人坐在车上存档，再打开还坐着
- 下车时按原版的次序找站的地方
- 和原版服务端对照：389 个场景每一 tick 每一格、每辆车的位置相同
- mod：`useCart` 事件，`mc.world.getCarts`，`summon` 能放矿车
- 没有资源包时，铁轨和矿车有自己画的样子和图标

**修正**

- 准星对铁轨按真正的高度算，不再当成一整格
- 爆炸推正在下落的方块时，方向按眼睛的高度算

**已知问题**

- 原版存档里已有的矿车不导入
- 除铁轨以外的矮方块，准星还是按整格算

## v24 · 活塞和粘液块

文章：[docs/articles/v24-活塞和粘液块.md](docs/articles/v24-活塞和粘液块.md) · 日志：[docs/notes/v24-notes.md](docs/notes/v24-notes.md)

**新增**

- 活塞推和收都要 2 tick，中间看得到方块在走（`src/terrain/piston.ts`、`PistonRenderer`）；最多推 12 个，会碎的掉成物品；短脉冲会把方块留在原地；推到一半能存档，原版存档里的也读得进来
- 粘液块、蜂蜜块带着贴着的方块一起走，互相不粘；带釉陶瓦能推不能拉。侦测器配活塞的飞行器能飞了
- 活塞推得动玩家、生物、掉落物、TNT、箭；粘液块把实体弹飞，蜂蜜块带着上面的横着走
- 冰和粘液块打滑，灵魂沙、蜂蜜块走得慢，蜂蜜块上跳不高，贴着它的侧面慢慢滑下来
- 和原版服务端对照：462 个场景每一 tick 每一格、每个实体的位置相同，27866 个状态推不推得动相同
- mod：方块的 `push`、`sticky`，`piston` 事件；示例 mod 的红宝石块是粘的，红宝石灯能推不能拉
- 没有资源包时，活塞、粘液块、蜂蜜块有了自己的样子；花草、梯子的图标是平的小图，不再是黑方块

**修正**

- 箱子、陷阱箱、活塞头的碰撞箱对错了状态（v8.1 起）
- 活塞、发射器的“半连接”：信号从斜上方来时，要等旁边有东西变了才动，以前会马上动
- 梯子背后的方块没了会掉下来

**已知问题**

- 用原版资源包时，活塞头的杆跨过区段边界会短 1/4 格

## v23 · 比较器、侦测器和压力板

文章：[docs/articles/v23-比较器、侦测器和压力板.md](docs/articles/v23-比较器、侦测器和压力板.md) · 日志：[docs/notes/v23-notes.md](docs/notes/v23-notes.md)

**新增**

- 比较器：比较、减法两种模式，能读箱子、熔炉、漏斗、蛋糕、炼药锅、堆肥桶……有多满，隔着一个方块也行；配上漏斗能搭物品分类机
- 侦测器、压力板（石头、木头、测重）、标靶、阳光探测器；陷阱箱打开时发信号；木按钮能被箭按住；中继器能锁定；红石线右键在十字和一个点之间换
- 火把、红石线、中继器、压力板、铁轨、拉杆、按钮没了支撑会掉下来；放不住的地方也不让放
- 和原版服务端对照：150 个电路每一 tick 每一格相同（含分类机、各种时钟），27866 个状态的信号、导电、支撑相同
- mod：方块的 `redstone`、`comparator`，`mc.onSignal`，`mc.world.getSignal`；示例 mod 的红宝石块会发 7
- 没有资源包时，比较器、压力板、蛋糕、侦测器、标靶、红石灯有了自己的样子，红石线按强弱分四档，小零件的图标不再是一个方块

**修正**

- 中继器会漏掉比延迟短的脉冲（v9.1 起）
- 火把快速闪烁 8 次会烧坏，以前不会
- 29 种方块能不能传红石信号写错了：萤石、海晶灯、TNT 等不能，灵魂沙、泥巴、粘液块等能

**已知问题**

- 活塞还是一瞬间推完，粘液块带不动旁边的方块，所以飞行器飞不起来
- 绊线、幽匿感测器、讲台、探测铁轨还没有东西会触发

## v22 · 沙子、发射器和漏斗

文章：[docs/articles/v22-沙子、发射器和漏斗.md](docs/articles/v22-沙子、发射器和漏斗.md) · 日志：[docs/notes/v22-notes.md](docs/notes/v22-notes.md)

**新增**

- 沙子、红沙、沙砾、混凝土粉末、铁砧、龙蛋会往下掉（`src/terrain/falling.ts`、`src/entity/fallingBlock.ts`）：落在火把、台阶上会碎成掉落物；粉末碰到水变硬；铁砧砸人，自己也会裂
- 发射器、投掷器（`src/items/dispenser.ts`）：射箭、雪球、鸡蛋、附魔之瓶、火焰弹，点 TNT，倒水舀水，点火，撒骨粉，剪羊毛，给人穿盔甲，放刷怪蛋；投掷器往前面的容器里塞
- 漏斗（`src/items/hopper.ts`）：从上面拿、往前推、吸掉落物，红石信号能锁住；熔炉从上放原料、从旁放燃料、从下取产物；大箱子按两半合起来算
- 火焰弹会飞、会点火、会点着 TNT 和营火；刷怪蛋能用了（已经做了的 8 种生物）
- 和原版服务端对照：27866 个状态、122 次掉落、338 次发射、24 次火焰弹、21 种漏斗摆法，结果相同
- mod：方块的 `falling`，`dispense` 事件，`mc.world.fall / getItems / setItem / insertItem`
- 没有资源包时，漏斗、铁砧、火把、拉杆、按钮、红石线、中继器不再是两片大叉；熔炉、发射器有了正面，16 种混凝土和粉末有了颜色

**修正**

- 导入原版存档时读进漏斗、发射器、投掷器里的东西
- 开着箱子的界面时，里面的东西被别的机器搬动，画面会跟着变

**已知问题**

- 发射器里的药水、烟花、船、矿车现在只是吐在地上；比较器还没有功能
- 一串漏斗谁先轮到看放下的顺序（原版看区块加载的顺序），快慢可能差一拍

## v21 · 桶、TNT 和钓鱼

文章：[docs/articles/v21-桶、TNT和钓鱼.md](docs/articles/v21-桶、TNT和钓鱼.md) · 日志：[docs/notes/v21-notes.md](docs/notes/v21-notes.md)

**新增**

- 水桶、岩浆桶、细雪桶（`src/items/bucket.ts`）：倒、舀、让台阶和栅栏这些含水、冲掉火把和花草、炼药锅装满舀空、玻璃瓶舀水；下界倒水会蒸发。每种方块每个状态倒水、倒岩浆、舀的结果和原版服务端相同
- TNT（`src/entity/tnt.ts`）：打火石、火焰弹、红石、火、着火的箭都能点；4 秒后炸，会掉会滚会被水冲；炸到别的 TNT 一个接一个响；炸掉的方块全都掉东西
- 钓鱼（`src/entity/fishing.ts`）：甩竿、等鱼、气泡、咬钩、收线，开阔水面才有宝藏，下雨更快；海之眷顾、饵钓起作用；能钩住生物和掉落物拽过来
- 水会冲着掉落物走，挨着的同样掉落物会合成一堆
- 点着的 TNT、掉落物、浮标的每一 tick，8500 次钓鱼的结果（含磨损和附魔），和原版服务端同一个种子完全相同
- `/summon tnt`、`/gamerule tntExplosionDropDecay`；脚本 mod 的 `fish` 事件、`mc.world.explode`，`mc.world.summon` 能放 TNT；钓鱼的战利品表能用数据包或 mod 换掉
- 没有资源包时，桶、鱼竿、鱼、瓶子、骨头、皮革等 24 种物品有了图标，TNT 有自己的纹理

**修正**

- 掉落物、生物、箭、经验球画得偏暗（v10 起）：贴图被多转了一次颜色空间
- 掉落物、经验球在灵魂沙上方差一点就该减速，以前没有
- 流体能不能冲掉一个方块改按原版写明的名单：杜鹃花丛、蜘蛛网、末地烛会被冲掉，压力板、旗帜、告示牌不会
- 没有战利品表时，高草、大型蕨被冲掉会掉种子，不再掉它自己

**已知问题**

- 没有鱼这种生物，所以没有鱼桶；活珊瑚舀走水以后马上变成死珊瑚（原版要等几秒），海泡菜里的水舀不出来
- 点着的 TNT 和浮标不存档；发射器还没做，不能用它倒水、放 TNT（v22 做了）

## v20 · 天气

文章：[docs/articles/v20-天气.md](docs/articles/v20-天气.md) · 日志：[docs/notes/v20-notes.md](docs/notes/v20-notes.md)

**新增**

- 天气循环（`src/weather/cycle.ts`）：下雨、打雷两个开关各自倒计时，程度 5 秒渐变；12 组共 200 多万 tick 和原版服务端相同
- 雨和雪（`src/weather/precipitation.ts`）：按群系和高度的温度分；积雪、结冰、炼药锅接雨雪，耕地淋雨变湿
- 闪电（`src/weather/lightning.ts`）：劈避雷针、生物或地面，伤害、点火、铜去氧化；避雷针发 8 tick 红石信号；闪电苦力怕（爆炸半径 6，炸死的怪物掉头）
- 火会变老、蔓延、烧掉方块、被雨浇灭（`src/terrain/fire.ts`）；打火石、火焰弹能点火、点营火和蜡烛、点苦力怕。掉进火里、岩浆里的物品会烧掉
- 天气的影响：雷暴时白天能睡觉（醒来天晴）、露天刷怪，下雨时僵尸骷髅晒不着，着火的人、动物、箭会被浇灭
- 画面：雨雪、水花、闪电、云，天空和雾变暗
- 火、降水、闪电、耕地 2495 次和原版同一个种子逐格相同
- `/weather`、`/summon`，`/gamerule` 的 `doWeatherCycle`、`doDaylightCycle`、`doFireTick`、`snowAccumulationHeight`；脚本 mod 的 `mc.world.weather / setWeather / isRainingAt / strikeLightning / summon` 和 `weather`、`lightning` 事件
- 导入原版存档时读进天气和这几条游戏规则。没有资源包时，铜的四级氧化和避雷针有自己的纹理

**已知问题**

- 没有声音；被雷劈的猪、村民不会变成别的生物，没有骷髅马陷阱
- TNT 被火烧到只是没了，不会爆炸

## v19 · 附魔

文章：[docs/articles/v19-附魔.md](docs/articles/v19-附魔.md) · 日志：[docs/notes/v19-notes.md](docs/notes/v19-notes.md)

**新增**

- 附魔台（`src/items/enchant.ts`）：书架、青金石、三个选项；717 组（书架摆法 × 物品 × 种子）和原版服务端结果相同
- 铁砧（`src/items/anvil.ts`）：修理、合并、附魔书、改名字、越修越贵、“过于昂贵”、用旧；300 组和原版相同。砂轮：去附魔、还经验
- 附魔按原版的数据格式解释，不一种一种写死：起作用的 28 种（锋利、亡灵杀手、节肢杀手、击退、火焰附加、抢夺、横扫之刃、效率、精准采集、时运、耐久、经验修补、力量、冲击、火矢、无限、五种保护、荆棘、水下呼吸、水下速掘、深海探索者、迅捷潜行、绑定诅咒、消失诅咒……），伤害、减伤、属性和原版对照
- mod 能加附魔：`data/<命名空间>/enchantment/*.json`，和原版数据包同一个格式；示例 mod 的「洞察」
- 剑的横扫攻击（v11 没做）
- `/enchant` 命令；脚本 mod 的 `mc.player.enchantHeld`，事件里的物品带 `enchantments`、`name`
- 物品说明（附魔、耐久、诅咒标红）、附魔的紫光；没有资源包时工具、盔甲、书、锭、宝石有像素图标，附魔台和书架有自己的纹理
- 导入原版存档时箱子里的东西带着附魔、名字、修理费

**已知问题**

- 弩、三叉戟、重锤、钓鱼竿的附魔能附上，但这些东西本身还没做；灵魂疾行、冰霜行者的走路效果没做
- 着火的箭看不出在烧；没有村民和战利品箱，经验修补这类宝藏附魔只能用 `/enchant`

## v18 · 动物繁殖和经验

文章：[docs/articles/v18-动物繁殖和经验.md](docs/articles/v18-动物繁殖和经验.md) · 日志：[docs/notes/v18-notes.md](docs/notes/v18-notes.md)

**新增**

- 经验：等级、经验条、死亡界面的分数（`src/player/xp.ts`）；经验球的飞行、合并、被玩家吸过去（`src/entity/orb.ts`），8 条轨迹 720 tick 和原版服务端逐 tick 一致
- 经验从哪来：挖矿、打死动物和怪物、从熔炉拿走烧好的东西、动物生宝宝、附魔之瓶；死了掉 等级 × 7（最多 100）
- 动物繁殖：喂爱吃的 → 冒心 → 走到一起 → 生幼崽，爸妈冷却 5 分钟；喂幼崽长得更快；小羊的颜色按染料配方混（256 种搭配和原版一致）
- 扔鸡蛋（1/8 的概率出小鸡）、雪球、附魔之瓶（`src/entity/thrown.ts`），轨迹和原版一致
- `/xp` 命令；脚本 mod 的 `mc.player.level / totalXp / giveXp / giveLevels`、`mc.world.dropXp`；mod 方块的 `experience`
- 导入原版存档时读进经验等级

**修正**

- 没有原版战利品表时（公开版），矿石掉矿物、石头掉圆石、草方块掉泥土……，以前都掉自己
- 还没点亮的区块、导入的原版存档里，召唤出来的、晚上刷的、走进来的生物没有存档，重新加载就没了（v11 起）
- 测试「挨打以后乱跑」用的是真随机，大约 1/7 的概率失败（会让部署莫名停下），改成固定种子

**已知问题**

- 经验还没地方花（附魔台、铁砧没做）；经验球、扔出去的东西不存档；没有刷怪蛋
- 流水冲不走经验球

## v17 · 种地和随机刻

文章：[docs/articles/v17-种地和随机刻.md](docs/articles/v17-种地和随机刻.md) · 日志：[docs/notes/v17-notes.md](docs/notes/v17-notes.md)

**新增**

- 随机刻的行为（`src/terrain/growth.ts`）：小麦、胡萝卜、马铃薯、甜菜根、西瓜和南瓜的茎、下界疣、甜浆果丛、可可果、甘蔗、仙人掌、树苗、耕地、草方块和菌丝、树叶腐烂、冰和雪层融化；1661 次和原版服务端同一个种子逐格相同
- 树苗长成树（`src/terrain/saplings.ts`）：8 种树苗，2×2 的大树，附近有花时可能带蜂巢；612 棵和原版逐格相同
- 锄头（草方块、泥土、土径、砂土、缠根泥土）、骨粉（作物、茎、树苗、甜浆果、可可果）、右键摘甜浆果、踩坏耕地
- 植物要待得住（`src/terrain/plants.ts`）：放的时候检查，旁边变了待不住就掉下来
- 没有原版战利品表时，庄稼、树叶、草、瓜按原版的数量掉东西；没有资源包时，庄稼、耕地、树苗有程序画的纹理

**修正**

- 水会冲掉耕地、台阶、楼梯、栅栏等不完整的方块（v3 起）；水冲掉花草、庄稼时掉东西
- 树底下换成的泥土没算进“原木”，大云杉的灰化土圈、丛林树的藤蔓、矮树的蜂巢位置和原版有偏差（v5 起）
- 玩家放的树叶是 persistent，不会腐烂
- v11 起 GitHub 部署一直失败：`src/entity/render.ts` 有两个类型错误，`npm run build:public` 停在类型检查，v11 到 v16 的演示页都没发布出来

**已知问题**

- 草方块撒骨粉、蘑菇、竹子、海带、藤蔓、红树胎生苗、铜生锈等还没做；没有下雨
- 火把、梯子靠着的方块被挖掉还不会掉

## v16 · 脚本 mod

文章：[docs/articles/v16-脚本mod.md](docs/articles/v16-脚本mod.md) · 日志：[docs/notes/v16-notes.md](docs/notes/v16-notes.md) · 写 mod：[mods/README.md](mods/README.md)

**新增**

- 脚本 mod：`mod.json` 的 `script` 指向一个 `.js` 文件，游戏加载好以后在主线程里运行，拿到一个 `mc` 对象（`src/mod/script.ts`）
- 事件：`useBlock`（右键方块）、`placeBlock`、`breakBlock`、`useItem`（右键用物品）、`eat`（吃完）、`attack`（打生物，能改伤害）、`tick`、`chat`；能 `cancel()` 的在原版动作之前发
- 随机刻（`src/terrain/randomTick.ts`）：原版的挑格子公式和范围（区块中心离玩家 128 格以内），`mc.onRandomTick(方块, …)`；原版方块自己的随机刻行为还没做
- 读写世界和玩家：`mc.world.getBlock / setBlock / dropItem / time / randomTickSpeed`，`mc.player` 的位置、生命值、饥饿、手上的东西、`give / heal / consumeHeld / teleport / message / actionBar`
- 聊天栏：T 打开、/ 打开命令，上下键翻历史；内置 `/help`、`/give`、`/tp`（~ 相对坐标）、`/time`、`/gamerule randomTickSpeed`；mod 用 `mc.command` 加命令（重名时用 `/<mod>:<名字>`）
- 示例 mod「魔法花园」（`mods/garden`）：种魔豆、随机刻长大、挖豆丛自动补种、魔杖（催熟、回血、打生物）、吃面包吃出魔豆、`/garden`、`/grow`
- 装带脚本的 mod 前弹出提示；Mod 列表里标“带脚本”，脚本出错显示在列表里

**已知问题**

- 脚本和游戏在同一个线程里，死循环会让游戏卡住（用地址栏 `?mods=` 不加载 mod，再到菜单里关掉）
- 脚本不能加新的生物、新的方块形状，不能改原版方块的行为以外的东西（比如不能改 UI、不能加界面）
- 原版方块的随机刻（作物、草蔓延、树叶腐烂）还没做，只有 mod 登记的方块会随机刻

## v15 · 在游戏里加载 mod

文章：[docs/articles/v15-在游戏里加载mod.md](docs/articles/v15-在游戏里加载mod.md) · 日志：[docs/notes/v15-notes.md](docs/notes/v15-notes.md) · 写 mod：[mods/README.md](mods/README.md)

**新增**

- 在游戏里装 mod：菜单“Mod”里选 `.zip`（可以多选，`.jar` 也行）或一个文件夹；装好的存在浏览器的 IndexedDB 里，重新加载页面后生效
- 读 ZIP（`src/mod/zip.ts`）、读 PNG（`src/mod/png.ts`）：自己写的，解压用浏览器和 Node 自带的 `DecompressionStream`，不引库
- PNG 纹理：`assets/<ns>/textures/block|item/<名字>.png` → 纹理 `<ns>:<名字>`；16×16、动画纹理取第一帧、更大的正方形缩小；有透明的按镂空画
- 原版数据包：有 `pack.mcmeta`、没有 `mod.json` 的包当成只有数据的 mod（配方、战利品表、标签、世界生成）
- 开关、删除；装的 mod 和自带的同 id 时用装的（能替换自带的）；地址栏 `?mods=` 照旧
- 坏 mod 不让游戏打不开：装的时候检查；启动时检查不过的跳过（菜单里写原因）；游戏本体加载失败时显示错误和“关掉所有 mod 并重新加载”按钮；地形 Worker 加载失败时报错而不是一直等

**修正**

- 纹理层号超过 255 时回绕成别的纹理（`FACE_TEXTURES` 是 `Uint8Array`，改成 `Uint16Array`）：自带纹理 251 张，再装几个 mod 就会超
- mod 方块用了不存在的纹理、纹理的底图不存在：原来画成第 0 张纹理或者画的时候才报错，现在启动时报错并说清楚是哪个
- 菜单比屏幕高时下面的部分点不到：菜单面板可以滚动

**已知问题**

- 装 / 删 / 开关 mod 要重新加载页面
- mod 还不能写代码（v16 的脚本 mod）、不能带方块模型；数据包里我们没实现的部分（函数、进度……）不起作用
- zip 里的文件名按 UTF-8 读，老工具打的 GBK 中文文件名会乱码

## v14 · 注册表和 mod

文章：[docs/articles/v14-注册表和mod.md](docs/articles/v14-注册表和mod.md) · 日志：[docs/notes/v14-notes.md](docs/notes/v14-notes.md) · 写 mod：[mods/README.md](mods/README.md)

**新增**

- mod（`src/mod/`）：`mods/<id>/` 下的一个文件夹，`mod.json` 声明方块、物品、像素画纹理，`data/` 下放原版格式的配方、战利品表、方块标签、世界生成；
  地址栏 `?mods=` 选择加载哪些
- 两步启动：`main.ts` 先读 mod、再加载游戏本体（`game.ts`，原来的 main.ts）；地形 Worker 也先收到 mod 列表再加载（`worker/generate.ts` → `worker.ts`）。
  原版先注册，mod 接在后面：方块、状态、碰撞箱、破坏时间、要工具、光照、爆炸抗性、纹理、物品、名字、标签、工具、配方、烧炼、战利品表全部走同一套表
- 像素画纹理：16 × 16 字符 + 调色板，可以画在自带的程序纹理上（红宝石矿石 = 石头 + 红点）；有透明像素的按镂空画
- 群系修改器（`worldgen/biome_modifier/`，`worldgen/feature/biomeModifier.ts`）：把 mod 的地物加进已有群系某个阶段的最后。
  **原版地物位置不变**：子进程带 / 不带 mod 生成同样的区块逐格比较（`tests/mods.test.ts`）
- 示例 mod「红宝石」（`mods/rubies/`）：红宝石矿石、深层红宝石矿石（主世界地下生成，要铁镐）、红宝石块、红宝石灯（亮度 15）、红宝石；
  合成、熔炉、高炉配方；矿石掉红宝石
- 菜单“Mod”：加载了哪些 mod、注册了什么；创造模式点物品拿一组
- `mods/README.md`：写 mod 的说明

**修正**

- 物品 ↔ 方块、物品名、图标、战利品表的名字按命名空间处理（原来默认都是 `minecraft:`）

**已知问题**

- mod 只能写数据，不能写代码（自定义行为是 v16）；要放进仓库再构建（游戏里加载 zip 是 v15）
- 有资源包时 mod 方块也用像素画；mod 还不能带 PNG 和方块模型；mod 的薄片方块只能用原版有的高度的碰撞箱
- 群系修改器只有 add_features；群系标签只认 is_overworld / is_nether / is_end

## v13 · 床、睡觉和梯子

文章：[docs/articles/v13-床、睡觉和梯子.md](docs/articles/v13-床、睡觉和梯子.md) · 日志：[docs/notes/v13-notes.md](docs/notes/v13-notes.md)

**新增**

- 床（`src/player/bed.ts`，规则和原版字节码对过）：右键睡觉；检查顺序：维度 → 距离（3 / 2 / 3）→ 上面被挡住 → 设重生点 → 白天 → 附近的怪物（±8 / ±5 / ±8，创造模式不管）；
  白天右键也能设重生点；床被占用、太远、被挡住、白天、有怪物各有提示（快捷栏上方）
- 睡觉：躺在床上（姿势 0.2 × 0.2，镜头朝床脚），屏幕 5 秒慢慢变暗；睡满 100 tick 跳到第二天早上（`(t + 24000) - (t + 24000) % 24000`）；
  天亮、床没了、受伤会醒；“离开床”按钮 / Esc
- 起床站在哪（`findStandUpPosition` + `DismountHelper`）：绕床 10 格 + 床上 2 格，先找安全的、上下铺先上后下；脸朝床（原版的 `Mth.atan2`）。
  **和原版服务端对照一致**（12 种场景，村民起床的位置和朝向，`tests/fixtures/bed13.json`）
- 重生点：死了在床边重生；床没了 / 被挡住 →“你的床或已充能的重生锚不存在或已被阻挡”，回世界出生点；重生点随存档保存
- 下界、末地里的床：爆炸（威力 5，带火，“玩家被[刻意的游戏设计]杀死了”）；`Control.explode` 支持没有来源的爆炸、换伤害类型、点火
- 梯子、藤蔓、垂泪藤、缠怨藤、脚手架（`#climbable`）和梯子上方同朝向打开的活板门：水平 ±0.15、往下最快 0.15、潜行不滑、撞墙或跳就往上 0.2、
  不算摔落；摔死时“玩家从梯子上摔了下来”。**和原版服务端逐 tick 对照一致**（5 个场景 × 40 tick，`tests/fixtures/climb13.json`）
- 画法（没有资源包时）：床是床垫 + 腿、枕头朝床头（原来画成了白色的叉）；梯子是贴墙的一片镂空纹理（原来也是叉）
- 界面：快捷栏上方的提示、左下角的系统消息（已设置重生点）
- `tools/vanilla/make-climb-fixture.py`、`make-bed-fixture.py`；`gen-tags.py` 多导出 `climbable`、`invalid_spawn_inside`、`fire`

**修正**

- 撞墙分成 `horizontalCollision` 和 `minorHorizontalCollision`（原版就是两个字段）：以前方向偏得很少就不算撞墙，正对着梯子爬不上去；
  现在只有疾跑停不停看 minor

**已知问题**

- 没有村民（原版会把占着床的村民踢起来）、没有天气（雷暴时也能睡）、没有幻翼、重生锚、`/spawnpoint`
- 睡着时存档，下次进游戏直接起床（原版会接着睡）
- 床在程序纹理里都是红色的；有资源包时床也还是程序画的

## v12 · 盔甲和弓

文章：[docs/articles/v12-盔甲和弓.md](docs/articles/v12-盔甲和弓.md) · 日志：[docs/notes/v12-notes.md](docs/notes/v12-notes.md)

**新增**

- 盔甲（`src/items/armor.ts`）：34 种能穿的东西（`gen-items.py` → `armor.json`，来自数据报告的 equippable / attribute_modifiers / damage_resistant 组件），
  四件加起来的护甲值、韧性、击退抗性
- 减伤（原版 `CombatRules`）加上韧性：**和原版服务端对照一致**（19 种 盔甲 × 伤害类型 × 伤害，float 相等，`tests/fixtures/armor12.json`）
- 盔甲掉耐久：每件 max(1, floor(伤害 / 4))，下界合金不怕火、鞘翅不掉（和原版字节码对过：只有玩家的盔甲会掉，`Player` 重写了 `hurtArmor`）
- 背包的盔甲格（头、胸、腿、脚）：只放对的部位、一格一件；Shift 点直接穿上 / 脱下；拿着盔甲右键穿上（和身上的交换）
- HUD：心上面一排护甲图标；击退抗性（下界合金）
- 弓（`src/items/bow.ts`）：按住右键拉、松开射；力度 (f² + 2f) / 3，拉不到 3 tick 不射；拉满是暴击箭（6~10 点）；视野变窄 15%；
  生存模式用箭、弓掉耐久，射出去的箭能走过去捡回来；创造模式不用箭；玩家射死的生物算“被玩家打死”
- 存档：背包 40 格（后 4 格是盔甲，旧存档也能读）；死了盔甲一起撒出来
- `tools/vanilla/make-armor-fixture.py`

**已知问题**

- 没有附魔、皮革染色、纹饰、铁砧修复；没有盾牌、弩、三叉戟；光灵箭、药箭不认
- 没有第一人称手上的物品（拉弓只看得到视野变化和进度条）；看不到自己穿的盔甲；怪物不穿盔甲
- 鞘翅能穿不能飞；戴南瓜没有遮挡视野

## v11.1 · 怪物

文章：[docs/articles/v11.1-怪物.md](docs/articles/v11.1-怪物.md) · 日志：[docs/notes/v11.1-notes.md](docs/notes/v11.1-notes.md)

**新增**

- 僵尸、骷髅、苦力怕、蜘蛛（`src/entity/monster.ts`，继承 v11 的 `Mob`）：
  - 找目标：每 2 tick 1/5 的概率，跟踪距离以内（僵尸 35、其他 16，潜行 × 0.8）、看得见的生存模式玩家；被打了直接还手；60 tick 看不见就跟丢
  - 僵尸：追过来近战（3 点、冷却 20 tick、击退 0.4），护甲 2，5% 小僵尸（一群全是）；骷髅：站住绕着走、拉弓 20 tick 射一箭（困难 20 tick 一箭，否则 40）；
    苦力怕：3 格内膨胀 30 tick 爆炸，人跑开（7 格外 / 看不见）就缩回去；蜘蛛：亮处不主动打人，2~4 格扑过去，撞墙往上爬
  - 白天晒太阳着火（僵尸、骷髅；树荫、屋檐下不会），没目标的骷髅着火时找阴凉地方
- 晚上刷怪、离远了消失（`entity/natural.ts`，原版 `NaturalSpawner.spawnForChunk` / `Mob.checkDespawn`）：上限 70 × 区块数 / 289，
  离玩家 24~128 格，够暗才刷（`isDarkEnoughToSpawn`，和原版字节码对过），群系的怪物表（Worker 按 4×4×4 小格算好）
- 天黑程度（服务端 `Level.skyDarken`）：用原版查表的 cos，“晚上”= 12542..23459（和原版能睡觉的时间一致）
- 箭（`entity/arrow.ts`）：**和原版服务端逐 tick 对照一致**（5 支箭 × 40 tick 的位置：空中、进水、射中生物、斜着撞墙、往下射），射中的伤害一致
- 爆炸（`entity/explosion.ts`，原版 `ServerExplosion`）：1352 条射线炸方块（按爆炸抗性），伤害和击退，掉落物 1/半径 的概率留下，地上的物品会被炸没；
  **对生物的伤害和原版服务端一致**（12 只生物，空地、隔着石墙、台阶、栅栏、玻璃，float 相等）
- 线段和方块求交（`entity/clip.ts`，原版 `BlockGetter.clip` + `AABB.clip`）：视线、箭、爆炸的遮挡都用它
- 伤害：护甲（`CombatRules`）、怪物打玩家随难度变（简单 min(x/2+1, x)、困难 ×1.5、和平 0）、死亡信息“被僵尸杀死了 / 被骷髅射杀 / 被苦力怕炸死了”
- 蜘蛛爬墙：`Player.climbing`（原版 `handleOnClimbable`），以后梯子也用它
- 原版数据：怪物的大小、属性（攻击力、护甲、跟踪距离），箭的大小（`gen-entities.py`）；全部方块的爆炸抗性（`BlockDump.java` → `blockShapes.json` 的 `resistance`）；
  伤害类型是否随难度变（`gen-vitals.py`）
- 模型和贴图：僵尸 / 骷髅（人形，左手左脚镜像，新增 `Cube.mirror`）、苦力怕、蜘蛛（8 条腿、眼睛不受光照的一层），骷髅手里的弓；
  受伤发红 / 苦力怕膨胀发白（原版 OverlayTexture，在着色器里混色）；箭（`ArrowRenderer`）；爆炸的烟
- 怪物的战利品表：被玩家打死才有的稀有掉落（`killed_by_player`、`random_chance_with_enchanted_bonus`）；被炸掉的方块（`survives_explosion`、`explosion_decay`）
- F3：生物 / 怪物 / 箭的数量、天黑程度；`extract-assets.py` 多拷怪物和箭的贴图
- `tools/vanilla/make-explosion-fixture.py`：原版服务端炸 TNT、射箭，记下伤害和每 tick 的位置（`tests/fixtures/explosion11.1.json`）

**修正**

- 动物被箭射、被炸也会乱跑（v11 只有被玩家打才跑）；无敌时间里补的伤害差值不再击退

**已知问题**

- 只有四种怪物：刷怪表抽到别的（史莱姆、末影人、女巫、尸壳……）这一群就不刷，比原版少一些
- 怪物之间不打架；不捡东西、不穿盔甲；僵尸不叫增援、不破门；没有刷怪笼
- 区域难度不随世界时间、月相变高；弓不能给玩家用；爆炸没有声音；还没有 TNT

## v11 · 动物

文章：[docs/articles/v11-动物.md](docs/articles/v11-动物.md) · 日志：[docs/notes/v11-notes.md](docs/notes/v11-notes.md)

**新增**

- 猪、牛、羊（16 种颜色）、鸡（`src/entity/`）：身体和受伤用 v10.4 的 `livingTick` / `Vitals`（摔落、溺水、着火都照样），鸡慢慢飘落、摔不伤
- 区块生成时放动物（`entity/spawn.ts`，原版 `NaturalSpawner.spawnMobsForChunkGeneration`）：Worker 算光照时顺便算；
  **和原版服务端生成的世界逐只对照**——21 个区域、336 个区块、63 只动物的种类、位置、朝向全部一致（`tests/spawn.test.ts`）。
  没做的动物（马、兔子、狐狸……）也照样算（它们消耗随机数），只是不放出来
- 原版数据（`tools/vanilla/gen-entities.py` → `entity/entities.json`）：19 种动物的大小、放置类型、高度图、生成规则（读 EntityType、SpawnPlacements 的字节码），
  四种动物的属性（服务端里召唤出来问）、爱吃的东西（物品标签）、32 种武器 / 工具的攻击力和攻击速度
- AI（`entity/mob.ts`）：在水里往上游、挨打 / 着火乱跑、跟着拿食物的玩家、小的跟着大的、羊吃草（毛长回来）、闲逛、看玩家；简化的 A* 寻路（`entity/path.ts`）
- 打（`entity/combat.ts`，原版 Player.attack）：攻击冷却（准星下的小条）、连点只有两成伤害、跳劈暴击 ×1.5、疾跑一击多一级击退、0.1 消耗度、
  剑掉 1 点耐久其他工具 2 点；挨打有击退、10 tick 无敌时间
- 掉东西：生物战利品表（着火掉熟肉、羊按颜色掉毛、剪过的不掉毛），没有表时用最简单的表代替；剪刀剪羊毛（`shearing/sheep` 表，1~3 块）、桶挤牛奶、
  牛奶桶按住右键喝（清除所有效果）
- 模型和贴图（`entity/models.ts`、`textures.ts`、`render.ts`）：照原版的部件和盒子 UV，有原版贴图（资源包 `textures/entity/`）就用，没有就程序画；
  走路摆腿、转头、羊吃草低头、鸡扑翅膀、受伤发红、死了倒下、小动物
- 存档：每个区块的动物存在 `ChunkEdits.entities`；区块卸载时动物存起来，回来时放回去
- F3 多一行（动物数量、准星对着的动物）；`tools/vanilla/extract-assets.py` 多拷动物贴图和生物 / 剪羊毛的战利品表

**修正**

- 战利品表 `uniform` 的整数：原版是 [round(min), round(max)] 里等概率取，v10 用 floor 几乎抽不到最大值

**已知问题**

- 没有怪物、运行时补刷、繁殖、拴绳、骑乘；生物之间不推挤
- 寻路是简化的；AI 和原版只是行为像（本来就随机）
- 导入的原版存档里的动物（`entities/*.mca`）还没读

## v10.4 · 生命值和饥饿

文章：[docs/articles/v10.4-生命值和饥饿.md](docs/articles/v10.4-生命值和饥饿.md) · 日志：[docs/notes/v10.4-notes.md](docs/notes/v10.4-notes.md)

**新增**

- 生命值（`player/vitals.ts`）：受伤照原版 `hurtServer`（创造模式只怕掉出世界、抗火、无敌时间只吃差值、抗性提升、先扣金心），
  死亡掉落背包，重生回出生点；生命值、伤害吸收、饥饿值、饱和度、消耗度都是 float，和原版逐位一样
- 伤害来源（`player/living.ts`，顺序照原版 `LivingEntity.tick`）：摔落（干草块 / 蜂蜜块 ×0.2、床减半、黏液块不摔、石笋 +2 ×2、落水不摔）、
  溺水（氧气 300，眼高减 1/9 比液面）、岩浆（点着 15 秒、4 点）、着火、火 / 灵魂火 / 营火、窒息、仙人掌、岩浆块（潜行不烫）、
  甜浆果丛和蜘蛛网（减速、清零摔落距离）、掉出世界
- 饥饿（`FoodData`）：消耗度攒过 4 扣饱和度、再扣饥饿值；满 20 时快速回血、≥ 18 时每 80 tick 回血；饿肚子按难度停在 10 / 1 / 0；
  饥饿值 ≤ 6 不能疾跑；疾跑、跳、游泳、挖方块、受伤、回血都加消耗度
- 吃东西：按住右键（右键先用方块，没做事才吃），40 种食物，吃的时候走得慢；金苹果等的效果、腐肉的饥饿（80%）、蜂蜜瓶解毒、
  紫颂果随机传送、碗和玻璃瓶留下
- 药水效果：生命恢复、中毒、凋零、饥饿、饱和、伤害吸收、抗性提升、抗火、水下呼吸起作用；右上角显示剩余时间
- 难度：菜单里选，随存档保存
- 移动（`control/movement.ts`）：拆成 `beginTick` + `moveTick`；黏液块反弹、床弹 0.66；`onPosLegacy`（原版的“踩着的方块”）；被卡住的减速
- HUD（`ui/hud.ts`）：心（中毒 / 凋零变色、受伤闪、低血量抖、回血跳、金心）、饥饿值、氧气泡，自己画的像素图标；受伤镜头歪、着火屏幕火光、死亡界面；F3 多一行
- 存档：`PlayerSave.vitals`、`WorldMeta.difficulty`；导入原版存档时读 `level.dat` 里玩家的 `Health`、`foodLevel`、`Air`、`active_effects` 等和 `Difficulty`
- 数据（`tools/vanilla/gen-vitals.py` → `player/vitals.json`）：食物来自数据报告 `items.json`，伤害类型来自 jar 的数据，
  常数（饥饿的阈值和间隔、各动作的消耗度、效果的间隔和颜色）从字节码按位置读，对不上就报错
- 测试 `tests/vitals.test.ts`（35 个）：**和原版服务端逐 tick 对照**——`tools/vanilla/make-damage-fixture.py` 让原版里的猪摔、淹、烧、挤，
  21 个场景、1930 个 tick（`tests/fixtures/damage10.4.json`），我们的 `livingTick` 模拟一头猪逐 tick 比较，全部一致；
  另有饥饿、消耗度、吃东西、存档的测试

**已知问题**

- 没有护甲、附魔；反胃、迅捷、缓慢等效果只显示不起作用
- 没有床（重生总在世界出生点）、没有经验
- 没有声音，吃东西没有手的动画（准星下面一条进度条）
- 细雪、蜂蜜块、灵魂沙的减速和冰的滑度没做

## v10.3 · 熔炉和箱子

文章：[docs/articles/v10.3-熔炉和箱子.md](docs/articles/v10.3-熔炉和箱子.md) · 日志：[docs/notes/v10.3-notes.md](docs/notes/v10.3-notes.md)

**新增**

- 方块实体（`terrain/blockEntities.ts`、`items/containers.ts`）：箱子、陷阱箱、木桶（27 格），熔炉、高炉、烟熏炉（原料 / 燃料 / 产物 + 四个计时）。
  和 `Terrain.edits` 一样按区块存、不随区块卸载；方块换成别的就没了，同一种方块换状态保留
- 箱子：放法和拼大箱子照原版 `ChestBlock`（脸朝玩家；旁边朝向一样、还是单个的同种箱子 → 拼上；按着 Shift 放不拼；
  按着 Shift 点另一个箱子的侧面 → 强行和它拼）；挖掉一半另一半变回单个。上面压着能导电的方块打不开（大箱子两半都看）
- 界面：箱子 / 木桶 27 格，大箱子 54 格（上面 27 格是 type=right 的那一半）；熔炉的原料、燃料、产物格，火苗（剩下的燃料）和箭头（进度）。
  格子规则和 Shift + 点照原版 `ChestMenu` / `AbstractFurnaceMenu`（`moveItemStackTo`：先塞同种、再放一个空格；燃料格只收燃料和空桶；产物格只能拿）。
  方块没了、离开 8.5 格界面自动关上；木桶打开时 `open=true`
- 熔炉每 tick（`furnaceTick`）：原版 `AbstractFurnaceBlockEntity.serverTick` 逐行对应。点着 / 灭了时改方块状态 `lit`（发光、贴图跟着变）；
  高炉、烟熏炉燃料时间减半；岩浆桶烧完剩空桶；湿海绵 + 燃料格的空桶 → 水桶；灭了以后进度每 tick 退 2
- 挖掉箱子、熔炉：里面的东西撒出来（原版 `Containers.dropItemStack`：拆成每份 10..30 个），创造模式也撒
- 数据（`tools/vanilla/gen-smelting.py` → `items/smelting.json`）：烧炼配方 71、高炉 24、烟熏炉 9 个；燃料 266 种。
  燃料表在原版是代码，读 `FuelValues` 的字节码 + 启动原版读混淆字段的真名（`FieldNames.java`），不手抄
- 存档：`ChunkEdits.blockEntities`；导入原版存档时读区块的 `block_entities`（箱子、熔炉，1.21.4 的 `lit_time_remaining` 等，也认旧版的 `BurnTime`）
- 测试 `tests/containers.test.ts`（11 个）：箱子放法 / 拼接、大箱子顺序、Shift + 点、配方和燃料、存档、原版 NBT；
  **熔炉和原版服务端逐 tick 对照**：`tools/vanilla/make-furnace-fixture.py` 让原版服务端真的烧 9 个场景、记下 77 个检查点（`tests/fixtures/furnace10.3.json`），
  我们的 `furnaceTick` 走同样的 tick 逐项比较，全部一致

**已知问题**

- 生成的世界里地牢的箱子是空的（原版按战利品表在第一次打开时填，这一版没做）；原版存档里没打开过的战利品箱也读成空的
- 箱子、熔炉的样子：没有资源包时还是程序画的方块；箱子打开没有动画（原版用方块实体渲染器画）
- 没有经验（熔炉的经验记在配方里，没用上）、漏斗、营火、切石机、锻造台
- 熔炉的原料格放进去以后原版会记下“用过的配方”（给经验和配方书），没做

## v10.2.1 · 生成提速

文章：[docs/articles/v10.2.1-生成提速.md](docs/articles/v10.2.1-生成提速.md) · 日志：[docs/notes/v10.2.1-notes.md](docs/notes/v10.2.1-notes.md)

v10.2 让每个原型、装饰只算一次，这一版让单个原型、装饰本身变快。生成结果逐格不变。

- 含水层（`worldgen/aquifer/Aquifer.ts`）
  - 格子的含水层状态（水位、流体）跨区块共享：按（格子坐标，中心点在不在当前区块的 flat_cache 范围里）缓存在 Worldgen 上。
    以前每个区块自己从头算，相邻区块重叠的格子算好几遍；算一个格子要求 erosion、depth、floodedness 等好几个密度函数
  - 周围 12 个格子的含水层完全一样、又在水位以上时直接返回空气（天空、水位以上的洞穴）：这时原版的计算结果也一定是空气
  - 周围 12 个格子的下标按组记住，相邻方块不再重复查
- 查群系（`worldgen/biome/Climate.ts`）：`ParameterList.find` 按距离下界从近到远访问子盒子，栈复用不分配
- 数字（Node，种子 42，原版主世界，81 个区块，`npx tsx tools/bench-gen.ts 4 42 minecraft:overworld --tasks`）：
  总时间 45.4 → 35.3 秒；原型 90.9 → 65.7 ms，装饰 75.4 → 63.9 ms。和 v10.1（3 个 Worker，79.6 秒）比快 2.25 倍
- 测试 `tests/fast-paths.test.ts`：含水层提速开和不开，相邻 3×3 个区块逐格相同；`find` 和逐项比较在 2 万个点上结果相同
- `Worldgen.fastAquifer`：关掉含水层的两项提速（测试对照用）
- 文档：[v0–v10 回顾](docs/articles/v10-回顾：从噪声到生存模式.md)（做到了什么、整体结构、怎么验证和原版一致、性能的变化）；首页和 README 加了入口

## v10.2 · 整理与区块生成调度

文章：[docs/articles/v10.2-整理与区块生成调度.md](docs/articles/v10.2-整理与区块生成调度.md) · 日志：[docs/notes/v10.2-notes.md](docs/notes/v10.2-notes.md)

不加玩法，整理仓库和发布流程，并解决区块生成慢的问题。路线图里原来的 v10.2「熔炉和箱子」顺延为 v10.3。

**性能**

- 区块生成拆成 原型 / 装饰 / 组装 三种 Worker 任务（`terrain/worker/tasks.ts`），由主线程的调度器（`terrain/generator.ts`）按依赖排队、
  按离玩家的距离发给空闲的 Worker。原型和装饰算好后存在主线程，谁要用就发给谁，每样只算一次
- 以前每个 Worker 自己缓存自己的（每个最多 160 个原型），邻居区块的原型在好几个 Worker 里各算一遍。
  种子 42、81 个区块、3 个 Worker：原型 601 → 286 个，装饰 370 → 216 个，总 CPU 时间 79.6 → 45.4 秒（`npx tsx tools/bench-gen.ts 4 42 minecraft:overworld --workers=3` / `--tasks`）
- 浏览器里（3 个 Worker，2 核机器，视距 6）：出生点可玩 36 → 23 秒，177 个区块全部加载完约 160 → 90 秒
- 生成结果不变：`tests/generator.test.ts` 核对三段任务和 v10.1 的 `generateChunk` 逐格相同（主世界、下界、demo 地形），
  并且调度器发过去的依赖是全的（缺了就报错，不会悄悄补算）
- F3 多一行：算了多少个原型 / 装饰 / 组装，排队的任务数，中间结果占的内存
- `tools/bench-gen.ts`：区块生成和光照网格的耗时，可以按 v10.1（`--workers=N`）或 v10.2（`--tasks`）的方式算

**整理**

- `main` 快进到 v10.1：之前每一版都在新的功能分支上接着做，`main` 一直停在 v0。以后从 `main` 开分支，做完合回 `main` 再打 tag
- Pages 首页（`site/index.html`）：版本列表，每版有试玩、文章、代码三个链接；`pages-home.yml` 在 `main` 的 `site/` 变化时发布到根目录，不影响 `/vN/`
- 公开版 demo 的菜单里说明：地形是简化版、纹理是程序画的，原版效果要本地放数据运行
- README 的版本表按新到旧排，加上在线 demo 链接；`package.json` 的描述和 `vite.config.ts` 的注释更新为当前状态

**已知问题**

- 主线程保存玩家附近（视距 + 5 圈）的原型和装饰，视距 6 时实测约 80 MB（F3 里能看到）；原型还没压缩
- 原型本身（约 85 ms）和装饰（约 75 ms）的计算没有变快：查生物群系约占 18%，含水层约占 16%，留到以后

## v10.1 · 合成和工具

文章：[docs/articles/v10.1-合成和工具.md](docs/articles/v10.1-合成和工具.md) · 日志：[docs/notes/v10.1-notes.md](docs/notes/v10.1-notes.md)

**新增**

- 配方（`items/recipes.ts`）：原版 964 个工作台配方（有序 655、无序 277、换色 32），`tools/vanilla/gen-items.py` 从 jar 生成 `recipes.json`。
  有序配方裁掉空行空列后比较、支持左右镜像；无序配方用二分图匹配；换色配方（潜影盒、收纳袋染色）
- 合成格子（`items/crafting.ts`）：背包里 2×2，右键工作台打开 3×3；结果格的点击规则、Shift 连续合成、剩余物（牛奶桶 → 空桶）、
  关界面时退回背包
- 工具（`items/tools.ts`）：原版 1.21.4 的 `minecraft:tool` 组件（33 种工具，`tools.json`）：挖掘速度、对的工具才掉东西、
  耐久（`damage_per_block`，剑 2），耐久条；创造模式拿剑挖不动
- 战利品表的 `match_tool`：看手上的物品（剪刀剪树叶 / 草，紫水晶簇用镐）；附魔条件仍然不满足
- 背包：Shift + 点在物品栏和背包之间挪；带耐久的物品不和新的叠在一起（`sameItem`）
- F3：手上工具对准星方块的速度、耐久
- 测试：`tests/crafting.test.ts`（10 个）

**已知问题**

- 没有熔炉、切石机、锻造台，没有特殊配方（烟花、地图、旗帜、修理……）
- 没有配方书，合成格子不能按住拖动分配
- 没有附魔
- 背包、合成界面只能用鼠标，不能用数字键把物品换到物品栏

## v10 · 生存模式：挖掘、掉落、背包

文章：[docs/articles/v10-生存模式.md](docs/articles/v10-生存模式.md) · 日志：[docs/notes/v10-notes.md](docs/notes/v10-notes.md)

**新增**

- 游戏模式（菜单里选，随存档保存）：创造（和以前一样）/ 生存（不能飞、挖要时间、掉东西、放方块消耗背包里的）
- 物品（`src/items/`）：
  - `itemList.json`：原版 1385 种物品和最大堆叠数（`tools/vanilla/gen-items.py`，来自数据报告）
  - 物品 ↔ 方块：同名的直接对应，加上红石粉 → 红石线、小麦种子 → 小麦等例外；选方块时贴墙的火把 → 火把
  - 背包 36 格（0..8 物品栏）：原版 Inventory.add 的叠放顺序；背包界面（E）的左键拿起 / 放下 / 交换、右键拿一半 / 放一个
- 挖掘（`items/mining.ts`）：每 tick 进度 = 1 / 硬度 / (能掉东西 ? 30 : 100)，空中、水下各慢 5 倍；挖完一块等 5 tick；裂纹（原版 destroy_stage_0..9）
- 要不要对的工具（`requiresCorrectToolForDrops`）：`BlockDump` 认出方法导出到 `blockShapes.json` 的 `tool`；空手挖石头、矿石什么都不掉
- 战利品表（`items/loot.ts`）：池、rolls、条目（item / alternatives / group / sequence / empty）、条件（random_chance、table_bonus、
  block_state_property、survives_explosion、entity_properties、inverted、any_of、all_of；match_tool 一律不满足）、
  函数（set_count、limit_count、apply_bonus 的 binomial_with_bonus_count）。没有战利品表时掉方块自己
- 地上的物品（`items/entities.ts`）：原版 ItemEntity 的重力、摩擦、水里上浮、6000 tick 消失；方块掉的从中心附近弹出来（popResource），
  玩家扔的（Q / Ctrl+Q）沿视线飞出去；玩家碰到就捡（拾取延迟 10 / 40 tick）
- 物品图标（`ui/icons.ts`）：读资源包的 `items/*.json`（1.21.4 的物品模型定义）→ 方块模型画成斜 45° 的立方体，物品模型画成平面（含草色等染色）
- 存档：游戏模式、背包
- 工具：`extract-assets.py` 多拷物品的三个目录，并把战利品表拷进 `datapacks/vanilla/loot_table/blocks/`
- 测试：`tests/items.test.ts`（7 个）

**已知问题**

- 没有工具、合成（v10.1），所以生存模式只能空手：石头、矿石挖不出东西
- 地上的物品画成朝着镜头的图标（原版是会转的小方块 / 有厚度的薄片），离得近的同种物品不会合成一堆
- 没有生命值、饥饿、摔落伤害
- 地上的物品不存档

## v9.1 · 红石

文章：[docs/articles/v9.1-红石.md](docs/articles/v9.1-红石.md) · 日志：[docs/notes/v9.1-notes.md](docs/notes/v9.1-notes.md)

**新增**

- `terrain/redstone.ts`：
  - 信号：原版的 getSignal（弱）/ getDirectSignal（强）、导体转发强充能（Level.getSignal）、getBestNeighborSignal
  - 红石线：连接（none / side / up，单独一格是十字、一边连着延长成直线、沿方块侧面爬上爬下）、强度（周围的信号和相邻红石线减 1，
    计算时红石线不给自己“强充能”，原版的 shouldSignal）、给脚下和指着的方块强充能
  - 拉杆（右键扳）、按钮（右键按，石头 20 tick、木头 30 tick 弹起）、红石块
  - 红石火把：插着的方块有信号时 2 tick 后熄灭
  - 中继器：延迟 delay × 2 tick，输出 15，只往前；右键调延迟 1~4
  - 红石灯：通电马上亮，断电 4 tick 后灭
  - 门（上下两半任何一半有信号）、活板门、栅栏门：有信号就开
  - 活塞 / 粘性活塞：推最多 12 个方块（黑曜石、基岩、有方块实体的推不动，花草火把之类被推碎），收回时粘性活塞拉回一个方块；
    原版的“半连接”（活塞上面那格有信号也算）
  - 更新：一格变了，通知曼哈顿距离 2 以内的格子（neighborChanged）；火把、中继器、灯、按钮用计划刻
- `Terrain.updateBlock`：玩家改方块都走这里（写入 → 形状更新 → 红石）；`Terrain.redstone` 每个游戏 tick 推进
- 测试：`tests/redstone.test.ts`（8 个）

**已知问题**

- 没有比较器、侦测器、压力板、绊线、红石块以外的信号源（阳光探测器……）
- 活塞没有动画（瞬间完成），不推黏液块 / 蜂蜜块带动的一片；中继器不会被锁
- 火把不会烧坏（原版短时间内翻转太多次会熄掉）
- 计划刻不存档：刷新页面时正在倒计时的按钮会一直按着（再按一次就好）

## v9 · 放方块

文章：[docs/articles/v9-放方块.md](docs/articles/v9-放方块.md) · 日志：[docs/notes/v9-notes.md](docs/notes/v9-notes.md)

**新增**

- `terrain/placement.ts`：原版的 getStateForPlacement（放方块时的状态）和 updateShape（邻居变了自己跟着变）
  - 楼梯：朝玩家看的方向，点侧面上半 / 点底面是倒着的；和旁边的楼梯拼成内外拐角（原版 getStairsShape）
  - 台阶：上下半按点的位置；同种的台阶叠成双层。雪层点顶面加一层
  - 栅栏、墙、玻璃板 / 铁栏杆：按原版 connectsTo 连接（同类栅栏、坚固的面、栅栏门；树叶、南瓜等不连）；墙的 low / tall、中间的柱子
  - 门（两格，门轴按原版 getHinge）、床（脚和头）、两格高的花草：一起放、一起没；门的上下两半互相抄状态
  - 火把、告示牌、旗帜、头颅、珊瑚扇：点侧面放贴墙的、点顶面放立着的（告示牌等 16 个方向）；火把不能倒挂；梯子只能贴墙
  - 活板门、栅栏门、按钮 / 拉杆、有轴的方块、各种有朝向的方块（熔炉脸朝玩家、活塞 / 发射器朝视线反方向、侦测器、漏斗、铁砧、紫水晶芽……）
  - 放进水里的方块含水；草、水、雪层等能直接被替换（原版 replaceable 标签）；草方块被雪盖住变 snowy
- 方块更新：放下 / 挖掉以后通知 6 个邻居，变了的再往外传（`neighborUpdates`，最多 16 层）
- 右键“用”方块：木门、木活板门、栅栏门开关（按着 Shift 时直接放方块）；铁门、铁活板门要红石，右键没反应
- 挖掉含水的方块留下水
- 准星能选中含水的方块（海草、含水的楼梯……），原来会穿过去
- 原版数据：`blockShapes.json` 加每个状态的“坚固的面”（`BlockDump` 认出 isFaceSturdy）；`blockTags.json` 加栅栏、墙、楼梯、台阶、门、活板门、床等 12 个标签
- 测试：`tests/placement.test.ts`（11 个）

**已知问题**

- 红石线的连接和信号、箱子拼成大箱子、楼梯 / 墙的少数边角情况（墙的 tall 按“上面的方块底面是否完整”简化）
- 方块不会因为“站不住”掉下来（火把底下的方块挖掉，火把还在）

## v8.1 · 原版全部方块

文章：[docs/articles/v8.1-原版全部方块.md](docs/articles/v8.1-原版全部方块.md) · 日志：[docs/notes/v8.1-notes.md](docs/notes/v8.1-notes.md)

**新增**

- 原版 1.21.4 的全部 1095 种方块：手写的 234 种（编号不变）后面按原版注册顺序接上其余 875 种，一共 27816 个状态（调色板直接模式 12 → 15 位）
- `tools/vanilla/gen-blocks.py` + `BlockDump.java`（代替 `gen-states.py`、`gen-light.py`、`LightDump.java`）：
  - `blockList.json`：方块名；`stateDefs.json`：全部方块的属性、取值（数据报告）
  - `light/lightProps.json`：全部状态的光照
  - `blockShapes.json`：每个状态的碰撞箱（320 种形状）、破坏时间。jar 是混淆的，`BlockDump` 用反射按“已知方块的值”认出方法
    （碰撞箱：栅栏 1.5 高、一层雪是空的；破坏时间：基岩 -1、石头 1.5）
- 玩家的碰撞用原版的碰撞箱（`COLLISION`）：台阶、楼梯、栅栏、雪层、灵魂沙、箱子……；放方块时检查的也是这个方块自己的碰撞箱
- 鼠标中键选方块（原版 pick block）：把准星指着的方块放进当前这一格物品栏
- 染色：红石线按信号强度、南瓜梗 / 西瓜梗按生长阶段（原版 BlockColors）
- 没有资源包时，新方块的程序纹理按名字挑一张差不多的，形状按碰撞箱分成方块 / 薄片 / 十字
- 测试：`save.test.ts` 加一个（两次保存重叠时第二次不丢）；`states`、`models`、`save` 的测试按全部方块更新

**修复**

- 自动保存：上一次还没存完时又要保存，直接返回了上一次的 Promise —— 新的玩家位置和这期间改的方块都没存。刷新页面前正好赶上时会丢（v8）

**改动**

- `StateRegistry.blockOf` 改成 `Uint16Array`；按方块的表从 256 项改成按方块数
- 按状态的光照表改成原版的状态顺序（`states.vanillaIndex` 换算）
- 导入原版存档：1.21.4 的方块都认识了，代替品只用在更新版本才有的方块上
- 烘焙全部状态的模型约 0.8 秒，发给每个 Worker 的数据也大了（启动时多 1~2 秒）

**已知问题**

- 放方块只放默认状态：栅栏不会自动连上、楼梯不会拐弯、门只有下半（v9）
- 方块实体（箱子、告示牌、床、旗帜、头颅……）还是程序画的方块
- 选方块的物品栏图标用的是程序纹理

## v8 · 存档

文章：[docs/articles/v8-存档.md](docs/articles/v8-存档.md) · 日志：[docs/notes/v8-notes.md](docs/notes/v8-notes.md)

**新增**

- 存档（`src/save/`）：世界信息、玩家（位置、朝向、飞行）、时间、改过的方块存进浏览器的 IndexedDB（`store.ts`，三张表 worlds / chunks / files）。
  只存改动：区块 → (区块内下标 → 状态)，状态写成字符串的调色板（`minecraft:oak_log[axis=x]`），以后状态编号变了也能读
- 自动保存：每 10 秒、切走标签页、关闭页面时（`WorldSave.save`，同一时间只存一次，存失败的区块下次再存）
- 菜单的“存档”：存档列表（进入 / 删除）、新建世界、导入原版存档（选择存档文件夹）；地址栏 `?world=<id>`。
  不带 `world` 时打开这个种子的默认世界（`default:<种子>:<noise_settings>`），没有就新建
- 读原版存档：
  - NBT（`nbt.ts`，DataView，浏览器和 Node 都能用；gzip / zlib 用自带的 DecompressionStream）
  - level.dat：种子、出生点、时间、单人存档的玩家（原版朝向换算成我们的）
  - 区域文件（`anvil.ts`）：扇区表、压缩方式、调色板 + 按位压缩的方块（每个 long 拆成两个 32 位数解，不用逐格 bigint）
  - 解码在 Worker 里（新方法 `vanillaChunk`）；生物群系颜色按种子算（`chunkFromBlocks`）
  - 存档里没有的区块、没生成完的区块按存档的种子自己生成，和原版接得上
  - 原版方块 → 我们的方块（`blockMap.ts`）：认识的原样（带属性）；不认识的按名字找代替品（木头类 → 木板、石头类 → 圆石、玻璃 → 冰……），
    再不行当空气。F3 显示代替了几种、不认识几种
- 出生：存档里有玩家就回到那里（等脚下的区块点亮）；原版存档没有玩家时在它的出生点附近找地方
- F3：存档一行（名字、来源、有改动的区块数；原版存档：读了几个区块、代替 / 不认识的方块）
- 工具：`tools/vanilla/make-save-fixture.ts`（从原版存档剪一个小存档）
- 测试：`tests/save.test.ts`（9 个）：NBT 各类型、level.dat、区块解码和 Node 版逐格一致（9 个区块）、原版区块 = 我们按同一种子生成的区块、
  方块代替、改动编码（所有状态往返）、保存 → 重新打开、导入原版存档、原版朝向换算。fixture：`tests/fixtures/save8/`（level.dat + 9 个区块，80 KiB）

**改动**

- `Terrain.init` 可以带上改动（`edits`）；`Terrain.world`、`vanillaStats`；`writeBlock` 标记要保存的区块
- Worker 的处理函数可以是异步的（解压是异步的）
- 菜单标题改成 v8 / 1.21.4（之前一直写着 v3 / 1.21.1）

**已知问题**

- 原版存档里我们没有的方块（大部分人造方块：楼梯、玻璃、火把、羊毛……）用代替品，形状和光照都不对；v8.1 要把全部原版方块加进来
- 只读方块：方块实体（箱子里的东西、告示牌的字）、实体、生物不读
- 不能导出成原版存档
- 流体流动造成的方块变化也算改动（和原版一样会存），新世界第一次走一圈就有几十个区块有改动

## v7.1 · 方块模型

文章：[docs/articles/v7.1-方块模型.md](docs/articles/v7.1-方块模型.md) · 日志：[docs/notes/v7.1-notes.md](docs/notes/v7.1-notes.md)

**新增**

- 原版资源包（`resourcepacks/vanilla/`，不进 git）：从自己的 1.21.4 客户端 jar 拷出 `blockstates/`、`models/block/`、`textures/block/`
  （`tools/vanilla/extract-assets.py`，或手动拷，见 `resourcepacks/README.md`）。主线程按需读取（只读用到的方块和模型）
- 模型烘焙（`terrain/models/bakery.ts`）：blockstates 的 variants / multipart（含 OR、AND）、parent 链（纹理合并、elements 取最近的）、
  元素旋转（±22.5° / ±45°，rescale）、blockstate 的 x / y 旋转、uvlock、面的 uv 和 rotation、cullface 跟着旋转、tintindex、shade、
  ambientocclusion；结果是普通对象，主线程烘焙一次发给每个 Worker（新的 Worker 方法 `models`）
- 网格（`terrain/models/index.ts` + `mesh/mesher.ts`）：
  - 模型里盖满整面的面照样贪婪合并：纹理映射写成 uv = M·D + c（M 是 90° 旋转 / 镜像），合并后的大矩形纹理照样一格一张
  - 其他面逐个输出；不满一格的面的平滑光照按顶点位置双线性插值，面不贴边界时“中心”取方块自己（原版 ModelBlockRenderer）
  - 多候选的模型（石头、泥土、沙子、草方块……的随机朝向）按 `Mth.getSeed` 挑，和原版 WeightedBakedModel / MultiPartBakedModel 一样
  - 花草的随机偏移（原版 OffsetType XZ / XYZ）
  - 遮挡按模型算：树叶、仙人掌、红树根等不挡住邻居（原版 noOcclusion），玻璃、冰和同种方块之间不画
  - 半透明方块（冰、水）画进半透明网格，用纹理自己的 alpha
- 染色按原版 BlockColors：草色、树叶色、水色，云杉 / 白桦树叶、睡莲的固定颜色
- 纹理数组：程序画的纹理后面接资源包的纹理（308 张，动画纹理取第一帧）；没有模型的方块（箱子、末地折跃门）仍用程序纹理
- F3：显示资源包
- 测试：`tests/models.test.ts`（8 个，需要资源包）：烘焙完整、原木旋转、草方块的覆盖层、遮挡、随机候选、合并前后面积不变 + 三角形朝外 + 纹理不拉伸、植物、所有状态都能生成网格

**改动**

- 顶点格式：加 `uv`（Int16×2，纹理坐标 ×256，网格生成时算好）；`info` 改成 Uint16×4（纹理层可以超过 255；AO 存成 0..255，+256 = 不按方向变暗；
  染色字段见 `models/index.ts`）；下标超过 65536 个顶点时用 Uint32。每个顶点 12 → 20 字节
- 着色器不再按位置算纹理坐标；底面的纹理方向改成原版的（v 沿 -z）
- `meshSection` 的选项加 `origin`（section 在世界里的位置）；Worker 的 `light` 参数加 `cx`、`cz`
- 程序纹理也走“面的样子”表（`PROC_FACE`），没有资源包时画出来和 v7 一样

**数字**（种子 42，主世界出生点，视距 6，121 个区块）

| | v7 | v7.1（原版模型） |
| --- | --- | --- |
| 四边形 | 47.8 万 | 89.5 万 |
| 网格显存 | 28.7 MB | 82.4 MB |
| 一个区块的光照 + 网格 | 28 ms | 81 ms |

多出来的四边形：树叶之间的面不再互相挡住（约一半）、草方块侧面的覆盖层、随机朝向让贪婪合并少合并一些（约 4%）。

**已知问题**

- 动画纹理不动；流体的侧面也用 still 纹理（原版用 flow）
- uvlock 的面如果写了局部 uv（很少见），纹理位置和原版有出入
- 两格高植物的随机候选按各自的位置挑（原版上半用下半的位置），偏移是一致的
- 箱子、末地折跃门这些方块实体还是程序画的方块
- 物品栏图标还是程序纹理

## v7 · 方块状态

文章：[docs/articles/v7-方块状态.md](docs/articles/v7-方块状态.md) · 日志：[docs/notes/v7-notes.md](docs/notes/v7-notes.md)

**新增**

- 方块状态（`terrain/states.ts`）：属性、取值和原版一致（`stateDefs.json` 由 `tools/vanilla/gen-states.py` 从原版数据报告生成）；
  方块 b 的默认状态编号就是 b，共 2372 个状态。`blocks.ts` 新增 `STATE_COUNT`、`BLOCK_OF`、`stateOf`、`withState`、`propOf`、
  `fullStateName`、`parseState`、`NAME_BY_STATE`、`FACE_MASK`
- 地物写出原版的状态：树叶 distance（`TreeFeature.updateLeaves` + 区块落定 `worldgen/feature/settle.ts`）、原木 axis、藤蔓 / 发光地衣 / 幽匿脉络的面、
  两格高植物的上半、雪地草方块、滴水石锥、海带、竹子、海泡菜、珊瑚扇、紫水晶芽、大蘑菇菌盖、化石骨块、紫颂植物、铁栏杆、箱子、
  可可果、垂吊苍白苔藓、幽匿尖啸体、嘎枝之心、气泡柱、蜂巢；配置里的 `Properties` 都带上
- 光照属性按状态（`gen-light.py` 按每个状态查原版）：有浆果的洞穴藤蔓、海泡菜个数、含水的方块
- 纹理按状态：横着的原木、雪地草方块、蘑菇方块的里面、有浆果的洞穴藤蔓、两格高的花的下半；雪层按 layers 的厚度
- 游戏里：放原木按点的面定朝向；F3 显示准星方块的完整状态；区块点亮时一起落定（Worker 的 `light` 返回改动 `changes`）
- 工具：`diff.ts` / `diff-areas.ts` 同时比较完整状态（`STATES=1` 按状态列差别）、用 3×3 区块落定后的结果；`make-state-fixture.ts`
- 测试：`tests/states.test.ts`（5 个）：编号、属性、原版状态顺序、按状态的表、和原版存档按类别逐格对照（`tests/fixtures/states7.json`）

**改动**

- 区块、原型、网格邻域、光照网格从 `Uint8Array` 换成 `Uint16Array`；调色板直接模式 12 位（`BLOCK_BITS` 改名 `STATE_BITS`）
- 所有按方块查的表改成按状态查；`NAME_BY_BLOCK[格子的值]` 换成 `NAME_BY_STATE`
- `WorldGenLevel` 加 `getState`；`setBlock` 接受带属性的状态；`core.parseState` 带上属性
- 多面方块的面不再用每次装饰的临时表（`faceStore`），直接存在状态里（`faceMask` / `setFaces`）
- `rotated_block_provider` 消耗一次随机数（原版 `Direction.Axis.getRandom`）

**已知问题**

- 楼梯、台阶等形状、珊瑚扇、滴水石锥的模型还是旧的（v7.1 已做 JSON 模型）
- 约 1.4% 的树叶原版没有被方块刻更新，我们算的是更新后的值

## v6 · 光照与昼夜

文章：[docs/articles/v6-光照与昼夜.md](docs/articles/v6-光照与昼夜.md) · 日志：[docs/notes/v6-notes.md](docs/notes/v6-notes.md)

**新增**

- 光照引擎（`terrain/light/LightEngine.ts`）：天空光、方块光，移植自原版 SkyLightEngine / BlockLightEngine；
  雪层、下半台阶等底面挡光。每个方块的 lightBlock / lightEmission 从原版 jar 导出（`tools/vanilla/LightDump.java`、`gen-light.py`）
- 增量更新（`terrain/light/LightUpdater.ts`）：挖放方块、流体流动后只更新附近的光照（先熄灭再点亮）
- 区块加载分两步：Worker 先生成方块，周围 8 个区块都生成后再算“光照 + 网格”（新的 Worker 方法 `light`），算完才显示；生成范围是视距 + 1。
  主线程每个区块多存一份不压缩的方块（`Chunk.flat`）和 18×18 列的光照（`Chunk.light`）
- 原版的平滑光照：每个角 4 格亮度之和存进顶点（新属性 `light`）；AO 改成原版的 0.4 / 0.6 / 0.8 / 1.0；
  发光方块、十字形植物、流体用 flat 光照；十字形植物、藤蔓不按方向变暗；下界上下两面 0.9（constantAmbientLight）
- 光照贴图（`sky/formulas.ts`）：照抄 1.21.4 的 lightmap.fsh，每帧按时间更新；亮度选项（昏暗 / 默认 / 明亮）
- 昼夜（`sky/`）：时间流逝（20 刻 / 秒，24000 一天）；天空色、雾色（群系 sky_color / fog_color 按 CubicSampler 平均，Worker 方法 `skyColors`）；
  日出日落扇形；太阳、8 个月相的月亮、780 颗星星（种子 10842）；下界、末地固定时间
- 雾：原版的圆柱形雾，范围是视距的最后 1/10（下界从 5% 开始）
- F3：`Client Light`、时间、点亮的区块数、光照 + 网格耗时；菜单：时间滑块、昼夜循环开关、亮度
- 工具：`diff-light.ts`（和原版存档的 SkyLight / BlockLight 逐格比较，`--vanilla-blocks` 只检验引擎，标出原版自己没算完的格子）、
  `make-light-fixture.ts`；`anvil.ts` 读光照数组
- 测试：`tests/light.test.ts`（10 个）：属性表、小场景、增量更新 = 整块重算（随机 300 次）、平滑光照、和原版 bare 存档逐格对照（三个维度）、昼夜公式

**改动**

- `generateChunk` 默认仍生成网格（测试、工具用），游戏里传 `mesh: false`
- `ChunkData` 去掉 `meshes`，加上 `blocks`（不压缩的方块）；`chunk` 请求不再带 `greedy`
- 不再用 `scene.background`：先画天空（单独的场景和相机），清深度再画地形；`Core.setSky` 换成 `setAirFog`

**已知问题**

- 和方块状态有关的发光（洞穴藤蔓的浆果、海泡菜个数、被碰到的红石矿石）、含水方块的挡光要等 v7
- 没有云和天气；末地天空是纯色
- 光照算到一半方块变了会作废重算，流体一直在流的地方旁边的区块可能晚一点才显示

## v5.2 · 下界、末地与收尾

文章：[docs/articles/v5.2-下界、末地与收尾.md](docs/articles/v5.2-下界、末地与收尾.md) · 日志：[docs/notes/v5.2-notes.md](docs/notes/v5.2-notes.md)

**修复**

- 下界、末地的地形和群系：按 `legacy_random_source` 选随机状态（`Worldgen.stateFor`）；实心方块用 `default_block`；
  末地群系按 `TheEndBiomeSource`。关掉地物时和原版 100% 一致（之前约 60%）
- 滴水石簇放水洼时漏了“脚下也要是石头或水”的条件
- `fixed_placement` 只留当前区块里的位置
- 雕刻器不再只限主世界（下界有 `nether_cave`）

**新增**

- 下界雕刻器 `nether_cave`
- 下界地物（`feature/nether.ts`）：glowstone_blob、basalt_pillar、basalt_columns、delta_feature、netherrack_replace_blobs、
  scattered_ore、huge_fungus、nether_forest_vegetation、weeping_vines、twisting_vines；放置修饰器 `count_on_every_layer`
- 末地地物（`feature/end.ts`）：end_spike、end_platform、end_island、chorus_plant、end_gateway
- 化石（`feature/fossil.ts`）：结构模板 + 腐烂 / 保护 / 规则处理器；数据包新目录 `structure/`、`worldgen/processor_list/`
- 气泡柱（岩浆块、灵魂沙上方的水源）
- 32 种新方块（共 234 种）；新形状 `none`（气泡柱只画水）
- 下界、末地的天空色；下界从基岩天花板下面找出生点
- 工具：`make-world.py` 的 `only:` 模式、`tests/featurePacks.ts` 的 `onlyPack`、`structures-to-json.ts`；
  `diff-areas.ts` / `probe.ts` 支持下界、末地（区域名前缀 `nether:` / `end:`）；`ChunkSource.isolated` 调试开关
- `tests/feature.test.ts` 按类别对照新增化石、气泡柱、下界植物、萤石、下界矿石、末地

**已知问题**

- 读地形的大地物（滴水石簇、幽匿、玄武岩团块和柱群）和原版的区块生成顺序有关，没法逐格一致
- 下界的天空色只有一种

## v5.1 · 其余地物与洞穴

文章：[docs/articles/v5.1-其余地物与洞穴.md](docs/articles/v5.1-其余地物与洞穴.md) · 日志：[docs/notes/v5.1-notes.md](docs/notes/v5.1-notes.md)

**新增**

- 雕刻器（`worldgen/carver/`）：洞穴、峡谷；`configured_carver` 数据包目录
- 地物（`worldgen/feature/`）：
  - 植物（`vegetation.ts`）：random_patch / flower / no_bonemeal_flower、simple_block、block_column、seagrass、kelp、sea_pickle、bamboo、vines、
    multiface_growth、vegetation_patch、waterlogged_vegetation_patch、root_system
  - 地形（`terrain.ts`）：lake、spring_feature、ice_spike、iceberg、blue_ice、forest_rock、desert_well、monster_room、underwater_magma、geode、
    pointed_dripstone、dripstone_cluster、large_dripstone
  - 幽匿（`sculk.ts`）：sculk_patch（SculkSpreader 世界生成版）
  - 珊瑚（`coral.ts`）：coral_tree、coral_claw、coral_mushroom
  - 方块提供者：noise_provider、noise_threshold_provider、dual_noise_provider；FloatProvider：clamped_normal
- 93 种新方块（共 202 种）；海草、海带、珊瑚、海泡菜当成水源（含水）
- 网格：藤蔓、发光地衣、幽匿脉络按“贴着的实心面”画（multiface）
- 泉和湖边上挨着空气的水 / 岩浆，区块加载后流一次
- 方块标签由 `tools/vanilla/gen-tags.py` 从原版 jar 展开生成（`feature/blockTags.json`）
- 原版对照：`make-world.py` 新增 `carvers` / `full` 模式；`diff-areas.ts`（按区域、按方块统计一致率）、`probe.ts`、`find-biomes.ts`、
  `make-full-fixture.ts`；样本区域新增 19 个（`areas51.txt`）
- `tests/feature.test.ts`：按 11 类方块（晶洞、地牢、冰、发光地衣、花……）和原版完整存档逐格对照

**改动**

- 群系查找更快（结果不变）：参数表查找用上一次的结果剪枝；气候的 5 个平面参数按列缓存；BiomeManager 的角点抖动缓存
- `has_sturdy_face`、海草等的“撑得住”判断不再把树叶算进去（原版树叶的支撑形状是空的）

**已知问题**

- 跨区块的大地物（树、滴水石簇、幽匿）在装饰区域边界两侧互相看不到，和原版的生成顺序有关
- 没有方块状态：两格高植物上下一样、滴水石锥一种形状、没有气泡柱、苍白苔藓地毯不往上长
- 化石没做；生成地物时没有光照，蘑菇按“都亮”处理

## v5 · 地物：矿石、树和积雪

文章：[docs/articles/v5-地物：矿石与树.md](docs/articles/v5-地物：矿石与树.md) · 日志：[docs/notes/v5-notes.md](docs/notes/v5-notes.md)

**目标版本改为 1.21.4**（世界生成数据和 1.21.1 相同；群系表多了苍白之园）。

**新增**

- 矿脉（`worldgen/ore/OreVeinifier.ts`）：铜矿脉 / 铁矿脉，噪声阶段决定
- 地物系统（`worldgen/feature/`）：读取 `configured_feature` / `placed_feature`；放置修饰器（count、in_square、height_range、heightmap、biome、
  rarity_filter、surface_water_depth_filter、block_predicate_filter、environment_scan、random_offset、noise_based_count、noise_threshold_count 等）；
  地物排序（FeatureSorter）；`WorldgenRandom` 的装饰种子 / 地物种子
- 地物：矿石（ore）、圆盘（disk）、积雪和冰（freeze_top_layer）、巨型蘑菇、三种随机选择器、树（9 种树干放置器、11 种树叶放置器、
  红树根放置器、8 种装饰器），共 36 种树
- 区块流水线（`worker/pipeline.ts`）：区块原型 + 周围 3×3 的装饰；4×4 区块的“装饰区域”内按顺序装饰；Worker 按区域分配
- 58 种新方块（矿石、石头、8 种木头的原木和树叶、蘑菇方块、雪层、苔藓地毯、藤蔓……），纹理仍是代码画的
- 网格：扁方块（雪层、地毯）、十字形镂空植物（藤蔓、可可果、垂须、胎生苗）
- 原版对照工具 `tools/vanilla/`：读原版存档（.mca / NBT）、和我们生成的区块逐格比较、生成测试用的对照数据
- `tests/feature.test.ts`：矿脉、矿石、树和原版存档逐格对照；`tests/parity.test.ts` 新增 Java HashSet 遍历顺序

**改动**

- 生物群系查找用包围盒树，结果和逐项比较一样，快 6 倍
- `generateChunk` 拆成 `protoChunk`（地形 + 地表）和装配（+ 地物 + 网格）

**已知问题**

- 只实现了矿石、树、积雪；花草、湖、泉、钟乳石、晶洞等地物还没有（v5.x），雕刻器也没有
- 原木都是竖着的（没有方块状态）
- 区块边上的树：装饰区域之间互相看不到；原版自己在不同生成顺序下也会不一样

## v4 · 生物群系与地表规则

文章：[docs/articles/v4-生物群系与地表规则.md](docs/articles/v4-生物群系与地表规则.md) · 日志：[docs/notes/v4-notes.md](docs/notes/v4-notes.md)

**新增**

- 生物群系（`terrain/worldgen/biome/`）：原版气候参数表（`OverworldBiomeBuilder`，主世界 7593 项、下界 5 项）、
  量化与最近项查找（`Climate`）、方块坐标 → 群系的抖动缩放（`BiomeManager`，种子 SHA-256 + LCG，64 位运算用 32 位模拟）
- 群系 JSON（`worldgen/biome/*.json`）：温度、湿度、冰冻修饰器、草 / 树叶 / 水的颜色、沼泽 / 黑森林修饰器；
  高处变冷（`PerlinSimplexNoise`，原版写死的种子）
- 地表规则（`terrain/worldgen/surface/`）：原版 `surface_rule` 的 4 种规则、11 种条件；`SurfaceSystem.buildSurface`
  逐列应用；恶地陶瓦条纹、侵蚀恶地石柱、冰冻海洋冰山
- 新方块（含纹理）：砂岩、红沙、红砂岩、雪块、细雪、冰、浮冰、泥巴、菌丝、灰化土、砂土、方解石、陶瓦及 6 种颜色
- 生物群系颜色：草、树叶、水的纹理改为灰度 + 染色标记；每列颜色取周围 5×5 列平均（原版默认过渡半径），
  写进三张 512×512 颜色图，着色器按世界坐标取
- F3 显示 `Biome:`
- 数据包读取 `worldgen/biome/`；数据包里有 `minecraft:pale_garden` 时按 1.21.4+ 的表放苍白之园
- 群系参数表已用 1.21.4 服务端导出的 `biome_parameters` 报告核对：主世界 7593 项、下界 5 项逐项一致
- `tests/biome.test.ts`；`tests/parity.test.ts` 新增种子哈希、BiomeManager、PerlinSimplex、量化、陶瓦条纹 4 组 Java 对拍

**改动**

- 有 `surface_rule` 的 noise_settings 不再用 v0~v3 的临时地表规则（demo 的简化地形仍然用）
- 物品栏的草、树叶、水图标按平原 / 默认颜色染色

**数据**：原版主世界每个区块生成约 102 ms → 约 121 ms（群系查找 + 地表规则）

**已知问题**

- 没有树、花草、积雪层和冰面（原版是“地物”，v5）
- 草和树叶的颜色图是用 13 个已知群系颜色拟合的二次多项式（原版颜色图归 Mojang 所有，没放进仓库），这 13 个群系误差 ≤ 2 个色阶

## v3 · 含水层与流体

文章：[docs/articles/v3-含水层与流体.md](docs/articles/v3-含水层与流体.md) · 日志：[docs/notes/v3-notes.md](docs/notes/v3-notes.md)

**新增**

- 含水层（`terrain/worldgen/aquifer/Aquifer.ts`）：逐行移植原版 `NoiseBasedAquifer`、全局流体（y < -54 岩浆）、预估地表高度；按 noise_settings 的 `aquifers_enabled` / `default_fluid` 开关
- 流体状态：水、岩浆各有源 / 流动（量 1~7）/ 下落 9 种状态；新方块：岩浆、黑曜石（含纹理）
- 流体流动（`terrain/fluid/FluidTicker.ts`）：原版计划刻、getNewLiquid、往最近的坑流、无限水、岩浆遇水变黑曜石 / 圆石 / 石头；区块加载后更新含水层边上的流体
- 流体渲染：原版角高度（加权平均）；平的流体面才合并；岩浆不透明
- 玩家：流体高度按液面算，水流推人，岩浆里的移动，水下 / 岩浆里的雾
- 物品栏第 8、9 格改为水和岩浆
- `tools/aquifer-probe.ts`：列出地下湖的坐标，用来和游戏本体核对
- `tests/fluid.test.ts`

**改动**

- 顶点坐标精度从 1/16 格改为 1/256 格（`POSITION_SCALE = 256`）
- 方块改动不再立刻重建网格，而是标记 section，每帧统一重建
- v0 以来“地表以上、海平面以下填水”的临时规则去掉，改由含水层决定
- `MoveWorld.isWater` 改为 `block`，移动代码自己查流体状态

**修复**

- 主线程重建 section 时邻居区块还没加载，边界上会多出一层面；邻居加载后重建（`staleSections`）

**数据**：原版主世界每个区块生成约 83 ms → 约 102 ms（含水层）

**已知问题**

- 洞穴没有光照（v6）；岩浆不发光
- 含水层只核对了两处地下湖（种子 42 的 (11, 14)、(-32, 40)，最上面一格水都是 y = 19，与原版一致）；更多位置可以用 `tools/aquifer-probe.ts` 核对

## v2 · 20 TPS 原版物理与手感

文章：[docs/articles/v2-原版物理与手感.md](docs/articles/v2-原版物理与手感.md) · 日志：[docs/notes/v2-notes.md](docs/notes/v2-notes.md)

**新增**

- 固定步长物理：每秒 20 tick，与帧率无关；画面在两个 tick 之间插值
- 原版移动公式（`control/movement.ts`）：加速度 + 摩擦、空中控制、跳跃（0.42、×0.98、-0.08）、疾跑跳推力、按住跳的 10 tick 冷却、创造飞行
- 原版碰撞（`control/physics.ts`）：按轴裁剪位移（y 先，x / z 里位移小的先），方块碰撞形状接口，抬步 0.6 格
- 潜行：碰撞箱 1.5 格、眼高 1.27；走到方块边缘不会掉下去；头顶有东西时站不起来
- 水：原版每 tick 公式（加速度 0.02、阻力 ×0.8、重力 1/16、按住跳 +0.04），水深按 8/9 水面计算
- 镜头：眼高平滑、视角摇晃（菜单里可关）、疾跑 / 飞行视野变宽、水下视野变窄
- F3 显示状态和速度；`tests/movement.test.ts` 对照原版公认数值

**改动**

- `Player` 改为保存完整的移动状态（位置、上一 tick 位置、格/tick 速度、姿势、疾跑、水深……）
- 鼠标控制的是一个单独的 `head` 对象，相机每帧从它复制朝向后叠加摇晃
- 移除 `Mode` / `Speed`，改为原版常数 `PHYSICS` 和姿势表 `POSES`

**数据**：走 4.317、疾跑 5.612、潜行 1.295、连续疾跑跳 7.127 格/秒；跳跃 1.2522 格 / 12 tick；最大下落 78.4 格/秒；水底 1.96 格/秒，全部与原版一致

**已知问题**

- 没有水下游泳姿势、摔落伤害；水没有流动

## v1.1 · 水中移动修正

**修复**

- 浮在水面按住空格时上下快速抖动，并且水平速度变成了陆地速度。改为按原版规则：
  - 水里竖直速度：按住跳每 tick +0.04，阻力 ×0.8，水中重力 -0.005（稳定后上浮 2.7 格/秒、下沉 0.5 格/秒）
  - 浮到水面会冲出一点再落回去（实测起伏约 0.13 格），和原版一样“浮”在水面
  - 从水里出来、还没落地之前保持水中的水平速度（约 2.2 格/秒）
  - 浅水（水深 ≤ 0.4 格）站在地上按空格是正常起跳
- v1 加的“水里撞墙往上蹿”加上原版的限制条件：人抬高 0.6 格后前面必须是空的，所以只对一格高的岸边生效，不会贴着高墙一直往上爬



文章：[docs/articles/v1-区块存储与贪婪网格.md](docs/articles/v1-区块存储与贪婪网格.md) · 日志：[docs/notes/v1-notes.md](docs/notes/v1-notes.md)

**新增**

- 区块改为 24 个 16³ section，每段用调色板 + 位压缩存储，规则与原版 `PalettedContainer` 相同（单值 / 间接 4~8 位 / 直接）
- 贪婪网格：相同纹理、相同 AO 的相邻面合并成大矩形；AO 只沿一个方向变化的面也能顺着合并
- 16 张用代码画的方块纹理，放在纹理数组（`DataArrayTexture`）里，自定义 `ShaderMaterial`
- 物品栏立体方块图标
- F3 新增内存、四边形、绘制调用统计；G 切换贪婪 / 逐面网格，K 显示线框
- `tools/bench-v1.ts`：v0 / v1 存储与网格对比
- `tests/chunk.test.ts`：位压缩、调色板、贪婪网格（含“合并前后面积相等”）、纹理

**改动**

- 顶点格式 24 字节 → 10 字节（Uint16 位置 + Uint8 信息），索引 Uint32 → Uint16
- 一个区块一个网格 → 一个 section 一个网格，视锥剔除按 section 进行
- 挖 / 放方块只重建周围 3×3×3 涉及的 section，不再重建整个区块
- `terrain/chunk.ts` → `terrain/chunk/` 目录；`docs/v0-notes.md` → `docs/notes/v0-notes.md`

**修复**

- 浮在水面上走不到岸边：脚比岸边顶面低约 0.3 格，又不在地面上不能跳。改成和原版一样，在水里水平撞到方块时向上蹿（6 格/秒）

**数据**（原版主世界，种子 42，64 个区块）：方块数据 6.00 → 0.70 MB；四边形 104,416 → 60,763；网格显存 11.95 → 3.01 MB；挖方块重建网格约 33 ms → 约 1.6 ms

**已知问题**

- 绘制调用比 v0 多（section 网格多），视距大时可能成为瓶颈
- 区块重新加载时，邻居区块边上的面不会根据该区块的改动更新

## v0 · 原版地形

文章：[docs/articles/v0-功能与实现.md](docs/articles/v0-功能与实现.md) · 日志：[docs/notes/v0-notes.md](docs/notes/v0-notes.md)

**新增**

- 与原版逐位对齐的随机数（Legacy、Xoroshiro）、噪声（Perlin、Normal、Blended、Simplex）、JSON 密度函数；能读取原版 1.21.1 的全部 7 个 noise_settings
- 可玩的游戏：区块加载 / 卸载、Worker 池、面剔除 + 顶点 AO、AABB 碰撞、DDA 射线选方块、挖 / 放、飞行、疾跑、游泳
- 菜单、物品栏、F3（含原版格式的 NoiseRouter 行）、M 键噪声图
- Java 参照实现对拍（`tools/parity/Parity.java`）

**已知问题**

- 地表规则是临时写的近似版；没有生物群系、含水层、地物、光照
