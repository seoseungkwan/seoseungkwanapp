import type { SupabaseClient } from '@supabase/supabase-js'
import { addMonths, isMonth, isYmd, monthRange } from '@/lib/analytics/dates'
import { laborCost } from '@/lib/staff/pay'
import { privacyProblem } from '@/lib/worklog/notes'
import {
  CASH_AMOUNT_MAX,
  CASH_CARE_CODES_MAX,
  CASH_GOAL_DEFAULT,
  CASH_MEMO_MAX,
  CASH_NAME_MAX,
  CASH_OWN_NAME_MAX,
  CASH_PRICE_MAX,
  CASH_STEPS_MAX,
  CASH_USES_MAX,
  type CashCare,
  type CashCode,
  type CashData,
  type CashFixed,
  type CashFixedInput,
  type CashLine,
  type CashLineInput,
  type CashPay,
  type CashReceipt,
  type CashRecipe,
  type CashSkip,
  type CashSpend,
  type CashStep,
  type CashUse,
} from '@/types/cashbook'
import type { InvInventory, InvReceipt } from '@/types/inventory'
import type { PayLine, PayMonth, StaffSettings } from '@/types/staff'
import { listReceipts, loadInventory } from './inventory'
import { createRevenueStore } from './revenue'
import { createStaffStore } from './staff'
import { listStatsRxGroups } from './statsRxGroups'
import { SPEND_KINDS } from './sunap'

// 수입지출 읽기 · 저장 (spec cashbook REQ-13503, design.md 4절, ADR-084). 브라우저 → Supabase, 어느 병원 줄인지는 RLS가 고른다(ADR-004).
// 표 여섯 cashbook_*(20261214100000_cashbook.sql · 20261214120000_cashbook_cares.sql)만 쓰고, 다른 탭 자료(매출 · 급여 · 재고 · 수납일지 · 통계 묶음)는 그 탭의 읽기 함수로 읽기만 한다.
// 보내는 몸통은 정해 둔 칸만 골라 새로 만든다({ ...받은 값 } 금지). 값이 DB 규칙을 어기면 보내지 않고 E-CASH-SAVE, 글이 개인정보 모양이면 'blocked'다.
// 읽은 줄은 모양을 믿지 않는다: 틀린 줄만 빼고, jsonb(steps · uses)는 틀린 항목만 버린다(AC-13503.5).
// 하나라도 못 읽으면 빈 값 대신 E-CASH-READ다. 원래 오류는 cause에만 둔다(화면에 보이지 않는다). 직원 이름 · 환자 정보는 읽지 않는다

export type CashErrorCode = 'E-CASH-READ' | 'E-CASH-SAVE'

export class CashbookStoreError extends Error {
  readonly code: CashErrorCode

  constructor(code: CashErrorCode, options?: ErrorOptions) {
    super(code, options)
    this.name = 'CashbookStoreError'
    this.code = code
  }
}

export type CashbookStore = {
  /** 두 달('YYYY-MM', 둘 다 포함) 사이 자료 모두. 실패 E-CASH-READ */
  load(fromMonth: string, toMonth: string): Promise<CashData>
  /** 그달 처방 코드별 건수 · 금액과 통계에 저장된 이름(못 읽으면 이름 없이). amount null = 금액을 하나도 모름. 실패 E-CASH-READ */
  loadCodes(month: string): Promise<CashCode[]>
  /** id가 있으면 그 줄을 고치고 없으면 새로 넣는다. 저장된 줄을 준다. 항목 · 내용이 개인정보 모양이면 보내지 않고 'blocked' */
  saveLine(line: CashLineInput, id?: string): Promise<CashLine | 'blocked'>
  deleteLine(id: string): Promise<void>
  /** saveLine과 같은 규칙. 단계(steps)는 달 차례로 다시 놓아 저장한다 */
  saveFixed(fixed: CashFixedInput, id?: string): Promise<CashFixed | 'blocked'>
  deleteFixed(id: string): Promise<void>
  /** on = 장부에서 뺀다(이미 뺀 줄이면 그대로), off = 다시 넣는다 */
  setSkip(skip: CashSkip, on: boolean): Promise<void>
  /** 그 묶음의 재료 목록을 통째로 바꾼다(빈 목록 = '재료 없음') */
  saveRecipe(recipe: CashRecipe): Promise<CashRecipe | 'blocked'>
  /** 치료 줄들을 한 번에 저장한다(하나라도 안 되면 모두 안 된다). 이름이 개인정보 모양이면 보내지 않고 'blocked' */
  saveCares(cares: CashCare[]): Promise<CashCare[] | 'blocked'>
  /** 목표 1~99 */
  saveGoal(goal: number): Promise<number>
}

