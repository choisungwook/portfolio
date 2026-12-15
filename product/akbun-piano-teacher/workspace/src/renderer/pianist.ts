import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Hand } from '../core/model.ts'

const { Vector3: V, MathUtils: { clamp, lerp } } = THREE
const FLOOR = -30.5
const UP = new V(0, 1, 0)
const material = (color: number, roughness = 0.72, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness })
const fabric = material(0x375579)
const trim = material(0x15263e)
const trousers = material(0x29344b)
const porcelain = material(0xf2ddbf, 0.46)
const leather = material(0x182035, 0.38)
const walnut = material(0x693e32, 0.56)
const metal = material(0x232e43, 0.36, 0.36)
const brass = material(0xeeb763, 0.31, 0.56)
const sphere = new THREE.SphereGeometry(1, 30, 20)

function part(parent: THREE.Object3D, shape: THREE.BufferGeometry, finish: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(shape, finish)
  mesh.position.set(x, y, z)
  mesh.castShadow = mesh.receiveShadow = true
  parent.add(mesh)
  return mesh
}

function oval(parent: THREE.Object3D, finish: THREE.Material, x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const mesh = part(parent, sphere, finish, x, y, z)
  mesh.scale.set(rx, ry, rz)
  return mesh
}

function box(parent: THREE.Object3D, finish: THREE.Material, x: number, y: number, z: number, width: number, height: number, depth: number, bevel = 0.14) {
  return part(parent, new RoundedBoxGeometry(width, height, depth, 4, bevel), finish, x, y, z)
}

function contour(parent: THREE.Object3D, finish: THREE.Material, profile: number[][], depth: number) {
  const curve = new THREE.SplineCurve(profile.map(([y, radius]) => new THREE.Vector2(radius, y)))
  const mesh = part(parent, new THREE.LatheGeometry(curve.getPoints(40), 32), finish)
  mesh.scale.z = depth
  return mesh
}

function limb(parent: THREE.Object3D, finish: THREE.Material, profile: number[][]) {
  const mesh = contour(parent, finish, profile, 1)
  return (a: THREE.Vector3, b: THREE.Vector3) => {
    const direction = b.clone().sub(a)
    mesh.position.copy(a)
    mesh.scale.y = direction.length()
    mesh.quaternion.setFromUnitVectors(UP, direction.normalize())
  }
}

export function elbowAt(shoulder: THREE.Vector3, wrist: THREE.Vector3, dir: number) {
  const axis = wrist.clone().sub(shoulder)
  const length = Math.max(0.01, axis.length())
  axis.normalize()
  const upper = 12.8
  const lower = 11.1
  const along = (upper * upper - lower * lower + length * length) / (2 * length)
  const bend = Math.sqrt(Math.max(0, upper * upper - along * along))
  const pole = new V(dir * 0.36, -1, 0.86)
  pole.addScaledVector(axis, -pole.dot(axis)).normalize()
  return shoulder.clone().addScaledVector(axis, along).addScaledVector(pole, bend)
}

function arm(parent: THREE.Group, dir: number) {
  const group = new THREE.Group()
  parent.add(group)
  const cap = oval(group, fabric, 0, 0, 0, 2.36, 2.45, 2.4)
  const joint = oval(group, fabric, 0, 0, 0, 1.83, 1.84, 1.84)
  const upper = limb(group, fabric, [[0, 2.36], [0.25, 2.32], [0.58, 2.09], [0.93, 1.87], [1, 1.81]])
  const sleeve = limb(group, fabric, [[0, 1.81], [0.23, 1.88], [0.71, 1.45], [0.94, 1.32], [1, 1.29]])
  const cuff = oval(group, trim, 0, 0, 0, 1.29, 1.17, 1.26)
  return (shoulder: THREE.Vector3, wrist: THREE.Vector3) => {
    const elbow = elbowAt(shoulder, wrist, dir)
    cap.position.copy(shoulder)
    joint.position.copy(elbow)
    cuff.position.copy(wrist).lerp(elbow, 0.08)
    upper(shoulder, elbow)
    sleeve(elbow, cuff.position)
    return group
  }
}

