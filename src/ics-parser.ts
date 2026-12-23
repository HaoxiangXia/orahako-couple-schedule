import type { PluginHttpService } from "@orahako/sdk"
import type {
  CoupleEvent,
  EventCategory,
  FeedUrlError,
  SyncError,
} from "./types"
import { addDays, minutesOfDay, toLocalDateString } from "./events"

const FEED_HOST = "orahako.welain.com"
const FEED_PATH = "/api/calendar"
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,64}$/

export type NormalizeFeedUrlResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: FeedUrlError }

export class IcsParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "IcsParseError"
  }
}

interface ParsedTime {
  readonly allDay: boolean
  readonly date?: string
  readonly instant?: Date
}

interface RawEvent {
  uid?: string
  summary?: string
  location?: string
  description?: string
  categories: string[]
  dtstart?: { readonly value: string; readonly params: ReadonlyMap<string, string> }
  dtend?: { readonly value: string; readonly params: ReadonlyMap<string, string> }
}

interface ParsedProperty {
  readonly name: string
  readonly params: ReadonlyMap<string, string>
  readonly value: string
}

export function normalizeFeedUrl(input: string): NormalizeFeedUrlResult {
  const trimmed = input.trim()
  if (!trimmed) return { ok: false, reason: "empty" }

  const candidate = trimmed.replace(/^webcal:\/\//i, "https://")
  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return { ok: false, reason: "invalidUrl" }
  }

  if (parsed.protocol !== "https:") return { ok: false, reason: "unsupportedProtocol" }
  if (parsed.hostname !== FEED_HOST) return { ok: false, reason: "unsupportedHost" }
  if (parsed.pathname !== FEED_PATH) return { ok: false, reason: "unsupportedPath" }

  const token = parsed.searchParams.get("token")
  if (!token || !TOKEN_PATTERN.test(token)) {
    return { ok: false, reason: "invalidToken" }
  }

  return { ok: true, url: `https://${FEED_HOST}${FEED_PATH}?token=${token}` }
}

function unescapeIcsText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_match, escaped: string) => {
    if (escaped === "n" || escaped === "N") return "\n"
    return escaped
  })
}

function unfoldLines(source: string): string[] {
  const unfolded: string[] = []
  for (const line of source.split("\n")) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1)
    } else {
      unfolded.push(line)
    }
  }
  return unfolded
}

function parseProperty(line: string): ParsedProperty | undefined {
  const colonIndex = line.indexOf(":")
  if (colonIndex <= 0) return undefined

  const left = line.slice(0, colonIndex)
  const value = line.slice(colonIndex + 1)
  const segments = left.split(";")
  const name = (segments[0] ?? "").trim().toUpperCase()
  if (!name) return undefined

  const params = new Map<string, string>()
  for (const segment of segments.slice(1)) {
    const equalsIndex = segment.indexOf("=")
    if (equalsIndex <= 0) continue
    const key = segment.slice(0, equalsIndex).trim().toUpperCase()
    const rawValue = segment.slice(equalsIndex + 1).trim()
    params.set(key, rawValue.replace(/^"|"$/g, ""))
  }
  return { name, params, value }
}

function validLocalDate(year: number, month: number, day: number): Date | undefined {
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return undefined
  }
  return date
}

function parseDateValue(value: string): ParsedTime | undefined {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value.trim())
  if (!match) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = validLocalDate(year, month, day)
  if (!date) return undefined
  return { allDay: true, date: toLocalDateString(date) }
}

function parseDateTimeValue(value: string, params: ReadonlyMap<string, string>): ParsedTime | undefined {
  const trimmed = value.trim()
  if (params.get("VALUE")?.toUpperCase() === "DATE" || /^\d{8}$/.test(trimmed)) {
    return parseDateValue(trimmed)
  }

  const utcMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(trimmed)
  if (utcMatch) {
    const year = Number(utcMatch[1])
    const month = Number(utcMatch[2])
    const day = Number(utcMatch[3])
    const hour = Number(utcMatch[4])
    const minute = Number(utcMatch[5])
    const second = Number(utcMatch[6])
    if (hour > 23 || minute > 59 || second > 59) return undefined
    const instant = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
    if (
      instant.getUTCFullYear() !== year ||
      instant.getUTCMonth() !== month - 1 ||
      instant.getUTCDate() !== day ||
      instant.getUTCHours() !== hour ||
      instant.getUTCMinutes() !== minute ||
      instant.getUTCSeconds() !== second
    ) {
      return undefined
    }
    return { allDay: false, instant }
  }

  const floatingMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(trimmed)
  if (!floatingMatch) return undefined
  const year = Number(floatingMatch[1])
  const month = Number(floatingMatch[2])
  const day = Number(floatingMatch[3])
  const hour = Number(floatingMatch[4])
  const minute = Number(floatingMatch[5])
  const second = Number(floatingMatch[6])
  if (hour > 23 || minute > 59 || second > 59) return undefined
  const instant = validLocalDate(year, month, day)
  if (!instant) return undefined
  instant.setHours(hour, minute, second, 0)
  return { allDay: false, instant }
}

