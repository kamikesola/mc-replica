import type { Heard } from './bus'
import { distance } from './mix'

/**
 * 字幕（v37，默认关）：听不见、听不清的时候看右下角，三秒消失；箭头是从哪边传来的。
 * 文字是自己写的，按名字从上往下找第一个对得上的
 */

/** 叫声用的名字：由 game.ts 给（entity/types.ts 的 MOB_NAMES） */
export type MobNames = Record<string, string>
/** 不在 MOB_NAMES 里的 */
const MORE: MobNames = { ender_dragon: '末影龙' }

const WORDS: [RegExp, string][] = [
  // v41
  [/wither\.spawn/, '凋灵出来了'],
  [/wither\.shoot/, '凋灵吐出头颅'],
  [/wither\.break_block/, '凋灵撞碎了方块'],
  [/beacon\.activate/, '信标亮了'],
  [/beacon\.deactivate/, '信标灭了'],
  [/beacon\.power_select/, '信标的效果选好了'],
  [/beacon\.ambient/, '信标嗡嗡响'],
  // v40
  [/bell\.use/, '钟响了'],
  [/iron_golem\.repair/, '修好铁傀儡'],
  [/iron_golem\.damage/, '铁傀儡裂开了'],
  [/zombie_villager\.cure$/, '僵尸村民发抖'],
  [/zombie_villager\.converted/, '村民治好了'],
  [/zombie\.infect/, '僵尸咬了村民'],
  [/villager\.work_/, '村民在干活'],
  // v51
  [/leash_knot\.place/, '拴绳系上了'],
  [/leash_knot\.break/, '拴绳松开了'],
  [/llama\.spit/, '羊驼吐口水'],
  [/llama\.swag/, '羊驼披上地毯'],
  [/llama\.chest/, '背上箱子'],
  [/snow_golem\.shoot/, '雪傀儡扔雪球'],
  [/snow_golem\.shear/, '剪下南瓜'],
  [/wandering_trader\.drink_milk/, '流浪商人喝奶'],
  [/wandering_trader\.drink_potion/, '流浪商人喝药水'],
  [/wandering_trader\.disappeared/, '流浪商人不见了'],
  [/wandering_trader\.reappeared/, '流浪商人现身了'],
  // v39
  [/horse\.gallop/, '马蹄声'],
  [/\.saddle/, '装上鞍'],
  [/camel\.dash_ready/, '骆驼缓过来了'],
  [/camel\.dash/, '骆驼往前冲'],
  [/camel\.sit/, '骆驼坐下'],
  [/camel\.stand/, '骆驼站起来'],
  [/strider\.happy/, '炽足兽高兴地哼'],
  [/strider\.retreat/, '炽足兽吓跑了'],
  [/horse\.armor/, '穿上马铠'],
  [/(donkey|mule)\.chest/, '背上箱子'],
  [/wolf_armor\.repair/, '修好狼铠'],
  [/wolf_armor/, '狼铠挨了一下'],
  [/unequip/, '卸下装备'],
  // v38
  [/boat\.paddle/, '划船'],
  [/shield\.block/, '盾牌挡住了'],
  [/shield\.break/, '盾牌被打掉了'],
  [/trident\.thunder/, '三叉戟引来了雷'],
  [/trident\.riptide/, '三叉戟冲了出去'],
  [/trident\.return/, '三叉戟飞回来了'],
  [/trident\.throw/, '扔出三叉戟'],
  [/trident\.hit/, '三叉戟扎中了'],
  [/^block\..*\.(break|shatter)$/, '方块碎了'],
  [/^block\..*\.place$/, '放下方块'],
  [/^block\..*\.hit$/, '正在挖方块'],
  [/^block\..*\.fall$/, '有东西摔在地上'],
  [/\.step(_wood|_lava|_sand)?$/, '脚步声'],
  [/door\.open|gate\.open/, '门开了'],
  [/door\.close|gate\.close/, '门关了'],
  [/(chest|barrel|shulker_box)\.open/, '箱子打开'],
  [/(chest|barrel|shulker_box)\.close/, '箱子关上'],
  [/button|lever|comparator|tripwire|pressure_plate|dispenser\.fail/, '咔哒'],
  [/dispenser/, '发射器喷出东西'],
  [/piston/, '活塞动了'],
  [/anvil/, '铁砧'],
  [/grindstone/, '砂轮转动'],
  [/smithing/, '锻造台敲打'],
  [/enchantment_table/, '附魔'],
  [/brewing/, '酿造台冒泡'],
  [/fire_crackle|fire\.ambient|campfire|smoker|candle\.ambient/, '火在烧'],
  [/extinguish|burnout/, '嘶——灭了'],
  [/generic\.burn/, '烧着了'],
  [/lava/, '岩浆翻滚'],
  [/water\.ambient/, '流水'],
  [/end_portal|end_gateway|portal/, '传送门'],
  [/thunder/, '打雷'],
  [/lightning/, '闪电劈下'],
  [/rain/, '下雨'],
  [/explode|blast/, '爆炸'],
  [/tnt\.primed|creeper\.primed/, '引线嘶嘶响'],
  [/wind_burst/, '一阵风'],
  [/firework/, '烟花火箭升空'],
  [/\.swim$/, '游泳'],
  [/splash$|high_speed$/, '落水'],
  [/underwater/, '水下'],
  [/ambient\.cave|\.mood$/, '洞里有怪声'],
  [/teleport/, '传送'],
  [/player\.attack|sweep/, '挥打'],
  [/player\.hurt|thorns/, '玩家受伤'],
  [/player\.death/, '玩家死了'],
  [/_fall$/, '有东西摔疼了'],
  [/burp/, '打嗝'],
  [/\.eat$/, '吃东西'],
  [/drink/, '喝东西'],
  [/levelup/, '升级'],
  [/experience_orb/, '得到经验'],
  [/item\.pickup/, '捡到东西'],
  [/item\.break/, '东西用坏了'],
  [/equip/, '穿上装备'],
  [/arrow\.shoot|skeleton\.shoot|crossbow\.shoot/, '箭射出'],
  [/arrow\.hit|crossbow\.hit/, '箭射中'],
  [/crossbow/, '弩上弦'],
  [/throw|launch/, '有东西飞出去'],
  [/fishing_bobber/, '鱼漂'],
  [/splash_potion/, '瓶子碎了'],
  [/shulker_bullet/, '潜影弹'],
  [/bucket|bottle/, '倒水、装水'],
  [/shear/, '剪刀'],
  [/milk/, '挤奶'],
  [/item_frame/, '展示框'],
  [/hoe|plant$|berr|bone_meal/, '种东西'],
  [/ender_eye/, '末影之眼碎了'],
  [/flint|firecharge/, '点火'],
  [/minecart/, '矿车滚动'],
  [/elytra/, '风声']
]
const DOES: [RegExp, string][] = [
  [/^yes$/, '答应了'],
  [/^no$/, '不答应'],
  [/^trade$/, '讨价还价'],
  [/hurt/, '受伤'],
  [/death/, '死了'],
  [/angry|scream|warn|attack|stare/, '发怒'],
  [/growl/, '吼叫'],
  [/pant/, '喘气'],
  [/whine/, '呜咽'],
  [/shake/, '抖水'],
  [/purreow|purr/, '打呼噜'],
  [/beg_for_food/, '讨吃的'],
  [/breathe/, '喷鼻息'],
  [/land/, '落地'],
  [/shoot/, '吐火'],
  [/flap/, '扇翅膀'],
  [/squish|jump/, '蹦跳'],
  [/egg/, '下蛋'],
  [/open|close/, '开合']
]

