import { readdirSync, readFileSync, statSync } from 'node:fs'
import DATA from '../../src/sound/vanilla.json'

/** 游戏里会响的所有名字：数据表里的，加上代码里直接写的 */
export function soundIds(): string[] {
  const out = new Set<string>()
  const add = (s: unknown): void => {
    if (typeof s === 'string') {
      if (/^(block|entity|item|ambient|weather|enchant)\.[\w.]+$/.test(s)) out.add(s)
    } else if (s && typeof s === 'object') Object.values(s).forEach(add)
  }
  add(DATA.types)
  add(DATA.sets)
  const kinds = 'chicken cow pig sheep zombie skeleton creeper spider slime witch enderman blaze zombified_piglin wither_skeleton magma_cube ghast piglin piglin_brute hoglin zoglin silverfish shulker villager zombie_villager iron_golem wither'.split(' ')
  for (const k of kinds) add((DATA.mobs as Record<string, unknown>)[k])
  const walk = (dir: string): void => {
    for (const f of readdirSync(dir)) {
      const p = `${dir}/${f}`
      if (statSync(p).isDirectory()) walk(p)
      else if (f.endsWith('.ts') && !p.includes('/sound/synth/')) {
        const src = readFileSync(p, 'utf8')
        for (const m of src.matchAll(/['"`]((?:block|entity|item|ambient|weather|enchant)\.[a-z_]+(?:\.[a-z_]+)+)['"`]/g)) out.add(m[1])
        // 生物那边省掉了 entity.
        if (/\/(entity|village|wither)\//.test(p)) for (const m of src.matchAll(/noise\.(?:at|call)\(['"]([a-z_]+\.[a-z_]+)['"]/g)) out.add(`entity.${m[1]}`)
      }
    }
  }
  walk('src')
  for (const x of ['ambient', 'angry', 'retreat', 'admiring_item', 'celebrate', 'jealous']) out.add(`entity.piglin.${x}`)
  for (const k of ['hoglin', 'zoglin']) for (const x of ['ambient', 'angry', 'attack']) out.add(`entity.${k}.${x}`)
  for (const k of ['slime', 'magma_cube']) for (const x of ['hurt', 'death', 'squish', 'jump', 'hurt_small', 'death_small', 'squish_small']) out.add(`entity.${k}.${x}`)
  for (const x of ['knockback', 'nodamage', 'sweep', 'crit', 'strong', 'weak']) out.add(`entity.player.attack.${x}`)
  for (const x of ['', '_drown', '_on_fire', '_freeze', '_sweet_berry_bush']) out.add(`entity.player.hurt${x}`)
  for (const x of ['generic', 'leather', 'chain', 'iron', 'gold', 'diamond', 'netherite', 'turtle', 'elytra']) out.add(`item.armor.equip_${x}`)
  for (const x of ['egg', 'snowball', 'ender_pearl', 'experience_bottle', 'splash_potion', 'lingering_potion']) out.add(`entity.${x}.throw`)
  for (const x of ['place', 'break', 'add_item', 'remove_item', 'rotate_item']) for (const g of ['', 'glow_']) out.add(`entity.${g}item_frame.${x}`)
  for (const x of ['chest', 'ender_chest', 'barrel', 'shulker_box']) for (const y of ['open', 'close']) out.add(`block.${x}.${y}`)
  for (const x of ['', '_lava', '_powder_snow']) for (const y of ['fill', 'empty']) out.add(`item.bucket.${y}${x}`)
  for (const x of ['quick_charge_1', 'quick_charge_2', 'quick_charge_3', 'loading_start', 'loading_middle', 'loading_end', 'shoot', 'hit']) out.add(`item.crossbow.${x}`)
  for (const x of ['throw', 'retrieve', 'splash']) out.add(`entity.fishing_bobber.${x}`)
  for (const x of ['piglin', 'piglin_brute', 'hoglin']) out.add(`entity.${x}.converted_to_zombified`)
  for (const n of [1, 2, 3]) out.add(`item.trident.riptide_${n}`)
  for (const b of ['nether_wastes', 'crimson_forest', 'warped_forest', 'soul_sand_valley', 'basalt_deltas']) for (const x of ['loop', 'mood']) out.add(`ambient.${b}.${x}`)
  for (const x of ['armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher', 'leatherworker', 'librarian', 'mason', 'shepherd', 'toolsmith', 'weaponsmith']) out.add(`entity.villager.work_${x}`)
  for (const x of ['ambient', 'trade', 'yes', 'no']) out.add(`entity.villager.${x}`)
  for (const x of ['attack', 'damage', 'repair', 'step']) out.add(`entity.iron_golem.${x}`)
  for (const x of ['cure', 'converted', 'step']) out.add(`entity.zombie_villager.${x}`)
  out.add('entity.zombie.infect')
  return [...out].filter((s) => !s.endsWith('.')).sort()
}
