import { AABB, type Vec3 } from '../../control/physics'

/**
 * 末影水晶（v35，原版 EndCrystal，1.21.4）。2 格见方，不会动，碰一下就炸：威力 6，被别的爆炸炸到的只是没了，不再炸一次。
 * 末地柱子顶上的十个给龙回血；自己做的能放在黑曜石、基岩上。
 */
export const CRYSTAL_SIZE = 2

export interface CrystalSave {
  x: number
  y: number
  z: number
  /** 底下那块基岩画不画（柱子上的画，自己放的不画） */
  bottom?: boolean
  /** 光打到哪 */
  beam?: [number, number, number]
}

export class Crystal {
  readonly pos: Vec3
  /** 转到哪了（只管画） */
  age = Math.floor(Math.random() * 100000)
  removed = false
  bottom: boolean
  beam: Vec3 | null
  /** 复活的时候新长出来的：打不坏 */
  safe = false

  constructor(x: number, y: number, z: number, o: { bottom?: boolean; beam?: Vec3 | null; safe?: boolean } = {}) {
    this.pos = { x, y, z }
    this.bottom = o.bottom ?? true
    this.beam = o.beam ?? null
    this.safe = o.safe ?? false
  }
  get box(): AABB {
    return AABB.body(this.pos, CRYSTAL_SIZE, CRYSTAL_SIZE)
  }
  toJSON(): CrystalSave {
    const { x, y, z } = this.pos
    return { x, y, z, ...(this.bottom ? { bottom: true } : {}), ...(this.beam ? { beam: [this.beam.x, this.beam.y, this.beam.z] } : {}) }
  }
  static load(s: CrystalSave): Crystal {
    return new Crystal(s.x, s.y, s.z, { bottom: !!s.bottom, beam: s.beam ? { x: s.beam[0], y: s.beam[1], z: s.beam[2] } : null })
  }
}
