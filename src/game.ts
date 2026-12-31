/**
 * 游戏本体（v14 以前是入口 main.ts）：和原项目一样，把各个模块 new 出来，然后跑动画循环。
 * v14 起由 main.ts 在注册完 mod 以后动态加载（方块表、物品表在模块加载时建好，要先知道有哪些 mod）。
 *
 *   Core     场景、相机、渲染器
 *   Player   玩家状态（位置、速度、姿势）和原版物理常数
 *   Terrain  区块的生成 / 加载 / 卸载 / 读写方块（生成在 Worker 里，用的是 v0 的原版密度函数）
 *   Control  键盘、鼠标、相机；里面的 realm 是世界，me 是现在操作的人（v42）
 *   UI       菜单、准星、物品栏、F3、噪声图
 *   Sky      天空、太阳月亮星星、光照贴图、雾的颜色（v6）
 *   ScriptHost  mod 脚本、随机刻、聊天栏的命令（v16）
 *
 * 每一帧：Control 让世界往前走 → Terrain 按玩家位置加载区块 → UI 刷新 → 按时间更新天空和光照贴图 → 先画天空、再画地形
 */
import * as THREE from 'three'
import './items/lootFiles'
import { openInto, openSide, travel, writeOut } from './control/session'
import Control from './control'
import Core from './core'
import Player from './player'
import Sky from './sky'
import Terrain from './terrain'
import { follow } from './follow'
import type { Realm } from './control/realm'
import UI from './ui'
import { Clouds } from './sky/clouds'
import { cloudColor, timeOfDay } from './sky/formulas'
import { LightningRenderer, RainRenderer } from './weather/render'
import { IdbStore, MemoryStore } from './save/store'
import { CrackOverlay, ItemRenderer } from './items/render'
import { BoatRenderer, FirstPersonShield, TridentRenderer } from './entity/gearRender'
import { RopeRenderer } from './entity/ropeRender'
import { ArrowRenderer, CartRenderer, ExplosionFx, FallingRenderer, HookRenderers, MobRenderer, OrbRenderer, PistonRenderer, PuffFx, SparkleFx, SweepFx, ThrownRenderer, TntRenderer } from './entity/render'
import { CityRenderer } from './entity/cityRender'
import { DragonRenderer } from './entity/dragon/render'
import { SkullRenderer } from './wither/render'
import { BeamRenderer } from './beacon/render'
import { PeopleRenderer } from './entity/playerRender'
import { WorldSave } from './save/WorldSave'
import type { Dimension } from './save/dimension'
import { fullStateName, parseState } from './terrain/blocks'
import { SwirlFx } from './entity/swirls'
import { modCatalog, mods } from './mod/content'
import { ScriptHost } from './mod/script'
import { liveSound } from './sound/live'
import { Door } from './net/door'
import { Mirror } from './net/mirror'
import { dial, listen } from './net/windows'
import { invite, reply } from './net/rtc'
import { call } from './net/socket'
import type { Link } from './net/messages'
import type { WorldInfo } from './terrain/worker/protocol'

import './style.css'

const core = new Core()
const camera = core.camera
const scene = core.scene
const renderer = core.renderer

const player = new Player()
/** 第一片地；Worker、材质、资源包都在它那里 */
const ground = new Terrain(scene, camera)
const control = new Control(scene, camera, player, ground)
const { worlds } = control
/** 屏幕上的那一片（v47）：人去了别的维度，它就是那边的 */
const terrain = follow(() => control.realm.terrain as Terrain)
const sky = new Sky()
// v8：存档放在浏览器的 IndexedDB 里
const store = new IdbStore()
const ui = new UI(core, terrain, control, sky, store)

