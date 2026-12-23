import { useState } from "react"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createTranslator,
  type PluginStorageService,
  type ScheduleCalendarContext,
  type ScheduleEffectiveSnapshot,
  type ScheduleEntry,
} from "@orahako/sdk"
import manifestJson from "../manifest.json"
import { dictionary } from "../src/dictionary"
import {
  addDays,
  eventKey,
  formatMinutes,
  formatTimeRange,
  getNearestPartnerExam,
  getNextPartnerEvent,
  getPartnerStatus,
  groupExams,
  layoutDayLanes,
  resolveDayWindow,
  shouldAutoSync,
  startOfWeekMonday,
  toLocalDateString,
} from "../src/events"
import { createSyncController } from "../src/index"
import { coupleManifest } from "../src/meta"
import { extractMySchedule } from "../src/schedule-bridge"
import { coupleStore, type CoupleStoreInstance } from "../src/store"
import type {
  BindResult,
  CoupleEvent,
  CoupleScheduleState,
  DisplayEvent,
  SettingsPatch,
  SyncError,
} from "../src/types"
import { DayCompareView } from "../src/components/DayCompareView"
import { EventDetailModal } from "../src/components/EventDetailModal"
import {
  maskFeedUrl,
  PartnerSettingsModal,
} from "../src/components/PartnerSettingsModal"
import {
  SetupGuide,
  type SetupInput,
} from "../src/components/SetupGuide"
import { SummaryCard } from "../src/components/SummaryCard"
import {
  CoupleSchedulePage,
  type CoupleSchedulePageProps,
} from "../src/page"

const TOKEN = ["abcdefghijklmnop", "qrstuvwxyz123456"].join("")
const TOKEN_2 = ["zyxwvutsrqponmlk", "jihgfedcba987654"].join("")
const FEED_URL_1 = `https://orahako.welain.com/api/calendar?token=${TOKEN}`
const FEED_URL_2 = `https://orahako.welain.com/api/calendar?token=${TOKEN_2}`
const t = createTranslator(dictionary, () => "zh")

function makeEvent(overrides: Partial<CoupleEvent> = {}): CoupleEvent {
  return {
    uid: "event-1",
    title: "课程",
    category: "event",
    date: "2026-12-21",
    startMinute: 9 * 60,
    endMinute: 10 * 60,
    ...overrides,
  }
}

function makeDisplay(
  owner: DisplayEvent["owner"],
  overrides: Partial<DisplayEvent> = {},
): DisplayEvent {
  return { ...makeEvent(), owner, ...overrides }
}

function makeEntry(overrides: Partial<ScheduleEntry> = {}): ScheduleEntry {
  return {
    id: "entry-1",
    sourceId: "source-1",
    sourcePluginId: "haoxiangxia.provider",
    category: "course",
    title: "我的课程",
    weekDay: 1,
    ...overrides,
  }
}

function makeSnapshot(
  entries: readonly ScheduleEntry[],
  calendar?: ScheduleCalendarContext,
): ScheduleEffectiveSnapshot {
  return {
    entries,
    allEntries: entries,
    ...(calendar ? { calendar } : {}),
    sources: [],
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolver) => {
    resolve = resolver
  })
  return { promise, resolve }
}

function createStorage(
  initial?: { readonly key: string; readonly value: string },
  pendingRead = false,
) {
  const map = new Map<string, string>()
  if (initial) map.set(initial.key, initial.value)
  const local = {
    getItem: vi.fn((key: string) =>
      pendingRead
        ? new Promise<string | null>(() => {})
        : Promise.resolve(map.get(key) ?? null),
    ),
    setItem: vi.fn(async (key: string, value: string) => {
      map.set(key, value)
    }),
    removeItem: vi.fn(async (key: string) => {
      map.delete(key)
    }),
  }
  const storage = {
    local,
    secure: local,
    blobs: {},
  } as unknown as PluginStorageService
  return { storage, map, local }
}

function createBoundStore(
  feedUrl = FEED_URL_1,
  events: readonly CoupleEvent[] = [],
): CoupleStoreInstance {
  const store = coupleStore.create()
  store.actions.applySettings({
    feedUrl,
    partnerName: "TA",
  })
  if (events.length > 0) store.actions.setSyncSuccess(events, 1000)
  return store
}

function makeState(
  overrides: Partial<CoupleScheduleState> = {},
): CoupleScheduleState {
  return {
    feedUrl: FEED_URL_1,
    partnerName: "小橙",
    events: [],
    lastSyncedAt: 1000,
    lastError: null,
    ...overrides,
  }
}

