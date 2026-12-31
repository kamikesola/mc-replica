import * as THREE from 'three'
import { BlockType } from './blocks'
import Chunk, { CHUNK_SIZE } from './chunk/Chunk'
import Ground from './ground'
import Highlight from './highlight'
import { fillLightHood } from './light/LightEngine'
import Materials from './mesh/materials'
import { meshSection, N, nIndex, POSITION_SCALE, type SectionMesh } from './mesh/mesher'
import { bakeAll, setModels } from './models'
import { loadPackTextures, loadResourcePack, type LoadedPack } from './models/pack'
import WorkerPool from './worker/pool'
import type { ChunkData } from './worker/protocol'
import type { SectionMeshes } from './worker/surface'

export { BlockType } from './blocks'

/** 刚换到屏幕上的时候，一帧最多花多少毫秒补网格 */
const CATCH_UP = 8

/**
 * Terrain：看得见的地。方块、光照、流体、红石……都在 ground.ts（v43 分开的），这里只管画：网格、材质、镜头。
 *
 * 整个地形一起看：管理整个世界的区块（对应原项目的 Terrain 类）。
 *
 * 每帧 update() 做三件事：
 *   1. 看玩家在哪个区块
 *   2. 视距内还没加载的区块，按“离玩家近的优先”交给 Worker 生成
 *   3. 视距外的区块卸载，释放显存
 *
 * 另外提供 getBlock / setBlock，给碰撞检测和挖放方块用。
 * 玩家改过的方块记在 edits 里（相当于原项目的 customBlocks），区块卸载后再加载也不会丢。
 *
 * v1 的变化：区块按 16³ 的 section 存储和画。挖一个方块只重建它周围的 section，而不是整根区块。
 * v3 的变化：水和岩浆会流动（fluid/FluidTicker.ts），由 tick() 每个游戏 tick 推进一次。
 * 方块改动先只记下“哪些 section 要重建”，每帧统一重建一次（流体一个 tick 可能改几百格）。
 *
 * v6 的变化：区块生成分两步。
 *   1. 生成方块（Worker，'chunk'）：视距外再多生成一圈
 *   2. 点亮 + 生成网格（Worker，'light'）：周围 8 个区块都生成好了才能做（光会从邻居照过来），做完才显示
 * 之后挖放方块、流体流动，光照在主线程增量更新（light/LightUpdater.ts），亮度变了的 section 也重建网格。
 */
export default class Terrain extends Ground {
  readonly materials: Materials
  readonly highlight: Highlight
  /**
   * 屏幕上的是不是这一片（v47）：几个维度一起开着的时候，只有一片画出来。
   * 不在屏幕上的不做网格、不看镜头，和 node 里的 Ground 一样，只留着人脚下的区块
   */
  shown = true
  /** 刚换到屏幕上，还没有网格的区块 */
  private behind: Chunk[] = []
  /** 最近一次主线程重建 section 网格的耗时 */
  lastRemeshMs = 0
  /** 等待重建网格的 section（"cx,cz,sy"） */
  private dirty = new Set<string>()

  constructor(
    readonly scene: THREE.Scene,
    readonly camera: THREE.PerspectiveCamera,
    /** 和它一起开着：Worker、材质、资源包都用它的 */
    private readonly twin?: Terrain
  ) {
    super(twin ? twin.pool.room() : new WorkerPool())
    this.materials = twin?.materials ?? new Materials()
    this.highlight = twin?.highlight ?? new Highlight(scene)
    this.look = twin?.look ?? { greedy: true, pack: null, resourcePack: null }
    if (twin) this.shown = false
  }
  /** 几片地共用的：贪婪网格开关（G 键，关掉就是 v0 那样一个面一个四边形，方便对比）、资源包 */
  private readonly look: { greedy: boolean; pack: LoadedPack | null; resourcePack: string | null }
  get greedy(): boolean {
    return this.look.greedy
  }

  /** 从屏幕上撤下来：网格都不要了，方块和光照留着 */
  hide(): void {
    this.shown = false
    this.behind = []
    this.dirty.clear()
    for (const c of this.chunks.values()) c.dispose(this.scene)
  }
  /** 换到屏幕上：颜色马上写，网格一帧做一点，近的先来 */
  show(): void {
    this.shown = true
    for (const c of this.chunks.values()) if (c.tints) this.materials.writeTints(c.cx, c.cz, c.tints)
    const { x, z } = this.camera.position
    const far = (c: Chunk) => (c.cx * 16 + 8 - x) ** 2 + (c.cz * 16 + 8 - z) ** 2
    this.behind = [...this.chunks.values()].filter((c) => c.light).sort((a, b) => far(b) - far(a))
  }
  private catchUp(): void {
    const t0 = performance.now()
    while (this.behind.length && performance.now() - t0 < CATCH_UP) {
      const c = this.behind.pop()!
      if (this.chunks.get(`${c.cx},${c.cz}`) === c) for (let sy = 0; sy < c.meshes.length; sy++) this.remeshSection(c, sy)
    }
  }

