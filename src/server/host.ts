import { Person } from '../control/person'
import { Puppet } from '../control/puppet'
import { Realm } from '../control/realm'
import { openInto, openSide, travel, writeOut } from '../control/session'
import type { Worlds } from '../control/worlds'
import { mods } from '../mod/content'
import { ScriptHost } from '../mod/script'
import { PLAYER_ID } from '../control/me'
import { Door } from '../net/door'
import { WorldSave } from '../save/WorldSave'
import type { SaveStore } from '../save/store'
import Ground, { type Crew } from '../terrain/ground'

/** 一个 tick 多少毫秒 */
const TICK = 50
/** 落后太多就不补了（电脑睡着了再醒来），和原版一样 */
const BEHIND = 2000

/**
 * 没有画面、没有键盘的游戏（v43）：在 node 里开一个世界，一秒走 20 下。
 *
 * 跑的是和浏览器里同一个 Realm、同一片 Ground，这里只管开门、关门和看钟。
 * 存档的主人也在里面，只是没有人坐在键盘前，他就站着；/player 照样能叫别人来
 */
export class Host {
  readonly worlds: Worlds
  /** 只开着一个的时候就是它；开着几个的时候是第一个来的人在的那个（v47） */
  get realm(): Realm {
    return this.worlds.shown
  }
  get terrain(): Ground {
    return this.realm.terrain
  }
  private timer: ReturnType<typeof setTimeout> | null = null
  private saving: Promise<void> = Promise.resolve()
  /** 最近一个 tick 花了多少毫秒 */
  lastMs = 0

  /** 门（v44）：开着服务器的时候才有 */
  readonly door: Door | null

  private constructor(
    crew: Crew,
    guests: { key?: string; most?: number } | null,
    /** 有人说话、有人来去 */
    say: (text: string) => void
  ) {
    const realm = new Realm(new Ground(crew))
    this.worlds = realm.worlds
    const me = realm.join(new Person(realm, PLAYER_ID, '玩家'))
    me.brain = new Puppet(me)
    // 开着服务器：主人不进去，谁先来谁带头
    this.worlds.vacant = guests !== null
    this.door = guests ? new Door(realm, guests) : null
    me.onMessage = (text, where) => where === 'chat' && say(text)
    const scripts = new ScriptHost(this.worlds.bridge.scriptBridge())
    scripts.onError = (mod, where, message) => say(`mod ${mod} 出错了（${where}）：${message}`)
    scripts.load(mods())
    this.worlds.scripts = scripts
    this.worlds.onTravel = (to, realm) => travel(realm, to)
    this.worlds.opener = (to) => openSide(this.worlds, to, new Ground(crew.room()))
  }

  static async open(o: { crew: Crew; store: SaveStore; id: string; seed: string; settings?: string; say?: (text: string) => void; /** v44：让人进来 */ guests?: { key?: string; most?: number; mode?: 'creative' | 'survival' } }): Promise<Host> {
    const host = new Host(o.crew, o.guests ?? null, o.say ?? (() => {}))
    await WorldSave.ensure(o.store, { id: o.id, name: o.id, seed: o.seed, settings: o.settings ?? '' })
    await openInto(host.realm, (await WorldSave.open(o.store, o.id))!)
    if (o.guests?.mode) host.realm.home.setMode(o.guests.mode)
    return host
  }

  /** 站好了没有：脚下的区块加载完、找到地方站了，世界才动 */
  get ready(): boolean {
    return this.worlds.everyone.some((p) => p.spawned) || (this.nobody && !!this.terrain.info)
  }

  /** 开着服务器，里面一个人都没有 */
  private get nobody(): boolean {
    return this.worlds.vacant && this.worlds.everyone.length <= 1
  }

  /** 走一下 */
  tick(): void {
    const t0 = performance.now()
    if (this.nobody) this.rest()
    else {
      this.worlds.tick()
      this.worlds.depart()
    }
    this.worlds.update()
    this.lastMs = performance.now() - t0
  }

  /** 一个人都没有：世界停着。带头的把世界带去了别的维度才走的，先回来，下一个人好站在出生点 */
  private rest(): void {
    const { crossing } = this.realm
    if (crossing.travelling || this.worlds.realms.length > 1 || !this.terrain.info || this.terrain.dimension === crossing.spawnDimension) return
    this.worlds.turn(this.realm, crossing.spawnDimension)
  }

  /** 开始走，一秒 20 下 */
  start(): void {
    if (this.timer) return
    let next = performance.now()
    const beat = () => {
      const now = performance.now()
      if (now - next > BEHIND) next = now
      for (; next <= now; next += TICK) this.tick()
      this.timer = setTimeout(beat, Math.max(0, next - performance.now()))
    }
    beat()
  }

  save(): Promise<void> {
    if (!this.ready) return this.saving
    return (this.saving = this.saving.then(() => writeOut(this.realm)))
  }

  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    await this.save()
    this.door?.close('服务器关了')
  }

  /** 当作主人说的：斜杠开头是命令。返回要显示的几行 */
  input(text: string): string[] {
    return this.realm.scripts!.input(text)
  }
}
