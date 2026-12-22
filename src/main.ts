/**
 * 入口（v14）：两步启动。
 *
 *   1. 读 mod，交给 mod/content.ts：仓库 mods/ 下自带的 + 在游戏里装的（v15，存在浏览器里），去掉关掉的，地址栏 ?mods= 可以再挑
 *   2. 再加载游戏本体 game.ts：方块、物品、标签、纹理、配方……这些表在模块加载时建好，原版先注册，mod 接在后面
 *
 * 地形 Worker 也是一样的两步（terrain/worker/generate.ts）：先收到同一份 mod 列表，再加载 Worker 的代码。
 * 所以这个文件只能 import mod/ 下的文件，不能 import 任何游戏模块。
 *
 * v15：mod 写错了也不能让游戏打不开——检查不过的 mod 跳过（菜单里显示原因）；游戏本体加载失败时显示错误和“关掉所有 mod”按钮。
 */
import { setModCatalog, setMods } from './mod/content'
import { bundledMods } from './mod/loader'
import { chooseMods } from './mod/boot'
import { disableAll, disabledMods, installedMods, type InstalledMod } from './mod/storage'

let installed: InstalledMod[] = []
try {
  installed = await installedMods()
} catch (e) {
  console.warn('读不了装的 mod（IndexedDB 不可用？）', e)
}
const { mods, catalog } = chooseMods(bundledMods(), installed, disabledMods(), new URLSearchParams(location.search).get('mods'))
setMods(mods)
setModCatalog(catalog)

try {
  await import('./game')
} catch (e) {
  console.error(e)
  showBootError(e as Error, mods.map((m) => m.manifest.id))
}

/** 游戏没加载起来：大概率是某个 mod 的问题，给一个关掉所有 mod 再试的按钮 */
function showBootError(e: Error, ids: string[]): void {
  // 样式写在这里：style.css 是 game.ts 引入的，它没加载起来时样式也没有
  const box = document.createElement('div')
  box.id = 'bootError'
  box.style.cssText = 'position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.85);color:#eee;font-family:sans-serif'
  box.innerHTML = `<div style="max-width:640px;padding:24px;background:#222;border-radius:8px"><h1>游戏没能启动</h1><pre style="white-space:pre-wrap;color:#f88"></pre>
    <p>${ids.length ? `加载了 ${ids.length} 个 mod（${ids.join('、')}），可能是其中某个有问题。` : '没有加载 mod。'}</p>
    ${ids.length ? '<button style="padding:8px 16px;font-size:16px">关掉所有 mod 并重新加载</button>' : ''}</div>`
  box.querySelector('pre')!.textContent = e.message
  box.querySelector('button')?.addEventListener('click', () => {
    disableAll(ids)
    location.reload()
  })
  document.body.append(box)
}
