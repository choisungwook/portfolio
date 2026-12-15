import * as THREE from 'three'
import { handSurface } from './hand-surface.ts'
import { knuckles, radii } from './finger.ts'

const UP = new THREE.Vector3(0, 1, 0)
const sections = [
  // distance to knuckles, center height, half width, thickness radius
  [4.59, -0.49, 1.17, 0.68],
  [4.1, -0.49, 1.26, 0.78],
  [3.08, -0.4, 1.27, 0.72],
  [1.98, -0.22, 1.52, 0.72],
  [0.96, -0.07, 1.65, 0.61],
  [0.4, -0.03, 1.66, 0.54],
]

function palmSection([z, y, width, height]: number[]) {
  const points = [new THREE.Vector3(-width, y - 0.35 * Math.max(0, 1 - z / 3), z)]
  for (let j = 0; j <= 8; j++) {
    const x = (j - 4) * 0.234
    const arch = Math.sqrt(1 - 0.86 * x * x)
    const slope = Math.max(0, 1 - z / 2)
    const offset = slope * Math.max(0, x) ** 2
    const underside = height * arch + Math.abs(x) * 0.1 + slope * (0.46 * x * x - 0.12)
    points.push(new THREE.Vector3(x * width, y - underside - offset * 0.24, z + offset * 0.39))
  }
  points.push(new THREE.Vector3(width, y - 0.55 * Math.max(0, 1 - z / 2), z + 0.35 * Math.max(0, 1 - z / 2)))
  for (let j = 9; j >= 1; j--) {
    const { x, z: depth } = points[j]
    const arch = Math.sqrt(1 - 0.8 * (x / width) ** 2)
    const ridge = j % 2 === 0 ? 0.065 : -0.035
    points.push(new THREE.Vector3(x, y + height * arch + (ridge - (depth - z) * 0.66 - 0.16 * (x / width) ** 2) * Math.max(0, 1 - z / 4), depth))
  }
  return points
}

function ring(points: THREE.Vector3[], center: THREE.Vector3, direction: THREE.Vector3, radius: number, side = direction.clone().cross(UP).normalize()) {
  const right = side.clone().addScaledVector(direction, -side.dot(direction)).normalize()
  const top = new THREE.Vector3().crossVectors(right, direction)
  points.forEach((point, j) => {
    const angle = j * Math.PI / 4
    point.copy(center).addScaledVector(right, -Math.cos(angle) * radius)
      .addScaledVector(top, -Math.sin(angle) * radius * 0.97)
  })
}

function shapeFinger(path: THREE.Vector3[], rings: THREE.Vector3[][], index: number, nail: THREE.Mesh) {
  const r = radii[index]
  const axes = path.slice(1).map((point, j) => point.clone().sub(path[j]).normalize())
  const end = axes.at(-1)!
  const tip = path.at(-1)!
  const side = tip.clone().sub(path[0]).cross(UP).normalize()
  let k = 0
  const add = (p: THREE.Vector3, dir: THREE.Vector3, scale: number) => ring(rings[k++], p, dir, r * scale, side)
  add(path[0].clone().lerp(path[1], 0.31), axes[0], 1.17)
  for (let j = 1; j < path.length - 1; j++) {
    const joint = path[j]
    const incoming = axes[j - 1]
    const outgoing = axes[j]
    const width = j === 1 ? 1.07 : 0.96
    add(joint.clone().addScaledVector(incoming, -r * 0.94), incoming, width)
    add(joint, incoming.clone().add(outgoing).normalize(), width + 0.11)
    add(joint.clone().addScaledVector(outgoing, r * 0.94), outgoing, width - 0.05)
  }
  add(tip, end, 0.97)
  add(tip.clone().addScaledVector(end, r * 0.64), end, 0.75)
  add(tip.clone().addScaledVector(end, r * 0.93), end, 0.39)
  const right = side.addScaledVector(end, -side.dot(end)).normalize()
  if (index === 0) right.applyAxisAngle(end, -1.18)
  const top = new THREE.Vector3().crossVectors(right, end)
  nail.position.copy(tip).addScaledVector(end, -r * 0.36).addScaledVector(top, r * 0.735)
  nail.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, top, end.clone().negate()))
}

export function buildSkin() {
  const points: THREE.Vector3[] = []
  const faces: number[][] = []
  const register = (row: THREE.Vector3[]) => row.map((p) => points.push(p) - 1)
  const connect = (a: number[], b: number[], start = 0, end = a.length) => {
    for (let j = start; j < end; j++) {
      const next = (j + 1) % a.length
      faces.push([a[j], b[j], b[next], a[next]])
    }
  }
  const palm = sections.map((s) => register(palmSection(s)))
  for (let i = 1; i < palm.length; i++) {
    if (i === 3 || i === 4) connect(palm[i - 1], palm[i], 1, 19)
    else connect(palm[i - 1], palm[i])
  }

  // The thumb emerges from the side of the palm. Adjacent fingers share their web.
  const roots = [[palm[2][0], palm[2][1], palm[3][1], palm[4][1], palm[4][0], palm[4][19], palm[3][19], palm[2][19]]]
  const row = palmSection([0, 0, 1.62, 0.5])
  const base = knuckles(0)
  const seams = register(Array.from({ length: 5 }, (_, i) => {
    const p = base[Math.min(4, i + 1)].clone()
    p.x = (i - 2) * 0.765
    p.y = [-0.33, -0.11, -0.06, -0.29, -0.59][i]
    p.z -= 0.21
    return p
  }))
  for (let i = 0; i < 4; i++) {
    const joint = base[i + 1]
    const j = 2 * i + 2
    row[j].set(joint.x, joint.y - 0.43, joint.z - 0.22)
    row[20 - j].set(joint.x, joint.y + 0.5, joint.z)
    row[j - 1].copy(points[seams[i]]).y -= 0.34
    row[21 - j].copy(points[seams[i]]).y += 0.29
  }
  row[9].copy(points[seams[4]]).y -= 0.29
  row[11].copy(points[seams[4]]).y += 0.25
  const edge = register(row)
  edge[0] = seams[0]
  edge[10] = seams[4]
  connect(palm.at(-1)!, edge)
  for (let i = 0; i < 4; i++) {
    const j = 2 * i + 2
    roots.push([seams[i], edge[j - 1], edge[j], edge[j + 1], seams[i + 1], edge[19 - j], edge[20 - j], edge[21 - j]])
  }
  const nail = new THREE.MeshStandardMaterial({ color: '#efb6a4', roughness: 0.47 })
  const nails = radii.map((r) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), nail)
    mesh.scale.set(r * 0.64, r * 0.16, r * 0.75)
    return mesh
  })
  const digits = roots.map((root, i) => {
    let last = root
    const rings = Array.from({ length: i === 0 ? 8 : 10 }, () => {
      const row = Array.from({ length: 8 }, () => new THREE.Vector3())
      const ids = register(row)
      connect(last, ids)
      last = ids
      return row
    })
    faces.push(last.slice().reverse())
    return rings
  })
  const surface = handSurface(points, faces)
  const mesh = new THREE.Mesh(surface.geometry, new THREE.MeshStandardMaterial({ color: '#e2a285', roughness: 0.75 }))
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  const pose = (paths: THREE.Vector3[][]) => {
    const thumb = paths[0]
    ring(digits[0][0], thumb[0], thumb[1].clone().sub(thumb[0]).normalize(), radii[0] * 1.45)
    paths.forEach((path, i) => {
      shapeFinger(path, i ? digits[i] : digits[i].slice(1), i, nails[i])
    })
    surface.update()
  }
  return { mesh, nails, pose }
}
