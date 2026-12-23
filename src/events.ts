import type {
  CoupleEvent,
  CoupleScheduleState,
  DisplayEvent,
} from "./types"
import {
  AUTO_REFRESH_INTERVAL_MS,
  ERROR_RETRY_COOLDOWN_MS,
} from "./types"

export interface ExamItem {
  readonly event: DisplayEvent
  readonly owner: DisplayEvent["owner"]
  readonly countdownDays: number
}

export interface TimeWindow {
  readonly startMinute: number
  readonly endMinute: number
}

export interface DayLane {
  readonly event: DisplayEvent
  readonly lane: number
  readonly laneCount: number
  readonly leftPercent: number
  readonly widthPercent: number
  readonly topPercent: number
  readonly heightPercent: number
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  )
}

export function toLocalDateString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export function parseLocalDate(date: string): Date {
  if (!isValidDateString(date)) throw new RangeError(`Invalid local date: ${date}`)
  return new Date(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
  )
}

export function addDays(date: string, days: number): string {
  const parsed = parseLocalDate(date)
  return toLocalDateString(
    new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate() + days),
  )
}

export function startOfWeekMonday(date: string): string {
  const parsed = parseLocalDate(date)
  const day = parsed.getDay()
  const offset = day === 0 ? -6 : 1 - day
  return addDays(date, offset)
}

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes()
}

