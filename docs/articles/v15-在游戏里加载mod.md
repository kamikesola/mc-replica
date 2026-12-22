# 用 TypeScript 复刻 Minecraft（v15）：在游戏里加载 mod

> 本文是 mc-replica 系列的第 v15 篇。v14 的 mod 要放进仓库的 `mods/` 再构建，玩家用不了。
> 这一版起，在菜单里选一个 `.zip`（或者一个文件夹）就能装 mod：mod 可以带 PNG 纹理，原版的数据包也能直接装。
> 装好的 mod 存在浏览器里，可以开关、删除、替换自带的；mod 写错了也不会让游戏打不开。
> 读 ZIP、读 PNG 都是自己写的（浏览器和 Node 自带的 `DecompressionStream` 解压），所以测试里的结果和浏览器里一模一样。
> 开发日志见 [../notes/v15-notes.md](../notes/v15-notes.md)。

![](images/v15/03-gems.jpg)

*在游戏里装的测试 mod「宝石」（左边两组，纹理是 zip 里的 PNG；宝石灯中间是透明的，按镂空画），右边是自带的红宝石块和红宝石灯。*

## 一、这一版做了什么

| 内容 | 文件 |
| --- | --- |
| 读 ZIP | `src/mod/zip.ts`（新） |
| 读 PNG | `src/mod/png.ts`（新） |
| 一堆文件 → 一个 mod（mod.json 或数据包，PNG 纹理） | `src/mod/package.ts`（新） |
| 装的 mod 存在哪、哪些关掉了 | `src/mod/storage.ts`（新） |
| 启动时选哪些 mod | `src/mod/boot.ts`（新）、`src/main.ts` |
| 坏 mod 不让游戏打不开 | `src/main.ts`、`src/terrain/worker/generate.ts`、`blocks.ts`、`painters.ts` |
| PNG 纹理 | `src/mod/content.ts`（`rgba`）、`src/terrain/textures/painters.ts` |
| 菜单：装、开关、删除 | `src/ui/index.ts`、`index.html`、`src/style.css` |
| 纹理层号超过 255 | `src/terrain/blocks.ts`（`FACE_TEXTURES` 改成 `Uint16Array`） |
| 测试 | `tests/modzip.test.ts`（新）、`tests/helpers/fileFormats.ts`（新） |

## 二、整体流程

```text
菜单里选 zip / 文件夹
  → readZip（只解 .json / .png / .mcmeta）
  → packageFromFiles：mod.json 或 pack.mcmeta；data/ 的 JSON；assets/ 的 PNG → 16×16 RGBA
  → validateMod（和自带 mod 同一套检查）
  → 存进 IndexedDB，提示“重新加载页面后生效”

页面加载（main.ts）
  → installedMods()（IndexedDB） + bundledMods()（仓库 mods/）
  → chooseMods：同名用装的、去掉关掉的、?mods= 再筛、检查不过的跳过并记原因
  → setMods → import('./game')（v14 的两步启动，后面完全一样）
```

关键点是**装好以后要重新加载页面**。v14 的设计是“先定下 mod，再建表”：方块状态编号、纹理层、物品表都在模块加载时建好，
建好就封住（`setMods` 在 `mods()` 被读过以后再调会抛错）。所以装 mod 不去改运行中的表，而是存起来，下次启动时和自带的 mod 一起进注册流程。
原版 Java 版也一样：数据包能热重载（`/reload`），但加新方块的 mod 都要重启游戏。

## 三、读 ZIP

ZIP 的目录在文件**末尾**：先从后往前找“中央目录结束记录”（EOCD，签名 `0x06054b50`），它给出中央目录的位置和文件数；
中央目录里每个文件一条，有名字、压缩方式、压缩后的大小、本地头的位置；本地头后面紧跟着数据。

```ts
for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--)
  if (view.getUint32(i, true) === EOCD) { eocd = i; break }
```

EOCD 本身 22 字节，后面可能跟最长 65535 字节的注释，所以只在最后这一段里找。
大小要从**中央目录**读，不能从本地头读：有的压缩工具边压边写，本地头里的大小是 0，真正的大小写在数据后面（data descriptor），中央目录里总是对的。