function classifyTitle(rawSummary: string): { readonly title: string; readonly exam: boolean } {
  const summary = rawSummary.trim()
  const examPrefix = /^(?:【考试】|\[exam\])\s*/i
  if (!examPrefix.test(summary)) return { title: summary, exam: false }
  const stripped = summary.replace(examPrefix, "").trim()
  return { title: stripped || summary, exam: true }
}

function makeEvent(
  raw: RawEvent,
  date: string,
  startMinute: number,
  endMinute: number,
): CoupleEvent | undefined {
  const summary = raw.summary?.trim()
  if (!summary || endMinute <= startMinute) return undefined

  const { title, exam: examPrefix } = classifyTitle(summary)
  const categories = raw.categories.map((category) => category.trim().toUpperCase())
  const exam = examPrefix || categories.includes("EXAM")
  const category: EventCategory = exam
    ? "exam"
    : categories.includes("COURSE")
      ? "course"
      : "event"
  const uid = raw.uid?.trim() || `${date}:${startMinute}:${title}`
  const location = raw.location?.trim()
  const description = raw.description?.trim()

  return {
    uid,
    title,
    ...(location ? { location } : {}),
    ...(description ? { description } : {}),
    category,
    date,
    startMinute,
    endMinute,
  }
}

function expandAllDayEvent(
  raw: RawEvent,
  start: ParsedTime,
  end: ParsedTime,
): CoupleEvent[] {
  if (!start.date || !end.date || end.date <= start.date) return []
  const events: CoupleEvent[] = []
  let date = start.date
  while (date < end.date) {
    const event = makeEvent(raw, date, 0, 1440)
    if (event) events.push(event)
    date = addDays(date, 1)
  }
  return events
}

function expandTimedEvent(
  raw: RawEvent,
  start: ParsedTime,
  end: ParsedTime,
): CoupleEvent[] {
  if (!start.instant || !end.instant || end.instant.getTime() <= start.instant.getTime()) {
    return []
  }

  const events: CoupleEvent[] = []
  const lastDate = toLocalDateString(end.instant)
  let date = toLocalDateString(start.instant)
  while (date <= lastDate) {
    const dayStart = new Date(
      Number(date.slice(0, 4)),
      Number(date.slice(5, 7)) - 1,
      Number(date.slice(8, 10)),
    )
    const nextDay = new Date(
      dayStart.getFullYear(),
      dayStart.getMonth(),
      dayStart.getDate() + 1,
    )
    const segmentStart = new Date(Math.max(start.instant.getTime(), dayStart.getTime()))
    const segmentEnd = new Date(Math.min(end.instant.getTime(), nextDay.getTime()))

    if (segmentEnd.getTime() > segmentStart.getTime()) {
      const startMinute =
        toLocalDateString(segmentStart) === date ? minutesOfDay(segmentStart) : 0
      const endMinute =
        segmentEnd.getTime() === nextDay.getTime() ? 1440 : minutesOfDay(segmentEnd)
      const event = makeEvent(raw, date, startMinute, endMinute)
      if (event) events.push(event)
    }
    date = addDays(date, 1)
  }
  return events
}

function parseRawEvent(raw: RawEvent): CoupleEvent[] {
  if (!raw.dtstart || !raw.dtend) return []
  const start = parseDateTimeValue(raw.dtstart.value, raw.dtstart.params)
  const end = parseDateTimeValue(raw.dtend.value, raw.dtend.params)
  if (!start || !end || start.allDay !== end.allDay) return []
  return start.allDay
    ? expandAllDayEvent(raw, start, end)
    : expandTimedEvent(raw, start, end)
}

