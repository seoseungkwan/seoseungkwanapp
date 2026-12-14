import { noteWords } from '@/components/admin/compare/stats/period'
import { WHY_LONG, whyOf } from '@/components/admin/compare/stats/reasons'
import { dayEnd, lateEnd, noneOf } from '@/components/admin/compare/stats/rows'
import type { CardSpec, HospitalState } from '@/components/admin/compare/stats/types'
import { cellNumber, cellText, deltaView, fmtValue, isZeroRow, NONE, pctChange, periodTag, rxKey, vizPartial, type Cell } from '@/components/stats/board/format'
import { josa } from '@/components/stats/board/periods'
import { addDays, addMonths, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { particle } from '@/lib/contacts/korean'
import type { Heard } from '@/lib/mediai/numbers/types'
import type { DateRange } from '@/types/dates'
import type { BoardItem, CardModel, TableModel, Viz } from '@/types/statsBoard'
import type { Look, Say, StatsWhen } from './types'
import { topic } from './when'

// 카드 모델 → 답 글(spec mediai-stats REQ-13504, design.md 7절, requirements.md '화면 글자'). 순수 함수이고 새 셈이 없다:
// 값은 통계 탭 카드의 글자 그대로(fmtValue · deltaView · cellText)이고, 카드가 빈 까닭 · 나눌 수 없음 · 빠진 날은 0이나 전체 숫자로 바꿔 말하지 않는다.
// 줄 · 달 · 처방을 짚어 물었으면 그것만 적는다 — 전체의 큰 숫자가 그 줄의 숫자로 읽히면 안 된다

type Ok = Extract<CardModel, { kind: 'ok' }>
type Ready = Extract<HospitalState, { kind: 'ready' }>
type When = Exclude<StatsWhen, Say>

/** 병원 하나의 답에 드는 것. model = modelOf(item.id, state, { doc, rx, cmp }) */
export type TellInput = {
  hospital: { name: string }
  item: BoardItem
  spec: CardSpec
  when: When
  look: Look
  model: CardModel
  state: Ready
  today: string
  cmp: 'prev' | 'yoy'
  /** 날마다 적힌 표의 줄까지 */
  daily: boolean
  /** 줄 수를 더 줄일 때(병원이 넷 이상이면 3 — 달마다 적힌 표는 최근 세 달). 줄을 짚어 물었으면 보지 않는다 */
  limit?: number
}

const ROWS = 12
const DAY_ROWS = 31
const NO_YEAR = '작년 같은 때와 견준 값은 없어요.'
const nothing = (name: string) => `${name}: 자료가 없어요`
/** 카드 글의 빈 값 표시(–)를 말로: '마루솔 –' → '마루솔 자료 없음' */
const spoken = (text: string) => text.replace(/ –(?= · |$)/g, ' 자료 없음')

// ── 날짜 ─────────────────────────────────────────────────

const dayText = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`
const yearIf = (day: string, hide: boolean) => (hide ? '' : `${day.slice(0, 4)}년 `)

/** '11월 1일 ~ 11월 30일' · '12월 3일 목요일'. 올해가 아닌 해가 들면 해를 적는다 */
function rangeText({ from, to }: DateRange, today: string): string {
  const [first, last, now] = [from, to, today].map((day) => day.slice(0, 4))
  if (from === to) return `${yearIf(from, first === now)}${dayText(from)} ${'월화수목금토일'[weekdayOf(from) - 1]}요일`
  return `${yearIf(from, first === now && last === now)}${dayText(from)} ~ ${yearIf(to, first === last)}${dayText(to)}`
}

/** 고른 달들의 날짜(이번 달은 어제까지) */
function monthsRange(months: readonly string[], today: string): DateRange {
  const { from } = monthRange(months[0]!)
  const { to } = monthRange(months.at(-1)!)
  const yesterday = addDays(today, -1)
  return { from, to: to > yesterday && yesterday >= from ? yesterday : to }
}

function periodLine({ item, when, state, today }: TellInput): string {
  if (when.months.length > 0) return rangeText(monthsRange(when.months, today), today)
  const { period } = state.src
  return item.period === 'view' ? rangeText(period.range, today) : periodTag(item.period, period).text
}

// ── 달 이름 ───────────────────────────────────────────────

const MONTH = /^(\d{2}년 )?\d{1,2}월$/
/** 'YYYY-MM' → '4월', 올해가 아니면 '25년 4월' */
const monthName = (month: string, today: string) => `${month.slice(0, 4) === today.slice(0, 4) ? '' : `${month.slice(2, 4)}년 `}${Number(month.slice(5, 7))}월`
/** 달마다 한 줄인 표인가(아니면 달이 칸이다 — 52 · 53a) */
const monthRows = ({ rows }: TableModel) => rows.some((row) => MONTH.test(cellText(row[0])))
/** 달 이름들 가운데 그 달의 자리(없으면 −1). 해를 적는 표(25년 4월)가 아니면 달만 보고 찾는다 */
function monthAt(names: readonly string[], month: string, today: string): number {
  const exact = names.indexOf(monthName(month, today))
  return exact >= 0 || names.some((name) => /^\d{2}년 /.test(name)) ? exact : names.indexOf(`${Number(month.slice(5, 7))}월`)
}

// ── 표 → 줄 ───────────────────────────────────────────────

const DAY = /^\d{1,2}\/\d{1,2}$/
const HOUR = /^\d{1,2}시$/
const UNIT = /\s*\((만원|명|건|분|%|원|일|회|시간)\)$/
const BARE = /^[−-]?[\d,]+(\.\d+)?$/
const isBlank = (cell: Cell | undefined) => ['', '·', NONE].includes(cellText(cell))

/** 그림이 적은 단위(표 칸에는 숫자만 있을 때) */
function vizUnit(viz: Viz | null): string {
  if (viz === null) return ''
  if (viz.kind === 'bars' || viz.kind === 'lines' || viz.kind === 'heat') return viz.unit
  return viz.kind === 'tabs' ? vizUnit(viz.tabs[0]?.viz ?? null) : ''
}

/** 표 하나를 줄 글로 바꾸는 법. cols = 보일 값 칸 */
type Sheet = { table: TableModel; cols: number[]; unit: string; year: boolean }
function sheetOf({ item }: TellInput, { table, num, viz }: Ok, only: readonly number[] | null): Sheet {
  const unit = num?.unit || vizUnit(viz)
  return {
    table,
    cols: table.head.flatMap((_, i) => (table.lefts.includes(i) || (only !== null && !only.includes(i)) ? [] : [i])),
    unit: unit === '건' || unit === '명' ? unit : '', // 금액 · 비율의 단위는 표 칸이 늘 스스로 적는다
    year: item.period === 'year',
  }
}

function labelOf({ table: { head, lefts }, year }: Sheet, row: readonly Cell[]): string {
  // 글자 칸이 모두 치료면 넘어간 차례다(47 바꾼 치료)
  const label = lefts.flatMap((i) => (isBlank(row[i]) ? [] : [cellText(row[i])])).join(lefts.every((i) => head[i]?.endsWith('치료')) ? ' → ' : ' ')
  if (year) return `${label}까지 더한 값` // 89: 1월부터 그 달까지
  return head[lefts[0] ?? 0] === '주' && DAY.test(label) ? `${label} 주` : label
}

function valueText(cell: Cell | undefined, unit: string): string {
  const text = cellText(cell).replace(/^– 0$/, '변화 없음').replace(' (–)', '') // 분모가 0인 비율은 적지 않는다
  if (BARE.test(text)) return `${text}${unit}`
  const [first, ...rest] = text.split(' · ') // '20.0% · 2/10명' → '20.0% (2/10명)'
  return rest.length === 0 ? text : `${first} (${rest.join(', ')})`
}

/** 칸 이름 + 값: '처방 건수 44건' · '매출 중 % 52.2%' → '매출 중 52.2%'. 건수 칸에 글만 있으면(진찰료·약·검사 등) 글만 */
function cellOf(head: string, text: string): string {
  const name = head.replace(UNIT, '').replace(/( 몇)? %$/, '').replaceAll(' · ', ' ')
  return name.endsWith('건수') && !/\d/.test(text) ? text : `${name} ${text}`
}

/** 표 줄 하나: `도수치료: 매출 324만 원 · 처방 건수 44건`. 값 칸이 하나뿐인 표는 `도수치료: 44건` */
function rowText(sheet: Sheet, row: readonly Cell[]): string {
  const { head } = sheet.table
  const label = labelOf(sheet, row)
  if (sheet.cols.length === 0) return label
  const unitAt = (i: number) => UNIT.exec(head[i] ?? '')?.[1] ?? (head[i] === '건수' ? '건' : sheet.unit)
  const filled = sheet.cols.filter((i) => !isBlank(row[i]))
  if (filled.length === 0) return nothing(label)
  const shown = filled.filter((i) => !(HOUR.test(head[i] ?? '') && cellNumber(row[i]) === 0))
  if (shown.length === 0) return `${label}: 0${unitAt(filled[0]!)}`
  if (sheet.cols.length === 1) return `${label}: ${valueText(row[shown[0]!], unitAt(shown[0]!))}`
  return `${label}: ${shown.map((i) => cellOf(head[i] ?? '', valueText(row[i], unitAt(i)))).join(' · ')}`
}

// ── 무엇을 보일까 ──────────────────────────────────────────

type Row = readonly Cell[]
/**
 * 카드에서 보일 것. rows = 줄(짚었는데 없는 줄은 그 이름), whole = 큰 숫자를 보임, phrase = 풀이를 보임, notes = 보일 작은 글,
 * named = 줄을 짚어 물음(줄 수를 더 줄이지 않는다)
 */
type Cut = { sheet: Sheet; rows: readonly (Row | string)[]; whole: boolean; phrase: boolean; notes: string[]; named: boolean }

/** 작은 글 줄들. 그림의 세로줄 · 막대를 말하는 글(85)은 그림이 없으니 뺀다 */
const notesOf = ({ compare }: Ok) => (compare?.split('\n') ?? []).filter((line) => !line.startsWith('세로줄은'))
/** 작은 글 가운데 세는 법만: 문장이거나 기준 · 비교를 적은 조각이고, 짚지 않은 줄을 말하지 않는 것 */
function methodNotes(model: Ok, others: readonly string[]): string[] {
  return notesOf(model).flatMap((line) => {
    const kept = line.split(' · ').filter((part) => /(요\.?|기준|비교)$/.test(part) && !others.some((name) => part.includes(name)))
    return kept.length === 0 ? [] : [kept.join(' · ')]
  })
}

/** 달을 짚음: 달이 줄인 표는 그 줄만, 달이 칸인 표(52 · 53a)는 그 칸만. 큰 숫자 · 풀이는 지난달 값이라 뺀다 */
function cutMonths(a: TellInput, model: Ok): Cut {
  const { head, rows } = model.table
  const find = (names: readonly string[]) => a.when.months.map((month) => monthAt(names, month, a.today))
  const cols = find(head)
  if (!monthRows(model.table) && cols.some((col) => col > 0)) {
    const sheet = sheetOf(a, model, cols)
    const filled = rows.filter((row) => sheet.cols.some((i) => !isBlank(row[i])))
    return { sheet, rows: filled, whole: false, phrase: filled.length === 0, notes: notesOf(model), named: true } // 칸이 모두 비었으면 풀이가 그 까닭이다
  }
  const picked = find(rows.map((row) => cellText(row[0]))).map((at, i) => rows[at] ?? monthName(a.when.months[i]!, a.today))
  return { sheet: sheetOf(a, model, null), rows: picked, whole: false, phrase: false, notes: [], named: true }
}

/** 줄 이름을 짚음(화요일 · 나래봄 · 충격파). from = 달이나 처방으로 먼저 자른 것: 그 안에서만 찾아 함께 짚은 말이 하나도 빠지지 않는다 */
function cutNamed(a: TellInput, model: Ok, from: Cut | undefined): Cut {
  const { lefts, rows } = model.table
  const namesOf = (row: Row) => lefts.map((i) => cellText(row[i]))
  const picked = rows.filter((row) => (from === undefined || from.rows.includes(row)) && namesOf(row).some((name) => a.look.rows.includes(name)))
  const missing = a.look.rows.filter((name) => !picked.some((row) => namesOf(row).includes(name)))
  const others = rows.filter((row) => !picked.includes(row)).flatMap(namesOf)
  const empty = from !== undefined && !from.whole && from.phrase // 고른 달 칸이 모두 비었으면 풀이가 그 까닭이다
  return { sheet: from?.sheet ?? sheetOf(a, model, null), rows: [...picked, ...missing], whole: false, phrase: empty, notes: methodNotes(model, others), named: true }
}

/**
 * 처방마다 줄이 있는 표를 처방으로 거름: 그 처방의 줄만(코드는 묶음을 펼친 줄에도 있다).
 * 줄이 모두 코드인 표(22 · 43)는 모델이 이미 걸렀다. 풀이는 고른 처방을 말할 때만 남긴다.
 * null = 묶음으로만 세는 표를 코드로 물음(나눌 수 없음)
 */
function cutRx(a: TellInput, model: Ok, { pick, name }: NonNullable<Look['rx']>): Cut | null {
  const { table, phrase } = model
  const keys = (table.rowKeys ?? []).map((key) => key.toUpperCase())
  const base = { sheet: sheetOf(a, model, null), whole: true, phrase: true, notes: notesOf(model), named: false }
  if (keys.every((key) => key.startsWith('CODE:'))) return { ...base, rows: table.rows.length === 0 && phrase === null ? [name] : table.rows }

  const code = pick.kind === 'code' ? pick.code.toUpperCase() : null
  const key = (rxKey(pick) ?? '').toUpperCase()
  const child = Object.values(table.children ?? {}).flat().find((row) => cellText(row[0]).split(' ')[0]?.toUpperCase() === code)
  const row = table.rows[keys.findIndex((one) => one === key || one === `GROUP:${key}`)] ?? child
  const others = table.rows.filter((one) => one !== row).map((one) => cellText(one[0]))
  // 이름이 앞부분만 같은 다른 처방('도수'와 '도수 특수')의 풀이를 고른 처방의 것으로 보지 않는다
  const mine =
    phrase !== null &&
    (code === null ? [name] : [code, `처방 ${code}`]).some((start) => phrase.toUpperCase().startsWith(start.toUpperCase())) &&
    !others.some((label) => label.length > name.length && phrase.startsWith(label))
  if (row === undefined && !mine && code !== null) return null
  return { ...base, rows: row !== undefined ? [row] : mine ? [] : [name], phrase: mine, notes: methodNotes(model, others), named: true }
}

/**
 * 바꾼 치료(47)를 처방으로 거름: 고른 묶음에서 넘어간 줄만.
 * 카드는 그런 줄이 없으면(코드로 고르면 늘) 병원 전체 줄을 보여, 그대로 적으면 다른 처방의 숫자로 답하게 된다
 */
function cutPairs(a: TellInput, model: Ok, { pick, name }: NonNullable<Look['rx']>): Cut | null {
  if (pick.kind !== 'group') return null
  const from = a.state.data.clinic.groups.find(({ key }) => key === pick.key)?.name ?? name
  const rows = model.table.rows.filter((row) => cellText(row[0]) === from)
  return { sheet: sheetOf(a, model, null), rows: rows.length > 0 ? rows : [name], whole: true, phrase: rows.length > 0, notes: notesOf(model), named: true }
}

function cutOf(a: TellInput, model: Ok): Cut | null {
  const { table } = model
  const { rows, rx } = a.look
  const byRx = rx === null ? undefined : table.rowKeys !== undefined ? cutRx(a, model, rx) : a.item.id === 'c47' ? cutPairs(a, model, rx) : undefined
  if (byRx === null) return null
  const cut = a.when.months.length > 0 ? cutMonths(a, model) : byRx // 달마다 적힌 표에는 처방 줄이 없다(처방은 모델이 이미 걸렀다)
  if (rows.length > 0) return cutNamed(a, model, cut)
  if (cut !== undefined) return cut
  const sheet = sheetOf(a, model, null)
  // 큰 숫자 · 풀이가 없거나 접지 않는 표(split)는 0인 줄도 답이다
  const zeros = (model.num === null && model.phrase === null) || table.split === true
  const filled = table.rows.filter((row) => sheet.cols.length === 0 || (sheet.cols.some((i) => !isBlank(row[i])) && (zeros || !isZeroRow(row, table.lefts))))
  return { sheet, rows: filled, whole: true, phrase: true, notes: notesOf(model), named: false }
}

/** 보일 줄: 날마다 표는 날마다로 물었을 때만 31줄, 그 밖은 열두 줄(limit이 있으면 그만큼)까지. 달마다 적힌 표는 옛 달부터라 끝(최근 달)을 남긴다 */
function shownRows({ daily, limit, today }: TellInput, { sheet: { table }, rows, named }: Cut): Cut['rows'] {
  const isDaily = table.head[0] === '날' && table.rows.every((row) => DAY.test(cellText(row[0])))
  if (isDaily && !daily) return []
  const top = isDaily ? DAY_ROWS : ROWS
  const most = named ? top : Math.min(limit ?? top, top)
  if (rows.length <= most || !monthRows(table)) return rows.slice(0, most)
  if (!table.head.slice(1).every((name) => /^\d{4}년$/.test(name))) return rows.slice(-most)
  // 해가 칸인 표(77)는 늘 1월~12월이라 끝 줄이 최근 달이 아니다: 지난달까지 센 달들
  const recent = Array.from({ length: most }, (_, i) => `${Number(addMonths(monthOf(today), i - most).slice(5, 7))}월`)
  return recent.flatMap((name) => rows.filter((row) => typeof row !== 'string' && cellText(row[0]) === name))
}

// ── 큰 숫자 · 변화 ──────────────────────────────────────────

/** 견주는 쪽의 이름: 보는 기간이면 그 앞 기간(10월 · 지난 30일), 기간이 정해진 통계는 큰 숫자가 세는 달의 앞 달(89는 늘 작년) */
function baseName({ cmp, item, state }: TellInput): string {
  if (cmp === 'yoy' || item.period === 'year') return '작년 같은 때'
  return item.period === 'view' ? state.src.period.prevName : '앞 달'
}

/** `10월보다 ▲ 19.2%` · 비율은 `▼ 96.1%→88.8%` · 앞 값이 0이거나 %로는 안 보일 만큼 작으면 `▲ 5명` · 같으면 `10월과 같아요`. 못 견주면 null */
function changeText(name: string, { delta, num }: Ok): string | null {
  const view = deltaView(delta, num?.value) // 비율은 이번 값을 큰 숫자에서 본다(통계 탭 카드와 같음)
  if (delta === null || view === null) return null
  const pct = delta.rate ? null : pctChange(delta.pct)
  if (delta.abs !== 0 && pct !== null && pct.dir !== 'flat') return `${name}보다 ${pct.arrow} ${pct.text.slice(1)}`
  return view.dir === 'flat' ? `${name}${josa(name, '과')} 같아요` : `${name}보다 ${delta.rate ? view.text : (deltaView({ ...delta, pct: null })?.text ?? '')}`
}

/** 큰 숫자만 있는 카드(원장님이 한 분인 의원의 24 · 51)는 무엇을 센 것인지 앞에 적는다: '신환 가운데 Block 받은 비율: ' */
function numberName({ spec, when, today }: TellInput, { num, phrase, table }: Ok): string {
  if (phrase !== null || table.head.length > 0) return ''
  const name = spec.note(noteWords(when.span, today))
  return `${name}${num?.unit === '%' && !name.endsWith('비율') ? ' 비율' : ''}: `
}

/** 큰 숫자 줄과 풀이 줄. 큰 숫자가 없으면 변화는 풀이 뒤에 적되, 풀이가 이미 견주었으면 적지 않는다 */
function headLines(a: TellInput, model: Ok, cut: Cut): string[] {
  const name = baseName(a)
  const change = cut.whole ? changeText(name, model) : null
  const num = cut.whole && model.num !== null && Number.isFinite(model.num.value) ? model.num : null
  const phrase = cut.phrase ? spoken(model.phrase ?? '') : ''
  const join = (...parts: (string | null)[]) => parts.filter((part) => part !== null && part !== '').join(' · ')
  const value = num === null ? null : `${numberName(a, model)}${fmtValue(num.value, num.unit, num.digits)}`
  const lines = value === null ? [join(phrase, phrase.includes(`${name}보다`) ? null : change)] : [join(value, change), phrase]
  return lines.filter((line) => line !== '')
}

// ── 덧붙이는 글 ─────────────────────────────────────────────

/** 저장된 끝 날이 물은 기간보다 이르면 그 날까지라고 */
function lateNote({ spec, item, state, when, today }: TellInput): string[] {
  const end = lateEnd(spec, state, { span: when.span, today }) ?? (item.period === 'view' ? dayEnd(spec, state) : null)
  if (end === null || (when.months.length > 0 && end >= monthRange(when.months.at(-1)!).to)) return [] // 고른 달은 다 저장됨
  return [`${yearIf(end, end.slice(0, 4) === today.slice(0, 4))}${dayText(end)}까지 저장된 숫자예요.`]
}

/** 아직 다 지나지 않은 것이 든 답이면 그것을 적는다. 이번 달이면 정해 둔 글, 그 밖은 무엇인지(11월 · 이번 주 · 지난달 신환) */
function countingNote({ item, state, today }: TellInput, model: Ok, { table, cols }: Sheet, shown: Cut['rows']): string[] {
  const note = (what: string) => [`${what}${josa(what, '은')} 아직 세는 중이에요.`]
  const { period } = state.src
  if ((item.period === 'view' && period.partial) || (item.period === 'goalMonth' && periodTag('goalMonth', period).text === '이번 달')) return note('이번 달')
  if (!vizPartial(model.viz) && !model.tags.some((tag) => /집계 중|세는 중/.test(tag))) return []
  if (item.period === 'week' || item.period === 'w5') return note('이번 주')
  if (item.period === 'lastMonthNew') return note('지난달 신환')
  // 달마다 적힌 표의 끝 달이 세는 중이다. 그 달을 안 보였으면 적지 않는다
  const row = table.rows.at(-1)
  const col = table.head.length - 1
  const last = monthRows(table) ? (row !== undefined && shown.includes(row) ? cellText(row[0]) : '') : cols.includes(col) ? (table.head[col] ?? '') : ''
  if (!MONTH.test(last)) return []
  return note(last === `${Number(today.slice(5, 7))}월` ? '이번 달' : last)
}

/** 작년과 견주라고 했는데 글 어디에도 작년이 없으면 알린다(견준 값을 말없이 빼지 않는다) */
function yearNote({ cmp, today }: TellInput, lines: readonly string[]): string[] {
  return cmp !== 'yoy' || lines.some((line) => line.includes('작년') || line.includes(`${Number(today.slice(0, 4)) - 1}년`)) ? [] : [NO_YEAR]
}

// ── 카드 하나 ───────────────────────────────────────────────

/** 나눌 수 없는 통계: `‘환자가 머문 시간’은 원장님 한 분만 따로 셀 수 없어요. …` */
export const dimText = (item: BoardItem, why: 'rx' | 'doc') => `${topic(item.title)} ${why === 'doc' ? '원장님 한 분' : '처방 하나'}만 따로 셀 수 없어요. 그 말을 빼고 다시 물어봐 주세요.`

/** 의원 비교 표가 빈칸으로 보는 까닭 글(묶음 없음 · 목표 없음 …). 값이 있는 카드면 null */
function whyText({ item, spec, state }: TellInput, model: CardModel): string | null {
  const out = model.kind === 'ok' ? spec.cell({ item, data: state.data, model, src: state.src, picks: state.picks }) : null
  const long = whyOf({ spec, saved: 'ready', hasDays: true, out, model })?.long ?? null
  return long?.replace('처방 고르기를', '통계 탭에서 처방 고르기를') ?? null // 카드 글의 단추는 통계 탭에 있다
}

/** 숫자가 있는 카드의 글. null = 이 처방으로는 나눌 수 없다 */
function okLines(a: TellInput, model: Ok): string[] | null {
  const why = model.table.rows.length === 0 ? whyText(a, model) : null
  if (why !== null) return [why] // '처방 묶음 0개 …' 같은 풀이 대신 까닭을 적는다
  const cut = cutOf(a, model)
  if (cut === null) return null
  const head = headLines(a, model, cut)
  // 빠진 날을 알리는 문장(101)은 날마다 표라 줄을 안 보여도 적는다
  const told = cut.whole && cut.sheet.table.head[0] === '날' && model.viz?.kind === 'sentences' ? model.viz.rows.flatMap(({ text, sub }) => [text, ...(sub === null ? [] : [sub])]) : []
  const shown = shownRows(a, cut)
  const rest = shown.length === 0 ? 0 : cut.rows.length - shown.length
  const body = [
    ...head,
    ...told,
    ...cut.notes.filter((note) => !head.some((line) => line.includes(note))),
    ...shown.map((row) => (typeof row === 'string' ? nothing(row) : rowText(cut.sheet, row))),
    ...(rest > 0 ? [`나머지 ${rest}줄은 통계 탭에서 볼 수 있어요.`] : []),
  ]
  if (body.length === 0) return [whyText(a, model) ?? WHY_LONG['셀 것 없음']]
  return [...body, ...lateNote(a), ...countingNote(a, model, cut.sheet, shown), ...yearNote(a, body)]
}

/** 통계 이름 + 고른 원장님 · 처방: `신환 수 (나래봄 원장님 · 도수치료)` */
function titleLine({ item, look }: TellInput): string {
  const picked = [...(look.doc === null ? [] : [`${look.doc.name} 원장님`]), ...(look.rx === null ? [] : [look.rx.name])]
  return picked.length === 0 ? item.title : `${item.title} (${picked.join(' · ')})`
}

/** 병원 하나의 글(맨 끝에 한 번 적는 글은 tellEnd). 병원이 여럿이면 이것을 빈 줄로 잇는다 */
export function tellPart(a: TellInput): string {
  const { item, model, state, when, today } = a
  const none = noneOf(item.id, state, { span: when.span, today })
  const first = `${a.hospital.name} · ${periodLine(a)}`
  if (none === null && model.kind === 'dim') return [first, dimText(item, model.why)].join('\n')
  const body = none !== null ? [none] : model.kind === 'ok' ? okLines(a, model) : [whyText(a, model) ?? WHY_LONG['셀 것 없음']]
  return [...new Set(body === null ? [first, dimText(item, 'rx')] : [first, titleLine(a), ...body])].join('\n')
}

/** 고쳐 읽은 말: `‘신한’을 ‘신환’으로 보고 답했어요.` */
const heardText = (heard: readonly Heard[]) =>
  `${heard.map(({ from, to }) => `${from === '' ? '' : `‘${from}’${particle(from, '을/를')} `}‘${to}’${josa(to, '으로')}`).join(', ')} 보고 답했어요.`

/** 답 맨 끝에 한 번 적는 글: 날짜를 적지 않음 · 고쳐 읽은 말 */
export function tellEnd(when: When, heard: readonly Heard[]): string[] {
  return [...(when.note === 'lastMonth' ? ['날짜를 적지 않아 지난달로 답했어요.'] : []), ...(heard.length === 0 ? [] : [heardText(heard)])]
}

/** 병원 한 곳의 답 통째 */
export const tellCard = (a: TellInput & { heard: readonly Heard[] }): string => [tellPart(a), ...tellEnd(a.when, a.heard)].join('\n')
