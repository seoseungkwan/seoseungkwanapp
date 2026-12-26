import { useState } from 'react'
import { percentOf } from '@/components/charts/format'
import type { MixLite } from '@/lib/analytics/board/patients'
import { mixBar, mixDelta } from '@/lib/analytics/patientMix'
import type { MixRow } from '@/types/stats'
import type { TableModel } from '@/types/statsBoard'
import type { TownLists } from '../collect/patients'
import type { CareData, CareRow, RsvData, RsvRow } from '../models/patients'
import type { CustomMap, CustomProps } from './index'

// 환자 탭 특수 부품(spec stats-board REQ-10012 · design.md §1 Viz 'custom'). 카드 모델(models/patients.ts)이 data를 주고,
// 모양이 다르면 fallback 표를 그린다(받는 HTML도 그 표다).
// - 'c21' 연령·보험·동네: 카드 안 [전체 | 신환] + 세 목록(사람 몫, 소수 첫째 버림)
// - 'c84' 단골 등급: 등급마다 사람 수 비율 · 매출 비율 짝 막대
// stats-restore(design.md §6 · §9 · §10):
// - 'c23:rsv' 신환 · 90일초진 예약률 두 줄(이름 · 예약 수/사람 수 · 예약률)과 마감 안 한 날 글(옛 SunapSection 두 칸)
// - 'c6:care' 받은 치료별 가로 막대(막대 폭 = 가장 큰 1명당 금액에 견줌, 그 밖은 회색, 옛 PatientValueSection CareBars)
// - 'c21' 동네 목록에 [구·시] · [동](비트 칸 환자층의 towns가 있을 때만) — 줄 = 이름 | 막대 | 명 | 건 · % | 증감(옛 PatientMixSection MixRows · mixDelta)

type MixPair = { all: MixLite; new: MixLite }
type Towns = { all: TownLists; new: TownLists }
type TierRow = { label: string; people: number; peopleShare: number; amountShare: number | null }

const comma = (n: number) => n.toLocaleString('en-US')
const rate = (part: number, whole: number): number | null => (whole === 0 ? null : Math.floor((part * 1000) / whole) / 10)
// 몫 글: 버린 값(소수 첫째)을 늘 한 자리로 — '50.0%' · '14.5%'(한 목록에 '50%'와 '14.5%'가 섞이지 않게)
const pct = (value: number | null) => (value === null ? '–' : `${value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`)
const width = (value: number | null) => ({ width: `${Math.min(Math.max(value ?? 0, 0), 100)}%` })

const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isRows = (x: unknown): x is [string, number][] => Array.isArray(x) && x.every((row) => Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && isNumber(row[1]))
const isMix = (x: unknown): x is MixLite => {
  if (typeof x !== 'object' || x === null) return false
  const mix = x as Record<string, unknown>
  return isNumber(mix.people) && isRows(mix.age) && isRows(mix.insurance) && isRows(mix.town)
}
const isMixPair = (x: unknown): x is MixPair => typeof x === 'object' && x !== null && isMix((x as MixPair).all) && isMix((x as MixPair).new)
const MIX_KINDS: ReadonlySet<string> = new Set(['row', 'rest', 'noTown', 'none'])
const isMixRows = (x: unknown): x is MixRow[] =>
  Array.isArray(x) &&
  x.every((row: Partial<MixRow> | null) => row !== null && typeof row === 'object' && typeof row.label === 'string' && isNumber(row.people) && isNumber(row.visits) && MIX_KINDS.has(row.kind ?? '') && (row.previous === null || isNumber(row.previous)))