压缩方式只认两种：0（不压缩）和 8（deflate），这两种覆盖了所有常见工具打的包。deflate 交给平台：

```ts
const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
return new Uint8Array(await new Response(stream).arrayBuffer())
```

`DecompressionStream` 浏览器和 Node 18+ 都有，不用引库。不认的：加密（标志位 1）、ZIP64（单个文件或整个包超过 4 GB 才用），都给出中文的错误。
`readZip` 还带一个过滤函数，只解压 `.json`、`.png`、`.mcmeta`——mod 包里可能有说明图、源文件，不用全解开。`.jar` 也是 ZIP，所以也能选。

## 四、读 PNG

纹理为什么不用 `<canvas>` 解？两个原因：Node 里的测试没有 canvas；canvas 的 `getImageData` 会做颜色管理，
带 gAMA / iCCP 的图在不同浏览器里读出来的像素可能不一样。自己解，结果是确定的。

PNG 是一串块：`IHDR`（宽高、位深、颜色类型）、`PLTE`（调色板）、`tRNS`（透明）、`IDAT`（压缩的像素，可能分好几块）、`IEND`。
把所有 `IDAT` 拼起来用 `DecompressionStream('deflate')`（带 zlib 头）解压，得到一行一行的数据，每行前面一个字节是**滤波方式**：

| 滤波 | 存的是 | 还原 |
| --- | --- | --- |
| 0 None | 原值 | 不变 |
| 1 Sub | 减去左边像素 | 加上左边 |
| 2 Up | 减去上一行 | 加上上一行 |
| 3 Average | 减去 ⌊(左 + 上) / 2⌋ | 加回来 |
| 4 Paeth | 减去左、上、左上里最接近 左 + 上 − 左上 的那个 | 加回来 |

“左边像素”是按字节算的：RGBA 8 位时往左 4 个字节，灰度 1 位时往左 1 个字节（不满一个字节按 1 算）。还原后按颜色类型展开成 RGBA：
灰度（0）、RGB（2）、调色板（3）、灰度 + 透明（4）、RGBA（6）；位深 1/2/4/8/16，16 位取高字节；`tRNS` 给调色板每个颜色一个 alpha，
或者给灰度 / RGB 指定“这个颜色是透明的”。隔行扫描（Adam7）的图不支持，报错提示另存时关掉“交错”。

## 五、一堆文件 → 一个 mod

`packageFromFiles` 认两种包：

- **mod**：有 `mod.json`（v14 的格式）
- **数据包**：没有 `mod.json`、有 `pack.mcmeta`——原版的数据包。当成只有 `data/` 的 mod：id 用文件名（`More Recipes.zip` → `more_recipes`），
  名字是文件名，版本写“数据包格式 61”，说明从 `pack.mcmeta` 的 `description` 来（可以是字符串，也可以是 `{"text", "extra"}` 文字组件）

两种都读 `data/**/*.json`，原样放进 `files`，后面走 v14 的同一套：配方、战利品表、标签、世界生成、群系修改器。
压缩包里常常多套一层文件夹（右键“压缩到 gems.zip”得到的是 `gems/mod.json`），最外层没有 `mod.json`、`pack.mcmeta`、`data/`、`assets/`、
又只有一个文件夹时，自动去掉这一层（`stripRoot`）。

**PNG 纹理**：`assets/<ns>/textures/block/<名字>.png` 和 `item/` 下的，变成纹理 `<ns>:<名字>`，和原版资源包的位置一样。规则：

- 宽 16、高是 16 的倍数（原版的动画纹理是一帧帧竖着排的）→ 取第一帧；32×32、64×64 这类正方形 → 最近邻缩到 16×16；别的尺寸跳过
- alpha < 128 算透明，其余不透明（游戏里的镂空只有“画”和“不画”两种）
- `mod.json` 的 `textures` 里有同名的，用 `mod.json` 的；`block/` 和 `item/` 都有，用 `block/` 的
- 解不开的 PNG 跳过，记一条警告显示在菜单里，不影响装别的

