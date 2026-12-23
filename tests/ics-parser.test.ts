import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { HttpRequest, HttpResponse } from "@orahako/sdk"
import {
  fetchPartnerEvents,
  IcsParseError,
  normalizeFeedUrl,
  parseDescriptionParts,
  parseIcsEvents,
} from "../src/ics-parser"

const TOKEN = ["abcdefghijklmnop", "qrstuvwxyz123456"].join("")
const FEED_URL = `https://orahako.welain.com/api/calendar?token=${TOKEN}`

afterEach(() => {
  vi.useRealTimers()
})

function calendar(body: string): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    body,
    "END:VCALENDAR",
  ].join("\r\n")
}

function vevent(properties: readonly string[]): string {
  return ["BEGIN:VEVENT", ...properties, "END:VEVENT"].join("\r\n")
}

function fakeHttpResponse(body: string, status = 200): HttpResponse {
  return {
    status,
    headers: {},
    url: FEED_URL,
    text: async () => body,
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  }
}

describe("normalizeFeedUrl", () => {
  it("normalizes webcal and https links and drops extra query parameters", () => {
    expect(normalizeFeedUrl(`webcal://orahako.welain.com/api/calendar?token=${TOKEN}`)).toEqual({
      ok: true,
      url: FEED_URL,
    })
    expect(
      normalizeFeedUrl(
        `  https://orahako.welain.com/api/calendar?foo=bar&token=${TOKEN}&extra=1  `,
      ),
    ).toEqual({ ok: true, url: FEED_URL })
  })

  it.each([
    ["", "empty"],
    ["not a url", "invalidUrl"],
    [`http://orahako.welain.com/api/calendar?token=${TOKEN}`, "unsupportedProtocol"],
    [`https://example.com/api/calendar?token=${TOKEN}`, "unsupportedHost"],
    [`https://orahako.welain.com/api/calendar/other?token=${TOKEN}`, "unsupportedPath"],
    ["https://orahako.welain.com/api/calendar?token=short", "invalidToken"],
    [
      `https://orahako.welain.com/api/calendar?token=${"a".repeat(23)}!`,
      "invalidToken",
    ],
  ] as const)("rejects %s with %s", (input, reason) => {
    expect(normalizeFeedUrl(input)).toEqual({ ok: false, reason })
  })
})

