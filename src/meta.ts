import type { PluginAppNavigationDefinition, PluginManifest } from "@orahako/sdk"
import { Heart } from "lucide-react"

export const PLUGIN_ID = "campus.couple-schedule"
export const ROUTE = "couple-schedule"
export const INJECT = ["ui", "router", "i18n", "storage", "http"] as const
export const OPTIONAL_INJECT = ["schedule"] as const

export const coupleManifest = {
  id: PLUGIN_ID,
  name: "CP课表",
  version: "1.0.0",
  apiVersion: 1,
  kind: "feature",
  entry: "dist/index.js",
  minAppVersion: "0.15.0",
  author: "HaoxiangXia",
  homepage: "https://github.com/HaoxiangXia/orahako-couple-schedule",
  description: "订阅 TA 的 Orahako 日历，实时查看 TA 的上课/考试状态与进度，并在同一张时间轴上对照双人课表与考试倒计时。",
  categories: ["campus"],
  providerIndependent: true,
  inject: [...INJECT],
  hosts: ["orahako.welain.com"],
} satisfies PluginManifest

export const navSpec: PluginAppNavigationDefinition = {
  id: "couple-schedule",
  title: "CP课表",
  titleKey: "nav.title",
  page: "index",
  icon: Heart,
  group: "tools",
  order: 40,
}
