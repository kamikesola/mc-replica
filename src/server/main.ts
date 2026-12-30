/**
 * npm run world：不开浏览器，在命令行里开一个世界（v43）。
 *
 *   npm run world -- --seed 42 --world 我的世界
 *   npm run world -- --mods buddy,rubies        不写就是 mods/ 下的全部；--mods= 一个都不要
 *
 *   npm run world -- --port 8000                 开着门（v44）：朋友的浏览器打开打印出来的地址就能进来
 *   npm run world -- --port 8000 --password 芝麻开门 --mode survival --max 4
 *
 * 存在 worlds/ 文件夹里。打字就是命令（/player 小红 join、/time、/help……），stop 存好再关。
 * 网页是 dist/，要先打包一次：npm run build:public。datapacks/ 里放了原版数据的话，两边要一样：
 * 用 npm run build 打包，或者加 --public 不用原版数据
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { setMods } from '../mod/content'
import { lootOnDisk, modsOnDisk, root } from './files'

const { values: o } = parseArgs({
  options: { seed: { type: 'string', default: '42' }, world: { type: 'string', default: 'world' }, settings: { type: 'string', default: '' }, mods: { type: 'string' }, port: { type: 'string' }, password: { type: 'string' }, mode: { type: 'string' }, max: { type: 'string', default: '8' }, public: { type: 'boolean', default: false }, dir: { type: 'string', default: join(root, 'worlds') } }
})
// 和浏览器里的 main.ts 一样两步：先有 mod，再建方块表
if (o.mode && o.mode !== 'creative' && o.mode !== 'survival') throw new Error('--mode 只能是 creative 或者 survival')
const port = o.port === undefined ? null : Number(o.port)
if (port !== null && !(Number.isInteger(port) && port >= 0 && port < 65536)) throw new Error(`端口不对：${o.port}`)
setMods(modsOnDisk(o.mods?.split(',').filter(Boolean)))
const [{ Host }, { ThreadCrew }, { FolderStore }, { offerLoot }] = await Promise.all([import('./host'), import('./threads'), import('./folderStore'), import('../items/lootLoader')])
if (!o.public) offerLoot(lootOnDisk())

const say = (text: string) => console.log(text)
const crew = new ThreadCrew(undefined, o.public)
const host = await Host.open({ crew, store: new FolderStore(o.dir), id: o.world, seed: o.seed, settings: o.settings, say, ...(port === null ? {} : { guests: { key: o.password, most: Number(o.max), mode: o.mode as 'creative' | 'survival' | undefined } }) })
const { info } = host.terrain
say(`打开了 ${o.world}：种子 ${info!.seed}，${info!.settings}，${crew.size} 个线程在造地形`)
host.start()
if (port !== null) {
  const { openSite, addresses } = await import('./site')
  const dist = join(root, 'dist')
  const site = await openSite({ port, dist, admit: (link) => host.door!.admit(link) })
  if (!existsSync(join(dist, 'index.html'))) say('还没有网页：先运行 npm run build:public，再重新开')
  say(`门开着，浏览器打开：\n${addresses((site.address() as { port: number }).port).map((a) => `  ${a}`).join('\n')}`)
}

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
