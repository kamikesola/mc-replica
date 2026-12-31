import { PLAYER_ID } from './me'
import { Person, still, type Intent } from './person'
import type { Vec3 } from './physics'
import type { Realm } from './realm'
import { Inventory } from '../items/inventory'
import type { PuppetHandle } from '../mod/script'
import type { PlayerSave, SavedPerson } from '../save/store'

/** 离多远算跟上了；离多远要跑起来 */
const [CLOSE, FAR] = [2.5, 7]
/** 死了以后躺多久自己回来（tick）：没有人替他点“重生” */
const LIE = 40

/** 谁替一个人拿主意：每 tick 动之前问一次，把想干什么写进 p.input、往哪看写进 p.head */
export interface Brain {
  think(p: Person): void
  /** v43：拿主意的在线的另一头（net/door.ts）：来做客的，存档的时候和主人家的人分开记 */
  readonly remote?: boolean
  /** v46：来做客的，一个来回多少毫秒 */
  readonly ping?: number
}

/**
 * 没有人坐在键盘前的那种玩家（v42）：命令 /player 和 mod 告诉他做什么，他就一直做。
 *
 * 他和坐在键盘前的人走同一套代码：一样会饿、会摔、会被僵尸打，挖方块一样要时间。这里只有“按键”，没有一条规则。
 * 以后联机，别人的电脑也只是换一种方式往 Person.input 里写
 */
export class Puppet implements Brain, PuppetHandle {
  constructor(private readonly p: Person) {}

  /** 一直按着的键 */
  readonly keys: Intent = still()
  /** 跟着谁走 */
  follow: Person | null = null
  /** 一直看着哪 */
  watch: (() => Vec3) | null = null
  private taps: ('left' | 'right')[] = []
  private hop = false
  private lying = 0

  /** 点一下鼠标（下一 tick） */
  click(button: 'left' | 'right'): void {
    this.taps.push(button)
  }
  /** 跳一下 */
  jump(): void {
    this.hop = true
  }
  look(at: Vec3): void {
    this.watch = null
    lookAt(this.p, at)
  }
  select(slot: number): void {
    this.p.slot = slot
  }
  trail(name: string | null): void {
    const to = name === null ? null : this.p.realm.everyone.find((o) => o.name === name && o !== this.p)
    if (to === undefined) throw new Error(`没有 ${name} 这个人`)
    this.follow = to
  }

  /** 什么都不干了 */
  stop(): void {
    Object.assign(this.keys, still())
    this.follow = this.watch = null
    this.taps = []
  }

  think(p: Person): void {
    if (p.vitals.dead) {
      Object.assign(p.input, still())
      if (++this.lying >= LIE) {
        this.lying = 0
        p.respawn()
      }
      return
    }
    this.lying = 0
    Object.assign(p.input, this.keys)
    if (this.hop) p.input.jump = true
    this.hop = false
    if (this.follow) this.chase(p, this.follow)
    if (this.watch) lookAt(p, this.watch())
    p.aim.update(1)
    for (const b of this.taps) b === 'left' ? p.leftClick() : p.rightTap()
    this.taps = []
    // 创造模式按着左键：点一下挖一块，每 5 tick 一次（原版 destroyDelay）
    if (this.keys.dig && p.mode === 'creative' && p.realm.terrain.gameTick % 5 === 0) p.leftClick()
  }

  /** 朝着他走：近了就停，远了就跑；前面有坎、在水里就跳 */
  private chase(p: Person, to: Person): void {
    if (!p.realm.people.includes(to) || to.vitals.dead) return
    const [a, b] = [p.player, to.player]
    lookAt(p, { x: b.pos.x, y: b.pos.y + to.eye, z: b.pos.z })
    const d = Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z)
    if (d <= CLOSE) return
    p.input.forward = 1
    p.input.sprint = d > FAR
    p.input.jump ||= (a.horizontalCollision && a.onGround) || a.inWater
  }
}

/** 转过去看着这一点 */
export function lookAt(p: Person, at: Vec3): void {
  const e = p.eyePosition
  const [dx, dy, dz] = [at.x - e.x, at.y - e.y, at.z - e.z]
  const flat = Math.hypot(dx, dz)
  if (flat < 1e-6 && Math.abs(dy) < 1e-6) return
  p.head.rotation.set(Math.atan2(dy, flat), flat < 1e-6 ? p.head.rotation.y : Math.atan2(-dx, -dz), 0)
}

