import { Badge, Button, Card, CardContent } from "@orahako/ui-primitives"
import { Clock3, Settings } from "lucide-react"
import { syncErrorText, type CoupleTranslator } from "../dictionary"
import {
  formatMinutes,
  formatTimeRange,
  getNextPartnerEvent,
  getNextPartnerExam,
  getPartnerStatus,
  localDayDiff,
  minutesOfDay,
  shortExamDate,
  stripExamTitlePrefix,
  toLocalDateString,
} from "../events"
import { AUTO_REFRESH_INTERVAL_MS } from "../types"
import type { CoupleEvent, SyncError } from "../types"

export interface SummaryCardProps {
  readonly t: CoupleTranslator
  readonly partnerName: string
  readonly events: readonly CoupleEvent[]
  readonly now: Date
  readonly lastError: SyncError | null
  readonly lastSyncedAt: number | null
  readonly syncing: boolean
  readonly onRetry: () => void
  readonly onOpenSettings: () => void
}

function formatCompactSyncTime(timestamp: number, today: string): string {
  const date = new Date(timestamp)
  const dateStr = toLocalDateString(date)
  const timeStr = formatMinutes(minutesOfDay(date))
  return dateStr === today ? timeStr : `${shortExamDate(dateStr)} ${timeStr}`
}

function countdownText(t: CoupleTranslator, days: number): string {
  if (days === 0) return t("summary.examCountdownToday")
  if (days === 1) return t("summary.examCountdownTomorrow")
  return t("summary.examCountdownDays", { days })
}

function examUrgencyClass(days: number): string {
  if (days === 0) {
    return "bg-[#FEE2E2] text-[#B91C1C] dark:bg-[#451A1A] dark:text-[#FCA5A5]"
  }
  if (days >= 1 && days <= 3) {
    return "bg-[#FEF3C7] text-[#B45309] dark:bg-[#3B2A0B] dark:text-[#FCD34D]"
  }
  return "bg-[#F3F4F6] text-[#6B7280] dark:bg-[#1F2937] dark:text-[#9CA3AF]"
}