export function formatMinutes(minutes: number): string {
  const normalized = Math.max(0, Math.min(1440, Math.round(minutes)))
  const hours = Math.floor(normalized / 60)
  const mins = normalized % 60
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`
}

export function formatTimeRange(startMinute: number, endMinute: number): string {
  return `${formatMinutes(startMinute)}-${formatMinutes(endMinute)}`
}

export function shortExamDate(date: string): string {
  return date.replace(/^\d{4}-/, "")
}

export function stripExamTitlePrefix(title: string): string {
  const trimmed = title.trim()
  const stripped = trimmed.replace(
    /^(?:【考试】|\[考试\]|考试[:：])\s*/,
    "",
  )
  return stripped || trimmed
}

export interface MonthGridCell {
  readonly date: string
  readonly inMonth: boolean
}

export function buildMonthGrid(
  year: number,
  month: number,
): readonly MonthGridCell[] {
  const firstDay = new Date(year, month - 1, 1)
  const firstWeekday = firstDay.getDay()
  const offset = firstWeekday === 0 ? -6 : 1 - firstWeekday
  const startDate = toLocalDateString(new Date(year, month - 1, 1 + offset))
  const daysInMonth = new Date(year, month, 0).getDate()
  const leading = Math.abs(offset)
  const totalCells = Math.ceil((leading + daysInMonth) / 7) * 7
  return Array.from({ length: totalCells }, (_, index) => {
    const date = addDays(startDate, index)
    const parsed = parseLocalDate(date)
    return {
      date,
      inMonth: parsed.getFullYear() === year && parsed.getMonth() + 1 === month,
    }
  })
}

export function eventKey(event: DisplayEvent): string {
  return `${event.owner}:${event.uid}:${event.date}:${event.startMinute}:${event.endMinute}`
}

function compareByStart(left: CoupleEvent, right: CoupleEvent): number {
  return (
    left.date.localeCompare(right.date) ||
    left.startMinute - right.startMinute ||
    left.endMinute - right.endMinute ||
    left.title.localeCompare(right.title)
  )
}

function compareDisplayByStart(left: DisplayEvent, right: DisplayEvent): number {
  return compareByStart(left, right) || left.owner.localeCompare(right.owner)
}

export function eventsOnDate(
  events: readonly DisplayEvent[],
  date: string,
): DisplayEvent[] {
  return events.filter((event) => event.date === date).sort(compareDisplayByStart)
}

function upcomingRelativeToNow(event: CoupleEvent, today: string, nowMinute: number): boolean {
  return (
    event.date > today ||
    (event.date === today && event.startMinute > nowMinute)
  )
}

function endAfterNow(event: CoupleEvent, today: string, nowMinute: number): boolean {
  return event.date > today || (event.date === today && event.endMinute > nowMinute)
}

export function getPartnerStatus(
  events: readonly CoupleEvent[],
  now: Date,
):
  | { readonly kind: "busy"; readonly event: CoupleEvent; readonly remainingMinutes: number }
  | { readonly kind: "free" } {
  const today = toLocalDateString(now)
  const nowMinute = minutesOfDay(now)
  const current = events
    .filter(
      (event) =>
        event.date === today &&
        event.startMinute <= nowMinute &&
        nowMinute < event.endMinute,
    )
    .sort(
      (left, right) =>
        left.endMinute - right.endMinute || compareByStart(left, right),
    )

  const event = current[0]
  if (!event) return { kind: "free" }
  return {
    kind: "busy",
    event,
    remainingMinutes: Math.max(1, event.endMinute - nowMinute),
  }
}

export function getNextPartnerEvent(
  events: readonly CoupleEvent[],
  now: Date,
): CoupleEvent | undefined {
  const today = toLocalDateString(now)
  const nowMinute = minutesOfDay(now)
  return events
    .filter(
      (event) =>
        event.category !== "exam" &&
        upcomingRelativeToNow(event, today, nowMinute),
    )
    .sort(compareByStart)[0]
}

export function getNearestPartnerExam(
  events: readonly CoupleEvent[],
  now: Date,
): CoupleEvent | undefined {
  return getNextPartnerExam(events, now)
}

export function getNextPartnerExam(
  events: readonly CoupleEvent[],
  now: Date,
  excludeCurrent?: CoupleEvent,
): CoupleEvent | undefined {
  const today = toLocalDateString(now)
  const nowMinute = minutesOfDay(now)
  return events
    .filter((event) => {
      if (event.category !== "exam" || !endAfterNow(event, today, nowMinute)) {
        return false
      }
      if (
        excludeCurrent &&
        event.uid === excludeCurrent.uid &&
        event.date === excludeCurrent.date &&
        event.startMinute === excludeCurrent.startMinute &&
        event.endMinute === excludeCurrent.endMinute
      ) {
        return false
      }
      return true
    })
    .sort(compareByStart)[0]
}

export function shouldAutoSync(
  state: Pick<CoupleScheduleState, "feedUrl" | "lastSyncedAt" | "lastError">,
  nowMs: number,
  lastAttemptAt: number | null,
): boolean {
  if (!state.feedUrl) return false
  if (state.lastError?.kind === "notFound") return false
  if (
    state.lastError !== null &&
    lastAttemptAt !== null &&
    nowMs - lastAttemptAt < ERROR_RETRY_COOLDOWN_MS
  ) {
    return false
  }
  if (state.lastError !== null) return true
  if (state.lastSyncedAt === null) return true
  return nowMs - state.lastSyncedAt > AUTO_REFRESH_INTERVAL_MS
}

export function localDayDiff(fromDate: string, toDate: string): number {
  const from = parseLocalDate(fromDate)
  const to = parseLocalDate(toDate)
  return Math.round(
    (Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) -
      Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) /
      86_400_000,
  )
}

export function groupExams(
  events: readonly DisplayEvent[],
  now: Date,
): { readonly upcoming: ExamItem[]; readonly ended: ExamItem[] } {
  const today = toLocalDateString(now)
  const nowMinute = minutesOfDay(now)
  const examEvents = events.filter((event) => event.category === "exam")

  const upcoming = examEvents
    .filter((event) => endAfterNow(event, today, nowMinute))
    .sort(compareDisplayByStart)
    .map((event) => ({
      event,
      owner: event.owner,
      countdownDays: localDayDiff(today, event.date),
    }))

  const ended = examEvents
    .filter((event) => !endAfterNow(event, today, nowMinute))
    .sort(
      (left, right) =>
        right.date.localeCompare(left.date) ||
        right.startMinute - left.startMinute ||
        right.title.localeCompare(left.title),
    )
    .map((event) => ({
      event,
      owner: event.owner,
      countdownDays: localDayDiff(today, event.date),
    }))

  return { upcoming, ended }
}

export function resolveDayWindow(
  events: readonly DisplayEvent[],
  fallbackStartMinute = 480,
  fallbackEndMinute = 1080,
): TimeWindow {
  if (events.length === 0) {
    return {
      startMinute: Math.max(0, Math.min(1440, fallbackStartMinute)),
      endMinute: Math.max(0, Math.min(1440, fallbackEndMinute)),
    }
  }

  const minStart = Math.min(...events.map((event) => event.startMinute))
  const maxEnd = Math.max(...events.map((event) => event.endMinute))
  const startMinute = Math.min(8 * 60, Math.floor(minStart / 60) * 60)
  const endMinute = Math.max(14 * 60, Math.ceil(maxEnd / 60) * 60)

  return {
    startMinute: Math.max(0, startMinute),
    endMinute: Math.min(1440, endMinute),
  }
}

interface LaneAssignment {
  readonly lane: number
  readonly laneCount: number
}

function assignOwnerLanes(
  events: readonly DisplayEvent[],
  owner: DisplayEvent["owner"],
): {
  readonly assignments: Map<DisplayEvent, number>
  readonly laneCount: number
} {
  const assignments = new Map<DisplayEvent, number>()
  const laneEnds: number[] = []

  for (const event of events.filter((item) => item.owner === owner)) {
    let lane = laneEnds.findIndex((end) => end <= event.startMinute)
    if (lane < 0) {
      lane = laneEnds.length
      laneEnds.push(event.endMinute)
    } else {
      laneEnds[lane] = event.endMinute
    }
    assignments.set(event, lane)
  }

  return { assignments, laneCount: laneEnds.length }
}

export function layoutDayLanes(
  events: readonly DisplayEvent[],
  windowStartMinute = 480,
  windowEndMinute = 1320,
): DayLane[] {
  const visible = events
    .filter(
      (event) =>
        event.endMinute > windowStartMinute && event.startMinute < windowEndMinute,
    )
    .sort(compareDisplayByStart)

  if (visible.length === 0) return []

  const clusters: number[][] = []
  let currentCluster: number[] = []
  let clusterEnd = -1

  visible.forEach((event, index) => {
    if (currentCluster.length === 0 || event.startMinute < clusterEnd) {
      currentCluster.push(index)
      clusterEnd = Math.max(clusterEnd, event.endMinute)
    } else {
      clusters.push(currentCluster)
      currentCluster = [index]
      clusterEnd = event.endMinute
    }
  })
  if (currentCluster.length > 0) clusters.push(currentCluster)

  const windowMinutes = Math.max(1, windowEndMinute - windowStartMinute)
  const assignments = new Map<number, LaneAssignment>()

  for (const cluster of clusters) {
    const clusterEvents = cluster.map((index) => visible[index]).filter(Boolean) as DisplayEvent[]
    const me = assignOwnerLanes(clusterEvents, "me")
    const partner = assignOwnerLanes(clusterEvents, "partner")
    const hasBoth = me.laneCount > 0 && partner.laneCount > 0
    const laneCount = hasBoth
      ? me.laneCount + partner.laneCount
      : Math.max(me.laneCount, partner.laneCount)

    cluster.forEach((index) => {
      const event = visible[index]
      if (!event) return
      const ownerLane = event.owner === "me" ? me.assignments.get(event) : partner.assignments.get(event)
      const lane =
        ownerLane === undefined
          ? 0
          : hasBoth && event.owner === "partner"
            ? me.laneCount + ownerLane
            : ownerLane
      assignments.set(index, { lane, laneCount: Math.max(1, laneCount) })
    })
  }

  return visible.map((event, index) => {
    const assignment = assignments.get(index) ?? { lane: 0, laneCount: 1 }
    const clampedStart = Math.max(event.startMinute, windowStartMinute)
    const clampedEnd = Math.min(event.endMinute, windowEndMinute)
    return {
      event,
      lane: assignment.lane,
      laneCount: assignment.laneCount,
      leftPercent: (assignment.lane / assignment.laneCount) * 100,
      widthPercent: 100 / assignment.laneCount,
      topPercent: ((clampedStart - windowStartMinute) / windowMinutes) * 100,
      heightPercent: ((clampedEnd - clampedStart) / windowMinutes) * 100,
    }
  })
}
