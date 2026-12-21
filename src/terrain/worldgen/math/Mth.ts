/**
 * net.minecraft.util.Mth 中世界生成会用到的部分。
 *
 * 约定：Java 的 double 直接对应 JS number；Java 的 float 运算用 Math.fround
 * 在每一步之后截断（见 CubicSpline）；Java 的 long 用 BigInt.asIntN(64, …)。
 */

const fround = Math.fround

/** Java `(int)` 截断 + 向下取整，等价于 Mth.floor(double) */
export function floor(value: number): number {
  return Math.floor(value)
}

/** Mth.lfloor：返回值在 Java 里是 long，这里数值范围足够，直接用 number */
export function lfloor(value: number): number {
  return Math.floor(value)
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

export function lerp(delta: number, start: number, end: number): number {
  return start + delta * (end - start)
}

/** float 版 lerp：Java 里参数和中间结果都是 float */
export function lerpF(delta: number, start: number, end: number): number {
  return fround(start + fround(delta * fround(end - start)))
}

export function lerp2(
  deltaX: number,
  deltaY: number,
  x0y0: number,
  x1y0: number,
  x0y1: number,
  x1y1: number
): number {
  return lerp(deltaY, lerp(deltaX, x0y0, x1y0), lerp(deltaX, x0y1, x1y1))
}

export function lerp3(
  deltaX: number,
  deltaY: number,
  deltaZ: number,
  x0y0z0: number,
  x1y0z0: number,
  x0y1z0: number,
  x1y1z0: number,
  x0y0z1: number,
  x1y0z1: number,
  x0y1z1: number,
  x1y1z1: number
): number {
  return lerp(
    deltaZ,
    lerp2(deltaX, deltaY, x0y0z0, x1y0z0, x0y1z0, x1y1z0),
    lerp2(deltaX, deltaY, x0y0z1, x1y0z1, x0y1z1, x1y1z1)
  )
}

/** 6t^5 - 15t^4 + 10t^3，Perlin 的五次缓动曲线 */
export function smoothstep(x: number): number {
  return x * x * x * (x * (x * 6.0 - 15.0) + 10.0)
}

export function inverseLerp(delta: number, start: number, end: number): number {
  return (delta - start) / (end - start)
}

/** 1.21.1 的参数顺序：clampedLerp(start, end, delta) */
export function clampedLerp(start: number, end: number, delta: number): number {
  if (delta < 0.0) return start
  return delta > 1.0 ? end : lerp(delta, start, end)
}

export function clampedMap(
  input: number,
  inputMin: number,
  inputMax: number,
  outputMin: number,
  outputMax: number
): number {
  return clampedLerp(outputMin, outputMax, inverseLerp(input, inputMin, inputMax))
}

/** Mth.binarySearch：返回第一个使 predicate 为真的下标，没有则返回 max */
export function binarySearch(min: number, max: number, predicate: (i: number) => boolean): number {
  let i = max - min
  while (i > 0) {
    const j = Math.floor(i / 2)
    const k = min + j
    if (predicate(k)) {
      i = j
    } else {
      min = k + 1
      i -= j + 1
    }
  }
  return min
}

/**
 * Mth.getSeed(x, y, z)：方块坐标 → 64 位种子，用于“位置随机”。
 *
 * ```java
 * long l = (long)(x * 3129871) ^ (long)z * 116129781L ^ (long)y;
 * l = l * l * 42317861L + l * 11L;
 * return l >> 16;
 * ```
 * 注意 `x * 3129871` 是 int 乘法，会先在 32 位里溢出。
 */
export function getSeed(x: number, y: number, z: number): bigint {
  const ix = BigInt(Math.imul(x | 0, 3129871))
  const iz = BigInt.asIntN(64, BigInt(z | 0) * 116129781n)
  let l = BigInt.asIntN(64, ix ^ iz ^ BigInt(y | 0))
  l = BigInt.asIntN(64, l * l * 42317861n + l * 11n)
  return l >> 16n
}

/** Java String.hashCode()：s[0]*31^(n-1) + … ，按 UTF-16 码元计算 */
export function javaStringHashCode(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0
  }
  return h
}

/**
 * 把“创建世界”界面输入的种子文本变成 long，规则与原版一致：
 * 能解析成 long 就用数字，否则用 String.hashCode()；空字符串由调用方决定随机种子。
 */