function buildBench(parent: THREE.Group) {
  box(parent, walnut, 0, -13.02, 26, 23.3, 1.8, 12.6, 0.43)
  box(parent, leather, 0, -11.35, 26, 24, 2.5, 13, 1.08)
  box(parent, brass, 0, -12.51, 26, 23.56, 0.13, 12.66, 0.06)
  for (const x of [-10, 10]) {
    for (const z of [21.45, 30.55]) {
      box(parent, walnut, x, -21.9, z, 1.68, 16.6, 1.68)
      box(parent, brass, x, -29.96, z, 1.75, 1.05, 1.75)
    }
  }
}

function buildConsole(parent: THREE.Group) {
  box(parent, metal, 0, -2.93, -2.28, 54, 2.84, 12.1, 0.35)
  box(parent, walnut, 0, -0.71, -6.7, 54, 3.12, 3.28, 0.24)
  for (const x of [-24.96, 24.96]) {
    box(parent, metal, x, -16.84, -2.6, 1.57, 25.98, 9.8, 0.27)
    box(parent, walnut, x, -29.9, -1.33, 2.06, 1.2, 14.2)
    box(parent, brass, x, -16.8, 2.31, 0.2, 24.8, 0.08)
  }
  box(parent, metal, 0, -14.2, -6.5, 49, 10.4, 0.98)
  box(parent, metal, 0, -28.63, -0.5, 49.2, 2.3, 3.55, 0.27)
  box(parent, leather, 0, -28.63, 1.09, 9.3, 2, 1.43, 0.52)
  const pedals = [-2.4, 0, 2.4].map((x) => {
    const hinge = new THREE.Group()
    hinge.position.set(x, -28.63, 1.7)
    parent.add(hinge)
    box(hinge, brass, 0, 0, 1.46, 0.72, 0.37, 3.3)
    box(hinge, brass, 0, 0, 2.96, 1.46, 0.55, 2.18, 0.26)
    return hinge
  })
  return pedals[2]
}

function leg(parent: THREE.Group, dir: number) {
  const hip = new V(dir * 3.72, -7.03, 25.18)
  const knee = new V(dir * 4.61, -8.06, 6.62)
  const heel = new V(dir > 0 ? 2.4 : -6.45, FLOOR + 0.32, dir > 0 ? 12.65 : 15.3)
  const thigh = limb(parent, trousers, [[0, 3.61], [0.3, 3.48], [0.77, 2.74], [1, 2.41]])
  const shin = limb(parent, trousers, [[0, 2.42], [0.33, 2.4], [0.85, 1.78], [1, 1.81]])
  thigh(hip, knee)
  oval(parent, trousers, knee.x, knee.y, knee.z, 2.42, 2.44, 2.45)
  const shoe = new THREE.Group()
  shoe.position.copy(heel)
  if (dir < 0) shoe.rotation.y = 0.19
  parent.add(shoe)
  const sole = new THREE.Shape()
  sole.moveTo(-1.49, 0)
  sole.bezierCurveTo(-1.38, 4, -3, 9, 0, 9)
  sole.bezierCurveTo(3, 9, 1.38, 4, 1.49, 0)
  sole.bezierCurveTo(1.5, -1.75, -1.5, -1.75, -1.49, 0)
  const outsole = part(shoe, new THREE.ExtrudeGeometry(sole, {
    depth: 0.35, bevelThickness: 0.13, bevelSize: 0.11, bevelSegments: 3,
  }), leather, 0, -0.17, 0)
  outsole.rotation.x = -Math.PI / 2
  oval(shoe, leather, 0, 0.75, -5.1, 1.88, 1.28, 4.13)
  oval(shoe, leather, 0, 1.42, -1.88, 1.73, 2.1, 3.19)
  const ankle = oval(parent, trim, 0, 0, 0, 1.53, 1.72, 1.53)
  return (pitch: number) => {
    shoe.rotation.x = pitch
    ankle.position.set(0, 3.24, -1.5).applyQuaternion(shoe.quaternion).add(heel)
    shin(knee, ankle.position)
  }
}

