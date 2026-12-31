import * as THREE from 'three'
import { aboard, type Steering } from './vehicle'
import { Strider } from './strider'
import type Terrain from '../terrain'
import { facingOf, headState, isPistonBase, movingOffset, PISTON_HEAD, STICKY_PISTON } from '../terrain/piston'
import { BLOCK_OF, parseState, withState } from '../terrain/blocks'
import { iconKey, itemIcon, stackIcon } from '../ui/icons'
import type { ItemStack } from '../items/items'
import type { Arrow } from './arrow'
import { orbIcon, type ExperienceOrb } from './orb'
import type { FishingHook, HookFx } from './fishing'
import type { PrimedTnt } from './tnt'
import type { FallingBlock } from './fallingBlock'
import { Canvas, PAINTERS, rng, type TextureName } from '../terrain/textures/painters'
import type { ThrownItem } from './thrown'
import type { Mob } from './mob'
import { Monster } from './monster'
import { trackAhead, trackPos, type CartKind, type Minecart } from './cart'
import { faceTurn } from './faceTurn'
import { Shulker } from './shulker'
import { ARMOR_LAYERS, SHULKER_COLORED, GHAST_SHOOTING, HOGLIN_HEAD, MODEL_SCALE, blazeRod, CREEPER_ARMOR, cubeFaces, ENDERMAN_EYES, MINECART, MODELS, SHEEP_FUR, SLIME_OUTER, SPIDER_EYES, woolColor, type ModelDef } from './models'
import { Blaze } from './blaze'
import { createMob } from './bestiary'
import { Enderman } from './enderman'
import { MagmaCube, Slime } from './slime'
import { Ghast } from './ghast'
import { spawnerActive } from './spawner'
import { isMobKind } from './types'
import { Hoglin, Zoglin } from './hoglin'
import { Piglin, PiglinKin } from './piglins'
import type { SpawnerEntity } from '../items/containers'
import { Witch } from './witch'
import { tint } from '../items/dye'
import { placeFolk, poseFolk, shown } from '../village/render'
import { IronGolem } from '../village/golem'
import { Villager } from '../village/villager'
import { isPet, petKey, petLayers, petSkin, posePet, wetShade } from './petRender'
import { paintTexture } from './textures'
import { WITHER_ARMOR } from '../wither/models'
import { armorDrift, poseWither, witherScale, witherSkin } from '../wither/render'
import { Wither } from '../wither/wither'
import { MASK_H, MASK_W, trimMask, trimShades } from './trimArt'
import { armorAsset, trimPalette } from '../items/trims'

/**
 * 画生物（v11 动物，v11.1 怪物）：每只一个 THREE.Group，部件按原版 ModelPart 的层次摆好，每帧更新姿势。
 *
 * 变换照原版 LivingEntityRenderer：
 *   绕 y 轴转 180° - 身体朝向 → 缩放 (-1, -1, 1)（模型空间 y 朝下、x 反过来）→ 往上抬 1.501 格
 *   死了：绕 z 轴倒下，角度 = min(√((deathTime + t - 1) / 20 × 1.6), 1) × 90°（蜘蛛翻过来是 180°）
 *   受伤 / 死了：整体发红（原版 OverlayTexture：混 30% 的红）
 * 动作照原版各模型的 setupAnim：
 *   四条腿：cos(走路相位 × 0.6662 (+π)) × 1.4 × 走路幅度，对角的两条腿一起摆
 *   头：抬头低头、左右转（相对身体）
 *   羊吃草：头往下低 9/16 格、往前点头；鸡：翅膀扑
 *   僵尸（AnimationUtils.animateZombieArms）：两只手往前伸（攻击时举得更高），挥手时往下砍，手臂随时间轻轻晃
 *   骷髅（HumanoidModel）：走路时手前后摆；在攻击时两手平举拉弓（BOW_AND_ARROW），右手拿着弓
 *   苦力怕（CreeperRenderer）：膨胀时变胖、变矮一点、一闪一闪地发白（scale 和 getWhiteOverlayProgress）
 *   蜘蛛（SpiderModel）：8 条腿按相位两两交替；眼睛单独一层，不受光照（晚上也是亮红的）
 *   史莱姆（SlimeRenderer，v27）：外面一层半透明的胶；整个放大 size 倍，跳起来拉长、落地压扁
 *   女巫（WitchModel）：腿摆得慢一半，鼻子一直在抖；喝药的时候鼻子翘起来，瓶子举在嘴边
 *   末影人（EndermanModel）：手脚摆的幅度小；盯上人的时候头往上抬、嘴张开、浑身发抖；手里抱着方块
 *   烈焰人（BlazeModel，v29）：12 根烟杆分三圈绕着转；自己发亮，要开火的时候身上着火
 * 亮度：生物所在那一格的天空光、方块光查光照贴图（和地上的物品一样）。
 */

const FIRE = parseState('minecraft:fire')!

interface Built {
  root: THREE.Group
  parts: Map<string, THREE.Object3D>
  fur: Map<string, THREE.Object3D> | null
  materials: THREE.MeshBasicMaterial[]
  /** 不跟着光照变的材质（蜘蛛眼睛）：删的时候一起 dispose */
  extra: THREE.MeshBasicMaterial[]
  furMaterial: THREE.MeshBasicMaterial | null
  /** 闪白 / 发红（原版 OverlayTexture）：rgb + 混合比例 */
  overlay: THREE.Vector4
  flip: THREE.Group
  /** v29：身上的火 */
  fire?: THREE.Mesh
  /** v31：拿着、穿着什么（变了就重新搭） */
  gear: string
  /** v27：女巫嘴边的药瓶；末影人抱着的方块 */
  held?: THREE.Object3D
  carried?: { key: number; mesh: THREE.Mesh | null; at: THREE.Group }
  /** v40：村民举着的东西 */
  offer?: THREE.Mesh
  /** v39：马的花纹和马铠、狼猫的项圈……：套在外面的几层，姿势和身子一样；乘上什么颜色 */
  coats: { parts: Map<string, THREE.Object3D>; mat: THREE.MeshBasicMaterial; color?: readonly number[] }[]
}

/** 带“覆盖色”的材质：在光照之后混一点颜色（受伤的红、苦力怕的白） */
export function overlayMaterial(map: THREE.Texture, overlay: THREE.Vector4): THREE.MeshBasicMaterial {
  const mat = new THREE.MeshBasicMaterial({ map, vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide })
  mat.onBeforeCompile = (shader: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }) => {
    shader.uniforms.uOverlay = { value: overlay }
    shader.fragmentShader = 'uniform vec4 uOverlay;\n' + shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, uOverlay.rgb * diffuse, uOverlay.a);')
  }
  mat.customProgramCacheKey = () => 'mob-overlay'
  return mat
}

export class MobRenderer {
  private readonly group = new THREE.Group()
  private readonly built = new Map<Mob, Built>()
  private readonly textures = new Map<string, THREE.Texture>()
  private bowTexture: Promise<THREE.Texture> | null = null

  constructor(
    scene: THREE.Scene,
    readonly terrain: Terrain
  ) {
    scene.add(this.group)
  }

  /** 贴图：资源包里有原版的就用，没有就按同样的 UV 画一张（textures.ts） */
  texture(def: ModelDef): THREE.Texture {
    let t = this.textures.get(def.texture)
    if (!t) {
      const canvas = paintTexture(def)
      const tex = new THREE.CanvasTexture(canvas)
      tex.magFilter = THREE.NearestFilter
      tex.minFilter = THREE.NearestFilter
      tex.colorSpace = THREE.NoColorSpace
      tex.flipY = false
      this.textures.set(def.texture, (t = tex))
      this.terrain.pack?.image(def.texture).then((img) => {
        if (!img) return
        // canvas 是 HTMLCanvasElement | OffscreenCanvas，两种的 getContext 合在一起 TypeScript 推不出是 2d 的，要写明
        const g = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
        g.clearRect(0, 0, canvas.width, canvas.height)
        g.drawImage(img, 0, 0, canvas.width, canvas.height)
        tex.needsUpdate = true
      })
    }
    return t
  }

  buildModel(def: ModelDef, material: THREE.Material): { root: THREE.Group; parts: Map<string, THREE.Object3D> } {
    const root = new THREE.Group()
    const parts = new Map<string, THREE.Object3D>()
    const [tw, th] = def.size
    for (const p of def.parts) {
      const pos: number[] = []
      const uv: number[] = []
      const col: number[] = []
      const idx: number[] = []
      for (const c of p.cubes)
        for (const f of cubeFaces(c)) {
          const base = pos.length / 3
          for (let i = 0; i < 4; i++) {
            pos.push(f.verts[i][0] / 16, f.verts[i][1] / 16, f.verts[i][2] / 16)
            uv.push(f.uvs[i][0] / tw, f.uvs[i][1] / th)
            col.push(f.shade, f.shade, f.shade)
          }
          idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
        }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
      geo.setIndex(idx)
      const pivot = new THREE.Group()
      pivot.position.set(p.pivot[0] / 16, p.pivot[1] / 16, p.pivot[2] / 16)
      pivot.rotation.order = 'ZYX'
      if (p.rot) pivot.rotation.set(p.rot[0], p.rot[1], p.rot[2])
      pivot.userData.rest = [p.pivot[0] / 16, p.pivot[1] / 16, p.pivot[2] / 16, ...(p.rot ?? [0, 0, 0])]
      pivot.add(new THREE.Mesh(geo, material))
      ;(p.parent ? parts.get(p.parent)! : root).add(pivot)
      parts.set(p.name, pivot)
    }
    return { root, parts }
  }

