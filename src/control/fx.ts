import type { Mote } from './nearby'
import { Vitals } from '../player/vitals'
import type { HookFx } from '../entity/fishing'
import { mixColor } from '../player/effects'
import { potionColor } from '../items/potions'
import type { Vec3 } from './physics'
import type { Realm } from './realm'

/**
 * 只管看的（v42 从 Control 里搬出来）：烟、火苗、水花、药水的颜色、传送门的紫点、小心心、爆炸。
 * 世界只喊一声，画不画、怎么画是 game.ts 的事；没人画（node 里的测试、以后的服务器）就什么都不发生
 */
export class Fx {
  constructor(private readonly realm: Realm) {}

  /** 动物冒小心心、绿星星（v18） */
  onSparkle: ((x: number, y: number, z: number, kind: 'heart' | 'happy' | 'smoke' | 'angry') => void) | null = null
  /** 横扫的刀光（v19） */
  onSweep: ((x: number, y: number, z: number) => void) | null = null

  onMote: Mote | null = null

  /** 冒一点药水的颜色（game.ts 画） */
  onSwirl: ((x: number, y: number, z: number, color: number, burst?: boolean) => void) | null = null

  /** 每 tick：身上有效果的冒一点颜色（隐身的少冒一些），药水云里满是颜色 */
  tick(): void {
    const draw = this.onSwirl
    if (!draw) return
    const glow = (v: Vitals, pos: Vec3, w: number, h: number) => {
      if (!v.effects.size || v.dead || Math.floor(Math.random() * (v.effects.has('invisibility') ? 15 : 4)) !== 0) return
      const list = [...v.effects.keys()]
      const color = mixColor([[list[Math.floor(Math.random() * list.length)], 0]])
      if (color !== null) draw(pos.x + (Math.random() - 0.5) * w, pos.y + Math.random() * h, pos.z + (Math.random() - 0.5) * w, color)
    }
    // 自己的只冒在腰以下：第一人称，贴着眼睛的会糊住整个屏幕
    for (const p of this.realm.people) glow(p.vitals, p.player.pos, p.player.body.width, p.player.body.height * (p === this.realm.leader ? 0.5 : 1))
    for (const m of this.realm.entities.mobs) glow(m.vitals, m.pos, m.body.body.width, m.body.body.height)
    for (const c of this.realm.entities.clouds) {
      const r = c.waiting ? 0.2 : c.radius
      // 原版每 tick 画 π r² 个
      for (let n = c.waiting ? 2 : Math.ceil(Math.PI * r * r); n > 0; n--) {
        const a = Math.random() * Math.PI * 2
        const d = Math.sqrt(Math.random()) * r
        draw(c.pos.x + Math.cos(a) * d, c.pos.y, c.pos.z + Math.sin(a) * d, c.color)
      }
    }
    for (const a of this.realm.entities.arrows) if (a.tip && (!a.inGround || a.life % 5 === 0)) draw(a.pos.x, a.pos.y, a.pos.z, potionColor(a.tip))
  }

  /** 冒烟、水花（game.ts 画） */
  onPuff: ((x: number, y: number, z: number, kind: 'smoke' | 'flame' | HookFx) => void) | null = null

  /** 爆炸了（game.ts 画烟） */
  onExplode: ((x: number, y: number, z: number, radius: number) => void) | null = null
}
