import * as THREE from 'three'
import { Camel } from './camel'
import { poseCamel } from './camelModel'
import { Cat, Ocelot } from './cat'
import { Critter } from './critter'
import { COATS, Horse, HORSE_ARMOR } from './horse'
import type { Mob } from './mob'
import { isLured } from './mount'
import { pigSaddle, STRIDER, STRIDER_COLD, STRIDER_SADDLE } from './mountModels'
import { MODELS, woolColor, type ModelDef } from './models'
import { Strider } from './strider'
import { CAT_COLLAR, catTexture, crackLayer, horseLayer, horseModel, WOLF_ARMOR_LAYER, WOLF_COLLAR, wolfTexture } from './petModels'
import { Tamable } from './tamable'
import { cracks, Wolf } from './wolf'
import { folkKey, folkLayers } from '../village/render'
import { outsiderKey, outsiderLayers, poseOutsider } from '../village/outsiders'
import { SnowGolem } from '../village/snowman'
import { Trader } from '../village/trader'
import { isLlama, llamaKey, llamaLayers, llamaSkin, poseLlama } from './llamaModel'

/**
 * 马、狼、猫怎么画（v39）：花色、身上套的几层（花纹、马铠、项圈、狼铠），走路、坐下、抬腿、吃草的姿势（原版各 Model.setupAnim）。
 * 生物别的部分（亮度、受伤变红、倒地）还在 render.ts
 */
type Parts = Map<string, THREE.Object3D>
const MARK_FILES = ['', 'white', 'whitefield', 'whitedots', 'blackdots']
const METAL: Record<string, string> = { leather: 'leather', iron: 'iron', golden: 'gold', diamond: 'diamond' }

/** 换了这些就要重新搭一遍 */
export const petKey = (m: Mob): string =>
  m instanceof Horse
    ? `${m.coat},${m.marks},${m.armor?.item ?? ''}`
    : m instanceof Wolf
      ? `${m.variant},${m.tame},${m.angry && !m.tame},${m.collar},${m.armor ? cracks(m.armor) : ''}`
      : m instanceof Cat
        ? `${m.variant},${m.tame},${m.collar}`
        : isLured(m)
          ? `${!!m.saddle},${m instanceof Strider && m.cold}`
          : isLlama(m)
            ? llamaKey(m)
            : outsiderKey(m) || folkKey(m)

/** 身子用哪张贴图；null 是这种生物没有花色 */
export function petSkin(m: Mob): ModelDef | null {
  if (m instanceof Horse) return m.kind === 'horse' ? horseModel(`entity/horse/horse_${COATS[m.coat]}`) : null
  if (m instanceof Strider) return m.cold ? STRIDER_COLD : STRIDER
  if (isLlama(m)) return llamaSkin(m)
  if (m instanceof Wolf) return wolfTexture(m.variant, m.tame ? '_tame' : m.angry ? '_angry' : '')
  return m instanceof Cat ? catTexture(m.variant) : null
}
/** 套在外面的几层；color：乘上什么颜色（项圈） */
export function petLayers(m: Mob): { def: ModelDef; color?: readonly number[] }[] {
  const out: { def: ModelDef; color?: readonly number[] }[] = isLlama(m) ? llamaLayers(m) : [...folkLayers(m), ...outsiderLayers(m)]
  if (isLured(m)) {
    if (m.saddle) out.push({ def: m instanceof Strider ? STRIDER_SADDLE : pigSaddle(MODELS.pig) })
  } else if (m instanceof Horse) {
    if (m.kind === 'horse' && m.marks) out.push({ def: horseLayer(`entity/horse/horse_markings_${MARK_FILES[m.marks]}`, 0.005) })
    const metal = m.armor && HORSE_ARMOR[m.armor.item] && METAL[m.armor.item.replace('minecraft:', '').replace('_horse_armor', '')]
    if (metal) out.push({ def: horseLayer(`entity/equipment/horse_body/${metal}`, 0.1) })
  } else if (m instanceof Wolf) {
    if (m.tame) out.push({ def: WOLF_COLLAR, color: woolColor(m.collar) })
    if (m.armor) {
      out.push({ def: WOLF_ARMOR_LAYER })
      const c = cracks(m.armor)
      if (c) out.push({ def: crackLayer(c as 1 | 2 | 3) })
    }
  } else if (m instanceof Cat && m.tame) out.push({ def: CAT_COLLAR, color: woolColor(m.collar) })
  return out
}
export const isPet = (m: Mob): m is Critter => m instanceof Critter