  private build(m: Mob): Built {
    const def = petSkin(m) ?? MODELS[m.kind]
    const overlay = new THREE.Vector4(1, 0, 0, 0)
    const mat = overlayMaterial(this.texture(def), overlay)
    const b_materials: THREE.MeshBasicMaterial[] = []
    const outer = new THREE.Group()
    const flip = new THREE.Group()
    flip.scale.set(-1, -1, 1)
    flip.position.y = 1.501
    const body = this.buildModel(def, mat)
    flip.add(body.root)
    let fur: Map<string, THREE.Object3D> | null = null
    let furMaterial: THREE.MeshBasicMaterial | null = null
    if (m.kind === 'sheep') {
      furMaterial = overlayMaterial(this.texture(SHEEP_FUR), overlay)
      const f = this.buildModel(SHEEP_FUR, furMaterial)
      flip.add(f.root)
      fur = f.parts
    }
    // 蜘蛛的眼睛：同一个模型再画一层，加法混合、不受光照（原版 RenderType.eyes）
    if (m.kind === 'spider') {
      const eyes = new THREE.MeshBasicMaterial({ map: this.texture(SPIDER_EYES), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
      // 只有头上有眼睛：只要头那一块，放进身体模型的头里一起转
      const e = this.buildModel({ ...SPIDER_EYES, parts: [SPIDER_EYES.parts[0]] }, eyes)
      body.parts.get('head')!.add(...e.parts.get('head')!.children)
      b_materials.push(eyes)
    }
    // v27：末影人的眼睛也是自己发光
    if (m.kind === 'enderman') {
      const eyes = new THREE.MeshBasicMaterial({ map: this.texture(ENDERMAN_EYES), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
      body.parts.get('head')!.add(...this.buildModel(ENDERMAN_EYES, eyes).parts.get('head')!.children)
      b_materials.push(eyes)
    }
    // v27：史莱姆外面那层胶：和里面的一起受光照、一起发红
    const layers = [mat]
    if (m.kind === 'slime') {
      const gel = overlayMaterial(this.texture(SLIME_OUTER), overlay)
      gel.transparent = true
      flip.add(this.buildModel(SLIME_OUTER, gel).root)
      layers.push(gel)
    }
    // 骷髅右手拿着弓（原版 ItemInHandLayer）：一张弓的图片，竖着放在手里
    if (m.kind === 'skeleton') body.parts.get('right_arm')!.add(this.bow())
    else if (m.mainHand) b_materials.push(this.inHand(body.parts.get('right_arm')!, { ...m.gear?.main, item: m.mainHand, count: 1 }, m.mainHand === 'minecraft:crossbow' ? 'crossbow' : 'handheld', false, m.kind === 'wither_skeleton'))
    // v31：左手的金子、身上的盔甲
    if (m.gear?.off) b_materials.push(this.inHand(body.parts.get('left_arm')!, m.gear.off, 'item', true))
    if (m.gear) layers.push(...this.wear(body.parts, m.gear.armor, overlay))
    const coats = petLayers(m).map(({ def, color }) => {
      const mat = overlayMaterial(this.texture(def), overlay)
      const l = this.buildModel(def, mat)
      flip.add(l.root)
      b_materials.push(mat)
      return { parts: l.parts, mat, color }
    })
    outer.add(flip)
    this.group.add(outer)
    return { coats, root: outer, parts: body.parts, fur, materials: layers, extra: b_materials, furMaterial, overlay, flip, gear: gearKey(m) }
  }

  /** 身上的盔甲（v31），上面的纹饰（v33，原版 HumanoidArmorLayer.renderTrim：同样的模型再画一层）。返回材质 */
  wear(on: Map<string, THREE.Object3D>, armor: readonly (ItemStack | null)[], overlay: THREE.Vector4): THREE.MeshBasicMaterial[] {
    const out: THREE.MeshBasicMaterial[] = []
    armor.forEach((st, i) => {
      const name = st && armorTexture(st.item, i)
      if (!name) return
      const def = { texture: name, size: [64, 32] as [number, number], parts: ARMOR_LAYERS[i].parts }
      const add = (mat: THREE.MeshBasicMaterial, order: number) => {
        out.push(mat)
        for (const [part, o] of this.buildModel(def, mat).parts) {
          o.traverse((m) => (m.renderOrder = order))
          on.get(part)?.add(...o.children)
        }
      }
      add(overlayMaterial(st.dye === undefined ? this.texture(def) : this.dyed(def, st.dye), overlay), 0)
      const trim = this.trimTexture(st, i === 1)
      if (trim) add(overlayMaterial(trim, overlay), 1) // 和盔甲一模一样的位置，后画就盖在上面（深度相等也算通过）
    })
    return out
  }

  /** 染过的皮甲（v40） */
  private dyed(def: ModelDef, rgb: number): THREE.Texture {
    const key = `dyed|${def.texture}|${rgb}`
    let t = this.textures.get(key)
    if (t) return t
    const img = this.texture(def).image as CanvasImageSource & { width: number; height: number }
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width || 64, height: img.height || 32 })
    const g = canvas.getContext('2d')!
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, canvas.width, canvas.height)
    tint(d.data, rgb)
    g.putImageData(d, 0, 0)
    t = pixelTexture(canvas)
    t.flipY = false
    this.textures.set(key, t)
    return t
  }

  /** 纹饰的贴图：深浅图 + 材料的颜色 */
  private trimTexture(st: ItemStack, leggings: boolean): THREE.Texture | null {
    const palette = trimPalette(st)
    if (!palette) return null
    const key = `trim|${st.trim!.pattern}|${palette.color}|${palette.dark}|${leggings}`
    let t = this.textures.get(key)
    if (!t) {
      const canvas = Object.assign(document.createElement('canvas'), { width: MASK_W, height: MASK_H })
      const g = canvas.getContext('2d')!
      const img = g.createImageData(MASK_W, MASK_H)
      const shades = trimShades(palette.color, palette.dark)
      trimMask(st.trim!.pattern, leggings).forEach((v, i) => v && img.data.set([...shades[v - 1], 255], i * 4))
      g.putImageData(img, 0, 0)
      t = new THREE.CanvasTexture(canvas)
      t.magFilter = t.minFilter = THREE.NearestFilter
      t.colorSpace = THREE.NoColorSpace
      t.flipY = false
      this.textures.set(key, t)
    }
    return t
  }

  /**
   * 手里的东西（v30，原版 ItemInHandLayer + 物品模型的 thirdperson_righthand）：handheld 是剑、斧，item 是别的，弩有自己的摆法（v31）。
   * 骷髅的手细，往外挪 1 像素。返回材质（要跟着受光照）
   */
  inHand(arm: THREE.Object3D, st: ItemStack, how: keyof typeof IN_HAND, left: boolean, thin = false): THREE.MeshBasicMaterial {
    const mat = new THREE.MeshBasicMaterial({ map: stackTexture(this.textures, st, this.terrain), transparent: true, alphaTest: 0.1, side: THREE.DoubleSide })
    const at = handMatrix(how, left, thin)
    // 两张贴在一起，侧面看也有一点厚度
    for (const z of [-0.5 / 16, 0.5 / 16]) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0, z), mat)
      mesh.matrixAutoUpdate = false
      mesh.matrix.copy(at)
      arm.add(mesh)
    }
    mat.userData.held = true
    return mat
  }

  private bow(): THREE.Object3D {
    // 没有资源包时画一张简单的弓（木头的弓臂 + 一根白色的弦），不然物品图标会是一个字母
    this.bowTexture ??= (this.terrain.pack ? itemIcon('minecraft:bow', this.terrain.pack) : Promise.resolve(paintBow())).then(
      (url) =>
        new Promise<THREE.Texture>((resolve) => {
          const img = new Image()
          img.onload = () => {
            const tex = new THREE.Texture(img)
            tex.magFilter = THREE.NearestFilter
            tex.minFilter = THREE.NearestFilter
            tex.colorSpace = THREE.NoColorSpace
            tex.needsUpdate = true
            resolve(tex)
          }
          img.src = url
        })
    )
    const mat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.1, side: THREE.DoubleSide })
    this.bowTexture.then((t) => {
      mat.map = t
      mat.needsUpdate = true
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), mat)
    // 手臂的局部空间：y 朝下是手的方向，z 朝前。弓立在 y-z 平面里，转 45° 让斜着画的弓变成竖的
    mesh.rotation.order = 'YXZ'
    mesh.rotation.set(Math.PI / 4, Math.PI / 2, 0)
    mesh.position.set(-1 / 16, 10 / 16, -1 / 16)
    mesh.userData.bow = true
    return mesh
  }

  private discard(b: Built): void {
    b.root.traverse((o: THREE.Object3D) => {
      const mesh = o as THREE.Mesh
      mesh.geometry?.dispose()
      if (mesh.userData?.bow) (mesh.material as THREE.Material).dispose()
    })
    for (const mat of [...b.materials, ...b.extra, b.furMaterial]) mat?.dispose()
  }

  /** 每帧：加新的、删没了的、摆姿势。t 是两个 tick 之间的位置（0..1） */
  update(mobs: Mob[], t: number, lightmap: Uint8Array, mine: Steering | null = null): void {
    const alive = new Set(mobs)
    for (const [m, b] of this.built) {
      if (alive.has(m)) continue
      this.group.remove(b.root)
      this.discard(b)
      this.built.delete(m)
    }
    for (const m of mobs) {
      let b = this.built.get(m)
      // v31：捡了东西、换了装备
      if (b && b.gear !== gearKey(m)) {
        this.group.remove(b.root)
        this.discard(b)
        b = undefined
      }
      if (!b) this.built.set(m, (b = this.build(m)))
      const own = aboard(mine, m)
      this.pose(m, b, own ? mine.t : t, lightmap)
      if (own) b.root.position.add(mine.shift as THREE.Vector3)
    }
  }

  /** at：看哪一格的亮度（刷怪笼里的小怪自己没有位置，v29） */
  private pose(m: Mob, b: Built, t: number, lightmap: Uint8Array, at?: readonly [number, number, number]): void {
    const lerp = (a: number, c: number) => a + (c - a) * t
    const lerpDeg = (a: number, c: number) => a + ((((c - a + 180) % 360) + 360) % 360 - 180) * t
    const p = m.body
    const x = lerp(p.prevPos.x, p.pos.x)
    const y = lerp(p.prevPos.y, p.pos.y)
    const z = lerp(p.prevPos.z, p.pos.z)
    b.root.position.set(x, y, z)
    b.root.visible = !m.vitals.effects.has('invisibility') // v26：隐身的只看得见冒出来的颜色
    // v31：快要僵尸化的发抖（原版 LivingEntityRenderer.isShaking）
    const shaking = ((m instanceof PiglinKin || m instanceof Hoglin) && m.shaking) || (m instanceof Strider && m.cold) // v49：冷得发抖
    const yaw = lerpDeg(m.prevYaw, m.yaw) + (shaking ? Math.cos(m.vitals.tickCount * 3.25) * Math.PI * 0.4 : 0)
    b.root.rotation.set(0, 0, 0)
    b.root.rotateY(((180 - yaw) * Math.PI) / 180)
    if (m.dead) {
      const f = Math.min(Math.sqrt(((m.deathTime + t - 1) / 20) * 1.6), 1)
      b.root.rotateZ((f * (m.kind === 'spider' || m.kind === 'silverfish' ? 180 : 90) * Math.PI) / 180)
    }
    b.root.scale.setScalar(m.scale * (MODEL_SCALE[m.kind] ?? 1))
    // v36：潜影贝：贴着哪面就转过去；传送以后 6 tick 滑到新的地方（原版 ShulkerRenderer）
    if (m instanceof Shulker) {
      faceTurn(b.root, m.face)
      if (m.slide) {
        const k = ((m.slide.left - t) / 6) ** 2
        for (const a of ['x', 'y', 'z'] as const) b.root.position[a] -= (p.pos[a] - m.slide.from[a]) * k
      }
    }
    if (m instanceof Slime) {
      // 原版 SlimeRenderer.scale
      const k = 1 / (lerp(m.prevSquish, m.squish) / (m.size * 0.5 + 1) + 1)
      b.root.scale.set(k * m.size, m.size / k, k * m.size).multiplyScalar(0.999)
    }
    const mon = m instanceof Monster ? m : null
    // v20：闪电苦力怕：外面再套一层，叠加混合、不受光照，贴图斜着滚（原版 EnergySwirlLayer：每 tick 0.01）
    const armored = m instanceof Wither && m.shielded
    if ((m.powered || armored) && !b.fur) {
      const armor = armored ? WITHER_ARMOR : CREEPER_ARMOR // v41：凋灵血剩一半也有
      const tex = this.texture(armor).clone()
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping
      tex.needsUpdate = true
      const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0x808080, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
      const f = this.buildModel(armor, mat)
      b.flip.add(f.root)
      b.fur = f.parts
      b.extra.push(mat)
    }
    if (m.powered) b.extra[b.extra.length - 1]?.map?.offset.setScalar(((m.vitals.tickCount + t) * 0.01) % 1)
    if (armored) b.extra[b.extra.length - 1]?.map?.offset.set(...armorDrift(m.vitals.tickCount + t))

    // 苦力怕膨胀（原版 CreeperRenderer.scale / getWhiteOverlayProgress）
    let white = 0
    b.flip.scale.set(-1, -1, 1)
    if (mon && m.kind === 'creeper') {
      const sw = lerp(mon.prevSwell, mon.swell) / 28
      const f1 = 1 + Math.sin(sw * 100) * sw * 0.01
      let f = Math.min(Math.max(sw, 0), 1)
      f *= f
      f *= f
      b.flip.scale.set(-(1 + f * 0.4) * f1, -(1 + f * 0.1) / f1, (1 + f * 0.4) * f1)
      white = Math.floor(sw * 10) % 2 === 0 ? 0 : Math.min(Math.max(sw, 0.5), 1)
    }

    // 走路
    const speed = m.riding ? 0 : Math.min(lerp(m.prevWalkSpeed, m.walkSpeed), 1) // 坐着腿不动
    const pos = m.walkPos - m.walkSpeed * (1 - t)
    const headYaw = ((lerpDeg(m.prevHeadYaw, m.headYaw) - yaw) * Math.PI) / 180
    const pitch = (lerp(m.prevPitch, m.pitch) * Math.PI) / 180
    const age = m.vitals.tickCount + t
    let whole: THREE.Object3D | null = b.root
    placeFolk(m, b.root, (x, y, z) => this.terrain.getBlock(x, y, z) ?? 0, pos, speed) // v40
    for (const parts of [b.parts, b.fur, ...b.coats.map((c) => c.parts)]) {
      if (!parts) continue
      for (const part of parts.values()) {
        const r = part.userData.rest as number[]
        part.position.set(r[0], r[1], r[2])
        part.rotation.set(r[3], r[4], r[5])
      }
      const swing = (phase: number) => Math.cos(pos * 0.6662 + phase) * 1.4 * speed
      const head = parts.get('head')
      if (head) {
        head.rotation.y = headYaw
        head.rotation.x = pitch
        const hat = parts.get('hat')
        if (hat) hat.rotation.copy(head.rotation)
      }
      if (m.kind === 'chicken') {
        parts.get('right_leg')!.rotation.x = swing(0)
        parts.get('left_leg')!.rotation.x = swing(Math.PI)
        const flap = (Math.sin(lerp(m.prevFlap, m.flap)) + 1) * lerp(m.prevFlapSpeed, m.flapSpeed)
        parts.get('right_wing')!.rotation.z = flap
        parts.get('left_wing')!.rotation.z = -flap
        for (const n of ['beak', 'red_thing']) parts.get(n)!.rotation.copy(head!.rotation)
      } else if (/^(zombie|zombie_villager|skeleton|zombified_piglin|wither_skeleton)$/.test(m.kind)) {
        this.humanoid(parts, mon!, swing, pos, speed, age, t)
      } else if (m instanceof PiglinKin) {
        this.piglin(parts, m, swing, pos, speed, age, t)
      } else if (m instanceof Hoglin || m instanceof Zoglin) {
        // 原版 HoglinModel.setupAnim：平时低着头，撞人的时候往上一挑
        const s = Math.sin(pos) * speed
        parts.get('right_ear')!.rotation.z = -0.6981317 - s
        parts.get('left_ear')!.rotation.z = 0.6981317 + s
        const f = 1 - Math.abs(10 - 2 * m.ram) / 10
        head!.rotation.x = HOGLIN_HEAD + (-0.34906584 - HOGLIN_HEAD) * f
        const step = (phase: number) => Math.cos(pos + phase) * 1.2 * speed
        parts.get('right_front_leg')!.rotation.x = step(0)
        parts.get('left_front_leg')!.rotation.x = step(Math.PI)
        parts.get('right_hind_leg')!.rotation.x = step(Math.PI)
        parts.get('left_hind_leg')!.rotation.x = step(0)
      } else if (m.kind === 'spider') {
        this.spider(parts, pos, speed)
      } else if (isPet(m)) {
        posePet(m, parts, whole, { pos, speed, headYaw, pitch, age, t })
        whole = null
      } else if (m instanceof Villager || m instanceof IronGolem) {
        poseFolk(m, parts, { pos, speed, headYaw, pitch, age, t })
      } else if (m instanceof Witch) {
        this.witch(b, m, swing, age)
      } else if (m instanceof Enderman) {
        this.enderman(b, m, swing, pos, speed, age)
      } else if (m.kind === 'blaze') {
        for (let i = 0; i < 12; i++) {
          const [rx, ry, rz] = blazeRod(i, age)
          parts.get(`rod${i}`)!.position.set(rx / 16, ry / 16, rz / 16)
        }
      } else if (m instanceof Wither) {
        poseWither(m, parts, { yaw, headYaw, pitch, age, t }) // v41
        b.materials[0].map = this.texture(witherSkin(m))
        b.root.scale.setScalar(witherScale(m, t))
      } else if (m.kind === 'slime') {
        // 没有手脚
      } else if (m.kind === 'silverfish') {
        // 原版 SilverfishModel.setupAnim：离第三节越远扭得越厉害；背上的刺跟着那一节
        const get = (n: string) => parts.get(n)!
        for (let i = 0; i < 7; i++) {
          const s = get(`segment${i}`)
          s.rotation.y = Math.cos(age * 0.9 + i * 0.15 * Math.PI) * Math.PI * 0.05 * (1 + Math.abs(i - 2))
          s.position.x = (Math.sin(age * 0.9 + i * 0.15 * Math.PI) * Math.PI * 0.2 * Math.abs(i - 2)) / 16
        }
        for (const [layer, i] of [['layer0', 2], ['layer1', 4], ['layer2', 1]] as const) {
          get(layer).rotation.y = get(`segment${i}`).rotation.y
          if (i !== 2) get(layer).position.x = get(`segment${i}`).position.x
        }
      } else if (m instanceof MagmaCube) {
        // 原版 LavaSlimeModel.setupAnim：跳起来的时候 8 片往两头散开
        const f = Math.max(0, lerp(m.prevSquish, m.squish))
        for (let i = 0; i < 8; i++) parts.get(`cube${i}`)!.position.y = (-(4 - i) * f * 1.7) / 16
      } else if (m instanceof Shulker) {
        // 原版 ShulkerModel.setupAnim：盖子升起来，开得大了还会拧
        const a = (0.5 + lerp(m.prevOpen, m.open)) * Math.PI
        const lid = parts.get('lid')!
        lid.position.y = (16 + Math.sin(a) * 8 + (a > Math.PI ? Math.sin(age * 0.1) * 0.7 : 0)) / 16
        lid.rotation.y = m.open > 0.3 ? (Math.sin(a) - 1) ** 4 * Math.PI * 0.125 : 0
        head!.rotation.y = headYaw + Math.PI
        b.materials[0].map = this.texture(SHULKER_COLORED[m.color] ?? SHULKER_COLORED[16])
      } else if (m instanceof Ghast) {
        for (let i = 0; i < 9; i++) parts.get(`tentacle${i}`)!.rotation.x = 0.2 * Math.sin(age * 0.3 + i) + 0.4
        b.materials[0].map = this.texture(m.charging ? GHAST_SHOOTING : MODELS.ghast)
      } else {
        parts.get('right_hind_leg')!.rotation.x = swing(0)
        parts.get('left_hind_leg')!.rotation.x = swing(Math.PI)
        parts.get('right_front_leg')!.rotation.x = swing(Math.PI)
        parts.get('left_front_leg')!.rotation.x = swing(0)
        // 羊吃草（原版 Sheep.getHeadEatPositionScale / getHeadEatAngleScale）
        if (m.kind === 'sheep' && m.eatTick > 0 && head) {
          const e = m.eatTick
          const posScale = e >= 4 && e <= 36 ? 1 : e < 4 ? (e - t) / 4 : -(e - 40 - t) / 4
          head.position.y += (9 / 16) * posScale
          head.rotation.x = e > 4 && e <= 36 ? Math.PI / 5 + 0.21991149 * Math.sin(((e - 4 - t) / 32) * 28.7) : Math.PI / 5
        }
      }
      // 幼崽的头大一点（原版的幼崽模型：头不跟着身体缩小一半）
      if (head) head.scale.setScalar(m.isBaby ? 1.5 : 1)
      const hat = parts.get('hat')
      if (hat) hat.scale.copy(head!.scale)
    }
    this.offered(b, shown(m))
    if (b.fur) b.fur.get('head')!.parent!.visible = !m.sheared && !(m instanceof Wither && !armored)

    // 亮度 + 受伤变红 / 苦力怕闪白
    const l = at ? this.terrain.lightAt(...at) : this.terrain.lightAt(Math.floor(x), Math.floor(y + p.body.eye), Math.floor(z))
    // v29：烈焰人自己是亮的（原版 BlazeRenderer.getBlockLightLevel）
    const i = ((l?.sky ?? 15) * 16 + (/^(blaze|magma_cube|wither)$/.test(m.kind) ? 15 : (l?.block ?? 0))) * 3
    this.flames(b, m, at !== undefined)
    const rgb = [lightmap[i] / 255, lightmap[i + 1] / 255, lightmap[i + 2] / 255]
    const wet = wetShade(m, t)
    for (const mat of b.materials) mat.color.setRGB(rgb[0] * wet, rgb[1] * wet, rgb[2] * wet)
    for (const { mat, color: c } of b.coats) mat.color.setRGB(rgb[0] * (c?.[0] ?? 1), rgb[1] * (c?.[1] ?? 1), rgb[2] * (c?.[2] ?? 1))
    for (const mat of b.extra) if (mat.userData.held) mat.color.setRGB(rgb[0], rgb[1], rgb[2]) // v30：手里的剑
    if (b.furMaterial) {
      const w = woolColor(m.color)
      b.furMaterial.color.setRGB(rgb[0] * w[0], rgb[1] * w[1], rgb[2] * w[2])
    }
    if (m.vitals.hurtTime > 0 || m.dead) b.overlay.set(1, 0, 0, 0.3)
    else if (white > 0) b.overlay.set(1, 1, 1, white * 0.75)
    else b.overlay.set(1, 1, 1, 0)
  }

  /**
   * 身上的火（v29，原版 EntityRenderDispatcher.renderFlame）：着火的生物，和正要开火的烈焰人。
   * 原版是几张朝着镜头的火焰贴图；这里直接套一团火方块，大小按身体来
   */
  private flames(b: Built, m: Mob, still: boolean): void {
    const on = !still && !m.dead && (m instanceof Blaze ? m.charged : m.vitals.onFire && !m.vitals.fireImmune)
    if (on && !b.fire) {
      const { width, height } = m.body.body
      b.fire = this.terrain.blockMesh(FIRE, 15, 15)
      const w = width * 1.5
      b.fire.scale.set(w, height * 0.9, w)
      b.fire.position.set(-w / 2, 0, -w / 2)
      b.root.add(b.fire)
    }
    if (b.fire) b.fire.visible = on
  }

  // ---------------------------------------------------------------- 刷怪笼里转的小怪（v29）

  private readonly cages = new Map<SpawnerEntity, { kind: string; mob: Mob; built: Built; outer: THREE.Group; spin: number; prev: number; tick: number }>()

  /** 每帧：player 离得近才转（原版 SpawnerRenderer、BaseSpawner.clientTick） */
  updateCages(list: readonly { x: number; y: number; z: number; be: SpawnerEntity }[], player: { x: number; y: number; z: number }, tick: number, t: number, lightmap: Uint8Array): void {
    const shown = new Set<SpawnerEntity>()
    for (const { x, y, z, be } of list) {
      const kind = be.mob.replace('minecraft:', '')
      if (!isMobKind(kind) || (x - player.x) ** 2 + (y - player.y) ** 2 + (z - player.z) ** 2 > 64 * 64) continue
      shown.add(be)
      let c = this.cages.get(be)
      if (c && c.kind !== kind) {
        this.dropCage(be)
        c = undefined
      }
      if (!c) {
        const mob = createMob(kind, 0, 0, 0)
        const built = this.build(mob)
        const outer = new THREE.Group()
        const inner = new THREE.Group()
        const size = Math.max(mob.body.body.width, mob.body.body.height)
        inner.position.y = -0.2
        inner.rotation.x = (-30 * Math.PI) / 180
        inner.scale.setScalar(0.53125 / Math.max(size, 1))
        inner.add(built.root)
        outer.add(inner)
        this.group.add(outer)
        this.cages.set(be, (c = { kind, mob, built, outer, spin: 0, prev: 0, tick }))
      }
      for (; c.tick < tick; c.tick++) {
        c.prev = c.spin
        if (spawnerActive(player, x, y, z)) c.spin += 1000 / (Math.max(be.delay, 0) + 200)
      }
      c.tick = tick
      this.pose(c.mob, c.built, 0, lightmap, [x, y, z])
      c.outer.position.set(x + 0.5, y + 0.4, z + 0.5)
      c.outer.rotation.y = ((c.prev + (c.spin - c.prev) * t) * 10 * Math.PI) / 180
    }
    for (const be of this.cages.keys()) if (!shown.has(be)) this.dropCage(be)
  }

  private dropCage(be: SpawnerEntity): void {
    const c = this.cages.get(be)
    if (!c) return
    this.group.remove(c.outer)
    this.discard(c.built)
    this.cages.delete(be)
  }

  /** 僵尸、骷髅（原版 HumanoidModel.setupAnim + ZombieModel / SkeletonModel） */
  private humanoid(parts: Map<string, THREE.Object3D>, m: Monster, swing: (phase: number) => number, pos: number, speed: number, age: number, t: number): void {
    const ra = parts.get('right_arm')!
    const la = parts.get('left_arm')!
    const head = parts.get('head')!
    parts.get('right_leg')!.rotation.x = swing(0)
    parts.get('left_leg')!.rotation.x = swing(Math.PI)
    if (m.riding)
      // v25：坐着：两条腿往前伸、分开一点（原版 HumanoidModel 的 riding）
      for (const [n, s] of [['right_leg', 1], ['left_leg', -1]] as const) parts.get(n)!.rotation.set(-1.4137167, (s * Math.PI) / 10, s * 0.07853982)
    // 走路时手前后摆（原版 cos(pos × 0.6662 + π) × 2 × speed × 0.5）
    ra.rotation.x = Math.cos(pos * 0.6662 + Math.PI) * speed
    la.rotation.x = Math.cos(pos * 0.6662) * speed
    if (m.kind === 'zombified_piglin') flapEars(parts, pos, speed, age)
    if (m.kind !== 'skeleton' && (m.kind !== 'wither_skeleton' || m.aggressive)) {
      // 原版 AnimationUtils.animateZombieArms
      const at = m.prevAttackAnim + (m.attackAnim - m.prevAttackAnim) * t
      const f = Math.sin(at * Math.PI)
      const f1 = Math.sin((1 - (1 - at) * (1 - at)) * Math.PI)
      ra.rotation.z = 0
      la.rotation.z = 0
      ra.rotation.y = -(0.1 - f * 0.6)
      la.rotation.y = 0.1 - f * 0.6
      // 凋灵骷髅举着剑往前伸（原版 SkeletonModel）
      const f2 = m.kind === 'wither_skeleton' ? -Math.PI / 2 : -Math.PI / (m.aggressive ? 1.5 : 2.25)
      const s = m.kind === 'wither_skeleton' ? -1 : 1
      ra.rotation.x = f2 + s * (f * 1.2 - f1 * 0.4)
      la.rotation.x = f2 + s * (f * 1.2 - f1 * 0.4)
      bobArms(ra, la, age)
    } else if (m.aggressive) {
      // 骷髅拉弓（原版 HumanoidModel.ArmPose.BOW_AND_ARROW）：两只手平举，跟着头转
      ra.rotation.y = -0.1 + head.rotation.y
      la.rotation.y = 0.1 + head.rotation.y + 0.4
      ra.rotation.x = -Math.PI / 2 + head.rotation.x
      la.rotation.x = -Math.PI / 2 + head.rotation.x
    } else {
      // 手里拿着东西（原版 ArmPose.ITEM：右手往前抬一点）
      ra.rotation.x = ra.rotation.x * 0.5 - Math.PI / 10
      bobArms(ra, la, age)
    }
  }

  /** 猪灵、蛮兵（v31，原版 PiglinModel.setupAnim） */
  private piglin(parts: Map<string, THREE.Object3D>, m: PiglinKin, swing: (phase: number) => number, pos: number, speed: number, age: number, t: number): void {
    const get = (n: string) => parts.get(n)!
    const [head, body, ra, la] = [get('head'), get('body'), get('right_arm'), get('left_arm')]
    flapEars(parts, pos, speed, age)
    get('right_leg').rotation.x = swing(0)
    get('left_leg').rotation.x = swing(Math.PI)
    ra.rotation.x = Math.cos(pos * 0.6662 + Math.PI) * speed * (m.mainHand ? 0.5 : 1) - (m.mainHand ? Math.PI / 10 : 0)
    la.rotation.x = Math.cos(pos * 0.6662) * speed
    const pose = m instanceof Piglin ? m.pose : m.aggressive ? 'melee' : 'default'
    const at = m.prevAttackAnim + ((m.attackAnim < m.prevAttackAnim ? 1 : m.attackAnim) - m.prevAttackAnim) * t
    if (at > 0 && at < 1 && pose === 'melee') {
      // 从上往下劈（原版 AnimationUtils.swingWeaponDown）
      const f = Math.sin(at * Math.PI)
      const f1 = Math.sin((1 - (1 - at) * (1 - at)) * Math.PI)
      ra.rotation.set(-1.8849558 + Math.cos(age * 0.09) * 0.15 + f * 2.2 - f1 * 0.4, 0.15707964, 0)
      la.rotation.set(Math.cos(age * 0.19) * 0.5 + f * 1.2 - f1 * 0.4, -0.15707964, 0)
    } else if (pose === 'melee') ra.rotation.x = -1.8
    else if (pose === 'crossbow_hold') {
      ra.rotation.set(-Math.PI / 2 + head.rotation.x + 0.1, -0.3 + head.rotation.y, 0)
      la.rotation.set(-1.5 + head.rotation.x, 0.6 + head.rotation.y, 0)
      return
    } else if (pose === 'crossbow_charge') {
      const f = Math.min((m as Piglin).pulling + t, 25) / 25
      ra.rotation.set(-0.97079635, -0.8, 0)
      la.rotation.set(-0.97079635 + (-Math.PI / 2 + 0.97079635) * f, 0.4 + 0.45 * f, 0)
      return
    } else if (pose === 'admire') {
      head.rotation.set(0.5, 0, 0)
      la.rotation.set(-0.9, 0.5, 0)
    } else if (pose === 'dance') {
      const f = age / 60
      const deg = Math.PI / 180
      get('right_ear').rotation.z = Math.PI / 6 + deg * Math.sin(f * 30) * 10
      get('left_ear').rotation.z = -Math.PI / 6 - deg * Math.cos(f * 30) * 10
      head.position.x += Math.sin(f * 10) / 16
      head.position.y += (Math.sin(f * 40) + 0.4) / 16
      ra.rotation.z = deg * (70 + Math.cos(f * 40) * 10)
      la.rotation.z = -ra.rotation.z
      ra.position.y += (Math.sin(f * 40) * 0.5 - 0.5) / 16
      la.position.y += (Math.sin(f * 40) * 0.5 + 0.5) / 16
      body.position.y += (Math.sin(f * 40) * 0.35) / 16
    }
    bobArms(ra, la, age)
  }

  /** 村民举在手里给你看的（v40，原版 CrossedArmsItemLayer） */
  private offered(b: Built, item: string | null): void {
    const arms = b.parts.get('arms')
    if (!arms || (!item && !b.offer)) return
    if (!b.offer) {
      b.offer = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.1, side: THREE.DoubleSide }))
      b.offer.position.set(0, 3.5 / 16, -5 / 16)
      b.offer.rotation.x = Math.PI + 0.75
      arms.add(b.offer)
      b.materials[0].addEventListener('dispose', () => (b.offer!.material as THREE.Material).dispose())
    }
    b.offer.visible = !!item
    const mat = b.offer.material as THREE.MeshBasicMaterial
    if (item) mat.map = stackTexture(this.textures, { item, count: 1 }, this.terrain)
    mat.color.copy(b.materials[0].color)
  }

  /** 女巫（v27，原版 WitchModel.setupAnim） */
  private witch(b: Built, m: Witch, swing: (phase: number) => number, age: number): void {
    b.parts.get('right_leg')!.rotation.x = swing(0) * 0.5
    b.parts.get('left_leg')!.rotation.x = swing(Math.PI) * 0.5
    const nose = b.parts.get('nose')!
    const f = 0.01 * (m.id % 10)
    nose.rotation.x = (Math.sin(age * f) * 4.5 * Math.PI) / 180
    nose.rotation.z = (Math.cos(age * f) * 2.5 * Math.PI) / 180
    if (m.drinking) {
      nose.position.set(0, 1 / 16, -1.5 / 16)
      nose.rotation.x = -0.9
      if (!b.held) {
        const mat = new THREE.MeshBasicMaterial({ map: stackTexture(this.textures, m.drinking, this.terrain), transparent: true, alphaTest: 0.1, side: THREE.DoubleSide })
        b.held = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), mat)
        b.held.userData.bow = true // 和弓一样，材质是自己的，删的时候一起 dispose
        b.held.position.set(0, -1 / 16, -8 / 16)
        b.held.rotation.set(Math.PI - 0.5, 0, 0)
        b.parts.get('head')!.add(b.held)
      }
      const mat = (b.held as THREE.Mesh).material as THREE.MeshBasicMaterial
      mat.map = stackTexture(this.textures, m.drinking, this.terrain)
      mat.color.copy(b.materials[0].color)
    }
    if (b.held) b.held.visible = !!m.drinking
  }

  /** 末影人（v27，原版 EndermanModel.setupAnim、CarriedBlockLayer、EndermanRenderer.getRenderOffset） */
  private enderman(b: Built, m: Enderman, swing: (phase: number) => number, pos: number, speed: number, age: number): void {
    const get = (n: string) => b.parts.get(n)!
    const small = (v: number) => Math.min(Math.max(v * 0.5, -0.4), 0.4)
    const [ra, la] = [get('right_arm'), get('left_arm')]
    ra.rotation.x = Math.cos(pos * 0.6662 + Math.PI) * speed
    la.rotation.x = Math.cos(pos * 0.6662) * speed
    bobArms(ra, la, age)
    ra.rotation.x = small(ra.rotation.x)
    la.rotation.x = small(la.rotation.x)
    get('right_leg').rotation.x = small(swing(0))
    get('left_leg').rotation.x = small(swing(Math.PI))
    if (m.carried !== null) {
      ra.rotation.set(-0.5, 0, 0.05)
      la.rotation.set(-0.5, 0, -0.05)
    }
    if (m.hasTarget) {
      get('head').position.y -= 5 / 16
      get('jaw').position.y += 5 / 16
      b.root.position.x += (Math.random() - Math.random()) * 0.03
      b.root.position.z += (Math.random() - Math.random()) * 0.03
    }
    this.carriedBlock(b, m)
  }

  private carriedBlock(b: Built, m: Enderman): void {
    const p = m.pos
    const l = this.terrain.lightAt(Math.floor(p.x), Math.floor(p.y + 1), Math.floor(p.z))
    const [sky, block] = [l?.sky ?? 15, l?.block ?? 0]
    const key = m.carried === null ? -1 : m.carried * 256 + sky * 16 + block
    if (!b.carried) {
      if (key < 0) return
      const deg = Math.PI / 180
      const at = new THREE.Group()
      const mat = new THREE.Matrix4().makeTranslation(0, 0.6875, -0.75)
      mat.multiply(new THREE.Matrix4().makeRotationX(20 * deg)).multiply(new THREE.Matrix4().makeRotationY(45 * deg))
      mat.multiply(new THREE.Matrix4().makeTranslation(0.25, 0.1875, 0.25)).multiply(new THREE.Matrix4().makeScale(-0.5, -0.5, 0.5)).multiply(new THREE.Matrix4().makeRotationY(90 * deg))
      at.matrixAutoUpdate = false
      at.matrix.copy(mat)
      b.flip.add(at)
      b.carried = { key: -1, mesh: null, at }
    }
    const c = b.carried
    if (c.key === key) return
    if (c.mesh) {
      c.at.remove(c.mesh)
      c.mesh.geometry.dispose()
      c.mesh = null
    }
    c.key = key
    if (m.carried !== null) c.at.add((c.mesh = this.terrain.blockMesh(m.carried, sky, block)))
  }

  /** 蜘蛛的 8 条腿（原版 SpiderModel.setupAnim：在初始角度上加） */
  private spider(parts: Map<string, THREE.Object3D>, pos: number, speed: number): void {
    const f = pos * 0.6662
    const y = (k: number) => -(Math.cos(f * 2 + k) * 0.4) * speed
    const z = (k: number) => Math.abs(Math.sin(f + k) * 0.4) * speed
    const legs: [string, number, number][] = [
      ['hind', 0, 0],
      ['middle_hind', Math.PI, Math.PI],
      ['middle_front', Math.PI / 2, Math.PI / 2],
      ['front', (Math.PI * 3) / 2, (Math.PI * 3) / 2]
    ]
    for (const [n, ky, kz] of legs) {
      const r = parts.get(`right_${n}_leg`)!
      const l = parts.get(`left_${n}_leg`)!
      r.rotation.y += y(ky)
      l.rotation.y -= y(ky)
      r.rotation.z += z(kz)
      l.rotation.z -= z(kz)
    }
  }
}

