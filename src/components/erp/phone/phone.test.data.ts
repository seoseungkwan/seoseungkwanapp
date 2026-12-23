import { buildBitList } from '@/lib/erp/bitList'
import { bitAll } from '@/lib/erp/erp.test.data'
import { readFillJob, whereKey } from '@/lib/erp/fillJob'
import { jobOf } from '@/lib/erp/job'
import type { ClosingDay } from '@/types/closing'
import type { PcSay } from '@/types/phoneMemo'

// 시험 전용(specs/phone-erp): 병원 PC가 보내는 숫자 글. 숫자 · 병원 이름은 모두 지어낸 값이다

export const HOSPITAL = '샘플정형외과의원'

export function sayOf(days: ClosingDay[], settings = bitAll()): Extract<PcSay, { k: 'erpNums' }> {
  const list = buildBitList(days, settings)
  const text = JSON.stringify(jobOf(list, HOSPITAL, 1_766_500_000_000, 'job-1'))
  const job = readFillJob(JSON.parse(text))!
  const rows = new Map(list.lines.flatMap((line) => (line.kind === 'row' && line.where ? [[whereKey(line.where), line.cells] as const] : [])))
  const whys = job.days.map(({ date, values }) => {
    const d = list.days.findIndex((day) => day.date === date)
    return job.cells.map((where, i) => {
      const cell = rows.get(whereKey(where))![d]
      return values[i] === null && 'why' in cell ? cell.why : null
    })
  })
  return { k: 'erpNums', job: text, whys, warns: list.warnings, notes: list.notes }
}
