import type { Mob } from '../entity/mob'
import { BodyNoise } from './body'
import { ears, sound, wobble } from './bus'
import { mobSound, mobVoice, type BlockSound, type MobSound } from './tables'

/**
 * 生物的嗓子（v37）：没事叫两声、疼、死，再加上走路游泳（BodyNoise）。
 *
 * 多久叫一次（原版 Mob.baseTick）：不是固定的间隔。每 tick 抽一个 0..999 的数，比“多久没叫了”小就叫，
 * 叫完把“多久没叫了”设成负的间隔（怪物 −80，动物 −120）。所以刚叫完的那几秒一定不叫，越久没叫越可能叫；
 * 疼了也算叫过。
 */
export class MobNoise extends BodyNoise {
  private quiet = 0
  private readonly s: MobSound

  constructor(private readonly m: Mob) {
    super(mobVoice(m.kind))
    this.s = mobSound(m.kind)
  }

  private get small(): boolean {
    return (this.m as { size?: number }).size === 1
  }
  /** 多大声（原版 getSoundVolume）：恶魂 5（80 格外都听得见），牛只有 0.4，史莱姆看个头 */
  get volume(): number {
    const size = (this.m as { size?: number }).size
    return size === undefined ? this.s.volume : 0.4 * size
  }
  /** 小的声音尖（原版 getVoicePitch） */
  get pitch(): number {
    return wobble(0.2, this.m.isBaby ? 1.5 : 1)
  }

  /** 叫一声（原版 makeSound）：enderman.scream 这样的名字，不带 entity. */
  call(name: string | null): void {
    this.at(name, this.volume, this.pitch)
  }
  at(name: string | null, volume: number, pitch = 1): void {
    if (name) sound(`entity.${name}`, this.m.pos, volume, pitch, this.s.source)
  }
  /** 刚叫过：先别再叫 */
  quietly(): void {
    this.quiet = -this.s.every
  }
  /** 身上东西的声音（狼铠裂了） */
  item(id: string, volume = 1): void {
    sound(id, this.m.pos, volume, 1, this.s.source)
  }
  /** 名字里大的小的不一样的（史莱姆、岩浆怪） */
  sized(name: string): string {
    return `${this.m.kind}.${name}${this.small ? '_small' : ''}`
  }

  tick(): void {
    if (!ears.hear || this.m.dead) return
    if (Math.floor(Math.random() * 1000) >= this.quiet++) return
    this.quiet = -this.s.every
    this.call(this.m.mood)
  }

  /** 马、驴、骡的蹄声（v39，原版 AbstractHorse.playStepSound） */
  protected override hoof(t: BlockSound): [string, number][] | undefined {
    return (this.m as { hoofs?(t: BlockSound): [string, number][] }).hoofs?.(t)
  }

  protected override tread(under: number): { id: string; volume: number; brisk?: boolean } | null {
    return (this.m as { tread?(under: number): { id: string; volume: number; brisk?: boolean } }).tread?.(under) ?? null
  }

  cry(died: boolean): void {
    if (!died) this.quiet = -this.s.every
    const { kind } = this.m
    const word = died ? 'death' : 'hurt'
    if ((this.m as { size?: number }).size !== undefined) return this.call(this.sized(word))
    if (kind === 'shulker' && !died) return this.call((this.m as { closed?: boolean }).closed ? 'shulker.hurt_closed' : 'shulker.hurt')
    this.call(`${kind}.${word}`)
  }
}

/** 这种生物平常怎么叫；苦力怕、史莱姆不出声 */
export function idleCall(kind: string): string | null {
  return /^(creeper|slime|magma_cube)$/.test(kind) ? null : `${kind}.ambient`
}