/** 没有资源包时的弓：16×16，弓臂从左下到右上弯过去，弦是直的 */
function paintBow(): string {
  const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 })
  const g = c.getContext('2d')!
  // 弦：对角线；弓臂：往左上弯出去 3 像素
  for (let i = 0; i <= 13; i++) {
    const off = Math.round(Math.sin((Math.PI * i) / 13) * 3)
    g.fillStyle = '#dddddd'
    g.fillRect(1 + i, 14 - i, 1, 1)
    g.fillStyle = i === 6 || i === 7 ? '#4a2f18' : '#7a5230'
    g.fillRect(1 + i - off, 14 - i - off, 1, 1)
  }
  return c.toDataURL()
}

/** 猪灵的耳朵一扇一扇（v30，原版 AbstractPiglinModel.setupAnim） */
function flapEars(parts: Map<string, THREE.Object3D>, pos: number, speed: number, age: number): void {
  const f = age * 0.1 + pos * 0.5
  const k = 0.08 + speed * 0.4
  parts.get('left_ear')!.rotation.z = -Math.PI / 6 - Math.cos(f * 1.2) * k
  parts.get('right_ear')!.rotation.z = Math.PI / 6 + Math.cos(f) * k
}

/** 物品模型里的 display.thirdperson_righthand（1/16 格、度） */
const IN_HAND = {
  handheld: { move: [0, 4, 0.5], turn: [0, -90, 55], size: 0.85 },
  item: { move: [0, 3, 1], turn: [0, 0, 0], size: 0.55 },
  /** v33：方块（原版 block/block 模型） */
  block: { move: [0, 2.5, 0], turn: [75, 45, 0], size: 0.375 },
  crossbow: { move: [2, 0.1, -3], turn: [-90, 0, -60], size: 0.9 }
} as const
/** 手里的东西摆在手臂的哪里 */
export function handMatrix(how: keyof typeof IN_HAND, left: boolean, thin: boolean): THREE.Matrix4 {
  const { move, turn, size } = IN_HAND[how]
  const side = left ? -1 : 1
  const deg = Math.PI / 180
  const at = new THREE.Matrix4().makeTranslation(thin ? 1 / 16 : 0, 0, 0)
  at.multiply(new THREE.Matrix4().makeRotationX(-90 * deg)).multiply(new THREE.Matrix4().makeRotationY(180 * deg))
  at.multiply(new THREE.Matrix4().makeTranslation(side / 16, 0.125, -0.625)).multiply(new THREE.Matrix4().makeTranslation((side * move[0]) / 16, move[1] / 16, move[2] / 16))
  return at.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(turn[0] * deg, side * turn[1] * deg, side * turn[2] * deg, 'XYZ'))).multiply(new THREE.Matrix4().makeScale(size, size, size))
}
/** 拿着、穿着什么（v31）：变了就重新搭模型 */
const gearKey = (m: Mob): string => petKey(m) + (m.gear ? [m.gear.main, m.gear.off, ...m.gear.armor].map((s) => (s ? iconKey(s) : '')).join() : '')
/** 盔甲的贴图（原版 equipment/humanoid、humanoid_leggings）；头上戴的南瓜、头颅不画 */
function armorTexture(item: string, slot: number): string | null {
  const a = armorAsset(item)
  return a && `entity/equipment/humanoid${slot === 1 ? '_leggings' : ''}/${a.replace('minecraft:', '')}`
}

