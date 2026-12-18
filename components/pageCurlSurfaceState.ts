import { useLayoutEffect, useRef, useState, type RefObject } from "react"
import { useColorScheme, type View } from "react-native"

import type { PageCurlController, PageSize } from "@/utils/pageCurl"
import type { createPageCurlRenderer } from "@/utils/pageCurlRenderer"

export type PageCurlSurfaceProps = {
  source: RefObject<View | null>
  controller: PageCurlController
  size: PageSize
  pageKey: string
  textureKey: string
  onActive: (active: boolean) => void
}

type Renderer = ReturnType<typeof createPageCurlRenderer>

export function usePageCurlSurface({ controller, onActive, size, pageKey }: PageCurlSurfaceProps, renderer: Renderer | null) {
  const [uploaded, setUploaded] = useState<{ renderer: Renderer; pageKey: string; size: PageSize } | null>(null)
  const ready = uploaded?.renderer === renderer && uploaded?.pageKey === pageKey && uploaded?.size === size
  const dark = useColorScheme() === "dark"
  const darkRef = useRef(dark)
  useLayoutEffect(() => { darkRef.current = dark }, [dark])

  useLayoutEffect(() => {
    if (!ready || !renderer) return
    let frame: number | null = null
    let active = false
    const flat = { grabX: size.width / 2, grabY: size.height / 2, dx: 0, dy: 0, direction: 1 as const }
    const draw = () => {
      frame = null
      const pose = controller.getPose()
      const curling = Boolean(pose && (active || Math.hypot(pose.dx, pose.dy) > 0.6))
      // Prepare an opaque front before the first drag and leave it in place when the drag ends.
      renderer.draw(size, curling && pose ? pose : flat, darkRef.current)
      if (curling !== active) {
        active = curling
        onActive(active)
      }
    }
    const requestDraw = () => {
      if (frame === null) frame = requestAnimationFrame(draw)
    }
    const unsubscribe = controller.subscribe(requestDraw)
    requestDraw()
    return () => {
      unsubscribe()
      if (frame !== null) cancelAnimationFrame(frame)
      if (active) onActive(false)
    }
  }, [controller, onActive, ready, renderer, size])

  return { ready, setUploaded }
}
