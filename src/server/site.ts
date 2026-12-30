import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { networkInterfaces } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import type { Link } from '../net/messages'
import { upgrade } from './socket'

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.map': 'application/json' }

/** 把网址里的路径变成 dir 下面的文件；跑到外面去的、没有的返回 null */
export function fileOf(dir: string, url: string): string | null {
  let path: string
  try {
    path = decodeURIComponent(url.split(/[?#]/)[0])
  } catch {
    return null
  }
  if (path.includes('\0')) return null
  const p = normalize(join(dir, path.endsWith('/') ? path + 'index.html' : path))
  if (!p.startsWith(normalize(dir) + sep)) return null
  return existsSync(p) && statSync(p).isFile() ? p : null
}

/**
 * 开一个端口（v44）：网页和游戏的线都从这里走，朋友的浏览器打开这个地址就能玩。
 * 网页是 dist/（npm run build 或 build:public 打包出来的）；没有打包过就只有线，没有网页
 */
export function openSite(o: { port: number; host?: string; dist: string; admit: (link: Link) => void }): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end()
    const url = req.url ?? '/'
    // 从服务器打开的网页要知道自己是来做客的
    if (url === '/') return void res.writeHead(302, { location: '/?server' }).end()
    const file = fileOf(o.dist, url)
    if (!file) return void res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(existsSync(o.dist) ? '没有这个文件' : '服务器开着，但是还没有网页：先运行 npm run build:public')
    // 名字里带着内容的摘要，永远不会变
    const forever = /[\\/]assets[\\/]/.test(file)
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': statSync(file).size, 'cache-control': forever ? 'public, max-age=31536000, immutable' : 'no-cache' })
    if (req.method === 'HEAD') return void res.end()
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
  })
  server.on('upgrade', (req, socket, rest) => {
    const link = upgrade(req, socket, rest)
    if (link) o.admit(link)
  })
  return new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(o.port, o.host, () => done(server))
  })
}

/** 这台电脑在局域网里的地址 */
export function addresses(port: number): string[] {
  const own = Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((a) => a.family === 'IPv4' && !a.internal)
  return ['localhost', ...own.map((a) => a.address)].map((h) => `http://${h}:${port}/`)
}
