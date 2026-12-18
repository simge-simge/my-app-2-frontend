export type PageSize = { width: number; height: number }
export type PageCurlPose = { grabX: number; grabY: number; dx: number; dy: number; direction: -1 | 1 }

export const CURL_MARGIN = { x: 24, y: 36 }

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))

function smoothstep(value: number) {
  const t = clamp(value, 0, 1)
  return t * t * (3 - 2 * t)
}

export function createPageFold({ width, height }: PageSize, pose: PageCurlPose) {
  const { grabX, grabY, dx, dy, direction } = pose
  const size = Math.min(width, height)
  const pullLength = Math.hypot(dx, dy)
  const corner = clamp(2 * grabY / height - 1, -1, 1)
  const headingX = pullLength > 0 ? -dx / pullLength : -direction
  const headingY = pullLength > 0 ? -dy / pullLength : 0
  const axisX = 0.69 * headingX - 0.31 * direction
  const cornerWeight = 1 - smoothstep((Math.abs(dx) / width - 0.9) / 1.1)
  const axisY = 0.69 * headingY + 0.31 * corner * cornerWeight
  const axisLength = Math.hypot(axisX, axisY)
  const nx = axisX / axisLength
  const ny = axisY / axisLength
  const pull = Math.max(0, -dx * nx - dy * ny)
  const shear = -dx * ny + dy * nx
  const radius = size * (0.034 + 0.083 * (1 - Math.exp(-pull / (size * 0.23))))
  const curve = (0.07 + 0.15 * Math.abs(corner)) * smoothstep(pull / (size * 0.18))

  // Find the length of paper in the roll that puts the grabbed point on the finger.
  let low = 0
  let high = pull + Math.PI * radius
  for (let step = 0; pull > 0 && step < 18; step++) {
    const distance = (low + high) / 2
    const bend = Math.min(distance / radius, Math.PI)
    const projected = radius * Math.sin(bend) - Math.max(0, distance - Math.PI * radius)
    if (distance - projected < pull) low = distance
    else high = distance
  }

  return {
    grabX, grabY, nx, ny, shear, radius, corner, curve, size, pull,
    spread: smoothstep(pull / (size * 0.23)),
    length: pull > 0 ? (low + high) / 2 : 0,
    focusX: grabX + dx,
    focusY: grabY + dy,
    camera: Math.max(width, height) * 2.6,
  }
}

type PageFold = ReturnType<typeof createPageFold>

export function deformPageVertex(x: number, y: number, fold: PageFold) {
  const { grabX, grabY, nx, ny, shear, radius, corner, curve, size, length, pull, spread } = fold
  if (pull === 0) return { x, y, z: 0 }

  const along = -(x - grabX) * ny + (y - grabY) * nx
  const distance = (x - grabX) * nx + (y - grabY) * ny + length - curve * along * along / (size + Math.abs(along))
  if (distance <= 0) return { x, y, z: 0 }

  // Taper the roll along its axis. Each row cuts a different arc through the paper.
  const localRadius = radius * (1 + 0.3 * Math.tanh(along / size) * (corner + 0.6 * ny))
  // An interior grab takes up slack before the far edge rolls over.
  const beyondGrab = Math.max(0, distance - length)
  const blendLength = Math.min(size * 0.025, pull * 0.3)
  const rolledLength = distance - (1 - spread) * beyondGrab ** 2 / (beyondGrab + blendLength)
  const angle = Math.min(rolledLength / localRadius, Math.PI)
  const contracted = localRadius * Math.sin(angle) - Math.max(0, rolledLength - Math.PI * localRadius)
  const lift = localRadius * (1 - Math.cos(angle))
  const slide = contracted - rolledLength
  const alongMotion = shear * smoothstep(distance / Math.max(length, 0.001))
  return {
    x: x + nx * slide - ny * alongMotion,
    y: y + ny * slide + nx * alongMotion,
    z: lift,
  }
}

export function interpolatePageCurl(from: PageCurlPose, to: PageCurlPose, t: number, vx: number, vy: number, duration: number) {
  const t2 = t * t
  const ease = t2 * (3 - 2 * t)
  const momentum = t * (1 - t) * (1 - t) * duration
  return {
    ...from,
    dx: from.dx + (to.dx - from.dx) * ease + clamp(vx, -1.6, 1.6) * momentum,
    dy: from.dy + (to.dy - from.dy) * ease + clamp(vy, -1.6, 1.6) * momentum,
  }
}

export function createPageCurlController() {
  let pose: PageCurlPose | null = null
  const listeners = new Set<() => void>()
  return {
    getPose: () => pose,
    setPose: (next: PageCurlPose | null) => {
      pose = next
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export type PageCurlController = ReturnType<typeof createPageCurlController>
