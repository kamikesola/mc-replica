import { sound, wobble } from '../sound/bus'
import { parseState, SOLID } from '../terrain/blocks'
import { inTag } from '../terrain/placement'
import { Vitals } from '../player/vitals'
import type { Mob } from '../entity/mob'
import { makeSlime, oozeCount } from '../entity/slime'
import { explosionHit } from '../entity/explosion'
import { PLAYER_BODY } from '../player/bed'
import { AABB, type Vec3 } from './physics'
import type { Realm } from './realm'

/** 带着药水效果死的留下些什么（v26，v42 从 Control 里搬出来）；人和生物一样 */
export class Farewell {
  constructor(private readonly realm: Realm) {}


  /**
   * 带着效果死的，从世界里消失的那一刻（原版 MobEffect.onMobRemoved）：
   *   蓄风  炸开一阵风，只推人不伤人；盘丝  身边留下两三张蜘蛛网
   *   渗浆（v27）  放出两只中等的史莱姆；旁边 2 格里已经有 24 只就不放了
   * 寄生要放出蠹虫，这种生物还没做
   */
  lastWord(v: Vitals, pos: Vec3, height: number, dead?: Mob, width = dead?.body.body.width ?? PLAYER_BODY.width): void {
    if (v.effects.has('wind_charged')) this.windBurst(pos.x, pos.y + height / 2, pos.z, 3 + Math.random() * 2, dead)
    if (v.effects.has('oozing')) {
      const w = width / 2 + 2
      const near = new AABB(pos.x - w, pos.y - 2, pos.z - w, pos.x + w, pos.y + height + 2, pos.z + w)
      const have = this.realm.entities.mobs.filter((m) => m !== dead && !m.dead && m.kind === 'slime' && near.intersects(AABB.body(m.pos, m.body.body.width, m.body.body.height))).length
      for (let i = oozeCount(have); i > 0; i--) this.realm.entities.mobs.push(makeSlime(2, pos.x, pos.y + 0.5, pos.z, Math.random() * 360))
    }
    if (v.effects.has('weaving')) {
      let left = 2 + Math.floor(Math.random() * 2)
      const [x, y, z] = [Math.floor(pos.x), Math.floor(pos.y - 1e-5), Math.floor(pos.z)]
      const web = parseState('minecraft:cobweb')!
      const r = () => Math.floor(Math.random() * 3) - 1
      for (let i = 0; i < 15 && left > 0; i++) {
        const [a, b, c] = [x + r(), y + r(), z + r()]
        const s = this.realm.terrain.getBlock(a, b, c)
        const below = this.realm.terrain.getBlock(a, b - 1, c)
        if (s === null || below === null || !inTag('replaceable', s) || !SOLID[below]) continue
        this.realm.setAndUpdate(a, b, c, web)
        left--
      }
    }
  }

  /** 一阵风：周围的东西往外推，方块和血都不掉（原版 AbstractWindCharge 的爆炸，击退 × 1.22） */
  windBurst(x: number, y: number, z: number, r: number, source?: Mob): void {
    const center = { x, y, z }
    const push = (v: Vec3, pos: Vec3, eyeY: number, w: number, h: number) => {
      const hit = explosionHit(this.realm.world.shape, center, r, pos, eyeY, w, h)
      if (!hit) return
      v.x += hit.push.x * 1.22
      v.y += hit.push.y * 1.22
      v.z += hit.push.z * 1.22
    }
    for (const { player: p, mode, eye } of this.realm.living) if (!(mode === 'creative' && p.flying)) push(p.velocity, p.pos, p.pos.y + eye, p.body.width, p.body.height)
    for (const m of this.realm.entities.mobs) if (m !== source && !m.dead) push(m.body.velocity, m.pos, m.pos.y + m.body.body.eye, m.body.body.width, m.body.body.height)
    for (const d of this.realm.drops) push(d.vel, d.pos, d.pos.y + 0.2125, 0.25, 0.25)
    sound('entity.breeze.wind_burst', center, 4, wobble(0.2) * 0.7)
    for (let i = 0; i < 24; i++) this.realm.fx.onPuff?.(x + (Math.random() - 0.5) * r, y + (Math.random() - 0.5) * r * 0.6, z + (Math.random() - 0.5) * r, 'smoke')
  }
}
