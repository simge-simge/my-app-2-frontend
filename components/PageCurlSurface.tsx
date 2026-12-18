import { GLView, type ExpoWebGLRenderingContext } from "expo-gl"
import { useCallback, useEffect, useState } from "react"
import { StyleSheet } from "react-native"
import { captureRef, releaseCapture } from "react-native-view-shot"

import { CURL_MARGIN } from "@/utils/pageCurl"
import { createPageCurlRenderer } from "@/utils/pageCurlRenderer"

import { usePageCurlSurface, type PageCurlSurfaceProps } from "./pageCurlSurfaceState"

export default function PageCurlSurface(props: PageCurlSurfaceProps) {
  const { size, source, pageKey, textureKey } = props
  const [surface, setSurface] = useState<{
    gl: ExpoWebGLRenderingContext
    renderer: ReturnType<typeof createPageCurlRenderer>
  } | null>(null)
  const { setUploaded } = usePageCurlSurface(props, surface?.renderer ?? null)

  const initialize = useCallback((gl: ExpoWebGLRenderingContext) => {
    try {
      setSurface({ gl, renderer: createPageCurlRenderer(gl, () => gl.endFrameEXP()) })
    } catch {
      setSurface(null)
    }
  }, [])

  useEffect(() => () => { surface?.renderer.dispose() }, [surface])

  useEffect(() => {
    const view = source.current
    if (!surface || !view) return
    const { gl, renderer } = surface
    let cancelled = false
    let uri: string | undefined
    const snapshot = async () => {
      try {
        uri = await captureRef(view, { format: "png", result: "tmpfile" })
        if (cancelled) {
          releaseCapture(uri)
          return
        }
        const localUri = uri
        const uploaded = renderer.uploadTexture(() => {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, { localUri } as unknown as TexImageSource)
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
      if (uri) releaseCapture(uri)
    }
  }, [pageKey, setUploaded, size, source, surface, textureKey])

  return <GLView style={styles.gl} onContextCreate={initialize} />
}

const styles = StyleSheet.create({
  gl: { position: "absolute", left: -CURL_MARGIN.x, right: -CURL_MARGIN.x, top: -CURL_MARGIN.y, bottom: -CURL_MARGIN.y },
})