describe("parseIcsEvents", () => {
  it("unfolds CRLF and tab continuations and unescapes text once", () => {
    const ics = calendar(
      vevent([
        "UID:fold-1",
        "DTSTART:20261221T090000",
        "DTEND:20261221T100000",
        "SUMMARY:Line\\, one",
        " ; part\\; two\\nnext\\\\end",
      ]) +
        "\r\n" +
        vevent([
          "UID:fold-2",
          "DTSTART:20261221T110000",
          "DTEND:20261221T120000",
          "SUMMARY:Tab",
          "\tcontinued",
        ]),
    )

    const events = parseIcsEvents(ics)
    expect(events[0]?.title).toBe("Line, one; part; two\nnext\\end")
    expect(events[1]?.title).toBe("Tabcontinued")
  })

  it("accepts a BOM and rejects truncated calendars", () => {
    const valid = calendar(
      vevent([
        "UID:bom-1",
        "DTSTART:20261221T090000",
        "DTEND:20261221T100000",
        "SUMMARY:BOM event",
      ]),
    )
    expect(parseIcsEvents(`\uFEFF${valid}`)).toHaveLength(1)
    expect(() =>
      parseIcsEvents("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Broken"),
    ).toThrow(IcsParseError)
  })

  it("isolates nested VALARM properties from the event", () => {
    const ics = calendar(
      [
        "BEGIN:VEVENT",
        "UID:alarm-1",
        "DTSTART:20261221T090000",
        "DTEND:20261221T100000",
        "SUMMARY:Alarm event",
        "DESCRIPTION:真实描述",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        "DESCRIPTION:告警描述",
        "TRIGGER:-PT10M",
        "END:VALARM",
        "END:VEVENT",
      ].join("\r\n"),
    )

    expect(parseIcsEvents(ics)[0]?.description).toBe("真实描述")
  })

  it("converts UTC to device-local time and splits events across midnight", () => {
    const ics = calendar(
      vevent([
        "UID:midnight-1",
        "DTSTART:20261221T150000Z",
        "DTEND:20261222T020000Z",
        "SUMMARY:跨午夜",
      ]),
    )

    expect(parseIcsEvents(ics)).toEqual([
      {
        uid: "midnight-1",
        title: "跨午夜",
        category: "event",
        date: "2026-12-21",
        startMinute: 23 * 60,
        endMinute: 1440,
      },
      {
        uid: "midnight-1",
        title: "跨午夜",
        category: "event",
        date: "2026-12-22",
        startMinute: 0,
        endMinute: 10 * 60,
      },
    ])
  })

  it("supports floating local times and exclusive all-day date ranges", () => {
    const floating = vevent([
      "UID:floating-1",
      "DTSTART:20261221T093000",
      "DTEND:20261221T110000",
      "SUMMARY:浮动时间",
    ])
    const allDay = vevent([
      "UID:allday-1",
      "DTSTART;VALUE=DATE:20261222",
      "DTEND;VALUE=DATE:20261224",
      "SUMMARY:全天日程",
    ])

    expect(parseIcsEvents(calendar(`${floating}\r\n${allDay}`))).toEqual([
      {
        uid: "floating-1",
        title: "浮动时间",
        category: "event",
        date: "2026-12-21",
        startMinute: 570,
        endMinute: 660,
      },
      {
        uid: "allday-1",
        title: "全天日程",
        category: "event",
        date: "2026-12-22",
        startMinute: 0,
        endMinute: 1440,
      },
      {
        uid: "allday-1",
        title: "全天日程",
        category: "event",
        date: "2026-12-23",
        startMinute: 0,
        endMinute: 1440,
      },
    ])
  })

  it("recognizes exam prefixes, categories, courses, and normal events", () => {
    const events = parseIcsEvents(
      calendar(
        [
          vevent([
            "UID:exam-prefix",
            "DTSTART:20261221T090000",
            "DTEND:20261221T100000",
            "SUMMARY:【考试】高等数学",
          ]),
          vevent([
            "UID:exam-en",
            "DTSTART:20261221T100000",
            "DTEND:20261221T110000",
            "SUMMARY:[Exam] Physics",
          ]),
          vevent([
            "UID:exam-empty-title",
            "DTSTART:20261221T110000",
            "DTEND:20261221T120000",
            "SUMMARY:【考试】",
          ]),
          vevent([
            "UID:exam-category",
            "DTSTART:20261221T120000",
            "DTEND:20261221T130000",
            "SUMMARY:化学",
            "CATEGORIES:EXAM,LAB",
          ]),
          vevent([
            "UID:course-category",
            "DTSTART:20261221T130000",
            "DTEND:20261221T140000",
            "SUMMARY:编译原理",
            "CATEGORIES:COURSE",
          ]),
          vevent([
            "UID:normal",
            "DTSTART:20261221T140000",
            "DTEND:20261221T150000",
            "SUMMARY:社团活动",
          ]),
        ].join("\r\n"),
      ),
    )

    expect(events.find((event) => event.uid === "exam-prefix")).toMatchObject({
      title: "高等数学",
      category: "exam",
    })
    expect(events.find((event) => event.uid === "exam-en")).toMatchObject({
      title: "Physics",
      category: "exam",
    })
    expect(events.find((event) => event.uid === "exam-empty-title")).toMatchObject({
      title: "【考试】",
      category: "exam",
    })
    expect(events.find((event) => event.uid === "exam-category")?.category).toBe("exam")
    expect(events.find((event) => event.uid === "course-category")?.category).toBe("course")
    expect(events.find((event) => event.uid === "normal")?.category).toBe("event")
  })

  it("skips invalid events, skips empty summaries, and generates fallback UIDs", () => {
    const events = parseIcsEvents(
      calendar(
        [
          vevent([
            "UID:missing-start",
            "DTEND:20261221T100000",
            "SUMMARY:No start",
          ]),
          vevent([
            "UID:bad-range",
            "DTSTART:20261221T100000",
            "DTEND:20261221T100000",
            "SUMMARY:Bad range",
          ]),
          vevent([
            "UID:empty-title",
            "DTSTART:20261221T100000",
            "DTEND:20261221T110000",
            "SUMMARY:   ",
          ]),
          vevent([
            "DTSTART:20261221T110000",
            "DTEND:20261221T120000",
            "SUMMARY:Fallback UID",
          ]),
        ].join("\r\n"),
      ),
    )

    expect(events).toHaveLength(1)
    expect(events[0]?.uid).toBe("2026-12-21:660:Fallback UID")
    expect(parseIcsEvents("BEGIN:VCALENDAR\r\nEND:VCALENDAR")).toEqual([])
  })

  it("splits multi-part descriptions", () => {
    expect(parseDescriptionParts("张老师 · 座位 A12 · 带计算器")).toEqual([
      "张老师",
      "座位 A12",
      "带计算器",
    ])
  })
})

