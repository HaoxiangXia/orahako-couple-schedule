import { StrictMode, useMemo, useState } from "react"
import { createRoot } from "react-dom/client"
import { CoupleSchedulePage } from "../src/page"
import { dictionary } from "../src/dictionary"
import { addDays, toLocalDateString } from "../src/events"
import type { ScheduleEffectiveSnapshot, ScheduleEntry } from "@orahako/sdk"
import type { CoupleEvent, CoupleScheduleState } from "../src/types"

const today = toLocalDateString(new Date())

function weekdayOf(date: string): number {
  const day = new Date(`${date}T00:00:00`).getDay()
  return day === 0 ? 7 : day
}

const partnerEvents: CoupleEvent[] = [
  {
    uid: "p-course-1",
    title: "心理统计学",
    location: "301教室",
    description: "李老师 · 301教室",
    category: "course",
    date: today,
    startMinute: 480,
    endMinute: 570,
  },
  {
    uid: "p-course-2",
    title: "心理统计学",
    location: "心理测量室 314/316",
    category: "course",
    date: today,
    startMinute: 840,
    endMinute: 930,
  },
  {
    uid: "p-course-3",
    title: "心理统计学",
    location: "心理测量室 314/316",
    category: "course",
    date: today,
    startMinute: 945,
    endMinute: 1035,
  },
  {
    uid: "p-course-4",
    title: "心理统计学",
    location: "301教室",
    category: "course",
    date: addDays(today, 1),
    startMinute: 600,
    endMinute: 690,
  },
  {
    uid: "p-course-5",
    title: "实验设计",
    location: "心理楼 201",
    category: "course",
    date: addDays(today, 3),
    startMinute: 780,
    endMinute: 855,
  },
  {
    uid: "p-exam-1",
    title: "【考试】神经生物学",
    location: "任城校区 心理学院",
    category: "exam",
    date: addDays(today, 6),
    startMinute: 540,
    endMinute: 660,
  },
  {
    uid: "p-exam-2",
    title: "【考试】普通心理学",
    location: "302教研室",
    category: "exam",
    date: addDays(today, 11),
    startMinute: 840,
    endMinute: 960,
  },
  {
    uid: "p-exam-3",
    title: "【考试】实验心理学",
    location: "314机房",
    category: "exam",
    date: addDays(today, 14),
    startMinute: 540,
    endMinute: 690,
  },
  {
    uid: "p-exam-ended",
    title: "【考试】心理测量",
    location: "303教室",
    category: "exam",
    date: addDays(today, -3),
    startMinute: 540,
    endMinute: 660,
  },
]

const busyKind = new URLSearchParams(window.location.search).get("busy")
if (new URLSearchParams(window.location.search).get("dark") === "1") {
  document.documentElement.classList.add("dark")
}
const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes()
const busyEvents: CoupleEvent[] =
  busyKind === "course" || busyKind === "exam"
    ? [
        {
          uid: `p-busy-${busyKind}`,
          title: busyKind === "exam" ? "【考试】心理测量" : "心理统计学",
          location: busyKind === "exam" ? "303教室" : "301教室",
          category: busyKind === "exam" ? "exam" : "course",
          date: today,
          startMinute: Math.max(0, nowMinutes - 30),
          endMinute: Math.min(1440, nowMinutes + 30),
        },
      ]
    : []
const eveningOn = new URLSearchParams(window.location.search).get("evening") === "1"
const eveningEvents: CoupleEvent[] = eveningOn
  ? [
      {
        uid: "p-evening",
        title: "心理统计学",
        location: "301教室",
        category: "course",
        date: today,
        startMinute: 21 * 60,
        endMinute: 22 * 60,
      },
    ]
  : []
const allPartnerEvents: CoupleEvent[] = [
  ...partnerEvents,
  ...busyEvents,
  ...eveningEvents,
]

