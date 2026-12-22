import type { Contact } from '@/lib/parsers/uisarang/contacts'
import type { UisPeopleBlob } from '@/types/uisPull'

// 이름 · 전화 모으기(specs/uis-helper AC-18109.1) [환자 자료 구역]. 이 PC의 people 덩이로만 간다

export type People = ReturnType<typeof createPeople>

export function createPeople(blob: UisPeopleBlob | null) {
  const rows = new Map<string, Contact>((blob?.rows ?? []).map((row) => [row[0], row]))
  let dirty = false
  return {
    /** 새 값이 이긴다. 전화가 빈 표로 앞에 알던 전화를 지우지 않는다 */
    add(contacts: readonly Contact[]) {
      for (const [chart, name, phone] of contacts) {
        const before = rows.get(chart)
        const next: Contact = [chart, name, phone ?? before?.[2] ?? null]
        if (before !== undefined && before[1] === next[1] && before[2] === next[2]) continue
        rows.set(chart, next)
        dirty = true
      }
    },
    dirty: () => dirty,
    saved() {
      dirty = false
    },
    blob: (): UisPeopleBlob => ({ v: 1, rows: [...rows.values()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) }),
  }
}
