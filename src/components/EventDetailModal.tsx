import {
  Badge,
  Button,
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
} from "@orahako/ui-primitives"
import type { CoupleTranslator } from "../dictionary"
import { parseDescriptionParts } from "../ics-parser"
import { formatTimeRange } from "../events"
import type { DisplayEvent } from "../types"

export interface EventDetailModalProps {
  readonly t: CoupleTranslator
  readonly event: DisplayEvent | null
  readonly partnerName: string
  readonly onClose: () => void
}

export function EventDetailModal({
  t,
  event,
  partnerName,
  onClose,
}: EventDetailModalProps) {
  if (!event) return null
  const ownerName = event.owner === "me" ? t("common.me") : partnerName
  const descriptionParts = parseDescriptionParts(event.description)
  const categoryLabel =
    event.category === "exam"
      ? t("detail.categoryExam")
      : event.category === "course"
        ? t("detail.categoryCourse")
        : null

  return (
    <ResponsiveModal
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <ResponsiveModalContent
        showCloseButton={false}
        closeLabel={t("common.close")}
        className="sm:max-w-md"
      >
        <ResponsiveModalHeader>
          <ResponsiveModalTitle className="pr-8 text-lg">{event.title}</ResponsiveModalTitle>
          <ResponsiveModalDescription>{t("detail.title")}</ResponsiveModalDescription>
        </ResponsiveModalHeader>
        <ResponsiveModalBody className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Badge
              variant="outline"
              className={
                event.owner === "me"
                  ? "bg-primary/10 text-primary"
                  : "bg-rose-500/15 text-rose-600 border-rose-500/30 dark:text-rose-300"
              }
            >
              {t("detail.owner", { name: ownerName })}
            </Badge>
            {categoryLabel ? (
              <Badge variant={event.category === "exam" ? "destructive" : "secondary"}>
                {categoryLabel}
              </Badge>
            ) : null}
          </div>

          <div className="space-y-1.5 text-sm">
            <p>{t("detail.date", { date: event.date })}</p>
            <p>{t("detail.time", { time: formatTimeRange(event.startMinute, event.endMinute) })}</p>
            {event.location ? (
              <p>{t("detail.location", { location: event.location })}</p>
            ) : null}
          </div>

          {descriptionParts.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("detail.description")}
              </p>
              <div className="space-y-1 rounded-lg bg-muted p-3 text-sm">
                {descriptionParts.map((part, index) => (
                  <p key={`${index}:${part}`} className="break-words">
                    {part}
                  </p>
                ))}
              </div>
            </div>
          ) : null}
        </ResponsiveModalBody>
        <ResponsiveModalFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t("common.close")}
          </Button>
        </ResponsiveModalFooter>
      </ResponsiveModalContent>
    </ResponsiveModal>
  )
}