/** 手臂随时间轻轻晃（原版 AnimationUtils.bobArms） */
export function bobArms(ra: THREE.Object3D, la: THREE.Object3D, age: number): void {
  ra.rotation.z += Math.cos(age * 0.09) * 0.05 + 0.05
  la.rotation.z -= Math.cos(age * 0.09) * 0.05 + 0.05
  ra.rotation.x += Math.sin(age * 0.067) * 0.05
  la.rotation.x -= Math.sin(age * 0.067) * 0.05
}

// ---------------------------------------------------------------- 箭

/**
 * 画箭（原版 ArrowRenderer）：两张交叉的长条（16×4 像素，贴图上 (0,0)~(16,5)）+ 尾巴上一个十字（羽毛），
 * 整体缩到 0.05625 倍（长 0.9 格），先按 yRot - 90° 转、再按 xRot 抬头，插在地里刚插进去时抖一下
 */
export class ArrowRenderer {
  private readonly group = new THREE.Group()
  private readonly meshes = new Map<Arrow, THREE.Group>()
  private readonly geometry: THREE.BufferGeometry
  private readonly material: THREE.MeshBasicMaterial

  constructor(scene: THREE.Scene, private readonly terrain: Terrain) {
    scene.add(this.group)
    const pos: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    const quad = (v: [number, number, number, number, number][]) => {
      const base = pos.length / 3
      for (const [x, y, z, u, w] of v) {
        pos.push((x - 4) * 0.05625, y * 0.05625, z * 0.05625)
        uv.push(u, w)
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
    // 尾巴的十字
    quad([
      [-7, -2, -2, 0, 0.15625],
      [-7, -2, 2, 0.15625, 0.15625],
      [-7, 2, 2, 0.15625, 0.3125],
      [-7, 2, -2, 0, 0.3125]
    ])
    // 两张交叉的长条（原版转 4 次 90°；正反面我们用双面材质，所以只要两张）
    for (const a of [Math.PI / 4, (Math.PI * 3) / 4]) {
      const c = Math.cos(a)
      const s = Math.sin(a)
      quad([
        [-8, -2 * c, -2 * s, 0, 0],
        [8, -2 * c, -2 * s, 0.5, 0],
        [8, 2 * c, 2 * s, 0.5, 0.15625],
        [-8, 2 * c, 2 * s, 0, 0.15625]
      ])
    }
    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    this.geometry.setIndex(idx)
    const canvas = paintArrow()
    const tex = new THREE.CanvasTexture(canvas)
    tex.magFilter = THREE.NearestFilter
    tex.minFilter = THREE.NearestFilter
    tex.colorSpace = THREE.NoColorSpace
    tex.flipY = false
    this.material = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.1, side: THREE.DoubleSide })
    this.terrain.pack?.image('entity/projectiles/arrow').then((img) => {
      if (!img) return
      const g = canvas.getContext('2d')!
      g.clearRect(0, 0, 32, 32)
      g.drawImage(img, 0, 0, 32, 32)
      tex.needsUpdate = true
    })
  }

