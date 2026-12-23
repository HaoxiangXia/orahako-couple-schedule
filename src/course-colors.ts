const COURSE_COLOR_CLASSES = [
  "bg-[#DCF4E4] dark:bg-[#13382C]",
  "bg-[#E5E0FA] dark:bg-[#272248]",
  "bg-[#EFE9DC] dark:bg-[#38301E]",
  "bg-[#DFEEFD] dark:bg-[#132A42]",
  "bg-[#FBE2EB] dark:bg-[#3D1C28]",
  "bg-[#FDEBD6] dark:bg-[#3A2816]",
] as const

function stableCourseHash(title: string): number {
  let hash = 2_166_136_261
  for (let index = 0; index < title.length; index += 1) {
    hash ^= title.charCodeAt(index)
    hash = Math.imul(hash, 16_777_619)
  }
  return hash >>> 0
}

export function courseColorClass(title: string): string {
  const normalized = title.trim()
  return COURSE_COLOR_CLASSES[
    stableCourseHash(normalized) % COURSE_COLOR_CLASSES.length
  ]!
}
