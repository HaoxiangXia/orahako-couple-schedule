import { useMemo, useRef, useState } from "react"
import { Button } from "@orahako/ui-primitives"
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
} from "lucide-react"
import type { CoupleTranslator } from "../dictionary"
import {
  addDays,
  buildMonthGrid,
  eventKey,
  eventsOnDate,
  formatMinutes,
  formatTimeRange,
  groupExams,
  layoutDayLanes,
  minutesOfDay,
  parseLocalDate,
  resolveDayWindow,
  shortExamDate,
  startOfWeekMonday,
  stripExamTitlePrefix,
  type ExamItem,
} from "../events"
import type { DisplayEvent } from "../types"
import { TimelineEventBlock } from "./TimelineEventBlock"

export interface DayCompareViewProps {
  readonly t: CoupleTranslator
  readonly selectedDate: string
  readonly today: string
  readonly now: Date
  readonly partnerName: string
  readonly myEvents: readonly DisplayEvent[]
  readonly partnerEvents: readonly DisplayEvent[]
  readonly partnerExams: readonly DisplayEvent[]
  readonly scheduleAvailable: boolean
  readonly onSelectDate: (date: string) => void
  readonly onOpenDetail: (event: DisplayEvent) => void
}

const WEEKDAY_KEYS = [
  "weekday.mon",
  "weekday.tue",
  "weekday.wed",
  "weekday.thu",
  "weekday.fri",
  "weekday.sat",
  "weekday.sun",
] as const

const DAY_START_MINUTE = 8 * 60
const DAY_END_MINUTE = 18 * 60
const DAY_HOUR_HEIGHT = 64

function countdownLabel(t: CoupleTranslator, days: number): string {
  if (days === 0) return t("summary.examCountdownToday")
  if (days === 1) return t("summary.examCountdownTomorrow")
  return t("summary.examCountdownDays", { days })
}

function examCountdownClass(isUpcoming: boolean, days: number): string {
  if (!isUpcoming) {
    return "bg-[#F3F4F6] text-[#6B7280] dark:bg-[#1F2937] dark:text-[#9CA3AF]"
  }
  if (days === 0) {
    return "bg-[#FEE2E2] text-[#B91C1C] dark:bg-[#451A1A] dark:text-[#FCA5A5]"
  }
  if (days >= 1 && days <= 3) {
    return "bg-[#FEF3C7] text-[#B45309] dark:bg-[#3B2A0B] dark:text-[#FCD34D]"
  }
  return "bg-[#F3F4F6] text-[#6B7280] dark:bg-[#1F2937] dark:text-[#9CA3AF]"
}

