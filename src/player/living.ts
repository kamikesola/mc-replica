import type Player from '.'
import { AABB } from '../control/physics'
import { honeySlide } from '../control/ground'
import { beginTick, climbableAt, moveTick, onPos, onPosLegacy, supportOf, updateFluids, type MoveInput, type MoveWorld } from '../control/movement'
import { BLOCK_OF, COLLISION, NAME_BY_BLOCK, propOf } from '../terrain/blocks'
import { attributeValue } from '../items/enchant'
import { EXHAUSTION, type Vitals } from './vitals'

/**
 * 一个活物的完整 tick（v10.4）：移动 + 受伤，顺序按原版 LivingEntity.tick。
 * 游戏里的玩家（control/person.ts）和测试里模拟的原版猪（tests/vitals.test.ts）走的都是这一个函数。
 *
 *   1. 水、岩浆（movement.beginTick）
 *        进了水：摔落距离清零、灭火                      Entity.updateInWaterStateAndDoFluidPushing
 *   2. Entity.baseTick
 *        着火：每 20 tick 掉 1 点（在岩浆里不算这个）
 *        岩浆：点着 15 秒，每次 4 点；摔落距离减半
 *        掉出世界（y < 最低 - 64）：每次 4 点
 *   3. LivingEntity.baseTick
 *        卡在方块里：每次 1 点
 *        眼睛在水里：氧气每 tick -1，到 -20 时变回 0 并掉 2 点；出水后每 tick +4
 *        在水里、淋着雨（v20）：灭火
 *        受伤动画、无敌时间各减 1
 *        药水效果；v26：迅捷、跳跃提升、缓降、飘浮改怎么动
 *   4. 移动（movement.moveTick）
 *        落地：摔落伤害（看脚下的方块），然后清零；还在空中：往下走了多少就加多少
 *        踩着的方块：岩浆块烫脚（潜行不烫）
 *        身体碰到的方块：仙人掌、火、营火、甜浆果丛、蜘蛛网
 *        不碰火也不碰岩浆：没着火的话着火计时设成 -fireImmuneTicks
 *   5. 玩家：饥饿（FoodData.tick），和平模式回血；移动和跳跃的消耗度
 *
 * 伤害的数和规则在 vitals.ts，这里只管“什么时候、碰到什么”。
 */

export interface LivingWorld extends MoveWorld {
  /** 世界最低的 y（主世界 -64）：低于它 64 格就是掉出世界 */
  minY: number
  /** v17：落到 (x, y, z) 这个方块上（摔了 distance 格；size = 宽² × 高，原版耕地看它决定踩不踩得坏） */
  onLand?(x: number, y: number, z: number, distance: number, size: number): void
  /** v20：原版 Level.isRainingAt：这一格淋得到雨 */
  rainingAt?(x: number, y: number, z: number): boolean
}

export interface TickInfo {
  /** 这一 tick 是刚出现的第一 tick（原版 firstTick：这一 tick isInLava 永远是 false） */
  firstTick?: boolean
}

/** 淋着雨（v20，原版 Entity.isInRain）：脚那一格，或者头顶那一格 */
export function inRain(p: Player, world: LivingWorld): boolean {
  if (!world.rainingAt) return false
  const x = Math.floor(p.pos.x)
  const z = Math.floor(p.pos.z)
  return world.rainingAt(x, Math.floor(p.pos.y), z) || world.rainingAt(x, Math.floor(p.pos.y + p.body.height), z)
}

const name = (s: number) => NAME_BY_BLOCK[BLOCK_OF[s]]

/** 原版 isSuffocating：能挡住移动的完整方块（玻璃、树叶不算；泥巴、灵魂沙不是完整方块但也算） */
export function isSuffocating(s: number): boolean {
  const n = name(s)
  return (COLLISION[s] === 1 && !/glass|leaves|barrier|beacon/.test(n)) || n === 'minecraft:mud' || n === 'minecraft:soul_sand'
}

/** 卡在方块里（原版 isInWall）：以眼睛为中心、宽 0.8 倍身体、高几乎为 0 的薄片，碰到了让人窒息的方块的碰撞箱 */
export function isInWall(p: Player, world: MoveWorld): boolean {
  const w = p.body.width * 0.8
  const ey = p.pos.y + p.body.eye
  const box = new AABB(p.pos.x - w / 2, ey - 5e-7, p.pos.z - w / 2, p.pos.x + w / 2, ey + 5e-7, p.pos.z + w / 2)
  for (let x = Math.floor(box.minX); x <= Math.floor(box.maxX); x++)
    for (let y = Math.floor(box.minY); y <= Math.floor(box.maxY); y++)
      for (let z = Math.floor(box.minZ); z <= Math.floor(box.maxZ); z++) {
        const s = world.block(x, y, z)
        if (isSuffocating(s) && world.shape(x, y, z).some((b) => b.move(x, y, z).intersects(box))) return true
      }
  return false
}