  eye(): THREE.Vector3 | null {
    return this.shown ? this.camera.position : null
  }
  protected prepare(): Promise<void> {
    return this.loadModels()
  }
  protected get meshing(): { greedy: boolean } | null {
    return this.shown ? this.look : null
  }
  protected lit(c: Chunk, meshes: SectionMeshes[] | null): void {
    if (!this.shown) return
    // 问的时候还没在屏幕上，回来的时候在了：没有网格，自己做
    if (!meshes) return void this.behind.push(c)
    for (let sy = 0; sy < meshes.length; sy++) this.setSectionMesh(c, sy, meshes[sy])
  }
  protected touched(cx: number, cz: number, sy: number): void {
    if (this.shown) this.dirty.add(`${cx},${cz},${sy}`)
  }
  protected arrived(data: ChunkData): void {
    this.chunks.get(`${data.cx},${data.cz}`)!.tints = data.tints
    if (this.shown) this.materials.writeTints(data.cx, data.cz, data.tints)
  }
  protected unload(c: Chunk): void {
    c.dispose(this.scene)
  }

  /** 每帧：该重画的重画，再看要加载、卸载哪些区块 */
  update(): void {
    if (this.info && this.shown) {
      this.catchUp()
      this.flushRemesh()
      this.materials.flushTints()
    }
    super.update()
  }

  /** 原版资源包（v7.1）：有就读进来、烘焙模型、做纹理数组，发给每个 Worker；只做一次 */
  private modelsReady: Promise<void> | null = null
  /** 读进来的资源包（v10：物品图标、挖掘的裂纹也从这里取） */
  get pack(): LoadedPack | null {
    return this.look.pack
  }
  /** 用的是哪个资源包（F3 显示），没有是 null */
  get resourcePack(): string | null {
    return this.look.resourcePack
  }
  loadModels(): Promise<void> {
    if (this.twin) return this.twin.loadModels()
    this.modelsReady ??= (async () => {
      const pack = await loadResourcePack()
      this.look.pack = pack
      const models = pack ? bakeAll(pack.source) : null
      setModels(models)
      if (pack && models) {
        this.materials.setPackTextures(await loadPackTextures(pack, models.textures))
        this.look.resourcePack = pack.name
      }
      await this.pool.broadcast('models', { models })
    })()
    return this.modelsReady
  }

  setGreedy(on: boolean): void {
    this.look.greedy = on
    this.reload()
  }

  /** 线框开关（K 键）：给每个 section 网格挂一个共用几何体的线框子网格 */
  setWireframe(on: boolean): void {
    this.materials.wireframe = on
    for (const c of this.chunks.values()) for (const m of [...c.meshes, ...c.waterMeshes]) if (m) this.applyWire(m)
  }

  private applyWire(mesh: THREE.Mesh): void {
    const has = mesh.children.length > 0
    if (this.materials.wireframe && !has) {
      const w = new THREE.Mesh(mesh.geometry, this.materials.wire)
      w.renderOrder = 2
      mesh.add(w)
    } else if (!this.materials.wireframe && has) mesh.clear()
  }

  // ---------------------------------------------------------------- 网格

  /** 在主线程重建一个 section 的网格 */
  remeshSection(c: Chunk, sy: number): void {
    if (!c.light) return // 还没点亮的区块没有网格，点亮时一起生成
    const hood = new Uint16Array(N * N * N)
    if (this.fillNeighborhood(c, sy, hood)) c.staleSections.delete(sy)
    else c.staleSections.add(sy)
    const light = new Uint8Array(N * N * N)
    fillLightHood(c.light, c.height, sy, this.info!.hasSkyLight, light)
    const m = meshSection(hood, { greedy: this.greedy, light, origin: [c.cx * CHUNK_SIZE, c.minY + sy * 16, c.cz * CHUNK_SIZE] })
    this.setSectionMesh(c, sy, m.opaque.indices.length + m.water.indices.length > 0 ? m : null)
  }

