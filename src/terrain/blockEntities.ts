import { createBlockEntity, type BlockEntity, type ChestEntity, type FurnaceEntity } from '../items/containers'
import type { ItemStack } from '../items/items'
import { parseTrim } from '../items/trims'
import { isPotionItem, potionStack } from '../items/potions'
import type { NbtCompound } from '../save/nbt'
import { BlockType, parseState } from './blocks'
import { createMoving } from './piston'
import type { Dir } from './placement'

/**
 * 方块实体放在哪（v10.3）：区块 key → (区块内下标 → 方块实体)，下标和 Terrain.edits 一样（Chunk.index）。
 *
 * 和 edits 一样放在 Terrain 上、不跟着区块卸载：区块卸载再加载，箱子里的东西还在。
 * 箱子第一次打开时才建一个空的（getOrCreate）；v29：地牢、要塞的箱子和刷怪笼跟着区块一起来（Terrain.onChunk）。
 * 原版存档的区块第一次加载时，从区块的 block_entities 读进来（importVanilla）；改过以后存我们自己的（save）。
 */
export class BlockEntities {
  /** 区块 key → (下标 → 方块实体)。有这个 key（哪怕是空的）就以它为准，不再从原版存档读 */
  readonly chunks = new Map<string, Map<number, BlockEntity>>()

  /** v29：有人碰到了还没打开过的战利品箱：把东西摇出来放进去（Terrain 设） */
  unpack: ((x: number, y: number, z: number, be: ChestEntity) => void) | null = null

  constructor(private readonly minY: () => number) {}

  private locate(x: number, y: number, z: number): [string, number] {
    const cx = Math.floor(x / 16)
    const cz = Math.floor(z / 16)
    return [`${cx},${cz}`, (x - cx * 16) | ((z - cz * 16) << 4) | ((y - this.minY()) << 8)]
  }

  get(x: number, y: number, z: number): BlockEntity | undefined {
    const [k, i] = this.locate(x, y, z)
    const be = this.chunks.get(k)?.get(i)
    if (be?.kind === 'chest' && be.loot) this.unpack?.(x, y, z, be)
    return be
  }

  /** 只是看看有没有，不打开战利品箱 */
  has(x: number, y: number, z: number): boolean {
    const [k, i] = this.locate(x, y, z)
    return this.chunks.get(k)?.has(i) ?? false
  }

  /** 取方块实体，没有就按方块建一个空的（方块没有方块实体返回 null） */
  getOrCreate(x: number, y: number, z: number, blockName: string): BlockEntity | null {
    const have = this.get(x, y, z)
    if (have) return have
    const be = createBlockEntity(blockName)
    if (!be) return null
    const [k, i] = this.locate(x, y, z)
    if (!this.chunks.has(k)) this.chunks.set(k, new Map())
    this.chunks.get(k)!.set(i, be)
    return be
  }

  /** 直接放一个进去（v24：活塞推着走的方块） */
  put(x: number, y: number, z: number, be: BlockEntity): void {
    const [k, i] = this.locate(x, y, z)
    if (!this.chunks.has(k)) this.chunks.set(k, new Map())
    this.chunks.get(k)!.set(i, be)
  }

  /** 去掉，返回原来的（挖掉箱子时要把东西撒出来） */
  remove(x: number, y: number, z: number): BlockEntity | undefined {
    const [k, i] = this.locate(x, y, z)
    const m = this.chunks.get(k)
    const be = m?.get(i)
    if (!be) return undefined
    if (be.kind === 'chest' && be.loot) this.unpack?.(x, y, z, be)
    m!.delete(i)
    this.gone = { x, y, z, be }
    return be
  }

  /** v36：这一格刚拿掉的（活塞推碎了潜影盒，掉东西的时候方块已经没了） */
  private gone: { x: number; y: number; z: number; be: BlockEntity } | null = null
  justRemoved(x: number, y: number, z: number): BlockEntity | undefined {
    const g = this.gone
    return g && g.x === x && g.y === y && g.z === z ? g.be : undefined
  }

  /** 方块实体的世界坐标（遍历用） */
  *entries(): Generator<[number, number, number, BlockEntity, string]> {
    const minY = this.minY()
    for (const [k, m] of this.chunks) {
      const [cx, cz] = k.split(',').map(Number)
      for (const [i, be] of m) yield [cx * 16 + (i & 15), (i >> 8) + minY, cz * 16 + ((i >> 4) & 15), be, k]
    }
  }

