import type { Link } from './messages'

/**
 * 大消息切成小块送（v44）：WebRTC 的一条消息太长有的浏览器不收，切成 16 KB 一块，那边再拼起来。
 * 每块第一个字节写着后面还有没有。线自己保证按顺序到
 */
export const PIECE = 16 * 1024

export function* cut(bytes: Uint8Array, size = PIECE): Iterable<Uint8Array> {
  let at = 0
  do {
    const end = Math.min(bytes.length, at + size)
    const p = new Uint8Array(end - at + 1)
    p[0] = end < bytes.length ? 1 : 0
    p.set(bytes.subarray(at, end), 1)
    yield p
    at = end
  } while (at < bytes.length)
}

/** 拼回来；太长的不要（对面可能一直说“后面还有”） */
export class Joiner {
  private parts: Uint8Array[] = []
  private size = 0
  constructor(private readonly most: number) {}
  /** 齐了返回整条，没齐返回 null */
  add(piece: Uint8Array): Uint8Array | null {
    if (!piece.length) throw new Error('空的一块')
    this.size += piece.length - 1
    if (this.size > this.most) throw new Error('消息太长了')
    this.parts.push(piece.subarray(1))
    if (piece[0]) return null
    const whole = new Uint8Array(this.size)
    let at = 0
    for (const p of this.parts) {
      whole.set(p, at)
      at += p.length
    }
    this.parts = []
    this.size = 0
    return whole
  }
}

/** 客人说的最长多少（要区块的时候最长，一两万字节）；主人说的最长多少（一进门的那一大段） */
export const LONGEST_FROM_GUEST = 256 * 1024
export const LONGEST_FROM_HOST = 64 * 1024 * 1024
/** 攒着没送出去的超过这么多：他那边太慢了，跟不上 */
export const STUCK = 16 * 1024 * 1024

/** 各种线共同的那一半：断了只说一次，断了以后不再送 */
export abstract class BaseLink implements Link {
  onMessage: ((bytes: Uint8Array) => void) | null = null
  onClose: (() => void) | null = null
  protected closed = false
  protected abstract put(bytes: Uint8Array): void
  protected abstract hangUp(): void

  send(bytes: Uint8Array): void {
    if (!this.closed) this.put(bytes)
  }
  /** 自己挂断：不用再告诉自己 */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.hangUp()
  }
  /** 线断了 */
  protected lost(): void {
    if (this.closed) return
    this.closed = true
    this.hangUp()
    this.onClose?.()
  }
}
