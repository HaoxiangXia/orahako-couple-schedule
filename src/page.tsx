import { useEffect, useMemo, useRef, useState } from "react"
import type { DerivedComponentProps } from "@orahako/sdk"
import {
  Button,
  Skeleton,
  Spinner,
} from "@orahako/ui-primitives"
import { Heart, RefreshCw, Settings } from "lucide-react"
import { DayCompareView } from "./components/DayCompareView"
import { EventDetailModal } from "./components/EventDetailModal"
import { PartnerSettingsModal } from "./components/PartnerSettingsModal"
import { SetupGuide } from "./components/SetupGuide"
import { SummaryCard } from "./components/SummaryCard"
import type { CoupleDictionary } from "./dictionary"
import { toLocalDateString } from "./events"
import {
  asPartnerEvents,
  extractMySchedule,
} from "./schedule-bridge"
import type { CoupleStoreInstance } from "./store"
import type {
  DisplayEvent,
  PageInject,
} from "./types"

export type CoupleSchedulePageProps = DerivedComponentProps<
  Record<string, never>,
  CoupleDictionary,
  undefined,
  CoupleStoreInstance,
  PageInject
>

export function CoupleSchedulePage({
  t,
  locale,
  useStore,
  useSchedule,
  useHydrated,
  useSyncing,
  bindAndSync,
  bindOffline,
  saveSettings,
  syncNow,
  maybeAutoSync,
  unbind,
}: CoupleSchedulePageProps) {
  const state = useStore()
  const schedule = useSchedule()
  const hydrated = useHydrated()
  const syncing = useSyncing()
  const [now, setNow] = useState(() => new Date())
  const today = toLocalDateString(now)
  const [selectedDate, setSelectedDate] = useState(() => toLocalDateString(new Date()))
  const [detailEvent, setDetailEvent] = useState<DisplayEvent | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const previousTodayRef = useRef(today)

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    const previousToday = previousTodayRef.current
    if (previousToday === today) return

    if (selectedDate === previousToday) setSelectedDate(today)
    previousTodayRef.current = today
  }, [today, selectedDate])

  useEffect(() => {
    if (hydrated) maybeAutoSync()
  }, [hydrated, maybeAutoSync])

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return
      setNow(new Date())
      if (hydrated) maybeAutoSync()
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange)
  }, [hydrated, maybeAutoSync])

  const scheduleAvailable = schedule !== undefined
  const partnerEvents = useMemo(
    () => asPartnerEvents(state.events),
    [state.events],
  )
  const partnerExams = useMemo(
    () => partnerEvents.filter((event) => event.category === "exam"),
    [partnerEvents],
  )
  const scheduleLabels = useMemo(
    () => ({
      online: t("schedule.online"),
      seatPrefix: t("schedule.seat"),
    }),
    [locale, t],
  )
  const myEvents = useMemo(() => {
    if (!schedule) return []
    return extractMySchedule(
      schedule,
      { startDate: selectedDate, endDate: selectedDate },
      {
      includeExams: false,
      now,
      labels: scheduleLabels,
      },
    ).events
  }, [now, schedule, scheduleLabels, selectedDate])

  if (!hydrated) {
    return (
      <div
        role="status"
        aria-label={t("page.loading")}
        className="w-full space-y-3 p-3"
      >
        <p className="text-sm text-muted-foreground">{t("page.loading")}</p>
        <Skeleton className="h-11 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    )
  }

  if (!state.feedUrl) {
    return (
      <SetupGuide
        t={t}
        initial={{
          partnerName: state.partnerName,
        }}
        onSubmit={({ rawUrl, partnerName }) =>
          bindAndSync(rawUrl, partnerName)
        }
        onSaveAnyway={async ({ rawUrl, partnerName }, error) => {
          await bindOffline(rawUrl, partnerName, error)
        }}
      />
    )
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-3 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300">
            <Heart className="size-5" />
          </span>
          <h1 className="min-w-0 truncate text-lg font-semibold tracking-tight sm:text-xl">
            {t("page.title")}
          </h1>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full bg-card"
            disabled={syncing}
            onClick={() => void syncNow()}
          >
            {syncing ? (
              <Spinner className="size-4" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            {syncing ? t("page.refreshing") : t("page.refresh")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full bg-card"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings className="size-4" />
            {t("page.settings")}
          </Button>
        </div>
      </header>

      {!scheduleAvailable ? (
        <div
          role="status"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
        >
          {t("notice.noSchedule")}
        </div>
      ) : null}

      <SummaryCard
        t={t}
        partnerName={state.partnerName}
        events={state.events}
        now={now}
        lastError={state.lastError}
        lastSyncedAt={state.lastSyncedAt}
        syncing={syncing}
        onRetry={() => void syncNow()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <DayCompareView
        t={t}
        selectedDate={selectedDate}
        today={today}
        now={now}
        partnerName={state.partnerName}
        myEvents={myEvents}
        partnerEvents={partnerEvents}
        partnerExams={partnerExams}
        scheduleAvailable={scheduleAvailable}
        onSelectDate={setSelectedDate}
        onOpenDetail={setDetailEvent}
      />

      <EventDetailModal
        t={t}
        event={detailEvent}
        partnerName={state.partnerName}
        onClose={() => setDetailEvent(null)}
      />

      <PartnerSettingsModal
        t={t}
        open={settingsOpen}
        partnerName={state.partnerName}
        feedUrl={state.feedUrl}
        lastSyncedAt={state.lastSyncedAt}
        lastError={state.lastError}
        syncing={syncing}
        onOpenChange={setSettingsOpen}
        onSave={saveSettings}
        onUnbind={unbind}
      />
    </div>
  )
}
