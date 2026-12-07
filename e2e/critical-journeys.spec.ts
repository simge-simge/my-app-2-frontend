import { expect, type Locator, type Page, test } from "@playwright/test"

const book = {
  id: "30000000-0000-0000-0000-000000000002",
  owner_id: "10000000-0000-0000-0000-000000000002",
  owner_name: "Ada Reader",
  community_id: "20000000-0000-0000-0000-000000000001",
  community_name: "North Readers",
  title: "The Left Hand of Darkness",
  author: "Ursula K. Le Guin",
  description: "A science-fiction classic.",
  cover_url: null,
  isbn: null,
  status: "available",
  created_at: "2026-01-02T12:00:00Z",
}

async function mockBoundaries(page: Page) {
  await page.route("**/*", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname.includes("/auth/v1/token")) {
      const timestamp = "2026-01-02T12:00:00Z"
      await route.fulfill({ json: { access_token: "e2e-token", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, refresh_token: "refresh", user: { id: "10000000-0000-0000-0000-000000000001", email: "reader@example.com", aud: "authenticated", role: "authenticated", app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [], created_at: timestamp, updated_at: timestamp, confirmed_at: timestamp, last_sign_in_at: timestamp, is_anonymous: false } } })
      return
    }
    const path = `${url.pathname}${url.search}`
    const isApiRequest = ["fetch", "xhr"].includes(request.resourceType()) && ["/profile/", "/inbox/", "/books/", "/matches/", "/swipes/"].some((prefix) => url.pathname.startsWith(prefix))
    if (!isApiRequest) return route.continue()
    if (path === "/profile/me/") return route.fulfill({ json: { id: "10000000-0000-0000-0000-000000000001", display_name: "Current Reader", location_id: null, location: null, avatar_url: null, contacts: {}, community_id: "20000000-0000-0000-0000-000000000001", community_name: "North Readers", community_location: { id: "60000000-0000-0000-0000-000000000003", name: "Kadıköy", display_name: "Kadıköy, İstanbul, Türkiye", type: "district", parent_id: "60000000-0000-0000-0000-000000000002", country_code: "TR" }, community_public: true, admin: false, is_app_admin: false, pending_community_name: null, pending_community_request_id: null, created_at: "2025-01-01T00:00:00Z" } })
    if (path === "/inbox/") return route.fulfill({ json: { notifications: [], community_requests: [], book_borrow_requests: [], unread_count: 0 } })
    if (path === "/books/feed") return route.fulfill({ json: [book] })
    if (path === "/swipes/") return route.fulfill({ json: { swipe: [], match: [{ id: "match-1" }] } })
    if (path === "/books/me") return route.fulfill({ json: [{ ...book, owner_id: "10000000-0000-0000-0000-000000000001", title: "My Owned Book" }] })
    if (path.startsWith("/books/search?")) return route.fulfill({ json: [book] })
    if (path === `/books/${book.id}`) return route.fulfill({ json: book })
    if (path.startsWith("/profile/me/search?")) return route.fulfill({ json: [{ id: book.owner_id, display_name: "Ada Reader", avatar_url: null, community_id: book.community_id, community_name: "North Readers", admin: false }] })
    if (path === "/profile/members/10000000-0000-0000-0000-000000000003") return route.fulfill({ status: 403, json: { detail: "Member libraries are only visible within your community" } })
    if (path === `/profile/members/${book.owner_id}`) return route.fulfill({ json: { member: { id: book.owner_id, display_name: "Ada Reader", avatar_url: null, community_id: book.community_id, community_name: "North Readers", admin: false, created_at: "2025-01-01T00:00:00Z" }, books: [book] } })
    if (path === "/matches/") return route.fulfill({ json: [{ match_id: "match-1", created_at: "2026-01-02T12:00:00Z", my_book: { ...book, title: "My Owned Book" }, their_book: book, other_user: { id: book.owner_id, display_name: "Ada Reader", avatar_url: null, admin: false }, revealed: false, my_revealed: false, their_revealed: false, contacts: null }] })
    if (path === "/matches/match-1") return route.fulfill({ json: { match_id: "match-1", created_at: "2026-01-02T12:00:00Z", my_book: { ...book, title: "My Owned Book" }, their_book: book, other_user: { id: book.owner_id, display_name: "Ada Reader", avatar_url: null, admin: false }, revealed: false, my_revealed: false, their_revealed: false, contacts: null } })
    await route.fulfill({ json: [] })
  })
}

