import { useEffect, useState } from "react"
import {
  Button,
  Input,
  Label,
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
  Spinner,
} from "@orahako/ui-primitives"
import { toast } from "sonner"
import {
  feedUrlErrorText,
  syncErrorText,
  type CoupleTranslator,
} from "../dictionary"
import { formatMinutes, minutesOfDay, toLocalDateString } from "../events"
import type {
  BindResult,
  FeedUrlError,
  SettingsPatch,
  SyncError,
} from "../types"

export interface PartnerSettingsModalProps {
  readonly t: CoupleTranslator
  readonly open: boolean
  readonly partnerName: string
  readonly feedUrl: string
  readonly lastSyncedAt: number | null
  readonly lastError: SyncError | null
  readonly syncing: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onSave: (patch: SettingsPatch) => Promise<BindResult>
  readonly onUnbind: () => void
}

export function maskFeedUrl(feedUrl: string): string {
  try {
    const parsed = new URL(feedUrl)
    const token = parsed.searchParams.get("token")
    if (!token) return feedUrl
    const masked =
      token.length > 8 ? `${token.slice(0, 4)}…${token.slice(-4)}` : "…"
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}?token=${masked}`
  } catch {
    return feedUrl
  }
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.style.position = "fixed"
  textarea.style.opacity = "0"
  document.body.appendChild(textarea)
  textarea.select()
  const copied = document.execCommand("copy")
  textarea.remove()
  if (!copied) throw new Error("Copy failed")
}

function formatSyncTime(timestamp: number): string {
  const date = new Date(timestamp)
  return `${toLocalDateString(date)} ${formatMinutes(minutesOfDay(date))}`
}

export function PartnerSettingsModal({
  t,
  open,
  partnerName,
  feedUrl,
  lastSyncedAt,
  lastError,
  syncing,
  onOpenChange,
  onSave,
  onUnbind,
}: PartnerSettingsModalProps) {
  const [editName, setEditName] = useState(partnerName)
  const [editFeedUrl, setEditFeedUrl] = useState(feedUrl)
  const [editingLink, setEditingLink] = useState(false)
  const [showFullLink, setShowFullLink] = useState(false)
  const [feedUrlError, setFeedUrlError] = useState<FeedUrlError | null>(null)
  const [saveSyncError, setSaveSyncError] = useState<SyncError | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmUnbind, setConfirmUnbind] = useState(false)

  useEffect(() => {
    if (!open) return
    setEditName(partnerName)
    setEditFeedUrl(feedUrl)
    setEditingLink(false)
    setShowFullLink(false)
    setFeedUrlError(null)
    setSaveSyncError(null)
    setConfirmUnbind(false)
  }, [open, partnerName, feedUrl])

  const handleCopy = async () => {
    try {
      await copyText(feedUrl)
      toast.success(t("settings.copied"))
    } catch {
      toast.error(t("settings.copyFailed"))
    }
  }

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    setFeedUrlError(null)
    setSaveSyncError(null)
    const patch: SettingsPatch = {
      partnerName: editName,
      ...(editingLink ? { feedUrl: editFeedUrl } : {}),
    }
    try {
      const result = await onSave(patch)
      if (result.ok) {
        onOpenChange(false)
        return
      }
      if ("reason" in result) setFeedUrlError(result.reason)
      else setSaveSyncError(result.syncError)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ResponsiveModal open={open} onOpenChange={onOpenChange}>
      <ResponsiveModalContent
        showCloseButton
        closeLabel={t("common.close")}
        className="sm:max-w-lg"
      >
        <ResponsiveModalHeader>
          <ResponsiveModalTitle>{t("settings.title")}</ResponsiveModalTitle>
          <ResponsiveModalDescription>
            {t("settings.description")}
          </ResponsiveModalDescription>
        </ResponsiveModalHeader>

        <ResponsiveModalBody className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="settings-partner-name">{t("settings.partnerName")}</Label>
            <Input
              id="settings-partner-name"
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              maxLength={24}
            />
          </div>

          <div className="space-y-2">
            <Label>{t("settings.feedUrl")}</Label>
            {editingLink ? (
              <div className="space-y-2">
                <Label htmlFor="settings-feed-url" className="text-xs text-muted-foreground">
                  {t("settings.fullLinkLabel")}
                </Label>
                <Input
                  id="settings-feed-url"
                  value={editFeedUrl}
                  onChange={(event) => {
                    setEditFeedUrl(event.target.value)
                    setFeedUrlError(null)
                    setSaveSyncError(null)
                  }}
                  placeholder={t("settings.editLinkPlaceholder")}
                  autoComplete="off"
                  inputMode="url"
                />
                {feedUrlError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {feedUrlErrorText(t, feedUrlError)}
                  </p>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditingLink(false)
                    setEditFeedUrl(feedUrl)
                    setFeedUrlError(null)
                  }}
                >
                  {t("settings.cancelEdit")}
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <code className="block break-all rounded-lg border border-border bg-muted p-2.5 text-xs">
                  {showFullLink ? feedUrl : maskFeedUrl(feedUrl)}
                </code>
                <p className="text-[11px] text-muted-foreground">
                  {t("settings.maskedHint")}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setShowFullLink((shown) => !shown)}
                  >
                    {showFullLink ? t("settings.hideFull") : t("settings.showFull")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void handleCopy()}
                  >
                    {t("settings.copy")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setEditingLink(true)
                      setFeedUrlError(null)
                    }}
                  >
                    {t("settings.editLink")}
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            <p>
              {lastSyncedAt === null
                ? t("settings.neverSynced")
                : t("settings.lastSynced", { time: formatSyncTime(lastSyncedAt) })}
            </p>
            <p className="font-medium text-foreground">{t("settings.syncStatus")}</p>
            {syncing ? (
              <p className="flex items-center gap-1.5">
                <Spinner className="size-3" />
                {t("settings.syncing")}
              </p>
            ) : lastError ? (
              <p className="text-destructive">{syncErrorText(t, lastError)}</p>
            ) : null}
            {saveSyncError ? (
              <p role="alert" className="text-destructive">
                {syncErrorText(t, saveSyncError)}
              </p>
            ) : null}
          </div>
        </ResponsiveModalBody>

        <ResponsiveModalFooter className="gap-2">
          {confirmUnbind ? (
            <div className="flex flex-1 flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{t("settings.confirmUnbind")}</span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  onUnbind()
                  onOpenChange(false)
                }}
              >
                {t("settings.confirm")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmUnbind(false)}
              >
                {t("settings.cancel")}
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setConfirmUnbind(true)}
            >
              {t("settings.unbind")}
            </Button>
          )}
          <div className="flex-1" />
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            {t("common.cancel")}
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Spinner className="size-4" /> : null}
            {saving ? t("settings.saving") : t("settings.save")}
          </Button>
        </ResponsiveModalFooter>
      </ResponsiveModalContent>
    </ResponsiveModal>
  )
}