function ExamCard({
  t,
  item,
  isUpcoming,
  onOpenDetail,
}: {
  readonly t: CoupleTranslator
  readonly item: ExamItem
  readonly isUpcoming: boolean
  readonly onOpenDetail: (event: DisplayEvent) => void
}) {
  const { event } = item
  const displayTitle = stripExamTitlePrefix(event.title)
  const timeRange = formatTimeRange(event.startMinute, event.endMinute)
  const countdownClass = examCountdownClass(isUpcoming, item.countdownDays)

  return (
    <button
      type="button"
      onClick={() => onOpenDetail(event)}
      className="w-full min-w-0 max-w-full rounded-2xl border border-border/70 bg-card p-2.5 text-left transition-[transform,background-color] hover:bg-muted/30 active:scale-[0.98]"
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="whitespace-nowrap text-[11px] tabular-nums text-[#6B7280] dark:text-[#9CA3AF]">
          {shortExamDate(event.date)}
        </span>
        <span
          className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] tabular-nums ${countdownClass}`}
        >
          {isUpcoming
            ? countdownLabel(t, item.countdownDays)
            : t("day.endedExams")}
        </span>
      </div>
      <p className="mt-1.5 line-clamp-2 min-w-0 break-words text-[13px] font-semibold leading-[1.35] text-[#1F2937] dark:text-[#F3F4F6]">
        {displayTitle}
      </p>
      <p className="mt-1 min-w-0 whitespace-nowrap text-[11px] tabular-nums text-[#6B7280] dark:text-[#9CA3AF]">
        {timeRange}
      </p>
      {event.location ? (
        <p className="mt-1 line-clamp-2 min-w-0 break-words text-[11px] text-[#9CA3AF] dark:text-[#6B7280]">
          {event.location}
        </p>
      ) : null}
    </button>
  )
}

function ExamList({
  t,
  items,
  isUpcoming,
  onOpenDetail,
}: {
  readonly t: CoupleTranslator
  readonly items: readonly ExamItem[]
  readonly isUpcoming: boolean
  readonly onOpenDetail: (event: DisplayEvent) => void
}) {
  return (
    <div className="grid gap-2">
      {items.map((item) => (
        <ExamCard
          key={eventKey(item.event)}
          t={t}
          item={item}
          isUpcoming={isUpcoming}
          onOpenDetail={onOpenDetail}
        />
      ))}
    </div>
  )
}

function ExamSection({
  t,
  upcoming,
  ended,
  endedOpen,
  onToggleEnded,
  onOpenDetail,
}: {
  readonly t: CoupleTranslator
  readonly upcoming: readonly ExamItem[]
  readonly ended: readonly ExamItem[]
  readonly endedOpen: boolean
  readonly onToggleEnded: () => void
  readonly onOpenDetail: (event: DisplayEvent) => void
}) {
  return (
    <section className="min-w-0 space-y-2">
      {upcoming.length > 0 ? (
        <ExamList
          t={t}
          items={upcoming}
          isUpcoming
          onOpenDetail={onOpenDetail}
        />
      ) : (
        <p className="px-1 text-xs text-muted-foreground">
          {t("day.noUpcomingExams")}
        </p>
      )}
      {ended.length > 0 ? (
        <div className="space-y-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-full justify-start px-1 text-[11px] text-muted-foreground"
            aria-expanded={endedOpen}
            onClick={onToggleEnded}
          >
            {endedOpen ? (
              <ChevronUp className="size-3.5" />
            ) : (
              <ChevronDown className="size-3.5" />
            )}
            {t("day.endedExams")} {ended.length}
          </Button>
          {endedOpen ? (
            <ExamList
              t={t}
              items={ended}
              isUpcoming={false}
              onOpenDetail={onOpenDetail}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

function OwnerHeading({
  t,
  partnerName,
  scheduleAvailable,
}: {
  readonly t: CoupleTranslator
  readonly partnerName: string
  readonly scheduleAvailable: boolean
}) {
  const columns = scheduleAvailable ? "grid-cols-2" : "grid-cols-1"
  return (
    <div className={`grid h-7 min-w-0 items-center gap-1.5 pl-[42px] ${columns}`}>
      {scheduleAvailable ? (
        <div className="flex min-w-0 justify-center">
          <span className="inline-flex max-w-full items-center truncate rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
            {t("day.me")}
          </span>
        </div>
      ) : null}
      <div className="flex min-w-0 justify-center">
        <span className="inline-flex max-w-full items-center truncate rounded-full bg-rose-500/12 px-2.5 py-0.5 text-xs font-medium text-rose-600 dark:bg-rose-500/20 dark:text-rose-300">
          {partnerName}
        </span>
      </div>
    </div>
  )
}

export function DayCompareView({
  t,
  selectedDate,
  today,
  now,
  partnerName,
  myEvents,
  partnerEvents,
  partnerExams,
  scheduleAvailable,
  onSelectDate,
  onOpenDetail,
}: DayCompareViewProps) {
  const [endedOpen, setEndedOpen] = useState(false)
  const [monthOpen, setMonthOpen] = useState(false)
  const parsedSelected = parseLocalDate(selectedDate)
  const [viewYear, setViewYear] = useState(() => parsedSelected.getFullYear())
  const [viewMonth, setViewMonth] = useState(() => parsedSelected.getMonth() + 1)
  const swipeStartYRef = useRef<number | null>(null)

  const partnerEventDates = useMemo(() => {
    const dates = new Set<string>()
    for (const event of partnerEvents) {
      if (event.category !== "exam") dates.add(event.date)
    }
    return dates
  }, [partnerEvents])

  const weekStart = startOfWeekMonday(selectedDate)
  const weekDates = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))
  const monthCells = useMemo(
    () => (monthOpen ? buildMonthGrid(viewYear, viewMonth) : []),
    [monthOpen, viewMonth, viewYear],
  )

  const toggleMonth = () => {
    if (!monthOpen) {
      setViewYear(parsedSelected.getFullYear())
      setViewMonth(parsedSelected.getMonth() + 1)
      setMonthOpen(true)
    } else {
      setMonthOpen(false)
    }
  }

  const shiftMonth = (delta: number) => {
    const shifted = new Date(viewYear, viewMonth - 1 + delta, 1)
    setViewYear(shifted.getFullYear())
    setViewMonth(shifted.getMonth() + 1)
  }

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    swipeStartYRef.current = event.touches[0]?.clientY ?? null
  }

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const startY = swipeStartYRef.current
    swipeStartYRef.current = null
    if (startY === null) return
    const endY = event.changedTouches[0]?.clientY
    if (endY === undefined) return
    const deltaY = endY - startY
    if (deltaY > 28 && !monthOpen) {
      setViewYear(parsedSelected.getFullYear())
      setViewMonth(parsedSelected.getMonth() + 1)
      setMonthOpen(true)
    } else if (deltaY < -28 && monthOpen) {
      setMonthOpen(false)
    }
  }

  const handleSelectDateFromMonth = (date: string) => {
    onSelectDate(date)
    setMonthOpen(false)
  }

  const displayYear = monthOpen ? viewYear : parsedSelected.getFullYear()
  const displayMonth = monthOpen ? viewMonth : parsedSelected.getMonth() + 1

  const mine = eventsOnDate(myEvents, selectedDate).filter(
    (event) => event.category !== "exam",
  )
  const partner = eventsOnDate(partnerEvents, selectedDate).filter(
    (event) => event.category !== "exam",
  )
  const visibleMine = scheduleAvailable ? mine : []
  const windowEvents = [...visibleMine, ...partner]
  const includesToday = selectedDate === today
  const window = resolveDayWindow(
    windowEvents,
    DAY_START_MINUTE,
    DAY_END_MINUTE,
  )
  const hourCount = Math.max(1, (window.endMinute - window.startMinute) / 60)
  const bodyHeight = hourCount * DAY_HOUR_HEIGHT
  const hourMarks = Array.from({ length: hourCount + 1 }, (_, index) => {
    return window.startMinute + index * 60
  })
  const currentMinute = minutesOfDay(now)
  const showCurrentLine =
    includesToday &&
    currentMinute >= window.startMinute &&
    currentMinute <= window.endMinute
  const currentTop =
    ((currentMinute - window.startMinute) /
      Math.max(1, window.endMinute - window.startMinute)) *
    100

  const partnerExamGroups = groupExams(partnerExams, now)
  const hasPartnerExams = partnerExams.length > 0
  const hasExamRail = hasPartnerExams
  const timelineColumns = scheduleAvailable ? "grid-cols-2" : "grid-cols-1"

  return (
    <div className="space-y-3">
      <div
        className="rounded-2xl border border-border/70 bg-card px-1.5 pt-1.5 pb-1 shadow-[0_1px_2px_oklch(0_0_0/0.04)]"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {monthOpen ? (
          <div data-testid="month-calendar" className="space-y-2 px-1 pb-1">
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 rounded-full text-muted-foreground"
                aria-label={t("day.previousMonth")}
                onClick={() => shiftMonth(-1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="text-xs font-semibold tabular-nums text-foreground">
                {t("day.monthLabel", { year: viewYear, month: viewMonth })}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7 rounded-full text-muted-foreground"
                aria-label={t("day.nextMonth")}
                onClick={() => shiftMonth(1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-muted-foreground">
              {WEEKDAY_KEYS.map((key) => (
                <span key={key} className="truncate py-0.5">
                  {t(key)}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {monthCells.map(({ date, inMonth }) => {
                const selected = date === selectedDate
                const isToday = date === today
                const hasEvent = partnerEventDates.has(date)
                return (
                  <button
                    key={date}
                    type="button"
                    data-date={date}
                    aria-pressed={selected}
                    onClick={() => handleSelectDateFromMonth(date)}
                    className={[
                      "relative flex min-h-9 min-w-0 flex-col items-center justify-center rounded-xl px-0.5 py-1 text-xs transition-colors",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : isToday
                          ? "bg-primary/10 text-primary"
                          : inMonth
                            ? "text-foreground hover:bg-muted"
                            : "text-muted-foreground/45 hover:bg-muted/60",
                    ].join(" ")}
                  >
                    <span className="font-semibold tabular-nums leading-none">
                      {parseLocalDate(date).getDate()}
                    </span>
                    {isToday && !selected ? (
                      <span className="mt-0.5 text-[9px] font-medium leading-none text-primary">
                        {t("day.todayShort")}
                      </span>
                    ) : hasEvent ? (
                      <span
                        className={`mt-1 size-1 rounded-full ${
                          selected ? "bg-primary-foreground/80" : "bg-rose-400"
                        }`}
                        aria-hidden="true"
                      />
                    ) : (
                      <span className="mt-1 size-1" aria-hidden="true" />
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 rounded-full text-muted-foreground"
              aria-label={t("day.previous")}
              onClick={() => onSelectDate(addDays(selectedDate, -1))}
            >
              <ChevronLeft className="size-4" />
            </Button>

            <div className="grid min-w-0 grid-cols-7 gap-1">
              {weekDates.map((date, index) => {
                const selected = date === selectedDate
                const isToday = date === today
                return (
                  <button
                    key={date}
                    type="button"
                    data-date={date}
                    aria-pressed={selected}
                    onClick={() => onSelectDate(date)}
                    className={[
                      "flex min-w-0 flex-col items-center rounded-xl px-0.5 py-1 text-[10px] transition-colors",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : isToday
                          ? "bg-primary/10 text-primary hover:bg-primary/15"
                          : "text-muted-foreground hover:bg-muted",
                    ].join(" ")}
                  >
                    <span className="truncate font-medium">
                      {t(WEEKDAY_KEYS[index]!)}
                    </span>
                    <span className="text-xs font-semibold tabular-nums leading-tight">
                      {parseLocalDate(date).getDate()}
                    </span>
                    {isToday && !selected ? (
                      <span
                        data-testid="today-marker"
                        className="text-[9px] font-medium leading-none text-primary"
                      >
                        {t("day.todayShort")}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 rounded-full text-muted-foreground"
              aria-label={t("day.next")}
              onClick={() => onSelectDate(addDays(selectedDate, 1))}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        )}

        <button
          type="button"
          data-testid="month-calendar-toggle"
          aria-expanded={monthOpen}
          aria-label={monthOpen ? t("day.collapseMonth") : t("day.expandMonth")}
          onClick={toggleMonth}
          className="mt-1 flex w-full flex-col items-center gap-0.5 rounded-xl py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <span className="tabular-nums">
            {t("day.monthLabel", { year: displayYear, month: displayMonth })}
          </span>
          <span
            className="h-1 w-8 rounded-full bg-muted-foreground/25"
            aria-hidden="true"
          />
        </button>
      </div>

      <div
        className={
          hasExamRail
            ? "grid grid-cols-[minmax(0,58fr)_minmax(0,42fr)] gap-3"
            : "grid grid-cols-1"
        }
      >
        <section className="min-w-0 space-y-2">
          <OwnerHeading
            t={t}
            partnerName={partnerName}
            scheduleAvailable={scheduleAvailable}
          />

          <div data-testid="day-timeline" className="min-w-0 pt-2">
            <div
              className="grid grid-cols-[42px_minmax(0,1fr)]"
              style={{ height: bodyHeight }}
            >
              <div className="relative min-h-0">
                {hourMarks.map((minute) => (
                  <span
                    key={minute}
                    data-testid="hour-time-label"
                    className="absolute right-1.5 -translate-y-1/2 text-[10px] tabular-nums text-muted-foreground"
                    style={{
                      top: ((minute - window.startMinute) / 60) * DAY_HOUR_HEIGHT,
                    }}
                  >
                    {formatMinutes(minute)}
                  </span>
                ))}
              </div>

              <div className="relative min-h-0">
                {hourMarks.map((minute) => (
                  <div
                    key={minute}
                    data-testid="hour-grid-line"
                    className="pointer-events-none absolute inset-x-0 z-0 border-t border-[rgba(15,23,42,0.045)] dark:border-[rgba(255,255,255,0.06)]"
                    style={{
                      top: ((minute - window.startMinute) / 60) * DAY_HOUR_HEIGHT,
                    }}
                    aria-hidden="true"
                  />
                ))}

                {scheduleAvailable ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-1/2 z-0 border-l border-[rgba(15,23,42,0.045)] dark:border-[rgba(255,255,255,0.06)]"
                  />
                ) : null}

                <div
                  className={`absolute inset-0 grid gap-1.5 ${timelineColumns}`}
                >
                  {scheduleAvailable ? (
                    <div data-owner-column="me" className="relative min-w-0">
                      {layoutDayLanes(
                        visibleMine,
                        window.startMinute,
                        window.endMinute,
                      ).map(
                        ({
                          event,
                          leftPercent,
                          widthPercent,
                          topPercent,
                          heightPercent,
                        }) => (
                          <TimelineEventBlock
                            key={eventKey(event)}
                            t={t}
                            event={event}
                            leftPercent={leftPercent}
                            widthPercent={widthPercent}
                            topPercent={topPercent}
                            heightPercent={heightPercent}
                            onOpenDetail={onOpenDetail}
                          />
                        ),
                      )}
                    </div>
                  ) : null}

                  <div data-owner-column="partner" className="relative min-w-0">
                    {layoutDayLanes(
                      partner,
                      window.startMinute,
                      window.endMinute,
                    ).map(
                      ({
                        event,
                        leftPercent,
                        widthPercent,
                        topPercent,
                        heightPercent,
                      }) => (
                        <TimelineEventBlock
                          key={eventKey(event)}
                          t={t}
                          event={event}
                          leftPercent={leftPercent}
                          widthPercent={widthPercent}
                          topPercent={topPercent}
                          heightPercent={heightPercent}
                          onOpenDetail={onOpenDetail}
                        />
                      ),
                    )}
                  </div>
                </div>

                {windowEvents.length === 0 ? (
                  <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center text-xs text-muted-foreground">
                    {t("day.noEvents")}
                  </div>
                ) : null}

                {showCurrentLine ? (
                  <div
                    data-testid="current-time-line"
                    className="pointer-events-none absolute inset-x-0 z-[5] flex items-center"
                    style={{ top: `${currentTop}%` }}
                    aria-label={t("day.currentTime")}
                  >
                    <span className="size-1.5 -translate-x-1/2 rounded-full bg-destructive ring-2 ring-background" />
                    <span className="h-px flex-1 bg-destructive" />
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {hasExamRail ? (
          <aside className="sticky top-3 min-w-0 space-y-3 self-start overflow-x-clip">
            {hasPartnerExams ? (
              <>
                <h2 className="flex h-7 items-center gap-1.5 text-sm font-semibold tracking-tight">
                  <CalendarDays className="size-4" />
                  {t("day.partnerExams", { name: partnerName })}
                </h2>
                <ExamSection
                  t={t}
                  upcoming={partnerExamGroups.upcoming}
                  ended={partnerExamGroups.ended}
                  endedOpen={endedOpen}
                  onToggleEnded={() => setEndedOpen((open) => !open)}
                  onOpenDetail={onOpenDetail}
                />
              </>
            ) : null}
          </aside>
        ) : null}
      </div>
    </div>
  )
}