type Row = Record<string, unknown>
type Reply = { data: unknown; error: unknown }

const READ = 'E-CASH-READ'
const SAVE = 'E-CASH-SAVE'

const LINES = 'cashbook_lines'
const FIXED = 'cashbook_fixed'
const SKIPS = 'cashbook_skips'
const RECIPES = 'cashbook_recipes'
const SETTINGS = 'cashbook_settings'
const CARES = 'cashbook_cares'
const SPENDS = 'sunap_spends'
const STATS_MONTHS = 'stats_months'

const LINE_COLUMNS = 'id, day, kind, item, memo, amount'
const FIXED_COLUMNS = 'id, name, pay_day, memo, until_month, steps'
const RECIPE_COLUMNS = 'group_id, uses'
const CARE_COLUMNS = 'id, name, codes, pay, hidden'

const PAGE_ROWS = 1000
const SKIP_KEY_MAX = 80
const CODE_MAX = 100
const FIRST_DAY = '2000-01-01'
const LAST_DAY = '2100-12-31'
const QTY_MIN = 0.01
const QTY_MAX = 99
/** 이 낱말이 든 재고 분류의 입고는 재료비가 아니라 사무 · 생활용품이다(AC-13503.2) */
const OFFICE_WORDS = ['사무', '생활']
const CONTROL = /\p{Cc}/u

// ── 요청 ─────────────────────────────────────────────────────

async function ask(code: CashErrorCode, request: () => PromiseLike<Reply>): Promise<unknown> {
  let reply: Reply
  try {
    reply = await request()
  } catch (cause) {
    throw new CashbookStoreError(code, { cause })
  }
  if (reply.error) throw new CashbookStoreError(code, { cause: reply.error })
  return reply.data
}

// 서버가 한 번에 주는 줄 수는 정할 수 없으므로 빈 쪽이 올 때까지 읽는다(revenue.ts와 같다). toOne이 null이면 그 줄만 뺀다
async function readAll<T>(page: (first: number, last: number) => PromiseLike<Reply>, toOne: (row: unknown) => T | null): Promise<T[]> {
  const rows: unknown[] = []
  for (;;) {
    const data = await ask(READ, () => page(rows.length, rows.length + PAGE_ROWS - 1))
    if (!Array.isArray(data)) throw new CashbookStoreError(READ)
    if (data.length === 0) return rows.flatMap((row) => toOne(row) ?? [])
    rows.push(...(data as unknown[]))
  }
}

// ── 모양 검사(읽은 줄과 보낼 값이 같은 검사를 쓴다) ──────────────

const isRecord = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const isFilled = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isMonthText = (value: unknown): value is string => typeof value === 'string' && isMonth(value)
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value) && value >= FIRST_DAY && value <= LAST_DAY
const isWhole = (value: unknown, min: number, max: number): value is number => Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max
const isAmount = (value: unknown): value is number => isWhole(value, 1, CASH_AMOUNT_MAX)
/** 앞뒤 빈칸 · 제어 문자 없는 min~max자(DB char_length처럼 코드포인트로 센다) */
const isText = (value: unknown, min: number, max: number): value is string => {
  if (typeof value !== 'string' || value !== value.trim() || CONTROL.test(value)) return false
  const length = [...value].length
  return length >= min && length <= max
}
/** 0.01~99, 소수 둘째 자리까지(8.29 × 100 = 828.999… 같은 부동소수 찌꺼기는 봐준다) */
const isQty = (value: unknown): value is number =>
  typeof value === 'number' && value >= QTY_MIN && value <= QTY_MAX && Math.abs(value * 100 - Math.round(value * 100)) < 1e-9