function renderPage(
  options: {
    readonly state?: CoupleScheduleState
    readonly schedule?: ScheduleEffectiveSnapshot
    readonly hydrated?: boolean
    readonly syncing?: boolean
    readonly locale?: "zh" | "en"
  } = {},
) {
  const locale = options.locale ?? "zh"
  const translator = createTranslator(dictionary, () => locale)
  const state = options.state ?? makeState()
  const maybeAutoSync = vi.fn()
  const syncNow = vi.fn(async () => {})
  const bindAndSync = vi.fn(async (): Promise<BindResult> => ({ ok: true }))
  const bindOffline = vi.fn(async (): Promise<BindResult> => ({ ok: true }))
  const saveSettings = vi.fn(async (): Promise<BindResult> => ({ ok: true }))
  const unbind = vi.fn()
  const props = {
    t: translator,
    locale,
    useStore: (selector?: (value: CoupleScheduleState) => unknown) =>
      selector ? selector(state) : state,
    useSchedule: () => options.schedule,
    useHydrated: () => options.hydrated ?? true,
    useSyncing: () => options.syncing ?? false,
    bindAndSync,
    bindOffline,
    saveSettings,
    syncNow,
    maybeAutoSync,
    unbind,
  } as unknown as CoupleSchedulePageProps

  return {
    ...render(<CoupleSchedulePage {...props} />),
    maybeAutoSync,
    syncNow,
    bindAndSync,
    bindOffline,
    saveSettings,
    unbind,
  }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("manifest and store", () => {
  it("keeps the meta manifest identical to manifest.json", () => {
    expect(coupleManifest).toEqual(manifestJson)
    expect(coupleManifest).toMatchObject({
      id: "campus.couple-schedule",
      version: "1.0.0",
      apiVersion: 1,
      kind: "feature",
      hosts: ["orahako.welain.com"],
      inject: ["ui", "router", "i18n", "storage", "http"],
      providerIndependent: true,
    })
    expect(coupleManifest).not.toHaveProperty("customHosts")
  })

  it("merges settings, preserves cached events on errors, and resets on unbind", () => {
    const store = coupleStore.create()
    expect(store.source.getSnapshot()).toMatchObject({
      feedUrl: "",
      partnerName: "TA",
      events: [],
      lastSyncedAt: null,
      lastError: null,
    })

    store.actions.applySettings({
      feedUrl: FEED_URL_1,
      partnerName: "  小橙  ",
    })
    expect(store.source.getSnapshot()).toMatchObject({
      feedUrl: FEED_URL_1,
      partnerName: "小橙",
    })

    store.actions.applySettings({ partnerName: "   " })
    expect(store.source.getSnapshot().partnerName).toBe("TA")

    const cached = [makeEvent({ title: "缓存课程" })]
    store.actions.setSyncSuccess(cached, 1234)
    store.actions.setSyncError({ kind: "network", message: "offline" })
    expect(store.source.getSnapshot()).toMatchObject({
      events: cached,
      lastSyncedAt: 1234,
      lastError: { kind: "network" },
    })

    store.actions.clearSyncError()
    expect(store.source.getSnapshot().lastError).toBeNull()
    store.actions.unbind()
    expect(store.source.getSnapshot()).toEqual(coupleStore.spec.init())
  })

  it("persists and hydrates the versioned store envelope", async () => {
    const { storage, local } = createStorage()
    const store = coupleStore.create(storage)
    await waitFor(() => expect(store.hydrated.getSnapshot()).toBe(true))
    store.actions.applySettings({ feedUrl: FEED_URL_1, partnerName: "小橙" })
    store.actions.setSyncSuccess([makeEvent({ title: "持久化课程" })], 555)

    await waitFor(async () => {
      const raw = await local.getItem("couple-schedule")
      expect(raw).toContain("持久化课程")
    })
    const raw = await local.getItem("couple-schedule")
    expect(JSON.parse(raw ?? "{}")).toMatchObject({
      version: 1,
      state: { feedUrl: FEED_URL_1, partnerName: "小橙", lastSyncedAt: 555 },
    })

    const restored = coupleStore.create(storage)
    await waitFor(() => expect(restored.hydrated.getSnapshot()).toBe(true))
    expect(restored.source.getSnapshot()).toMatchObject({
      feedUrl: FEED_URL_1,
      partnerName: "小橙",
      events: [{ title: "持久化课程" }],
    })
  })
})

describe("refresh policy and sync controller", () => {
  it("evaluates automatic refresh and error retry cooldowns", () => {
    const now = 10_000_000
    expect(
      shouldAutoSync(
        { feedUrl: "", lastSyncedAt: null, lastError: null },
        now,
        null,
      ),
    ).toBe(false)
    expect(
      shouldAutoSync(
        { feedUrl: FEED_URL_1, lastSyncedAt: null, lastError: null },
        now,
        null,
      ),
    ).toBe(true)
    expect(
      shouldAutoSync(
        {
          feedUrl: FEED_URL_1,
          lastSyncedAt: now - 30 * 60 * 1000,
          lastError: null,
        },
        now,
        null,
      ),
    ).toBe(false)

    const errorKinds = ["network", "http", "parse"] as const
    const cachedAtValues = [
      null,
      now - 31 * 60 * 1000,
      now - 1000,
    ] as const
    for (const kind of errorKinds) {
      for (const lastSyncedAt of cachedAtValues) {
        const lastError: SyncError = { kind, message: "temporary failure" }
        expect(
          shouldAutoSync(
            { feedUrl: FEED_URL_1, lastSyncedAt, lastError },
            now,
            now - 1000,
          ),
        ).toBe(false)
        expect(
          shouldAutoSync(
            { feedUrl: FEED_URL_1, lastSyncedAt, lastError },
            now,
            now - 60_000,
          ),
        ).toBe(true)
      }
    }

    expect(
      shouldAutoSync(
        {
          feedUrl: FEED_URL_1,
          lastSyncedAt: now - 30 * 60 * 1000 - 1,
          lastError: null,
        },
        now,
        null,
      ),
    ).toBe(true)
    expect(
      shouldAutoSync(
        {
          feedUrl: FEED_URL_1,
          lastSyncedAt: now - 1000,
          lastError: { kind: "network", message: "offline" },
        },
        now,
        now - 60_000,
      ),
    ).toBe(true)
    expect(
      shouldAutoSync(
        {
          feedUrl: FEED_URL_1,
          lastSyncedAt: now - 1000,
          lastError: { kind: "network", message: "offline" },
        },
        now,
        now - 59_999,
      ),
    ).toBe(false)
    expect(
      shouldAutoSync(
        {
          feedUrl: FEED_URL_1,
          lastSyncedAt: null,
          lastError: { kind: "notFound", message: "gone" },
        },
        now,
        null,
      ),
    ).toBe(false)
    expect(
      shouldAutoSync(
        {
          feedUrl: FEED_URL_1,
          lastSyncedAt: now - 31 * 60 * 1000,
          lastError: { kind: "notFound", message: "gone" },
        },
        now,
        null,
      ),
    ).toBe(false)
    for (const lastSyncedAt of cachedAtValues) {
      expect(
        shouldAutoSync(
          {
            feedUrl: FEED_URL_1,
            lastSyncedAt,
            lastError: { kind: "notFound", message: "gone" },
          },
          now,
          now - 60_000,
        ),
      ).toBe(false)
    }
  })

  it("does not auto-sync before hydration", () => {
    const { storage } = createStorage(undefined, true)
    const store = coupleStore.create(storage)
    store.actions.applySettings({ feedUrl: FEED_URL_1 })
    const fetchEvents = vi.fn(async () => ({ ok: true as const, events: [] }))
    const controller = createSyncController(store, { fetchEvents })

    expect(store.hydrated.getSnapshot()).toBe(false)
    controller.maybeAutoSync()
    expect(fetchEvents).not.toHaveBeenCalled()

    controller.dispose()
    store.dispose()
  })

  it("auto-syncs a hydrated non-notFound error and skips notFound", async () => {
    const store = createBoundStore()
    store.actions.setSyncError({ kind: "network", message: "offline" })
    const fetchEvents = vi.fn(async () => ({ ok: true as const, events: [] }))
    const controller = createSyncController(store, {
      fetchEvents,
      now: () => 5000,
    })

    controller.maybeAutoSync()
    await waitFor(() => expect(fetchEvents).toHaveBeenCalledTimes(1))
    expect(store.source.getSnapshot().lastError).toBeNull()

    store.actions.setSyncError({ kind: "notFound", message: "gone" })
    controller.maybeAutoSync()
    expect(fetchEvents).toHaveBeenCalledTimes(1)
  })

  it("reuses the exact in-flight Promise for concurrent syncNow calls", async () => {
    const store = createBoundStore()
    const pending = deferred<{ readonly ok: true; readonly events: [] }>()
    const fetchEvents = vi.fn(() => pending.promise)
    const controller = createSyncController(store, { fetchEvents })

    const first = controller.syncNow()
    const second = controller.syncNow()
    expect(second).toBe(first)
    expect(fetchEvents).toHaveBeenCalledTimes(1)

    pending.resolve({ ok: true, events: [] })
    await first
  })

  it("aborts and ignores an old feed request after changing links", async () => {
    const store = createBoundStore()
    const requests: Array<{
      readonly url: string
      readonly signal?: AbortSignal
      readonly pending: ReturnType<typeof deferred<{ ok: true; events: CoupleEvent[] }>>
    }> = []
    const fetchEvents = vi.fn((url: string, options?: { signal?: AbortSignal }) => {
      const pending = deferred<{ ok: true; events: CoupleEvent[] }>()
      requests.push({ url, signal: options?.signal, pending })
      return pending.promise
    })
    const controller = createSyncController(store, { fetchEvents })

    const oldSync = controller.syncNow()
    await controller.saveSettings({ feedUrl: FEED_URL_2 })
    await waitFor(() => expect(requests).toHaveLength(2))

    expect(requests[0]?.signal?.aborted).toBe(true)
    requests[1]?.pending.resolve({
      ok: true,
      events: [makeEvent({ uid: "new", title: "新链接课程" })],
    })
    await waitFor(() =>
      expect(store.source.getSnapshot().events[0]?.title).toBe("新链接课程"),
    )

    requests[0]?.pending.resolve({
      ok: true,
      events: [makeEvent({ uid: "old", title: "旧链接课程" })],
    })
    await oldSync
    expect(store.source.getSnapshot().events.map((event) => event.title)).toEqual([
      "新链接课程",
    ])
  })

  it("does not write back after unbind or dispose", async () => {
    const store = createBoundStore()
    const first = deferred<{ ok: true; events: CoupleEvent[] }>()
    const fetchEvents = vi.fn(() => first.promise)
    const controller = createSyncController(store, { fetchEvents })

    const sync = controller.syncNow()
    controller.unbind()
    first.resolve({ ok: true, events: [makeEvent({ title: "不应写回" })] })
    await sync
    expect(store.source.getSnapshot()).toEqual(coupleStore.spec.init())

    store.actions.applySettings({ feedUrl: FEED_URL_1 })
    const second = deferred<{ ok: true; events: CoupleEvent[] }>()
    fetchEvents.mockImplementationOnce(() => second.promise)
    const secondSync = controller.syncNow()
    controller.dispose()
    second.resolve({ ok: true, events: [makeEvent({ title: "销毁后不应写回" })] })
    await secondSync
    expect(store.source.getSnapshot().events).toEqual([])
  })

  it("cancels bindAndSync without writing when disposed while pending", async () => {
    const store = coupleStore.create()
    const pending = deferred<{
      readonly ok: true
      readonly events: CoupleEvent[]
    }>()
    const fetchEvents = vi.fn(() => pending.promise)
    const controller = createSyncController(store, { fetchEvents })

    const binding = controller.bindAndSync(FEED_URL_1, "小橙")
    expect(fetchEvents).toHaveBeenCalledTimes(1)
    controller.dispose()
    pending.resolve({
      ok: true,
      events: [makeEvent({ title: "销毁后不应绑定" })],
    })

    await expect(binding).resolves.toEqual({
      ok: false,
      syncError: {
        kind: "network",
        message: "Calendar sync was cancelled",
      },
    })
    expect(store.source.getSnapshot()).toEqual(coupleStore.spec.init())
  })

  it("validates before binding, only writes on success, and supports offline binding", async () => {
    const store = coupleStore.create()
    const successFetch = vi.fn(async () => ({
      ok: true as const,
      events: [makeEvent({ title: "首次绑定课程" })],
    }))
    const controller = createSyncController(store, {
      fetchEvents: successFetch,
      now: () => 9000,
    })

    const invalid = await controller.bindAndSync("https://example.com/feed", "TA")
    expect(invalid).toEqual({ ok: false, reason: "unsupportedHost" })
    expect(store.source.getSnapshot().feedUrl).toBe("")

    const success = await controller.bindAndSync(
      FEED_URL_1.replace("https://", "webcal://"),
      "小橙",
    )
    expect(success).toEqual({ ok: true })
    expect(store.source.getSnapshot()).toMatchObject({
      feedUrl: FEED_URL_1,
      partnerName: "小橙",
      events: [{ title: "首次绑定课程" }],
      lastSyncedAt: 9000,
      lastError: null,
    })
  })

  it("keeps the form state untouched on bind failure and saves offline when requested", async () => {
    const store = coupleStore.create()
    const failure: SyncError = {
      kind: "notFound",
      status: 404,
      message: "gone",
    }
    const controller = createSyncController(store, {
      fetchEvents: vi.fn(async () => ({ ok: false as const, error: failure })),
    })

    const failed = await controller.bindAndSync(FEED_URL_1, "小橙")
    expect(failed).toEqual({ ok: false, syncError: failure })
    expect(store.source.getSnapshot().feedUrl).toBe("")
    expect(store.source.getSnapshot().events).toEqual([])

    const offline = await controller.bindOffline(FEED_URL_1, "小橙", failure)
    expect(offline).toEqual({ ok: true })
    expect(store.source.getSnapshot()).toMatchObject({
      feedUrl: FEED_URL_1,
      partnerName: "小橙",
      events: [],
      lastError: failure,
    })
  })

  it("only starts a new sync when the normalized feed URL changes", async () => {
    const store = createBoundStore()
    const fetchEvents = vi.fn(async () => ({ ok: true as const, events: [] }))
    const controller = createSyncController(store, { fetchEvents })

    await controller.saveSettings({ partnerName: "新昵称" })
    await controller.saveSettings({ feedUrl: FEED_URL_1 })
    expect(fetchEvents).not.toHaveBeenCalled()
    expect(store.source.getSnapshot()).toMatchObject({
      partnerName: "新昵称",
    })
  })

  it("clears a stale notFound error after a link change and auto-syncs after restart", async () => {
    const { storage } = createStorage()
    const store = coupleStore.create(storage)
    await waitFor(() => expect(store.hydrated.getSnapshot()).toBe(true))

    const notFound: SyncError = {
      kind: "notFound",
      status: 404,
      message: "gone",
    }
    const firstController = createSyncController(store)
    await firstController.bindOffline(FEED_URL_1, "TA", notFound)

    const pending = deferred<{
      readonly ok: true
      readonly events: CoupleEvent[]
    }>()
    const fetchEvents = vi.fn(() => pending.promise)
    const secondController = createSyncController(store, { fetchEvents })
    await secondController.saveSettings({ feedUrl: FEED_URL_2 })
    expect(store.source.getSnapshot()).toMatchObject({
      feedUrl: FEED_URL_2,
      lastError: null,
    })

    secondController.dispose()
    pending.resolve({ ok: true, events: [makeEvent({ title: "不应写回" })] })
    await waitFor(async () => {
      const raw = await storage.local.getItem("couple-schedule")
      expect(JSON.parse(raw ?? "{}")).toMatchObject({
        state: { feedUrl: FEED_URL_2, lastError: null },
      })
    })

    const restored = coupleStore.create(storage)
    await waitFor(() => expect(restored.hydrated.getSnapshot()).toBe(true))
    const restartFetch = vi.fn(async () => ({
      ok: true as const,
      events: [makeEvent({ title: "重启后同步" })],
    }))
    const restartedController = createSyncController(restored, {
      fetchEvents: restartFetch,
    })
    restartedController.maybeAutoSync()
    await waitFor(() => expect(restartFetch).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(restored.source.getSnapshot().events[0]?.title).toBe("重启后同步"),
    )

    firstController.dispose()
    restartedController.dispose()
    store.dispose()
    restored.dispose()
  })
})

describe("schedule bridge", () => {
  const calendar: ScheduleCalendarContext = {
    termStartDate: "2026-12-14",
    periods: [
      { section: 1, startTime: "08:00", endTime: "08:45" },
      { section: 2, startTime: "09:00", endTime: "09:45" },
    ],
  }

  it("expands dated, recurring, weekly, period-based, and time-based entries", () => {
    const entries = [
      makeEntry({
        id: "dated-in",
        title: "单次日程",
        category: "personal",
        date: "2026-12-21",
        weekDay: 1,
        time: { startMinute: 480, endMinute: 540 },
        location: " 图书馆 ",
        subtitle: "自习",
        deliveryMode: "online",
        metadata: { seatNumber: "A12" },
        note: "带资料",
      }),
      makeEntry({
        id: "dated-out",
        title: "范围外",
        date: "2026-12-25",
        weekDay: 5,
        time: { startMinute: 480, endMinute: 540 },
      }),
      makeEntry({
        id: "week-two",
        title: "第二周课程",
        weekDay: 2,
        weekList: [2],
        time: { startMinute: 600, endMinute: 660 },
      }),
      makeEntry({
        id: "empty-week-list",
        title: "空周列表",
        weekDay: 1,
        weekList: [],
        time: { startMinute: 600, endMinute: 660 },
      }),
      makeEntry({
        id: "every-week",
        title: "每周课程",
        weekDay: 1,
        time: { startMinute: 720, endMinute: 780 },
      }),
      makeEntry({
        id: "sections",
        title: "节次课程",
        weekDay: 2,
        sections: { startSection: 1, endSection: 2 },
      }),
      makeEntry({
        id: "time-priority",
        title: "时间优先",
        weekDay: 3,
        time: { startMinute: 720, endMinute: 780 },
        sections: { startSection: 1, endSection: 2 },
      }),
      makeEntry({
        id: "recurring-exam",
        title: "循环考试",
        category: "exam",
        weekDay: 2,
        time: { startMinute: 840, endMinute: 900 },
      }),
    ]
    const snapshot = makeSnapshot(entries, calendar)

    const result = extractMySchedule(
      snapshot,
      { startDate: "2026-12-21", endDate: "2026-12-23" },
      { now: new Date(2026, 11, 22), includeExams: true },
    )

    expect(result.available).toBe(true)
    expect(result.events.map((event) => `${event.uid}:${event.date}`)).toEqual([
      "dated-in:2026-12-21",
      "every-week:2026-12-21",
      "sections:2026-12-22",
      "week-two:2026-12-22",
      "recurring-exam:2026-12-22",
      "time-priority:2026-12-23",
    ])
    expect(result.events.find((event) => event.uid === "dated-in")).toMatchObject({
      title: "单次日程",
      category: "event",
      location: "图书馆",
      description: "自习 · 线上 · 座位 A12 · 带资料",
      startMinute: 480,
      endMinute: 540,
      owner: "me",
    })
    expect(result.events.find((event) => event.uid === "sections")).toMatchObject({
      startMinute: 480,
      endMinute: 585,
    })
    expect(result.events.find((event) => event.uid === "time-priority")).toMatchObject({
      startMinute: 720,
      endMinute: 780,
    })

    const withoutExams = extractMySchedule(
      snapshot,
      { startDate: "2026-12-21", endDate: "2026-12-23" },
      { now: new Date(2026, 11, 22), includeExams: false },
    )
    expect(withoutExams.events.some((event) => event.category === "exam")).toBe(false)
  })

  it("infers term start from currentWeek for weekly entries", () => {
    const inferredCalendar: ScheduleCalendarContext = {
      currentWeek: 3,
      periods: [],
    }
    const snapshot = makeSnapshot(
      [
        makeEntry({
          id: "week-three",
          title: "第三周",
          weekDay: 3,
          weekList: [3],
          time: { startMinute: 480, endMinute: 540 },
        }),
        makeEntry({
          id: "week-two-wrong",
          title: "第二周",
          weekDay: 3,
          weekList: [2],
          time: { startMinute: 540, endMinute: 600 },
        }),
        makeEntry({
          id: "dated-exam",
          title: "高数考试",
          category: "exam",
          date: "2026-12-22",
          weekDay: 2,
          time: { startMinute: 600, endMinute: 720 },
        }),
        makeEntry({
          id: "recurring-exam",
          title: "无日期考试",
          category: "exam",
          weekDay: 2,
          time: { startMinute: 600, endMinute: 720 },
        }),
        makeEntry({
          id: "exam-without-time",
          title: "无时间考试",
          category: "exam",
          date: "2026-12-23",
          weekDay: 3,
        }),
      ],
      inferredCalendar,
    )

    const scheduled = extractMySchedule(
      snapshot,
      { startDate: "2026-12-21", endDate: "2026-12-23" },
      { now: new Date(2026, 11, 23) },
    )
    expect(scheduled.events.map((event) => event.uid)).toEqual([
      "recurring-exam",
      "dated-exam",
      "week-three",
    ])
    expect(extractMySchedule(undefined, {
      startDate: "2026-12-21",
      endDate: "2026-12-23",
    })).toEqual({ available: false, events: [] })
  })

  it("localizes online and seat labels in schedule descriptions", () => {
    const labels = { online: "Online", seatPrefix: "Seat" }
    const snapshot = makeSnapshot([
      makeEntry({
        id: "localized-course",
        title: "Algorithms",
        date: "2026-12-21",
        weekDay: 1,
        time: { startMinute: 480, endMinute: 540 },
        subtitle: "Lecture",
        deliveryMode: "online",
        metadata: { seatNumber: "A12" },
        note: "Bring notes",
      }),
      makeEntry({
        id: "localized-exam",
        title: "Final",
        category: "exam",
        date: "2026-12-22",
        weekDay: 2,
        time: { startMinute: 600, endMinute: 720 },
        deliveryMode: "online",
        metadata: { seatNumber: "B7" },
      }),
    ])

    const scheduled = extractMySchedule(
      snapshot,
      { startDate: "2026-12-21", endDate: "2026-12-23" },
      { now: new Date(2026, 11, 21), labels },
    )
    const course = scheduled.events.find((event) => event.uid === "localized-course")
    expect(course?.description).toBe("Lecture · Online · Seat A12 · Bring notes")
    expect(course?.description).not.toContain("线上")
    expect(course?.description).not.toContain("座位")

    const exam = scheduled.events.find((event) => event.uid === "localized-exam")
    expect(exam?.description).toBe("Online · Seat B7")
    expect(exam?.description).not.toContain("线上")
    expect(exam?.description).not.toContain("座位")
  })
})

describe("event logic", () => {
  it("calculates date helpers, status, next event, nearest exam, and grouping", () => {
    expect(startOfWeekMonday("2026-12-24")).toBe("2026-12-21")
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(formatMinutes(480)).toBe("08:00")
    expect(formatMinutes(1440)).toBe("24:00")
    expect(formatTimeRange(480, 580)).toBe("08:00-09:40")

    const now = new Date(2026, 11, 21, 9, 59)
    const current = makeEvent({
      uid: "current",
      title: "当前课程",
      category: "event",
      startMinute: 9 * 60,
      endMinute: 10 * 60,
    })
    expect(getPartnerStatus([current], now)).toEqual({
      kind: "busy",
      event: current,
      remainingMinutes: 1,
    })
    const currentExam = makeEvent({
      uid: "current-exam",
      title: "期末考试",
      category: "exam",
      startMinute: 9 * 60,
      endMinute: 10 * 60,
    })
    expect(getPartnerStatus([currentExam], now)).toEqual({
      kind: "busy",
      event: currentExam,
      remainingMinutes: 1,
    })
    expect(getPartnerStatus([], now)).toEqual({ kind: "free" })

    const laterToday = makeEvent({
      uid: "later",
      title: "稍后课程",
      startMinute: 11 * 60,
      endMinute: 12 * 60,
    })
    const tomorrow = makeEvent({
      uid: "tomorrow",
      title: "明天课程",
      date: "2026-12-22",
      startMinute: 8 * 60,
      endMinute: 9 * 60,
    })
    expect(
      getNextPartnerEvent([tomorrow, laterToday, current], now)?.uid,
    ).toBe("later")

    const endedExam = makeEvent({
      uid: "ended-exam",
      title: "已结束考试",
      category: "exam",
      date: "2026-12-20",
      startMinute: 9 * 60,
      endMinute: 10 * 60,
    })
    const upcomingExam = makeEvent({
      uid: "upcoming-exam",
      title: "即将考试",
      category: "exam",
      startMinute: 11 * 60,
      endMinute: 12 * 60,
    })
    expect(
      getNearestPartnerExam([endedExam, upcomingExam], now)?.uid,
    ).toBe("upcoming-exam")

    const grouped = groupExams(
      [
        { ...endedExam, owner: "partner" },
        { ...upcomingExam, owner: "partner" },
        {
          ...makeEvent({
            uid: "later-exam",
            title: "后天考试",
            category: "exam",
            date: "2026-12-23",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
          owner: "me",
        },
      ],
      now,
    )
    expect(grouped.upcoming.map((item) => [item.event.uid, item.countdownDays])).toEqual([
      ["upcoming-exam", 0],
      ["later-exam", 2],
    ])
    expect(grouped.ended.map((item) => item.event.uid)).toEqual(["ended-exam"])
  })

  it("resolves dynamic day windows without current-time expansion and lays out overlapping lanes", () => {
    const early = makeDisplay("partner", {
      uid: "early",
      date: "2026-12-21",
      startMinute: 7 * 60 + 10,
      endMinute: 8 * 60,
    })
    const lateAfternoon = makeDisplay("partner", {
      uid: "late-afternoon",
      date: "2026-12-21",
      startMinute: 16 * 60,
      endMinute: 17 * 60 + 15,
    })
    const lateNight = makeDisplay("partner", {
      uid: "late-night",
      date: "2026-12-21",
      startMinute: 22 * 60,
      endMinute: 22 * 60 + 26,
    })
    const earlyAfternoon = makeDisplay("partner", {
      uid: "early-afternoon",
      date: "2026-12-21",
      startMinute: 12 * 60,
      endMinute: 13 * 60,
    })

    expect(resolveDayWindow([])).toEqual({
      startMinute: 480,
      endMinute: 1080,
    })
    expect(resolveDayWindow([early])).toEqual({
      startMinute: 7 * 60,
      endMinute: 14 * 60,
    })
    expect(resolveDayWindow([lateAfternoon])).toEqual({
      startMinute: 8 * 60,
      endMinute: 18 * 60,
    })
    expect(resolveDayWindow([lateNight])).toEqual({
      startMinute: 8 * 60,
      endMinute: 23 * 60,
    })
    expect(resolveDayWindow([earlyAfternoon])).toEqual({
      startMinute: 8 * 60,
      endMinute: 14 * 60,
    })

    const mine = makeDisplay("me", {
      uid: "mine",
      startMinute: 480,
      endMinute: 600,
    })
    const partner = makeDisplay("partner", {
      uid: "partner",
      startMinute: 540,
      endMinute: 660,
    })
    const lanes = layoutDayLanes([partner, mine], 480, 720)
    expect(lanes.find((lane) => lane.event.owner === "me")).toMatchObject({
      lane: 0,
      laneCount: 2,
      leftPercent: 0,
      widthPercent: 50,
      topPercent: 0,
      heightPercent: 50,
    })
    expect(lanes.find((lane) => lane.event.owner === "partner")).toMatchObject({
      lane: 1,
      laneCount: 2,
      leftPercent: 50,
      widthPercent: 50,
      topPercent: 25,
      heightPercent: 50,
    })

    const sameOwnerA = makeDisplay("me", {
      uid: "same-owner-a",
      startMinute: 480,
      endMinute: 600,
    })
    const sameOwnerB = makeDisplay("me", {
      uid: "same-owner-b",
      startMinute: 540,
      endMinute: 660,
    })
    const sameOwnerC = makeDisplay("me", {
      uid: "same-owner-c",
      startMinute: 600,
      endMinute: 720,
    })
    expect(layoutDayLanes([sameOwnerA, sameOwnerB, sameOwnerC], 480, 720)).toMatchObject([
      {
        event: { uid: "same-owner-a" },
        lane: 0,
        laneCount: 2,
        leftPercent: 0,
        widthPercent: 50,
      },
      {
        event: { uid: "same-owner-b" },
        lane: 1,
        laneCount: 2,
        leftPercent: 50,
        widthPercent: 50,
      },
      {
        event: { uid: "same-owner-c" },
        lane: 0,
        laneCount: 2,
        leftPercent: 0,
        widthPercent: 50,
      },
    ])

    const clipped = makeDisplay("partner", {
      uid: "clipped",
      startMinute: 450,
      endMinute: 540,
    })
    expect(layoutDayLanes([clipped], 480, 600)[0]).toMatchObject({
      widthPercent: 100,
      topPercent: 0,
      heightPercent: 50,
    })

    const touchingA = makeDisplay("me", {
      uid: "touch-a",
      startMinute: 480,
      endMinute: 540,
    })
    const touchingB = makeDisplay("partner", {
      uid: "touch-b",
      startMinute: 540,
      endMinute: 600,
    })
    expect(layoutDayLanes([touchingA, touchingB], 480, 600)).toMatchObject([
      { widthPercent: 100 },
      { widthPercent: 100 },
    ])
  })

  it("builds unique keys for split midnight fragments", () => {
    const first = makeDisplay("partner", { uid: "same", date: "2026-12-21" })
    const second = makeDisplay("partner", { uid: "same", date: "2026-12-22" })
    expect(eventKey(first)).not.toBe(eventKey(second))
  })
})

describe("setup and summary UI", () => {
  it("shows inline validation without accent picker, and keeps the form mounted while syncing", async () => {
    const pending = deferred<BindResult>()
    const onSubmit = vi.fn(() => pending.promise)
    const { rerender } = render(
      <SetupGuide t={t} onSubmit={onSubmit} onSaveAnyway={vi.fn(async () => {})} />,
    )

    expect(screen.getByText("把 TA 的课表装进口袋")).toBeTruthy()
    expect(screen.queryAllByRole("radio")).toHaveLength(0)
    fireEvent.change(screen.getByLabelText("Orahako 订阅链接"), {
      target: { value: "https://example.com/feed" },
    })
    fireEvent.click(screen.getByRole("button", { name: "绑定并同步" }))
    expect(await screen.findByText("同步中…")).toBeTruthy()
    expect(screen.getByLabelText("Orahako 订阅链接")).toBeTruthy()

    await act(async () => {
      pending.resolve({ ok: false, reason: "unsupportedHost" })
      await pending.promise
    })
    expect(await screen.findByText("仅支持 orahako.welain.com 的官方订阅链接")).toBeTruthy()

    rerender(
      <SetupGuide
        t={t}
        onSubmit={async () => ({
          ok: false,
          syncError: { kind: "notFound", status: 404, message: "gone" },
        })}
        onSaveAnyway={vi.fn(async () => {})}
      />,
    )
  })

  it("offers offline binding after a first-fetch failure", async () => {
    const syncError: SyncError = { kind: "notFound", status: 404, message: "gone" }
    const onSaveAnyway = vi.fn(
      async (_input: SetupInput, _error: SyncError) => {},
    )
    render(
      <SetupGuide
        t={t}
        onSubmit={async () => ({ ok: false, syncError })}
        onSaveAnyway={onSaveAnyway}
      />,
    )
    fireEvent.change(screen.getByLabelText("Orahako 订阅链接"), {
      target: { value: FEED_URL_1 },
    })
    fireEvent.click(screen.getByRole("button", { name: "绑定并同步" }))
    expect(
      await screen.findByText("订阅链接已失效或对方已重置，请联系 TA 重新复制链接"),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "先保存链接，稍后重试" }))
    await waitFor(() => expect(onSaveAnyway).toHaveBeenCalledTimes(1))
    expect(onSaveAnyway.mock.calls[0]?.[0]).toMatchObject({
      rawUrl: FEED_URL_1,
      partnerName: "TA",
    })
    expect(onSaveAnyway.mock.calls[0]?.[1]).toEqual(syncError)
  })

  it("renders partner status for non-exam events and exposes retry/settings actions", () => {
    const now = new Date(2026, 11, 21, 9, 30)
    const onRetry = vi.fn()
    const onOpenSettings = vi.fn()
    const { rerender } = render(
      <SummaryCard
        t={t}
        partnerName="小橙"
        events={[
          makeEvent({
            uid: "active-course",
            title: "数据结构",
            location: "A101",
            startMinute: 540,
            endMinute: 600,
          }),
          makeEvent({
            uid: "next-course",
            title: "操作系统",
            location: "B202",
            startMinute: 630,
            endMinute: 720,
          }),
        ]}
        now={now}
        lastError={null}
        lastSyncedAt={now.getTime()}
        syncing={false}
        onRetry={onRetry}
        onOpenSettings={onOpenSettings}
      />,
    )
    expect(screen.getByText("小橙正在上课")).toBeTruthy()
    expect(screen.getByText("剩余 30 分钟")).toBeTruthy()
    expect(screen.getByText("数据结构")).toBeTruthy()
    expect(screen.getByText("A101")).toBeTruthy()
    expect(screen.getByText("09:00 - 10:00")).toBeTruthy()
    expect(screen.getByTestId("summary-sync-time").textContent).toBe("09:30 同步")
    expect(screen.getByTestId("summary-progress-bar").style.width).toBe("50%")
    expect(screen.getByText("下一节课")).toBeTruthy()
    expect(screen.getByText("操作系统")).toBeTruthy()
    const courseCard = screen.getByTestId("summary-card")
    expect(courseCard.className).toContain("bg-card")
    expect(courseCard.className).toContain("border-border/70")
    expect(courseCard.className).not.toContain("bg-white!")
    const busyCardClass = courseCard.className
    const courseIcon = screen.getByTestId("summary-status-icon")
    expect(courseIcon.className).toContain("bg-primary/15")

    rerender(
      <SummaryCard
        t={t}
        partnerName="小橙"
        events={[]}
        now={now}
        lastError={{ kind: "network", message: "offline" }}
        lastSyncedAt={now.getTime() - 1000}
        syncing={false}
        onRetry={onRetry}
        onOpenSettings={onOpenSettings}
      />,
    )
    const idleStatus = screen.getByText("当前无课")
    const freeCard = screen.getByTestId("summary-card")
    expect(freeCard.className).toBe(busyCardClass)
    expect(freeCard.className).not.toContain("#ECFDF5")
    expect(freeCard.className).not.toContain("#D1FAE5")
    const freeIcon = screen.getByTestId("summary-status-icon")
    expect(freeIcon.className).toContain("bg-[#D1FAE5]")
    expect(freeIcon.className).toContain("dark:bg-[#14533D]")
    const freeIconGlyph = screen.getByTestId("summary-status-icon-glyph")
    const freeIconGlyphClass = freeIconGlyph.getAttribute("class") ?? ""
    expect(freeIconGlyphClass).toContain("text-[#059669]")
    expect(freeIconGlyphClass).toContain("dark:text-[#34D399]")
    expect(idleStatus.className).toContain("text-[#065F46]")
    expect(idleStatus.className).toContain("dark:text-[#A7F3D0]")
    expect(
      screen.getByText("网络连接失败，已保留上次同步的课表"),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "重试" }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }))
    expect(onOpenSettings).toHaveBeenCalledTimes(1)
  })

  it("shows only the countdown pill with urgency styling and strips prefixes in the nearest exam block", () => {
    const now = new Date(2026, 11, 21, 9, 30)
    render(
      <SummaryCard
        t={t}
        partnerName="小橙"
        events={[
          makeEvent({
            uid: "nearest-exam",
            title: "【考试】期末考试",
            category: "exam",
            date: "2026-12-23",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
        ]}
        now={now}
        lastError={null}
        lastSyncedAt={now.getTime()}
        syncing={false}
        onRetry={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    )
    expect(screen.queryByText("最近考试")).toBeNull()
    expect(screen.queryByText(/【考试】/)).toBeNull()
    expect(screen.getByText("下一场考试")).toBeTruthy()
    expect(screen.getByText("期末考试")).toBeTruthy()
    const countdown = screen.getByTestId("summary-exam-countdown")
    expect(countdown.textContent).toBe("2 天后")
    expect(countdown.className).toContain("bg-[#FEF3C7]")
    expect(countdown.className).toContain("text-[#B45309]")
  })

  it("renders the active exam status and shows the next exam in the lower strip", () => {
    const now = new Date(2026, 11, 21, 9, 30)
    render(
      <SummaryCard
        t={t}
        partnerName="小橙"
        events={[
          makeEvent({
            uid: "active-exam",
            title: "【考试】期末考试",
            category: "exam",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
          makeEvent({
            uid: "next-exam",
            title: "【考试】线性代数",
            category: "exam",
            date: "2026-12-26",
            startMinute: 14 * 60,
            endMinute: 16 * 60,
          }),
        ]}
        now={now}
        lastError={null}
        lastSyncedAt={now.getTime()}
        syncing={false}
        onRetry={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    )
    expect(screen.getByText("小橙正在考试")).toBeTruthy()
    expect(screen.getByText("期末考试")).toBeTruthy()
    expect(screen.getByText("剩余 30 分钟")).toBeTruthy()
    expect(screen.getByText("下一场考试")).toBeTruthy()
    expect(screen.getByText("线性代数")).toBeTruthy()
    expect(screen.getByText("5 天后")).toBeTruthy()
    expect(screen.queryByText(/【考试】/)).toBeNull()
    const examCard = screen.getByTestId("summary-card")
    expect(examCard.className).toContain("bg-card")
    expect(examCard.className).toContain("border-border/70")
    const examIcon = screen.getByTestId("summary-status-icon")
    expect(examIcon.className).toContain("bg-destructive/15")
    expect(screen.getByTestId("summary-progress-bar").className).toContain(
      "bg-destructive",
    )
  })
})

describe("day compare and details UI", () => {
  function DayHarness({
    scheduleAvailable,
    myEvents,
    partnerEvents,
    selectedDate = "2026-12-21",
    today = "2026-12-21",
    now = new Date(2026, 11, 21, 8, 0),
  }: {
    readonly scheduleAvailable: boolean
    readonly myEvents: readonly DisplayEvent[]
    readonly partnerEvents: readonly DisplayEvent[]
    readonly selectedDate?: string
    readonly today?: string
    readonly now?: Date
  }) {
    const [detail, setDetail] = useState<DisplayEvent | null>(null)
    const partnerExams = partnerEvents.filter(
      (event) => event.category === "exam",
    )
    return (
      <>
        <DayCompareView
          t={t}
          selectedDate={selectedDate}
          today={today}
          now={now}
          partnerName="小橙"
          myEvents={myEvents}
          partnerEvents={partnerEvents}
          partnerExams={partnerExams}
          scheduleAvailable={scheduleAvailable}
          onSelectDate={vi.fn()}
          onOpenDetail={setDetail}
        />
        <EventDetailModal
          t={t}
          event={detail}
          partnerName="小橙"
          onClose={() => setDetail(null)}
        />
      </>
    )
  }

  it("renders both owners and opens the event detail modal", () => {
    const myEvent = makeDisplay("me", {
      uid: "my-event",
      title: "我的日程",
      startMinute: 9 * 60,
      endMinute: 11 * 60,
    })
    const partnerEvent = makeDisplay("partner", {
      uid: "partner-event",
      title: "TA 的课程",
      category: "course",
      startMinute: 10 * 60,
      endMinute: 11 * 60,
    })
    render(
      <DayHarness
        scheduleAvailable
        myEvents={[myEvent]}
        partnerEvents={[partnerEvent]}
      />,
    )

    expect(screen.getByText("我的日程")).toBeTruthy()
    expect(screen.getByText("TA 的课程")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: /TA 的课程/ }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("TA 的课程")).toBeTruthy()
    expect(within(dialog).getByText("课程")).toBeTruthy()
  })

  it("hides the course/exam category badge for generic event entries", () => {
    render(
      <EventDetailModal
        t={t}
        event={makeDisplay("partner", {
          title: "普通日程",
          category: "event",
        })}
        partnerName="小橙"
        onClose={vi.fn()}
      />,
    )
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("普通日程")).toBeTruthy()
    expect(within(dialog).queryByText("课程")).toBeNull()
    expect(within(dialog).queryByText("考试")).toBeNull()
  })

  it("degrades to a single partner column when schedule is unavailable", () => {
    render(
      <DayHarness
        scheduleAvailable={false}
        myEvents={[makeDisplay("me", { title: "我的课程" })]}
        partnerEvents={[makeDisplay("partner", { title: "TA 的课程" })]}
      />,
    )
    expect(screen.queryByText("我的课程")).toBeNull()
    expect(screen.getByText("TA 的课程")).toBeTruthy()
  })

  it("positions each owner by real minutes in a shared hour window", () => {
    render(
      <DayHarness
        scheduleAvailable
        now={new Date(2026, 11, 21, 9, 30)}
        myEvents={[
          makeDisplay("me", {
            uid: "mine-offset",
            title: "我的偏移课程",
            startMinute: 8 * 60 + 30,
            endMinute: 9 * 60 + 30,
          }),
        ]}
        partnerEvents={[
          makeDisplay("partner", {
            uid: "partner-offset",
            title: "TA 的偏移课程",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
        ]}
      />,
    )

    expect(screen.getAllByText("08:00").length).toBeGreaterThan(0)
    expect(screen.getAllByText("10:00").length).toBeGreaterThan(0)
    expect(screen.getByTestId("current-time-line").className).toContain(
      "z-[5]",
    )
    const mine = screen.getByRole("button", { name: /我的偏移课程/ })
    const partner = screen.getByRole("button", { name: /TA 的偏移课程/ })
    expect(mine.className).toContain("z-10")
    expect(partner.className).toContain("z-10")
    expect(mine.style.left).toBe("0%")
    expect(mine.style.width).toBe("100%")
    expect(partner.style.left).toBe("0%")
    expect(partner.style.width).toBe("100%")
    expect(parseFloat(mine.style.top)).toBeCloseTo((30 / 360) * 100)
    expect(parseFloat(partner.style.top)).toBeCloseTo((60 / 360) * 100)
    expect(
      screen.getByText("我的偏移课程").closest("button")?.parentElement
        ?.getAttribute("data-owner-column"),
    ).toBe("me")
    expect(
      screen.getByText("TA 的偏移课程").closest("button")?.parentElement
        ?.getAttribute("data-owner-column"),
    ).toBe("partner")
  })

  it("draws aligned hour grid lines only in the timeline and keeps the exam rail sticky", () => {
    const { container } = render(
      <DayHarness
        scheduleAvailable
        myEvents={[
          makeDisplay("me", {
            uid: "grid-my-course",
            startMinute: 8 * 60 + 30,
            endMinute: 9 * 60 + 30,
          }),
        ]}
        partnerEvents={[
          makeDisplay("partner", {
            uid: "grid-partner-course",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
          makeDisplay("partner", {
            uid: "grid-partner-exam",
            title: "网格考试",
            category: "exam",
            date: "2026-12-22",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
        ]}
      />,
    )

    const timeline = screen.getByTestId("day-timeline")
    const labels = within(timeline).getAllByTestId("hour-time-label")
    const gridLines = within(timeline).getAllByTestId("hour-grid-line")
    expect(labels).toHaveLength(7)
    expect(gridLines).toHaveLength(7)
    for (const [index, line] of gridLines.entries()) {
      expect(line.className).toContain("inset-x-0")
      expect(line.className).toContain("border-t")
      expect(line.className).toContain("border-[rgba(15,23,42,0.045)]")
      expect(line.className).toContain("dark:border-[rgba(255,255,255,0.06)]")
      expect(labels[index]?.style.top).toBe(line.style.top)
      expect(labels[index]?.className).toContain("-translate-y-1/2")
    }
    expect(timeline.parentElement?.className).toContain("space-y-2")

    const aside = container.querySelector("aside")
    expect(aside).toBeTruthy()
    expect(aside?.className).toContain("sticky")
    expect(aside?.className).toContain("top-3")
    expect(aside?.className).toContain("self-start")
    expect(aside?.className).toContain("overflow-x-clip")
    expect(aside?.className).not.toContain("overflow-hidden")
    expect(within(aside!).queryAllByTestId("hour-grid-line")).toHaveLength(0)

    let ancestor = aside?.parentElement ?? null
    while (ancestor) {
      expect(ancestor.className).not.toContain("overflow-hidden")
      ancestor = ancestor.parentElement
    }
  })

  it("hides the current time line outside the dynamic window or on another day", () => {
    const { unmount } = render(
      <DayHarness
        scheduleAvailable
        now={new Date(2026, 11, 21, 22, 0)}
        myEvents={[
          makeDisplay("me", {
            uid: "outside-window",
            startMinute: 16 * 60,
            endMinute: 17 * 60 + 15,
          }),
        ]}
        partnerEvents={[]}
      />,
    )
    expect(screen.queryByTestId("current-time-line")).toBeNull()
    unmount()

    render(
      <DayHarness
        scheduleAvailable
        selectedDate="2026-12-22"
        today="2026-12-21"
        now={new Date(2026, 11, 21, 9, 30)}
        myEvents={[
          makeDisplay("me", {
            uid: "another-day",
            date: "2026-12-22",
            startMinute: 8 * 60 + 30,
            endMinute: 9 * 60 + 30,
          }),
        ]}
        partnerEvents={[]}
      />,
    )
    expect(screen.queryByTestId("current-time-line")).toBeNull()
  })

  it("uses stable title colors and shared typography across owners", () => {
    const palette = [
      { light: "bg-[#DCF4E4]", dark: "dark:bg-[#13382C]" },
      { light: "bg-[#E5E0FA]", dark: "dark:bg-[#272248]" },
      { light: "bg-[#EFE9DC]", dark: "dark:bg-[#38301E]" },
      { light: "bg-[#DFEEFD]", dark: "dark:bg-[#132A42]" },
      { light: "bg-[#FBE2EB]", dark: "dark:bg-[#3D1C28]" },
      { light: "bg-[#FDEBD6]", dark: "dark:bg-[#3A2816]" },
    ] as const
    render(
      <DayHarness
        scheduleAvailable
        myEvents={[
          makeDisplay("me", {
            uid: "same-title-mine",
            title: "大学物理B II",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
            location: "A101",
          }),
        ]}
        partnerEvents={[
          makeDisplay("partner", {
            uid: "same-title-partner",
            title: "  大学物理B II  ",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
            location: "A101",
          }),
        ]}
      />,
    )

    const blocks = screen.getAllByRole("button", { name: /大学物理B/ })
    expect(blocks).toHaveLength(2)
    const mine = blocks[0]!
    const partner = blocks[1]!
    const color = palette.find(({ light }) => mine.className.includes(light))
    expect(color).toBeDefined()
    expect(mine.className).toContain(color!.dark)
    expect(partner.className).toContain(color!.light)
    expect(partner.className).toContain(color!.dark)

    for (const block of blocks) {
      expect(block.className).toContain("rounded-2xl")
      expect(block.className).toContain("px-1.5")
      expect(block.className).toContain("py-1.5")
      expect(block.className).toContain("ring-1")
      expect(block.className).toContain("ring-inset")
      expect(block.className).toContain("active:scale-[0.98]")
      expect(block.className).not.toContain("border-")
      expect(block.className).not.toContain("shadow")
    }

    const title = within(mine).getByText(/大学物理B/)
    expect(title.textContent).toBe("大学物理B\u00A0II")
    expect(title.className).toContain("text-[12px]")
    expect(title.className).toContain("leading-[1.3]")
    expect(title.className).toContain("font-semibold")
    expect(title.className).toContain("break-words")
    expect(title.className).toContain("text-[#1F2937]")
    expect(title.className).toContain("dark:text-[#F3F4F6]")
    expect(within(partner).getByText(/大学物理B/).textContent).toBe(
      "大学物理B\u00A0II",
    )

    const time = within(mine).getByText("09:00-10:00")
    expect(time.className).toContain("font-normal")
    expect(time.className).toContain("text-[#6B7280]/80")
    expect(time.className).toContain("dark:text-[#9CA3AF]/80")
    const location = within(mine).getByText("A101")
    expect(location.className).toContain("font-normal")
    expect(location.className).toContain("text-[#6B7280]")
    expect(location.className).toContain("dark:text-[#9CA3AF]")
  })

  it("renders today marker on non-today dates and toggles the expandable month calendar", () => {
    const onSelectDate = vi.fn()
    render(
      <DayCompareView
        t={t}
        selectedDate="2026-12-22"
        today="2026-12-21"
        now={new Date(2026, 11, 21, 9, 30)}
        partnerName="小橙"
        myEvents={[]}
        partnerEvents={[]}
        partnerExams={[]}
        scheduleAvailable
        onSelectDate={onSelectDate}
        onOpenDetail={vi.fn()}
      />,
    )
    expect(screen.queryByRole("button", { name: "今天" })).toBeNull()
    expect(screen.getByTestId("today-marker").textContent).toBe("今")
    expect(screen.getByText("我").className).toContain("rounded-full")
    expect(screen.getByText("小橙").className).toContain("rounded-full")

    const toggle = screen.getByTestId("month-calendar-toggle")
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-expanded")).toBe("true")
    const monthCalendar = screen.getByTestId("month-calendar")
    fireEvent.click(monthCalendar.querySelector('[data-date="2026-12-25"]')!)
    expect(onSelectDate).toHaveBeenCalledWith("2026-12-25")
    expect(screen.queryByTestId("month-calendar")).toBeNull()
  })

  it("renders compact four-row partner exam cards and coral today countdowns", () => {
    render(
      <DayHarness
        scheduleAvailable
        myEvents={[
          makeDisplay("me", {
            uid: "rail-my-hidden-exam",
            title: "我的迁移考试",
            category: "exam",
            date: "2026-12-23",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
        ]}
        partnerEvents={[
          makeDisplay("partner", {
            uid: "rail-today-exam",
            title: "今日考试",
            category: "exam",
            date: "2026-12-21",
            startMinute: 13 * 60,
            endMinute: 14 * 60,
            location: "303教室",
          }),
          makeDisplay("partner", {
            uid: "rail-tomorrow-exam",
            title: "明日考试",
            category: "exam",
            date: "2026-12-22",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
            location: "B201",
          }),
          makeDisplay("partner", {
            uid: "rail-upcoming-exam",
            title: "【考试】神经生物学",
            category: "exam",
            date: "2026-12-28",
            startMinute: 9 * 60,
            endMinute: 11 * 60,
            location: "任城校区 心理学院",
          }),
          makeDisplay("partner", {
            uid: "rail-ended-exam",
            title: "已结束考试",
            category: "exam",
            date: "2026-12-20",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
        ]}
      />,
    )

    expect(screen.getByText("小橙 的考试")).toBeTruthy()
    expect(screen.queryByText("最近考试")).toBeNull()
    expect(screen.queryByText("考试倒计时")).toBeNull()
    const todayCard = screen.getByRole("button", { name: /今日考试/ })
    const tomorrowCard = screen.getByRole("button", { name: /明日考试/ })
    const upcomingCard = screen.getByRole("button", { name: /神经生物学/ })
    for (const card of [todayCard, tomorrowCard, upcomingCard]) {
      expect(card.className).toContain("rounded-2xl")
      expect(card.className).toContain("border")
      expect(card.className).toContain("bg-card")
      expect(card.className).toContain("p-2.5")
      expect(card.className).toContain("active:scale-[0.98]")
      expect(card.className).not.toContain("shadow")
      expect(card.parentElement?.className).toContain("gap-2")
      expect(card.children).toHaveLength(4)
    }

    const upcomingDateRow = upcomingCard.children[0] as HTMLElement
    expect(upcomingDateRow.className).toContain("flex")
    expect(upcomingDateRow.className).toContain("items-center")
    expect(upcomingDateRow.className).toContain("justify-between")
    expect(upcomingDateRow.className).toContain("gap-2")
    const upcomingDate = within(upcomingDateRow).getByText("12-28")
    expect(upcomingDate.className).toContain("whitespace-nowrap")
    expect(upcomingDate.className).toContain("text-[11px]")
    expect(upcomingDate.className).toContain("text-[#6B7280]")
    expect(upcomingDate.className).toContain("dark:text-[#9CA3AF]")
    expect(within(upcomingDateRow).getByText("7 天后")).toBeTruthy()
    expect(within(upcomingCard).queryByText("2026-12-28")).toBeNull()

    const upcomingTitle = within(upcomingCard).getByText("神经生物学")
    expect(within(upcomingCard).queryByText(/【考试】/)).toBeNull()
    expect(upcomingTitle.className).toContain("text-[13px]")
    expect(upcomingTitle.className).toContain("font-semibold")
    expect(upcomingTitle.className).toContain("leading-[1.35]")
    expect(upcomingTitle.className).toContain("line-clamp-2")
    expect(upcomingTitle.className).toContain("break-words")
    expect(upcomingTitle.className).toContain("text-[#1F2937]")
    expect(upcomingTitle.className).toContain("dark:text-[#F3F4F6]")

    const upcomingTime = within(upcomingCard).getByText("09:00-11:00")
    expect(upcomingTime.className).toContain("text-[11px]")
    expect(upcomingTime.className).toContain("text-[#6B7280]")
    expect(upcomingTime.className).toContain("dark:text-[#9CA3AF]")
    expect(upcomingTime.className).not.toContain("truncate")
    expect(upcomingTime.className).toContain("whitespace-nowrap")

    const upcomingLocation = within(upcomingCard).getByText(
      "任城校区 心理学院",
    )
    expect(upcomingLocation.className).toContain("text-[11px]")
    expect(upcomingLocation.className).toContain("line-clamp-2")
    expect(upcomingLocation.className).toContain("text-[#9CA3AF]")
    expect(upcomingLocation.className).toContain("dark:text-[#6B7280]")
    expect(
      screen.queryByText("2026-12-28 · 09:00-11:00 · 任城校区 心理学院"),
    ).toBeNull()

    const todayPill = within(todayCard).getByText("今天")
    expect(todayPill.className).toContain("shrink-0")
    expect(todayPill.className).toContain("bg-[#FEE2E2]")
    expect(todayPill.className).toContain("text-[#B91C1C]")
    expect(todayPill.className).toContain("dark:bg-[#451A1A]")
    expect(todayPill.className).toContain("dark:text-[#FCA5A5]")
    expect(within(todayCard).getByText("12-21")).toBeTruthy()

    const tomorrowPill = within(tomorrowCard).getByText("明天")
    expect(tomorrowPill.className).toContain("bg-[#FEF3C7]")
    expect(tomorrowPill.className).toContain("text-[#B45309]")
    expect(tomorrowPill.className).toContain("dark:bg-[#3B2A0B]")
    expect(tomorrowPill.className).toContain("dark:text-[#FCD34D]")
    expect(within(tomorrowCard).getByText("12-22")).toBeTruthy()

    expect(screen.queryByText("我的考试")).toBeNull()
    expect(screen.queryByText("我的迁移考试")).toBeNull()
    expect(screen.queryByText("2 天后")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /已结束 1/ }))
    expect(screen.getByText("已结束考试")).toBeTruthy()
    const endedCard = screen.getByRole("button", { name: /已结束考试/ })
    expect(within(endedCard).getAllByText("已结束")).toHaveLength(1)
    expect(endedCard.children).toHaveLength(3)
    expect(endedCard.querySelectorAll("p")).toHaveLength(2)
    expect(within(endedCard).getByText("12-20")).toBeTruthy()
    const endedPill = within(endedCard).getByText("已结束")
    expect(endedPill.className).toContain("bg-[#F3F4F6]")
    expect(endedPill.className).toContain("dark:bg-[#1F2937]")
    expect(screen.queryByText("-1 天后")).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: /神经生物学/ }))
    expect(
      within(screen.getByRole("dialog")).getByText("【考试】神经生物学"),
    ).toBeTruthy()
  })

  it("strips supported exam title prefixes only for card display", () => {
    const titles = [
      { uid: "prefix-bracket", title: "【考试】高数", display: "高数" },
      { uid: "prefix-ascii", title: "[考试] 英语", display: "英语" },
      { uid: "prefix-colon", title: "考试：物理", display: "物理" },
      { uid: "prefix-ascii-colon", title: "考试: 化学", display: "化学" },
    ] as const
    render(
      <DayHarness
        scheduleAvailable
        myEvents={[]}
        partnerEvents={titles.map(({ uid, title }) =>
          makeDisplay("partner", {
            uid,
            title,
            category: "exam",
            date: "2026-12-22",
            startMinute: 9 * 60,
            endMinute: 10 * 60,
          }),
        )}
      />,
    )

    for (const { display } of titles) {
      const card = screen.getByRole("button", {
        name: new RegExp(display),
      })
      expect(within(card).getByText(display)).toBeTruthy()
      expect(within(card).queryByText(/【考试】|\[考试\]|考试[:：]/)).toBeNull()
    }

    fireEvent.click(screen.getByRole("button", { name: /高数/ }))
    expect(
      within(screen.getByRole("dialog")).getByText("【考试】高数"),
    ).toBeTruthy()
  })

  it("hides my events and never shows my exams when schedule is unavailable", () => {
    render(
      <DayHarness
        scheduleAvailable={false}
        myEvents={[
          makeDisplay("me", {
            uid: "unavailable-my-exam",
            title: "不应出现的我的考试",
            category: "exam",
            date: "2026-12-23",
          }),
        ]}
        partnerEvents={[
          makeDisplay("partner", {
            uid: "unavailable-partner-course",
            title: "TA 仍显示的课程",
            date: "2026-12-21",
          }),
        ]}
      />,
    )

    expect(screen.queryByText("我的考试")).toBeNull()
    expect(screen.queryByText("不应出现的我的考试")).toBeNull()
    expect(screen.getByText("TA 仍显示的课程")).toBeTruthy()
  })
})

describe("event detail UI", () => {
  it("renders repeated description parts without duplicate React keys", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {})
    const duplicateKeyWarnings = () =>
      consoleError.mock.calls.filter(([message]) =>
        String(message).includes("same key"),
      )

    render(
      <EventDetailModal
        t={t}
        event={makeDisplay("partner", {
          uid: "duplicate-description-detail",
          title: "重复描述详情",
          description: "重复项 · 重复项",
        })}
        partnerName="小橙"
        onClose={vi.fn()}
      />,
    )
    expect(within(screen.getByRole("dialog")).getAllByText("重复项")).toHaveLength(2)
    expect(duplicateKeyWarnings()).toEqual([])
  })
})

describe("settings UI", () => {
  it("masks the token, reveals and copies it, saves edits, and confirms unbind", async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })
    const onSave = vi.fn(
      async (_patch: SettingsPatch): Promise<BindResult> => ({ ok: true }),
    )
    const onOpenChange = vi.fn()
    const onUnbind = vi.fn()
    render(
      <PartnerSettingsModal
        t={t}
        open
        partnerName="小橙"
        feedUrl={FEED_URL_1}
        lastSyncedAt={Date.now()}
        lastError={null}
        syncing={false}
        onOpenChange={onOpenChange}
        onSave={onSave}
        onUnbind={onUnbind}
      />,
    )

    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText(maskFeedUrl(FEED_URL_1))).toBeTruthy()
    expect(within(dialog).queryByText(FEED_URL_1)).toBeNull()

    fireEvent.click(within(dialog).getByRole("button", { name: "显示完整链接" }))
    expect(within(dialog).getByText(FEED_URL_1)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: "复制" }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FEED_URL_1))

    fireEvent.change(within(dialog).getByLabelText("对方昵称"), {
      target: { value: "新昵称" },
    })
    fireEvent.click(within(dialog).getByRole("button", { name: "保存" }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect(onSave.mock.calls[0]?.[0]).toEqual({
      partnerName: "新昵称",
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)

    fireEvent.click(within(dialog).getByRole("button", { name: "解绑" }))
    expect(within(dialog).getByText("确认解绑？")).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: "确认" }))
    expect(onUnbind).toHaveBeenCalledTimes(1)
  })

  it("keeps the settings dialog open and shows inline URL errors", async () => {
    const onSave = vi.fn(
      async (_patch: SettingsPatch): Promise<BindResult> => ({
        ok: false,
        reason: "unsupportedHost",
      }),
    )
    const onOpenChange = vi.fn()
    render(
      <PartnerSettingsModal
        t={t}
        open
        partnerName="小橙"
        feedUrl={FEED_URL_1}
        lastSyncedAt={null}
        lastError={null}
        syncing={false}
        onOpenChange={onOpenChange}
        onSave={onSave}
        onUnbind={vi.fn()}
      />,
    )
    const dialog = screen.getByRole("dialog")
    fireEvent.click(within(dialog).getByRole("button", { name: "更换链接" }))
    const input = within(dialog).getByLabelText("完整订阅链接")
    fireEvent.change(input, { target: { value: "https://example.com/feed" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "保存" }))
    expect(
      await within(dialog).findByText("仅支持 orahako.welain.com 的官方订阅链接"),
    ).toBeTruthy()
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({
      feedUrl: "https://example.com/feed",
    })
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })
})

