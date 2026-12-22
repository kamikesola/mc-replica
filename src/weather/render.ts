import * as THREE from 'three'
import type Terrain from '../terrain'
import { BLOCK_OF, FLUIDS, FluidKind, NAME_BY_BLOCK, propOf } from '../terrain/blocks'
import { collisionBoxes } from '../control/shapes'
import { LegacyRandomSource } from '../terrain/worldgen/random/LegacyRandomSource'
import type { LightningBolt } from './lightning'

/**
 * 雨、雪、溅起来的水花、闪电的画法（v20，移植自原版 1.21.4 WeatherEffectRenderer、LightningBoltRenderer）。
 *
 * 雨雪不是一滴一滴的粒子，而是玩家周围 21×21 列、每列一张竖着的长方形贴图：
 *
 *   范围     相机上下各 10 格，最低到这一列的地面（Terrain.rainTop）——所以屋檐下面没有雨，站在屋里能看到外面在下
 *   朝向     每一列的贴图都是绕着玩家转的（垂直于从玩家到这一列的方向），看过去总是正对着
 *   往下掉   贴图的 v 坐标随时间滚动；每一列用坐标当种子，速度、起点都不一样
 *   雪       慢得多，还会左右飘（随机的 u 偏移随时间变），亮度往天亮的方向提一点
 *   远近     越远越淡（离玩家 10 格处剩一半），整体再乘下雨的程度，所以开始和停的时候是慢慢出现、消失的
 *
 * 贴图是代码画的（原版的 rain.png、snow.png 有版权）。颜色直接按 sRGB 写进画面，和天空盘一样自己写着色器。
 */

const RADIUS = 10

