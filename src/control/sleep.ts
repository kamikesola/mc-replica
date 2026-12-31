import type { RespawnPoint } from '../save/store'
import { BlockType, propOf, withState } from '../terrain/blocks'
import { vanillaYaw } from '../terrain/placement'
import { Monster } from '../entity/monster'
import { bedAt, bedWorks, checkSleep, fallbackStandUp, findStandUpPosition, footOf, isBed, lookAtYaw, PLAYER_BODY, SET_SPAWN_MESSAGE, SLEEP_MESSAGES, sleepPos, tickSleepCounter, DEEP_SLEEP, type BedState, type Facing } from '../player/bed'
import { AABB } from './physics'
import type { Person } from './person'

/** 一个人和床（v13，v42 从 Control 里搬出来；规则在 player/bed.ts）：睡下、起来、重生点。天什么时候亮看所有人，在 Realm 里 */
export class Sleep {
  constructor(private readonly me: Person) {}


  /** 正在睡的床：床头的位置和朝向；null 是醒着 */
  sleeping: { head: [number, number, number]; facing: Facing } | null = null
  /** 原版 sleepCounter：睡着时 0 → 100（屏幕慢慢变暗）；被叫醒后从 100 数到 110（淡出） */
  sleepCounter = 0
  /** 重生点（原版 respawnPosition + respawnAngle）：床头的位置，设的时候人脸朝哪（原版角度） */
  respawnPoint: RespawnPoint | null = null
  /** 死了以后要去床边重生：等那边的区块加载好再找站的地方 */
  returning: RespawnPoint | null = null

  /** 右键床（原版 BedBlock.useWithoutItem） */
  useBed(x: number, y: number, z: number): void {
    const b = bedAt(this.me.realm.world, x, y, z)
    if (!b) return
    // 下界、末地：床（两半都）没了，在床头那一格的中心爆炸，威力 5，带火（原版“刻意的游戏设计”）
    if (!bedWorks(this.me.terrain.info?.settings ?? '')) {
      const [fx, fy, fz] = footOf(b)
      this.me.realm.setAndUpdate(b.head[0], b.head[1], b.head[2], BlockType.air)
      if (isBed(this.me.realm.world.block(fx, fy, fz))) this.me.realm.setAndUpdate(fx, fy, fz, BlockType.air)
      this.me.realm.blast.explode(null, b.head[0] + 0.5, b.head[1] + 0.5, b.head[2] + 0.5, 5, { fire: true, damage: 'bad_respawn_point' })
      return
    }
    if (b.occupied) {
      this.me.onMessage?.(SLEEP_MESSAGES.occupied, 'actionbar')
      return
    }
    if (this.sleeping || this.me.vitals.dead) return
    // 史莱姆不算（原版只看 Monster 类，史莱姆不是）
    const monsters = this.me.entities.mobs.filter((m) => m instanceof Monster && m.evil && m.kind !== 'slime' && !m.dead).map((m) => AABB.body(m.pos, m.body.body.width, m.body.body.height))
    const { problem, setSpawn } = checkSleep(this.me.realm.world, b, { natural: true, isDay: this.me.realm.isDay, creative: this.me.mode === 'creative', pos: this.me.player.pos, monsters })
    if (setSpawn) this.setRespawn(b.head)
    if (problem) {
      if (SLEEP_MESSAGES[problem]) this.me.onMessage?.(SLEEP_MESSAGES[problem], 'actionbar')
      return
    }
    this.startSleeping(b)
  }

  /** 原版 ServerPlayer.setRespawnPosition：换了位置才提示“已设置重生点”；朝向每次都更新 */
  setRespawn(head: [number, number, number]): void {
    const [x, y, z] = head
    const old = this.respawnPoint
    this.respawnPoint = { x, y, z, angle: Math.fround(vanillaYaw(this.me.yaw)) }
    if (!old || old.x !== x || old.y !== y || old.z !== z) this.me.onMessage?.(SET_SPAWN_MESSAGE, 'chat')
  }

  /** 躺下（原版 LivingEntity.startSleeping + Player.startSleepInBed）：床变成“已占用”，人躺到床头，速度清零 */
  startSleeping(b: BedState): void {
    const s = this.me.realm.world.block(...b.head)
    this.me.realm.setAndUpdate(b.head[0], b.head[1], b.head[2], withState(s, { occupied: 'true' }))
    const p = this.me.player
    p.pose = 'sleeping'
    p.sprinting = false
    p.pos = sleepPos(b.head)
    p.prevPos = { ...p.pos }
    p.velocity = { x: 0, y: 0, z: 0 }
    this.sleeping = { head: b.head, facing: b.facing }
    this.sleepCounter = 0
    this.me.hands.using = null
    this.me.work.mining = null
    this.me.onSleep?.(true)
    // v42：告诉大家还差几个（原版 announceSleepStatus）
    const { realm } = this.me
    if (realm.people.length > 1) realm.sayHere(`${realm.people.filter((p) => p.bed.sleeping).length}/${realm.sleepersNeeded} 个人睡下了`, 'actionbar')
  }

  /**
   * 起来（原版 LivingEntity.stopSleeping）：床还在的话变回“没人睡”，在床边找地方站（找不到就站到床头上面），脸朝床；
   * 然后站起来。sleepCounter 由调用的地方决定（被叫醒的话设成 100，从全黑淡出）
   */
  stopSleeping(): void {
    const bed = this.sleeping
    if (!bed) return
    const p = this.me.player
    const s = this.me.realm.world.block(...bed.head)
    if (isBed(s)) {
      this.me.realm.setAndUpdate(bed.head[0], bed.head[1], bed.head[2], withState(s, { occupied: 'false' }))
      const facing = String(propOf(s, 'facing')) as Facing
      const v = findStandUpPosition(this.me.realm.world, PLAYER_BODY, bed.head, facing, vanillaYaw(this.me.yaw)) ?? fallbackStandUp(bed.head)
      this.me.teleport(v.x, v.y, v.z)
      this.setVanillaRotation(lookAtYaw(v, bed.head))
    }
    p.pose = 'standing'
    this.sleeping = null
    this.me.onSleep?.(false)
  }

  /** 原版 Player.stopSleepInBed：起来，sleepCounter = 立刻 ? 0 : 100 */
  wakeUp(immediately = false): void {
    if (!this.sleeping) return
    this.stopSleeping()
    this.sleepCounter = immediately ? 0 : 100
  }

  /** 睡熟了（v42：大家都睡熟了才跳过夜晚，见 Realm） */
  get deep(): boolean {
    return !!this.sleeping && this.sleepCounter >= DEEP_SLEEP
  }

  /** 每 tick：数 sleepCounter、天亮了醒来 → 床没了就起来 */
  tick(): void {
    // 原版 Player.tick
    this.sleepCounter = tickSleepCounter(this.sleepCounter, !!this.sleeping)
    if (this.sleeping && this.me.realm.isDay) this.wakeUp()
    // 原版 LivingEntity.tick：checkBedExists（床被挖掉、炸掉）
    if (this.sleeping && !isBed(this.me.realm.world.block(...this.sleeping.head))) this.stopSleeping()
  }

  /** 用原版的 yRot（角度）设朝向，抬头低头归零 */
  setVanillaRotation(yRot: number): void {
    this.me.head.rotation.set(0, ((180 - yRot) * Math.PI) / 180, 0)
  }
}
