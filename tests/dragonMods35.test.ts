import assert from 'node:assert/strict'
import test from 'node:test'
import { setMods } from '../src/mod/content'

/** v35：mod 的方块和末影龙：挖不动的，龙也撞不碎。方块表在模块加载时建好，所以要先 setMods，单独一个文件 */
const plain = { rows: Array<string>(16).fill('a'.repeat(16)), palette: { a: '#808080' } }
const manifest = {
  id: 'walls',
  name: 'walls',
  version: '1',
  textures: { 'walls:a': plain },
  blocks: [
    { id: 'walls:steel', textures: 'walls:a', hardness: -1 },
    { id: 'walls:brick', textures: 'walls:a', hardness: 50 }
  ]
}
setMods([{ manifest, files: {} } as never])
const { parseState } = await import('../src/terrain/blocks')
const { Dragon } = await import('../src/entity/dragon/dragon')
const { AABB } = await import('../src/control/physics')

test('mod 里挖不动的方块，龙撞不碎；挖得动的再硬也碎', () => {
  for (const [name, holds] of [['walls:steel', true], ['walls:brick', false]] as const) {
    let s = parseState(name)!
    assert.ok(s)
    const stuck = new Dragon(0, 0, 0).crash({ block: () => s, smash: () => ((s = 0), true), griefing: true } as never, new AABB(0.2, 0.2, 0.2, 0.8, 0.8, 0.8))
    assert.deepEqual([stuck, s === 0], [holds, !holds], name)
  }
})