/** 雨雪、水花、云共用的材质：贴图 × 顶点颜色，自己算雾 */
export function weatherMaterial(map: THREE.Texture | null, opts: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { map: { value: map }, fogColor: { value: new THREE.Color() }, fogNear: { value: 1e6 }, fogFar: { value: 1e6 + 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 tint;
      varying vec2 vUv;
      varying vec4 vTint;
      varying float vDepth;
      void main() {
        vUv = uv;
        vTint = tint;
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vDepth = length(p.xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying vec2 vUv;
      varying vec4 vTint;
      varying float vDepth;
      void main() {
        vec4 c = texture2D(map, vUv) * vTint;
        if (c.a < 0.01) discard;
        c.rgb = mix(c.rgb, fogColor, smoothstep(fogNear, fogFar, vDepth));
        gl_FragColor = c;
      }`,
    ...opts
  })
}

/** 每帧重写的一堆四边形 */
class Quads {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly pos: Float32Array
  private readonly uv: Float32Array
  private readonly tint: Float32Array
  private n = 0

  constructor(
    readonly max: number,
    map: THREE.Texture,
    order: number
  ) {
    const g = new THREE.BufferGeometry()
    this.pos = new Float32Array(max * 12)
    this.uv = new Float32Array(max * 8)
    this.tint = new Float32Array(max * 16)
    const dyn = (a: Float32Array, k: number) => {
      const b = new THREE.BufferAttribute(a, k)
      b.setUsage(THREE.DynamicDrawUsage)
      return b
    }
    g.setAttribute('position', dyn(this.pos, 3))
    g.setAttribute('uv', dyn(this.uv, 2))
    g.setAttribute('tint', dyn(this.tint, 4))
    const idx: number[] = []
    for (let i = 0; i < max; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 3, i * 4)
    g.setIndex(idx)
    this.mesh = new THREE.Mesh(g, weatherMaterial(map))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = order
    this.mesh.visible = false
  }

  begin(): void {
    this.n = 0
  }

  /** 四个角：[x, y, z, u, v] × 4，和一个颜色 */
  add(c: number[], r: number, g: number, b: number, a: number): void {
    if (this.n >= this.max) return
    const i = this.n++
    for (let k = 0; k < 4; k++) {
      this.pos.set(c.slice(k * 5, k * 5 + 3), i * 12 + k * 3)
      this.uv.set(c.slice(k * 5 + 3, k * 5 + 5), i * 8 + k * 2)
      this.tint[i * 16 + k * 4] = r
      this.tint[i * 16 + k * 4 + 1] = g
      this.tint[i * 16 + k * 4 + 2] = b
      this.tint[i * 16 + k * 4 + 3] = a
    }
  }

  end(): void {
    this.mesh.visible = this.n > 0
    this.mesh.geometry.setDrawRange(0, this.n * 6)
    if (this.n) for (const k of ['position', 'uv', 'tint']) this.mesh.geometry.attributes[k].needsUpdate = true
  }
}

interface Drop {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  age: number
  life: number
  size: number
  smoke: boolean
  ground: number
}

/** 每帧要的东西 */
export interface WeatherFrame {
  camera: THREE.PerspectiveCamera
  /** 游戏跑了多少 tick、两个 tick 之间走到哪 */
  tick: number
  partial: number
  rain: number
  lightmap: Uint8Array
  fog: { color: THREE.Color; near: number; far: number }
}

export class RainRenderer {
  private readonly rain: Quads
  private readonly snow: Quads
  private readonly splash: Quads
  private drops: Drop[] = []
  private lastTick = -1
  private readonly group = new THREE.Group()
  private readonly drip = new THREE.Vector3()

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {
    const n = (2 * RADIUS + 1) ** 2
    this.rain = new Quads(n, paintRain(), 6)
    this.snow = new Quads(n, paintSnow(), 6)
    this.splash = new Quads(1500, paintSplash(), 6)
    this.group.add(this.rain.mesh, this.snow.mesh, this.splash.mesh)
    scene.add(this.group)
  }

  update(f: WeatherFrame): void {
    if (this.lastTick < 0 || f.tick - this.lastTick > 20) this.lastTick = f.tick
    while (this.lastTick < f.tick) {
      this.lastTick++
      this.tick(f)
    }
    for (const q of [this.rain, this.snow, this.splash]) {
      q.begin()
      const u = q.mesh.material.uniforms
      u.fogColor.value.copy(f.fog.color)
      u.fogNear.value = f.fog.near
      u.fogFar.value = f.fog.far
    }
    // 坐标都相对相机所在的那一格，离原点很远的地方也不会抖
    const cam = f.camera.position
    const ox = Math.floor(cam.x)
    const oy = Math.floor(cam.y)
    const oz = Math.floor(cam.z)
    this.group.position.set(ox, oy, oz)
    if (f.rain > 0) this.columns(f, ox, oy, oz)
    this.splashes(f, ox, oy, oz)
    for (const q of [this.rain, this.snow, this.splash]) q.end()
  }

  /** 原版 WeatherEffectRenderer.collectColumnInstances + renderInstances */
  private columns(f: WeatherFrame, ox: number, oy: number, oz: number): void {
    const cam = f.camera.position
    const w = this.terrain.weather
    for (let z = oz - RADIUS; z <= oz + RADIUS; z++)
      for (let x = ox - RADIUS; x <= ox + RADIUS; x++) {
        const top = this.terrain.rainTop(x, z)
        if (top === null) continue
        const y0 = Math.max(oy - RADIUS, top)
        const y1 = Math.max(oy + RADIUS, top)
        if (y1 <= y0) continue
        const kind = w.precipitationAt(x, oy, z)
        if (!kind || kind === 'none') continue
        const seed = (Math.imul(Math.imul(x, x), 3121) + Math.imul(x, 45238971)) ^ (Math.imul(Math.imul(z, z), 418711) + Math.imul(z, 13761))
        const r = new LegacyRandomSource(BigInt(seed))
        const light = this.light(f.lightmap, x, Math.max(oy, top), z, kind === 'snow')
        let u = 0
        let v: number
        if (kind === 'rain') {
          const k = (f.tick & 131071) + ((Math.imul(Math.imul(x, x), 3121) + Math.imul(x, 45238971) + Math.imul(Math.imul(z, z), 418711) + Math.imul(z, 13761)) & 255)
          v = (-((k + f.partial) / 32) * (3 + r.nextFloat())) % 32
        } else {
          const t = f.tick + f.partial
          u = r.nextDouble() + t * 0.01 * Math.fround(r.nextGaussian())
          v = r.nextDouble() + t * Math.fround(r.nextGaussian()) * 0.001 - ((f.tick & 511) + f.partial) / 512
        }
        // 贴图的宽边垂直于玩家到这一列的方向
        const dx = x + 0.5 - cam.x
        const dz = z + 0.5 - cam.z
        const d2 = dx * dx + dz * dz
        const gx = x - ox
        const gz = z - oz
        const len = Math.hypot(gx, gz) || 1
        const hx = gx || gz ? (-gz / len) * 0.5 : 0.5
        const hz = gx || gz ? (gx / len) * 0.5 : 0
        const near = Math.max(0, 1 - d2 / (RADIUS * RADIUS))
        const a = (0.5 + near * ((kind === 'rain' ? 1 : 0.8) - 0.5)) * f.rain
        const [cx, cz] = [gx + 0.5, gz + 0.5]
        const [a0, a1] = [y0 - oy, y1 - oy]
        ;(kind === 'rain' ? this.rain : this.snow).add(
          [cx - hx, a1, cz - hz, u, y0 * 0.25 + v, cx + hx, a1, cz + hz, u + 1, y0 * 0.25 + v, cx + hx, a0, cz + hz, u + 1, y1 * 0.25 + v, cx - hx, a0, cz - hz, u, y1 * 0.25 + v],
          ...light,
          a
        )
      }
  }

  /** 光照贴图的颜色；雪往亮的那边提（原版 (光 × 3 + 15) / 4） */
  private light(lightmap: Uint8Array, x: number, y: number, z: number, snow: boolean): [number, number, number] {
    const l = this.terrain.lightAt(x, y, z)
    let sky = l?.sky ?? 15
    let block = l?.block ?? 0
    if (snow) {
      sky = (sky * 3 + 15) >> 2
      block = (block * 3 + 15) >> 2
    }
    const i = (sky * 16 + block) * 3
    return [lightmap[i] / 255, lightmap[i + 1] / 255, lightmap[i + 2] / 255]
  }

  /** 一个 tick：雨滴落地溅起的水花（原版 WeatherEffectRenderer.tickRainParticles）；岩浆、岩浆块、点着的营火上是烟 */
  private tick(f: WeatherFrame): void {
    for (const d of this.drops) {
      d.age++
      d.vy += d.smoke ? 0.004 : -0.06
      d.x += d.vx
      d.y += d.vy
      d.z += d.vz
      if (d.y < d.ground) d.age = d.life // 掉回地上就没了
      d.vx *= 0.98
      d.vy *= 0.98
      d.vz *= 0.98
    }
    this.drops = this.drops.filter((d) => d.age < d.life)
    const n = Math.floor(100 * f.rain * f.rain)
    const cam = f.camera.position
    const rand = (k: number) => Math.floor(Math.random() * k)
    for (let i = 0; i < n; i++) {
      const x = Math.floor(cam.x) + rand(21) - 10
      const z = Math.floor(cam.z) + rand(21) - 10
      const top = this.terrain.rainTop(x, z)
      const cy = Math.floor(cam.y)
      if (top === null || top > cy + 10 || top < cy - 10) continue
      if (this.terrain.weather.precipitationAt(x, top, z) !== 'rain') continue
      const s = this.terrain.getBlock(x, top - 1, z)
      if (s === null) continue
      const [px, pz] = [Math.random(), Math.random()]
      // 溅在方块的顶面上（台阶、楼梯按碰撞箱），或者水面上
      let h = FLUIDS[s].kind !== FluidKind.none ? FLUIDS[s].amount / 9 : 0
      for (const b of collisionBoxes(s)) if (px >= b.minX && px <= b.maxX && pz >= b.minZ && pz <= b.maxZ) h = Math.max(h, b.maxY)
      const name = NAME_BY_BLOCK[BLOCK_OF[s]]
      const smoke = FLUIDS[s].kind === FluidKind.lava || name === 'minecraft:magma_block' || (name.endsWith('campfire') && propOf(s, 'lit') === 'true')
      this.drops.push({
        x: x + px, y: top - 1 + h, z: z + pz,
        vx: smoke ? 0 : (Math.random() * 2 - 1) * 0.04, vy: smoke ? 0.02 : Math.random() * 0.2 + 0.1, vz: smoke ? 0 : (Math.random() * 2 - 1) * 0.04,
        age: 0, life: smoke ? 8 / (Math.random() * 0.8 + 0.2) : Math.min(40, 8 / (Math.random() * 0.8 + 0.2)),
        size: smoke ? 0.1 : 0.05 + Math.random() * 0.05, smoke, ground: top - 1 + h
      })
    }
  }

  private splashes(f: WeatherFrame, ox: number, oy: number, oz: number): void {
    if (!this.drops.length) return
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(f.camera.quaternion)
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(f.camera.quaternion)
    const t = f.partial
    for (const d of this.drops) {
      const p = this.drip.set(d.x + d.vx * t - ox, d.y + Math.max(d.vy, 0) * t - oy + d.size, d.z + d.vz * t - oz)
      const [r, g, b] = this.light(f.lightmap, Math.floor(d.x), Math.floor(d.y + 0.1), Math.floor(d.z), false)
      const s = d.size
      const u = d.smoke ? 0.5 : 0
      const at = (a: number, c: number) => [p.x + right.x * a * s + up.x * c * s, p.y + right.y * a * s + up.y * c * s, p.z + right.z * a * s + up.z * c * s]
      const k = d.smoke ? 0.35 : 1
      this.splash.add([...at(-1, 1), u, 0, ...at(1, 1), u + 0.5, 0, ...at(1, -1), u + 0.5, 1, ...at(-1, -1), u, 1], r * k, g * k, b * k, 1)
    }
  }
}

// ---------------------------------------------------------------- 闪电

/**
 * 闪电的形状（原版 LightningBoltRenderer）：从落地点往上 8 段、每段 16 格，每段随机歪几格；
 * 主干外加两根从半空分出去的岔，每根画 4 层，越外层越粗，叠加混合所以中间最亮
 */
export function boltShape(seed: bigint): Float32Array {
  const xs = new Float32Array(8)
  const zs = new Float32Array(8)
  let ax = 0
  let az = 0
  const r = new LegacyRandomSource(seed)
  for (let i = 7; i >= 0; i--) {
    xs[i] = ax
    zs[i] = az
    ax += r.nextInt(11) - 5
    az += r.nextInt(11) - 5
  }
  const out: number[] = []
  for (let layer = 0; layer < 4; layer++) {
    const q = new LegacyRandomSource(seed)
    for (let k = 0; k < 3; k++) {
      const from = k > 0 ? 7 - k : 7
      const to = k > 0 ? from - 2 : 0
      let x = xs[from] - ax
      let z = zs[from] - az
      for (let y = from; y >= to; y--) {
        const px = x
        const pz = z
        const spread = k === 0 ? 11 : 31
        x += q.nextInt(spread) - (spread >> 1)
        z += q.nextInt(spread) - (spread >> 1)
        let w1 = 0.1 + layer * 0.2
        if (k === 0) w1 *= y * 0.1 + 1
        let w0 = 0.1 + layer * 0.2
        if (k === 0) w0 *= (y - 1) * 0.1 + 1
        const side = (sx: number, sz: number, tx: number, tz: number) => {
          const a = [x + sx * w0, y * 16, z + sz * w0]
          const b = [px + sx * w1, (y + 1) * 16, pz + sz * w1]
          const c = [px + tx * w1, (y + 1) * 16, pz + tz * w1]
          const d = [x + tx * w0, y * 16, z + tz * w0]
          out.push(...a, ...b, ...c, ...c, ...d, ...a)
        }
        side(-1, -1, 1, -1)
        side(1, -1, 1, 1)
        side(1, 1, -1, 1)
        side(-1, 1, -1, -1)
      }
    }
  }
  return new Float32Array(out)
}

export class LightningRenderer {
  private readonly group = new THREE.Group()
  private readonly built = new Map<LightningBolt, { seed: bigint; mesh: THREE.Mesh }>()
  /** 原版：颜色 (0.45, 0.45, 0.5)，透明度 0.3，叠加 */
  private readonly material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(0.45, 0.45, 0.5, 0.3); }'
  })

  constructor(scene: THREE.Scene) {
    scene.add(this.group)
  }

  update(bolts: readonly LightningBolt[]): void {
    for (const [b, m] of this.built)
      if (!bolts.includes(b) || m.seed !== b.seed) {
        this.group.remove(m.mesh)
        m.mesh.geometry.dispose()
        this.built.delete(b)
      }
    for (const b of bolts) {
      if (this.built.has(b)) continue
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(boltShape(b.seed), 3))
      const mesh = new THREE.Mesh(g, this.material)
      mesh.position.set(b.x, b.y, b.z)
      mesh.frustumCulled = false
      mesh.renderOrder = 7
      this.group.add(mesh)
      this.built.set(b, { seed: b.seed, mesh })
    }
  }
}

// ---------------------------------------------------------------- 贴图

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.Texture {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.flipY = false // v = 0 是图片最上面，和原版的贴图坐标一样
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = t.minFilter = THREE.NearestFilter
  t.generateMipmaps = false
  t.colorSpace = THREE.NoColorSpace
  return t
}

/** 固定种子，每次打开都是同一张 */
const seeded = (s: number) => {
  const r = new LegacyRandomSource(BigInt(s))
  return (n: number) => r.nextInt(n)
}

/** 雨：64×256，一根根竖着的细线，深浅不一，上淡下浓 */
function paintRain(): THREE.Texture {
  return canvasTexture(64, 256, (g) => {
    const r = seeded(20)
    for (let i = 0; i < 38; i++) {
      const x = r(64)
      const y = r(256)
      const len = 10 + r(26)
      const a = 0.25 + r(40) / 100
      const blue = 205 + r(50)
      for (let k = 0; k < len; k++) {
        g.fillStyle = `rgba(${95 + r(30)}, ${125 + r(35)}, ${blue}, ${a * Math.min(1, (k + 2) / (len * 0.5))})`
        g.fillRect(x, (y + k) % 256, 1, 1)
      }
    }
  })
}

/** 雪：64×256，一片片小雪花（1~3 像素的十字、方块） */
function paintSnow(): THREE.Texture {
  return canvasTexture(64, 256, (g) => {
    const r = seeded(21)
    for (let i = 0; i < 130; i++) {
      const x = r(62) + 1
      const y = r(254) + 1
      g.fillStyle = `rgba(255, 255, 255, ${0.6 + r(40) / 100})`
      const kind = r(4)
      g.fillRect(x, y, 1, 1)
      if (kind === 1) g.fillRect(x, y, 2, 2)
      if (kind === 2) {
        g.fillRect(x - 1, y, 3, 1)
        g.fillRect(x, y - 1, 1, 3)
      }
      if (kind === 3) g.fillRect(x, y, 2, 1)
    }
  })
}

/** 左半边是水花，右半边是烟 */
function paintSplash(): THREE.Texture {
  return canvasTexture(16, 8, (g) => {
    g.fillStyle = 'rgb(110, 150, 240)'
    for (const [x, y] of [[1, 5], [2, 3], [3, 5], [4, 4], [5, 2], [6, 5]]) g.fillRect(x, y, 1, 1)
    g.fillStyle = 'rgb(180, 205, 255)'
    for (const [x, y] of [[2, 4], [4, 5], [5, 3]]) g.fillRect(x, y, 1, 1)
    g.fillStyle = 'rgb(255, 255, 255)'
    for (const [x, y, w, h] of [[10, 2, 4, 4], [11, 1, 2, 6], [9, 3, 6, 2]]) g.fillRect(x, y, w, h)
  })
}