  update(all: Arrow[], t: number, lightmap: Uint8Array): void {
    const arrows = all.filter((a) => a.damageType === 'arrow') // v38：三叉戟另外画，见 gearRender.ts
    const alive = new Set(arrows)
    for (const [a, g] of this.meshes) {
      if (alive.has(a)) continue
      this.group.remove(g)
      this.meshes.delete(a)
    }
    let light: [number, number, number] | null = null
    for (const a of arrows) {
      let g = this.meshes.get(a)
      if (!g) {
        g = new THREE.Group()
        g.add(new THREE.Mesh(this.geometry, this.material))
        this.meshes.set(a, g)
        this.group.add(g)
      }
      const lp = (x: number, y: number) => x + (y - x) * t
      g.position.set(lp(a.prevPos.x, a.pos.x), lp(a.prevPos.y, a.pos.y), lp(a.prevPos.z, a.pos.z))
      g.rotation.set(0, 0, 0)
      g.rotation.order = 'YZX'
      const shake = a.shake - t
      const wobble = shake > 0 ? -Math.sin(shake * 3) * shake : 0
      g.rotation.y = ((lp(a.prevYaw, a.yaw) - 90) * Math.PI) / 180
      g.rotation.z = (lp(a.prevPitch, a.pitch) * Math.PI) / 180
      g.rotation.x = (wobble * Math.PI) / 180
      const l = this.terrain.lightAt(Math.floor(g.position.x), Math.floor(g.position.y), Math.floor(g.position.z))
      const i = ((l?.sky ?? 15) * 16 + (l?.block ?? 0)) * 3
      light ??= [lightmap[i] / 255, lightmap[i + 1] / 255, lightmap[i + 2] / 255]
    }
    // 所有箭共用一个材质：用第一支箭那里的亮度（够用了）
    if (light) this.material.color.setRGB(light[0], light[1], light[2])
  }
}

/** 没有资源包时的箭：褐色的杆、灰色的头、白色的羽毛（和原版贴图同样的位置） */
function paintArrow(): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
  const g = c.getContext('2d')!
  g.fillStyle = '#6b4a2b'
  g.fillRect(0, 2, 16, 1)
  g.fillStyle = '#e8e8e8'
  g.fillRect(0, 1, 4, 3)
  g.fillStyle = '#9a9a9a'
  g.fillRect(13, 1, 3, 3)
  g.fillStyle = '#e8e8e8'
  g.fillRect(1, 6, 3, 3)
  g.fillStyle = '#6b4a2b'
  g.fillRect(2, 7, 1, 1)
  return c
}

// ---------------------------------------------------------------- 经验球、投掷物、小心心（v18）

/**
 * 贴图不标 sRGB（v21 改对的）：我们的画面直接写 sRGB（core/index.ts 关掉了颜色管理），标了的话采样时会先转成线性，画出来偏暗——
 * 以前掉落物、生物、箭、经验球都暗了一截
 */
const pixelTexture = (image: HTMLCanvasElement | HTMLImageElement): THREE.Texture => {
  const t = new THREE.Texture(image)
  t.magFilter = THREE.NearestFilter
  t.minFilter = THREE.NearestFilter
  t.colorSpace = THREE.NoColorSpace
  t.needsUpdate = true
  return t
}

