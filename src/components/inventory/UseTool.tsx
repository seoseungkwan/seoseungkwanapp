'use client'

import { useEffect, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { FormattedMetricCard } from '@/components/preview/FormattedMetricCard'
import { ds } from '@/components/ui/classes'
import { addDays, weekdayOf } from '@/lib/analytics/dates'
import {
  BIT_READ_DAYS,
  formatQty,
  isLinked,
  lastUp,
  linkCounts,
  periodCards,
  periodCols,
  periodTable,
  readSpan,
  type BitSpan,
  type BitUse,
  type PeriodRow,
  type PeriodUnit,
} from '@/lib/inventory/bitUse'
import { sortItems } from '@/lib/inventory/order'
import { loadInventory } from '@/lib/storage/inventory'
import type { InvCategory, InvItem } from '@/types/inventory'
import { linkedCodes, UNKNOWN } from './bitCells'
import { useRxSource, type RxSource } from './rxSource'

// 재고 [소모량] 도구 (spec inv-bit-out REQ-17705 AC-17705.1~.7, design.md §5-2 · §6, 시안 docs/mockups/inv-bit-out/new-use-day · week · month).
// 처음에 물품(loadInventory, 처음 분류 넣기 없이)과 올라온 날(inventory_bit_days(오늘 − 399일, 오늘))을 함께 읽어 마지막 올라온 날을 찾고,
// 단위 · 기간이 바뀔 때마다 보이는 칸 + 바로 앞 같은 길이 기간(readSpan)의 비트 처방을 읽는다. 셈은 lib/inventory/bitUse(순수)다.
// 단위는 주소 ?u=(InventoryScreen이 들고 onUnit으로 바꾼다), 앞 · 뒤 기간(back)은 이 부품이 들고 단위가 바뀌면 최근 기간으로 돌아간다.
// 이어진 물품 없음 · 올라온 날 없음 · 못 읽음은 정해 둔 안내 글 하나만. 데스크 · 다른 의원 보기(읽기만)도 같은 함수로 읽는다(RLS가 정함)

export type { PeriodUnit }

const UNITS: readonly { id: PeriodUnit; label: string; word: string }[] = [
  { id: 'day', label: '일별', word: '일' },
  { id: 'week', label: '주별', word: '주' },
  { id: 'month', label: '월별', word: '월' },
]

/** 주소의 ?u= 값들. 하나가 아니거나 모르는 값이면 일별 */
export function unitFrom(values: readonly string[]): PeriodUnit {
  if (values.length !== 1) return 'day'
  return UNITS.find((unit) => unit.id === values[0])?.id ?? 'day'
}

export const unitHref = (unit: PeriodUnit) => `/inventory?tool=use&u=${unit}`

type Texts = {
  noLink: string
  noDays: string
  /** 머리 설명 */
  how: string
  until(day: string): string
  prevMissing: string
  topNone: string
  linked: string
  /** 모르는 칸의 뜻 */
  missing: string
  tail(word: string): string
}
const TEXT: Record<RxSource['emr'], Texts> = {
  bit: {
    noLink: '비트 코드가 이어진 물품이 없어요. [목록] → [비트 코드에서 고르기]로 물품에 비트 코드를 이어 주세요.',
    noDays: '비트 처방 총투여량이 아직 안 올라왔어요. 비트 PC의 도우미가 새 판(0.28.0)으로 바뀐 뒤 저절로 올리기가 돌면 보여요.',
    how: '비트 처방 총투여량(1회 양 × 횟수 × 일수)으로 센 양이에요. 원외처방은 빼요. 비트 코드가 이어진 물품만 나와요.',
    until: (day) => `비트 처방은 ${day}까지 올라왔어요.`,
    prevMissing: '앞 기간 자료가 아직 다 안 올라왔어요',
    topNone: '이 기간에 비트 처방이 없어요',
    linked: '비트 코드가 이어진 물품',
    missing: '? = 그 칸에 비트 처방이 아직 다 안 올라온 날이 있어요.',
    tail: (word) =>
      `파란 숫자 = 그 물품을 가장 많이 쓴 ${word}. 비트 처방 단위(병 · 장 등)가 물품 단위와 같을 때 맞는 숫자예요. 물품에 비트 코드를 이으려면 [목록] → [비트 코드에서 고르기].`,
  },
  // 이 PC에 불러 둔 의사랑 자료(spec uis-helper AC-18115.5)
  uis: {
    noLink: '의사랑 코드가 이어진 물품이 없어요. [목록] → [의사랑 코드에서 고르기]로 물품에 의사랑 코드를 이어 주세요.',
    noDays: '이 PC에 불러온 처방량이 없어요. 대시보드의 [자료 불러오기]를 눌러 주세요.',
    how: '이 PC에 불러온 의사랑 총투여량으로 센, 처방으로 나간 양이에요. 의사랑 코드가 이어진 물품만 나와요.',
    until: (day) => `이 PC에 불러온 처방량은 ${day}까지예요.`,
    prevMissing: '앞 기간에 양을 모르는 날이 있어요',
    topNone: '이 기간에 센 양이 없어요',
    linked: '의사랑 코드가 이어진 물품',
    missing: `${UNKNOWN} = 그 칸에 양을 모르는 날이 있어요. 대시보드에서 그 기간을 불러오면 채워져요. 합계의 ‘이상’은 아는 날만 더한 값이에요.`,
    tail: (word) =>
      `파란 숫자 = 그 물품을 가장 많이 쓴 ${word}. 의사랑 처방 단위(병 · 장 등)가 물품 단위와 같을 때 맞는 숫자예요. 물품에 의사랑 코드를 이으려면 [목록] → [의사랑 코드에서 고르기].`,
  },
}
const FAILED = '소모량을 읽지 못했어요. 새로고침해 주세요.'
const READING = '재고를 읽는 중이에요.'
const DASH = '\u2013'
const WEEKDAY = ['', '월', '화', '수', '목', '금', '토', '일'] // weekdayOf: 1=월 … 7=일

type Start =
  | { kind: 'loading' }
  | { kind: 'message'; text: string }
  | { kind: 'ready'; items: InvItem[]; categories: InvCategory[]; up: string; rest: number }
type Held = { key: string; value: BitUse | 'failed' }

const monthNo = (ymd: string) => Number(ymd.slice(5, 7))
const dayNo = (ymd: string) => Number(ymd.slice(8, 10))
const slash = (ymd: string) => `${monthNo(ymd)}/${dayNo(ymd)}`

/** 기간 글: 일 · 주 '11월 7일 ~ 20일'(달이 다르면 '10월 24일 ~ 11월 6일'), 월 '6월 ~ 11월'(해가 다르면 '2025년 12월 ~ 2026년 5월') */
function periodText(unit: PeriodUnit, cols: readonly BitSpan[]): string {
  const from = cols[0]!.from
  const to = cols[cols.length - 1]!.to
  if (unit === 'month') {
    if (from.slice(0, 4) === to.slice(0, 4)) return `${monthNo(from)}월 ~ ${monthNo(to)}월`
    return `${from.slice(0, 4)}년 ${monthNo(from)}월 ~ ${to.slice(0, 4)}년 ${monthNo(to)}월`
  }
  const end = from.slice(0, 7) === to.slice(0, 7) ? `${dayNo(to)}일` : `${monthNo(to)}월 ${dayNo(to)}일`
  return `${monthNo(from)}월 ${dayNo(from)}일 ~ ${end}`
}

/** 칸 머리: 큰 줄 · 작은 줄 · 일요일(흐린 글) */
function colHead(unit: PeriodUnit, col: BitSpan, last: boolean): { label: string; sub: string; off: boolean } {
  if (unit === 'day') return { label: slash(col.from), sub: WEEKDAY[weekdayOf(col.from)]!, off: weekdayOf(col.from) === 7 }
  if (unit === 'week') return { label: `${slash(col.from)}~`, sub: last ? '이번 주' : `${slash(col.to)}까지`, off: false }
  return { label: `${monthNo(col.from)}월`, sub: last ? `${dayNo(col.to)}일까지` : '', off: false }
}

// ── 머리 ─────────────────────────────────────────────────

const STEP = `${ds.button.secondary} w-8 px-0!`
const NUM_HEAD = ds.table.th.replace('text-left', 'text-right')
const OFF_HEAD = NUM_HEAD.replace('text-ink-2', 'text-muted')

function Head({
  how,
  unit,
  period,
  canNext,
  onUnit,
  onBack,
}: {
  how: string
  unit: PeriodUnit
  period: string
  canNext: boolean
  onUnit: (unit: PeriodUnit) => void
  onBack: (step: 1 | -1) => void
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div>
        <h2 className="text-subtitle font-semibold text-ink">소모량</h2>
        <p className="mt-0.5 max-w-168 text-small text-muted">{how}</p>
      </div>
      <div className="flex items-center gap-3 not-print:max-md:flex-wrap">
        <div role="group" aria-label="묶는 단위" className={ds.seg.track}>
          {UNITS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={id === unit} className={`${ds.seg.item} ${id === unit ? ds.seg.on : ds.seg.off}`} onClick={() => onUnit(id)}>
              {label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="기간" className="flex items-center gap-1">
          <button type="button" aria-label="앞 기간" className={STEP} onClick={() => onBack(1)}>
            <Icon name="chev" className="rotate-90" />
          </button>
          <output aria-live="polite" className="min-w-44 text-center text-subtitle font-semibold whitespace-nowrap text-ink tabular-nums">
            {period}
          </output>
          <button type="button" aria-label="뒤 기간" disabled={!canNext} className={STEP} onClick={() => onBack(-1)}>
            <Icon name="chev" className="-rotate-90" />
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 카드 셋 ──────────────────────────────────────────────

function Cards({ text, rows, prevMissing, period, linked, rest }: { text: Texts; rows: PeriodRow<InvItem>[]; prevMissing: boolean; period: string; linked: number; rest: number }) {
  const { top, rise } = periodCards({ rows, prevMissing })
  const riseCard =
    rise === 'missing'
      ? { value: DASH, unit: undefined, sub: text.prevMissing }
      : rise === null
        ? { value: DASH, unit: undefined, sub: '앞 기간보다 는 물품이 없어요' }
        : { value: `+${formatQty(rise.diff)}`, unit: rise.item.unit, sub: `${rise.item.name} · 앞 기간 ${formatQty(rise.prev)}${rise.item.unit}` }
  return (
    <ul className="mt-4 grid max-w-210 list-none grid-cols-3 not-print:max-md:grid-cols-1 gap-3">
      <li className="min-w-0">
        <FormattedMetricCard
          featured
          label="가장 많이 쓴 것"
          value={top === null ? DASH : formatQty(top.total)}
          unit={top?.item.unit}
          sub={top === null ? text.topNone : `${top.item.name} · ${period}`}
          className="h-full"
        />
      </li>
      <li className="min-w-0">
        <FormattedMetricCard label="앞 기간보다 가장 는 것" value={riseCard.value} unit={riseCard.unit} sub={riseCard.sub} className="h-full" />
      </li>
      <li className="min-w-0">
        <FormattedMetricCard
          label={text.linked}
          value={`${linked}`}
          unit="개"
          sub={rest === 0 ? '모든 물품이 이어졌어요' : `나머지 ${rest}개는 세기로만 알 수 있어요`}
          className="h-full"
        />
      </li>
    </ul>
  )
}

// ── 표 ───────────────────────────────────────────────────

const TD_ZERO = ds.table.tdNum.replace('text-ink', 'text-muted')
const TD_MAX = ds.table.tdNum.replace('text-ink', 'text-accent font-semibold')
const TD_TOTAL = `${ds.table.tdNum} font-semibold`

function ValueCell({ value, max, blank }: { value: number | null; max: number; blank: string }) {
  if (value === null) return <td className={TD_ZERO}>{blank}</td>
  if (value === 0) return <td className={TD_ZERO}>{DASH}</td>
  return <td className={max > 0 && value === max ? TD_MAX : ds.table.tdNum}>{formatQty(value)}</td>
}

/** 합계 칸. 모르는 칸이 낀 의사랑 줄은 아는 날만 더한 값이라 'N 이상'(더한 것이 없으면 모름) */
function totalText({ total, values }: PeriodRow<InvItem>, uis: boolean): string {
  if (uis && values.includes(null)) return total === 0 ? UNKNOWN : `${formatQty(total)} 이상`
  return total === 0 ? DASH : formatQty(total)
}

function UseTable({
  uis,
  unit,
  cols,
  back,
  rows,
  categories,
}: {
  uis: boolean
  unit: PeriodUnit
  cols: readonly BitSpan[]
  back: number
  rows: PeriodRow<InvItem>[]
  categories: InvCategory[]
}) {
  const groups = [...categories]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((category) => ({ category, rows: rows.filter((row) => row.item.categoryId === category.id) }))
    .filter((group) => group.rows.length > 0)
  return (
    <div className="mt-5 overflow-clip rounded-tile border border-line bg-surface">
      <div className={ds.table.wrap}>
        <table className={ds.table.table}>
          <thead>
            <tr>
              <th scope="col" className={ds.table.th}>
                물품 이름
              </th>
              {cols.map((col, index) => {
                const head = colHead(unit, col, back === 0 && index === cols.length - 1)
                return (
                  <th key={col.from} scope="col" className={head.off ? OFF_HEAD : NUM_HEAD}>
                    <span className="block leading-4">{head.label}</span>
                    {head.sub !== '' && <span className="block text-caption leading-4 font-normal text-muted">{head.sub}</span>}
                  </th>
                )
              })}
              <th scope="col" className={NUM_HEAD}>
                합계
              </th>
            </tr>
          </thead>
          {groups.map((group, index) => (
            <tbody key={group.category.id}>
              <tr>
                <th scope="rowgroup" colSpan={cols.length + 2} className={`px-6 text-left text-small font-semibold text-ink ${index === 0 ? 'h-8' : 'h-11 pt-3'}`}>
                  {group.category.name}
                  <span className="ml-2 font-medium text-muted">{`${group.rows.length}개`}</span>
                </th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.item.id} className={ds.table.row}>
                  <td className={`${ds.table.td} font-medium whitespace-nowrap`}>
                    <span>{row.item.name}</span>
                    <span className="ml-1 text-caption text-muted">{row.item.unit}</span>
                  </td>
                  {row.values.map((value, i) => (
                    <ValueCell key={cols[i]!.from} value={value} max={row.max} blank={uis ? UNKNOWN : '?'} />
                  ))}
                  <td className={TD_TOTAL}>{totalText(row, uis)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  )
}

// ── 도구 ─────────────────────────────────────────────────

/** 물품 + 올라온 날 → 시작 모양(안내 글 또는 마지막 올라온 날) */
async function readStart(today: string, source: RxSource): Promise<Exclude<Start, { kind: 'loading' }>> {
  if (source.off !== null) return { kind: 'message', text: source.off }
  try {
    const [inventory, days] = await Promise.all([loadInventory({ seed: false }), source.days({ from: addDays(today, -(BIT_READ_DAYS - 1)), to: today })])
    if (inventory === 'failed') return { kind: 'message', text: FAILED }
    const items = sortItems(inventory.items, inventory.categories).filter(isLinked)
    if (items.length === 0) return { kind: 'message', text: TEXT[source.emr].noLink }
    if (days === 'failed') return { kind: 'message', text: FAILED }
    const up = lastUp(days)
    if (up === null) return { kind: 'message', text: TEXT[source.emr].noDays }
    return { kind: 'ready', items, categories: inventory.categories, up, rest: linkCounts(inventory.items).rest }
  } catch {
    return { kind: 'message', text: FAILED }
  }
}

function Message({ text }: { text: string }) {
  return (
    <div>
      <h2 className="text-subtitle font-semibold text-ink">소모량</h2>
      <p className="mt-2 text-small text-muted">{text}</p>
    </div>
  )
}

export function UseTool({ today, unit, onUnit }: { today: string; unit: PeriodUnit; onUnit: (unit: PeriodUnit) => void }) {
  const [start, setStart] = useState<Start>({ kind: 'loading' })
  // 앞 기간 수는 그 단위에서만 — 단위가 바뀌면 최근 기간(0)으로
  const [backOf, setBackOf] = useState<{ unit: PeriodUnit; n: number }>({ unit, n: 0 })
  const back = backOf.unit === unit ? backOf.n : 0
  const [held, setHeld] = useState<Held | null>(null)
  const source = useRxSource()

  useEffect(() => {
    let live = true
    setStart({ kind: 'loading' })
    void readStart(today, source).then((next) => {
      if (live) setStart(next)
    })
    return () => {
      live = false
    }
  }, [today, source])

  const up = start.kind === 'ready' ? start.up : null
  const cols = up === null ? null : periodCols(unit, up, back)
  const span = cols === null ? null : readSpan(cols)
  const key = span === null ? '' : `${span.from}|${span.to}`

  useEffect(() => {
    if (span === null || start.kind !== 'ready') return
    let live = true
    source.use(span, linkedCodes(start.items)).then(
      (value) => {
        if (live) setHeld({ key, value })
      },
      () => {
        if (live) setHeld({ key, value: 'failed' })
      },
    )
    return () => {
      live = false
    }
    // span은 key에서 나온 값이라 key만 본다. 물품(start)은 source가 바뀌면 다시 읽고, 그동안 key가 비었다가 다시 온다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (start.kind === 'loading') return <p className="text-small text-muted">{READING}</p>
  if (start.kind === 'message') return <Message text={start.text} />
  if (held !== null && held.key === key && held.value === 'failed') return <Message text={FAILED} />

  const period = periodText(unit, cols!)
  const ready = held !== null && held.key === key && held.value !== 'failed' ? held.value : null
  const table = ready === null ? null : periodTable(start.items, ready, cols!)
  const word = UNITS.find((u) => u.id === unit)!.word
  const text = TEXT[source.emr]
  const uis = source.emr === 'uis'
  // 의사랑은 자료가 있는 날에도 한 물품만 모를 수 있다
  const unknown = table !== null && (table.missing.some(Boolean) || table.rows.some((row) => row.values.includes(null)))
  const prevUnknown = table !== null && (table.prevMissing || table.rows.some((row) => row.prev === null))

  return (
    <div>
      <Head how={text.how} unit={unit} period={period} canNext={back > 0} onUnit={onUnit} onBack={(step) => setBackOf({ unit, n: Math.max(0, back + step) })} />
      <p className="mt-2 text-small text-muted">{text.until(`${monthNo(start.up)}월 ${dayNo(start.up)}일`)}</p>
      {table === null ? (
        <p className="mt-6 text-small text-muted">{READING}</p>
      ) : (
        <>
          <Cards text={text} rows={table.rows} prevMissing={prevUnknown} period={period} linked={start.items.length} rest={start.rest} />
          <UseTable uis={uis} unit={unit} cols={cols!} back={back} rows={table.rows} categories={start.categories} />
          {unknown && <p className="mt-3 text-small text-muted">{text.missing}</p>}
          <p className={`${unknown ? 'mt-1' : 'mt-3'} text-small text-muted`}>{text.tail(word)}</p>
        </>
      )}
    </div>
  )
}
