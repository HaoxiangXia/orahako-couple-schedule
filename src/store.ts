import { defineStore } from "@orahako/sdk"
import type {
  CoupleEvent,
  CoupleScheduleState,
  SettingsPatch,
  SyncError,
} from "./types"

export const coupleStore = defineStore({
  init: (): CoupleScheduleState => ({
    feedUrl: "",
    partnerName: "TA",
    events: [],
    lastSyncedAt: null,
    lastError: null,
  }),
  persist: { key: "couple-schedule", mode: "local", version: 1 },
  actions: {
    applySettings: ({ get, set }, patch: SettingsPatch) => {
      const previous = get()
      const nextFeedUrl = patch.feedUrl ?? previous.feedUrl
      const nextPartnerName =
        patch.partnerName === undefined
          ? previous.partnerName
          : patch.partnerName.trim() || "TA"
      set({
        ...previous,
        feedUrl: nextFeedUrl,
        partnerName: nextPartnerName,
        ...(nextFeedUrl !== previous.feedUrl ? { lastError: null } : {}),
      })
    },
    setSyncSuccess: ({ get, set }, events: readonly CoupleEvent[], syncedAt: number) => {
      set({
        ...get(),
        events,
        lastSyncedAt: syncedAt,
        lastError: null,
      })
    },
    setSyncError: ({ get, set }, error: SyncError) => {
      set({
        ...get(),
        lastError: error,
      })
    },
    clearSyncError: ({ get, set }) => {
      set({
        ...get(),
        lastError: null,
      })
    },
    unbind: ({ reset }) => {
      reset()
    },
  },
})

export type CoupleStoreInstance = ReturnType<typeof coupleStore.create>