// v16：mod 脚本。游戏的表都建好了、界面也有了（脚本出错要在聊天栏里显示），在打开世界之前运行
const scripts = new ScriptHost(worlds.bridge.scriptBridge())
scripts.onError = (mod, where, message) => {
  const c = modCatalog().find((x) => x.id === mod)
  if (c && !c.scriptError) {
    c.scriptError = `${where}：${message}`
    ui.renderMods()
  }
}
/** 到别人的世界里做客（net/mirror.ts）：?join= 同一台电脑的另一个窗口（v43），#invite= 朋友的邀请链接，?server= 自己开的服务器（v44） */
const guestOf = ((q: URLSearchParams) => {
  const code = /^#invite=(.+)$/.exec(location.hash)?.[1]
  return code ? { invite: code } : q.get('join') ? { room: q.get('join')! } : q.has('server') ? { server: q.get('server')! } : null
})(new URLSearchParams(location.search))
// 游戏开着的时候在地址栏里贴邀请链接：只换了 # 后面的，浏览器不会重新打开
window.addEventListener('hashchange', () => location.hash.startsWith('#invite=') && location.reload())
if (!guestOf) {
  scripts.load(mods())
  control.scripts = scripts
  ui.scripts = scripts
}

// v8：存档。地址栏 ?world=<id> 打开一个存档；没有的话按 ?seed=&settings= 打开（或新建）这个种子的默认世界

/** 存不了的时候世界只在内存里（v28：去别的维度也要先把这边收起来，所以总得有个地方放） */
let volatile = false
async function memoryWorld(seed: string, settings: string) {
  volatile = true
  const m = new MemoryStore()
  await WorldSave.ensure(m, { id: 'memory', name: '不保存的世界', seed, settings })
  return WorldSave.open(m, 'memory')
}

async function start() {
  if (guestOf) return visit()
  const q = new URLSearchParams(location.search)
  let opened: Awaited<ReturnType<typeof WorldSave.open>> = null
  try {
    let id = q.get('world')
    if (!id) {
      const seed = q.get('seed') ?? '42'
      const settings = q.get('settings') ?? ''
      id = `default:${seed}:${settings}`
      await WorldSave.ensure(store, { id, name: `种子 ${seed}${settings ? ' · ' + settings.replace('minecraft:', '') : ''}`, seed, settings })
    }
    opened = await WorldSave.open(store, id)
    if (!opened) ui.saves.warn(`没有找到存档 ${id}，这次不会保存`)
  } catch (e) {
    // 隐私模式等情况下 IndexedDB 不能用：照常玩，只是不保存
    console.error(e)
    ui.saves.warn('浏览器不让用 IndexedDB，这次不会保存')
  }
  opened ??= await memoryWorld(q.get('seed') ?? '42', q.get('settings') ?? '')
  const info = await openInto(control.realm, opened!)
  sky.setDimension(info.settings)
  ui.onWorldReady(info)
  ui.initDoor(openWindow, writeInvite)
}
start()

// ---------------------------------------------------------------- 一起玩（v43 两个窗口，v44 两台电脑）

/** 开着的门：第一次请人的时候才有 */
let door: Door | null = null
function openDoor(): Door {
  if (door) return door
  door = new Door(control.realm)
  const d = door
  d.onChange = () => ui.doorStatus(d.people)
  ui.f3.traffic = { what: '说给客人听', total: () => d.sent }
  window.addEventListener('pagehide', () => d.close())
  // 主人说的话客人也听得见
  ui.scripts = { input: (text) => d.hostSays(text, scripts.input(text)) }
  keepBeating()
  return d
}
/** 客人那边要带上的：装的 mod 得一样 */
function guestQuery(more: Record<string, string> = {}): URLSearchParams {
  const q = new URLSearchParams(more)
  const only = new URLSearchParams(location.search).get('mods')
  if (only !== null) q.set('mods', only)
  return q
}

let myRoom = ''
function openWindow(name: string): void {
  const d = openDoor()
  if (!myRoom) {
    myRoom = Math.random().toString(36).slice(2, 10)
    listen(myRoom, (link) => d.admit(link))
  }
  const q = guestQuery({ join: myRoom, name, distance: String(terrain.distance) })
  if (!window.open(`${location.pathname}?${q}`, '_blank', 'width=960,height=600')) ui.doorStatus(['（浏览器拦住了弹出的窗口，请允许以后再点一次）'])
}

/** ?stun=主机:端口：换一个问地址的地方；空着就是不问，只连局域网 */
const stun = new URLSearchParams(location.search).get('stun')