  /** 原版存档的区块第一次加载：读它的方块实体（已经有记录的区块不读，以我们存的为准） */
  importVanilla(cx: number, cz: number, list: [number, number, number, BlockEntity][]): void {
    const k = `${cx},${cz}`
    if (this.chunks.has(k)) return
    const m = new Map<number, BlockEntity>()
    for (const [x, y, z, be] of list) m.set(this.locate(x, y, z)[1], be)
    this.chunks.set(k, m)
  }

  /** 存档：这个区块的方块实体（下标, 数据）；从没有过记录返回 undefined */
  save(key: string): [number, BlockEntity][] | undefined {
    const m = this.chunks.get(key)
    return m ? [...m].map(([i, be]) => [i, structuredClone(be)]) : undefined
  }

  load(key: string, list: [number, BlockEntity][]): void {
    // 活塞推着的方块按名字存，这次的编号重新查（换过 mod 编号会变）
    for (const [, be] of list) if (be.kind === 'piston') be.state = parseState(be.block) ?? BlockType.air
    this.chunks.set(key, new Map(list.map(([i, be]) => [i, be])))
  }

  clear(): void {
    this.chunks.clear()
  }
}

// ---------------------------------------------------------------- 原版存档

/** 原版的物品 NBT → 我们的一组（1.20.5 起是 { id, count, components }，之前是 { id, Count, tag: { Damage } }） */
export function itemFromNbt(n: NbtCompound): ItemStack | null {
  const item = String(n.id ?? '')
  const count = Number(n.count ?? n.Count ?? 1)
  if (!item || item === 'minecraft:air' || !(count > 0)) return null
  const comps = n.components as NbtCompound | undefined
  const damage = Number(comps?.['minecraft:damage'] ?? (n.tag as NbtCompound | undefined)?.Damage ?? 0)
  const out: ItemStack = damage > 0 ? { item, count, damage } : { item, count }
  // v19：附魔、改过的名字、修理费（1.20.5 以后的格式：{ levels: { id: 等级 } }）
  const e = (comps?.['minecraft:enchantments'] ?? comps?.['minecraft:stored_enchantments']) as NbtCompound | undefined
  const levels = Object.entries((e?.levels ?? e ?? {}) as NbtCompound).filter(([, v]) => typeof v === 'number') as [string, number][]
  if (levels.length) out.ench = Object.fromEntries(levels)
  const name = comps?.['minecraft:custom_name']
  if (typeof name === 'string') {
    try {
      const j = JSON.parse(name) as string | { text?: string }
      out.name = typeof j === 'string' ? j : (j.text ?? undefined)
    } catch {
      out.name = name
    }
    if (!out.name) delete out.name
  }
  // v26：药水的种类（{ potion: "minecraft:swiftness" }，也可以直接写名字；更早的在 tag.Potion）
  const pc = comps?.['minecraft:potion_contents'] ?? (n.tag as NbtCompound | undefined)?.Potion
  const potion = typeof pc === 'string' ? pc : (pc as NbtCompound | undefined)?.potion
  if (typeof potion === 'string' && isPotionItem(item)) Object.assign(out, potionStack(item, potion, count))
  const cost = Number(comps?.['minecraft:repair_cost'] ?? 0)
  if (cost > 0) out.repairCost = cost
  // v36：潜影盒里的东西；烟花火箭几级
  const box = comps?.['minecraft:container'] as { slot: number; item: NbtCompound }[] | undefined
  if (Array.isArray(box) && box.length) {
    out.contents = new Array(27).fill(null)
    for (const s of box) if (Number(s.slot) < 27) out.contents[Number(s.slot)] = itemFromNbt(s.item)
  }
  const flight = Number((comps?.['minecraft:fireworks'] as NbtCompound | undefined)?.flight_duration ?? 1)
  if (flight > 1) out.flight = flight
  // v33：盔甲纹饰
  const tr = comps?.['minecraft:trim'] as NbtCompound | undefined
  const trim = tr && parseTrim(tr.pattern, tr.material)
  if (trim) out.trim = trim
  return out
}

