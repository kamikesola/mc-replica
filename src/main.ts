/**
 * 入口（v14）：两步启动。
 *
 *   1. 读 mod（mods/ 下，地址栏 ?mods= 可以挑），交给 mod/content.ts
 *   2. 再加载游戏本体 game.ts：方块、物品、标签、纹理、配方……这些表在模块加载时建好，原版先注册，mod 接在后面
 *
 * 地形 Worker 也是一样的两步（terrain/worker/generate.ts）：先收到同一份 mod 列表，再加载 Worker 的代码。
 * 所以这个文件只能 import mod/ 下的两个文件，不能 import 任何游戏模块。
 */
import { setMods } from './mod/content'
import { bundledMods, selectMods } from './mod/loader'

setMods(selectMods(bundledMods(), new URLSearchParams(location.search).get('mods')))
await import('./game')
