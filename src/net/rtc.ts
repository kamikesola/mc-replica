import type { Link } from './messages'
import { BaseLink, cut, Joiner, LONGEST_FROM_GUEST, LONGEST_FROM_HOST, STUCK } from './pieces'

/**
 * 两个浏览器直接连（v44，WebRTC）：不要服务器，游戏的消息不经过别人。
 *
 * 两边得先交换一次“我在哪、怎么找到我”。平常这一步也要一个服务器，我们没有，让人自己来：
 *
 *   主人  invite()  → 邀请码（放在链接里，发给朋友）
 *   朋友  reply(邀请码) → 回信（发回给主人）
 *   主人  accept(回信) → 连上
 *
 * 一个邀请码只能请一个人。码里有自己的网络地址，只发给认识的人。
 */

/**
 * 问自己在外面的地址是多少（STUN）：只问这一句，游戏的内容不经过它们。问不到也能连同一个局域网里的人。
 * 都是公共的，说不准哪天哪个就没了，所以写了几个；地址栏 ?stun=主机:端口 可以换成自己的
 */
const STUN = ['stun.miwifi.com:3478', 'stun.qq.com:3478', 'stun.cloudflare.com:3478', 'stun.l.google.com:19302']
/** 等地址问齐，最多等这么久（毫秒） */
const GATHER = 4000

export interface Reached {
  /** 问没问到自己在外面的地址：没有的话只能连同一个局域网里的 */
  outside: boolean
}

const peer = (stun: string | null): RTCPeerConnection => new RTCPeerConnection({ iceServers: (stun === null ? STUN : stun.split(',').filter(Boolean)).map((s) => ({ urls: `stun:${s}` })) })

/** 等自己的几个地址都有了，返回带着地址的那段说明 */
async function gathered(pc: RTCPeerConnection): Promise<string> {
  await new Promise<void>((done) => {
    if (pc.iceGatheringState === 'complete') return done()
    const timer = setTimeout(done, GATHER)
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState !== 'complete') return
      clearTimeout(timer)
      done()
    })
  })
  return pc.localDescription!.sdp
}

export interface Invitation extends Reached {
  code: string
  /** 朋友的回信；不对的话抛错，可以改了再来 */
  accept(reply: string): Promise<void>
  cancel(): void
}

/** 主人：写一个邀请码。连上了叫 admit */
export async function invite(admit: (link: Link) => void, stun: string | null = null): Promise<Invitation> {
  const pc = peer(stun)
  const channel = pc.createDataChannel('mc', { ordered: true })
  channel.binaryType = 'arraybuffer'
  channel.onopen = () => admit(new RtcLink(pc, channel, LONGEST_FROM_GUEST))
  await pc.setLocalDescription(await pc.createOffer())
  const sdp = await gathered(pc)
  return {
    code: await pack('o', sdp),
    outside: /typ srflx/.test(sdp),
    async accept(reply) {
      const answer = await unpack('a', reply)
      if (pc.signalingState !== 'have-local-offer') throw new Error('这个邀请已经用过了，再写一个新的')
      await pc.setRemoteDescription({ type: 'answer', sdp: answer })
    },
    cancel: () => pc.close()
  }
}

/** 客人：读邀请码，写回信；主人填上回信以后 link 就好了 */
export async function reply(code: string, stun: string | null = null): Promise<Reached & { reply: string; link: Promise<Link> }> {
  const offer = await unpack('o', code)
  const pc = peer(stun)
  const link = new Promise<Link>((done, fail) => {
    pc.ondatachannel = ({ channel }) => {
      channel.binaryType = 'arraybuffer'
      const ready = () => done(new RtcLink(pc, channel, LONGEST_FROM_HOST))
      channel.readyState === 'open' ? ready() : (channel.onopen = ready)
    }
    pc.addEventListener('connectionstatechange', () => pc.connectionState === 'failed' && fail(new Error('连不上。两边的网络之间打不通，可以试试同一个 Wi-Fi，或者用自己开的服务器')))
  })
  await pc.setRemoteDescription({ type: 'offer', sdp: offer })
  await pc.setLocalDescription(await pc.createAnswer())
  const sdp = await gathered(pc)
  return { reply: await pack('a', sdp), outside: /typ srflx/.test(sdp), link }
}

class RtcLink extends BaseLink {
  constructor(
    private readonly pc: RTCPeerConnection,
    private readonly channel: RTCDataChannel,
    most: number
  ) {
    super()
    const joiner = new Joiner(most)
    channel.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      try {
        const whole = joiner.add(new Uint8Array(data))
        if (whole) this.onMessage?.(whole)
      } catch {
        this.lost()
      }
    }
    channel.onclose = () => this.lost()
    pc.addEventListener('connectionstatechange', () => /failed|closed/.test(pc.connectionState) && this.lost())
  }
  protected put(bytes: Uint8Array): void {
    if (this.channel.readyState !== 'open' || this.channel.bufferedAmount > STUCK) return this.lost()
    for (const p of cut(bytes)) this.channel.send(p as Uint8Array<ArrayBuffer>)
  }
  /** 等最后一句（“关门了”）送完再断 */
  protected hangUp(): void {
    const { channel, pc } = this
    let tries = 0
    const wait = () => {
      if (channel.readyState === 'open' && channel.bufferedAmount > 0 && tries++ < 20) return void setTimeout(wait, 50)
      channel.close()
      setTimeout(() => pc.close(), 200)
    }
    wait()
  }
}

// ---------------------------------------------------------------- 说明 ↔ 能粘贴的一串字

const NAMES = { o: '邀请码', a: '回信' } as const
type Kind = keyof typeof NAMES
const head = (k: Kind) => `mc44${k}.`

/** 压一压，变成字母和数字，能放进网址 */
export async function pack(kind: Kind, text: string): Promise<string> {
  const small = await through(new TextEncoder().encode(text), new CompressionStream('deflate-raw'))
  let s = ''
  for (const b of small) s += String.fromCharCode(b)
  return head(kind) + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
/** 聊天软件会加空格、换行，前后可能还带着别的字：把中间那一串找出来 */
export async function unpack(kind: Kind, code: string): Promise<string> {
  const clean = code.replace(/\s+/g, '')
  const m = /mc44([oa])\.([\w-]+)/.exec(clean)
  if (!m) throw new Error(`这不是${NAMES[kind]}`)
  if (m[1] !== kind) throw new Error(`这是${NAMES[m[1] as Kind]}，这里要的是${NAMES[kind]}`)
  try {
    const raw = atob(m[2].replace(/-/g, '+').replace(/_/g, '/'))
    const text = new TextDecoder().decode(await through(Uint8Array.from(raw, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw')))
    if (!text.startsWith('v=0')) throw new Error()
    return text
  } catch {
    throw new Error(`${NAMES[kind]}不完整，再复制一次`)
  }
}
async function through(bytes: Uint8Array, by: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(by as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer())
}
