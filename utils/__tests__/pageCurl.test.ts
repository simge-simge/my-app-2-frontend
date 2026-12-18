import { createPageFold, deformPageVertex, interpolatePageCurl, type PageCurlPose } from "../pageCurl"

const page = { width: 354, height: 560 }

function foldFor(grabY: number, dy: number) {
  return createPageFold(page, { grabX: 344, grabY, dx: -85, dy, direction: -1 })
}

it("lifts the bottom-right corner and holds the top in place", () => {
  const fold = foldFor(550, -45)
  expect(deformPageVertex(344, 10, fold)).toEqual({ x: 344, y: 10, z: 0 })
  const grabbed = deformPageVertex(344, 550, fold)
  expect(grabbed.x).toBeCloseTo(259, 2)
  expect(grabbed.y).toBeCloseTo(505, 2)
  expect(grabbed.z).toBeGreaterThan(20)
})

it("lifts the top-right corner and holds the bottom in place", () => {
  const fold = foldFor(10, 45)
  expect(deformPageVertex(344, 550, fold)).toEqual({ x: 344, y: 550, z: 0 })
  const grabbed = deformPageVertex(344, 10, fold)
  expect(grabbed.x).toBeCloseTo(259, 2)
  expect(grabbed.y).toBeCloseTo(55, 2)
  expect(grabbed.z).toBeGreaterThan(20)
})

it("changes fold orientation and curvature when only the finger Y changes", () => {
  const centered = foldFor(280, 0)
  const lifted = foldFor(280, -50)
  expect(centered.ny).toBe(0)
  expect(lifted.ny).toBeGreaterThan(0.25)
  const top = deformPageVertex(320, 135, lifted)
  const bottom = deformPageVertex(320, 425, lifted)
  expect(bottom.z - top.z).toBeGreaterThan(20)
  expect(bottom.y).not.toBeCloseTo(425, 0)
})

it("keeps the far edge near rest as an interior drag begins", () => {
  const fold = createPageFold(page, { grabX: 177, grabY: 280, dx: -0.2, dy: 0, direction: -1 })
  const farEdge = deformPageVertex(354, 280, fold)
  expect(farEdge.x).toBeGreaterThan(353.5)
  expect(farEdge.z).toBeLessThan(2)
})

it("keeps the fold continuous when a curved path crosses the starting X", () => {
  const pose: PageCurlPose = { grabX: 344, grabY: 550, dx: -1, dy: -55, direction: -1 }
  const before = deformPageVertex(340, 525, createPageFold(page, pose))
  const after = deformPageVertex(340, 525, createPageFold(page, { ...pose, dx: 1 }))
  expect(Math.hypot(before.x - after.x, before.y - after.y, before.z - after.z)).toBeLessThan(6)
})

it("settles at the flat resting geometry with release momentum", () => {
  const from: PageCurlPose = { grabX: 344, grabY: 550, dx: -85, dy: -45, direction: -1 }
  const to = { ...from, dx: 0, dy: 0 }
  const moving = interpolatePageCurl(from, to, 0.1, -0.4, -0.2, 310)
  expect(moving.dx).toBeLessThan(from.dx)
  const end = createPageFold(page, interpolatePageCurl(from, to, 1, -0.4, -0.2, 310))
  expect(deformPageVertex(344, 550, end)).toEqual({ x: 344, y: 550, z: 0 })
})