async function writeInvite() {
  const d = openDoor()
  const i = await invite((link) => d.admit(link), stun)
  const q = guestQuery().toString()
  return { link: `${location.origin}${location.pathname}${q ? '?' + q : ''}#invite=${i.code}`, outside: i.outside, accept: i.accept }
}

/** 做客：世界不是自己的，主人说什么样就什么样 */
async function visit(): Promise<void> {
  const g = guestOf!
  const q = new URLSearchParams(location.search)
  await terrain.loadModels()
  const { packs } = await terrain.pool.broadcast('init', { seed: '0', settings: '' })
  if ('room' in g) return enter(dial(g.room!), q.get('name') ?? '小红', packs)
  ui.askVisit({ key: 'server' in g }, async (name, key) => {
    if ('server' in g) {
      // ?server 空着就是打开这个网页的那台
      const link = await call(g.server || location.origin.replace(/^http/, 'ws') + '/')
      ui.visitReady()
      return enter(link, name, packs, key, true)
    }
    const r = await reply(g.invite!, stun)
    ui.showReply(r.reply, r.outside)
    const link = await r.link
    ui.visitReady()
    enter(link, name, packs)
  })
}

function enter(link: Link, name: string, packs: WorldInfo['packs'], key?: string, again = false): void {
  ui.visit(name)
  const mirror = new Mirror(control.realm, link, name)
  ui.scripts = { input: (text) => (mirror.chat(text), []) }
  ui.f3.traffic = { what: '听主人说', total: () => mirror.received, ping: () => mirror.ping }
  let first = true
  mirror.onOpen = async (seed, settings) => {
    const info = await terrain.init(seed, settings)
    sky.setDimension(info.settings)
    first ? ui.onWorldReady(info) : ui.onDimension(info)
    first = false
    return info
  }
  mirror.onPaused = (paused, you) => paused && ui.chat(you ? '正在去别的维度……' : '主人去了别的维度，等他回来')
  mirror.onEnd = (why) => ui.visitEnded(why, again)
  window.addEventListener('pagehide', () => mirror.leave())
  mirror.knock(packs, key)
  keepBeating()
}

/**
 * 两个窗口的时候，看不见的那个也得接着走：浏览器不给藏起来的页面画画，它的定时器也慢成一秒一次，
 * 只有 Worker 的定时器照常。所以藏起来以后让一个小 Worker 数拍子
 */
function keepBeating(): void {
  const metronome = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50)'], { type: 'text/javascript' })))
  let last = performance.now()
  metronome.onmessage = () => {
    const now = performance.now()
    if (document.hidden) {
      control.update((now - last) / 1000)
      worlds.update()
    }
    last = now
  }
}

/** 自动保存（v8）：每 10 秒一次，切到别的标签页、关掉页面时也存一次 */
function save() {
  // 换到一半不存；v47：自己还在路上，别人在的那几个世界照存
  if (!terrain.world || !(control.spawned || worlds.busyWithout(control.me))) return
  writeOut(control.realm)
    .then(() => !volatile && ui.saves.saved())
    .catch((e) => console.error('保存失败', e))
}
/** 去另一个维度（crossing.leave 调的） */
worlds.onTravel = (to: Dimension, realm: Realm) => {
  const mine = () => control.realm === realm
  if (mine()) ui.leaveWorld()
  return travel(realm, to, (info) => mine() && arrived(info))
}
function arrived(info: WorldInfo): void {
  sky.setDimension(info.settings)
  ui.onDimension(info)
}
// v47：有人留在这边、或者那边已经有人了：几个维度一起开着，屏幕上是自己在的那个。做客的时候不用，主人那边会开
if (!guestOf) worlds.opener = (to) => openSide(worlds, to, new Terrain(scene, camera, ground))
worlds.onLeave.push((p) => p === control.me && ui.leaveWorld())
worlds.onShow = (from, to) => {
  const [a, b] = [from.terrain, to.terrain] as Terrain[]
  a.hide()
  b.distance = a.distance
  b.show()
  arrived(b.info!)
}
// 有方块正往下掉就等它们掉完，最多等 5 秒
let waited = 0
setInterval(() => {
  if (++waited < 10 || (control.entities.falling.length && waited < 15)) return
  waited = 0
  save()
}, 1000)
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save())
window.addEventListener('pagehide', save)

