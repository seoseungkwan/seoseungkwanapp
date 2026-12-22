import { compareYmd, diffDays, eachDay } from '@/lib/analytics/dates'
import { addQty, rxCodeOf } from '@/lib/parsers/uisarang/erp/rxCode'
import type { RxPeriod, Ymd } from '@/types/uisMerge'
import { draftOf, type MonthDraft, type MonthSaved } from './blob'

// 이 PC의 달 덩이 → 날 · 처방 코드마다 총투여량(specs/uis-helper AC-18115.5) [환자 자료 구역]. 나온 값에는 환자가 없다.
// 온 달을 한 번에 불러오면 처방량이 그 달치 하나뿐이라, 환자 줄의 투여량 합이 꼭 맞는 코드만 줄의 날로 나눈다.
// 안 맞는 코드는 그 날들을 모르는 것(blanks)으로 둔다: 0이나 모자란 합을 만들지 않는다

export type LocalQty = {
  /** 처방량을 아는 날(쉰 날 포함) */
  days: Ymd[]
  rows: Array<{ code: string; day: Ymd; qty: number }>
  /** 코드 → days 가운데 그 코드만 모르는 날 */
  blanks: Array<[code: string, days: Ymd[]]>
  /** 그 달에 나간 코드와 이름. patients는 많이 나간 차례를 정하는 정수(총투여량을 올린 값)이고 화면에 보이지 않는다 */
  codes: Array<{ code: string; name: string; patients: number }>
}

/** 기간 안 그 코드의 날마다 투여량. 투여량이 없는 줄이 있으면 null */
function dosesOf(draft: MonthDraft, days: readonly Ymd[], code: string): Map<Ymd, number> | null {
  const doses = new Map<Ymd, number>()
  for (const day of days) {
    for (const row of draft.rxlog.get(day) ?? []) {
      if (rxCodeOf(row.code) !== code) continue
      if (row.dose === null || row.dose === undefined) return null
      doses.set(day, addQty(doses.get(day) ?? 0, row.dose))
    }
  }
  return doses
}

export function localQty(saved: MonthSaved): LocalQty {
  const draft = draftOf(saved)
  const closed = [...draft.daysum.values()].filter(({ day, patients }) => patients === 0 && draft.fresh.daysum.has(day)).map((row) => row.day)
  const known = new Set([...closed, ...draft.fresh.rxqty])
  const rows: LocalQty['rows'] = []
  const blanks: LocalQty['blanks'] = []
  const codes = new Map<string, LocalQty['codes'][number]>()
  // 좁은 기간이 먼저다. 겹친 넓은 기간이 같은 날을 두 번 더하지 않게
  const taken = new Set<Ymd>()
  const width = ({ from, to }: RxPeriod) => diffDays(from, to)

  for (const period of [...draft.rxqty].sort((a, b) => width(a) - width(b))) {
    const days = eachDay(period)
    const open = days.filter((day) => !taken.has(day) && known.has(day))
    for (const { code: raw, name, qty } of period.payload.rows) {
      const code = rxCodeOf(raw)
      codes.set(code, { code, name, patients: (codes.get(code)?.patients ?? 0) + Math.max(0, Math.ceil(qty)) })
      if (period.from === period.to) {
        for (const day of open) rows.push({ code, day, qty })
        continue
      }
      const doses = dosesOf(draft, days, code)
      if (doses === null || [...doses.values()].reduce(addQty, 0) !== qty) {
        if (qty !== 0) blanks.push([code, open])
      } else for (const day of open) if (doses.has(day)) rows.push({ code, day, qty: doses.get(day)! })
    }
    for (const day of days) taken.add(day)
  }
  return { days: [...known].sort(compareYmd), rows, blanks, codes: [...codes.values()] }
}