纹理存成 base64 的 1024 字节 RGBA（`ModTextureDef.rgba`），和 v14 的像素画（`palette` + `rows`）并列。画的时候（`painters.ts`）：
有 `base` 时 alpha 为 0 的像素保留底图，没有 `base` 时透明；有透明像素又没有底图的纹理按镂空画（宝石灯中间那块）。

最后过一遍 `validateMod`——自带的 mod 启动时也是这个函数检查的，所以“能装上”和“能加载”用的是同一个标准。

## 六、存在哪

装的 mod 存在 IndexedDB（库 `mc-replica-mods`，表 `mods`，按 id 存 `{ id, file, installedAt, pkg }`），
`pkg` 就是上一步的结果（JSON + base64 纹理），下次启动直接用，不用再解 zip。同 id 再装一次就是覆盖（升级）。

“关掉了哪些”存在 localStorage（`mc-replica:disabled-mods`，一个 id 列表）。分开存的原因是：关掉的可能是**自带的** mod（比如红宝石），
它不在 IndexedDB 里；而且出问题时要能在游戏本体加载失败的情况下改它，localStorage 是同步的、最简单。

## 七、启动时选哪些

`chooseMods(自带, 装的, 关掉的, ?mods=)` 是纯函数，测试里直接调：

1. 自带的和装的按 id 放在一起；**同 id 时用装的**，菜单里标“替换了自带的”——这样能拿新版本替换仓库里的 mod
2. 关掉的不加载；地址栏 `?mods=` 再筛一次（不写 = 不筛，`?mods=` 空 = 一个都不加载）
3. 每个都过 `validateMod`，不对的跳过，原因记在目录（`ModCatalogEntry.error`）里，菜单显示“没有加载：……”
4. 按 id 排序：mod 的数据包按这个顺序叠在原版后面，后面的覆盖前面的同名文件。顺序固定，同样的 mod 每次得到同样的状态编号和同样的世界

它返回两样：要加载的 `mods`（交给 `setMods`）和全部的目录 `catalog`（交给菜单，包括没加载的）。

## 八、坏 mod 不能让游戏打不开

自带的 mod 写错了，开发者自己会发现；装的 mod 写错了，玩家只看到一个打不开的页面，而且装的 mod 在浏览器里，刷新也还在。
所以分三层兜住：

**装的时候**：JSON 写错、没有 `mod.json` 也没有 `pack.mcmeta`、PNG 尺寸不对……在 `packageFromFiles` 里就报出来，根本装不上。

**启动选 mod 时**：`validateMod` 不过的跳过（上一节）。

**建表时**：有些错误只有和别的 mod、和游戏本体放在一起才知道，比如方块用了一个不存在的纹理名、纹理的 `base` 不存在。
v14 时这类错误要等到画区块时才出现（画成黑块或者抛在 Worker 里）。这一版改成在**模块加载时**就抛：

```ts
// blocks.ts
if (TEXTURE_LAYER[t] === undefined) throw new Error(`mod 方块 ${d.id} 用的纹理 ${t} 不存在（mod.json 的 textures 或 assets/ 下的 PNG 里没有）`)
```

抛在模块加载时，`main.ts` 里的 `await import('./game')` 就会失败，接住以后显示“游戏没能启动”、错误信息，和一个“关掉所有 mod 并重新加载”的按钮：

![](images/v15/02-boot-error.jpg)

按钮把这次加载的 mod 全写进“关掉的”列表再刷新。游戏打开后可以在菜单里一个个打开，找出是哪个。
这个界面的样式写在 `main.ts` 里——`style.css` 是 `game.ts` 引入的，游戏本体没加载起来时样式也没有。

地形 Worker 也要兜：Worker 收到 mod 列表后 `import('./worker')`，如果失败，原来排队的请求永远等不到回复，区块就一直不出来。
现在失败时每个排队的和以后的请求都回一条 `{ ok: false, error: '地形 Worker 没能启动：……' }`，主线程照常报错。

## 九、纹理层号超过 255