function lineOf(id: unknown, value: Row): CashLine | null {
  const { day, kind, item, memo, amount } = value
  if (!isFilled(id) || !isDay(day) || !(kind === 'in' || kind === 'out')) return null
  if (!isText(item, 1, CASH_NAME_MAX) || !isText(memo, 0, CASH_MEMO_MAX) || !isAmount(amount)) return null
  return { id, day, kind, item, memo, amount }
}

/** 틀린 단계와 같은 달이 겹친 단계를 버리고 달 차례로. 목록이 아니면 빈 목록 */
function stepsOf(value: unknown): CashStep[] {
  const months = new Set<string>()
  const steps: CashStep[] = []
  for (const step of Array.isArray(value) ? (value as unknown[]) : []) {
    if (!isRecord(step) || !isMonthText(step.from) || !isAmount(step.amount) || months.has(step.from)) continue
    months.add(step.from)
    steps.push({ from: step.from, amount: step.amount })
  }
  return steps.sort((a, b) => (a.from < b.from ? -1 : 1))
}

function fixedOf(id: unknown, value: Row): CashFixed | null {
  const { name, payDay, memo, until } = value
  const steps = stepsOf(value.steps)
  if (!isFilled(id) || !isText(name, 1, CASH_NAME_MAX) || !isWhole(payDay, 1, 31) || !isText(memo, 0, CASH_MEMO_MAX)) return null
  if (!(until === null || isMonthText(until)) || steps.length === 0) return null
  return { id, name, payDay, memo, until, steps }
}
const fixedRow = (row: unknown) => (isRecord(row) ? fixedOf(row.id, { name: row.name, payDay: row.pay_day, memo: row.memo, until: row.until_month, steps: row.steps }) : null)

function useOf(value: unknown): CashUse | null {
  if (!isRecord(value) || !isQty(value.qty)) return null
  const { src, itemId, name, price, qty } = value
  if (src === 'inv') return isFilled(itemId) ? { src, itemId, qty } : null
  if (src !== 'own' || !isText(name, 1, CASH_OWN_NAME_MAX) || !isWhole(price, 0, CASH_PRICE_MAX)) return null
  return { src, name, price, qty }
}

/** 틀린 재료만 버린다. 적은 재료가 모두 틀린 줄은 통째로 버린다 — 빈 목록으로 두면 '재료 없음'(0%)으로 잘못 보인다 */
function recipeOf(row: unknown): CashRecipe | null {
  if (!isRecord(row) || !isFilled(row.group_id) || !Array.isArray(row.uses)) return null
  const uses = (row.uses as unknown[]).flatMap((use) => useOf(use) ?? [])
  return uses.length === 0 && row.uses.length > 0 ? null : { groupId: row.group_id, uses }
}

const isCode = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= CODE_MAX && !CONTROL.test(value)

/** 칸 하나라도 틀리면 줄을 버린다(그 치료는 통계 묶음 그대로 보인다) */
function careOf(value: unknown): CashCare | null {
  if (!isRecord(value)) return null
  const { id, name, codes, pay, hidden } = value
  if (!isFilled(id) || !(name === null || isText(name, 1, CASH_NAME_MAX)) || typeof hidden !== 'boolean') return null
  if (!(codes === null || (Array.isArray(codes) && codes.length <= CASH_CARE_CODES_MAX && codes.every(isCode)))) return null
  if (!(pay === null || isWhole(pay, 1, CASH_PRICE_MAX))) return null
  return { id, name, codes: codes === null ? null : [...codes], pay, hidden }
}

function skipOf(value: unknown): CashSkip | null {
  return isRecord(value) && isMonthText(value.month) && isText(value.key, 1, SKIP_KEY_MAX) ? { month: value.month, key: value.key } : null
}

