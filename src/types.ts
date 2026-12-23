import type { ObservableSource } from "@orahako/sdk"
import type { ScheduleEffectiveSnapshot } from "@orahako/sdk"

export type EventCategory = "course" | "event" | "exam"
export type EventOwner = "me" | "partner"

export interface CoupleEvent {
  readonly uid: string
  readonly title: string
  readonly location?: string
  readonly description?: string
  readonly category: EventCategory
  readonly date: string
  readonly startMinute: number
  readonly endMinute: number
}

export interface DisplayEvent extends CoupleEvent {
  readonly owner: EventOwner
}

export type FeedUrlError =
  | "empty"
  | "invalidUrl"
  | "unsupportedProtocol"
  | "unsupportedHost"
  | "unsupportedPath"
  | "invalidToken"

export type SyncErrorKind = "notFound" | "network" | "http" | "parse"

export interface SyncError {
  readonly kind: SyncErrorKind
  readonly message: string
  readonly status?: number
}

export interface CoupleScheduleState {
  readonly feedUrl: string
  readonly partnerName: string
  readonly events: readonly CoupleEvent[]
  readonly lastSyncedAt: number | null
  readonly lastError: SyncError | null
}

export interface SettingsPatch {
  readonly feedUrl?: string
  readonly partnerName?: string
}

export type BindResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: FeedUrlError }
  | { readonly ok: false; readonly syncError: SyncError }

export interface PageInject {
  readonly hooks: {
    readonly schedule: ObservableSource<ScheduleEffectiveSnapshot | undefined>
    readonly hydrated: ObservableSource<boolean>
    readonly syncing: ObservableSource<boolean>
  }
  readonly bindAndSync: (
    rawUrl: string,
    partnerName: string,
  ) => Promise<BindResult>
  readonly bindOffline: (
    rawUrl: string,
    partnerName: string,
    error: SyncError,
  ) => Promise<BindResult>
  readonly saveSettings: (patch: SettingsPatch) => Promise<BindResult>
  readonly syncNow: () => Promise<void>
  readonly maybeAutoSync: () => void
  readonly unbind: () => void
}

export const AUTO_REFRESH_INTERVAL_MS = 30 * 60 * 1000
export const ERROR_RETRY_COOLDOWN_MS = 60 * 1000