export function parseIcsEvents(ics: string): CoupleEvent[] {
  const withoutBom = ics.replace(/^\uFEFF/, "")
  const normalized = withoutBom.replace(/\r\n?/g, "\n")
  const lines = unfoldLines(normalized)
  const hasCalendarStart = lines.some((line) => line.trim().toUpperCase() === "BEGIN:VCALENDAR")
  const hasCalendarEnd = lines.some((line) => line.trim().toUpperCase() === "END:VCALENDAR")
  if (!hasCalendarStart || !hasCalendarEnd) {
    throw new IcsParseError("Invalid ICS calendar: missing VCALENDAR boundaries")
  }

  const events: CoupleEvent[] = []
  let inEvent = false
  let alarmDepth = 0
  let current: RawEvent | undefined

  const finishEvent = () => {
    if (!current) return
    events.push(...parseRawEvent(current))
    current = undefined
  }

  for (const line of lines) {
    const upper = line.trim().toUpperCase()
    if (!inEvent) {
      if (upper === "BEGIN:VEVENT") {
        inEvent = true
        alarmDepth = 0
        current = { categories: [] }
      }
      continue
    }

    if (upper === "BEGIN:VALARM") {
      alarmDepth += 1
      continue
    }
    if (upper === "END:VALARM") {
      if (alarmDepth > 0) alarmDepth -= 1
      continue
    }
    if (alarmDepth > 0) continue

    if (upper === "END:VEVENT") {
      finishEvent()
      inEvent = false
      continue
    }
    if (upper === "BEGIN:VEVENT") continue

    const property = parseProperty(line)
    if (!property || !current) continue
    const textValue = unescapeIcsText(property.value)

    switch (property.name) {
      case "UID":
        current.uid = textValue
        break
      case "SUMMARY":
        current.summary = textValue
        break
      case "LOCATION":
        current.location = textValue
        break
      case "DESCRIPTION":
        current.description = textValue
        break
      case "CATEGORIES":
        current.categories.push(...textValue.split(","))
        break
      case "DTSTART":
        current.dtstart = { value: property.value, params: property.params }
        break
      case "DTEND":
        current.dtend = { value: property.value, params: property.params }
        break
      default:
        break
    }
  }

  return events.sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      left.startMinute - right.startMinute ||
      left.endMinute - right.endMinute ||
      left.title.localeCompare(right.title),
  )
}

export function parseDescriptionParts(description?: string): string[] {
  if (!description) return []
  return description
    .split(/\s*·\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
}

export interface FetchPartnerOptions {
  readonly http: Pick<PluginHttpService, "send">
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
}

export type FetchPartnerResult =
  | { readonly ok: true; readonly events: CoupleEvent[] }
  | { readonly ok: false; readonly error: SyncError }

export async function fetchPartnerEvents(
  url: string,
  options: FetchPartnerOptions,
): Promise<FetchPartnerResult> {
  if (options.signal?.aborted) {
    return {
      ok: false,
      error: { kind: "network", message: "Calendar feed request was aborted" },
    }
  }
  const timeoutMs = options.timeoutMs ?? 15_000
  const controller = new AbortController()
  let timedOut = false
  const abortFromExternal = () => controller.abort()

  if (options.signal) {
    options.signal.addEventListener("abort", abortFromExternal, { once: true })
  }

  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    const response = await options.http.send({
      method: "GET",
      url,
      headers: { Accept: "text/calendar" },
      redirect: "follow",
      timeoutMs,
      signal: controller.signal,
      transport: "direct",
      expectedErrorStatuses: [404],
    })

    if (response.status === 404) {
      return {
        ok: false,
        error: { kind: "notFound", status: 404, message: "Calendar feed was not found" },
      }
    }
    if (response.status < 200 || response.status >= 300) {
      return {
        ok: false,
        error: {
          kind: "http",
          status: response.status,
          message: `Calendar feed request failed with status ${response.status}`,
        },
      }
    }

    const text = await response.text()
    try {
      return { ok: true, events: parseIcsEvents(text) }
    } catch (error) {
      return {
        ok: false,
        error: {
          kind: "parse",
          message: error instanceof Error ? error.message : "Invalid ICS response",
        },
      }
    }
  } catch (error) {
    return {
      ok: false,
      error: {
        kind: "network",
        message: timedOut
          ? "Calendar feed request timed out"
          : error instanceof Error
            ? error.message
            : "Calendar feed request failed",
      },
    }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener("abort", abortFromExternal)
  }
}