/** 光照贴图里 (方块光, 天空光) 那一格的颜色 */
export const lightColor = (lightmap: Uint8Array, sky: number, block: number): [number, number, number] => {
  const i = (sky * 16 + block) * 3
  return [lightmap[i] / 255, lightmap[i + 1] / 255, lightmap[i + 2] / 255]
}

/**
 * 经验球（原版 ExperienceOrbRenderer）：始终朝着镜头的 0.3 格小图，11 种大小（贴图 4 × 4 格，点数越多越大）；
 * 颜色在黄绿之间来回变：红 = (sin(时间 / 2) + 1) / 2，绿 1，蓝 = (sin(时间 / 2 + 4.19) + 1) / 10；自己带 7 级亮度，半透明
 */
export class OrbRenderer {
  private readonly group = new THREE.Group()
  private readonly sprites = new Map<ExperienceOrb, THREE.Sprite>()
  private readonly canvas = paintOrbs()
  private readonly icons: THREE.Texture[]

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {
    scene.add(this.group)
    this.icons = Array.from({ length: 11 }, (_, i) => {
      const t = pixelTexture(this.canvas)
      t.repeat.set(0.25, 0.25)
      t.offset.set((i % 4) / 4, 1 - (Math.floor(i / 4) + 1) / 4)
      return t
    })
    terrain.pack?.image('entity/experience_orb').then((img) => {
      if (!img) return
      const g = this.canvas.getContext('2d')!
      g.clearRect(0, 0, 64, 64)
      g.drawImage(img, 0, 0, 64, 64)
      for (const t of this.icons) t.needsUpdate = true
    })
  }

  update(orbs: ExperienceOrb[], t: number, lightmap: Uint8Array): void {
    const alive = new Set(orbs)
    for (const [o, sp] of this.sprites) {
      if (alive.has(o)) continue
      this.group.remove(sp)
      sp.material.dispose()
      this.sprites.delete(o)
    }
    for (const o of orbs) {
      let sp = this.sprites.get(o)
      if (!sp) {
        sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.icons[orbIcon(o.value)], transparent: true, opacity: 0.75, alphaTest: 0.05 }))
        sp.scale.setScalar(0.3)
        this.sprites.set(o, sp)
        this.group.add(sp)
      }
      const lp = (a: number, b: number) => a + (b - a) * t
      const [x, y, z] = [lp(o.prevPos.x, o.pos.x), lp(o.prevPos.y, o.pos.y), lp(o.prevPos.z, o.pos.z)]
      sp.position.set(x, y + 0.175, z)
      const l = this.terrain.lightAt(Math.floor(x), Math.floor(y + 0.25), Math.floor(z))
      const [r, g, b] = lightColor(lightmap, l?.sky ?? 15, Math.min(15, (l?.block ?? 0) + 7))
      const f = (o.age + t) / 2
      sp.material.color.setRGB(((Math.sin(f) + 1) / 2) * r, g, ((Math.sin(f + 4.1887903) + 1) / 10) * b)
    }
  }
}

/** 没有资源包时的经验球：11 个越来越大的小圆球，白的，上色交给材质 */
function paintOrbs(): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
  const g = c.getContext('2d')!
  for (let i = 0; i < 11; i++) {
    const r = 2 + i * 0.55
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x - 7.5, y - 7.5)
        if (d > r) continue
        // 中间亮，外面一圈暗，左上角一点高光
        const v = Math.hypot(x - 6, y - 6) < r * 0.3 ? 255 : d > r - 1.2 ? 150 : 215
        g.fillStyle = `rgb(${v},${v},${v})`
        g.fillRect((i % 4) * 16 + x, Math.floor(i / 4) * 16 + y, 1, 1)
      }
  }
  return c
}

/** v26：药水瓶的图：和物品栏里一样，水的颜色按里面是什么 */
export function stackTexture(cache: Map<string, THREE.Texture>, st: ItemStack, terrain: Terrain): THREE.Texture {
  const key = iconKey(st)
  let t = cache.get(key)
  if (!t) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
    const tex = (t = pixelTexture(canvas))
    cache.set(key, tex)
    void stackIcon(st, terrain.pack).then((url) => {
      const img = new Image()
      img.onload = () => {
        const g = canvas.getContext('2d')!
        g.imageSmoothingEnabled = false
        g.drawImage(img, 0, 0, 64, 64)
        tex.needsUpdate = true
      }
      img.src = url
    })
  }
  return t
}

/** 扔出去的鸡蛋、雪球、附魔之瓶（原版 ThrownItemRenderer）：朝着镜头的物品图标 */
/** 飞着的东西：扔出去的，和末影之眼（v34） */
type Flying = Pick<ThrownItem, 'item' | 'stack' | 'isFire' | 'pos' | 'prevPos'> & { kind: string }

export class ThrownRenderer {
  private readonly group = new THREE.Group()
  private readonly sprites = new Map<Flying, THREE.Sprite>()
  private readonly textures = new Map<string, THREE.Texture>()

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {
    scene.add(this.group)
  }

  private texture(o: Flying): THREE.Texture {
    const item = o.item
    if (o.stack) return stackTexture(this.textures, o.stack, this.terrain)
    let t = this.textures.get(item)
    if (!t) {
      const canvas = paintThrown(item)
      const tex = pixelTexture(canvas)
      t = tex
      this.textures.set(item, tex)
      if (item !== 'llama_spit') this.terrain.pack?.image(item === 'dragon_fireball' ? 'entity/enderdragon/dragon_fireball' : `item/${item.replace('minecraft:', '')}`).then((img) => {
        if (!img) return
        const g = canvas.getContext('2d')!
        g.clearRect(0, 0, 16, 16)
        g.drawImage(img, 0, 0, 16, 16)
        tex.needsUpdate = true
      })
    }
    return t
  }

  update(all: Flying[], t: number, lightmap: Uint8Array): void {
    const list = all.filter((o) => !/^(shulker_bullet|wither_skull)$/.test(o.kind)) // v36、v41：导弹、头颅有自己的模型（cityRender.ts、wither/render.ts）
    const alive = new Set(list)
    for (const [o, sp] of this.sprites) {
      if (alive.has(o)) continue
      this.group.remove(sp)
      sp.material.dispose()
      this.sprites.delete(o)
    }
    for (const o of list) {
      let sp = this.sprites.get(o)
      if (!sp) {
        sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture(o), transparent: true, alphaTest: 0.1 }))
        // 原版 ThrownItemRenderer：小火球 0.75 倍、大火球 3 倍，再乘上物品放在地上的 0.5 倍（v30：小火球以前漏乘了）
        sp.scale.setScalar(o.kind === 'dragon_fireball' ? 2 : o.kind === 'fireball' ? 1.5 : o.kind === 'small_fireball' ? 0.375 : o.kind === 'llama_spit' ? 0.6 : 0.5)
        this.sprites.set(o, sp)
        this.group.add(sp)
      }
      const lp = (a: number, b: number) => a + (b - a) * t
      sp.position.set(lp(o.prevPos.x, o.pos.x), lp(o.prevPos.y, o.pos.y) + (o.kind === 'dragon_fireball' ? 0.25 : o.kind === 'fireball' ? 0.375 : 0.125), lp(o.prevPos.z, o.pos.z))
      const l = this.terrain.lightAt(Math.floor(sp.position.x), Math.floor(sp.position.y), Math.floor(sp.position.z))
      sp.material.color.setRGB(...lightColor(lightmap, l?.sky ?? 15, o.isFire ? 15 : (l?.block ?? 0)))
    }
  }
}

/** 没有资源包时的投掷物：椭圆的蛋、圆的雪球、装着黄绿色东西的瓶子 */
function paintThrown(item: string): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 })
  const g = c.getContext('2d')!
  const [fill, edge, rx, ry] = item === 'minecraft:egg' ? ['#e6d5a0', '#b59a63', 4.5, 6] : item === 'minecraft:snowball' ? ['#ffffff', '#b9cfe0', 5.5, 5.5] : item === 'minecraft:fire_charge' ? ['#f7a13a', '#8c2f12', 5, 5] : item === 'dragon_fireball' ? ['#b13fd0', '#4a1266', 6, 6] : item === 'llama_spit' ? ['#f4f8f2', '#bccdc4', 4, 3.5] : item === 'minecraft:ender_pearl' ? ['#2f8a7c', '#0c3a35', 5.5, 5.5] : ['#c8e05a', '#8fa8a8', 5, 5]
  const cy = item === 'minecraft:experience_bottle' ? 9.5 : 7.5
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const d = Math.hypot((x - 7.5) / (rx as number), (y - cy) / (ry as number))
      if (d > 1) continue
      g.fillStyle = (d > 0.8 ? edge : fill) as string
      g.fillRect(x, y, 1, 1)
    }
  // v35：龙的火球中间亮
  if (item === 'dragon_fireball')
    for (const [x, y, w, h, c] of [[4, 4, 3, 2, '#e79bff'], [6, 6, 4, 4, '#f7d6ff'], [10, 9, 2, 2, '#7a2398'], [4, 9, 2, 2, '#7a2398'], [9, 3, 2, 2, '#d26bf0']] as [number, number, number, number, string][]) {
      g.fillStyle = c
      g.fillRect(x, y, w, h)
    }
  // v30：火球上一块块暗的、亮的，大火球放大了也不是一片纯色
  if (item === 'minecraft:fire_charge')
    for (const [x, y, w, h, c] of [[5, 4, 3, 2, '#ffd86a'], [9, 7, 2, 3, '#c8501a'], [4, 8, 2, 2, '#c8501a'], [7, 9, 2, 2, '#ffe9a0'], [8, 4, 2, 1, '#8c2f12'], [6, 6, 2, 2, '#fff2c0']] as [number, number, number, number, string][]) {
      g.fillStyle = c
      g.fillRect(x, y, w, h)
    }
  if (item === 'minecraft:experience_bottle') {
    g.fillStyle = '#8fa8a8'
    g.fillRect(6, 3, 4, 2)
    g.fillStyle = '#9b6b3a'
    g.fillRect(6, 1, 4, 2)
  }
  return c
}

/** 动物头上的小心心（原版 HeartParticle：慢慢往上飘，16 tick 消失）、喂幼崽时的绿星星 */
export class SparkleFx {
  private readonly group = new THREE.Group()
  private readonly list: { sprite: THREE.Sprite; age: number; vy: number }[] = []
  private readonly heart = pixelTexture(paintArt(['.oo...oo.', 'oxxo.oxxo', 'oxwxoxxxo', 'oxxxxxxxo', 'oxxxxxxxo', '.oxxxxxo.', '..oxxxo..', '...oxo...', '....o....'], { o: '#7a0c0c', x: '#e02020', w: '#ffb0b0' }))
  private readonly happy = pixelTexture(paintArt(['....x....', '....x....', '...xwx...', '..xwwwx..', 'xxwwwwwxx', '..xwwwx..', '...xwx...', '....x....', '....x....'], { x: '#3fbf3f', w: '#b8ffb0' }))

  constructor(scene: THREE.Scene) {
    scene.add(this.group)
  }

  /** v40：生气（原版 angry_villager）：一小团灰黑的云 */
  private readonly angry = pixelTexture(paintArt(['.xx...xx.', 'xooxxxoox', '.xoooox..', '..xooox..', '.xoxxxoox', 'xox...xx.', '.x.......'], { x: '#3a3436', o: '#6e6266' }))

