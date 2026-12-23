import { useState } from "react"
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Spinner,
} from "@orahako/ui-primitives"
import { CalendarDays, Heart, Link2, Share2 } from "lucide-react"
import {
  feedUrlErrorText,
  syncErrorText,
  type CoupleTranslator,
} from "../dictionary"
import type {
  BindResult,
  FeedUrlError,
  SyncError,
} from "../types"

export interface SetupInput {
  readonly rawUrl: string
  readonly partnerName: string
}

export interface SetupGuideProps {
  readonly t: CoupleTranslator
  readonly initial?: {
    readonly partnerName: string
  }
  readonly onSubmit: (input: SetupInput) => Promise<BindResult>
  readonly onSaveAnyway: (input: SetupInput, error: SyncError) => Promise<void>
}

export function SetupGuide({
  t,
  initial,
  onSubmit,
  onSaveAnyway,
}: SetupGuideProps) {
  const [rawUrl, setRawUrl] = useState("")
  const [partnerName, setPartnerName] = useState(initial?.partnerName ?? "TA")
  const [submitting, setSubmitting] = useState(false)
  const [savingAnyway, setSavingAnyway] = useState(false)
  const [urlError, setUrlError] = useState<FeedUrlError | null>(null)
  const [syncError, setSyncError] = useState<SyncError | null>(null)

  const input = { rawUrl, partnerName }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting || savingAnyway) return
    setSubmitting(true)
    setUrlError(null)
    setSyncError(null)
    try {
      const result = await onSubmit(input)
      if (result.ok) return
      if ("reason" in result) setUrlError(result.reason)
      else setSyncError(result.syncError)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSaveAnyway = async () => {
    if (!syncError || submitting || savingAnyway) return
    setSavingAnyway(true)
    try {
      await onSaveAnyway(input, syncError)
    } finally {
      setSavingAnyway(false)
    }
  }

  const steps = [
    {
      icon: Heart,
      title: t("setup.step1Title"),
      description: t("setup.step1Description"),
    },
    {
      icon: CalendarDays,
      title: t("setup.step2Title"),
      description: t("setup.step2Description"),
    },
    {
      icon: Share2,
      title: t("setup.step3Title"),
      description: t("setup.step3Description"),
    },
  ]

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <div className="space-y-2 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300">
          <Heart className="size-6" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("setup.title")}</h1>
        <p className="mx-auto max-w-xl text-sm text-muted-foreground">
          {t("setup.description")}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {steps.map((step, index) => {
          const Icon = step.icon
          return (
            <Card key={step.title} size="sm">
              <CardContent className="space-y-2 p-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span className="flex size-7 items-center justify-center rounded-full bg-muted text-xs">
                    {index + 1}
                  </span>
                  <Icon className="size-4 text-muted-foreground" />
                </div>
                <p className="text-sm font-medium">{step.title}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {step.description}
                </p>
              </CardContent>
            </Card>
          )
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t("setup.formTitle")}</CardTitle>
          <CardDescription>{t("setup.urlLabel")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
            <div className="space-y-2">
              <Label htmlFor="couple-feed-url">{t("setup.urlLabel")}</Label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="couple-feed-url"
                  className="pl-9"
                  value={rawUrl}
                  onChange={(event) => {
                    setRawUrl(event.target.value)
                    setUrlError(null)
                    setSyncError(null)
                  }}
                  placeholder={t("setup.urlPlaceholder")}
                  autoComplete="off"
                  inputMode="url"
                />
              </div>
              {urlError ? (
                <p role="alert" className="text-xs text-destructive">
                  {feedUrlErrorText(t, urlError)}
                </p>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="couple-partner-name">{t("setup.partnerNameLabel")}</Label>
              <Input
                id="couple-partner-name"
                value={partnerName}
                onChange={(event) => setPartnerName(event.target.value)}
                placeholder={t("setup.partnerNamePlaceholder")}
                maxLength={24}
              />
            </div>

            {syncError ? (
              <div
                role="alert"
                className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <p>{syncErrorText(t, syncError)}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting || savingAnyway}
                  onClick={() => void handleSaveAnyway()}
                >
                  {savingAnyway ? <Spinner className="size-3.5" /> : null}
                  {t("setup.saveAnyway")}
                </Button>
              </div>
            ) : null}

            <Button
              type="submit"
              className="w-full"
              disabled={submitting || savingAnyway}
            >
              {submitting ? (
                <>
                  <Spinner className="size-4" />
                  {t("setup.syncing")}
                </>
              ) : (
                t("setup.submit")
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
