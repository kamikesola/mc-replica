/**
 * npm run world：不开浏览器，在命令行里开一个世界（v43）。
 *
 *   npm run world -- --seed 42 --world 我的世界
 *   npm run world -- --mods buddy,rubies        不写就是 mods/ 下的全部；--mods= 一个都不要
 *
 * 存在 worlds/ 文件夹里。打字就是命令（/player 小红 join、/time、/help……），stop 存好再关。
 * 还没有门：别的电脑要到 v44 才能连进来
 */
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { setMods } from '../mod/content'
import { lootOnDisk, modsOnDisk, root } from './files'

const { values: o } = parseArgs({
  options: { seed: { type: 'string', default: '42' }, world: { type: 'string', default: 'world' }, settings: { type: 'string', default: '' }, mods: { type: 'string' }, dir: { type: 'string', default: join(root, 'worlds') } }
})
// 和浏览器里的 main.ts 一样两步：先有 mod，再建方块表
setMods(modsOnDisk(o.mods?.split(',').filter(Boolean)))
const [{ Host }, { ThreadCrew }, { FolderStore }, { offerLoot }] = await Promise.all([import('./host'), import('./threads'), import('./folderStore'), import('../items/lootLoader')])
offerLoot(lootOnDisk())

const say = (text: string) => console.log(text)
const crew = new ThreadCrew()
const host = await Host.open({ crew, store: new FolderStore(o.dir), id: o.world, seed: o.seed, settings: o.settings, say })
const { info } = host.terrain
say(`打开了 ${o.world}：种子 ${info!.seed}，${info!.settings}，${crew.size} 个线程在造地形`)
host.start()

const saver = setInterval(() => void host.save().catch((e) => console.error('没存上', e)), 10000)
let closing = false
async function stop() {
  if (closing) return
  closing = true
  clearInterval(saver)
  await host.stop()
  await crew.close()
  say('存好了')
  process.exit(0)
}
process.on('SIGINT', () => void stop())

const lines = createInterface({ input: process.stdin })
lines.on('line', (raw) => {
  const text = raw.trim()
  if (text === 'stop') return void stop()
  if (text) for (const l of host.input(text)) say(l)
})
lines.on('close', () => void stop())