  add(x: number, y: number, z: number, kind: 'heart' | 'happy' | 'angry'): void {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this[kind], alphaTest: 0.1 }))
    sprite.position.set(x, y, z)
    sprite.scale.setScalar(kind === 'happy' ? 0.18 : 0.3)
    this.group.add(sprite)
    this.list.push({ sprite, age: 0, vy: kind === 'happy' ? 0.02 : 0.1 })
  }

  /** dt：经过了多少 tick */
  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]
      p.age += dt
      p.sprite.position.y += p.vy * dt
      p.vy *= Math.pow(0.86, dt)
      if (p.age < 16) continue
      this.group.remove(p.sprite)
      p.sprite.material.dispose()
      this.list.splice(i, 1)
    }
  }
}

/** 横扫的刀光（v19，原版 SweepAttackParticle：一张弧形的白光，8 帧、大约 4 tick） */
export class SweepFx {
  private readonly group = new THREE.Group()
  private readonly list: { sprite: THREE.Sprite; age: number }[] = []
  private readonly texture = pixelTexture(paintSweep())

  constructor(scene: THREE.Scene) {
    scene.add(this.group)
  }

  add(x: number, y: number, z: number): void {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false }))
    sprite.position.set(x, y, z)
    sprite.scale.set(2, 1, 1)
    this.group.add(sprite)
    this.list.push({ sprite, age: 0 })
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]
      p.age += dt
      p.sprite.material.opacity = Math.max(0, 1 - p.age / 4)
      if (p.age < 4) continue
      this.group.remove(p.sprite)
      p.sprite.material.dispose()
      this.list.splice(i, 1)
    }
  }
}

function paintSweep(): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: 32, height: 16 })
  const g = c.getContext('2d')!
  for (let x = 0; x < 32; x++)
    for (let y = 0; y < 16; y++) {
      // 两个椭圆之间的月牙
      const outer = ((x - 15.5) / 15.5) ** 2 + ((y - 3) / 11) ** 2
      const inner = ((x - 15.5) / 14) ** 2 + ((y - 1) / 9) ** 2
      if (outer > 1 || inner < 1 || y < 3) continue
      g.fillStyle = outer > 0.85 ? '#cfd8dc' : '#ffffff'
      g.fillRect(x, y, 1, 1)
    }
  return c
}

function paintArt(rows: string[], palette: Record<string, string>): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: rows[0].length, height: rows.length })
  const g = c.getContext('2d')!
  rows.forEach((r, y) =>
    [...r].forEach((ch, x) => {
      if (!palette[ch]) return
      g.fillStyle = palette[ch]
      g.fillRect(x, y, 1, 1)
    })
  )
  return c
}

// ---------------------------------------------------------------- TNT、浮标（v21）

/** 没有资源包时的方块纹理，画到一张 16 × 16 的画布上 */
function paintBlock(name: TextureName): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: 16, height: 16 })
  const p = new Canvas()
  ;(PAINTERS as Record<string, (c: Canvas, r: () => number) => void>)[name](p, rng(7))
  const img = new ImageData(16, 16)
  img.data.set(p.data)
  c.getContext('2d')!.putImageData(img, 0, 0)
  return c
}

/**
 * 点着的 TNT（原版 TntRenderer）：一个 TNT 方块，每 5 tick 白一下，最后 10 tick 鼓起来。
 * 白的那一下是在外面再套一个半透明的白盒子
 */
export class TntRenderer {
  private readonly group = new THREE.Group()
  private readonly meshes = new Map<PrimedTnt, THREE.Group>()
  private readonly box = new THREE.BoxGeometry(0.98, 0.98, 0.98).translate(0, 0.49, 0)
  private readonly flash = new THREE.BoxGeometry(0.985, 0.985, 0.985).translate(0, 0.49, 0)
  private readonly white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 })
  private readonly textures: Record<'side' | 'top' | 'bottom', THREE.Texture>

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {
    scene.add(this.group)
    const make = (face: string, name: TextureName) => {
      const canvas = paintBlock(name)
      const t = pixelTexture(canvas)
      terrain.pack?.image(`block/tnt_${face}`).then((img) => {
        if (!img) return
        canvas.getContext('2d')!.drawImage(img, 0, 0, 16, 16)
        t.needsUpdate = true
      })
      return t
    }
    this.textures = { side: make('side', 'tnt_side'), top: make('top', 'tnt_top'), bottom: make('bottom', 'tnt_top') }
  }

  update(list: PrimedTnt[], t: number, lightmap: Uint8Array): void {
    const alive = new Set(list)
    for (const [o, g] of this.meshes) {
      if (alive.has(o)) continue
      this.group.remove(g)
      for (const m of (g.children[0] as THREE.Mesh).material as THREE.Material[]) m.dispose()
      this.meshes.delete(o)
    }
    for (const o of list) {
      let g = this.meshes.get(o)
      if (!g) {
        g = new THREE.Group()
        const mat = (map: THREE.Texture) => new THREE.MeshBasicMaterial({ map })
        const { side, top, bottom } = this.textures
        g.add(new THREE.Mesh(this.box, [mat(side), mat(side), mat(top), mat(bottom), mat(side), mat(side)]), new THREE.Mesh(this.flash, this.white))
        this.meshes.set(o, g)
        this.group.add(g)
      }
      const lp = (a: number, b: number) => a + (b - a) * t
      g.position.set(lp(o.prevPos.x, o.pos.x), lp(o.prevPos.y, o.pos.y), lp(o.prevPos.z, o.pos.z))
      g.scale.setScalar(o.swell(t))
      g.children[1].visible = o.white
      const l = this.terrain.lightAt(Math.floor(g.position.x), Math.floor(g.position.y + 0.5), Math.floor(g.position.z))
      const [r, gr, b] = lightColor(lightmap, l?.sky ?? 15, l?.block ?? 0)
      // 朝向不同的面亮度不一样，和放着的方块一致：东西 0.6、上 1、下 0.5、南北 0.8
      ;((g.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial[]).forEach((m, i) => {
        const k = [0.6, 0.6, 1, 0.5, 0.8, 0.8][i]
        m.color.setRGB(r * k, gr * k, b * k)
      })
    }
  }
}

/** 车里装的那个方块：状态，往上抬几个像素（原版 getDefaultDisplayBlockState / getDefaultDisplayOffset） */
const LOAD: Partial<Record<CartKind, [string, number]>> = {
  chest_minecart: ['minecraft:chest[facing=north]', 8],
  hopper_minecart: ['minecraft:hopper', 1],
  furnace_minecart: ['minecraft:furnace[facing=north]', 6],
  tnt_minecart: ['minecraft:tnt', 6]
}

/**
 * 矿车（v25，原版 AbstractMinecartRenderer）：车身的方向、斜度不看 yaw，看铁轨——
 * 前后各 0.3 格的地方铁轨有多高，连成一条线就是车身。挨了打左右晃；TNT 快炸的时候鼓起来、一闪一闪
 */
export class CartRenderer {
  private readonly group = new THREE.Group()
  private readonly built = new Map<Minecart, { root: THREE.Group; body: THREE.Group; load: THREE.Group; mat: THREE.MeshBasicMaterial; mesh: THREE.Mesh | null; key: number; white: THREE.Mesh | null }>()
  private readonly flash = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 })

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain,
    private readonly mobs: MobRenderer
  ) {
    scene.add(this.group)
  }

  update(list: Minecart[], t: number, lightmap: Uint8Array): void {
    const alive = new Set(list)
    for (const [c, b] of this.built) {
      if (alive.has(c)) continue
      this.group.remove(b.root)
      b.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
      b.mat.dispose()
      this.built.delete(c)
    }
    for (const c of list) {
      let b = this.built.get(c)
      if (!b) {
        const mat = new THREE.MeshBasicMaterial({ map: this.mobs.texture(MINECART), vertexColors: true, side: THREE.DoubleSide })
        const root = new THREE.Group()
        const body = new THREE.Group()
        const model = this.mobs.buildModel(MINECART, mat).root
        model.scale.set(-1, -1, 1)
        const load = new THREE.Group()
        body.add(model, load)
        root.add(body)
        this.group.add(root)
        this.built.set(c, (b = { root, body, load, mat, mesh: null, key: -1, white: null }))
      }
      this.pose(c, b, t, lightmap)
    }
  }

  private pose(c: Minecart, b: NonNullable<ReturnType<typeof this.built.get>>, t: number, lightmap: Uint8Array): void {
    const lp = (a: number, d: number) => a + (d - a) * t
    const p = { x: lp(c.prevPos.x, c.pos.x), y: lp(c.prevPos.y, c.pos.y), z: lp(c.prevPos.z, c.pos.z) }
    const w = { block: (x: number, y: number, z: number) => this.terrain.getBlock(x, y, z) ?? 0 }
    let yaw = c.prevYaw + ((((c.yaw - c.prevYaw + 180) % 360) + 360) % 360 - 180) * t
    let pitch = 0
    const on = trackPos(w, p.x, p.y, p.z)
    if (on) {
      const a = trackAhead(w, p.x, p.y, p.z, 0.3) ?? on
      const d = trackAhead(w, p.x, p.y, p.z, -0.3) ?? on
      const [dx, dy, dz] = [d.x - a.x, d.y - a.y, d.z - a.z]
      p.x = on.x
      p.y = (a.y + d.y) / 2
      p.z = on.z
      const l = Math.hypot(dx, dy, dz)
      if (l > 0) {
        yaw = (Math.atan2(dz, dx) * 180) / Math.PI
        pitch = Math.atan(dy / l) * 73
      }
    }
    const deg = Math.PI / 180
    b.root.position.set(p.x, p.y + 0.375, p.z)
    b.body.rotation.order = 'YZX'
    const hurt = c.hurtTime - t
    const wobble = hurt > 0 ? (Math.sin(hurt) * hurt * Math.max(c.damage - t, 0)) / 10 : 0
    b.body.rotation.set(wobble * c.hurtDir * deg, (180 - yaw) * deg, -pitch * deg)

    const l = this.terrain.lightAt(Math.floor(p.x), Math.floor(p.y + 0.5), Math.floor(p.z))
    const [sky, block] = [l?.sky ?? 15, l?.block ?? 0]
    b.mat.color.setRGB(...lightColor(lightmap, sky, block))
    const [name, up] = LOAD[c.kind] ?? []
    if (!name) return
    let state = parseState(name)!
    if (c.kind === 'furnace_minecart') state = withState(state, { lit: c.fuel > 0 })
    const key = state * 256 + sky * 16 + block
    if (b.key !== key) {
      if (b.mesh) {
        b.load.remove(b.mesh)
        b.mesh.geometry.dispose()
      }
      b.mesh = this.terrain.blockMesh(state, sky, block)
      b.key = key
      b.load.add(b.mesh)
    }
    b.load.rotation.y = Math.PI / 2
    b.load.scale.setScalar(0.75)
    b.load.position.set(-0.5 * 0.75, ((up! - 8) / 16) * 0.75, 0.5 * 0.75)
    if (c.kind !== 'tnt_minecart') return
    const f = c.fuse >= 0 ? c.fuse - t + 1 : 99
    const g = Math.min(Math.max(1 - f / 10, 0), 1)
    const s = 1 + g * g * g * g * 0.3
    b.load.scale.multiplyScalar(s)
    if (!b.white) {
      b.white = new THREE.Mesh(new THREE.BoxGeometry(1.01, 1.01, 1.01).translate(0.5, 0.5, 0.5), this.flash)
      b.load.add(b.white)
    }
    b.white.visible = c.fuse >= 0 && Math.floor(c.fuse / 5) % 2 === 0
  }
}

/** 往下掉的方块（v22，原版 FallingBlockRenderer）：和放着的时候同一张网格、同一种材质，亮度取它现在那一格的 */
export class FallingRenderer {
  private readonly meshes = new Map<FallingBlock, { mesh: THREE.Mesh; key: number }>()