/**
 * 原版区块里的一个方块实体（block_entities 列表的一项）→ [x, y, z, 我们的方块实体]；不认识的（告示牌……）返回 null。
 * 酿造台（v26）：Items（0..2 瓶子、3 材料、4 烈焰粉）、BrewTime、Fuel。
 * 箱子、陷阱箱、木桶：Items 列表，每项有 Slot（0..26）。
 * 熔炉：Items（0 原料、1 燃料、2 产物）和四个计时；1.21.4 的名字是 lit_time_remaining / lit_total_time /
 * cooking_time_spent / cooking_total_time，更早的是 BurnTime / CookTime / CookTimeTotal（没有 lit_total_time）。
 * 还没打开过的战利品箱（v29）：LootTable、LootTableSeed，打开时再摇；我们没有的表就是空的。
 * 信标（v41）：primary_effect、secondary_effect、Levels。
 * 刷怪笼（v29）：SpawnData.entity.id、Delay（别的参数都按默认的）。
 */
export function blockEntityFromNbt(n: NbtCompound): [number, number, number, BlockEntity] | null {
  const id = String(n.id ?? '')
  if (id === 'minecraft:piston') {
    // v24：存档那一刻活塞正推到一半
    const b = n.blockState as { Name?: string; Properties?: Record<string, string> } | undefined
    const props = Object.entries(b?.Properties ?? {})
    const s = parseState(`${b?.Name ?? 'minecraft:air'}${props.length ? `[${props.map(([k, v]) => `${k}=${v}`).join()}]` : ''}`)
    if (s === undefined) return null
    const m = createMoving(s, Number(n.facing ?? 0) as Dir, !!Number(n.extending ?? 0), !!Number(n.source ?? 0))
    m.progress = m.last = Number(n.progress ?? 0)
    return [Number(n.x), Number(n.y), Number(n.z), m]
  }
  // 原版所有颜色的潜影盒都叫 shulker_box
  const be = createBlockEntity(id === 'minecraft:mob_spawner' ? 'minecraft:spawner' : id)
  if (!be) return null
  const x = Number(n.x)
  const y = Number(n.y)
  const z = Number(n.z)
  for (const it of (n.Items ?? []) as NbtCompound[]) {
    const slot = Number(it.Slot)
    const st = itemFromNbt(it)
    if (st && slot >= 0 && slot < be.items.length) be.items[slot] = st
  }
  if (be.kind === 'spawner') {
    be.mob = String(((n.SpawnData as NbtCompound | undefined)?.entity as NbtCompound | undefined)?.id ?? '')
    be.delay = Number(n.Delay ?? 20)
  }
  // v41：信标：选的两个效果、几层
  if (be.kind === 'beacon') {
    const effect = (v: unknown) => (typeof v === 'string' ? v.replace('minecraft:', '') : null)
    be.primary = effect(n.primary_effect)
    be.secondary = effect(n.secondary_effect)
    be.levels = Number(n.Levels ?? 0)
  }
  if (be.kind === 'chest' && typeof n.LootTable === 'string') be.loot = { table: n.LootTable, seed: String(n.LootTableSeed ?? 0) }
  if (be.kind === 'hopper') be.cooldown = Number(n.TransferCooldown ?? -1)
  if (be.kind === 'brewing') {
    be.brewTime = Number(n.BrewTime ?? 0)
    be.fuel = Number(n.Fuel ?? 0)
    be.ingredient = be.items[3]?.item ?? null
  }
  if (be.kind === 'comparator') be.output = Number(n.OutputSignal ?? 0)
  if (be.kind === 'furnace') {
    const f = be as FurnaceEntity
    const num = (...keys: string[]) => {
      for (const k of keys) if (n[k] !== undefined) return Number(n[k])
      return undefined
    }
    f.litTimeRemaining = num('lit_time_remaining', 'BurnTime') ?? 0
    f.cookingTimeSpent = num('cooking_time_spent', 'CookTime') ?? 0
    f.cookingTotalTime = num('cooking_total_time', 'CookTimeTotal') ?? 0
    // 旧版存档没有 lit_total_time：原版读旧档时用当前燃料的燃烧时间，这里退而用剩下的时间（只影响火苗的高度）
    f.litTotalTime = num('lit_total_time') ?? f.litTimeRemaining
  }
  return [x, y, z, be]
}
