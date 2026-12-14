import { addMonths, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DemoPack, DemoVisit, DemoWorld, Row } from '../../types'
import { sumByCode, visitsIn } from '../../world'

// 수입지출 화면이 읽는 다른 탭의 표(시험용 작은 묶음). 진짜 표는 통계 · 수납 · 직원 · 재고 묶음이 준다 — 앱 코드는 이 파일을 부르지 않는다.
// 여기 있는 칸과 모양이 있으면 화면이 온전하다. 매출과 처방 합은 세계에서 센다(AC-14006.3)

/** 화면이 처음 여는 여덟 달(그래프 여섯 달 + 견줄 앞 달 + 이번 달) */
const monthsOf = (w: DemoWorld) => Array.from({ length: 8 }, (_, i) => addMonths(monthOf(w.today), i - 7))
const dayIn = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`

/** 비급여를 본인이 낸 만큼만 센다(자동차보험 · 산재의 비급여는 청구액에 들어 있다) → 나눔 셋의 합 = 총진료비 */
const ownNoncovered = (v: DemoVisit) => Math.min(v.patientPay, v.orders.reduce((sum, item) => sum + (item.covered ? 0 : item.amount), 0))

function salesDay(w: DemoWorld, day: string): Row {
  const visits = w.visitsOn(day)
  const sum = (of: (v: DemoVisit) => number) => visits.reduce((total, v) => total + of(v), 0)
  const fresh = visits.filter((v) => v.kind === 'new').length
  const noncovered = sum(ownNoncovered)
  return {
    day,
    visits: visits.length,
    new_patients: fresh,
    return_visits: visits.length - fresh,
    total: sum((v) => v.total),
    insurer: sum((v) => v.claim),
    noncovered,
    copay: sum((v) => v.patientPay) - noncovered,
    other_total: 0,
    cash: sum((v) => v.pay.cash),
    card: sum((v) => v.pay.card),
    transfer: sum((v) => v.pay.transfer),
    receivable_in: 0,
    unconfirmed: false,
    split_unconfirmed: false,
    rough_total: null,
    day_codes: true,
  }
}

const GROUPS: readonly (readonly [id: string, name: string, codes: string[]])[] = [
  ['11111111-0000-4000-8000-000000000001', '도수치료', ['도수']],
  ['11111111-0000-4000-8000-000000000002', '체외충격파', ['eswt']], // 묶음 코드는 대소문자를 가리지 않는다
  ['11111111-0000-4000-8000-000000000003', '신경차단술', ['LA358', 'LA354', 'LA247', 'LA274']],
  ['11111111-0000-4000-8000-000000000004', '관절주사', ['KK090', 'A49']],
  ['11111111-0000-4000-8000-000000000005', '물리치료', ['MM020', 'MM080', 'MM015', 'MM010', 'MM051', 'MM052']],
  ['11111111-0000-4000-8000-000000000006', 'C-arm 주사', ['carm1']],
]

const ITEMS: readonly (readonly [id: string, category: string, name: string, unit: string, price: number, code: string | null])[] = [
  ['i-lido', 'c-drug', '리도카인주 2%', '앰플', 500, 'A15'],
  ['i-hyal', 'c-drug', '히알루론산나트륨주 20mg', '개', 14_000, 'A49'],
  ['i-syringe', 'c-supply', '일회용 주사기', '개', 130, null],
  ['i-paper', 'c-office', '복사 용지', '상자', 24_000, null],
]

const receiptsOf = (w: DemoWorld) =>
  monthsOf(w)
    .flatMap((month) => [5, 12, 20].map((day) => ({ id: `r-${month}-${day}`, received_on: dayIn(month, day), vendor: day === 20 ? '가상문구' : '예시약품', photo_path: null, created_at: `${dayIn(month, day)}T03:00:00+00:00` })))
    .filter((row) => row.received_on <= w.today)

export const peers: DemoPack = {
  tables: (w) => ({
    get sales_days() {
      return eachDay({ from: monthRange(monthsOf(w)[0]).from, to: w.today }).map((day) => salesDay(w, day))
    },
    stats_rx_groups: GROUPS.map(([id, name, codes], sort_order) => ({ id, name, codes, out_codes: [], cond: [], sort_order })),
    staff_pay_lines: monthsOf(w)
      .slice(0, -1)
      .flatMap((month) =>
        w.staff
          .filter((person) => person.job !== '원장')
          .map((person, i) => ({ id: `${month}-${person.id}`, month, staff_id: person.id, amounts: { base: 2_600_000 + i * 40_000, meal: 200_000 }, incentives: [], adjust: 0, adjust_reason: null, adjust_memo: null })),
      ),
    staff_pay_months: monthsOf(w)
      .slice(0, -1)
      .map((month) => ({ month, employer_cost: 3_900_000, cost_saved_on: null, copied_on: null })),
    inventory_categories: [
      { id: 'c-drug', name: '약품', sort_order: 0 },
      { id: 'c-supply', name: '치료 소모품', sort_order: 1 },
      { id: 'c-office', name: '사무·생활', sort_order: 2 },
    ],
    inventory_items: ITEMS.map(([id, category_id, name, unit, unit_price, bit_code], sort_order) => ({ id, category_id, name, unit, unit_price, bit_code, sort_order, min_qty: 10, qty: 40, last_count_qty: null, last_counted_at: null, expiry: null, vendor: null, hidden: false, ordered_at: null })),
    inventory_receipts: receiptsOf(w),
    inventory_receipt_lines: receiptsOf(w).flatMap(({ id, received_on }) =>
      received_on.endsWith('20')
        ? [{ id: `${id}-1`, receipt_id: id, item_id: 'i-paper', qty: 2, unit_price: 24_000, amount: 48_000 }]
        : [
            { id: `${id}-1`, receipt_id: id, item_id: 'i-lido', qty: 400, unit_price: 500, amount: 200_000 },
            { id: `${id}-2`, receipt_id: id, item_id: 'i-hyal', qty: 250, unit_price: 14_000, amount: 3_500_000 },
          ],
    ),
    sunap_spends: monthsOf(w)
      .flatMap((month) => [
        { id: `s-${month}-1`, work_date: dayIn(month, 4), kind: 'card', memo: '직원 간식', amount: 86_000 },
        { id: `s-${month}-2`, work_date: dayIn(month, 9), kind: 'cash', memo: '약값 현금으로 냄', amount: 120_000 },
      ])
      .filter((row) => row.work_date <= w.today)
      .map((row) => ({ ...row, created_at: `${row.work_date}T09:00:00+00:00` })),
  }),
  rules: { sales_days: { key: ['day'] }, staff_pay_months: { key: ['month'] } },
  rpc: {
    sales_code_totals: (args, _db, w) =>
      sumByCode(visitsIn(w, String(args.p_from), String(args.p_to))).map(({ code, qty, amount }) => ({ code, count: qty, amount, missing: false })),
  },
}
