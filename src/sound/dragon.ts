import type { Dragon } from '../entity/dragon/dragon'
import { ears, sound, within, wobble } from './bus'

/**
 * 末影龙（v37，原版 EnderDragon.aiStep、onFlap）：扇一下翅膀响一声，飞着的时候隔 10 到 20 秒吼一声。
 * 都传得很远：翅膀 80 格，吼 40 格；死的那一声全世界都听得见
 */
export class DragonNoise {
  private growlIn = 100
  private quiet = 0
  private died = false

  constructor(private readonly d: Dragon) {
    d.vitals.onCry = () => sound('entity.ender_dragon.hurt', d.pos, 5, wobble(0.2), 'hostile')
  }

  private growl(): void {
    sound('entity.ender_dragon.growl', this.d.pos, 2.5, within(0.8, 0.3), 'hostile')
  }

  tick(): void {
    const { d } = this
    if (!ears.hear) return
    if (d.dead) {
      if (!this.died) sound('entity.ender_dragon.death', d.pos, 5, 1, 'hostile', true)
      this.died = true
      return
    }
    const beat = (t: number) => Math.cos(t * Math.PI * 2) <= -0.3
    if (beat(d.flap) && !beat(d.prevFlap)) sound('entity.ender_dragon.flap', d.pos, 5, within(0.8, 0.3), 'hostile')
    if (!d.phase.sitting && --this.growlIn < 0) {
      this.growl()
      this.growlIn = 200 + Math.floor(Math.random() * 200)
    }
    // 落在门上，张嘴之前先吼一声
    if (d.phase.name === 'attacking' && this.was !== 'attacking') this.growl()
    this.was = d.phase.name
    if (Math.floor(Math.random() * 1000) < this.quiet++) {
      this.quiet = -80
      sound('entity.ender_dragon.ambient', d.pos, 5, wobble(0.2), 'hostile')
    }
  }
  private was = ''
}

/** 复活龙的时候（原版 levelEvent 3001）：从门上面传来的吼声，八百格外都听得见 */
export function revival(step: string, time: number): void {
  const now = time < 100 && (step === 'prepare' ? time === 0 || (time >= 50 && time <= 52) || time >= 95 : step === 'dragon' && ((time > 0 && time < 5) || time >= 80))
  if (now) sound('entity.ender_dragon.growl', { x: 0, y: 128, z: 0 }, 64, within(0.8, 0.3), 'hostile')
}