export function parseWorldSeed(text: string): bigint {
  const t = text.trim()
  if (/^[+-]?\d+$/.test(t)) {
    const v = BigInt(t)
    if (v >= -(2n ** 63n) && v < 2n ** 63n) return v
  }
  return BigInt(javaStringHashCode(t))
}

// ---------------------------------------------------------------- 查表的 sin / cos（原版 Mth.sin / Mth.cos）

/** 65536 项的正弦表，每项是 float */
const SIN_TABLE = (() => {
  const t = new Float32Array(65536)
  for (let i = 0; i < 65536; i++) t[i] = Math.sin((i * Math.PI * 2.0) / 65536.0)
  return t
})()
/** 1.21.4 的 Mth.sin(float)：SIN[(int)(value * 10430.378F) & 65535]，全是 float 运算（用 javap 看过 server.jar 的字节码） */
const SIN_SCALE = Math.fround(10430.378)
/** Java 的 f2i：截断，NaN 得 0 */
const f2i = (v: number) => (Number.isNaN(v) ? 0 : Math.trunc(v)) | 0

/** 原版 Mth.sin：查表，不是 Math.sin。地物（矿石、树）的形状用它 */
export function sin(value: number): number {
  return SIN_TABLE[f2i(Math.fround(Math.fround(value) * SIN_SCALE)) & 65535]
}

export function cos(value: number): number {
  return SIN_TABLE[f2i(Math.fround(Math.fround(Math.fround(value) * SIN_SCALE) + 16384.0)) & 65535]
}

/** 原版 Mth.ceil */
export const ceil = (v: number) => Math.ceil(v)

/** 原版 Mth.nextInt(random, min, max)：min >= max 时返回 min */
export function nextIntBetween(random: { nextInt(b: number): number }, min: number, max: number): number {
  return min >= max ? min : random.nextInt(max - min + 1) + min
}

// ---------------------------------------------------------------- atan2（v13）

const F64 = new Float64Array(1)
const I64 = new BigInt64Array(F64.buffer)
const bitsOf = (d: number) => ((F64[0] = d), I64[0])
const fromBits = (b: bigint) => ((I64[0] = b), F64[0])
/** 原版 FRAC_BIAS = Double.longBitsToDouble(4805340802404319232L)：加上它以后，低 32 位就是查表的下标 */
const FRAC_BIAS = fromBits(4805340802404319232n)
const ASIN_TAB = new Float64Array(257)
const COS_TAB = new Float64Array(257)
for (let i = 0; i < 257; i++) {
  const a = Math.asin(i / 256)
  COS_TAB[i] = Math.cos(a)
  ASIN_TAB[i] = a
}

/** 原版 Mth.fastInvSqrt：1/√x 的快速近似（那个有名的魔数，double 版） */
export function fastInvSqrt(x: number): number {
  const half = 0.5 * x
  const y = fromBits(6910469410427058090n - (bitsOf(x) >> 1n))
  return y * (1.5 - half * y * y)
}

/**
 * 原版 Mth.atan2：查表 + 三次修正，不是 Math.atan2，差一点点。
 * 起床、重生时脸朝床的方向用它（LivingEntity.stopSleeping、ServerPlayer.RespawnPosAngle）
 */
export function atan2(y: number, x: number): number {
  const d = x * x + y * y
  if (Number.isNaN(d)) return NaN
  const negY = y < 0
  if (negY) y = -y
  const negX = x < 0
  if (negX) x = -x
  const swap = y > x
  if (swap) [x, y] = [y, x]
  const inv = fastInvSqrt(d)
  x *= inv
  y *= inv
  const e = FRAC_BIAS + y
  const i = Number(BigInt.asIntN(32, bitsOf(e)))
  const asin = ASIN_TAB[i]
  const cos = COS_TAB[i]
  const h = e - FRAC_BIAS
  const k = y * cos - x * h
  const l = (6 + k * k) * k * 0.16666666666666666
  let m = asin + l
  if (swap) m = 1.5707963267948966 - m
  if (negX) m = 3.141592653589793 - m
  if (negY) m = -m
  return m
}

/** 原版 Mth.wrapDegrees(double)：换到 [-180, 180) */
export function wrapDegrees(d: number): number {
  let r = d % 360
  if (r >= 180) r -= 360
  if (r < -180) r += 360
  return r
}
