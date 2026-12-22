import * as THREE from 'three'
import { LegacyRandomSource } from '../terrain/worldgen/random/LegacyRandomSource'
import type { Rgb } from './formulas'

/**
 * 云（v20，照着原版 1.21.4 CloudRenderer 的“高品质”云）：一层 12×12×4 格的方块，底在 y = 192.33，每 tick 往西飘 0.03 格。
 *
 *   哪里有云   原版读 clouds.png（256×256，一个像素一朵），这里用能首尾相接的噪声算一张（原版贴图有版权）
 *   明暗       顶面 1、南北 0.8、东西 0.9、底面 0.7，再乘云的颜色（formulas.ts 的 cloudColor：夜里暗，下雨变灰）
 *   透明       整体 0.8。先只写深度画一遍，再画颜色，这样看不到云里面、背面的面
 *
 * 网格只在相机走到下一格云时才重建（飘 12 格要 400 tick），平时只是平移。
 */
const CELL = 12
const HEIGHT = 192.33
const THICK = 4
const N = 256
const RADIUS = 28

/** 每一格有没有云：两层值噪声，首尾相接 */
export function cloudMap(seed = 20n): Uint8Array {
  const r = new LegacyRandomSource(seed)
  const layer = (step: number) => {
    const m = N / step
    const g = Float32Array.from({ length: m * m }, () => r.nextFloat())
    const smooth = (t: number) => t * t * (3 - 2 * t)
    return (x: number, z: number) => {
      const fx = x / step
      const fz = z / step
      const ix = Math.floor(fx)
      const iz = Math.floor(fz)
      const at = (a: number, b: number) => g[((b + m) % m) * m + ((a + m) % m)]
      const tx = smooth(fx - ix)
      const tz = smooth(fz - iz)
      const top = at(ix, iz) * (1 - tx) + at(ix + 1, iz) * tx
      const bottom = at(ix, iz + 1) * (1 - tx) + at(ix + 1, iz + 1) * tx
      return top * (1 - tz) + bottom * tz
    }
  }
  const big = layer(16)
  const mid = layer(4)
  const small = layer(2)
  const out = new Uint8Array(N * N)
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) out[z * N + x] = big(x, z) * 0.5 + mid(x, z) * 0.35 + small(x, z) * 0.15 > 0.56 ? 1 : 0
  return out
}

export class Clouds {
  enabled = true
  private readonly map = cloudMap()
  private readonly group = new THREE.Group()
  private readonly geometry = new THREE.BufferGeometry()
  private readonly uniforms = { color: { value: new THREE.Color(1, 1, 1) }, reach: { value: 256 } }
  private key = ''

  constructor(scene: THREE.Scene) {
    const make = (depthOnly: boolean) =>
      new THREE.ShaderMaterial({
        transparent: true,
        colorWrite: !depthOnly,
        depthWrite: depthOnly,
        side: THREE.DoubleSide,
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
          attribute float shade;
          varying float vShade;
          varying float vFar;
          void main() {
            vShade = shade;
            vec4 w = modelMatrix * vec4(position, 1.0);
            vFar = length(w.xz - cameraPosition.xz);
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 color;
          uniform float reach;
          varying float vShade;
          varying float vFar;
          void main() {
            float a = 0.8 * (1.0 - smoothstep(reach * 0.6, reach, vFar));
            if (a < 0.02) discard;
            gl_FragColor = vec4(color * vShade, a);
          }`
      })
    for (const depthOnly of [true, false]) {
      const m = new THREE.Mesh(this.geometry, make(depthOnly))
      m.renderOrder = depthOnly ? 4 : 5
      m.frustumCulled = false
      this.group.add(m)
    }
    this.group.visible = false
    scene.add(this.group)
  }

  /** ticks：带小数的游戏时间；reach：看多远（格） */
  update(camera: THREE.Vector3, ticks: number, color: Rgb, reach: number, visible: boolean): void {
    this.group.visible = this.enabled && visible
    if (!this.group.visible) return
    const drift = ticks * 0.03
    const cx = Math.floor((camera.x + drift) / CELL)
    const cz = Math.floor((camera.z + 3.96) / CELL)
    const radius = Math.min(RADIUS, Math.ceil(reach / CELL) + 1)
    const key = `${cx},${cz},${radius}`
    if (key !== this.key) {
      this.key = key
      this.build(cx, cz, radius)
    }
    this.group.position.set(cx * CELL - drift, HEIGHT, cz * CELL - 3.96)
    this.uniforms.color.value.setRGB(color[0], color[1], color[2])
    this.uniforms.reach.value = reach
  }

  private build(cx: number, cz: number, radius: number): void {
    const has = (x: number, z: number) => this.map[(((cz + z) % N) + N) % N * N + ((((cx + x) % N) + N) % N)] === 1
    const pos: number[] = []
    const shade: number[] = []
    const idx: number[] = []
    const quad = (s: number, ...c: number[]) => {
      const i = pos.length / 3
      pos.push(...c)
      shade.push(s, s, s, s)
      idx.push(i, i + 1, i + 2, i + 2, i + 3, i)
    }
    for (let z = -radius; z <= radius; z++)
      for (let x = -radius; x <= radius; x++) {
        if (!has(x, z) || x * x + z * z > radius * radius) continue
        const [x0, x1, z0, z1] = [x * CELL, (x + 1) * CELL, z * CELL, (z + 1) * CELL]
        quad(1, x0, THICK, z0, x0, THICK, z1, x1, THICK, z1, x1, THICK, z0)
        quad(0.7, x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1)
        // 挨着的两朵云之间没有面
        if (!has(x - 1, z)) quad(0.9, x0, 0, z0, x0, 0, z1, x0, THICK, z1, x0, THICK, z0)
        if (!has(x + 1, z)) quad(0.9, x1, 0, z0, x1, THICK, z0, x1, THICK, z1, x1, 0, z1)
        if (!has(x, z - 1)) quad(0.8, x0, 0, z0, x0, THICK, z0, x1, THICK, z0, x1, 0, z0)
        if (!has(x, z + 1)) quad(0.8, x0, 0, z1, x1, 0, z1, x1, THICK, z1, x0, THICK, z1)
      }
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    this.geometry.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1))
    this.geometry.setIndex(idx)
  }
}
