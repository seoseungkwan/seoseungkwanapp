import { DemoError } from '../../store'
import type { DemoPack, Row } from '../../types'
import { clinicTables } from './clinic'
import { claimDates, claimMemos, claimMonth } from './month'
import { samLatest } from './sam'
import { workTables } from './work'

// 체험 자료 묶음: 청구 · 점검 · SAM점검 · 실사 대비(specs/demo design.md 5절). 진짜 청구 Worker와 SAM점검 Worker가 여기서 준 원본을 계산한다.
// 고시로 바뀐 규칙 판(rule_changes)은 고시 · 공지 묶음(office)의 것이라 여기 없다. 비트에 넣기(bit.input)는 도우미 흉내가 늘 거절한다

const ONE_ROW = { key: ['hospital_id'] }
/** DB check: 하나라도 틀리면 그 저장 전체를 막는다 */
const check = (ok: (row: Row) => boolean) => (row: Row) => {
  if (!ok(row)) throw new DemoError('23514', 'new row violates check constraint')
  return row
}
const count = (value: unknown) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 100_000

export const pack: DemoPack = {
  // 펼치면 getter가 모두 불리므로 자리만 옮겨 담는다(큰 표는 처음 읽을 때 만든다)
  tables: (w) => Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(clinicTables(w)), ...Object.getOwnPropertyDescriptors(workTables(w)) }) as Record<string, Row[]>,
  rules: {
    claim_rule_settings: { key: ['rule_id'], before: check(({ rule_id }) => /^[A-Z]{2}-[0-9]{2,3}[a-z]?$/.test(String(rule_id))) },
    claim_hospital_settings: { ...ONE_ROW, defaults: () => ({ dx_links: [], input_mode: null }) },
    claim_day_counts: {
      key: ['visit_date'],
      before: check((row) => ['visits', 'need_memo', 'entered', 'needs_check', 'skipped'].every((name) => count(row[name])) && Number(row.entered) <= Number(row.need_memo)),
    },
    claim_month_counts: { key: ['claim_month'] },
    claim_day_closes: { key: ['visit_date'], defaults: () => ({ closed_at: new Date().toISOString() }) },
    claim_memo_auto: { ...ONE_ROW, defaults: () => ({ auto_on: true, origin: {}, changes: [], blocked: [], pending: [], asks: [], last_eval: null, months: {} }) },
    claim_memo_books: ONE_ROW,
    sam_check_settings: {
      ...ONE_ROW,
      defaults: () => ({ pairs: [], cuts: [], hidden_rules: [], note_codes: [] }),
      before: check(({ note_codes }) => Array.isArray(note_codes) && new TextEncoder().encode(JSON.stringify(note_codes)).length <= 160_000),
    },
    audit_prep: { ...ONE_ROW, defaults: () => ({ docs: {}, notice: {} }) },
    audit_own: { ...ONE_ROW, defaults: () => ({ items: [], cases: [] }) },
  },
  bit: {
    'claim.dates': (args, _db, w) => claimDates(args, w),
    'claim.month': (args, _db, w) => claimMonth(args, w),
    'claim.memos': (args, _db, w) => claimMemos(args, w),
    'sam.latest': (args, _db, w) => samLatest(args, w),
  },
}
