import type { Link } from './messages'
import { BaseLink } from './pieces'

/** 连到自己开的服务器（v44，server/）：浏览器自带的 WebSocket */
export function call(url: string): Promise<Link> {
  return new Promise((done, fail) => {
    const ws = new WebSocket(url)
    ws.binaryType = 'arraybuffer'
    ws.onerror = () => fail(new Error(`连不上 ${url}`))
    ws.onopen = () => done(new SocketLink(ws))
  })
}

class SocketLink extends BaseLink {
  constructor(private readonly ws: WebSocket) {
    super()
    ws.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => typeof data !== 'string' && this.onMessage?.(new Uint8Array(data))
    ws.onclose = ws.onerror = () => this.lost()
  }
  protected put(bytes: Uint8Array): void {
    this.ws.send(bytes as Uint8Array<ArrayBuffer>)
  }
  protected hangUp(): void {
    this.ws.close()
  }
}
