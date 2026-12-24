import * as THREE from 'three'

/**
 * 药水的小漩涡（v26，原版 SpellParticle）：身上有效果的人和生物、药水云、砸碎的瓶子、药箭都会冒。
 * 一团药水云每 tick 就要冒二三十个，所以不用一个一个的 Sprite，全部放进一个 THREE.Points，颜色一个一个写。
 */
const MAX = 2048
/** 活多少 tick */
const LIFE = 16

export class SwirlFx {
  private readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  private readonly pos = new Float32Array(MAX * 3)
  private readonly color = new Float32Array(MAX * 3)
  private readonly v = new Float32Array(MAX * 3)
  private readonly age = new Float32Array(MAX)
  private n = 0

  /** mote：传送门冒的小方块（v28），飘着飘着被吸回门里 */
  constructor(scene: THREE.Scene, mote = false) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('color', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage))
    const map = new THREE.CanvasTexture(paint(mote ? ['.xx.', 'xxxx', 'xxxx', '.xx.'] : undefined))
    map.magFilter = map.minFilter = THREE.NearestFilter
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ map, size: mote ? 0.11 : 0.22, vertexColors: true, alphaTest: 0.1, transparent: true, opacity: 0.9, depthWrite: false }))
    this.points.frustumCulled = false
    scene.add(this.points)
  }

  /** burst：瓶子砸碎，往四面八方飞；不然慢慢往上飘 */
  add(x: number, y: number, z: number, color: number, burst = false): void {
    // 满了就顶掉最老的一个
    const i = this.n < MAX ? this.n++ : Math.floor(Math.random() * MAX)
    const k = i * 3
    this.pos.set([x, y, z], k)
    // 原版每个亮度不太一样
    const b = 0.75 + Math.random() * 0.25
    this.color.set([((color >> 16) & 255) / 255 * b, ((color >> 8) & 255) / 255 * b, (color & 255) / 255 * b], k)
    if (burst) {
      const a = Math.random() * Math.PI * 2
      const s = Math.random() * 0.22
      this.v.set([Math.cos(a) * s, 0.02 + Math.random() * 0.12, Math.sin(a) * s], k)
    } else this.v.set([(Math.random() - 0.5) * 0.02, 0.02 + Math.random() * 0.03, (Math.random() - 0.5) * 0.02], k)
    this.age[i] = Math.random() * 5
  }

  /** v28：从 (x, y, z) 飘到旁边 (dx, dy, dz) 远的地方 */
  drift(x: number, y: number, z: number, color: number, dx: number, dy: number, dz: number): void {
    this.add(x, y, z, color)
    // 活 16 到 36 tick，每 tick 慢 8%，一共大约走速度的 11 倍
    const i = this.n - 1
    this.v.set([dx / 11, dy / 11, dz / 11], i * 3)
    this.age[i] = -Math.random() * 20
  }

  /** dt：经过了多少 tick */
  update(dt: number): void {
    const drag = Math.pow(0.92, dt)
    for (let i = 0; i < this.n; i++) {
      if ((this.age[i] += dt) >= LIFE) {
        // 最后一个挪过来补上
        const last = --this.n
        for (const a of [this.pos, this.color, this.v]) a.copyWithin(i * 3, last * 3, last * 3 + 3)
        this.age[i] = this.age[last]
        i--
        continue
      }
      for (let j = i * 3; j < i * 3 + 3; j++) {
        this.pos[j] += this.v[j] * dt
        this.v[j] *= drag
      }
    }
    const g = this.points.geometry
    g.setDrawRange(0, this.n)
    g.attributes.position.needsUpdate = true
    g.attributes.color.needsUpdate = true
    this.points.visible = this.n > 0
  }
}

/** 一个小漩涡 */
function paint(art = ['..xxx...', '.x...x..', 'x..xx.x.', 'x.x..x.x', 'x.x....x', '.x.x...x', '..x....x', '...xxxx.']): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: art.length, height: art.length })
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  art.forEach((row, y) => [...row].forEach((ch, x) => ch === 'x' && g.fillRect(x, y, 1, 1)))
  return c
}
