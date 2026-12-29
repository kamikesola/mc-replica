import * as THREE from 'three'
import type Terrain from '../terrain'
import { beamOf } from './beacon'
import type { Segment } from './beam'

/**
 * 画信标的光柱（v41，原版 BeaconRenderer）：一段一个颜色，最上面那段一直到 1024 格高。
 * 里面一根不透明的细方柱慢慢转，外面套一根淡淡的粗方柱；贴图沿着柱子往上流。不受光照，离得再远也画（最远 256 格）。
 */
const [INNER, OUTER] = [0.2, 0.25]
const FAR = 256

/** 没有资源包时的光柱贴图：竖着一道道深浅不一的光 */
function paintBeam(): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 })
  const g = c.getContext('2d')!
  for (let x = 0; x < 16; x++)
    for (let y = 0; y < 16; y++) {
      const v = 196 + 34 * Math.sin((x / 16) * Math.PI * 6) + 25 * Math.sin((y / 16) * Math.PI * 2 + (x % 5) * 1.3)
      g.fillStyle = `rgb(${v},${v},${v})`
      g.fillRect(x, y, 1, 1)
    }
  return c
}

/** 一根方柱的四面：从 y0 到 y1，corners 是四个角 */
function pillar(corners: [number, number][], y0: number, y1: number, perBlock: number): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  corners.forEach(([x, z], i) => {
    const [a, b] = corners[(i + 1) % 4]
    const [v0, v1] = [y0 * perBlock, y1 * perBlock]
    pos.push(x, y0, z, a, y0, b, a, y1, b, x, y0, z, a, y1, b, x, y1, z)
    uv.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1)
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return geo
}

interface Shown {
  root: THREE.Group
  inner: THREE.Group
  key: string
}

export class BeamRenderer {
  private readonly group = new THREE.Group()
  private readonly shown = new Map<string, Shown>()
  private readonly map: THREE.Texture

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {
    scene.add(this.group)
    const canvas = paintBeam()
    const map = (this.map = new THREE.CanvasTexture(canvas))
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    map.magFilter = map.minFilter = THREE.NearestFilter
    map.colorSpace = THREE.NoColorSpace
    void terrain.pack?.image('entity/beacon_beam').then((img) => {
      if (!img) return
      canvas.getContext('2d')!.drawImage(img, 0, 0, 16, 16)
      map.needsUpdate = true
    })
  }

  update(eye: THREE.Vector3, tick: number, t: number): void {
    const now = new Set<string>()
    for (const { x, y, z, be } of this.terrain.beacons) {
      const list = be.levels > 0 ? beamOf(be) : []
      if (!list.length || Math.hypot(x - eye.x, z - eye.z) > FAR) continue
      const id = `${x},${y},${z}`
      now.add(id)
      const key = list.map((s) => `${s.color}*${s.height}`).join()
      let s = this.shown.get(id)
      if (s && s.key !== key) this.drop(id, s), (s = undefined)
      if (!s) this.shown.set(id, (s = this.build(list, key)))
      s.root.position.set(x + 0.5, y, z + 0.5)
      s.inner.rotation.y = -((((tick % 40) + t) * 2.25 - 45) * Math.PI) / 180
    }
    for (const [id, s] of this.shown) if (!now.has(id)) this.drop(id, s)
    this.map.offset.y = -(((tick % 40) + t) * 0.2) % 1
  }

  private build(list: Segment[], key: string): Shown {
    const root = new THREE.Group()
    const inner = new THREE.Group()
    root.add(inner)
    let y = 0
    list.forEach((s, i) => {
      const top = i === list.length - 1 ? 1024 : y + s.height
      const color = new THREE.Color().setRGB(((s.color >> 16) & 255) / 255, ((s.color >> 8) & 255) / 255, (s.color & 255) / 255)
      const solid = new THREE.Mesh(pillar([[0, INNER], [INNER, 0], [0, -INNER], [-INNER, 0]], y, top, 2.5), new THREE.MeshBasicMaterial({ map: this.map, color, side: THREE.DoubleSide }))
      const halo = new THREE.Mesh(pillar([[-OUTER, -OUTER], [OUTER, -OUTER], [OUTER, OUTER], [-OUTER, OUTER]], y, top, 1), new THREE.MeshBasicMaterial({ map: this.map, color, transparent: true, opacity: 32 / 255, depthWrite: false, side: THREE.DoubleSide }))
      for (const m of [solid, halo]) m.frustumCulled = false
      inner.add(solid)
      root.add(halo)
      y = top
    })
    this.group.add(root)
    return { root, inner, key }
  }
  private drop(id: string, s: Shown): void {
    s.root.traverse((o) => {
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      ;(m.material as THREE.Material | undefined)?.dispose()
    })
    s.root.removeFromParent()
    this.shown.delete(id)
  }
}
