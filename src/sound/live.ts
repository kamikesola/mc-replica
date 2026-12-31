import type * as THREE from 'three'
import type Control from '../control'
import { MOB_NAMES } from '../entity/types'
import { mods } from '../mod/content'
import type { ScriptHost } from '../mod/script'
import type Terrain from '../terrain'
import { ears, type Heard } from './bus'
import { SoundEngine } from './engine'
import { Library, type SoundsJson } from './library'
import { Subtitles } from './subtitles'
import { Surroundings } from './surroundings'
import { variants } from './synth'

/**
 * 把声音接到游戏上（v37，game.ts 用）：耳朵长在镜头上，声音文件从 mod、资源包里找，没有就合成。
 */

// 原版的声音归 Mojang，不进仓库；自己放在 resourcepacks/ 里的才有，公开的构建整个跳过
const jsons: Record<string, () => Promise<unknown>> = import.meta.env.MODE === 'public' ? {} : import.meta.glob('/resourcepacks/*/assets/*/sounds.json', { import: 'default' })
const oggs: Record<string, () => Promise<unknown>> =
  import.meta.env.MODE === 'public' ? {} : import.meta.glob(['/resourcepacks/*/assets/*/sounds/**/*.ogg', '!/resourcepacks/*/assets/*/sounds/{music,records}/**'], { query: '?url', import: 'default' })

/** 一进游戏就先做好的：踩、挖常见的方块，捡东西、挥手 */
const FIRST = [
  ...['stone', 'grass', 'gravel', 'wood', 'sand', 'deepslate', 'snow'].flatMap((m) => ['step', 'hit', 'break', 'place'].map((v) => `block.${m}.${v}`)),
  ...['item.pickup', 'player.attack.strong', 'player.attack.weak', 'player.attack.nodamage', 'player.hurt', 'player.small_fall', 'experience_orb.pickup'].map((s) => `entity.${s}`)
]

export interface LiveSound {
  engine: SoundEngine
  /** 每一帧：耳朵跟着镜头、字幕 */
  frame(): void
}

export function liveSound(o: { control: Control; terrain: Terrain; camera: THREE.PerspectiveCamera; scripts: ScriptHost; subtitles: HTMLElement; biome(): string }): LiveSound {
  const { control, terrain, camera, scripts } = o
  const files = new Map<string, () => Promise<string>>()
  const library = new Library(variants)
  const addFile = (path: string, get: () => Promise<string>) => {
    const m = /assets\/([^/]+)\/sounds\/(.+)\.ogg$/.exec(path)
    if (m) files.set(`${m[1]}:${m[2]}`, get)
  }
  for (const [path, get] of Object.entries(oggs)) addFile(path, get as () => Promise<string>)
  const ownMods = (): void => {
    for (const m of mods())
      for (const [path, v] of Object.entries(m.files)) {
        addFile(path, () => Promise.resolve(v as string))
        const ns = /^assets\/([^/]+)\/sounds\.json$/.exec(path)?.[1]
        if (ns) for (const bad of library.add(ns, v as SoundsJson)) console.warn(`[${m.manifest.id}] sounds.json：${bad}`)
      }
  }
  // 资源包先，mod 后：mod 写了 replace 的能换掉
  void Promise.all(Object.keys(jsons).sort().map(async (p) => [/assets\/([^/]+)\/sounds\.json$/.exec(p)![1], (await jsons[p]()) as SoundsJson] as const)).then((all) => {
    for (const [ns, json] of all) library.add(ns, json)
    ownMods()
  })

  const engine = new SoundEngine(library, async (name) => {
    const src = await files.get(name)?.()
    if (!src) return null
    // 装的 mod 存的是 base64，仓库里的是网址
    return src.startsWith('base64:') ? Uint8Array.from(atob(src.slice(7)), (c) => c.charCodeAt(0)).buffer : (await fetch(src)).arrayBuffer()
  })

  /** mod 在 sound 事件里又放了声音：那个不再发事件，免得没完没了 */
  let telling = false
  ears.hear = (s: Heard) => {
    // v47：别的维度里响的，这边听不见（事件照发）
    const far = control.worlds.here !== control.realm
    if (scripts.listens('sound') && !telling) {
      telling = true
      try {
        const e = scripts.emit('sound', { id: s.id, x: s.x, y: s.y, z: s.z, volume: s.volume, pitch: s.pitch, source: s.source })
        if (e.cancelled) return
        s = { ...s, id: String(e.id), volume: Number(e.volume) || 0, pitch: Number(e.pitch) || 1 }
      } finally {
        telling = false
      }
    }
    if (!far) engine.play(s)
  }

  const ear = () => camera.position
  const subs = new Subtitles(o.subtitles, MOB_NAMES)
  engine.onPlay = (s) => engine.subtitles && subs.add(s, performance.now(), ear())

  const around = new Surroundings({
    block: (x, y, z) => terrain.getBlock(x, y, z),
    light: (x, y, z) => terrain.lightAt(x, y, z),
    top: (x, z) => terrain.topNonAirY(x, z),
    rainingAt: (x, y, z) => terrain.weather.rainingAt(x, y, z),
    rain: () => terrain.weather.levels(1).rain,
    dimension: () => terrain.dimension,
    biome: o.biome,
    feet: () => control.player.pos,
    eye: () => control.eyePosition,
    under: () => control.player.underWater,
    glide: () => {
      const p = control.player
      return p.gliding ? { ticks: p.glideTicks, speed: Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z) } : null
    },
    carts: () => control.entities.carts.filter((c) => !c.removed).map((c) => ({ key: c, pos: c.pos, speed: Math.hypot(c.velocity.x, c.velocity.z), mine: c.rider === control.player })),
    hum: (key, id, volume, pitch, source, at) => engine.hum(key, id, volume, pitch, source, at)
  })
  let ticked = 0
  control.onTick = () => {
    ticked = performance.now()
    around.tick()
    engine.settle()
  }

  // 浏览器要点过页面才准出声
  let warmed = false
  const wake = () => {
    engine.start()
    if (warmed) return
    warmed = true
    engine.warm(FIRST, variants)
  }
  for (const e of ['pointerdown', 'keydown'] as const) document.addEventListener(e, wake)

  return {
    engine,
    frame() {
      // 换维度、等地形的时候不走 tick：风声、水声要自己停下
      if (performance.now() - ticked > 400) engine.settle()
      const e = camera.matrixWorld.elements
      const p = camera.position
      engine.listen({ x: p.x, y: p.y, z: p.z, look: [-e[8], -e[9], -e[10]], up: [e[4], e[5], e[6]] })
      if (engine.subtitles) subs.update(performance.now(), p, control.yaw)
      else o.subtitles.textContent = ''
    }
  }
}