/** 身体碰到的方块格子（原版 checkInsideBlocks：碰撞箱往里缩 1e-7） */
function insideBlocks(p: Player, world: MoveWorld): [number, number, number, number][] {
  const b = p.body
  const box = AABB.body(p.pos, b.width, b.height).deflate(1e-7)
  const out: [number, number, number, number][] = []
  for (let x = Math.floor(box.minX); x <= Math.floor(box.maxX); x++)
    for (let y = Math.floor(box.minY); y <= Math.floor(box.maxY); y++)
      for (let z = Math.floor(box.minZ); z <= Math.floor(box.maxZ); z++) out.push([x, y, z, world.block(x, y, z)])
  return out
}

/** 摔到这个方块上的系数（原版各方块的 fallOn；系数用原版服务端的猪对照过，见 tests/fixtures/damage10.4.json） */
function fallOn(v: Vitals, s: number, distance: number, sneaking: boolean): void {
  const n = name(s)
  if (n === 'minecraft:hay_block' || n === 'minecraft:honey_block') return v.causeFallDamage(distance, 0.2)
  if (n.endsWith('_bed')) return v.causeFallDamage(Math.fround(distance * 0.5), 1)
  if (n === 'minecraft:slime_block') return v.causeFallDamage(distance, sneaking ? 1 : 0)
  if (n === 'minecraft:powder_snow') return // 细雪：只有声音
  if (n === 'minecraft:pointed_dripstone' && propOf(s, 'vertical_direction') === 'up' && propOf(s, 'thickness') === 'tip')
    return v.causeFallDamage(Math.fround(distance + 2), 2, 'stalagmite')
  v.causeFallDamage(distance, 1)
}

/** 效果怎么影响移动（v26）：写到 Player 上，movement.ts 用。生物的速度在 mob.ts 里算，不看 speedFactor */
export function feelEffects(p: Player, v: Vitals): void {
  const fx = v.effects
  const level = (id: string) => (fx.get(id)?.amplifier ?? -1) + 1
  p.speedFactor = fx.size ? Math.max(0, attributeValue(v.effectMods, 'movement_speed', 1)) : 1
  p.jumpBoost = Math.fround(0.1) * level('jump_boost')
  p.levitation = fx.has('levitation') ? 0.05 * level('levitation') : null
  p.slowFalling = fx.has('slow_falling')
  p.dolphinsGrace = fx.has('dolphins_grace')
}

