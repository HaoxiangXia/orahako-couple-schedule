import { courseColorClass } from "../course-colors"
import { formatTimeRange } from "../events"
import type { CoupleTranslator } from "../dictionary"
import type { DisplayEvent } from "../types"

export interface TimelineEventBlockProps {
  readonly t: CoupleTranslator
  readonly event: DisplayEvent
  readonly leftPercent: number
  readonly widthPercent: number
  readonly topPercent: number
  readonly heightPercent: number
  readonly onOpenDetail: (event: DisplayEvent) => void
}

function protectTrailingShortToken(title: string): string {
  return title
    .trim()
    .replace(/\s+([A-Za-z0-9\u2160-\u217F]{1,3})$/, "\u00A0$1")
}

export function TimelineEventBlock({
  t,
  event,
  leftPercent,
  widthPercent,
  topPercent,
  heightPercent,
  onOpenDetail,
}: TimelineEventBlockProps) {
  const colorClass = courseColorClass(event.title)
  const displayTitle = protectTrailingShortToken(event.title)

  return (
    <button
      type="button"
      onClick={() => onOpenDetail(event)}
      className={`absolute z-10 overflow-hidden rounded-2xl px-1.5 py-1.5 text-left ring-1 ring-inset ring-black/[0.03] transition-[transform,opacity] hover:opacity-90 active:scale-[0.98] dark:ring-white/[0.06] ${colorClass}`}
      style={{
        left: `${leftPercent}%`,
        width: `${widthPercent}%`,
        top: `${topPercent}%`,
        height: `${heightPercent}%`,
      }}
    >
      <div className="flex h-full min-h-0 flex-col gap-0.5 overflow-hidden">
        <div className="flex min-w-0 items-start justify-between gap-1">
          <p className="line-clamp-3 min-w-0 break-words text-[12px] font-semibold leading-[1.3] text-[#1F2937] dark:text-[#F3F4F6]">
            {displayTitle}
          </p>
          {event.category === "exam" ? (
            <span className="shrink-0 rounded bg-destructive/10 px-1 text-[9px] leading-3 text-destructive">
              {t("day.exam")}
            </span>
          ) : null}
        </div>
        {event.location ? (
          <p className="line-clamp-2 min-w-0 break-words text-[10px] font-normal leading-[1.25] text-[#6B7280] dark:text-[#9CA3AF]">
            {event.location}
          </p>
        ) : null}
        <span className="mt-auto truncate pt-0.5 text-[10px] font-normal leading-none tabular-nums text-[#6B7280]/80 dark:text-[#9CA3AF]/80">
          {formatTimeRange(event.startMinute, event.endMinute)}
        </span>
      </div>
    </button>
  )
}
