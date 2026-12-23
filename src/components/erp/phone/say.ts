import { buildBitList } from '@/lib/erp/bitList'
import { whereKey } from '@/lib/erp/fillJob'
import { jobOf } from '@/lib/erp/job'
import type { ClosingDay } from '@/types/closing'
import type { BitErpSettings } from '@/types/erp'
import type { PcSay } from '@/types/phoneMemo'

// 병원 PC가 폰에 보내는 ERP 숫자 글(specs/phone-erp AC-19402.4): ERP 마감 탭의 [ERP에 채우기]와 같은 쪽지와 칸마다 비운 까닭. 순수 함수

/** days = 부른 기간의 모든 날. 넣을 값이 하나도 없는 목록이면 jobOf가 던진다(진료 0건인 날뿐이면 쪽지는 만들어지고 폰이 '채울 날 없음'을 보인다) */
export function numsSay(days: readonly ClosingDay[], settings: BitErpSettings, hospital: string, nowMs: number, id: string): Extract<PcSay, { k: 'erpNums' }> {
  const list = buildBitList([...days], settings)
  const job = jobOf(list, hospital, nowMs, id)
  const rows = new Map(list.lines.flatMap((line) => (line.kind === 'row' && line.where ? [[whereKey(line.where), line.cells] as const] : [])))
  const whys = job.days.map(({ date, values }) => {
    const at = list.days.findIndex((day) => day.date === date)
    return job.cells.map((where, i) => {
      const cell = rows.get(whereKey(where))?.[at]
      return values[i] === null && cell && 'why' in cell ? cell.why : null
    })
  })
  // 확인할 것은 쪽지에 든 날 것만(넣을 값이 없어 빠진 날이 있으면 폰이 글을 통째로 버린다)
  const dates = new Set(job.days.map(({ date }) => date))
  return { k: 'erpNums', from: days[0].date, to: days[days.length - 1].date, job: JSON.stringify(job), whys, warns: list.warnings.filter(({ date }) => dates.has(date)), notes: list.notes }
}
