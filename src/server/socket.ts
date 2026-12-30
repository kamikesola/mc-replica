import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { BaseLink, LONGEST_FROM_GUEST, STUCK } from '../net/pieces'

/**
 * WebSocket 的服务器这一头（v44，RFC 6455）。node 自带的只有客户端；我们要的不多，自己写，不加依赖。
 *
 * 先是一次普通的 HTTP 请求，说“这条线我想改成 WebSocket”，对好暗号以后，两边就在同一条线上一帧一帧地送：
 *
 *   第 1 字节   最高位：这条消息完了没有；低 4 位：是什么（1 字、2 字节、0 接着上一帧、8 挂断、9 还在吗、10 在）
 *   第 2 字节   最高位：打乱过没有（客人发的一定打乱）；低 7 位：长度，126、127 表示长度写在后面
 *   4 字节      打乱用的数，内容每个字节和它异或
 */
const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
const [CONT, BINARY, CLOSE, PING, PONG] = [0, 2, 8, 9, 10]

/** 答应改成 WebSocket；不像样的请求返回 null（线已经关了） */
export function upgrade(req: IncomingMessage, socket: Duplex, rest: Buffer): SocketPeer | null {
  const key = req.headers['sec-websocket-key']
  if (req.method !== 'GET' || req.headers.upgrade?.toLowerCase() !== 'websocket' || req.headers['sec-websocket-version'] !== '13' || !key || Buffer.from(key, 'base64').length !== 16) {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
    return null
  }
  const accept = createHash('sha1').update(key + MAGIC).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  return new SocketPeer(socket, rest)
}

export class SocketPeer extends BaseLink {
  private got: Buffer = Buffer.alloc(0)
  private parts: Buffer[] = []
  private size = 0

  constructor(
    private readonly socket: Duplex,
    rest: Buffer
  ) {
    super()
    ;(socket as { setNoDelay?(on: boolean): void }).setNoDelay?.(true) // 一刻一条的小消息，别攒着
    socket.on('data', (d: Buffer) => this.take(d))
    socket.on('close', () => this.lost())
    socket.on('end', () => this.lost())
    socket.on('error', () => this.lost())
    // 等别人把 onMessage 接上再听
    if (rest.length) setImmediate(() => this.take(rest))
  }

  private take(d: Buffer): void {
    if (this.closed) return
    this.got = this.got.length ? Buffer.concat([this.got, d]) : d
    try {
      while (!this.closed && this.frame());
    } catch {
      this.lost()
    }
  }

  /** 读一帧；还没到齐返回 false */
  private frame(): boolean {
    const b = this.got
    if (b.length < 2) return false
    const fin = (b[0] & 0x80) !== 0
    const op = b[0] & 15
    if (b[0] & 0x70 || !(b[1] & 0x80)) throw new Error('坏帧')
    let n = b[1] & 127
    let at = 2
    if (n === 126) {
      if (b.length < 4) return false
      n = b.readUInt16BE(2)
      at = 4
    } else if (n === 127) {
      if (b.length < 10) return false
      const big = b.readBigUInt64BE(2)
      if (big > BigInt(LONGEST_FROM_GUEST)) throw new Error('太长')
      n = Number(big)
      at = 10
    }
    if (this.size + n > LONGEST_FROM_GUEST || (op >= 8 && (n > 125 || !fin))) throw new Error('太长')
    if (b.length < at + 4 + n) return false
    const mask = b.subarray(at, at + 4)
    const body = Buffer.from(b.subarray(at + 4, at + 4 + n))
    for (let i = 0; i < n; i++) body[i] ^= mask[i & 3]
    this.got = b.subarray(at + 4 + n)

    if (op === CLOSE) {
      this.write(CLOSE, body.subarray(0, 2))
      this.lost()
    } else if (op === PING) this.write(PONG, body)
    else if (op === BINARY || op === CONT) {
      if ((op === CONT) !== this.parts.length > 0) throw new Error('接不上')
      this.parts.push(body)
      this.size += n
      if (fin) {
        const whole = this.parts.length === 1 ? body : Buffer.concat(this.parts)
        this.parts = []
        this.size = 0
        this.onMessage?.(new Uint8Array(whole))
      }
    } else if (op !== PONG) throw new Error('我们只用字节')
    return true
  }

  private write(op: number, body: Uint8Array): void {
    const n = body.length
    const head = Buffer.alloc(n < 126 ? 2 : n < 65536 ? 4 : 10)
    head[0] = 0x80 | op
    if (n < 126) head[1] = n
    else if (n < 65536) {
      head[1] = 126
      head.writeUInt16BE(n, 2)
    } else {
      head[1] = 127
      head.writeBigUInt64BE(BigInt(n), 2)
    }
    if (this.socket.destroyed || this.socket.writableEnded) return
    this.socket.write(head)
    this.socket.write(body)
  }

  protected put(bytes: Uint8Array): void {
    if (this.socket.writableLength > STUCK) return this.lost()
    this.write(BINARY, bytes)
  }
  protected hangUp(): void {
    this.write(CLOSE, Buffer.from([3, 232])) // 1000：正常
    if (!this.socket.writableEnded) this.socket.end()
    // 对面不肯断：不等了
    const t = setTimeout(() => this.socket.destroy(), 2000)
    t.unref()
  }
}
