import DefaultBookCover from "@/components/DefaultBookCover"
import ExplorePageCurl from "@/components/ExplorePageCurl"
import { Ionicons } from "@expo/vector-icons"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type PanResponderGestureState,
} from "react-native"

import { palette, radii, shadows, typography } from "@/constants/theme"
import { useTranslation } from "@/localization/LanguageContext"
import { useBookStatusLabel } from "@/localization/bookStatus"
import { getCachedApiData } from "@/services/api"
import { getBookFeed, type Book } from "@/services/books"
import { getProfile, type Profile } from "@/services/profile"
import { createSwipe, type SwipeDirection } from "@/services/swipes"
import { clamp, createPageCurlController, interpolatePageCurl, type PageCurlPose, type PageSize } from "@/utils/pageCurl"

type FeedOutcome = { books: Book[] } | { error: unknown }

const SWIPE_THRESHOLD = 120
const EXPLORE_ACTIONS = [
  { decision: "left", label: "explorePass", icon: "close" },
  { decision: "detail", label: "exploreDetail", icon: "search" },
  { decision: "right", label: "exploreLike", icon: "heart" },
] as const

export default function Explore() {
  const { t, language } = useTranslation()
  const colorScheme = useColorScheme()
  const { fontScale } = useWindowDimensions()
  const cachedProfile = getCachedApiData<Profile>("/profile/me/")
  const cachedBooks = getCachedApiData<Book[]>("/books/feed")
  const [books, setBooks] = useState<Book[]>(() => cachedProfile?.community_id ? cachedBooks ?? [] : [])
  const [hasCommunity, setHasCommunity] = useState<boolean | null>(() => cachedProfile ? Boolean(cachedProfile.community_id) : null)
  const [loading, setLoading] = useState(() => !cachedProfile || Boolean(cachedProfile.community_id && cachedBooks === undefined))
  const profileRef = useRef<Profile | null>(cachedProfile ?? null)
  const hasLoaded = useRef(Boolean(cachedProfile && (!cachedProfile.community_id || cachedBooks !== undefined)))
  const [refreshing, setRefreshing] = useState(false)
  const feedLoad = useRef<AbortController | null>(null)
  const resumeDeckOnFocus = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [matchMessage, setMatchMessage] = useState<string | null>(null)
  const matchMessageTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isTurning, setIsTurning] = useState(false)
  const [reduceMotion, setReduceMotion] = useState(false)
  const [pageSize, setPageSize] = useState<PageSize>({ width: 0, height: 0 })
  const [coverRevision, setCoverRevision] = useState(0)
  const [pageCurl] = useState(createPageCurlController)
  const curl = useRef(new Animated.Value(0)).current
  const settle = useRef(new Animated.Value(0)).current
  const grab = useRef<{ x: number; y: number; pageX: number; pageY: number; direction?: PageCurlPose["direction"] } | null>(null)
  const settleListener = useRef<string | null>(null)
  const swipeInFlight = useRef(false)
  const refreshPrint = useCallback(() => setCoverRevision((revision) => revision + 1), [])
  const measurePage = useCallback(({ nativeEvent: { layout: { width, height } } }: LayoutChangeEvent) => {
    setPageSize((previous) => previous.width === width && previous.height === height ? previous : { width, height })
  }, [])

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion)
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion)
    return () => subscription.remove()
  }, [])

  const stopSettling = useCallback(() => {
    if (settleListener.current !== null) {
      settle.removeListener(settleListener.current)
      settleListener.current = null
    }
    settle.stopAnimation()
  }, [settle])

  useEffect(() => () => {
    stopSettling()
    if (matchMessageTimer.current) clearTimeout(matchMessageTimer.current)
  }, [stopSettling])

  const flattenPage = useCallback(() => {
    stopSettling()
    pageCurl.setPose(null)
    curl.setValue(0)
  }, [curl, pageCurl, stopSettling])

  // Reset after React replaces the turned page so the old page stays hidden.
  useLayoutEffect(() => {
    flattenPage()
    swipeInFlight.current = false
    setIsTurning(false)
  }, [currentIndex, flattenPage])

  const loadExplore = useCallback(async (showLoader = false) => {
    feedLoad.current?.abort()
    const load = new AbortController()
    feedLoad.current = load
    if (showLoader && !hasLoaded.current) setLoading(true)
    const knownCommunityId = profileRef.current?.community_id
    const pendingFeed: Promise<FeedOutcome> | undefined = knownCommunityId
      ? getBookFeed().then((books) => ({ books }), (error) => ({ error }))
      : undefined

    try {
      setError(null)
      const profile = await getProfile()
      if (load.signal.aborted) return
      profileRef.current = profile
      const isCommunityMember = Boolean(profile.community_id)
      setHasCommunity(isCommunityMember)

      if (!isCommunityMember) {
        setBooks([])
        setCurrentIndex(0)
        swipeInFlight.current = false
        setIsTurning(false)
        flattenPage()
        return
      }

      const feedOutcome = knownCommunityId === profile.community_id && pendingFeed
        ? await pendingFeed
        : { books: await getBookFeed() }
      if (load.signal.aborted) return
      if ("error" in feedOutcome) throw feedOutcome.error
      if (swipeInFlight.current || pageCurl.getPose()) return
      const response = feedOutcome.books
      setBooks(response)
      setCurrentIndex(0)
      flattenPage()
    } catch (err) {
      if (!load.signal.aborted) {
        console.error("Failed to load book feed", err)
        setError(t("couldNotLoadBooks"))
      }
    } finally {
      if (feedLoad.current === load) {
        feedLoad.current = null
        hasLoaded.current = true
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [flattenPage, pageCurl, t])

  useFocusEffect(useCallback(() => {
    if (resumeDeckOnFocus.current) {
      resumeDeckOnFocus.current = false
      return
    }
    loadExplore(true)
  }, [loadExplore]))

  const handleRefresh = () => {
    setRefreshing(true)
    loadExplore()
  }

  const showPose = useCallback((pose: PageCurlPose) => {
    if (!reduceMotion) pageCurl.setPose(pose)
    curl.setValue(clamp(pose.dx / SWIPE_THRESHOLD, -2, 2))
  }, [curl, pageCurl, reduceMotion])

  const settlePage = useCallback((from: PageCurlPose, to: PageCurlPose, vx: number, vy: number, duration: number, onEnd: (finished: boolean) => void) => {
    stopSettling()
    settle.setValue(0)
    if (!reduceMotion) {
      settleListener.current = settle.addListener(({ value }) => {
        showPose(interpolatePageCurl(from, to, value, vx, vy, duration))
      })
    }
    Animated.timing(settle, {
      toValue: 1,
      duration: reduceMotion ? 0 : duration,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (settleListener.current !== null) {
        settle.removeListener(settleListener.current)
        settleListener.current = null
      }
      onEnd(finished)
    })
  }, [reduceMotion, settle, showPose, stopSettling])

  const resetPage = useCallback((vx = 0, vy = 0) => {
    const pose = pageCurl.getPose()
    if (!pose || reduceMotion) {
      flattenPage()
      return
    }
    const duration = clamp(240 + Math.hypot(pose.dx, pose.dy) * 0.65, 240, 420)
    settlePage(pose, { ...pose, dx: 0, dy: 0 }, vx, vy, duration, (finished) => {
      if (finished) flattenPage()
    })
  }, [flattenPage, pageCurl, reduceMotion, settlePage])

  const forceSwipe = useCallback((direction: SwipeDirection, vx = 0, vy = 0) => {
    const activeBook = books[currentIndex]
    if (!activeBook || swipeInFlight.current) return

    swipeInFlight.current = true
    setIsTurning(true)
    setError(null)
    const sign = direction === "right" ? 1 : -1
    const pose = pageCurl.getPose() ?? {
      grabX: sign === -1 ? pageSize.width : 0,
      grabY: pageSize.height * 0.67,
      dx: 0,
      dy: 0,
      direction: sign,
    }
    const travel = Math.max(pageSize.width * 2.15, Math.abs(pose.dx) + pageSize.width * 0.3)
    const exitSlope = Math.min(pageSize.height * 0.45, pageSize.width * 0.38)
    const destination = {
      ...pose,
      dx: sign * travel,
      dy: clamp(pose.dy * 1.15 + vy * 85 - (pose.dx === 0 ? pageSize.height * 0.08 : 0), -exitSlope, exitSlope),
    }
    const duration = clamp(410 - Math.abs(vx) * 70 - Math.abs(pose.dx) * 0.25, 230, 410)
    settlePage(pose, destination, vx, vy, duration, (finished) => {
      if (!finished) {
        swipeInFlight.current = false
        setIsTurning(false)
        return
      }

      // Commit the visual swipe before waiting on the network. The next card is
      // already rendered underneath, so the deck now responds without API lag.
      setCurrentIndex((prev) => prev + 1)

      void createSwipe({
        target_book_id: activeBook.id,
        target_owner_user_id: activeBook.owner_id,
        direction,
      })
        .then((response) => {
          const createdCount = response.match?.length ?? 0
          if (createdCount > 0) {
            setMatchMessage(t("matchSuccess", { count: createdCount }))
            if (matchMessageTimer.current) clearTimeout(matchMessageTimer.current)
            matchMessageTimer.current = setTimeout(() => setMatchMessage(null), 3500)
          }
        })
        .catch((err) => {
          console.error(`Failed to create ${direction} swipe`, err)
          setError(t("swipeNotSaved"))
        })
    })
  }, [books, currentIndex, pageCurl, pageSize, settlePage, t])

  const panResponder = useMemo(() => {
    const shouldClaimSwipe = (_: unknown, gesture: PanResponderGestureState) =>
      !swipeInFlight.current && Math.abs(gesture.dx) * 1.35 > Math.abs(gesture.dy) && Math.abs(gesture.dx) > 4
    const poseFor = (gesture: PanResponderGestureState): PageCurlPose => {
      const start = grab.current
      const dx = start && Number.isFinite(gesture.moveX) ? gesture.moveX - start.pageX : gesture.dx
      const dy = start && Number.isFinite(gesture.moveY) ? gesture.moveY - start.pageY : gesture.dy
      const initialDirection = dx < 0 ? -1 : 1
      const direction = start
        ? start.direction ?? initialDirection
        : pageCurl.getPose()?.direction ?? initialDirection
      if (start) start.direction = direction
      return {
        grabX: clamp(start?.x ?? pageSize.width / 2, 0, pageSize.width),
        grabY: clamp(start?.y ?? pageSize.height / 2, 0, pageSize.height),
        dx,
        dy,
        direction,
      }
    }

    return PanResponder.create({
      onStartShouldSetPanResponderCapture: ({ nativeEvent }) => {
        const { locationX, locationY, pageX, pageY } = nativeEvent
        grab.current = [locationX, locationY, pageX, pageY].every(Number.isFinite)
          ? { x: locationX, y: locationY, pageX, pageY }
          : null
        return false
      },
      onMoveShouldSetPanResponder: shouldClaimSwipe,
      onMoveShouldSetPanResponderCapture: shouldClaimSwipe,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { if (!swipeInFlight.current) stopSettling() },
      onPanResponderMove: (_, gesture) => { if (!swipeInFlight.current) showPose(poseFor(gesture)) },
      onPanResponderRelease: (_, gesture) => {
        if (swipeInFlight.current) return
        const pose = poseFor(gesture)
        const vx = Number.isFinite(gesture.vx) ? gesture.vx : 0
        const vy = Number.isFinite(gesture.vy) ? gesture.vy : 0
        grab.current = null
        showPose(pose)
        if (pose.dx > SWIPE_THRESHOLD) return forceSwipe("right", vx, vy)
        if (pose.dx < -SWIPE_THRESHOLD) return forceSwipe("left", vx, vy)
        resetPage(vx, vy)
      },
      onPanResponderTerminate: () => {
        grab.current = null
        if (!swipeInFlight.current) resetPage()
      },
    })
  }, [forceSwipe, pageCurl, pageSize, resetPage, showPose, stopSettling])

  const activeBook = books[currentIndex]
  const nextBook = books[currentIndex + 1]
  const openDetails = () => {
    if (!activeBook || swipeInFlight.current || resumeDeckOnFocus.current) return
    resumeDeckOnFocus.current = true
    feedLoad.current?.abort()
    flattenPage()
    router.push({ pathname: "/books/[bookId]", params: { bookId: activeBook.id } })
  }
  const likeOpacity = curl.interpolate({
    inputRange: [0, 1, 1.35, 1.55],
    outputRange: [0, 1, 1, 0],
    extrapolate: "clamp",
  })
  const nopeOpacity = curl.interpolate({
    inputRange: [-1.55, -1.35, -1, 0],
    outputRange: [0, 1, 1, 0],
    extrapolate: "clamp",
  })

  if (loading) {
    return <View style={styles.center}><ActivityIndicator size="large" color={palette.text} /></View>
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {matchMessage ? (
        <View accessibilityLiveRegion="polite" style={styles.matchToast}>
          <Ionicons name="sparkles" size={19} color={palette.success} />
          <Text style={styles.matchToastText}>{matchMessage}</Text>
        </View>
      ) : null}
      <Text style={styles.title}>{t("explore")}</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={[styles.content, (hasCommunity === false || books.length === 0) && styles.emptyListContent]}>
        {hasCommunity === false ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIllustration}><Ionicons name="people-outline" size={36} color={palette.ink} /></View>
            <Text style={styles.emptyTitle}>{t("joinToExplore")}</Text>
            <Text style={styles.emptyText}>{t("joinToExploreHint")}</Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push("/communities/search")}
              style={({ pressed }) => [styles.communityLink, pressed && styles.communityLinkPressed]}
            >
              <Text style={styles.communityLinkText}>{t("findCommunity")}</Text>
              <Ionicons name="arrow-forward" size={17} color={palette.accentDark} />
            </Pressable>
          </View>
        ) : books.length === 0 || !activeBook ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIllustration}><Ionicons name="book-outline" size={36} color={palette.ink} /></View>
            <Text style={styles.emptyTitle}>{t("noExploreBooks")}</Text>
            <Text style={styles.emptyText}>{t("noExploreBooksHint")}</Text>
          </View>
        ) : (
          <View style={styles.deckSection}>
            <View style={styles.deck}>
              <View
                onLayout={reduceMotion ? measurePage : undefined}
                pointerEvents="box-only"
                accessible
                accessibilityLabel={`Swipe ${activeBook.title}`}
                accessibilityHint={t("exploreSwipeHint")}
                accessibilityActions={[
                  { name: "decrement", label: t("explorePass") },
                  { name: "increment", label: t("exploreLike") },
                ]}
                onAccessibilityAction={(event) => {
                  if (event.nativeEvent.actionName === "decrement") forceSwipe("left")
                  if (event.nativeEvent.actionName === "increment") forceSwipe("right")
                }}
                style={styles.swipeSurface}
                {...panResponder.panHandlers}
              >
                {reduceMotion ? (
                  <View style={[styles.page, styles.activePage]}><BookCard book={activeBook} /></View>
                ) : (
                  <ExplorePageCurl
                    controller={pageCurl}
                    onPageLayout={measurePage}
                    pageStyle={[styles.page, styles.activePage]}
                    size={pageSize}
                    textureKey={JSON.stringify([activeBook, language, colorScheme, fontScale, coverRevision])}
                    currentPage={{ key: activeBook.id, content: <BookCard book={activeBook} onCoverLoad={refreshPrint} /> }}
                    nextPage={nextBook ? { key: nextBook.id, content: <BookCard book={nextBook} /> } : null}
                  />
                )}
                <Animated.View
                  pointerEvents="none"
                  style={[styles.swipeIndicator, { opacity: likeOpacity }]}
                >
                  <Ionicons name="heart" size={16} color={palette.accentDark} />
                  <Text style={styles.swipeIndicatorText}>{t("right")}</Text>
                </Animated.View>
                <Animated.View
                  pointerEvents="none"
                  style={[styles.swipeIndicator, { opacity: nopeOpacity }]}
                >
                  <Ionicons name="close" size={18} color={palette.textMuted} />
                  <Text style={styles.swipeIndicatorText}>{t("left")}</Text>
                </Animated.View>
              </View>
            </View>

            <View style={styles.actions}>
              {EXPLORE_ACTIONS.map(({ decision, label, icon }) => (
                <Pressable
                  key={decision}
                  accessibilityRole="button"
                  accessibilityLabel={t(label)}
                  disabled={isTurning}
                  onPress={decision === "detail" ? openDetails : () => forceSwipe(decision)}
                  style={({ pressed }) => [
                    styles.action,
                    pressed && styles.actionPressed,
                  ]}
                >
                  <Ionicons name={icon} size={20} color={palette.accentDark} />
                  <Text numberOfLines={1} adjustsFontSizeToFit style={styles.actionText}>{t(label)}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.counter}>{currentIndex + 1} / {books.length}</Text>
            <Text style={styles.refreshText} onPress={refreshing || isTurning ? undefined : handleRefresh}>
              {refreshing ? t("refreshing") : t("refreshDeck")}
            </Text>
          </View>
        )}
      </View>
    </ScrollView>
  )
}