  constructor(
    private readonly scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {}

  private drop(f: FallingBlock, mesh: THREE.Mesh): void {
    this.scene.remove(mesh)
    mesh.geometry.dispose()
    this.meshes.delete(f)
  }

  update(list: FallingBlock[], t: number): void {
    const alive = new Set(list)
    for (const [f, { mesh }] of this.meshes) if (!alive.has(f)) this.drop(f, mesh)
    for (const f of list) {
      const lp = (a: number, b: number) => a + (b - a) * t
      const [x, y, z] = [lp(f.prevPos.x, f.pos.x), lp(f.prevPos.y, f.pos.y), lp(f.prevPos.z, f.pos.z)]
      const l = this.terrain.lightAt(Math.floor(x), Math.floor(y + 0.5), Math.floor(z))
      const sky = l?.sky ?? 15
      const block = l?.block ?? 0
      // 亮度写在网格的顶点里：暗了、亮了（或者铁砧裂了）就重新做一张
      const key = f.state * 256 + sky * 16 + block
      let m = this.meshes.get(f)
      if (m && m.key !== key) {
        this.drop(f, m.mesh)
        m = undefined
      }
      if (!m) {
        m = { mesh: this.terrain.blockMesh(f.state, sky, block), key }
        this.meshes.set(f, m)
        this.scene.add(m.mesh)
      }
      m.mesh.position.set(x - 0.5, y, z - 0.5)
    }
  }
}

/**
 * 正在被活塞推着走的方块（v24，原版 PistonHeadRenderer）：格子里是看不见的 moving_piston，真正的样子在这里按走到哪画。
 * 收回来的活塞分两块画：活塞头往回走，底座不动。
 */
export class PistonRenderer {
  private readonly meshes = new Map<string, { mesh: THREE.Mesh; key: number }>()

  constructor(
    private readonly scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {}

  private put(id: string, s: number, x: number, y: number, z: number, light: { sky: number; block: number }, seen: Set<string>): void {
    seen.add(id)
    const key = s * 256 + light.sky * 16 + light.block
    let m = this.meshes.get(id)
    if (m && m.key !== key) {
      this.drop(id, m.mesh)
      m = undefined
    }
    if (!m) {
      m = { mesh: this.terrain.blockMesh(s, light.sky, light.block, 1), key }
      this.meshes.set(id, m)
      this.scene.add(m.mesh)
    }
    m.mesh.position.set(x - 1, y - 1, z - 1)
  }
  private drop(id: string, mesh: THREE.Mesh): void {
    this.scene.remove(mesh)
    mesh.geometry.dispose()
    this.meshes.delete(id)
  }

  update(t: number): void {
    const list = this.terrain.movings
    if (!list.length && !this.meshes.size) return
    const seen = new Set<string>()
    for (const { x, y, z, m } of list) {
      const id = `${x},${y},${z}`
      const l = this.terrain.lightAt(x, y, z) ?? { sky: 15, block: 0 }
      const [ox, oy, oz] = movingOffset(m, t)
      const k = m.last + (m.progress - m.last) * t
      if (isPistonBase(m.state) && m.source && !m.extending) {
        this.put(id, headState(facingOf(m.state), BLOCK_OF[m.state] === STICKY_PISTON, k >= 0.5), x + ox, y + oy, z + oz, l, seen)
        this.put(`${id} 底座`, withState(m.state, { extended: true }), x, y, z, l, seen)
      } else this.put(id, BLOCK_OF[m.state] === PISTON_HEAD ? withState(m.state, { short: k <= 0.5 }) : m.state, x + ox, y + oy, z + oz, l, seen)
    }
    for (const [id, { mesh }] of this.meshes) if (!seen.has(id)) this.drop(id, mesh)
  }
}

/** 浮标和鱼线（原版 FishingHookRenderer）：浮标是朝着镜头的小图；线分 16 段，中间往下垂一点 */
/** 每个人的鱼钩和鱼线（v42） */
export class HookRenderers {
  private readonly each: HookRenderer[] = []
  constructor(
    private readonly scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {}

  /** held：这个人的手在哪；第一人称的自己是 null */
  update<P extends { angler: { hook: FishingHook | null } }>(people: readonly P[], t: number, camera: THREE.Camera, lightmap: Uint8Array, held: (p: P) => THREE.Vector3 | null): void {
    const out = people.filter((p) => p.angler.hook)
    while (this.each.length < Math.max(1, out.length)) this.each.push(new HookRenderer(this.scene, this.terrain))
    this.each.forEach((r, i) => r.update(out[i]?.angler.hook ?? null, t, camera, lightmap, out[i] ? held(out[i]) : null))
  }
}

export class HookRenderer {
  private readonly sprite: THREE.Sprite
  private readonly line: THREE.Line
  private readonly points = new Float32Array(17 * 3)

  constructor(
    scene: THREE.Scene,
    private readonly terrain: Terrain
  ) {
    const canvas = paintArt(['...bb...', '...bb...', '..rrrr..', '.rrRRrr.', '.rrRRrr.', '.wwwwww.', '..wwww..', '...ww...'], { r: '#c8281e', R: '#f06050', w: '#f2f2f2', b: '#4a3a2a' })
    const tex = pixelTexture(canvas)
    terrain.pack?.image('entity/fishing_hook').then((img) => {
      if (!img) return
      canvas.getContext('2d')!.clearRect(0, 0, 8, 8)
      canvas.getContext('2d')!.drawImage(img, 0, 0, 8, 8)
      tex.needsUpdate = true
    })
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, alphaTest: 0.1 }))
    this.sprite.scale.setScalar(0.5)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.points, 3))
    this.line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x000000 }))
    this.line.frustumCulled = false
    this.sprite.visible = this.line.visible = false
    scene.add(this.sprite, this.line)
  }

  /** held：第三人称时手在哪（v33）；第一人称在屏幕右下角 */
  update(h: FishingHook | null, t: number, camera: THREE.Camera, lightmap: Uint8Array, held: THREE.Vector3 | null = null): void {
    this.sprite.visible = this.line.visible = !!h
    if (!h) return
    const lp = (a: number, b: number) => a + (b - a) * t
    const [x, y, z] = [lp(h.prevPos.x, h.pos.x), lp(h.prevPos.y, h.pos.y), lp(h.prevPos.z, h.pos.z)]
    this.sprite.position.set(x, y + 0.125, z)
    const l = this.terrain.lightAt(Math.floor(x), Math.floor(y + 0.1), Math.floor(z))
    ;(this.sprite.material as THREE.SpriteMaterial).color.setRGB(...lightColor(lightmap, l?.sky ?? 15, l?.block ?? 0))
    // 线的另一头在屏幕右下角（第一人称手拿鱼竿的地方）
    const hand = held ?? new THREE.Vector3(0.42, -0.24, -0.6).applyQuaternion(camera.quaternion).add(camera.position)
    const [dx, dy, dz] = [hand.x - x, hand.y - y - 0.25, hand.z - z]
    for (let i = 0; i <= 16; i++) {
      const f = i / 16
      this.points[i * 3] = x + dx * f
      this.points[i * 3 + 1] = y + 0.25 + dy * (f * f + f) * 0.5
      this.points[i * 3 + 2] = z + dz * f
    }
    this.line.geometry.attributes.position.needsUpdate = true
  }
}

/** 小点点：TNT 引线的烟、鱼游过来的气泡、溅起来的水花 */
export class PuffFx {
  private readonly group = new THREE.Group()
  private readonly list: { sprite: THREE.Sprite; age: number; life: number; v: [number, number, number]; gravity: number }[] = []
  private readonly smoke = pixelTexture(paintArt(['..xx..', '.xxxx.', 'xxxxxx', 'xxxxxx', '.xxxx.', '..xx..'], { x: '#4a4a4a' }))
  private readonly flame = pixelTexture(paintArt(['..x..', '.xx..', '.xyx.', 'xywyx', '.yyx.'], { x: '#f08a1c', y: '#ffd34a', w: '#fff6c8' }))
  private readonly drop = pixelTexture(paintArt(['.xx.', 'xwxx', 'xxxx', '.xx.'], { x: '#7fa8f0', w: '#e8f2ff' }))

  constructor(scene: THREE.Scene) {
    scene.add(this.group)
  }

  add(x: number, y: number, z: number, kind: 'smoke' | 'flame' | HookFx): void {
    if (this.list.length > 400) return
    const smoke = kind === 'smoke' || kind === 'flame'
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: kind === 'flame' ? this.flame : smoke ? this.smoke : this.drop, alphaTest: 0.1 }))
    sprite.position.set(x, y, z)
    sprite.scale.setScalar(kind === 'flame' ? 0.12 : smoke ? 0.18 : 0.09)
    this.group.add(sprite)
    const r = () => (Math.random() - 0.5) * 0.06
    const up = { smoke: 0.05, flame: 0.01, bubble: 0.02, trail: 0.03, splash: 0.12, bite: 0.18, enter: 0.16 }[kind]
    this.list.push({ sprite, age: 0, life: smoke ? 14 : 12, v: [r(), up * (0.7 + Math.random() * 0.6), r()], gravity: smoke ? 0 : 0.02 })
  }

  /** dt：经过了多少 tick */
  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]
      p.age += dt
      p.v[1] -= p.gravity * dt
      p.sprite.position.x += p.v[0] * dt
      p.sprite.position.y += p.v[1] * dt
      p.sprite.position.z += p.v[2] * dt
      if (p.age < p.life) continue
      this.group.remove(p.sprite)
      p.sprite.material.dispose()
      this.list.splice(i, 1)
    }
  }
}

// ---------------------------------------------------------------- 爆炸

/**
 * 爆炸的烟（原版 explosion_emitter：一阵子里在附近随机冒出很多团 explosion 粒子）。
 * 这里简单画：十几团白灰色的烟，在 4 格内随机出现，变大、变透明，大约一秒消失
 */
export class ExplosionFx {
  private readonly group = new THREE.Group()
  private readonly puffs: { sprite: THREE.Sprite; age: number; life: number; size: number }[] = []
  private readonly texture: THREE.Texture

  constructor(scene: THREE.Scene) {
    scene.add(this.group)
    const c = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(16, 16, 2, 16, 16, 15)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.6, 'rgba(200,200,200,0.8)')
    grad.addColorStop(1, 'rgba(160,160,160,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 32, 32)
    this.texture = new THREE.CanvasTexture(c)
  }

  add(x: number, y: number, z: number, radius: number): void {
    const n = Math.round(6 + radius * 4)
    for (let i = 0; i < n; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false })
      const s = new THREE.Sprite(mat)
      const r = () => (Math.random() * 2 - 1) * radius
      s.position.set(x + r(), y + r() * 0.6 + 0.5, z + r())
      this.group.add(s)
      this.puffs.push({ sprite: s, age: -Math.random() * 6, life: 12 + Math.random() * 8, size: 1 + Math.random() * radius * 0.6 })
    }
  }

  /** dt：经过了多少 tick */
  update(dt: number): void {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]
      p.age += dt
      const k = Math.max(0, p.age) / p.life
      p.sprite.visible = p.age >= 0
      p.sprite.scale.setScalar(p.size * (0.6 + k))
      p.sprite.material.opacity = 1 - k
      const grey = 1 - k * 0.5
      p.sprite.material.color.setRGB(grey, grey, grey)
      if (k >= 1) {
        this.group.remove(p.sprite)
        p.sprite.material.dispose()
        this.puffs.splice(i, 1)
      }
    }
  }
}