async function login(page: Page) {
  await page.goto("/login")
  // Wait for the entrance animation to settle before interacting with the
  // controlled inputs; trial mode performs no click.
  await page.getByRole("button", { name: "Log in" }).click({ trial: true })
  await page.getByLabel("Email").pressSequentially("reader@example.com")
  await page.getByLabel("Password").pressSequentially("secret123")
  await expect(page.getByLabel("Email")).toHaveValue("reader@example.com")
  await expect(page.getByLabel("Password")).toHaveValue("secret123")
  await page.getByRole("button", { name: "Log in" }).click()
  await expect(page.getByText("Hello, Current Reader")).toBeVisible()
}

async function expectTextToFit(text: Locator, fontSize: number) {
  await text.evaluate((element, size) => { element.style.fontSize = `${size}px` }, fontSize)
  await expect.poll(() => text.evaluate((element) => {
    const bounds = element.parentElement!.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(element)
    const lines = Array.from(range.getClientRects())
    return lines.length > 0 && lines.every((line) =>
      line.left >= bounds.left - 1 && line.right <= bounds.right + 1 && line.top >= bounds.top - 1 && line.bottom <= bounds.bottom + 1,
    )
  }), { message: `Fit the ${await text.innerText()} label inside its control` }).toBe(true)
}

test.beforeEach(async ({ page }) => mockBoundaries(page))

test("shows the product and legal information without an account", async ({ page }) => {
  await page.goto("/")

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText("From a book on Ada's shelf to your next read.")).toBeVisible()
  await expect(page.getByText("Google sign-in is optional and limited to authentication.")).toBeVisible()
  await expect(page.getByRole("link", { name: "Privacy Policy", exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Terms of Service", exact: true })).toBeVisible()
})

test("redirects a logged-out visitor from a private route to login", async ({ page }) => {
  await page.goto("/library")
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible()
})

test("keeps the public entry available and opens the app for an authenticated visitor", async ({ page }) => {
  await login(page)
  await page.goto("/")
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText("Good books find their way to good company.")).toBeVisible()
  await page.getByRole("button", { name: "Open your CommonShelf" }).first().click()
  await expect(page).toHaveURL(/\/home$/)
})

test("login, show interest, keep browsing, and open the grouped match", async ({ page }) => {
  await login(page)
  await page.getByRole("tab", { name: "Explore" }).click()
  const card = page.getByLabel("Swipe The Left Hand of Darkness")
  await expect(card).toBeVisible()
  const box = await card.boundingBox()
  expect(box).not.toBeNull()
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await page.mouse.down()
  await page.mouse.move(box!.x + box!.width / 2 + 170, box!.y + box!.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect(page.getByText("It's a match! 1 new exchange option(s) were added.")).toBeVisible()
  await expect(page).toHaveURL(/\/explore$/)
  await page.getByRole("tab", { name: "Matches" }).click()
  await page.getByText("The Left Hand of Darkness").click()
  await page.getByText("My Owned Book").click()
  await expect(page.getByRole("heading", { name: "Match Details" })).toBeVisible()
})

test("login, search a book, and open its details", async ({ page }) => {
  await login(page)
  await page.getByRole("tab", { name: "Search" }).click()
  await page.getByPlaceholder("Search books...").fill("Le Guin")
  await page.getByRole("button", { name: "The Left Hand of Darkness by Ursula K. Le Guin" }).click()
  await expect(page.getByText("A science-fiction classic.")).toBeVisible()
})

test("selects search filters over results and expanded options", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("commonshelf.language", "en"))
  await login(page)
  await page.getByRole("tab", { name: "Search" }).click()
  await expect(page.getByRole("button", { name: "The Left Hand of Darkness by Ursula K. Le Guin" })).toBeVisible()

  await page.getByRole("button", { name: "Search type: All" }).click()
  await page.getByRole("button", { name: "Books", exact: true }).click()
  await expect(page.getByRole("button", { name: "Search type: Books" })).toBeVisible()

  await page.getByRole("button", { name: "Options", exact: true }).click()
  await page.getByRole("button", { name: "Search scope: All" }).click()
  await page.getByRole("button", { name: "Community", exact: true }).click()
  await expect(page.getByRole("button", { name: "Search scope: Community" })).toBeVisible()
})

