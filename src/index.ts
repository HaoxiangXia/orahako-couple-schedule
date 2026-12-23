import {
  createObservableSource,
  definePlugin,
  type MutableObservableSource,
  type PluginHttpService,
  type ScheduleEffectiveSnapshot,
} from "@orahako/sdk"
import { dictionary } from "./dictionary"
import { shouldAutoSync } from "./events"
import {
  fetchPartnerEvents,
  normalizeFeedUrl,
  type FetchPartnerOptions,
  type FetchPartnerResult,
} from "./ics-parser"
import {
  coupleManifest,
  INJECT,
  navSpec,
  OPTIONAL_INJECT,
  ROUTE,
} from "./meta"
import { CoupleSchedulePage } from "./page"
import { coupleStore, type CoupleStoreInstance } from "./store"
import type {
  BindResult,
  PageInject,
  SettingsPatch,
  SyncError,
} from "./types"

type FetchEvents = (
  url: string,
  options?: Omit<FetchPartnerOptions, "http">,
) => Promise<FetchPartnerResult>

interface SyncControllerOptions {
  readonly http?: Pick<PluginHttpService, "send">
  readonly fetchEvents?: FetchEvents
  readonly now?: () => number
}

export interface SyncController {
  readonly syncingSource: MutableObservableSource<boolean>
  readonly syncNow: (options?: { readonly force?: boolean; readonly silent?: boolean }) => Promise<void>
  readonly maybeAutoSync: () => void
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
  readonly unbind: () => void
  readonly dispose: () => void
}

interface InflightRequest {
  readonly url: string
  readonly seq: number
  readonly promise: Promise<FetchPartnerResult>
  readonly syncPromise: Promise<void>
}

