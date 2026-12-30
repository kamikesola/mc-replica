import { DAMAGE } from '../player/vitals'

/** 死亡信息（原版 death.attack.*，这里只写了会遇到的几种） */
const DEATH_MESSAGES: Record<string, string> = {
  fall: '摔死了',
  stalagmite: '被石笋刺穿了',
  drown: '淹死了',
  lava: '试图在熔岩里游泳',
  onFire: '被烧死了',
  inFire: '浴火焚身',
  hotFloor: '发现了地板是熔岩做的',
  inWall: '在墙里窒息而亡',
  outOfWorld: '掉出了这个世界',
  cactus: '被戳死了',
  sweetBerryBush: '被甜浆果丛戳死了',
  starve: '饿死了',
  magic: '被魔法杀死了',
  indirectMagic: '被魔法杀死了',
  wither: '凋零了',
  lightningBolt: '被闪电击中',
  anvil: '被坠落的铁砧压扁了',
  fireball: '被火球烧死了'
}
/** 从什么上摔下来（v13，原版 death.fell.accident.*，zh_cn） */
const FELL_FROM: Record<string, string> = {
  ladder: '梯子',
  vine: '藤蔓',
  weeping_vines: '垂泪藤',
  weeping_vines_plant: '垂泪藤',
  twisting_vines: '缠怨藤',
  twisting_vines_plant: '缠怨藤',
  scaffolding: '脚手架'
}

export function deathMessage(type: string | null, by: string | null, climbed: string | null, who: string): string {
  const id = type ? (DAMAGE[type]?.message ?? type) : 'generic'
  if (id === 'fall' && climbed) return `${who}从${FELL_FROM[climbed] ?? '某个可攀爬物'}上摔了下来`
  // v11.1：被怪物杀死（原版 death.attack.mob / arrow / explosion.player，zh_cn）
  if (by && (id === 'mob' || id === 'player')) return `${who}被${by}杀死了`
  if (by && id === 'fireball') return `${who}被${by}用火球烧死了` // v30
  if (by && id === 'arrow') return `${who}被${by}射杀`
  if (by && id === 'explosion.player') return `${who}被${by}炸死了`
  // v13：下界、末地里睡觉（原版 death.attack.badRespawnPoint，链接文字加方括号）
  if (id === 'badRespawnPoint') return `${who}被[刻意的游戏设计]杀死了`
  if (id === 'explosion' || id === 'explosion.player') return `${who}爆炸了`
  return who + (DEATH_MESSAGES[id] ?? '死了')
}
