import * as THREE from 'three'
import { overlayMaterial, lightColor, type MobRenderer } from '../entity/render'
import type { ThrownItem } from '../entity/thrown'
import { WITHER_MODEL, WITHER_PALE, WITHER_SKULL, WITHER_SKULL_BLUE, tailAt } from './models'
import type { Wither } from './wither'

/**
 * 凋灵怎么画（v41，原版 WitherBossRenderer、WitherBossModel）：三个头各转各的，身子和尾巴一起一伏；
 * 刚叫出来的时候比长成了小一圈，一闪一闪的，越往后闪得越快。头颅朝着飞的方向。
 */
const DEG = Math.PI / 180
const turn = (a: number, b: number, t: number) => a + ((((b - a + 180) % 360) + 360) % 360 - 180) * t

export function poseWither(w: Wither, parts: Map<string, THREE.Object3D>, o: { yaw: number; headYaw: number; pitch: number; age: number; t: number }): void {
  const f = Math.cos(o.age * 0.1)
  const rib = (0.065 + 0.05 * f) * Math.PI
  parts.get('ribcage')!.rotation.x = rib
  const tail = parts.get('tail')!
  const [x, y, z] = tailAt(rib)
  tail.position.set(x / 16, y / 16, z / 16)
  tail.rotation.x = (0.265 + 0.1 * f) * Math.PI
  parts.get('head')!.rotation.set(o.pitch, o.headYaw, 0)
  for (const [i, n] of ['right_head', 'left_head'].entries()) parts.get(n)!.rotation.set((w.prevSidePitch[i] + (w.sidePitch[i] - w.prevSidePitch[i]) * o.t) * DEG, (turn(w.prevSideYaw[i], w.sideYaw[i], o.t) - o.yaw) * DEG, 0)
}
/** 画多大：长成了是 2 倍 */
export const witherScale = (w: Wither, t: number): number => 2 - (w.invul > 0 ? ((w.invul - t) / 220) * 0.5 : 0)
/** 用哪张贴图：伤不到的时候在两张之间闪 */
export const witherSkin = (w: Wither): typeof WITHER_MODEL => (w.invul > 0 && (w.invul > 80 || Math.floor(w.invul / 5) % 2 !== 1) ? WITHER_PALE : WITHER_MODEL)
/** 护甲的光纹滚到哪了 */
export const armorDrift = (age: number): [number, number] => [(Math.cos(age * 0.02) * 3) % 1, (age * 0.01) % 1]

/** 飞着的头颅 */
export class SkullRenderer {
  private readonly group = new THREE.Group()
  private readonly shown = new Map<ThrownItem, { root: THREE.Object3D; mat: THREE.MeshBasicMaterial }>()

  constructor(
    scene: THREE.Scene,
    private readonly mobs: MobRenderer
  ) {
    scene.add(this.group)
  }
  update(thrown: readonly ThrownItem[], t: number, lightmap: Uint8Array): void {
    const now = new Set(thrown.filter((o) => o.kind === 'wither_skull'))
    for (const [o, s] of this.shown) {
      if (now.has(o)) continue
      s.root.traverse((m) => (m as THREE.Mesh).geometry?.dispose())
      s.mat.dispose()
      s.root.removeFromParent()
      this.shown.delete(o)
    }
    for (const o of now) {
      let s = this.shown.get(o)
      if (!s) {
        const def = o.blue ? WITHER_SKULL_BLUE : WITHER_SKULL
        const mat = overlayMaterial(this.mobs.texture(def), new THREE.Vector4(1, 1, 1, 0))
        const root = new THREE.Group()
        const { root: skull } = this.mobs.buildModel(def, mat)
        skull.scale.set(-1, -1, 1)
        root.add(skull)
        root.rotation.order = 'YXZ'
        this.group.add(root)
        this.shown.set(o, (s = { root, mat }))
      }
      const lp = (a: number, b: number) => a + (b - a) * t
      s.root.position.set(lp(o.prevPos.x, o.pos.x), lp(o.prevPos.y, o.pos.y), lp(o.prevPos.z, o.pos.z))
      const v = o.velocity
      s.root.rotation.set(Math.atan2(v.y, Math.hypot(v.x, v.z)), Math.atan2(v.x, v.z) + Math.PI, 0)
      s.mat.color.setRGB(...lightColor(lightmap, 15, 15))
    }
  }
}
