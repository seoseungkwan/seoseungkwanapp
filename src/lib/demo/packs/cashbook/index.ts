import { isMonth, isYmd } from '@/lib/analytics/dates'
import { CASH_AMOUNT_MAX, CASH_CARE_CODES_MAX, CASH_GOAL_DEFAULT, CASH_MEMO_MAX, CASH_NAME_MAX, CASH_PRICE_MAX, CASH_STEPS_MAX, CASH_USES_MAX } from '@/types/cashbook'
import { DemoError } from '../../store'
import type { DemoPack, DemoWorld, Row } from '../../types'
import { pack as office } from '../office'
import { pack as stats } from '../stats'
import { recipeRows } from './recipes'
import { fixedRows, lineRows, skipRows } from './rows'

// 체험 자료 묶음: 수입지출(specs/demo design.md 5절, TASK-11). 표 여섯 cashbook_*의 처음 줄과 DB 규칙(20261214100000_cashbook.sql · 20261214120000_cashbook_cares.sql)이다.
// 화면이 함께 읽는 매출 · 급여 · 입고 · 수납일지 지출 · 통계 묶음은 그 탭의 묶음이 준다

// ── DB 규칙(check). 값이 하나라도 비었거나 틀리면 저장 전체가 막힌다 ──

const SKIP_KEY_MAX = 80
const STEPS_BYTES = 8_192
const USES_BYTES = 16_384
const CODE_MAX = 100

const whole = (value: unknown, min: number, max: number) => Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max
const text = (value: unknown, min: number, max: number) =>
  typeof value === 'string' && !/^ | $|\p{Cc}/u.test(value) && [...value].length >= min && [...value].length <= max
const month = (value: unknown) => typeof value === 'string' && isMonth(value)
const list = (value: unknown, min: number, max: number, bytes: number) =>
  Array.isArray(value) && value.length >= min && value.length <= max && new TextEncoder().encode(JSON.stringify(value)).length <= bytes

const check = (table: string, ok: (row: Row) => boolean) => (row: Row) => {
  if (!ok(row)) throw new DemoError('23514', `new row for relation "${table}" violates check constraint "${table}_ok"`)
  return row
}

const rules: DemoPack['rules'] = {
  cashbook_lines: {
    defaults: () => ({ memo: '' }),
    before: check(
      'cashbook_lines',
      ({ day, kind, item, memo, amount }) =>
        typeof day === 'string' &&
        isYmd(day) &&
        day >= '2000-01-01' &&
        day <= '2100-12-31' &&
        (kind === 'in' || kind === 'out') &&
        text(item, 1, CASH_NAME_MAX) &&
        text(memo, 0, CASH_MEMO_MAX) &&
        whole(amount, 1, CASH_AMOUNT_MAX),
    ),
  },
  cashbook_fixed: {
    defaults: () => ({ memo: '', until_month: null }),
    before: check(
      'cashbook_fixed',
      ({ name, pay_day, memo, until_month, steps }) =>
        text(name, 1, CASH_NAME_MAX) &&
        whole(pay_day, 1, 31) &&
        text(memo, 0, CASH_MEMO_MAX) &&
        (until_month === null || month(until_month)) &&
        list(steps, 1, CASH_STEPS_MAX, STEPS_BYTES),
    ),
  },
  cashbook_skips: {
    key: ['month', 'key'],
    before: check('cashbook_skips', (row) => month(row.month) && text(row.key, 1, SKIP_KEY_MAX)),
  },
  cashbook_recipes: {
    key: ['group_id'],
    before: check('cashbook_recipes', ({ group_id, uses }) => typeof group_id === 'string' && list(uses, 0, CASH_USES_MAX, USES_BYTES)),
  },
  cashbook_cares: {
    key: ['id'],
    defaults: () => ({ name: null, codes: null, pay: null, hidden: false }),
    before: check(
      'cashbook_cares',
      ({ id, name, codes, pay, hidden }) =>
        typeof id === 'string' &&
        (name === null || text(name, 1, CASH_NAME_MAX)) &&
        (codes === null || (Array.isArray(codes) && codes.length <= CASH_CARE_CODES_MAX && codes.every((code) => typeof code === 'string' && /^\P{Cc}+$/u.test(code) && [...code].length <= CODE_MAX))) &&
        (pay === null || whole(pay, 1, CASH_PRICE_MAX)) &&
        typeof hidden === 'boolean',
    ),
  },
  cashbook_settings: {
    key: ['hospital_id'],
    defaults: () => ({ goal: CASH_GOAL_DEFAULT }),
    before: check('cashbook_settings', ({ goal }) => whole(goal, 1, 99)),
  },
}

/** 치료 묶음(stats_rx_groups)은 통계 묶음에서, 재고 물품(inventory_items)은 재고 묶음에서 찾는다. 시험은 작은 묶음을 준다 */
export function cashbookPack(from: { stats: DemoPack; office: DemoPack }): DemoPack {
  const rowsOf = (pack: DemoPack, table: string, w: DemoWorld): Row[] => pack.tables?.(w)[table] ?? []
  return {
    rules,
    tables: (w) => ({
      get cashbook_lines() {
        return lineRows(w)
      },
      get cashbook_fixed() {
        return fixedRows(w)
      },
      get cashbook_skips() {
        return skipRows(w)
      },
      get cashbook_recipes() {
        return recipeRows(rowsOf(from.stats, 'stats_rx_groups', w), rowsOf(from.office, 'inventory_items', w), `${w.from}T09:00:00.000000+00:00`)
      },
      cashbook_cares: [], // 처음에는 통계의 치료 묶음 그대로다
      cashbook_settings: [{ goal: CASH_GOAL_DEFAULT, updated_at: `${w.from}T09:00:00.000000+00:00` }],
    }),
  }
}

export const pack = cashbookPack({ stats, office })
