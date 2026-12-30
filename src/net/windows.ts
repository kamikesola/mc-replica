import type { Link } from './messages'

/**
 * 同一个浏览器里的两个窗口之间的线（v43）：BroadcastChannel，不出这台电脑。
 *
 * 一个频道大家都听得见，所以每句话写明是谁说给谁的。v44 会有真的走网线的 Link，这边的不用改。
 */
interface Said {
  to: string
  from: string
  kind: 'knock' | 'data' | 'bye'
  bytes?: Uint8Array
}
const HOST = 'host'
const channelOf = (room: string) => new BroadcastChannel(`mc-replica:${room}`)

class WindowLink implements Link {
  onMessage: ((bytes: Uint8Array) => void) | null = null
  onClose: (() => void) | null = null
  constructor(
    private readonly channel: BroadcastChannel,
    private readonly me: string,
    readonly peer: string,
    private readonly done: () => void
  ) {}
  send(bytes: Uint8Array): void {
    this.channel.postMessage({ to: this.peer, from: this.me, kind: 'data', bytes } satisfies Said)
  }
  close(): void {
    this.channel.postMessage({ to: this.peer, from: this.me, kind: 'bye' } satisfies Said)
    this.done()
  }
  /** 对面说的 */
  hear(m: Said): void {
    if (m.kind === 'data') this.onMessage?.(m.bytes!)
    if (m.kind === 'bye') {
      this.done()
      this.onClose?.()
    }
  }
}

/** 主人这边：有窗口来敲门就叫 admit。返回关门 */
export function listen(room: string, admit: (link: Link) => void): () => void {
  const channel = channelOf(room)
  const links = new Map<string, WindowLink>()
  channel.onmessage = ({ data: m }: MessageEvent<Said>) => {
    if (m.to !== HOST) return
    if (m.kind === 'knock' && !links.has(m.from)) {
      const link = new WindowLink(channel, HOST, m.from, () => links.delete(m.from))
      links.set(m.from, link)
      admit(link)
    } else links.get(m.from)?.hear(m)
  }
  return () => channel.close()
}

/** 客人这边 */
export function dial(room: string): Link {
  const channel = channelOf(room)
  // crypto.randomUUID 只有 https 的网页能用
  const me = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  const link = new WindowLink(channel, me, HOST, () => channel.close())
  channel.onmessage = ({ data: m }: MessageEvent<Said>) => m.to === me && link.hear(m)
  channel.postMessage({ to: HOST, from: me, kind: 'knock' } satisfies Said)
  return link
}