function spendOf(row: unknown): CashSpend | null {
  if (!isRecord(row)) return null
  const { id, work_date: day, memo, amount } = row
  const kind = SPEND_KINDS.find((one) => one === row.kind)
  if (!isFilled(id) || !isDay(day) || kind === undefined || typeof memo !== 'string' || !isWhole(amount, 0, CASH_AMOUNT_MAX)) return null
  return { id, day, kind, memo, amount }
}

const isGoal = (value: unknown): value is number => isWhole(value, 1, 99)

// ── 다른 탭 자료 → 수입지출 모양 ───────────────────────────────

/** 재고 읽기는 실패를 'failed'로 준다 → 다른 읽기처럼 던진다 */
function orFail<T>(value: T | 'failed'): T {
  if (value === 'failed') throw new CashbookStoreError(READ)
  return value
}

/** 급여 줄이 하나라도 있는 달만: 급여 합 + 병원 부담분, 사람 수 */
function payOf(fromMonth: string, toMonth: string, lines: readonly PayLine[], months: readonly PayMonth[], settings: StaffSettings): CashPay[] {
  const pay: CashPay[] = []
  for (let month = fromMonth; month <= toMonth; month = addMonths(month, 1)) {
    const employerCost = months.find((row) => row.month === month)?.employerCost ?? null
    const { cost, count } = laborCost(lines, settings.payItems, month, employerCost)
    if (count > 0) pay.push({ month, cost, count })
  }
  return pay
}

/** 입고 줄을 물품의 분류 이름으로 나눈다. 분류를 못 찾은 줄은 재료비다 */
function receiptsOf(receipts: readonly InvReceipt[], { categories, items }: InvInventory): CashReceipt[] {
  const office = new Set(categories.filter((category) => OFFICE_WORDS.some((word) => category.name.includes(word))).map((category) => category.id))
  const officeItems = new Set(items.filter((item) => office.has(item.categoryId)).map((item) => item.id))
  const sum = (lines: InvReceipt['lines']) => ({ amount: lines.reduce((total, line) => total + line.amount, 0), lines: lines.length })
  return receipts.map(({ id, day, vendor, lines }) => ({
    id,
    day,
    vendor,
    material: sum(lines.filter((line) => !officeItems.has(line.itemId))),
    office: sum(lines.filter((line) => officeItems.has(line.itemId))),
  }))
}

// ── 보낼 값 ───────────────────────────────────────────────────

const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value)
const isPrivate = (...texts: unknown[]) => texts.some((text) => typeof text === 'string' && privacyProblem(text))

/** 모양이 맞으면 그 값, 아니면 보내지 않고 저장 실패 */
function ready<T>(value: T | null): T {
  if (value === null) throw new CashbookStoreError(SAVE)
  return value
}
const requireId = (id: unknown) => ready(isFilled(id) ? id : null)

