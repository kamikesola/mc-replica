/**
 * 让随机数每次都一样（v44）。游戏里到处是 Math.random：测试跑一百次，总有一两次狗走慢了、牛被水冲下坡，
 * 部署的时候碰上就发布不了（v43 就碰上了）。
 *
 * 想多试几种运气：MC_SEED=随便一个数 npm test
 */
export function steady(seed = 1): void {
  let s = (Number(process.env.MC_SEED ?? 0) * 7919 + seed) >>> 0
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let x = Math.imul(s ^ (s >>> 15), 1 | s)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
