import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native"

import { palette, radii } from "@/constants/theme"
import type { PageCurlController, PageSize } from "@/utils/pageCurl"

import PageCurlSurface from "./PageCurlSurface"

type Page = { key: string; content: ReactNode }

export default function ExplorePageCurl({ currentPage, controller, nextPage, onPageLayout, pageStyle, size, textureKey }: {
  currentPage: Page
  controller: PageCurlController
  nextPage: Page | null
  onPageLayout: (event: LayoutChangeEvent) => void
  pageStyle: StyleProp<ViewStyle>
  size: PageSize
  textureKey: string
}) {
  const { key: pageKey } = currentPage
  const source = useRef<View | null>(null)
  const [activePageKey, setActivePageKey] = useState<string | null>(null)
  const [captureKey, setCaptureKey] = useState(textureKey)
  const [captureSize, setCaptureSize] = useState(size)
  const showingMesh = activePageKey === pageKey
  useLayoutEffect(() => {
    // Keep the texture in use until the turn ends, including when the cover finishes loading.
    if (!showingMesh) {
      setCaptureKey(textureKey)
      setCaptureSize(size)
    }
  }, [showingMesh, size, textureKey])
  const setShowingMesh = useCallback((active: boolean) => {
    setActivePageKey((current) => active ? pageKey : current === pageKey ? null : current)
  }, [pageKey])
  const pages = nextPage ? [nextPage, currentPage] : [currentPage]
  const measured = captureSize.width > 0 && captureSize.height > 0
  return (
    <>
      {pages.map((page) => {
        const front = page.key === pageKey
        return (
          <View
            key={page.key}
            accessibilityElementsHidden={!front}
            importantForAccessibility={front ? "auto" : "no-hide-descendants"}
            aria-hidden={!front}
            pointerEvents={front ? "auto" : "none"}
            testID={front ? undefined : "explore-next-page"}
            style={front
              ? [styles.print, showingMesh && styles.hidden]
              : [styles.preview, captureSize, !showingMesh && styles.hidden]}
          >
            <View
              ref={front ? source : undefined}
              collapsable={false}
              onLayout={front ? onPageLayout : undefined}
              testID={front ? "explore-printed-page" : undefined}
              style={pageStyle}
            >
              {page.content}
            </View>
          </View>
        )
      })}
      {measured ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          pointerEvents="none"
          testID="explore-page-curl"
          style={[styles.preview, captureSize, !showingMesh && styles.hidden]}
        >
          <PageCurlSurface controller={controller} source={source} size={captureSize} pageKey={pageKey} textureKey={captureKey} onActive={setShowingMesh} />
        </View>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
  preview: { position: "absolute", top: 0, left: 0, flexGrow: 0 },
  print: { flexGrow: 1, borderRadius: radii.lg, borderCurve: "continuous", backgroundColor: palette.surface },
})
