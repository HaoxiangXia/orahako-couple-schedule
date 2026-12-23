import type {
  ScheduleCalendarContext,
  ScheduleEffectiveSnapshot,
  ScheduleEntry,
  SchedulePeriodSlot,
} from "@orahako/sdk"
import type {
  CoupleEvent,
  DisplayEvent,
  EventCategory,
} from "./types"
import {
  addDays,
  isValidDateString,
  localDayDiff,
  parseLocalDate,
  startOfWeekMonday,
  toLocalDateString,
} from "./events"

export interface MyScheduleResult {
  readonly available: boolean
  readonly events: readonly DisplayEvent[]
}

export interface ScheduleBridgeLabels {
  readonly online: string
  readonly seatPrefix: string
}

export interface ExtractMyScheduleOptions {
  readonly includeExams?: boolean
  readonly now?: Date
  readonly labels?: ScheduleBridgeLabels
}

const DEFAULT_LABELS: ScheduleBridgeLabels = {
  online: "线上",
  seatPrefix: "座位",
}

interface MinuteRange {
  readonly startMinute: number
  readonly endMinute: number
}

function parseClockTime(value: string): number | undefined {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return undefined
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (minutes > 59) return undefined
  if (hours === 24 && minutes === 0) return 1440
  if (hours > 23) return undefined
  return hours * 60 + minutes
}

function buildPeriodMap(
  periods: readonly SchedulePeriodSlot[] | undefined,
): Map<number, MinuteRange> {
  const map = new Map<number, MinuteRange>()
  for (const period of periods ?? []) {
    const startMinute = parseClockTime(period.startTime)
    const endMinute = parseClockTime(period.endTime)
    if (
      startMinute === undefined ||
      endMinute === undefined ||
      endMinute <= startMinute
    ) {
      continue
    }
    map.set(period.section, { startMinute, endMinute })
  }
  return map
}

function resolveEntryTime(
  entry: ScheduleEntry,
  periodMap: ReadonlyMap<number, MinuteRange>,
): MinuteRange | undefined {
  if (entry.time) {
    const { startMinute, endMinute } = entry.time
    if (
      Number.isFinite(startMinute) &&
      Number.isFinite(endMinute) &&
      startMinute >= 0 &&
      endMinute <= 1440 &&
      endMinute > startMinute
    ) {
      return { startMinute, endMinute }
    }
  }

  if (entry.sections) {
    const start = periodMap.get(entry.sections.startSection)
    const end = periodMap.get(entry.sections.endSection)
    if (start && end && end.endMinute > start.startMinute) {
      return {
        startMinute: start.startMinute,
        endMinute: end.endMinute,
      }
    }
  }
  return undefined
}

export function resolveTermStart(
  calendar: ScheduleCalendarContext | undefined,
  now: Date,
): string | undefined {
  if (calendar?.termStartDate && isValidDateString(calendar.termStartDate)) {
    return calendar.termStartDate
  }
  if (
    calendar?.currentWeek === undefined ||
    !Number.isFinite(calendar.currentWeek) ||
    calendar.currentWeek < 1
  ) {
    return undefined
  }
  const currentMonday = startOfWeekMonday(toLocalDateString(now))
  return addDays(currentMonday, -(calendar.currentWeek - 1) * 7)
}

function matchesWeek(
  entry: ScheduleEntry,
  date: string,
  calendar: ScheduleCalendarContext | undefined,
  now: Date,
): boolean {
  if (entry.weekList === undefined) return true
  if (entry.weekList.length === 0) return false
  const termStart = resolveTermStart(calendar, now)
  if (!termStart) return false
  const week = Math.floor(localDayDiff(termStart, date) / 7) + 1
  return entry.weekList.includes(week)
}

function weekdayNumber(date: string): number {
  const day = parseLocalDate(date).getDay()
  return day === 0 ? 7 : day
}

function mapCategory(category: ScheduleEntry["category"]): EventCategory {
  if (category === "exam") return "exam"
  if (category === "course") return "course"
  return "event"
}

function metadataSeatNumber(entry: ScheduleEntry): string | undefined {
  const seatNumber = entry.metadata?.seatNumber
  if (typeof seatNumber !== "string" && typeof seatNumber !== "number") {
    return undefined
  }
  const normalized = String(seatNumber).trim()
  return normalized || undefined
}

function buildDescription(
  entry: ScheduleEntry,
  labels: ScheduleBridgeLabels,
): string | undefined {
  const parts: string[] = []
  const subtitle = entry.subtitle?.trim()
  if (subtitle) parts.push(subtitle)
  if (entry.deliveryMode === "online") parts.push(labels.online)
  const seatNumber = metadataSeatNumber(entry)
  if (seatNumber) parts.push(`${labels.seatPrefix} ${seatNumber}`)
  const note = entry.note?.trim()
  if (note) parts.push(note)
  return parts.length > 0 ? parts.join(" · ") : undefined
}

function toDisplayEvent(
  entry: ScheduleEntry,
  date: string,
  range: MinuteRange,
  labels: ScheduleBridgeLabels,
): DisplayEvent | undefined {
  const title = entry.title.trim()
  if (!title) return undefined
  const location = entry.location?.trim()
  const description = buildDescription(entry, labels)
  return {
    uid: entry.id,
    title,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    category: mapCategory(entry.category),
    date,
    startMinute: range.startMinute,
    endMinute: range.endMinute,
    owner: "me",
  }
}

function sortDisplayEvents(events: DisplayEvent[]): DisplayEvent[] {
  return events.sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      left.startMinute - right.startMinute ||
      left.endMinute - right.endMinute ||
      left.title.localeCompare(right.title),
  )
}

export function extractMySchedule(
  snapshot: ScheduleEffectiveSnapshot | undefined,
  range: { readonly startDate: string; readonly endDate: string },
  options: ExtractMyScheduleOptions = {},
): MyScheduleResult {
  if (!snapshot) return { available: false, events: [] }
  if (!isValidDateString(range.startDate) || !isValidDateString(range.endDate)) {
    return { available: true, events: [] }
  }
  if (range.startDate > range.endDate) return { available: true, events: [] }

  const includeExams = options.includeExams !== false
  const now = options.now ?? new Date()
  const labels = options.labels ?? DEFAULT_LABELS
  const periodMap = buildPeriodMap(snapshot.calendar?.periods)
  const events: DisplayEvent[] = []

  for (const entry of snapshot.allEntries) {
    if (entry.category === "exam" && !includeExams) continue
    const time = resolveEntryTime(entry, periodMap)
    if (!time) continue

    if (entry.date) {
      if (!isValidDateString(entry.date)) continue
      if (entry.date < range.startDate || entry.date > range.endDate) continue
      const event = toDisplayEvent(entry, entry.date, time, labels)
      if (event) events.push(event)
      continue
    }

    let date = range.startDate
    while (date <= range.endDate) {
      if (
        entry.weekDay === weekdayNumber(date) &&
        matchesWeek(entry, date, snapshot.calendar, now)
      ) {
        const event = toDisplayEvent(entry, date, time, labels)
        if (event) events.push(event)
      }
      date = addDays(date, 1)
    }
  }

  return { available: true, events: sortDisplayEvents(events) }
}

export function asPartnerEvents(events: readonly CoupleEvent[]): DisplayEvent[] {
  return events.map((event) => ({ ...event, owner: "partner" }))
}
