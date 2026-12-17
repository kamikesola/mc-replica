# v11 开发日志：动物

## 先定范围

生物要做的东西太多，拆成两版：v11 动物（猪牛羊鸡、区块生成时放、AI、打、掉东西、剪毛挤奶），v11.1 怪物。
能和原版逐项对照的只有“区块生成时放哪些动物”（只由种子决定）和数（大小、属性、伤害公式）；AI 是随机的，只能保证行为像。

## 原版对照存档：两次失败

`make-entity-fixture.py` 第一版：forceload 21 个区域，等生成完存盘读实体。

1. `execute if loaded` 在控制台没有任何输出，脚本一直等。改成隔 20 秒存一次盘、自己读区域文件看 Status 是不是 full
2. 读出来的动物位置有一半不是整数，还有 30 个掉落物：forceload 的区块就算没人也会跑实体 tick，动物生成以后走动了、
   有的东西掉了出来。开头加 `tick freeze`，区块照样生成，实体不动

## 规则从字节码里读

- EntityType 的注册代码：`ldc "pig"` 后面跟着 `sized(0.9F, 0.9F)`、`eyeHeight(…)`、`immuneTo(…)`（狐狸不怕甜浆果丛、北极熊不怕细雪）
- SpawnPlacements 的注册代码：每种动物 (放置类型, 高度图, 规则方法)，规则方法是 invokedynamic，用 `javap -v` 的 BootstrapMethods 找到真正的方法
- 规则方法里：`Field awp.bY` = BlockTags.ANIMALS_SPAWNABLE_ON……，再从 BlockTags 的注册代码查名字
- 狐狸、熊猫的放置类型是 NO_RESTRICTIONS（不检查脚下），我原来以为是 ON_GROUND
- EntitySpawnReason：免亮度检查的只有 SPAWNER、TRIAL_SPAWNER，区块生成要亮度 > 8
- 属性：服务端召唤出来、冻住时 NBT 里的 attributes 是空的（没走过 tick 不同步），改成 `attribute … base get` 一个个问

## 生成的随机数

原版 spawnOriginalMobs 是 `new WorldgenRandom(new LegacyRandomSource(...))`：WorldgenRandom 包着 Legacy 时 next(bits) 直接转给 Legacy，
等于普通的 java.util.Random；地物用的是包着 Xoroshiro 的。种子算法一样（setDecorationSeed）。

## 对照：333 → 336

第一次 3 个区块不一致：

- 雪山针叶林里一只狐狸位置不对：原版的 Mob.checkSpawnRules 还要求 getWalkTargetValue ≥ 0。Animal 的实现：脚下是草方块 → 10，
  否则 `getPathfindingCostFromLightLevels` = 亮度曲线(光照) − 0.5。狐狸站在灰化土上，光照 9~11 时是负的。
  哞菇（看菌丝）、海龟（看水和沙）各自覆盖了这个方法
- 雪地里的狼：我们在“落了雪的树底下”算出的高度是雪层上面（落在树叶上的雪），原版是树底下的草方块。原版 blocksMotion 看 legacySolid，
  按碰撞箱算（平均边长 ≥ 0.729 或高 ≥ 1）：1、2 层雪不算挡路。v5 的地物用的 blocksMotion 是按方块名的，这里单独处理雪层；
  地物那边没改（地物在雪层出现之前就放完了，v5.1 的对照也是全对的）

## 游戏里遇到的

- 测试时浏览器里打一只猪，第一下扣了血，后面怎么打都不掉血：打的“那只猪”已经不在列表里了。区块“没点亮”（重算光照的那一下）时动物被存起来、
  再读回来，变成了新对象。改成：区块真的卸载了才存，只是没点亮时原地不动
- 死了掉东西原来写在“这一 tick 从活到死”，但被玩家打死发生在 tick 外面（鼠标事件里），永远检测不到。改成每只动物记一个 looted
- 剑的攻击速度：4 + (−2.4000000953674316) 用 double 算是 1.5999999046，冷却 12.5000007 tick，第 12 tick 还差一点
- 鸡从高处掉下来摔死了：原版 Chicken.causeFallDamage 直接返回 false
- 战利品表的 uniform：v10 写成 floor(min + r × (max − min))，1~3 永远抽不到 3。原版 getInt 是 [round(min), round(max)] 的整数

## 测试

- `tests/spawn.test.ts`：336 个区块、63 只动物和原版逐只对照（要生成 21 个区域周围约 600 个区块，单独跑要 6 分钟左右）
- `tests/mobs.test.ts`（12 个）：原版数据；用 Mob 类重放 v10.4 原版猪的摔落；鸡慢落不摔；伤害公式；击退和无敌时间；挨打乱跑；
  食物诱惑；寻路（绕墙、跳台阶、躲岩浆）；生物战利品表（要 datapacks/vanilla/loot_table/entities，没有就跳过）；羊吃草；存档和区块进出；死亡掉落
- 浏览器：区块生成的猪就在原版的位置上（-127.1, 64, 262 等）；钻石剑一下 7 点、无敌时间内的第二下只算差值；击退后超出 3 格打不到；
  剪羊毛掉 3 块红色羊毛；挤奶得到牛奶桶，喝掉清除中毒