export function livingTick(p: Player, v: Vitals, input: MoveInput, world: LivingWorld, info: TickInfo = {}): void {
  v.tickCount++
  // ---- 1. 水、岩浆
  beginTick(p, world)
  p.stride = null
  p.noise?.water(p, p.velocity) // v37
  if (p.inWater) {
    v.fallDistance = 0
    v.clearFire()
  }
  const inLava = p.inLava && !info.firstTick

  // ---- 2. Entity.baseTick
  if (v.fireTicks > 0 && v.fireImmune) {
    // v29：不怕火的：火很快就灭（原版每 tick 减 4）
    v.fireTicks -= 4
    if (v.fireTicks < 0) v.clearFire()
  } else if (v.fireTicks > 0) {
    if (v.fireTicks % 20 === 0 && !inLava) v.hurt('on_fire', 1)
    v.fireTicks--
  }
  if (inLava) {
    if (!v.fireImmune) {
      v.ignite(300)
      if (v.hurt('lava', 4)) p.noise?.scorched(p) // v37
    }
    v.fallDistance = Math.fround(v.fallDistance * 0.5)
  }
  if (p.pos.y < world.minY - 64) v.hurt('out_of_world', 4)

  // ---- 3. LivingEntity.baseTick
  if (!v.dead) {
    if (isInWall(p, world)) v.hurt('in_wall', 1)
    const canBreathe = v.effects.has('water_breathing') || v.effects.has('conduit_power') || (v.isPlayer && v.creative)
    if (p.eyeInWater) {
      if (!canBreathe) {
        // v19：水下呼吸（原版 decreaseAirSupply）
        if (!(v.oxygenBonus > 0 && Math.random() >= 1 / (v.oxygenBonus + 1))) v.air--
        if (v.air === -20) {
          v.air = 0
          v.hurt('drown', 2)
        }
      }
    } else if (v.air < v.maxAir) v.air = Math.min(v.air + 4, v.maxAir)
  }
  if (!v.dead && (p.inWater || (v.fireTicks > 0 && inRain(p, world)))) {
    p.noise?.doused(p) // v37
    v.clearFire()
  }
  if (v.hurtTime > 0) v.hurtTime--
  if (v.invulnerableTime > 0) v.invulnerableTime--
  v.tickEffects()
  feelEffects(p, v)

  // ---- 5a. 玩家：和平模式每秒回 1 点血、每半秒加 1 点饥饿值（原版 Player.aiStep，在移动之前）
  if (v.isPlayer && v.difficulty === 'peaceful' && v.naturalRegeneration) {
    if (v.health < v.maxHealth && v.tickCount % 20 === 0) v.heal(1)
    if (v.food.saturation < 20 && v.tickCount % 20 === 0) v.food.saturation = Math.fround(v.food.saturation + 1)
    if (v.food.needsFood && v.tickCount % 10 === 0) v.food.foodLevel++
  }

  // ---- 3.5 v13：在梯子、藤蔓上（或者蜘蛛贴着墙）不算摔落（原版 handleOnClimbable 里 resetFallDistance）；
  //          记下最后爬的是什么，摔死时说“从梯子上摔了下来”（原版 lastClimbablePos / FallLocation），落地以后忘掉
  if (p.onGround) v.lastClimbable = null
  const climb = p.climbing ? 'wall' : climbableAt(world, p.pos)
  if (climb && !p.flying) {
    v.fallDistance = 0
    if (climb !== 'wall') v.lastClimbable = climb
  }

  // v26：缓降、飘浮着不算摔（原版 aiStep 里 resetFallDistance）
  if (p.slowFalling || p.levitation !== null) v.fallDistance = 0

  // ---- 4. 移动
  if (p.noise) p.noise.lit = v.fireTicks > 0
  // 死了就不能动了（还是会往下掉）
  if (p.riding) {
    // v25：坐着：不走、不摔（原版 LivingEntity.rideTick）
    p.velocity = { x: 0, y: 0, z: 0 }
    p.sprinting = false
    p.onGround = false
    p.movedY = 0
    p.jumped = false
    p.bob *= 0.6
    v.fallDistance = 0
  } else moveTick(p, v.dead ? { ...input, forward: 0, left: 0, jump: false, sprint: false } : input, world)
  afterMove(p, v, input.sneak, world)
  // v37：脚步声
  if (p.noise && p.stride) p.noise.walk(p, p.stride, input.sneak, { block: world.block, support: (back) => supportOf(p, world, back), under: (d, held) => onPos(p, world, d, held) })

  // ---- 5b. 玩家：饥饿，移动和跳跃的消耗度
  if (v.isPlayer && !v.dead) {
    movementExhaustion(p, v)
    v.food.tick(v)
  }
}