export function createCashbookStore(client: SupabaseClient): CashbookStore {
  /** id가 있으면 그 줄만 고치고, 없으면(undefined) 새 줄. 저장된 줄을 준다 */
  async function put(table: string, body: Row, id: string | undefined, columns: string): Promise<unknown> {
    if (id === undefined) return ask(SAVE, () => client.from(table).insert(body).select(columns).single())
    const target = requireId(id)
    return ask(SAVE, () => client.from(table).update(body).eq('id', target).select(columns).single())
  }
  async function remove(table: string, id: string): Promise<void> {
    const target = requireId(id)
    await ask(SAVE, () => client.from(table).delete().eq('id', target))
  }

  async function readRange(fromMonth: string, toMonth: string): Promise<CashData> {
    const range = { from: monthRange(fromMonth).from, to: monthRange(toMonth).to }
    const staff = createStaffStore(client)
    const [days, payLines, payMonths, staffSettings, receipts, inventory, groups, spends, fixed, lines, skips, recipes, cares, settings] = await Promise.all([
      createRevenueStore(client).loadDays(range),
      staff.listPayLines(fromMonth, toMonth),
      staff.listPayMonths(fromMonth, toMonth),
      staff.loadSettings(),
      listReceipts(range).then(orFail),
      loadInventory({ seed: false }).then(orFail),
      listStatsRxGroups({ client }),
      readAll(
        (first, last) =>
          client.from(SPENDS).select('id, work_date, kind, memo, amount').gte('work_date', range.from).lte('work_date', range.to)
            .order('work_date').order('created_at').order('id').range(first, last), // prettier-ignore
        spendOf,
      ),
      readAll((first, last) => client.from(FIXED).select(FIXED_COLUMNS).order('created_at').order('id').range(first, last), fixedRow),
      readAll(
        (first, last) => client.from(LINES).select(LINE_COLUMNS).gte('day', range.from).lte('day', range.to).order('day').order('id').range(first, last),
        (row) => (isRecord(row) ? lineOf(row.id, row) : null),
      ),
      readAll(
        (first, last) => client.from(SKIPS).select('month, key').gte('month', fromMonth).lte('month', toMonth).order('month').order('key').range(first, last),
        skipOf,
      ),
      readAll((first, last) => client.from(RECIPES).select(RECIPE_COLUMNS).order('group_id').range(first, last), recipeOf),
      readAll((first, last) => client.from(CARES).select(CARE_COLUMNS).order('created_at').order('id').range(first, last), careOf),
      ask(READ, () => client.from(SETTINGS).select('goal').maybeSingle()),
    ])
    return {
      from: fromMonth,
      to: toMonth,
      days: days.map(({ date, total, roughTotal, noncovered, copay, insurer }) => ({ date, total, roughTotal: roughTotal ?? null, noncovered, copay, insurer })),
      pay: payOf(fromMonth, toMonth, payLines, payMonths, staffSettings),
      receipts: receiptsOf(receipts, inventory),
      spends,
      fixed,
      lines,
      skips,
      recipes,
      items: inventory.items.map(({ id, name, unit, unitPrice, hidden }) => ({ id, name, unit, price: unitPrice, hidden })),
      groups: groups.flatMap(({ id, name, codes, sortOrder }) => (id === null ? [] : [{ id, name, codes, sortOrder }])),
      cares,
      goal: isRecord(settings) && isGoal(settings.goal) ? settings.goal : CASH_GOAL_DEFAULT,
    }
  }

  /** 그달 통계 줄에서 처방 코드(대문자) → 이름. 이름은 있으면 좋은 것이라 못 읽으면 빈 표다 */
  async function codeNames(month: string): Promise<Map<string, string>> {
    const names = new Map<string, string>()
    const row = await ask(READ, () => client.from(STATS_MONTHS).select('rx:payload->rx').eq('month', month).maybeSingle()).catch(() => null)
    for (const rx of isRecord(row) && Array.isArray(row.rx) ? (row.rx as unknown[]) : []) {
      if (!isRecord(rx) || !isFilled(rx.code) || typeof rx.name !== 'string') continue
      const name = rx.name.replace(/[\p{Cc}\s]+/gu, ' ').trim()
      if (name !== '') names.set(rx.code.toUpperCase(), name)
    }
    return names
  }

  return {
    async load(fromMonth, toMonth) {
      if (!isMonthText(fromMonth) || !isMonthText(toMonth) || fromMonth > toMonth) throw new CashbookStoreError(READ)
      try {
        return await readRange(fromMonth, toMonth)
      } catch (cause) {
        throw cause instanceof CashbookStoreError ? cause : new CashbookStoreError(READ, { cause })
      }
    },

    async loadCodes(month) {
      if (!isMonthText(month)) throw new CashbookStoreError(READ)
      try {
        const [totals, names] = await Promise.all([createRevenueStore(client).codeTotals(monthRange(month)), codeNames(month)])
        return totals.map(({ code, count, amount, missing }) => {
          const name = names.get(code.toUpperCase())
          // 금액을 모르는 줄뿐인 코드는 0원이 아니라 모름이다(통계 › 매출 처방별 금액과 같은 규칙)
          return { code, count, amount: missing && amount === 0 ? null : amount, ...(name === undefined ? {} : { name }) }
        })
      } catch (cause) {
        throw new CashbookStoreError(READ, { cause })
      }
    },

    async saveLine(line, id) {
      const item = trimmed(line?.item)
      const memo = trimmed(line?.memo)
      if (isPrivate(item, memo)) return 'blocked'
      const checked = ready(lineOf('new', { day: line?.day, kind: line?.kind, item, memo, amount: line?.amount }))
      const body = { day: checked.day, kind: checked.kind, item: checked.item, memo: checked.memo, amount: checked.amount }
      const saved = await put(LINES, body, id, LINE_COLUMNS)
      return ready(isRecord(saved) ? lineOf(saved.id, saved) : null)
    },

    deleteLine: (id) => remove(LINES, id),

    async saveFixed(fixed, id) {
      const name = trimmed(fixed?.name)
      const memo = trimmed(fixed?.memo)
      if (isPrivate(name, memo)) return 'blocked'
      const checked = ready(fixedOf('new', { name, payDay: fixed?.payDay, memo, until: fixed?.until, steps: fixed?.steps }))
      // 읽을 때와 달리 하나라도 틀렸거나 같은 달이 겹치면 빼고 저장하지 않는다(적은 금액이 말없이 사라진다)
      if (checked.steps.length !== fixed.steps.length || checked.steps.length > CASH_STEPS_MAX) throw new CashbookStoreError(SAVE)
      const body = { name: checked.name, pay_day: checked.payDay, memo: checked.memo, until_month: checked.until, steps: checked.steps }
      return ready(fixedRow(await put(FIXED, body, id, FIXED_COLUMNS)))
    },

    deleteFixed: (id) => remove(FIXED, id),

    async setSkip(skip, on) {
      const { month, key } = ready(skipOf(skip))
      await ask(SAVE, () =>
        on
          ? client.from(SKIPS).upsert({ month, key }, { onConflict: 'hospital_id,month,key', ignoreDuplicates: true })
          : client.from(SKIPS).delete().eq('month', month).eq('key', key),
      )
    },

    async saveRecipe(recipe) {
      if (!Array.isArray(recipe?.uses) || recipe.uses.length > CASH_USES_MAX) throw new CashbookStoreError(SAVE)
      const given = recipe.uses.map((use) => (use?.src === 'own' ? { ...use, name: trimmed(use.name) } : use))
      if (isPrivate(...given.map((use) => (use?.src === 'own' ? use.name : null)))) return 'blocked'
      const uses = given.map((use) => ready(useOf(use)))
      const body = { group_id: requireId(recipe.groupId), uses }
      return ready(recipeOf(await ask(SAVE, () => client.from(RECIPES).upsert(body, { onConflict: 'hospital_id,group_id' }).select(RECIPE_COLUMNS).single())))
    },

    async saveCares(cares) {
      if (!Array.isArray(cares) || cares.length === 0) throw new CashbookStoreError(SAVE)
      const given = cares.map((care) => ({ ...care, name: trimmed(care?.name) }))
      if (isPrivate(...given.map(({ name }) => name))) return 'blocked'
      const body = given.map((care) => ready(careOf(care)))
      const saved = await ask(SAVE, () => client.from(CARES).upsert(body, { onConflict: 'hospital_id,id' }).select(CARE_COLUMNS))
      if (!Array.isArray(saved) || saved.length !== body.length) throw new CashbookStoreError(SAVE)
      return (saved as unknown[]).map((row) => ready(careOf(row)))
    },

    async saveGoal(goal) {
      const body = { goal: ready(isGoal(goal) ? goal : null) }
      const saved = await ask(SAVE, () => client.from(SETTINGS).upsert(body, { onConflict: 'hospital_id' }).select('goal').single())
      return ready(isRecord(saved) && isGoal(saved.goal) ? saved.goal : null)
    },
  }
}