const isTownLists = (x: unknown): x is TownLists => typeof x === 'object' && x !== null && isMixRows((x as TownLists).city) && isMixRows((x as TownLists).town)
// 동네 줄 · 견줌 글(모양이 틀리면 없음 — 지금 목록으로 그린다)
function townsOf(data: unknown): { towns: Towns; note: string | null } | null {
  const { towns, note } = data as { towns?: unknown; note?: unknown }
  if (typeof towns !== 'object' || towns === null || !isTownLists((towns as Towns).all) || !isTownLists((towns as Towns).new)) return null
  return { towns: towns as Towns, note: typeof note === 'string' && note !== '' ? note : null }
}
const isRsv = (x: unknown): x is RsvData => {
  if (typeof x !== 'object' || x === null) return false
  const { rows, note } = x as { rows?: unknown; note?: unknown }
  return (
    typeof note === 'string' &&
    Array.isArray(rows) &&
    rows.every((row: Partial<RsvRow> | null) => row !== null && typeof row === 'object' && typeof row.label === 'string' && typeof row.sub === 'string' && typeof row.mid === 'string' && typeof row.value === 'string')
  )
}
const isCare = (x: unknown): x is CareData => {
  const rows = typeof x === 'object' && x !== null ? (x as { rows?: unknown }).rows : undefined
  return Array.isArray(rows) && rows.every((row: Partial<CareRow> | null) => row !== null && typeof row === 'object' && typeof row.label === 'string' && isNumber(row.value) && typeof row.text === 'string' && typeof row.rest === 'boolean')
}
const isTiers = (x: unknown): x is { rows: TierRow[] } => {
  const rows = typeof x === 'object' && x !== null ? (x as { rows?: unknown }).rows : undefined
  return (
    Array.isArray(rows) &&
    rows.every((row: Partial<TierRow> | null) => row !== null && typeof row === 'object' && typeof row.label === 'string' && isNumber(row.people) && isNumber(row.peopleShare) && (row.amountShare === null || isNumber(row.amountShare)))
  )
}