/** 名字：字母、数字、下划线、汉字，最多 16 个（原版只有前三种） */
const NAME = /^[\w\u4e00-\u9fff]{1,16}$/

/** 叫一个人来，站在 at；名字用过了、不合规矩就报错 */
export function invite(realm: Realm, name: string, at: Vec3, mode: Person['mode']): Person {
  if (!NAME.test(name)) throw new Error(`名字只能用字母、数字、下划线和汉字，最多 16 个：${name}`)
  if (name === PLAYER_ID) throw new Error(`不能叫 ${PLAYER_ID}，坐在键盘前的人用着这个`)
  if (realm.everyone.some((p) => p.id === name)) throw new Error(`${name} 已经在了`)
  const p = seat(realm, name)
  p.setMode(mode)
  p.resume = { ...at, yaw: 0, pitch: 0, flying: false }
  arrive(p)
  return p
}

/** v44：来一个人，站在世界的出生点（没有主人的世界） */
export function arriveFresh(realm: Realm, name: string, mode: Person['mode']): Person {
  if (!NAME.test(name)) throw new Error(`名字只能用字母、数字、下划线和汉字，最多 16 个：${name}`)
  if (name === PLAYER_ID) throw new Error(`不能叫 ${PLAYER_ID}`)
  const p = seat(realm, name)
  p.setMode(mode)
  arrive(p)
  return p
}

/** 走了：手上、身上的东西跟着他走（没有存起来），原版是存在 playerdata 里 */
export function farewell(p: Person): boolean {
  const { realm } = p
  if (!realm.part(p)) return false
  realm.scripts?.listens('leave') && p.scripts!.emit('leave', { name: p.name })
  realm.say(`${p.name}离开了游戏`, 'chat')
  return true
}

function seat(realm: Realm, name: string): Person {
  const p = new Person(realm, name, name)
  p.brain = new Puppet(p)
  return realm.join(p)
}
function arrive(p: Person): void {
  const { realm } = p
  realm.scripts?.listens('join') && p.scripts!.emit('join', { name: p.name })
  realm.say(`${p.name}加入了游戏`, 'chat')
}

// ---------------------------------------------------------------- 存档

export function savePeople(realm: Realm): SavedPerson[] {
  return realm.everyone.filter((p) => p !== realm.home && !p.brain?.remote).map(packPerson)
}
/** 背包里的东西；v45：正拿在鼠标上的、摆在合成格子和铁砧上的也算，这时候关掉网页不会丢 */
export function belongings(p: Person): SavedPerson['inventory'] {
  const { loose } = p.desk
  if (!loose.length) return p.inventory.toJSON()
  const all = new Inventory()
  all.load(p.inventory.toJSON())
  for (const st of loose) all.addStack(st)
  return all.toJSON()
}
/** 一个人收起来（v43：做客的走了也这样留着） */
export function packPerson(p: Person): SavedPerson {
  const { from } = p.journey
  return {
    name: p.name,
    dimension: from?.dimension ?? p.dimension,
    mode: p.mode,
    inventory: belongings(p),
    at: from ? { ...p.saveState, ...place(from.at) } : p.spawned || !p.resume ? p.saveState : { ...p.saveState, ...p.resume }
  }
}
/** 只要在哪、朝哪；血、经验这些以现在的为准 */
export function place({ x, y, z, yaw, pitch, flying, gliding }: PlayerSave): PlayerSave {
  return { x, y, z, yaw, pitch, flying, ...(gliding ? { gliding } : {}) }
}

/** 收起来的人回来；认不得的名字、和别人重名的返回 null */
export function unpackPerson(realm: Realm, s: SavedPerson, greet = false): Person | null {
  if (!NAME.test(s.name) || s.name === PLAYER_ID || realm.everyone.some((p) => p.id === s.name)) return null
  const p = seat(realm, s.name)
  p.setMode(s.mode)
  p.dimension = s.dimension
  p.inventory.load(s.inventory)
  p.restore(s.at)
  if (greet) arrive(p)
  return p
}

/** 读档：上次在的人都回来 */
export function recallPeople(realm: Realm, list: readonly SavedPerson[] = []): void {
  for (const s of list) unpackPerson(realm, s)
}

/** 来做过客、现在不在的人（v43）：这会儿正在做客的也算，存档的时候他们还没走 */
export function saveAbsent(realm: Realm): SavedPerson[] {
  const here = realm.everyone.filter((p) => p.brain?.remote).map(packPerson)
  return [...[...realm.absent.values()].filter((s) => !here.some((h) => h.name === s.name)), ...here]
}
