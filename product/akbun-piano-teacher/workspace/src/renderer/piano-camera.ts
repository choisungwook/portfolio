import { MathUtils, OrthographicCamera, Vector3 } from 'three'
import { fullRange, type KeyRange } from './key-layout.ts'

const { clamp, degToRad } = MathUtils

export class PianoCamera {
  readonly camera = new OrthographicCamera(-27, 27, 7, -7, 1, 120)
  mode: 'upper' | 'keys' | 'body' | 'pedals' = 'keys'
  yaw = 0
  tilt = 0
  zoom = 1
  aspect = 1
  range = fullRange

  get elevation(): number {
    const home = { body: 12, upper: 10, pedals: 15, keys: this.range.end - this.range.start < fullRange.end ? 48 : 58 }[this.mode]
    return clamp(home + this.tilt, 6, 88)
  }

  rotate(horizontal: number, vertical: number): void {
    this.yaw = MathUtils.euclideanModulo(this.yaw + horizontal + 180, 360) - 180
    this.tilt += clamp(this.elevation + vertical, 6, 88) - this.elevation
  }

  side(direction: -1 | 1): void {
    this.reset()
    this.rotate(direction * 77, 14 - this.elevation)
  }

  pianist(): void {
    this.reset()
    this.mode = 'body'
    this.yaw = 64
  }

  upper(): void {
    this.reset()
    this.mode = 'upper'
    this.yaw = 103
  }

  pedals(): void {
    this.reset()
    this.mode = 'pedals'
    this.yaw = 60
  }

  reset(): void {
    this.mode = 'keys'
    this.yaw = this.tilt = 0
    this.zoom = 1
  }

  frame(hands: number[]): void {
    if (this.mode === 'body') {
      const half = Math.max(35, 39 / this.aspect) / this.zoom
      this.look(new Vector3(0, -3.3, 11), half, 70)
      return
    }
    if (this.mode === 'upper') {
      this.look(new Vector3(0, 8.4, 12), Math.max(17, 21 / this.aspect) / this.zoom, 55)
      return
    }
    if (this.mode === 'pedals') {
      this.look(new Vector3(1, -27.3, 6.6), Math.max(7.4, 11 / this.aspect) / this.zoom, 36)
      return
    }
    const { start, end } = this.range
    const fit = end - start < fullRange.end
    const width = Math.max((end - start) / 2 + 1.3, (fit ? 4.05 : 4.85) * this.aspect)
    const margin = Math.max(0, 27.3 - width)
    const homeX = clamp((start + end - fullRange.end) / 2, -margin, margin)
    const homeZ = Math.min(1.25, width / this.aspect - (fit ? 4 : 4.6))
    const side = MathUtils.smoothstep(Math.min(Math.abs(this.yaw), 180 - Math.abs(this.yaw)), 0, 76)
    const focus = Math.max(side, MathUtils.smoothstep(this.zoom, 1, 1.7), MathUtils.smoothstep(-this.tilt, 0, 35))
    const average = hands.reduce((sum, x) => sum + x, 0) / (hands.length || 1)
    const closest = this.yaw > 0 ? Math.max(...hands) : Math.min(...hands)
    const follow = side * MathUtils.smoothstep(this.zoom, 1, 1.45)
    const handsX = hands.length ? MathUtils.lerp(average, closest, follow) : homeX
    const target = new Vector3(homeX, 0, homeZ).lerp(new Vector3(handsX, 1.08, 2.45 - follow * 0.5), focus)
    const halfWidth = MathUtils.lerp(width, Math.max(7.8, this.aspect * 3.9), side) / this.zoom
    this.look(target, halfWidth / this.aspect, 50)
  }

  private look(target: Vector3, halfHeight: number, distance: number): void {
    const yaw = degToRad(this.yaw)
    const elevation = degToRad(this.elevation)
    const halfWidth = halfHeight * this.aspect
    const camera = this.camera
    camera.position.set(Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), Math.cos(yaw) * Math.cos(elevation))
    camera.position.multiplyScalar(distance).add(target)
    camera.lookAt(target)
    Object.assign(camera, { left: -halfWidth, right: halfWidth, top: halfHeight, bottom: -halfHeight })
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
}

export function wireCamera(container: HTMLElement, view: PianoCamera, redraw: () => void): () => void {
  const canvas = container.querySelector('canvas')!
  const angles = container.querySelector('output')!
  const update = () => {
    container.dataset.cameraMode = view.mode
    for (const button of container.querySelectorAll<HTMLButtonElement>('[data-camera-mode-choice]')) {
      button.setAttribute('aria-pressed', String(button.dataset.camera === view.mode))
    }
    angles.textContent = Math.round(view.yaw) + '° / ' + Math.round(view.elevation) + '°'
    redraw()
  }
  const zoom = (factor: number) => { view.zoom = clamp(view.zoom * factor, 0.75, 3) }
  const actions: Record<string, () => void> = {
    body: () => view.pianist(),
    upper: () => view.upper(),
    pedals: () => view.pedals(),
    keys: () => view.reset(),
    left: () => view.side(-1),
    right: () => view.side(1),
    closer: () => zoom(1.2),
    farther: () => zoom(1 / 1.2),
    reset: () => view.reset(),
  }
  for (const button of container.querySelectorAll<HTMLButtonElement>('[data-camera]')) {
    button.addEventListener('click', () => {
      actions[button.dataset.camera!]()
      update()
    })
  }
  let drag: { id: number; x: number; y: number } | undefined
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', 'Drag or use arrows to rotate. Scroll to zoom. Home returns to the keyboard and resets zoom.')
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || drag) return
    event.preventDefault()
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(event.pointerId)
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY }
  })
  const stopDrag = (event: PointerEvent) => {
    if (event.pointerId === drag?.id) drag = undefined
  }
  canvas.addEventListener('pointercancel', stopDrag)
  canvas.addEventListener('lostpointercapture', stopDrag)
  const move = (event: PointerEvent) => {
    if (!drag || drag.id !== event.pointerId) return
    if (drag.x === event.clientX && drag.y === event.clientY) return
    const sensitivity = 360 / clamp(canvas.clientWidth * 0.8, 540, 1000)
    view.rotate((drag.x - event.clientX) * sensitivity, (event.clientY - drag.y) * 0.34)
    drag.x = event.clientX
    drag.y = event.clientY
    update()
  }
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', (event) => {
    move(event)
    stopDrag(event)
  })
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault()
    zoom(Math.exp(-event.deltaY * 0.002))
    update()
  }, { passive: false })
  canvas.addEventListener('dblclick', () => {
    view.reset()
    update()
  })
  canvas.addEventListener('keydown', (event) => {
    const turns: Record<string, [number, number]> = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }
    if (event.key === 'Home') view.reset()
    else if (turns[event.key]) view.rotate(...turns[event.key])
    else return
    event.preventDefault()
    event.stopPropagation()
    update()
  })
  return update
}