function BookCard({ book, onCoverLoad }: { book: Book; onCoverLoad?: () => void }) {
  const { t } = useTranslation()
  const bookStatusLabel = useBookStatusLabel()
  const { width, height } = useWindowDimensions()
  const minCoverHeight = Math.max(96, Math.min(width * 0.48, height * 0.27, 220))

  return (
    <View key={book.id} style={styles.cardInner}>
      {book.cover_url ? (
        <Image key={`${book.id}-${book.cover_url}`} source={{ uri: book.cover_url }} style={[styles.cover, { minHeight: minCoverHeight }]} resizeMode="cover" fadeDuration={0} onLoad={onCoverLoad} />
      ) : (
        <DefaultBookCover key={`${book.id}-fallback`} title={book.title} author={book.author} style={[styles.cover, { minHeight: minCoverHeight }]} variant="explore" onArtworkLoad={onCoverLoad} />
      )}

      <View style={styles.cardContent}>
        <View style={styles.metaRow}>
          <Text style={styles.status}>{bookStatusLabel(book.status)}</Text>
          <Text style={styles.author}>{book.author || t("unknownAuthor")}</Text>
        </View>
        <Text style={styles.cardTitle}>{book.title}</Text>
        <Text numberOfLines={4} style={styles.description}>{book.description || t("noDescription")}</Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  container: { flexGrow: 1, width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 18, paddingTop: 8 },
  title: { marginBottom: 8, fontFamily: typography.serif, fontSize: 30, fontWeight: "700", color: palette.text },
  error: { color: palette.danger, marginBottom: 12 },
  matchToast: { position: "absolute", top: 14, left: 18, right: 18, zIndex: 50, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radii.md, borderWidth: 1.5, borderColor: palette.success, backgroundColor: palette.successSoft, ...shadows.soft },
  matchToastText: { flex: 1, color: palette.text, fontSize: 14, fontWeight: "700" },
  content: { flexGrow: 1, paddingBottom: 12 },
  deckSection: { flexGrow: 1, paddingTop: 4 },
  deck: { flexGrow: 1, position: "relative", marginBottom: 8 },
  swipeSurface: {
    flexGrow: 1,
    userSelect: "none",
    ...Platform.select({ web: { touchAction: "pan-y" } }),
  },
  activePage: { flexGrow: 1 },
  page: {
    backgroundColor: palette.surface,
    borderRadius: radii.lg,
    borderCurve: "continuous",
    borderWidth: 1.5,
    borderColor: palette.borderStrong,
    overflow: "hidden",
  },
  emptyState: { alignItems: "center", paddingHorizontal: 24 },
  emptyIllustration: { width: 78, height: 60, borderRadius: radii.md, backgroundColor: palette.blue, borderWidth: 1.5, borderColor: palette.borderStrong, alignItems: "center", justifyContent: "center", marginBottom: 14, transform: [{ rotate: "2deg" }] },
  emptyListContent: { flexGrow: 1, justifyContent: "center" },
  cardInner: { flexGrow: 1, backgroundColor: palette.surface },
  cover: { flexGrow: 1, width: "100%", backgroundColor: palette.surfaceMuted },
  cardContent: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  metaRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  status: {
    fontSize: 12,
    fontWeight: "700",
    color: palette.textSoft,
    textTransform: "capitalize",
    backgroundColor: palette.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  author: { flex: 1, textAlign: "right", fontSize: 14, color: palette.textMuted },
  cardTitle: { fontFamily: typography.serif, fontSize: 26, fontWeight: "700", lineHeight: 31, color: palette.text },
  description: { fontSize: 15, lineHeight: 22, color: palette.textMuted },
  swipeIndicator: {
    position: "absolute",
    top: 18,
    alignSelf: "center",
    zIndex: 20,
    minHeight: 38,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderWidth: 1.5,
    borderColor: palette.borderStrong,
    backgroundColor: palette.paper,
    borderRadius: radii.round,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    ...shadows.soft,
  },
  swipeIndicatorText: { fontSize: 14, fontWeight: "800", color: palette.text },
  emptyTitle: { fontFamily: typography.serif, fontSize: 21, fontWeight: "700", color: palette.text, marginBottom: 8 },
  emptyText: { fontSize: 14, color: palette.textMuted, textAlign: "center" },
  communityLink: { minHeight: 48, marginTop: 16, paddingHorizontal: 17, borderRadius: radii.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: palette.paper, borderWidth: 1.5, borderColor: palette.borderStrong },
  communityLinkPressed: { transform: [{ scale: 0.97 }] },
  communityLinkText: { color: palette.accentDark, fontSize: 14, fontWeight: "800", textDecorationLine: "underline" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: palette.background },
  actions: { flexDirection: "row", gap: 8, marginTop: 6 },
  action: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minHeight: 46,
    paddingHorizontal: 6,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.accentSoft,
  },
  actionPressed: { opacity: 0.75 },
  actionText: { flexShrink: 1, color: palette.text, fontSize: 14, fontWeight: "700" },
  counter: { marginTop: 8, textAlign: "center", fontSize: 14, fontWeight: "700", color: palette.textMuted },
  refreshText: { marginTop: 8, textAlign: "center", fontSize: 15, fontWeight: "700", color: palette.textSoft },
})