describe("page integration", () => {
  it("renders the transparent title and summary without tabs or a subtitle", () => {
    const { container } = renderPage()
    expect(screen.queryAllByRole("tab")).toHaveLength(0)
    expect(screen.getByText("CP课表")).toBeTruthy()
    expect(screen.getAllByText("小橙 当前状态")).toHaveLength(1)
    expect(container.firstElementChild?.className).toContain("p-3")
    expect(container.querySelector(".bg-background")).toBeNull()
    expect(screen.getByRole("button", { name: "刷新" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "设置" })).toBeTruthy()
    expect(screen.queryByText("日对照")).toBeNull()
    expect(screen.queryByText("最近考试")).toBeNull()
    expect(screen.queryByText("考试倒计时")).toBeNull()
  })

  it("shows a loading skeleton before hydration and does not auto-sync", () => {
    const { maybeAutoSync } = renderPage({ hydrated: false })
    expect(screen.getByText("正在读取本地课表…")).toBeTruthy()
    expect(screen.queryByText("把 TA 的课表装进口袋")).toBeNull()
    expect(maybeAutoSync).not.toHaveBeenCalled()
  })

  it("shows the no-schedule notice once and keeps only TA events", () => {
    renderPage({
      state: makeState({
        events: [
          makeEvent({
            title: "TA 课程",
            date: toLocalDateString(new Date()),
          }),
        ],
      }),
      schedule: undefined,
    })
    expect(
      screen.getAllByText("未检测到我的课表，当前仅显示 TA 的日程"),
    ).toHaveLength(1)
    expect(screen.getByText("TA 课程")).toBeTruthy()
  })

  it("never renders my exams from the local schedule", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 21, 10, 0))
    const { container } = renderPage({
      state: makeState({
        events: [
          makeEvent({
            uid: "partner-exam",
            title: "TA 的笔试",
            category: "exam",
            date: "2026-12-21",
            startMinute: 13 * 60,
            endMinute: 14 * 60,
          }),
        ],
      }),
      schedule: makeSnapshot([
        makeEntry({
          id: "my-course",
          title: "我的课程",
          date: "2026-12-21",
          weekDay: 1,
          time: { startMinute: 9 * 60, endMinute: 10 * 60 },
        }),
        makeEntry({
          id: "my-exam",
          title: "不应出现的我的考试",
          category: "exam",
          date: "2026-12-21",
          weekDay: 1,
          time: { startMinute: 15 * 60, endMinute: 16 * 60 },
        }),
      ]),
    })

    expect(screen.getByText("小橙 的考试")).toBeTruthy()
    expect(screen.getByText("我的课程")).toBeTruthy()
    expect(screen.queryByText("不应出现的我的考试")).toBeNull()
    expect(screen.queryByText("我的考试")).toBeNull()

    const myColumn = container.querySelector('[data-owner-column="me"]')
    expect(myColumn).toBeTruthy()
    expect(within(myColumn as HTMLElement).getByText("我的课程")).toBeTruthy()
    expect(within(myColumn as HTMLElement).queryByText("不应出现的我的考试")).toBeNull()
    expect(
      within(myColumn as HTMLElement).queryByText("考试"),
    ).toBeNull()
  })

  it("wires refresh and 404 settings entry", () => {
    const { syncNow } = renderPage({
      state: makeState({
        lastError: {
          kind: "notFound",
          status: 404,
          message: "gone",
        },
      }),
    })
    expect(
      screen.getByText("订阅链接已失效或对方已重置，请联系 TA 重新复制链接"),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "刷新" }))
    expect(syncNow).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "重试" }))
    expect(syncNow).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole("button", { name: "设置" }))
    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("uses English schedule bridge labels in the detail modal", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 21, 10, 0))
    renderPage({
      locale: "en",
      schedule: makeSnapshot([
        makeEntry({
          id: "english-course",
          title: "Algorithms",
          date: "2026-12-21",
          weekDay: 1,
          time: { startMinute: 11 * 60, endMinute: 12 * 60 },
          deliveryMode: "online",
          metadata: { seatNumber: "A12" },
          note: "Bring notes",
        }),
      ]),
    })

    fireEvent.click(screen.getByRole("button", { name: /Algorithms/ }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("Online")).toBeTruthy()
    expect(within(dialog).getByText("Seat A12")).toBeTruthy()
    expect(within(dialog).getByText("Bring notes")).toBeTruthy()
    expect(within(dialog).queryByText("线上")).toBeNull()
    expect(within(dialog).queryByText(/座位/)).toBeNull()
  })

  it("does not pull a manually selected day back at midnight", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 21, 23, 59, 30))
    const { container } = renderPage()

    fireEvent.click(screen.getByRole("button", { name: "前一天" }))
    expect(
      container.querySelector('[data-date="2026-12-20"][aria-pressed="true"]'),
    ).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(
      container.querySelector('[data-date="2026-12-20"][aria-pressed="true"]'),
    ).toBeTruthy()
    expect(
      container.querySelector('[data-date="2026-12-22"][aria-pressed="true"]'),
    ).toBeNull()
  })

  it("refreshes on visibilitychange and follows midnight when parked on today", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 21, 23, 59, 30))
    const { maybeAutoSync, container } = renderPage()

    const selectedBefore = container.querySelector(
      '[data-date="2026-12-21"][aria-pressed="true"]',
    )
    expect(selectedBefore).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(
      container.querySelector('[data-date="2026-12-22"][aria-pressed="true"]'),
    ).toBeTruthy()

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    })
    maybeAutoSync.mockClear()
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"))
    })
    expect(maybeAutoSync).toHaveBeenCalledTimes(1)
  })
})