export function createSyncController(
  store: CoupleStoreInstance,
  options: SyncControllerOptions = {},
): SyncController {
  const fetchEvents: FetchEvents =
    options.fetchEvents ??
    ((url, requestOptions) => {
      if (!options.http) {
        return Promise.resolve({
          ok: false,
          error: { kind: "network", message: "HTTP service is not available" },
        })
      }
      return fetchPartnerEvents(url, { ...requestOptions, http: options.http })
    })
  const now = options.now ?? Date.now
  const syncingSource = createObservableSource(false)
  let requestSeq = 0
  let inflight: InflightRequest | null = null
  let abortController: AbortController | null = null
  let lastAttemptAt: number | null = null
  let disposed = false

  const cancelInflight = () => {
    requestSeq += 1
    abortController?.abort()
    abortController = null
    inflight = null
    syncingSource.set(false)
  }

  const launchRequest = (
    url: string,
    commit?: (outcome: FetchPartnerResult) => void,
  ): InflightRequest => {
    abortController?.abort()
    inflight = null
    const seq = ++requestSeq
    const controller = new AbortController()
    abortController = controller
    lastAttemptAt = now()
    syncingSource.set(true)

    const promise = (async (): Promise<FetchPartnerResult> => {
      let outcome: FetchPartnerResult
      try {
        outcome = await fetchEvents(url, { signal: controller.signal })
      } catch (error) {
        outcome = {
          ok: false,
          error: {
            kind: "network",
            message:
              error instanceof Error ? error.message : "Calendar feed request failed",
          },
        }
      }

      if (!disposed && seq === requestSeq) {
        commit?.(outcome)
      }
      return outcome
    })().finally(() => {
      if (seq === requestSeq) {
        inflight = null
        abortController = null
        syncingSource.set(false)
      }
    })

    const request = {
      url,
      seq,
      promise,
      syncPromise: promise.then(() => undefined),
    }
    inflight = request
    return request
  }

  const syncNow = (
    requestOptions: { readonly force?: boolean; readonly silent?: boolean } = {},
  ): Promise<void> => {
    if (disposed) return Promise.resolve()
    const url = store.source.getSnapshot().feedUrl
    if (!url) return Promise.resolve()
    if (inflight && inflight.url === url && !requestOptions.force) {
      return inflight.syncPromise
    }

    const request = launchRequest(url, (outcome) => {
      if (store.source.getSnapshot().feedUrl !== url) return
      if (outcome.ok) {
        store.actions.setSyncSuccess(outcome.events, now())
      } else {
        store.actions.setSyncError(outcome.error)
      }
    })
    return request.syncPromise
  }

  const maybeAutoSync = () => {
    if (disposed || !store.hydrated.getSnapshot()) return
    const state = store.source.getSnapshot()
    if (shouldAutoSync(state, now(), lastAttemptAt)) {
      void syncNow({ silent: true })
    }
  }

  const bindAndSync = async (
    rawUrl: string,
    partnerName: string,
  ): Promise<BindResult> => {
    const normalized = normalizeFeedUrl(rawUrl)
    if (!normalized.ok) return { ok: false, reason: normalized.reason }

    let committed = false
    const request = launchRequest(normalized.url, (outcome) => {
      if (!outcome.ok) return
      const current = store.source.getSnapshot()
      if (current.feedUrl && current.feedUrl !== normalized.url) return
      store.actions.applySettings({
        feedUrl: normalized.url,
        partnerName,
      })
      store.actions.setSyncSuccess(outcome.events, now())
      committed = true
    })

    const outcome = await request.promise
    if (disposed || request.seq !== requestSeq) {
      return {
        ok: false,
        syncError: { kind: "network", message: "Calendar sync was cancelled" },
      }
    }
    if (!outcome.ok) return { ok: false, syncError: outcome.error }
    if (!committed) {
      return {
        ok: false,
        syncError: { kind: "network", message: "Calendar sync was cancelled" },
      }
    }
    return { ok: true }
  }

  const bindOffline = async (
    rawUrl: string,
    partnerName: string,
    error: SyncError,
  ): Promise<BindResult> => {
    const normalized = normalizeFeedUrl(rawUrl)
    if (!normalized.ok) return { ok: false, reason: normalized.reason }
    cancelInflight()
    store.actions.applySettings({
      feedUrl: normalized.url,
      partnerName,
    })
    store.actions.setSyncError(error)
    return { ok: true }
  }

  const saveSettings = async (patch: SettingsPatch): Promise<BindResult> => {
    let normalizedUrl: string | undefined
    if (patch.feedUrl !== undefined) {
      const normalized = normalizeFeedUrl(patch.feedUrl)
      if (!normalized.ok) return { ok: false, reason: normalized.reason }
      normalizedUrl = normalized.url
    }

    const previousUrl = store.source.getSnapshot().feedUrl
    store.actions.applySettings({
      ...patch,
      ...(normalizedUrl ? { feedUrl: normalizedUrl } : {}),
    })
    if (normalizedUrl !== undefined && normalizedUrl !== previousUrl) {
      void syncNow({ force: true })
    }
    return { ok: true }
  }

  const unbind = () => {
    cancelInflight()
    lastAttemptAt = null
    store.actions.unbind()
  }

  const dispose = () => {
    if (disposed) return
    disposed = true
    cancelInflight()
  }

  return {
    syncingSource,
    syncNow,
    maybeAutoSync,
    bindAndSync,
    bindOffline,
    saveSettings,
    unbind,
    dispose,
  }
}

export const couplePlugin = definePlugin({
  manifest: coupleManifest,
  inject: INJECT,
  optionalInject: OPTIONAL_INJECT,
  apply(ctx) {
    ctx.i18n.register(dictionary)
    const store = coupleStore.create(ctx.storage)
    const controller = createSyncController(store, { http: ctx.http })
    const scheduleSource =
      ctx.schedule?.state ??
      createObservableSource<ScheduleEffectiveSnapshot | undefined>(undefined)

    ctx.effect(() => () => store.dispose())
    ctx.effect(() => () => controller.dispose())

    const inject = (): PageInject => ({
      hooks: {
        schedule: scheduleSource,
        hydrated: store.hydrated,
        syncing: controller.syncingSource,
      },
      bindAndSync: controller.bindAndSync,
      bindOffline: controller.bindOffline,
      saveSettings: controller.saveSettings,
      syncNow: () => controller.syncNow(),
      maybeAutoSync: controller.maybeAutoSync,
      unbind: controller.unbind,
    })

    ctx.ui.registerPage(
      {
        id: "index",
        route: ROUTE,
        title: "CP课表",
        titleKey: "nav.title",
        dictionary,
        store,
        requiresProvider: false,
        inject,
      },
      CoupleSchedulePage,
    )
    ctx.ui.registerNavigation(navSpec)
  },
})

export default couplePlugin