/** 모양이 다른 자료면 카드 모델의 받은 표 그대로 */
function FallbackTable({ table }: { table: TableModel }) {
  return (
    <table className="w-full text-small">
      <thead>
        <tr>
          {table.head.map((head, i) => (
            <th key={i} scope="col" className="border-b border-line px-2 py-1.5 text-left font-semibold text-ink-2">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, c) => (
              <td key={c} className="border-b border-line px-2 py-1.5 text-ink">
                {cell === null ? '–' : typeof cell === 'number' ? comma(cell) : cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const MIX_PARTS: [keyof Omit<MixLite, 'people'>, string][] = [
  ['age', '연령대'],
  ['insurance', '보험'],
  ['town', '동네'],
]

function Ranked({ name, rows, total }: { name: string; rows: readonly [string, number][]; total: number }) {
  return (
    <section className="min-w-0">
      <h4 className="mb-2 text-small font-semibold text-ink">{name}</h4>
      {rows.length === 0 ? (
        <p className="text-small text-muted">없어요</p>
      ) : (
        <ul aria-label={name} className="flex flex-col gap-1.5">
          {rows.map(([label, people]) => {
            const share = rate(people, total)
            return (
              <li key={label} className="grid grid-cols-[minmax(0,5fr)_minmax(0,4fr)_auto] items-center gap-2 text-small">
                <span className="truncate text-ink-2">{label}</span>
                <span aria-hidden="true" className="block h-2 rounded-control bg-canvas">
                  <span className="block h-2 rounded-control bg-accent" style={width(share)} />
                </span>
                <span className="text-right text-ink tabular-nums">{pct(share)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const WHO: { key: keyof MixPair; name: string }[] = [
  { key: 'all', name: '전체' },
  { key: 'new', name: '신환' },
]
type TownUnit = keyof TownLists
const UNITS: { key: TownUnit; name: string }[] = [
  { key: 'city', name: '구·시' },
  { key: 'town', name: '동' },
]
const UNIT_BUTTON = 'h-6 cursor-pointer rounded-control border px-2.5 text-caption font-medium'
const UNIT_ON = 'border-accent bg-accent-soft text-accent-strong'
const UNIT_OFF = 'border-line bg-surface text-ink-2'
// 증감 색(옛 MixDeltaText): ▲ positive · ▼ negative · 0% · 새로 · – muted. 화살표는 화면 읽기에서 빼고 뜻은 숨긴 글로
const DELTA_TONE = { up: 'text-positive', down: 'text-negative', flat: 'text-muted', none: 'text-muted' } as const
const ARROW = { up: '▲', down: '▼' } as const
// 줄 칸 폭(시안 .town): 이름 72 | 막대 | 명 50 | 건 · % 104 | 증감 44(견줄 때만)
const TOWN_COMPARED = 'grid grid-cols-[72px_minmax(0,1fr)_50px_104px_44px] not-print:max-md:grid-cols-[minmax(0,1fr)_50px_104px_44px] items-center gap-2 text-small'
const TOWN_PLAIN = 'grid grid-cols-[72px_minmax(0,1fr)_50px_104px] not-print:max-md:grid-cols-[minmax(0,1fr)_50px_104px] items-center gap-2 text-small'

function TownDelta({ row }: { row: MixRow }) {
  const delta = mixDelta(row)
  if (delta === null) return <span />
  const arrow = delta.dir === 'up' || delta.dir === 'down' ? ARROW[delta.dir] : null
  return (
    <span data-delta={delta.dir} className={`text-right font-semibold whitespace-nowrap tabular-nums ${DELTA_TONE[delta.dir]}`}>
      {arrow && <span aria-hidden="true">{arrow}</span>}
      {delta.text}
      <span className="sr-only"> {delta.srText}</span>
    </span>
  )
}

/** 21 동네(비트 칸 환자층): [구·시] · [동] 목록. 보통 줄이 아닌 줄(그 밖 N곳 · 동 없는 주소 · 주소 없음)은 회색 막대 · 증감 칸 비움 */
function TownList({ lists, total, unit, onUnit, note }: { lists: TownLists; total: number; unit: TownUnit; onUnit: (next: TownUnit) => void; note: string | null }) {
  const rows = lists[unit]
  const compared = note !== null
  return (
    <section className="min-w-0">
      <div className="mb-2 flex items-center gap-2.5">
        <h4 className="text-small font-semibold text-ink">동네</h4>
        <div role="group" aria-label="동네 단위" className="inline-flex gap-1">
          {UNITS.map(({ key, name }) => (
            <button key={key} type="button" aria-pressed={unit === key} onClick={() => onUnit(key)} className={`${UNIT_BUTTON} ${unit === key ? UNIT_ON : UNIT_OFF}`}>
              {name}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="text-small text-muted">없어요</p>
      ) : (
        <ul aria-label="동네" className="flex flex-col gap-1.5">
          {rows.map((row) => {
            const plain = row.kind === 'row'
            return (
              <li key={`${row.kind}:${row.label}`} className={compared ? TOWN_COMPARED : TOWN_PLAIN}>
                <span data-name="" className={`truncate ${plain ? 'text-ink-2' : 'text-muted'}`}>
                  {row.label}
                </span>
                <span aria-hidden="true" className="block h-2 rounded-control bg-canvas not-print:max-md:hidden">
                  <span data-bar="" className={`block h-2 rounded-control ${plain ? 'bg-accent' : 'bg-line-strong'}`} style={{ width: `${mixBar(row, rows)}%` }} />
                </span>
                <span className="text-right font-semibold whitespace-nowrap text-ink tabular-nums">{`${comma(row.people)}명`}</span>
                <span className="text-right whitespace-nowrap text-muted tabular-nums">{`${comma(row.visits)}건 · ${pct(rate(row.people, total))}`}</span>
                {compared && <TownDelta row={row} />}
              </li>
            )
          })}
        </ul>
      )}
      {note !== null && <p className="mt-2 text-caption text-muted">{note}</p>}
    </section>
  )
}

/** 21 연령·보험·동네: [전체 | 신환]을 고르면 세 목록이 그 무리로 바뀐다. 동네 줄(towns)이 있으면 동네 목록은 [구·시] · [동](처음 구·시) */
export function MixPart({ data, fallback }: CustomProps) {
  const [who, setWho] = useState<keyof MixPair>('all')
  const [unit, setUnit] = useState<TownUnit>('city')
  if (!isMixPair(data)) return <FallbackTable table={fallback} />
  const mix = data[who]
  const towns = townsOf(data)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div role="group" aria-label="환자 무리" className="inline-flex gap-1">
          {WHO.map(({ key, name }) => (
            <button
              key={key}
              type="button"
              aria-pressed={who === key}
              onClick={() => setWho(key)}
              className={`h-8 cursor-pointer rounded-control border px-3 text-small font-medium ${who === key ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-surface text-ink-2'}`}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="text-small text-muted">{`${who === 'all' ? '환자' : '신환'} ${comma(mix.people)}명`}</p>
      </div>
      {towns === null ? (
        <div className="grid grid-cols-3 not-print:max-md:grid-cols-1 gap-4">
          {MIX_PARTS.map(([part, name]) => (
            <Ranked key={part} name={name} rows={mix[part]} total={mix.people} />
          ))}
        </div>
      ) : (
        // 동네 칸이 넓다(시안 .mix3 0.8 : 0.8 : 1.6)
        <div className="grid grid-cols-[minmax(0,4fr)_minmax(0,4fr)_minmax(0,8fr)] not-print:max-md:grid-cols-1 gap-5">
          {MIX_PARTS.filter(([part]) => part !== 'town').map(([part, name]) => (
            <Ranked key={part} name={name} rows={mix[part]} total={mix.people} />
          ))}
          <TownList lists={towns.towns[who]} total={mix.people} unit={unit} onUnit={setUnit} note={towns.note} />
        </div>
      )}
    </div>
  )
}

/** 23 신환 · 90일초진 예약률: 줄마다 이름(+ 흐린 글) | 예약 수/사람 수 | 예약률, 아래 마감 안 한 날 글 */
export function RsvPart({ data, fallback }: CustomProps) {
  if (!isRsv(data)) return <FallbackTable table={fallback} />
  return (
    <div>
      <ul className="flex flex-col">
        {data.rows.map((row) => (
          <li key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-3.5 border-b border-line py-1.5 text-small last:border-b-0">
            <span className="min-w-0 text-ink-2 not-print:max-lg:col-span-3">
              {row.label} <span className="text-muted">{`· ${row.sub}`}</span>
            </span>
            <span className="text-right whitespace-nowrap text-muted tabular-nums">{row.mid}</span>
            <span className="min-w-13 text-right font-semibold whitespace-nowrap text-ink tabular-nums">{row.value}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-small text-muted">{data.note}</p>
    </div>
  )
}

/** 6 받은 치료별: 줄마다 이름 | 막대(가장 큰 1명당 금액 = 100%) | `{금액} · {n}명`. 그 밖 줄은 회색 막대 */
export function CarePart({ data, fallback }: CustomProps) {
  if (!isCare(data)) return <FallbackTable table={fallback} />
  const max = Math.max(0, ...data.rows.map((row) => row.value))
  return (
    <ul aria-label="받은 치료별" className="flex flex-col gap-1">
      {/* 묶음 이름이 같은 두 묶음이면 이름이 겹칠 수 있어 차례로 가린다 */}
      {data.rows.map((row, i) => (
        <li key={i} className="grid grid-cols-[112px_minmax(0,1fr)_auto] items-center gap-x-2.5 py-0.5 text-small">
          <span className="truncate text-ink-2">{row.label}</span>
          <span aria-hidden="true" className="block h-4.5">
            <span data-bar="" data-rest={String(row.rest)} className={`block h-full rounded-control ${row.rest ? 'bg-line-strong' : 'bg-accent'}`} style={{ width: `${percentOf(row.value, max)}%` }} />
          </span>
          <span className="text-right whitespace-nowrap text-ink tabular-nums">{row.text}</span>
        </li>
      ))}
    </ul>
  )
}

function Bar({ value, tone }: { value: number | null; tone: string }) {
  return (
    <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <span aria-hidden="true" className="block h-2 rounded-control bg-canvas">
        <span className={`block h-2 rounded-control ${tone}`} style={width(value)} />
      </span>
      <span className="text-right text-ink tabular-nums">{pct(value)}</span>
    </span>
  )
}

/** 84 단골 등급: 등급마다 사람 수 비율(회색)과 매출 비율(강조색) 막대 둘 */
export function TierPart({ data, fallback }: CustomProps) {
  if (!isTiers(data)) return <FallbackTable table={fallback} />
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-4 text-caption text-muted">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-control bg-line-strong" />
          사람 수 비율
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="size-2 rounded-control bg-accent" />
          매출 비율
        </span>
      </div>
      <ul className="flex flex-col gap-3">
        {data.rows.map((row) => (
          <li
            key={row.label}
            aria-label={`${row.label}: 사람 ${pct(row.peopleShare)} · 매출 ${pct(row.amountShare)}`}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,4fr)] items-center gap-3 text-small"
          >
            <span className="text-ink-2">{row.label}</span>
            <span className="flex flex-col gap-1">
              <Bar value={row.peopleShare} tone="bg-line-strong" />
              <Bar value={row.amountShare} tone="bg-accent" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export const CUSTOM: CustomMap = { c21: MixPart, c84: TierPart, 'c23:rsv': RsvPart, 'c6:care': CarePart }