const myEntries: ScheduleEntry[] = [
  {
    id: "m-course-1",
    sourceId: "demo",
    sourcePluginId: "demo",
    category: "course",
    title: "概率论与数理统计B",
    location: "（里）B202多媒体",
    subtitle: "马占友",
    weekDay: weekdayOf(today),
    time: { startMinute: 480, endMinute: 575 },
  },
  {
    id: "m-course-2",
    sourceId: "demo",
    sourcePluginId: "demo",
    category: "course",
    title: "大学物理B II",
    location: "（里）B304多媒体",
    subtitle: "王晓颖",
    weekDay: weekdayOf(today),
    time: { startMinute: 605, endMinute: 700 },
  },
  {
    id: "m-course-3",
    sourceId: "demo",
    sourcePluginId: "demo",
    category: "course",
    title: "线性代数",
    location: "主楼 A101",
    subtitle: "张老师",
    weekDay: weekdayOf(addDays(today, 2)),
    time: { startMinute: 600, endMinute: 675 },
  },
  {
    id: "m-course-4",
    sourceId: "demo",
    sourcePluginId: "demo",
    category: "course",
    title: "英语读写",
    location: "外语楼 204",
    weekDay: weekdayOf(addDays(today, -1)),
    time: { startMinute: 840, endMinute: 915 },
  },
  {
    id: "m-exam-1",
    sourceId: "demo",
    sourcePluginId: "demo",
    category: "exam",
    title: "高等数学（上）",
    location: "教学楼 B201",
    date: addDays(today, 8),
    weekDay: weekdayOf(addDays(today, 8)),
    time: { startMinute: 540, endMinute: 660 },
  },
]

const scheduleSnapshot: ScheduleEffectiveSnapshot = {
  entries: [],
  allEntries: myEntries,
  calendar: {
    currentWeek: 17,
    totalWeeks: 20,
    semester: "2026-2027-1",
    termStartDate: "2026-09-07",
    periods: [
      { section: 1, startTime: "08:00", endTime: "08:45" },
      { section: 2, startTime: "08:55", endTime: "09:40" },
      { section: 3, startTime: "10:05", endTime: "10:50" },
      { section: 4, startTime: "11:00", endTime: "11:45" },
      { section: 5, startTime: "14:00", endTime: "14:45" },
      { section: 6, startTime: "14:55", endTime: "15:40" },
      { section: 7, startTime: "16:00", endTime: "16:45" },
      { section: 8, startTime: "16:55", endTime: "17:40" },
    ],
  },
  sources: [],
}

function makeTranslator(locale: "zh" | "en") {
  const messages = (dictionary as unknown as Record<string, Record<string, unknown>>)[locale]
  return (key: string, params?: Readonly<Record<string, string | number>>): string => {
    let node: unknown = messages
    for (const part of key.split(".")) {
      if (node && typeof node === "object" && part in (node as Record<string, unknown>)) {
        node = (node as Record<string, unknown>)[part]
      } else {
        return key
      }
    }
    if (typeof node !== "string") return key
    return node.replace(/\{(\w+)\}/g, (match, name: string) =>
      params && name in params ? String(params[name]) : match,
    )
  }
}

function App() {
  const [syncing, setSyncing] = useState(false)
  const t = useMemo(() => makeTranslator("zh"), [])
  const state: CoupleScheduleState = useMemo(
    () => ({
      feedUrl: "webcal://orahako.welain.com/api/calendar?token=previewtokenpreviewtoken",
      partnerName: "TA",
      events: allPartnerEvents,
      lastSyncedAt: Date.now() - 5 * 60_000,
      lastError: null,
    }),
    [],
  )

  const props = {
    t,
    locale: "zh",
    useStore: () => state,
    useSchedule: () => scheduleSnapshot,
    useHydrated: () => true,
    useSyncing: () => syncing,
    bindAndSync: async () => ({ ok: true as const }),
    bindOffline: async () => ({ ok: true as const }),
    saveSettings: async () => ({ ok: true as const }),
    syncNow: async () => {
      setSyncing(true)
      window.setTimeout(() => setSyncing(false), 800)
    },
    maybeAutoSync: () => {},
    unbind: () => {},
  }

  return <CoupleSchedulePage {...(props as never)} />
}

const container = document.getElementById("root")
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