export function SummaryCard({
  t,
  partnerName,
  events,
  now,
  lastError,
  lastSyncedAt,
  syncing,
  onRetry,
  onOpenSettings,
}: SummaryCardProps) {
  const status = getPartnerStatus(events, now)
  const today = toLocalDateString(now)
  const tomorrow = toLocalDateString(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1),
  )
  const isStale =
    lastSyncedAt !== null && now.getTime() - lastSyncedAt > AUTO_REFRESH_INTERVAL_MS

  const compactSyncLabel =
    lastSyncedAt === null
      ? t("summary.neverSyncedShort")
      : isStale
        ? t("summary.staleShort", {
            time: formatCompactSyncTime(lastSyncedAt, today),
          })
        : t("summary.syncedShort", {
            time: formatCompactSyncTime(lastSyncedAt, today),
          })

  const syncIndicator = syncing ? (
    <Badge variant="secondary" className="shrink-0">
      {t("page.refreshing")}
    </Badge>
  ) : !lastError ? (
    <span
      data-testid="summary-sync-time"
      className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-muted-foreground"
    >
      {compactSyncLabel}
    </span>
  ) : null

  const nextCourse = getNextPartnerEvent(events, now)
  const nextExam = getNextPartnerExam(
    events,
    now,
    status.kind === "busy" && status.event.category === "exam"
      ? status.event
      : undefined,
  )

  const nextWhen = nextCourse
    ? nextCourse.date === today
      ? t("summary.nextToday", {
          time: formatTimeRange(nextCourse.startMinute, nextCourse.endMinute),
        })
      : nextCourse.date === tomorrow
        ? t("summary.nextTomorrow", {
            time: formatTimeRange(nextCourse.startMinute, nextCourse.endMinute),
          })
        : t("summary.nextDate", {
            date: shortExamDate(nextCourse.date),
            time: formatTimeRange(nextCourse.startMinute, nextCourse.endMinute),
          })
    : null

  const nextExamDays = nextExam ? localDayDiff(today, nextExam.date) : null
  const isExamBusy = status.kind === "busy" && status.event.category === "exam"
  const progressPercent =
    status.kind === "busy"
      ? Math.min(
          100,
          Math.max(
            0,
            ((minutesOfDay(now) - status.event.startMinute) /
              Math.max(1, status.event.endMinute - status.event.startMinute)) *
              100,
          ),
        )
      : 0

  return (
    <Card
      data-testid="summary-card"
      className="overflow-hidden border border-border/70 bg-card"
    >
      <CardContent className="space-y-3 p-4">
        {status.kind === "free" ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                data-testid="summary-status-icon"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#D1FAE5] dark:bg-[#14533D]"
                aria-hidden="true"
              >
                <Clock3
                  data-testid="summary-status-icon-glyph"
                  className="size-4 text-[#059669] dark:text-[#34D399]"
                />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">
                  {t("summary.title", { name: partnerName })}
                </p>
                <p className="text-sm font-semibold text-[#065F46] sm:text-base dark:text-[#A7F3D0]">
                  {t("summary.noClass")}
                </p>
              </div>
            </div>
            {syncIndicator}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  data-testid="summary-status-icon"
                  className={`flex size-7 shrink-0 items-center justify-center rounded-full ${
                    isExamBusy
                      ? "bg-destructive/15 text-destructive"
                      : "bg-primary/15 text-primary"
                  }`}
                  aria-hidden="true"
                >
                  <Clock3
                    data-testid="summary-status-icon-glyph"
                    className="size-3.5"
                  />
                </span>
                <span className="truncate text-sm font-medium text-muted-foreground">
                  {isExamBusy
                    ? t("summary.statusInExam", { name: partnerName })
                    : t("summary.statusInClass", { name: partnerName })}
                </span>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
                  isExamBusy
                    ? "bg-destructive text-white"
                    : "bg-primary text-primary-foreground"
                }`}
              >
                {t("summary.remaining", { minutes: status.remainingMinutes })}
              </span>
            </div>

            <div className="space-y-0.5">
              <p className="break-words text-lg font-bold leading-snug text-foreground">
                {isExamBusy
                  ? stripExamTitlePrefix(status.event.title)
                  : status.event.title}
              </p>
              {status.event.location ? (
                <p className="truncate text-xs text-muted-foreground">
                  {status.event.location}
                </p>
              ) : null}
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                data-testid="summary-progress-bar"
                className={`h-full rounded-full transition-[width] ${
                  isExamBusy ? "bg-destructive" : "bg-primary"
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
              <span>
                {formatMinutes(status.event.startMinute)} -{" "}
                {formatMinutes(status.event.endMinute)}
              </span>
              {syncIndicator}
            </div>
          </div>
        )}

        {(nextCourse || nextExam) && (
          <div className="divide-y divide-border/50 rounded-xl bg-muted/50 px-3 py-0.5">
            {nextCourse ? (
              <div className="min-w-0 py-2">
                <p className="flex min-w-0 items-baseline">
                  <span className="mr-1.5 shrink-0 text-[11px] text-muted-foreground">
                    {t("summary.next")}
                  </span>
                  <span className="truncate text-sm font-medium text-foreground">
                    {nextCourse.title}
                  </span>
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {[nextWhen, nextCourse.location].filter(Boolean).join(" · ")}
                </p>
              </div>
            ) : null}
            {nextExam && nextExamDays !== null ? (
              <div className="flex min-w-0 items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="flex min-w-0 items-baseline">
                    <span className="mr-1.5 shrink-0 text-[11px] text-muted-foreground">
                      {t("summary.nextExam")}
                    </span>
                    <span className="truncate text-sm font-medium text-foreground">
                      {stripExamTitlePrefix(nextExam.title)}
                    </span>
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {[
                      shortExamDate(nextExam.date),
                      formatTimeRange(nextExam.startMinute, nextExam.endMinute),
                      nextExam.location,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <span
                  data-testid="summary-exam-countdown"
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums ${examUrgencyClass(nextExamDays)}`}
                >
                  {countdownText(t, nextExamDays)}
                </span>
              </div>
            ) : null}
          </div>
        )}

        {lastError ? (
          <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
            <p role="alert" className="text-sm text-destructive">
              {syncErrorText(t, lastError)}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={onRetry}>
                {t("summary.retry")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={lastError.kind === "notFound" ? "default" : "ghost"}
                onClick={onOpenSettings}
              >
                <Settings className="size-3.5" />
                {t("summary.openSettings")}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
