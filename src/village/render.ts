import * as THREE from 'three'
import type { Mob } from '../entity/mob'
import type { ModelDef } from '../entity/models'
import type { Stride } from '../entity/petRender'
import { propOf } from '../terrain/blocks'
import { IronGolem } from './golem'
import { BADGES, clothes, golemCrack, HATTED } from './models'
import { NITWIT, NONE } from './professions'
import { Trader } from './trader'
import { Villager } from './villager'
import { ZombieVillager } from './zombieVillager'

/** 村民、僵尸村民、铁傀儡怎么画（v40）：套哪几层，手脚怎么摆（原版 VillagerModel、IronGolemModel.setupAnim） */
type Parts = Map<string, THREE.Object3D>

const cut = (id: string) => id.replace(/^.*:/, '')
/** 换了这些就要重新搭一遍 */
export const folkKey = (m: Mob): string => (m instanceof Villager || m instanceof ZombieVillager ? `${m.type_},${m.job},${m.level},${m.isBaby}` : m instanceof IronGolem ? m.crack : '')

export function folkLayers(m: Mob): { def: ModelDef }[] {
  if (m instanceof IronGolem) return m.crack === 'none' ? [] : [{ def: golemCrack(m.crack) }]
  if (!(m instanceof Villager || m instanceof ZombieVillager)) return []
  const kind = m instanceof Villager ? 'villager' : 'zombie_villager'
  const works = m.job !== NONE && !m.isBaby
  const out = [{ def: clothes(kind, `type/${m.type_}`, 0, !works || !HATTED.test(m.job)) }]
  if (!works) return out
  out.push({ def: clothes(kind, `profession/${cut(m.job)}`, 1) })
  if (m.job !== NITWIT) out.push({ def: clothes(kind, `profession_level/${BADGES[Math.min(Math.max(m.level, 1), 5) - 1]}`, 2) })
  return out
}

/** 原版 Mth.triangleWave */
const wave = (f: number, g: number) => (Math.abs((f % g) - g * 0.5) - g * 0.25) / (g * 0.25)

export function poseFolk(m: Villager | IronGolem, parts: Parts, { pos, speed, headYaw, pitch, age, t }: Stride): void {
  const get = (n: string) => parts.get(n)!
  if (m instanceof IronGolem) {
    const w = wave(pos, 13)
    const [ra, la] = [get('right_arm'), get('left_arm')]
    if (m.smash > 0) ra.rotation.x = la.rotation.x = -2 + 1.5 * wave(m.smash - t, 10)
    else {
      ra.rotation.x = (-0.2 + 1.5 * w) * speed
      la.rotation.x = (-0.2 - 1.5 * w) * speed
    }
    get('head').rotation.set(pitch, headYaw, 0)
    get('right_leg').rotation.x = -1.5 * w * speed
    get('left_leg').rotation.x = 1.5 * w * speed
    return
  }
  const head = get('head')
  if (m.unhappy > 0) {
    head.rotation.z = 0.3 * Math.sin(0.45 * age)
    head.rotation.x = 0.4
  }
  const swing = (phase: number) => Math.cos(pos * 0.6662 + phase) * 1.4 * speed * 0.5
  get('right_leg').rotation.x = swing(0)
  get('left_leg').rotation.x = swing(Math.PI)
  if (m.asleep) for (const n of ['right_leg', 'left_leg']) get(n).rotation.x = 0
}

/** 整个人：睡着了平躺在床上，头朝床头；铁傀儡走起来一晃一晃 */
export function placeFolk(m: Mob, root: THREE.Object3D, block: (x: number, y: number, z: number) => number, pos: number, speed: number): void {
  if (m instanceof IronGolem && speed >= 0.01) root.rotateZ((6.5 * wave(pos + 6, 13) * Math.PI) / 180)
  if (!(m instanceof Villager) || !m.asleep || !m.bed) return
  const f = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] }[propOf(block(m.bed.x, m.bed.y, m.bed.z), 'facing') ?? 'north'] ?? [0, -1]
  const up = new THREE.Vector3(f[0], 0, f[1])
  const back = new THREE.Vector3(0, -1, 0) // 脸朝上
  root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, back), up, back))
  const d = m.body.body.eye - 0.1
  root.position.set(m.bed.x + 0.5 - f[0] * d, m.bed.y + 0.6875, m.bed.z + 0.5 - f[1] * d)
}
/** 举着东西给你看：手上挂一张图 */
export const shown = (m: Mob): string | null => (m instanceof Villager || m instanceof Trader ? m.showing : null)