/** 每半秒问一次 Worker：玩家周围群系的天空色、雾色（群系不会变得很快） */
let skyQuery = 0
let biomeHere = ''
function refreshBiomeColors(now: number) {
  if (!terrain.info || now - skyQuery < 500) return
  skyQuery = now
  const p = camera.position
  terrain.pool.call('skyColors', { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) }).then((r) => {
    sky.biomeSky = r.sky
    sky.biomeFog = r.fog
    biomeHere = r.biome
  })
}

// v10：地上的物品、裂纹
const items = new ItemRenderer(core.scene, terrain)
const crack = new CrackOverlay(core.scene, terrain)
// v11：动物；v11.1：怪物、箭、爆炸的烟
const mobs = new MobRenderer(core.scene, terrain)
const arrows = new ArrowRenderer(core.scene, terrain)
// v33：第三人称的自己；背包里的人像也用 mobs 的贴图
const people = new PeopleRenderer(core.scene, terrain, mobs)
ui.mobs = mobs
// v35：末影龙、末影水晶
const dragons = new DragonRenderer(core.scene, terrain, mobs)
// v36：展示框、潜影贝的导弹、烟花；烟花尾巴上的火星
const city = new CityRenderer(core.scene, terrain, mobs)
const explosions = new ExplosionFx(core.scene)
// v18：经验球、扔出去的东西、小心心
const orbs = new OrbRenderer(core.scene, terrain)
const thrown = new ThrownRenderer(core.scene, terrain)
const sparkles = new SparkleFx(core.scene)
// v41：凋灵的头颅、信标的光柱
const skulls = new SkullRenderer(core.scene, mobs)
const beams = new BeamRenderer(core.scene, terrain)
// v19：横扫的刀光
const sweeps = new SweepFx(core.scene)
// v21：点着的 TNT、浮标和鱼线、烟和水花
const tnts = new TntRenderer(core.scene, terrain)
// v22：往下掉的沙子
const falling = new FallingRenderer(core.scene, terrain)
// v25：矿车
const carts = new CartRenderer(core.scene, terrain, mobs)
// v38：船、扔出去的三叉戟、第一人称的盾牌
const boats = new BoatRenderer(core.scene, terrain, mobs)
const tridents = new TridentRenderer(core.scene, terrain, mobs)
const shield = new FirstPersonShield(core.scene, terrain, mobs)
// v24：活塞推着走的方块
const pistons = new PistonRenderer(core.scene, terrain)
const hooks = new HookRenderers(core.scene, terrain)
const ropes = new RopeRenderer(core.scene, terrain) // v51
const puffs = new PuffFx(core.scene)

// v26：药水的颜色
const swirls = new SwirlFx(core.scene)
// v28：传送门的紫色小点
const motes = new SwirlFx(core.scene, true)

/** 一个世界里的热闹画出来；不在屏幕上的不画（v47） */
function dress(r: Realm): void {
  const here = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => void (control.realm === r && f(...a))
  r.dragons.onBreath = here((x, y, z, vx, vy, vz) => swirls.drift(x, y, z, 0xc44fd6, vx * 11, vy * 11, vz * 11))
  r.flight.onTrail = here((x, y, z, vx, vy, vz) => swirls.drift(x, y, z, Math.random() < 0.5 ? 0xffd27a : 0xffffff, vx * 8, vy * 8, vz * 8))
  r.fx.onExplode = here((x, y, z, r) => explosions.add(x, y, z, r))
  r.fx.onSparkle = here((x, y, z, kind) => (kind === 'smoke' ? puffs.add(x, y, z, 'smoke') : sparkles.add(x, y, z, kind)))
  r.fx.onSweep = here((x, y, z) => sweeps.add(x, y, z))
  r.fx.onPuff = here((x, y, z, kind) => puffs.add(x, y, z, kind))
  r.fx.onSwirl = here((x, y, z, color, burst) => swirls.add(x, y, z, color, burst))
  r.fx.onMote = here((x, y, z, dx, dy, dz) => motes.drift(x, y, z, 0xb35cff, dx, dy, dz))
}
dress(control.realm)
worlds.onOpen.push(dress)

