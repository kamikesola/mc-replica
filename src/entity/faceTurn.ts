import * as THREE from 'three'
import type { Dir } from '../terrain/placement'

/** 原版 Direction.getRotation：原来朝上的转到朝 d */
export const TURN: THREE.Quaternion[] = (
  [[Math.PI, 0, 0], [0, 0, 0], [Math.PI / 2, 0, Math.PI], [Math.PI / 2, 0, 0], [Math.PI / 2, 0, Math.PI / 2], [Math.PI / 2, 0, -Math.PI / 2]] as const
).map(([x, y, z]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ')))

/** 脚底在 position 的东西，绕自己那一格的正中间转成“贴着 face”（原版 ShulkerRenderer.setupRotations） */
export function faceTurn(o: THREE.Object3D, face: Dir): void {
  const q = TURN[face ^ 1]
  o.quaternion.copy(q)
  const up = new THREE.Vector3(0, 0.5, 0)
  o.position.add(up).sub(up.clone().applyQuaternion(q))
}