export function subtitleOf(id: string, names: MobNames): string | null {
  const m = /^entity\.(\w+)\.(\w+)$/.exec(id)
  for (const [re, text] of WORDS) if (re.test(id)) return text
  const who = m && (names[m[1]] ?? MORE[m[1]])
  if (!who) return null
  return who + (DOES.find(([re]) => re.test(m[2]))?.[1] ?? '在叫')
}

interface Line {
  text: string
  at: number
  x: number
  z: number
  flat: boolean
}

export class Subtitles {
  private lines: Line[] = []
  constructor(
    private readonly el: HTMLElement,
    private readonly names: MobNames
  ) {}

  add(s: Heard, now: number, ear: { x: number; y: number; z: number }): void {
    const text = subtitleOf(s.id.replace(/^minecraft:/, ''), this.names)
    if (!text) return
    const l = { text, at: now, x: s.x, z: s.z, flat: !!s.everywhere || distance(s, ear) < 1.5 }
    const old = this.lines.findIndex((o) => o.text === text)
    if (old >= 0) this.lines[old] = l
    else this.lines.push(l)
  }

  /** yaw：往哪看（0 朝北，往左转是正的） */
  update(now: number, ear: { x: number; z: number }, yaw: number): void {
    this.lines = this.lines.filter((l) => now - l.at < 3000)
    const html = this.lines
      .map((l) => {
        const side = l.flat ? 0 : sideOf(l.x - ear.x, l.z - ear.z, yaw)
        return `<div style="opacity:${Math.min(1, (3000 - (now - l.at)) / 1000).toFixed(1)}"><i>${side < 0 ? '◀' : ''}</i>${l.text}<i>${side > 0 ? '▶' : ''}</i></div>`
      })
      .join('')
    if (html !== this.last) this.el.innerHTML = this.last = html
  }
  private last = ''
}

/** −1 在左边，1 在右边，0 在前面或者后面（左右 30° 以内算正前方） */
export function sideOf(dx: number, dz: number, yaw: number): -1 | 0 | 1 {
  const right = dx * Math.cos(yaw) - dz * Math.sin(yaw)
  const d = Math.hypot(dx, dz)
  return d < 1e-6 || Math.abs(right) < d * 0.5 ? 0 : right > 0 ? 1 : -1
}
