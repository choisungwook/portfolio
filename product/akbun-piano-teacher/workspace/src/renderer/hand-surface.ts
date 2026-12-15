import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Vector3 } from 'three'

type Face = number[]
type Edge = { a: number; b: number; centers: number[] }

// Catmull-Clark connectivity stays fixed as the joints move. Only the control points change.
function subdivide(points: Vector3[], faces: Face[]) {
  const centers = faces.map(() => new Vector3())
  const edges: Edge[] = []
  const ids = new Map<number, number>()
  const around = points.map(() => ({ neighbors: [] as number[], faces: [] as number[] }))
  const split: Face[] = []
  const edgeStart = points.length + faces.length
  faces.forEach((face, f) => {
    const border = face.map((a, i) => {
      const b = face[(i + 1) % face.length]
      around[a].faces.push(f)
      const key = Math.min(a, b) * points.length + Math.max(a, b)
      if (!ids.has(key)) {
        ids.set(key, edges.length)
        edges.push({ a, b, centers: [] })
        around[a].neighbors.push(b)
        around[b].neighbors.push(a)
      }
      const id = ids.get(key)!
      edges[id].centers.push(f)
      return edgeStart + id
    })
    face.forEach((a, i) => {
      split.push([a, border[i], points.length + f, border[(i + face.length - 1) % face.length]])
    })
  })
  const corners = points.map(() => new Vector3())
  const midpoints = edges.map(() => new Vector3())
  const update = () => {
    faces.forEach((face, i) => {
      const p = centers[i].setScalar(0)
      for (const index of face) p.add(points[index])
      p.divideScalar(face.length)
    })
    edges.forEach(({ a, b, centers: adjacent }, i) => {
      const p = midpoints[i].addVectors(points[a], points[b])
      for (const f of adjacent) p.add(centers[f])
      p.divideScalar(2 + adjacent.length)
    })
    around.forEach(({ neighbors, faces }, i) => {
      const p = corners[i].copy(points[i])
      const n = neighbors.length
      if (!n || n !== faces.length) return
      p.multiplyScalar(n * (n - 2))
      for (const j of neighbors) p.add(points[j])
      for (const f of faces) p.add(centers[f])
      p.divideScalar(n * n)
    })
  }
  return { points: [...corners, ...centers, ...midpoints], faces: split, update }
}

export function handSurface(points: Vector3[], faces: Face[]) {
  const first = subdivide(points, faces)
  const second = subdivide(first.points, first.faces)
  const geometry = new BufferGeometry()
  const vertices = new BufferAttribute(new Float32Array(second.points.length * 3), 3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', vertices)
  geometry.setIndex(second.faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]))
  const update = () => {
    first.update()
    second.update()
    second.points.forEach(({ x, y, z }, i) => {
      vertices.setXYZ(i, x, y, z)
    })
    vertices.needsUpdate = true
    geometry.computeVertexNormals()
  }
  return { geometry, update }
}
