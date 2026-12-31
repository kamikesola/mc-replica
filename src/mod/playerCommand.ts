import type { ItemStack } from '../items/items'
import type { GameBridge, PlayerHandle } from './script'
import { DIMENSION_NAMES, parseDimension } from '../save/dimension'

/** 命令要用的几样小工具（在 script.ts 里，别的命令也用） */
export interface CommandTools {
  coords(args: string[], base: { x: number; y: number; z: number }): [number, number, number]
  parseItem(text: string): ItemStack
  giveMany(g: { give(st: ItemStack): void }, st: ItemStack, count: number): void
}

export const PLAYER_USAGE = 'list | <名字> <join|leave|follow|stop|move|jump|sneak|sprint|attack|use|look|slot|give|tp|mode|dimension|take> …'
const HELP = `用法：
/player list —— 都有谁
/player <名字> join [x y z] —— 叫一个人来；leave 让他走
/player <名字> follow [跟着谁] · stop —— 跟着走 · 什么都不干了
/player <名字> move <forward|back|left|right> · jump · sneak · sprint
/player <名字> attack [hold] · use [hold] —— 点一下左键、右键；hold 是一直按着
/player <名字> look <x y z> —— 看着哪；不写坐标是看着你
/player <名字> slot <1-9> · give <物品> [数量] · tp [x y z] · mode <creative|survival> · dimension <overworld|nether|end>
/player <名字> take —— 换你来操作他`

/**
 * /player：叫别的人来、告诉他做什么（v42）。原版没有这个命令，Carpet mod 有一个差不多的，叫法尽量和它一样。
 * 联机之前，它是唯一能让世界里有第二个人的办法；联机以后可以拿来当机器人
 */
export function playerCommand(g: GameBridge, args: string[], t: CommandTools): string {
  if (!g.players || !g.addPlayer) throw new Error('这里叫不来别的人')
  const all = g.players()
  if (args[0] === 'list') return all.map((p) => `${p.name}：${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}，${Math.ceil(p.health)} 点血，${p.mode === 'creative' ? '创造' : '生存'}${p.dimension && p.dimension !== g.dimension() ? `，在${DIMENSION_NAMES[p.dimension]}` : ''}${p.bot ? '' : '（你）'}`).join('\n')
  const [name, verb, ...rest] = args
  if (!name || !verb) throw new Error(HELP)
  const you = g.player()
  if (verb === 'join' || verb === 'spawn') {
    const [x, y, z] = rest.length ? t.coords(rest, you) : [you.x, you.y, you.z]
    g.addPlayer(name, { x, y, z }, you.mode)
    return `叫来了${name}，/player ${name} follow 让他跟着你`
  }
  const who = all.find((p) => p.name === name)
  if (!who) throw new Error(`没有 ${name} 这个人，用 /player ${name} join 叫一个来`)
  if (verb === 'take') {
    if (!who.take?.()) throw new Error(`现在换不到${name}身上（已经是了、死了、在睡觉、在别的维度）`)
    return `现在你是${name}，/player ${you.name} take 换回去`
  }
  const does = VERBS[verb]
  if (!does) throw new Error(HELP)
  return `${name}${does(who, rest, you, t)}`
}

const keysOf = (p: PlayerHandle) => {
  const k = p.puppet?.()
  if (!k) throw new Error('你自己按键盘就行')
  return k
}
const button = (b: 'left' | 'right', key: 'dig' | 'use', what: string) => (p: PlayerHandle, args: string[]): string => {
  const k = keysOf(p)
  if (args[0] === 'hold') {
    k.keys[key] = true
    return `一直按着${what}`
  }
  k.click(b)
  return `点了一下${what}`
}

const VERBS: Record<string, (p: PlayerHandle, args: string[], you: PlayerHandle, t: CommandTools) => string> = {
  leave(p) {
    if (!p.leave?.()) throw new Error('存档是跟着他的，走不了')
    return '走了'
  },
  follow(p, [whom], you) {
    keysOf(p).trail(whom ?? you.name!)
    return `跟着${whom ?? you.name}走`
  },
  dimension(p, [name]) {
    const to = parseDimension(name ?? '')
    if (!to) throw new Error('维度有 overworld、nether、end')
    if (!p.changeDimension?.(to)) throw new Error('现在去不了')
    return `去${DIMENSION_NAMES[to]}`
  },
  stop(p) {
    keysOf(p).stop()
    return '停下了'
  },
  move(p, [way]) {
    const k = keysOf(p).keys
    const d = ({ forward: [1, 0], back: [-1, 0], left: [0, 1], right: [0, -1] } as Record<string, [number, number]>)[way]
    if (!d) throw new Error('方向有 forward、back、left、right；停下来用 stop')
    ;[k.forward, k.left] = d
    return '走起来了'
  },
  jump(p) {
    keysOf(p).jump()
    return '跳了一下'
  },
  sneak(p) {
    const k = keysOf(p).keys
    k.sneak = !k.sneak
    return k.sneak ? '蹲下了' : '站起来了'
  },
  sprint(p) {
    const k = keysOf(p).keys
    k.sprint = !k.sprint
    return k.sprint ? '走的时候会跑' : '走的时候不跑了'
  },
  attack: button('left', 'dig', '左键'),
  use: button('right', 'use', '右键'),
  look(p, args, you, t) {
    const [x, y, z] = args.length ? t.coords(args, p) : [you.x, you.y + 1.6, you.z]
    keysOf(p).look({ x, y, z })
    return '看过去了'
  },
  slot(p, [n]) {
    const i = Number(n)
    if (!Number.isInteger(i) || i < 1 || i > 9) throw new Error('快捷栏是 1 到 9')
    keysOf(p).select(i - 1)
    return `换到了第 ${i} 格`
  },
  give(p, [item, n], _you, t) {
    if (!item) throw new Error('给什么？/player <名字> give <物品> [数量]')
    const count = n === undefined ? 1 : Math.floor(Number(n))
    if (!(count >= 1)) throw new Error('数量要大于 0')
    const st = t.parseItem(item)
    t.giveMany({ give: (s) => p.give!(s) }, st, count)
    return `拿到了 ${count} 个 ${st.item}`
  },
  tp(p, args, you, t) {
    const [x, y, z] = args.length ? t.coords(args, p) : [you.x, you.y, you.z]
    // v47：在别的维度的，叫过来
    if (!args.length && p.dimension !== you.dimension) {
      if (!p.changeDimension?.(you.dimension!, { x, y, z })) throw new Error('现在过不来')
      return `从${DIMENSION_NAMES[p.dimension!]}过来了`
    }
    p.teleport(x, y, z)
    return '过来了'
  },
  mode(p, [mode]) {
    if (mode !== 'creative' && mode !== 'survival') throw new Error('模式只有 creative、survival')
    p.setMode?.(mode)
    return mode === 'creative' ? '换成了创造模式' : '换成了生存模式'
  }
}
