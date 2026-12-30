import { DIMENSION_NAMES } from '../../save/dimension'
import { MOB_NAMES } from '../../entity/types'
import type Control from '../../control'
import type Core from '../../core'
import type Terrain from '../../terrain'
import { BLOCK_OF, BLOCKS, fullStateName } from '../../terrain/blocks'
import { CHUNK_SIZE } from '../../terrain/chunk/Chunk'
import { maxDamage, miningSpeed } from '../../items/tools'

/**
 * F3 调试屏。左上角显示坐标、区块、朝向、帧率，以及最重要的一行：
 *
 *   NoiseRouter T: … V: … C: … E: … D: … W: … PV: … AS: … N: …
 *
 * 格式和游戏里的 F3 完全一样。用同一个种子、站到同一个坐标，就能和原版逐个数字对比——
 * 这是 v0 “与原版一致”最直接的验证方式。
 *
 * NoiseRouter 那一行要在 Worker 里算（单点求值要几十微秒），所以每 0.25 秒才更新一次。
 *
 * v1 加了渲染统计（内存、顶点、绘制调用），以及两个对比用的按键：
 *   G  贪婪网格开 / 关（关掉就是 v0 那样一个面一个四边形，会重新生成所有区块）
 *   K  线框模式，看得见合并出来的大矩形
 */
export default class F3 {
  el: HTMLElement
  visible = false
  /** 原版 F3 的 "Client Light: 15 (15 sky, 0 block)"：脚下这一格 */
  private lightLine(x: number, y: number, z: number): string {
    const l = this.terrain.lightAt(x, y, z)
    return l ? `Client Light: ${Math.max(l.sky, l.block)} (${l.sky} sky, ${l.block} block)` : 'Client Light: （区块还没点亮）'
  }

  /** v10.1：手上的工具对准星指着的方块有多快、还剩多少耐久 */
  private toolLine(): string {
    const h = this.control.held
    const t = this.control.me.aim.target
    if (!h) return ''
    const max = maxDamage(h.item)
    const s = t ? this.terrain.getBlock(t.x, t.y, t.z) : null
    const speed = s === null ? '' : `速度 ×${miningSpeed(h.item, s)}`
    const dur = max ? `耐久 ${max - (h.damage ?? 0)}/${max}` : ''
    return [speed, dur].filter(Boolean).length ? `, 手上: ${[speed, dur].filter(Boolean).join(' ')}` : ''
  }

  /** 时间：第几天、几点（dayTime 0 是早上 6 点） */
  private timeLine(): string {
    const t = this.terrain.dayTime
    const day = Math.floor(t / 24000)
    const ticks = ((t % 24000) + 24000) % 24000
    const minutes = Math.floor(((ticks / 1000 + 6) % 24) * 60)
    const hh = String(Math.floor(minutes / 60)).padStart(2, '0')
    const mm = String(minutes % 60).padStart(2, '0')
    const fixed = this.terrain.fixedTime !== null ? `（这个维度的时间固定在 ${this.terrain.fixedTime}）` : this.terrain.daylightCycle ? '' : '（昼夜循环已关）'
    return `时间: 第 ${day} 天 ${hh}:${mm}  dayTime ${t}${fixed}`
  }

  /** 脚下的生物群系（Worker 算） */
  private biome = '…'
  private routerLine = ''
  private lastQuery = 0
  private querying = false

