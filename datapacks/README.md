# 放你自己的数据包

这个目录下的内容不会提交到 git（原版数据归 Mojang 所有）。

## 加载原版 1.21.4 的世界生成数据

1. 找到你自己的客户端 jar：`.minecraft/versions/1.21.4/1.21.4.jar`，它就是一个 zip。
2. 把里面 `data/minecraft/worldgen/` 拷出来，下面两种放法都可以：

```text
datapacks/
  vanilla/
    worldgen/                 ← 放法一：只拷 worldgen（命名空间默认是 minecraft）
      noise/...
      density_function/...
      noise_settings/...
      biome/...               ← v4：生物群系的温度、湿度、颜色
      configured_feature/...  ← v5：地物（矿石、树……）
      placed_feature/...      ← v5：地物的放置规则
      configured_carver/...   ← v5.1：雕刻器（洞穴、峡谷）
      processor_list/...      ← v5.2：结构处理器（化石、堡垒遗迹、村庄）
      template_pool/...       ← v32：零件池（堡垒遗迹、村庄）
    structure/...             ← v5.2：结构模板（化石；v32 堡垒遗迹；v36 末地城；v40 村庄），用下面的命令从 jar 里转
    loot_table/blocks/...     ← v10：方块的战利品表（生存模式挖掉方块掉什么），从 jar 的 data/minecraft/loot_table/blocks/ 拷
    loot_table/entities/...   ← v11：动物死了掉什么（羊按颜色有子目录 entities/sheep/），从 jar 的 data/minecraft/loot_table/entities/ 拷
    loot_table/shearing/...   ← v11：剪羊毛掉什么
```

```text
datapacks/
  vanilla/
    data/
      minecraft/
        worldgen/             ← 放法二：标准数据包结构，可以有多个命名空间
          ...
```

3. 重启 `npm run dev`。菜单上会显示当前用的 noise_settings，
   菜单的“世界设置”里会出现 `minecraft:overworld` 等 7 个原版 noise_settings。

只读取 `noise`、`density_function`、`noise_settings`、`biome`（v4 起）、`configured_feature`、`placed_feature`（v5 起）、`configured_carver`（v5.1 起）、`processor_list`（v5.2 起）、`structure`、`structure_set`（v29 起）、`template_pool`（v32 起）这些子目录，以及 worldgen 外面的 `structure`（v5.2 起，转换过的 JSON），其他目录会被忽略，
也不会被打包进页面。

结构模板在 jar 里是 `.nbt`，要转成 JSON。直接给它 `server.jar`：

```bash
npx tsx tools/vanilla/structures-to-json.ts server.jar datapacks/vanilla/structure
```

会转 `fossil`、`nether_fossils`、`bastion`、`end_city`、`village` 五个文件夹，一共 700 个。没有 `bastion` 的话，堡垒遗迹的位置就空着。
没有 `end_city` 的话，末地城用的是我们自己画的零件：形状一样，里面不一样。v36 以前转过的，再跑一次就有了。
村庄（v40）也一样：没有 `village` 这个文件夹，原版的世界里就没有村庄。以前转过的，把上面的命令再跑一次。

## 核对生物群系（可选）

原版服务端可以导出主世界的气候参数表：

```text
java -DbundlerMainClass=net.minecraft.data.Main -jar server.jar --reports
```

把生成的 `generated/reports/biome_parameters/` 拷到 `datapacks/reports/biome_parameters/`，
`npm test` 会把 v4 手抄的参数表和它逐项比较（没有就跳过）。

## 自己写数据包

按同样的结构放就行，例如 `datapacks/mypack/data/mypack/worldgen/density_function/test.json`，
它的 ID 就是 `mypack:test`。目录名按字母顺序加载，后加载的同名 ID 覆盖先加载的。

## 部署

`npm run build` 会把这里的数据一起打包，只适合自己用；
公开部署（比如 GitHub Pages）请用 `npm run build:public`，它会跳过这个目录。
