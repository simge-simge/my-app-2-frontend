import { useEffect, useRef, useState } from "react"

import { CURL_MARGIN } from "@/utils/pageCurl"
import { createPageCurlRenderer } from "@/utils/pageCurlRenderer"

import { usePageCurlSurface, type PageCurlSurfaceProps } from "./pageCurlSurfaceState"

export default function PageCurlSurface(props: PageCurlSurfaceProps) {
  const { source, size, pageKey, textureKey } = props
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const [renderer, setRenderer] = useState<ReturnType<typeof createPageCurlRenderer> | null>(null)
  const { ready, setUploaded } = usePageCurlSurface(props, renderer)
  const width = size.width + CURL_MARGIN.x * 2
  const height = size.height + CURL_MARGIN.y * 2
  const density = typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio, 2)

  useEffect(() => {
    const target = canvas.current
    // React may reveal the preview in a later frame than the first mesh draw.
    const gl = target?.getContext("webgl", { alpha: true, antialias: true, depth: true, preserveDrawingBuffer: true })
    if (!gl || !target) return

    let surface: ReturnType<typeof createPageCurlRenderer> | null = null
    const initialize = () => {
      try {
        surface = createPageCurlRenderer(gl)
        setRenderer(surface)
      } catch {
        setRenderer(null)
      }
    }
    const lost = (event: Event) => {
      event.preventDefault()
      setRenderer(null)
    }
    initialize()
    target.addEventListener("webglcontextlost", lost)
    target.addEventListener("webglcontextrestored", initialize)
    return () => {
      target.removeEventListener("webglcontextlost", lost)
      target.removeEventListener("webglcontextrestored", initialize)
      surface?.dispose()
    }
  }, [])

  useEffect(() => {
    const element = source.current as unknown as HTMLElement | null
    const gl = canvas.current?.getContext("webgl")
    if (!renderer || !element || !gl) return
    let cancelled = false
    const snapshot = async () => {
      try {
        const { default: html2canvas } = await import("html2canvas")
        if (cancelled) return
        const print = await html2canvas(element, {
          backgroundColor: null,
          width: size.width,
          height: size.height,
          logging: false,
          scale: density,
          useCORS: true,
          ignoreElements: (candidate) => candidate.hasAttribute("data-texture-ready"),
          onclone: (_document, clonedPage) => {
            const printStyle = {
              width: `${size.width}px`,
              height: `${size.height}px`,
              flex: "none",
              boxSizing: "border-box",
            }
            Object.assign(clonedPage.style, printStyle)
            // The separate capture document can otherwise recalculate the flex height.
            if (clonedPage.parentElement) {
              Object.assign(clonedPage.parentElement.style, printStyle, { opacity: "1" })
            }
          },
        })
        if (cancelled) return
        const uploaded = renderer.uploadTexture(() => {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, print)
        })
        if (uploaded) setUploaded({ renderer, size, pageKey })
      } catch {
        // The live card remains available if a snapshot or GPU upload fails.
      }
    }
    const frame = requestAnimationFrame(() => { void snapshot() })
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
    }
  }, [density, pageKey, renderer, setUploaded, size, source, textureKey])

  return (
    <canvas
      ref={canvas}
      width={Math.ceil(width * density)}
      height={Math.ceil(height * density)}
      data-texture-ready={ready}
      style={{ position: "absolute", left: -CURL_MARGIN.x, top: -CURL_MARGIN.y, width, height, pointerEvents: "none" }}
    />
  )
}