// v20：雨雪、闪电、云
const rain = new RainRenderer(core.scene, terrain)
const lightning = new LightningRenderer(core.scene)
const clouds = new Clouds(core.scene)
ui.clouds = clouds

// v37：声音
const sound = liveSound({ control, terrain, camera, scripts, subtitles: document.getElementById('subtitles')!, biome: () => biomeHere })
ui.sounds(sound.engine)

// animation
const clock = new THREE.Clock()
;(function animate() {
  requestAnimationFrame(animate)
  const dt = clock.getDelta()

  control.update(dt)
  worlds.update()
  ui.update(dt)

  // 天空、光照贴图、雾（v6）
  refreshBiomeColors(performance.now())
  const levels = terrain.weather.levels(control.partialTick)
  const f = sky.update(terrain.renderTime(control.partialTick), camera, terrain.distance, terrain.info?.minY ?? -64, levels, control.sight, control.dragons.bar !== null, control.bosses.gloomy)
  // v10：地上的物品、挖方块的裂纹
  items.update(control.drops, control.partialTick, f.lightmap)
  const { steering } = control
  mobs.update(control.entities.mobs, control.partialTick, f.lightmap, steering)
  mobs.updateCages(terrain.cages, control.feet, terrain.gameTick, control.partialTick, f.lightmap)
  people.update(control.realm, control.perspective > 0, camera, control.partialTick, f.lightmap, control.selfPartial, steering)
  dragons.update(control.dragons.list, control.dragons.crystals, control.partialTick, f.lightmap, () => control.dragons.podium)
  city.update(control.frames.list, control.entities.thrown, control.flight.rockets, control.partialTick, terrain.gameTick, f.lightmap)
  arrows.update(control.entities.arrows, control.partialTick, f.lightmap)
  explosions.update(dt * 20)
  orbs.update(control.entities.orbs, control.partialTick, f.lightmap)
  skulls.update(control.entities.thrown, control.partialTick, f.lightmap)
  beams.update(camera.position, terrain.gameTick, control.partialTick)
  thrown.update([...control.entities.thrown, ...control.entities.eyes], control.partialTick, f.lightmap)
  sparkles.update(dt * 20)
  sweeps.update(dt * 20)
  tnts.update(control.entities.tnts, control.partialTick, f.lightmap)
  falling.update(control.entities.falling, control.partialTick)
  carts.update(control.entities.carts, control.partialTick, f.lightmap)
  boats.update(control.entities.boats, control.partialTick, f.lightmap, steering)
  tridents.update(control.entities.tridents, control.partialTick, f.lightmap)
  shield.update(control, camera, dt, f.lightmap)
  pistons.update(control.partialTick)
  hooks.update(control.realm.people, control.partialTick, camera, f.lightmap, (p) => people.hand(p))
  ropes.update(control.realm, control.partialTick, camera, f.lightmap, (p) => people.hand(p))
  puffs.update(dt * 20)
  swirls.update(dt * 20)
  motes.update(dt * 20)
  crack.update(control.me.work.mining)
  core.setAirFog(f.color, f.start, f.end)
  // v20：天气。眼睛在水里也看得到水面外的雨；雾用现在这一刻的（水里是蓝的）
  const fog = core.scene.fog as THREE.Fog
  const partial = control.partialTick
  rain.update({ camera, tick: terrain.gameTick, partial, rain: levels.rain, lightmap: f.lightmap, fog })
  lightning.update(terrain.weather.bolts)
  clouds.update(camera.position, terrain.gameTick + partial, cloudColor(timeOfDay(terrain.renderTime(partial)), levels), Math.max(256, terrain.distance * 16), sky.dim === 'overworld' && core.medium === 'air' && !control.sight.blind)
  terrain.materials.setLightmap(f.lightmap, sky.dim === 'nether')

  sound.frame() // v37
  sky.render(renderer, camera, core.fogColor, core.medium === 'air' && !control.sight.blind)
  renderer.clearDepth()
  renderer.render(scene, camera)
})()

// 方便在浏览器控制台里调试：game.terrain.getBlock(0, 64, 0)
Object.assign(window, { game: { clouds, core, player, terrain, control, ui, sky, store, save, parseState, fullStateName, scripts, sound } })