/** 移动之后：摔落、踩着的方块、碰到的方块、灭火（原版 Entity.move 的后半段和 applyEffectsFromBlocks） */
function afterMove(p: Player, v: Vitals, sneaking: boolean, world: LivingWorld): void {
  // 摔落（原版 LivingEntity.checkFallDamage：先补一次水的检查，落进水里就不摔）
  if (!p.inWater) {
    updateFluids(p, world, true, true) // v49：原版只补水的，岩浆等下一 tick 开头再看
    if (p.stride && !v.isPlayer) p.noise?.water(p, p.stride.before)
    if (p.inWater) {
      v.fallDistance = 0
      v.clearFire()
    }
  }
  // v49：炽足兽开头那一刻就在岩浆里的，不摔（原版 Strider.checkFallDamage）；从高处一下掉到岩浆面上还是疼
  if (p.flying || (p.lavaWalker && p.inLava)) v.fallDistance = 0
  else if (p.onGround) {
    if (v.fallDistance > 0) {
      const at = onPosLegacy(p, world)
      const s = world.block(...at)
      world.onLand?.(...at, v.fallDistance, p.body.width * p.body.width * p.body.height)
      // v37：摔疼了的声音在喊疼的前面
      v.onLanded = p.noise ? (damage) => p.noise!.fall(p, damage, world) : null
      fallOn(v, s, v.fallDistance, sneaking)
    }
    v.fallDistance = 0
  } else if (p.movedY < 0) v.fallDistance = Math.fround(v.fallDistance - Math.fround(p.movedY))

  // 踩着的方块（stepOn）：岩浆块，潜行（小心翼翼地走）时不烫；v39：黏液块上拖着脚走
  if (p.onGround) {
    const s = world.block(...onPosLegacy(p, world))
    if (name(s) === 'minecraft:magma_block' && !sneaking) v.hurt('hot_floor', 1)
    const { velocity } = p
    const up = Math.abs(velocity.y)
    if (name(s) === 'minecraft:slime_block' && !sneaking && !p.flying && up < 0.1) {
      velocity.x *= 0.4 + up * 0.2
      velocity.z *= 0.4 + up * 0.2
    }
  }

  // v24：贴着蜂蜜块慢慢滑下来
  if (honeySlide(p.pos, p.velocity, p.onGround, p.body.width, p.body.height, world.block)) v.fallDistance = 0

  // 碰到的方块（entityInside）
  let touchingFire = false
  for (const [, , , s] of insideBlocks(p, world)) {
    const n = name(s)
    if (n === 'minecraft:cactus') v.hurt('cactus', 1)
    else if (n === 'minecraft:fire' || n === 'minecraft:soul_fire') {
      touchingFire = true
      // 原版 BaseFireBlock.entityInside：没着火时计时先 +1（玩家还要随机多加 1~2），到 0 以后点着 8 秒
      if (!v.fireImmune) {
        if (v.fireTicks < 0) v.fireTicks++
        else if (v.isPlayer) v.fireTicks += 1 + Math.floor(Math.random() * 2)
        if (v.fireTicks >= 0) v.ignite(160)
      }
      v.hurt('in_fire', n === 'minecraft:soul_fire' ? 2 : 1)
    } else if (/campfire$/.test(n) && propOf(s, 'lit') === 'true') v.hurt('campfire', n === 'minecraft:soul_campfire' ? 2 : 1)
    else if (n === 'minecraft:cobweb') {
      p.stuck = { x: 0.25, y: 0.05, z: 0.25 }
      v.fallDistance = 0
    } else if (n === 'minecraft:sweet_berry_bush') {
      p.stuck = { x: 0.8, y: 0.75, z: 0.8 }
      v.fallDistance = 0
      // 长大了的浆果丛：动了就扎人
      const dx = Math.abs(p.pos.x - p.prevPos.x)
      const dz = Math.abs(p.pos.z - p.prevPos.z)
      if (Number(propOf(s, 'age')) > 0 && (dx >= 0.003 || dz >= 0.003)) v.hurt('sweet_berry_bush', 1)
    }
    // v41：凋灵玫瑰：碰着就凋零 2 秒
    else if (n === 'minecraft:wither_rose' && v.difficulty !== 'peaceful') v.addEffect('wither', 0, 40)
    if (n === 'minecraft:lava') touchingFire = true
  }
  if (!touchingFire && v.fireTicks <= 0) v.fireTicks = -v.fireImmuneTicks
  // v20：淋着雨烧不起来（原版 applyEffectsFromBlocks 最后一段）
  if (v.fireTicks > 0 && inRain(p, world)) {
    p.noise?.doused(p)
    v.fireTicks = -v.fireImmuneTicks
  }
}

/**
 * 移动的消耗度（原版 ServerPlayer.checkMovementStatistics）：按这一 tick 走的厘米数（四舍五入）算。
 *   水里（游泳、眼睛在水下、泡在水里）：每米 0.01，三个方向都算
 *   地上疾跑：每米 0.1，只算水平方向；走路、潜行：0
 *   起跳：0.05，疾跑跳 0.2（原版 Player.jumpFromGround）
 */
function movementExhaustion(p: Player, v: Vitals): void {
  const dx = p.pos.x - p.prevPos.x
  const dy = p.pos.y - p.prevPos.y
  const dz = p.pos.z - p.prevPos.z
  if (dx !== 0 || dy !== 0 || dz !== 0) {
    if (p.eyeInWater || p.inWater) {
      const cm = Math.round(Math.fround(Math.sqrt(dx * dx + dy * dy + dz * dz) * 100))
      if (cm > 0) v.causeExhaustion(Math.fround(Math.fround(EXHAUSTION.swim * cm) * 0.01))
    } else if (p.onGround) {
      const cm = Math.round(Math.fround(Math.sqrt(dx * dx + dz * dz) * 100))
      const k = p.sprinting ? EXHAUSTION.sprint : p.pose === 'crouching' ? EXHAUSTION.crouch : EXHAUSTION.walk
      if (cm > 0 && k > 0) v.causeExhaustion(Math.fround(Math.fround(k * cm) * 0.01))
    }
  }
  if (p.jumped) v.causeExhaustion(p.sprinting ? EXHAUSTION.sprintJump : EXHAUSTION.jump)
}