export interface Stride {
  pos: number
  speed: number
  headYaw: number
  pitch: number
  age: number
  t: number
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const rad = Math.PI / 180

/** 摆姿势；root 是整只（猫趴下要侧过来） */
export function posePet(m: Critter, parts: Parts, root: THREE.Object3D | null, s: Stride): void {
  if (m instanceof Horse) poseHorse(m, parts, s)
  else if (m instanceof Strider) poseStrider(m, parts, s)
  else if (m instanceof Camel) poseCamel(m, parts, s)
  else if (isLlama(m)) poseLlama(m, parts, s)
  else if (m instanceof Trader || m instanceof SnowGolem) poseOutsider(m, parts, s)
  else if (m instanceof Wolf) poseWolf(m, parts, s)
  else if (m instanceof Cat || m instanceof Ocelot) poseCat(m, parts, root, s)
}

function poseHorse(m: Horse, parts: Parts, { pos, speed, headYaw, pitch, age, t }: Stride): void {
  const get = (n: string) => parts.get(n)!
  const eat = mix(m.prevEat, m.eat, t)
  const rear = mix(m.prevRear, m.rear, t)
  const calm = 1 - Math.max(rear, eat)
  const yaw = Math.min(Math.max(headYaw, -20 * rad), 20 * rad)
  const nod = pitch + (speed > 0.2 ? Math.cos(pos * 0.8) * 0.15 * speed : 0)
  const neck = get('neck')
  neck.rotation.x = rear * (0.2617994 + nod) + eat * (2.1816616 + Math.sin(age) * 0.05) + calm * (Math.PI / 6 + nod)
  neck.rotation.y = rear * yaw + calm * yaw
  neck.position.y += mix(mix(0, -8, rear), 7, eat) / 16
  neck.position.z = mix(neck.position.z, -4 / 16, rear)
  neck.scale.setScalar(m.isBaby ? 1.25 : 1)
  get('body').rotation.x = (rear * -Math.PI) / 4
  const gait = Math.cos((m.body.inWater ? 0.2 : 1) * pos * 0.6662 + Math.PI)
  const kick = Math.cos(age * 0.6 + Math.PI)
  for (const n of ['left_front_leg', 'right_front_leg']) {
    get(n).position.y -= (12 * rear) / 16
    get(n).position.z += (4 * rear) / 16
  }
  const swing = gait * 0.8 * speed * (1 - rear)
  get('left_front_leg').rotation.x = (-1.0471976 + kick) * rear + swing
  get('right_front_leg').rotation.x = (-1.0471976 - kick) * rear - swing
  get('left_hind_leg').rotation.x = 0.2617994 * rear - gait * 0.5 * speed * (1 - rear)
  get('right_hind_leg').rotation.x = 0.2617994 * rear + gait * 0.5 * speed * (1 - rear)
  const tail = get('tail')
  tail.rotation.x = Math.PI / 6 + speed * 0.75
  tail.position.y += speed / 16
  tail.position.z += (speed * 2) / 16
  tail.rotation.y = m.tailSwing ? Math.cos(age * 0.7) : 0
  for (const n of ['saddle', 'bridle']) if (parts.has(n)) get(n).visible = !!m.saddle
  if (parts.has('reins')) get('reins').visible = !!m.saddle && m.riders.length > 0
  for (const n of ['left_chest', 'right_chest']) if (parts.has(n)) get(n).visible = m.chested
}

/** 炽足兽（v49，原版 StriderModel.setupAnim）：一步一晃，毛跟着飘；有人骑着的时候身子不跟着头转 */
function poseStrider(m: Strider, parts: Parts, { pos, speed, headYaw, pitch, age }: Stride): void {
  const get = (n: string) => parts.get(n)!
  const k = Math.min(speed, 0.25)
  const [body, left, right] = [get('body'), get('left_leg'), get('right_leg')]
  body.rotation.set(m.riders.length ? 0 : pitch, m.riders.length ? 0 : headYaw, 0.1 * Math.sin(pos * 1.5) * 4 * k)
  body.position.y = (2 - 2 * Math.cos(pos * 1.5) * 2 * k) / 16
  left.rotation.x = Math.sin(pos * 0.75) * 2 * k
  right.rotation.x = Math.sin(pos * 0.75 + Math.PI) * 2 * k
  left.rotation.z = 0.17453292 * Math.cos(pos * 0.75) * k
  right.rotation.z = 0.17453292 * Math.cos(pos * 0.75 + Math.PI) * k
  left.position.y = (8 + 4 * Math.sin(pos * 0.75 + Math.PI) * k) / 16
  right.position.y = (8 + 4 * Math.sin(pos * 0.75) * k) / 16
  if (!parts.has('left_top_bristle')) return
  const flow = Math.cos(pos * 1.5 + Math.PI) * k
  for (const side of ['left', 'right'])
    for (const [n, sway, amp, w] of [['top', 0.6, 0.1, 0.4], ['middle', 1.2, 0.1, 0.2], ['bottom', 1.3, 0.05, -0.4]] as const) get(`${side}_${n}_bristle`).rotation.z += flow * sway + amp * Math.sin(age * w)
}

/** 抖水的时候身子每一段拧多少（原版 getBodyRollAngle） */
function roll(m: Wolf, t: number, lag: number): number {
  const f = Math.min(Math.max((mix(m.prevShake, m.shake, t) + lag) / 1.8, 0), 1)
  return Math.sin(f * Math.PI) * Math.sin(f * Math.PI * 11) * 0.15 * Math.PI
}
function poseWolf(m: Wolf, parts: Parts, { pos, speed, headYaw, pitch, t }: Stride): void {
  const get = (n: string) => parts.get(n)!
  const swing = (phase: number) => Math.cos(pos * 0.6662 + phase) * 1.4 * speed
  const tail = get('tail')
  tail.rotation.y = m.angry ? 0 : swing(0)
  if (m.sitting) {
    const [up, body] = [get('upper_body'), get('body')]
    up.position.y += 2 / 16
    up.rotation.x = 1.2566371
    body.position.y += 4 / 16
    body.position.z -= 2 / 16
    body.rotation.x = Math.PI / 4
    tail.position.y += 9 / 16
    tail.position.z -= 2 / 16
    for (const n of ['right_hind_leg', 'left_hind_leg']) {
      get(n).position.y += 6.7 / 16
      get(n).position.z -= 5 / 16
      get(n).rotation.x = (Math.PI * 3) / 2
    }
    for (const n of ['right_front_leg', 'left_front_leg']) {
      get(n).rotation.x = 5.811947
      get(n).position.x += 0.01 / 16
      get(n).position.y += 1 / 16
    }
  } else {
    get('right_hind_leg').rotation.x = get('left_front_leg').rotation.x = swing(0)
    get('left_hind_leg').rotation.x = get('right_front_leg').rotation.x = swing(Math.PI)
  }
  get('real_head').rotation.z = mix(m.prevTilt, m.tilt, t) * 0.15 * Math.PI + roll(m, t, 0)
  get('upper_body').rotation.z = roll(m, t, -0.08)
  get('body').rotation.z = roll(m, t, -0.16)
  get('real_tail').rotation.z = roll(m, t, -0.2)
  get('head').rotation.set(pitch, headYaw, 0)
  tail.rotation.x = m.tail
}
/** 湿毛深一点（原版 getWetShade） */
export const wetShade = (m: Mob, t: number): number => (m instanceof Wolf && m.wet ? Math.min(0.75 + (mix(m.prevShake, m.shake, t) / 2) * 0.25, 1) : 1)

function poseCat(m: Cat | Ocelot, parts: Parts, root: THREE.Object3D | null, { pos, speed, headYaw, pitch, t }: Stride): void {
  const get = (n: string) => parts.get(n)!
  const [head, body, t1, t2] = [get('head'), get('body'), get('tail1'), get('tail2')]
  const [lh, rh, lf, rf] = [get('left_hind_leg'), get('right_hind_leg'), get('left_front_leg'), get('right_front_leg')]
  const down = (o: THREE.Object3D, y: number, z = 0) => {
    o.position.y += y / 16
    o.position.z += z / 16
  }
  const run = m.moving && m.pace === 1.33
  if (m.crouched) {
    down(body, 1)
    down(head, 2)
    down(t1, 1)
    down(t2, -4, 2)
    t1.rotation.x = t2.rotation.x = Math.PI / 2
  } else if (run) {
    t2.position.y = t1.position.y
    down(t2, 0, 2)
    t1.rotation.x = t2.rotation.x = Math.PI / 2
  }
  head.rotation.set(pitch, headYaw, 0)
  const sitting = m instanceof Tamable && m.sitting
  const swing = (o: THREE.Object3D, phase: number) => (o.rotation.x = Math.cos(pos * 0.6662 + phase) * speed)
  if (!sitting) {
    if (run) {
      swing(lh, 0)
      swing(rh, 0.3)
      swing(lf, Math.PI + 0.3)
      swing(rf, Math.PI)
    } else {
      swing(lh, 0)
      swing(rh, Math.PI)
      swing(lf, Math.PI)
      swing(rf, 0)
    }
    t2.rotation.x = 1.7278761 + (run ? Math.PI / 10 : m.crouched ? 0.47123894 : Math.PI / 4) * Math.cos(pos) * speed
  } else {
    body.rotation.x = Math.PI / 4
    down(body, -4, 5)
    down(head, -3.3, 1)
    down(t1, 8, -2)
    down(t2, 2, -0.8)
    t1.rotation.x = 1.7278761
    t2.rotation.x = 2.670354
    for (const o of [lf, rf]) {
      o.rotation.x = -0.15707964
      down(o, 2, -2)
    }
    for (const o of [lh, rh]) {
      o.rotation.x = -Math.PI / 2
      down(o, 3, -4)
    }
  }
  const lie = m instanceof Cat ? mix(m.prevLie, m.lie, t) : 0
  if (lie <= 0) return
  head.rotation.z = mix(head.rotation.z, -1.2707963, lie)
  head.rotation.y = mix(head.rotation.y, 1.2707963, lie)
  lf.rotation.x = -1.2707963
  rf.rotation.x = -0.47079635
  rf.rotation.z = -0.2
  rf.position.x += 1 / 16
  lh.rotation.x = -0.4
  rh.rotation.x = 0.5
  rh.rotation.z = -0.5
  rh.position.x += 0.8 / 16
  down(rh, 2)
  t1.rotation.x = mix(t1.rotation.x, 0.8, lie)
  t2.rotation.x = mix(t2.rotation.x, -0.4, lie)
  // 侧躺（原版 CatRenderer.setupRotations）
  if (!root) return
  root.translateX(0.4 * lie)
  root.translateY(0.15 * lie)
  root.translateZ(0.1 * lie)
  root.rotateZ((Math.PI / 2) * lie)
}