  /**
   * 填 18³ 的邻域：section 本身 + 四周一圈（可能在相邻的 section 或相邻的区块里）。
   * 先把周围 3×3 个区块取出来，避免每个方块都去 Map 里查一次。没加载的邻居当作空气。
   * 返回 false 表示有邻居区块没加载。
   */
  private fillNeighborhood(c: Chunk, sy: number, out: Uint16Array): boolean {
    const around: (Chunk | undefined)[] = []
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) around.push(this.chunks.get(`${c.cx + dx},${c.cz + dz}`))
    const y0 = c.minY + sy * 16
    for (let ly = -1; ly <= 16; ly++) {
      for (let lz = -1; lz <= 16; lz++) {
        const dz = lz < 0 ? -1 : lz > 15 ? 1 : 0
        for (let lx = -1; lx <= 16; lx++) {
          const dx = lx < 0 ? -1 : lx > 15 ? 1 : 0
          const n = around[(dz + 1) * 3 + (dx + 1)]
          out[nIndex(lx, ly, lz)] = n ? n.get(lx - dx * 16, y0 + ly, lz - dz * 16) : BlockType.air
        }
      }
    }
    return !around.includes(undefined)
  }

  private setSectionMesh(c: Chunk, sy: number, m: { opaque: SectionMesh; water: SectionMesh } | null): void {
    c.disposeSection(this.scene, sy)
    if (!m) return
    c.meshes[sy] = this.toMesh(m.opaque, this.materials.opaque, c, sy)
    c.waterMeshes[sy] = this.toMesh(m.water, this.materials.water, c, sy)
    if (c.waterMeshes[sy]) c.waterMeshes[sy]!.renderOrder = 1 // 水最后画
  }

  private geometry(a: SectionMesh): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3))
    g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2))
    g.setAttribute('info', new THREE.BufferAttribute(a.info, 4))
    g.setAttribute('light', new THREE.BufferAttribute(a.light, 2))
    g.setIndex(new THREE.BufferAttribute(a.indices, 1))
    return g
  }

  /**
   * 只画一个方块的网格（v22，掉下来的沙子）：放在一个空的 section 里照常生成，所以有没有资源包、什么形状，都和放着的时候一模一样。
   * 整个方块一个亮度。方块在 (at, at, at) 那一格，网格放在哪由调用的人定（v24：活塞头的杆会伸到旁边一格，坐标又不能是负的，所以要挪开）
   */
  blockMesh(s: number, sky: number, block: number, at = 0): THREE.Mesh {
    const hood = new Uint16Array(N * N * N)
    hood[nIndex(at, at, at)] = s
    const m = meshSection(hood, { light: new Uint8Array(N * N * N).fill(sky | (block << 4)) })
    const a = m.opaque.indices.length ? m.opaque : m.water
    const mesh = new THREE.Mesh(this.geometry(a), a === m.opaque ? this.materials.opaque : this.materials.water)
    mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(at + 0.5, at + 0.5, at + 0.5), 1 + at)
    return mesh
  }

  private toMesh(a: SectionMesh, material: THREE.Material, c: Chunk, sy: number): THREE.Mesh | null {
    if (a.indices.length === 0) return null
    const g = this.geometry(a)
    // 位置是放大 16 倍存的，three 自己算出来的包围球会大 16 倍。
    // 一个 section 就是 16³ 的立方体，包围球直接写死（视锥剔除用它判断这个 section 在不在屏幕里）
    const S = 16 * POSITION_SCALE
    g.boundingBox = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(S, S, S))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(8, 8, 8), 8 * Math.sqrt(3))
    const mesh = new THREE.Mesh(g, material)
    mesh.position.set(c.cx * CHUNK_SIZE, c.minY + sy * 16, c.cz * CHUNK_SIZE)
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    this.applyWire(mesh)
    this.scene.add(mesh)
    return mesh
  }

  /** 重建所有待重建的 section */
  flushRemesh(): void {
    if (this.dirty.size === 0) return
    const t0 = performance.now()
    for (const k of this.dirty) {
      const [cx, cz, sy] = k.split(',').map(Number)
      const c = this.chunks.get(`${cx},${cz}`)
      if (c) this.remeshSection(c, sy)
    }
    this.dirty.clear()
    this.lastRemeshMs = performance.now() - t0
  }

  /** F3 用的统计 */
  get stats() {
    let bytes = 0
    let meshBytes = 0
    let sectionMeshes = 0
    let vertices = 0
    let quads = 0
    for (const c of this.chunks.values()) {
      bytes += c.byteSize
      for (const m of [...c.meshes, ...c.waterMeshes]) {
        if (!m) continue
        sectionMeshes++
        const g = m.geometry
        for (const a of [g.attributes.position, g.attributes.uv, g.attributes.info, g.attributes.light, g.index!]) meshBytes += (a.array as Uint8Array).byteLength
        vertices += g.attributes.position.count
        quads += g.index!.count / 6
      }
    }
    const height = this.info?.height ?? 0
    let lit = 0
    for (const c of this.chunks.values()) if (c.light) lit++
    return {
      loaded: this.chunks.size,
      lit,
      loading: this.loading.size,
      /** 方块数据（调色板压缩后） */
      bytes,
      /** 同样的区块用 v0 的方式（每格 1 字节）要多少 */
      v0Bytes: this.chunks.size * 16 * 16 * height,
      meshBytes,
      fluidQueue: this.fluids.queued,
      sectionMeshes,
      vertices,
      quads
    }
  }
}