export class Pianist {
  readonly stage = new THREE.Group()
  readonly bench = new THREE.Group()
  readonly body = new THREE.Group()
  readonly arms = new THREE.Group()
  private torso = new THREE.Group()
  private head = new THREE.Group()
  private left = arm(this.arms, -1)
  private right = arm(this.arms, 1)
  private sustain = buildConsole(this.stage)
  private foot = leg(this.body, 1)
  private lean = 0
  private pressure = 0
  private rise = 0

  constructor() {
    this.stage.add(this.bench)
    buildBench(this.bench)
    const floor = part(this.stage, new THREE.CylinderGeometry(42, 42.2, 0.65, 96), material(0x33425a), 0, FLOOR - 0.33, 11)
    floor.castShadow = false
    leg(this.body, -1)(0)
    this.body.add(this.torso)
    this.torso.position.set(0, -7, 25.5)
    oval(this.body, trousers, 0, -6.9, 25.6, 7.48, 3.94, 5)
    const chest = contour(this.torso, fabric, [
      [-1.7, 0], [-0.7, 6.9], [1.55, 7.4], [5.6, 6.32], [11, 7.22],
      [16, 8.4], [19.3, 8.23], [21.07, 6.3], [22.12, 3.4], [22.2, 0],
    ], 0.68)
    chest.position.z = -0.24
    oval(this.torso, trim, 0, 21.94, 0, 3.61, 0.74, 3.38)
    part(this.torso, new THREE.CylinderGeometry(2.05, 2.37, 4.26, 32), porcelain, 0, 23, 0)
    this.torso.add(this.head)
    this.head.position.set(0, 24.28, 0)
    const skull = contour(this.head, porcelain, [
      [-1.27, 0], [-0.92, 1.52], [0.68, 2.8], [3.37, 3.5], [5.62, 3.29], [7.29, 2.34], [8.05, 0],
    ], 1.21)
    skull.position.z = -0.9
  }

  pose(palms: Record<Hand, THREE.Group>, active: Hand[], pedal: number, elapsed: number) {
    const ease = (ms: number) => 1 - Math.exp(-elapsed / ms)
    const center = active.reduce((total, name) => total + palms[name].position.x, 0) / Math.max(1, active.length)
    this.lean += (clamp(center * 0.36, -8.3, 8.3) - this.lean) * ease(185)
    this.pressure += (pedal - this.pressure) * ease(24)
    this.sustain.rotation.x = -0.11 + 0.32 * this.pressure
    const pedalTop = new V(0, 0.275, 3).applyQuaternion(this.sustain.quaternion).add(this.sustain.position)
    this.foot(Math.atan2(pedalTop.y - FLOOR, 12.65 - pedalTop.z))

    this.rise += ((palms.R.position.y + palms.L.position.y) * 0.5 - 2 - this.rise) * ease(94)
    this.torso.rotation.set(-0.13 - Math.abs(this.lean) * 0.012 + this.rise * 0.028, -this.lean * 0.025, -this.lean / 22)
    this.head.rotation.set(-0.3 - this.rise * 0.04, -this.lean * 0.047, this.lean * 0.014)
    const place = (palm: THREE.Group, dir: number) => {
      const wrist = new V(0, -0.49, 4.55).applyQuaternion(palm.quaternion).add(palm.position)
      const shoulder = new V(dir * 7.42, 19.05 + (wrist.y - 1.5) * 0.34, -0.08 + (wrist.z - 8.5) * 0.22)
        .applyQuaternion(this.torso.quaternion).add(this.torso.position)
      return dir === 1 ? this.right(shoulder, wrist) : this.left(shoulder, wrist)
    }
    place(palms.R, 1).visible = palms.R.visible
    place(palms.L, -1).visible = palms.L.visible
  }
}