describe("fetchPartnerEvents", () => {
  it("requests the feed via ctx.http.send with direct transport", async () => {
    const send = vi.fn(async (_request: HttpRequest) =>
      fakeHttpResponse("BEGIN:VCALENDAR\r\nEND:VCALENDAR"),
    )

    const result = await fetchPartnerEvents(FEED_URL, {
      http: { send },
    })

    expect(result).toEqual({ ok: true, events: [] })
    expect(send).toHaveBeenCalledTimes(1)
    const request = send.mock.calls[0]?.[0]
    expect(request).toMatchObject({
      method: "GET",
      url: FEED_URL,
      headers: { Accept: "text/calendar" },
      redirect: "follow",
      transport: "direct",
      expectedErrorStatuses: [404],
      timeoutMs: 15_000,
    })
    expect(request?.signal).toBeInstanceOf(AbortSignal)
  })

  it("maps HTTP, network, and parse failures", async () => {
    const notFound = await fetchPartnerEvents(FEED_URL, {
      http: { send: vi.fn(async () => fakeHttpResponse("", 404)) },
    })
    expect(notFound).toMatchObject({ ok: false, error: { kind: "notFound", status: 404 } })

    const httpError = await fetchPartnerEvents(FEED_URL, {
      http: { send: vi.fn(async () => fakeHttpResponse("", 500)) },
    })
    expect(httpError).toMatchObject({ ok: false, error: { kind: "http", status: 500 } })

    const network = await fetchPartnerEvents(FEED_URL, {
      http: {
        send: vi.fn(async () => {
          throw new Error("offline")
        }),
      },
    })
    expect(network).toMatchObject({ ok: false, error: { kind: "network" } })

    const invalid = await fetchPartnerEvents(FEED_URL, {
      http: { send: vi.fn(async () => fakeHttpResponse("not an ics")) },
    })
    expect(invalid).toMatchObject({ ok: false, error: { kind: "parse" } })

    const truncated = await fetchPartnerEvents(FEED_URL, {
      http: {
        send: vi.fn(async () =>
          fakeHttpResponse("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Broken"),
        ),
      },
    })
    expect(truncated).toMatchObject({ ok: false, error: { kind: "parse" } })
  })

  it("aborts a stalled request at the configured timeout", async () => {
    vi.useFakeTimers()
    const send = vi.fn(
      (request: HttpRequest) =>
        new Promise<HttpResponse>((_resolve, reject) => {
          request.signal?.addEventListener("abort", () => reject(new Error("aborted")))
        }),
    )

    const pending = fetchPartnerEvents(FEED_URL, {
      http: { send },
      timeoutMs: 1000,
    })
    await vi.advanceTimersByTimeAsync(1000)
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: { kind: "network" },
    })
  })

  it("parses the realistic Orahako fixture with BOM and folded lines", () => {
    const fixture = readFileSync(
      resolve(process.cwd(), "tests/fixtures/orahako-feed.ics"),
      "utf8",
    )
    const events = parseIcsEvents(`\uFEFF${fixture}`)

    expect(events).toEqual([
      {
        uid: "course-data-structures",
        title: "数据结构",
        location: "主楼 A101",
        description: "张老师 · 主楼 A101 · 带计算器",
        category: "event",
        date: "2026-12-21",
        startMinute: 480,
        endMinute: 575,
      },
      {
        uid: "exam-math",
        title: "高等数学（上）",
        location: "教学楼 B201",
        description: "座位 B12 · 带学生证 · 提前十分钟入场",
        category: "exam",
        date: "2026-12-22",
        startMinute: 540,
        endMinute: 660,
      },
    ])
  })
})