  constructor(
    private readonly core: Core,
    private readonly terrain: Terrain,
    private readonly control: Control
  ) {
    this.el = document.getElementById('f3')!
    document.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault()
        this.visible = !this.visible
        this.el.classList.toggle('hidden', !this.visible)
      } else if (e.code === 'KeyG') {
        this.terrain.setGreedy(!this.terrain.greedy)
      } else if (e.code === 'KeyK') {
        this.terrain.setWireframe(!this.terrain.materials.wireframe)
      }
    })
  }

  /** 水平速度和竖直速度（格/秒）。物理是每 tick 算的，所以直接用 tick 速度 × 20 */
  /** v10.4：生命值、饥饿、氧气、着火、摔落距离（原版 F3 没有，调试用） */
  private vitalsLine(): string {
    const v = this.control.vitals
    const r = (n: number) => Math.round(n * 100) / 100
    return `生命 ${r(v.health)}${v.absorption ? ` +${r(v.absorption)}` : ''}  饥饿 ${v.food.foodLevel}  饱和 ${r(v.food.saturation)}  消耗 ${r(v.food.exhaustion)}  氧气 ${v.air}  着火 ${v.fireTicks}  摔落 ${r(v.fallDistance)}  难度 ${v.difficulty}`
  }

  private speed(): string {
    const p = this.control.player
    const d = { x: p.pos.x - p.prevPos.x, y: p.pos.y - p.prevPos.y, z: p.pos.z - p.prevPos.z }
    return `水平 ${(Math.hypot(d.x, d.z) * 20).toFixed(2)}  竖直 ${(d.y * 20).toFixed(2)} 格/秒`
  }

  update(fps: number) {
    if (!this.visible) return
    const now = performance.now()
    const f = this.control.feet
    const bx = Math.floor(f.x)
    const by = Math.floor(f.y)
    const bz = Math.floor(f.z)

    // 隔一段时间问一次 Worker
    if (!this.querying && now - this.lastQuery > 250 && this.terrain.info) {
      this.querying = true
      this.lastQuery = now
      this.terrain.pool
        .call('f3', { x: bx, y: by, z: bz })
        .then((r) => {
          this.routerLine = r.line
          this.biome = r.biome
        })
        .finally(() => (this.querying = false))
    }

    const info = this.terrain.info
    const t = this.control.me.aim.target
    // v7：准星指着的方块连属性一起显示（原版 F3 右边的 Targeted Block）
    const ts = t ? (this.terrain.getBlock(t.x, t.y, t.z) ?? 0) : 0
    const targetName = t ? `${BLOCKS[BLOCK_OF[ts]].name} ${fullStateName(ts).replace('minecraft:', '')}` : '—'
    const st = this.terrain.stats
    const r = this.core.renderer.info.render
    const mb = (b: number) => (b / 1048576).toFixed(1) + ' MB'
    const lines = [
      `mc-replica (${fps} fps, 20 TPS)`,
      `种子: ${info?.seed ?? '…'}    ${DIMENSION_NAMES[this.terrain.dimension]}: ${info?.settings ?? '…'}`,
      `区块: ${st.loaded} 已加载（${st.lit} 已点亮）, ${st.loading} 生成中, 上一个用时 ${this.terrain.lastChunkMs.toFixed(0)} ms, 光照+网格 ${this.terrain.lastLightMs.toFixed(0)} ms, 挖/放重建 ${this.terrain.lastRemeshMs.toFixed(1)} ms`,
      `生成任务: 原型 ${this.terrain.gen.counts.proto} · 装饰 ${this.terrain.gen.counts.decorate} · 组装 ${this.terrain.gen.counts.assemble}，排队 ${this.terrain.gen.queued}，缓存 ${(this.terrain.gen.bytes / 1048576).toFixed(0)} MB`,
      `方块数据: ${mb(st.bytes)}（v0 的存法要 ${mb(st.v0Bytes)}）`,
      // v7.1：方块的样子来自哪里
      `资源包: ${this.terrain.resourcePack ?? '没有（程序画的纹理，见 resourcepacks/README.md）'}`,
      this.saveLine(),
      ...this.trafficLine(),
      // v10
      `模式: ${this.control.mode === 'survival' ? '生存' : '创造'}, 地上的物品 ${this.control.drops.length} 个${this.control.me.work.mining ? `, 挖掘 ${Math.floor(this.control.me.work.mining.progress * 100)}%` : ''}${this.toolLine()}`,
      `网格: ${this.terrain.greedy ? '贪婪' : '逐面'} [G]${this.terrain.materials.wireframe ? ' 线框' : ''} [K]  ${st.sectionMeshes} 个 section 网格, ${st.quads.toLocaleString()} 个四边形, ${mb(st.meshBytes)}`,
      `本帧: ${r.calls} 次绘制, ${r.triangles.toLocaleString()} 个三角形`,
      `流体: ${st.fluidQueue} 个待更新, 上个 tick 处理 ${this.terrain.fluids.lastProcessed} 个`,
      '',
      `XYZ: ${f.x.toFixed(3)} / ${f.y.toFixed(5)} / ${f.z.toFixed(3)}`,
      `Block: ${bx} ${by} ${bz}`,
      `Chunk: ${Math.floor(bx / CHUNK_SIZE)} ${Math.floor(bz / CHUNK_SIZE)}  (区块内 ${bx & 15} ${bz & 15})`,
      `Facing: ${this.control.facing}`,
      `Biome: ${this.biome}`,
      this.lightLine(bx, by, bz),
      this.timeLine(),
      this.weatherLine(bx, by, bz),
      `状态: ${this.control.player.state}${this.control.player.onGround ? '  落地' : ''}    速度: ${this.speed()}`,
      this.vitalsLine(),
      `生物: ${this.control.entities.mobs.length}（怪物 ${this.control.entities.monsterCount}）  矿车: ${this.control.entities.carts.length}  船: ${this.control.entities.boats.length}  箭: ${this.control.entities.arrows.length}  天黑程度: ${this.control.skyDarken}${this.control.me.aim.mobTarget ? `  准星: ${MOB_NAMES[this.control.me.aim.mobTarget.kind]} ${Math.round(this.control.me.aim.mobTarget.vitals.health * 10) / 10}♥` : ''}`,
      '',
      this.routerLine,
      '',
      `准星: ${targetName}${t ? `  (${t.x}, ${t.y}, ${t.z})` : ''}`
    ]
    this.el.textContent = lines.join('\n')
  }

  /** v20：天气：开关、程度、还有多久变；脚下这一格要是下的话是雨是雪 */
  private weatherLine(x: number, y: number, z: number): string {
    const w = this.terrain.weather
    if (!w.active) return '天气: 这个维度没有'
    const s = w.state
    const sec = (t: number) => `${Math.round(t / 20)} 秒`
    const here = { rain: '雨', snow: '雪', none: '不会下' }[w.precipitationAt(x, y, z) ?? 'none']
    return `天气: ${{ clear: '晴', rain: '下雨', thunder: '雷暴' }[s.kind]}（雨 ${s.rainLevel.toFixed(2)} 雷 ${s.thunderLevel.toFixed(2)}，${s.clearTime > 0 ? `至少再晴 ${sec(s.clearTime)}` : `${sec(s.rainTime)}后变`}${w.cycle ? '' : '，已停住'}）  这里: ${here}${w.isRaining && w.rainingAt(x, y, z) ? '，淋着雨' : ''}  火: ${this.terrain.fire.size}`
  }

  /** v8：存档；原版存档还显示读了几个区块、换掉 / 不认识的方块 */
  /** v43：两个窗口之间一共说了多少字节；没开门、没做客是 null */
  traffic: { what: string; total(): number; /** v46：一个来回多久 */ ping?(): number } | null = null
  private counted = { at: 0, total: 0, rate: 0 }
  private trafficLine(): string[] {
    if (!this.traffic) return []
    const now = performance.now()
    const past = now - this.counted.at
    if (past >= 1000) {
      const total = this.traffic.total()
      this.counted = { at: now, total, rate: ((total - this.counted.total) / past) * 1000 }
    }
    return [`${this.traffic.what}: 每秒 ${(this.counted.rate / 1024).toFixed(1)} KB, 一共 ${(this.counted.total / 1048576).toFixed(1)} MB${this.traffic.ping ? `, 来回约 ${this.traffic.ping()} 毫秒` : ''}`]
  }

  private saveLine(): string {
    const w = this.terrain.world
    if (!w) return '存档: 不保存'
    const v = this.terrain.vanillaStats
    const top = (m: Map<string, number>) =>
      [...m]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([k]) => k.replace('minecraft:', ''))
        .join(', ')
    let line = `存档: ${w.meta.name}（${w.meta.source === 'vanilla' ? '原版存档' : '生成'}）, ${this.terrain.edits.size} 个区块有改动`
    if (w.meta.source === 'vanilla') {
      line += `\n原版区块: ${v.chunks} 个, 代替 ${v.substituted.size} 种${v.substituted.size ? `（${top(v.substituted)}…）` : ''}, 不认识 ${v.unknown.size} 种${v.unknown.size ? `（${top(v.unknown)}…）` : ''}`
    }
    return line
  }
}