浏览器里装上测试 mod 以后，自带的红宝石块、红宝石灯画成了一黑一灰。原因是每个状态每个面的纹理层号存在 `FACE_TEXTURES` 里，
v1 时它是 `Uint8Array`——那时只有几十张纹理。到 v14，自带的程序纹理有 251 张，红宝石 mod 再加 5 张，最大层号正好 255；
v15 多装了宝石 mod（按 id 排在红宝石前面，3 张纹理），红宝石的层号被挤过了 255，存进 `Uint8Array` 回绕成最前面几层，画成了别的纹理。

改成 `Uint16Array`（网格顶点里的层号本来就是 16 位的，只有这张表是 8 位）。测试里在宝石 mod 前面多放 8 张纹理，让它的层号一定超过 255，
再检查方块的面用的就是它的层：改回 `Uint8Array` 时这个测试失败（期望 259、得到 3），改了以后通过。

## 十、菜单

![](images/v15/01-installed.jpg)

“Mod”一栏现在按目录画：每个 mod 一个勾选框（开关）、名字、`id · 版本 · 自带 / 装的（文件名）`，装的有“删除”按钮；没加载的显示原因。
下面两个选文件的按钮：“添加 mod 或数据包（.zip）”（可以多选，`.zip` 和 `.jar`）和“添加 mod 文件夹”（`webkitdirectory`，用文件的 `webkitRelativePath` 拼路径，和 zip 走同一条路）。
装、开关、删除以后都显示“mod 有改动，重新加载页面后生效”和一个重新加载的按钮。

菜单变长以后超出了屏幕，下面的按钮点不到——是浏览器测试点按钮时发现的。菜单面板加了 `max-height` 和滚动。

## 十一、测试

`tests/modzip.test.ts`（9 个）。测试用的 zip 和 PNG 由 `tests/helpers/fileFormats.ts` 现场生成（自己写的 CRC32 和 zip 打包，
PNG 用 Node 的 zlib 压缩），覆盖各种情况，不用往仓库里放二进制文件：

- ZIP：不压缩和 deflate 混在一个包里、只解过滤选中的、中文文件名、不是 zip 的报错
- PNG：RGBA（5 种滤波都用上）、RGB、4 位调色板 + tRNS、8 位和 1 位灰度、灰度 + 透明、16 位 RGBA，和直接给的像素逐个比较；隔行扫描报错
- `to16`：动画纹理取第一帧、32×32 缩小、尺寸不对报错、半透明按 128 分；`slugId`、`stripRoot`
- 包：带 PNG 的 mod（坏的 PNG 变成警告）、数据包（id、名字、说明）、装不了的（什么都不是、JSON 写错、mod.json 不合格、空数据包）
- `chooseMods`：装的替换自带的、关掉的、`?mods=`、检查不过的跳过并记原因
- 用 zip 里的 mod 和一个数据包完整启动一次（`setMods` 后加载游戏的表）：纹理层的像素等于 PNG 的像素、透明的按镂空、层号超过 255、mod 的配方和数据包的配方（两块泥土 → 4 根木棍）都能合成

浏览器里（Playwright）走了一遍：装 3 个 zip（一个好的 mod、一个数据包、一个纹理名写错的 mod）→ 重新加载 → 出现“游戏没能启动” →
点按钮关掉所有 mod → 游戏打开、菜单显示加载了 0 个 → 打开好的两个、删掉坏的 → 重新加载，方块注册上了、摆出来纹理正确 → 关掉宝石再加载，宝石的方块没有了。

全部测试 283 个，272 个通过、11 个跳过（要原版 jar 或服务端的），0 个失败。

## 十二、还不能做的

- mod 只能写数据，不能写代码：自定义行为（右键方块做什么、每 tick 做什么）、新生物——v16 的脚本 mod
- 数据包只用得上我们已经实现的部分（配方、战利品表、标签、世界生成）；函数（`.mcfunction`）不读，进度、谓词、结构等 JSON 读进来但不起作用
- mod 不能带方块模型（`assets/<ns>/models/`），形状只能用 v14 的几种；有资源包时 mod 方块也用 mod 自己的纹理
- zip 里的文件名按 UTF-8 读；用老的 Windows 工具打包、文件名是 GBK 中文的会乱码（mod 的路径一般是英文，不受影响）
- 装 / 删 mod 要重新加载页面