test("keeps long inbox copy and request actions inside their cards on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.addInitScript(() => localStorage.setItem("commonshelf.language", "en"))
  const requester = {
    id: book.owner_id,
    display_name: "Alexandria".repeat(8),
    avatar_url: null,
    community_id: book.community_id,
  }
  const title = "A long notification title about a new exchange option"
  const message = `You have a new exchange option with ${requester.display_name}. Open matches to see the details.`
  const request = {
    id: "borrow-pending",
    book_id: book.id,
    requester_id: requester.id,
    owner_id: book.owner_id,
    status: "pending",
    created_at: book.created_at,
    book: { ...book, title: "A long book title that needs several lines on a narrow screen" },
    requester,
  }

  await page.route("**/inbox/", (route) => route.fulfill({ json: {
    notifications: [{ id: "notification-1", type: "book_swap_match", title, message, metadata: {}, read_at: null, created_at: book.created_at }],
    join_requests: [],
    borrow_requests: [request, { ...request, id: "borrow-accepted", status: "accepted" }],
    unread_count: 2,
  } }))
  await login(page)
  await page.getByRole("button", { name: "Open messages" }).click()
  await expect(page.getByText(message, { exact: true })).toBeVisible()

  const markRead = page.getByRole("button", { name: "Mark all read" })
  const subtitle = page.getByText("Community and book swap updates", { exact: true })
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 720 })
    await expect.poll(async () => {
      const subtitleBox = await subtitle.boundingBox()
      const actionBox = await markRead.boundingBox()
      return !!subtitleBox && !!actionBox && actionBox.y >= subtitleBox.y + subtitleBox.height
    }).toBe(true)
  }

  await page.setViewportSize({ width: 320, height: 720 })
  // Enlarge the action labels to exercise the same layout with larger text.
  for (const label of ["Decline", "Accept", "Go to My Matches"]) {
    await expectTextToFit(page.getByText(label, { exact: true }), 28)
  }

  const messageText = page.getByText(message, { exact: true })
  await expectTextToFit(messageText, 24)
  await expect.poll(() => messageText.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const lineTops = [...new Set(Array.from(range.getClientRects(), (rect) => rect.top))]
    return lineTops.length > 1 ? Math.min(...lineTops.slice(1).map((top, index) => top - lineTops[index])) : 0
  })).toBeGreaterThan(20)
})

test("keeps enlarged Home and bottom tab labels within their controls", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.addInitScript(() => localStorage.setItem("commonshelf.language", "en"))
  await login(page)

  await expectTextToFit(page.getByText("Start exploring", { exact: true }), 40)

  await page.getByRole("tab", { name: "Search" }).click()
  const messages = page.getByRole("tab", { name: "Messages" })
  await expectTextToFit(messages.getByText("Messages"), 20)
})

test("search a community member, open their library, then open a book", async ({ page }) => {
  await login(page)
  await page.getByRole("tab", { name: "Search" }).click()
  await page.getByRole("button", { name: "Search Users" }).click()
  await page.getByPlaceholder("Search users...").fill("Ada")
  await page.getByRole("button", { name: "View Ada Reader's library" }).click()
  await expect(page.getByText("Ada Reader's library")).toBeVisible()
  await page.getByRole("button", { name: "The Left Hand of Darkness by Ursula K. Le Guin" }).click()
  await expect(page.getByText("A science-fiction classic.")).toBeVisible()
})

test("open owned library/add-book and match details", async ({ page }) => {
  await login(page)
  await page.getByRole("tab", { name: "Library" }).click()
  await expect(page.getByText("My Owned Book")).toBeVisible()
  await page.getByRole("button", { name: "Add book" }).click()
  await page.getByRole("button", { name: "Add details manually" }).click()
  await expect(page.getByText("Enter the details for the book you want in your library")).toBeVisible()
  await page.goBack()
  await page.getByRole("tab", { name: "Matches" }).click()
  await page.getByText("The Left Hand of Darkness").click()
  await page.getByText("My Owned Book").click()
  await expect(page.getByText("Match Details")).toBeVisible()
})

test("rejects an unauthorized community library", async ({ page }) => {
  await login(page)
  await page.goto("/members/10000000-0000-0000-0000-000000000003")
  await expect(page.getByText("You can only view libraries belonging to members of your community.")).toBeVisible()
})
