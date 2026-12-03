'use client'

import { useId, useMemo, useState, type ReactNode } from 'react'
import { formatCount, percentOf } from '@/components/charts/format'
import { useReadOnly, WriteOnly } from '@/components/shell/viewing'
import { groupKey } from '@/components/stats/treatmentView'
import { codeKey, type RxLine } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { DoctorLine, DoctorLines, DoctorRxBase, DoctorRxView, Per, RxInterval, Split } from '@/types/stats'
import {
  averageText,
  BarList,
  BarRow,
  catOf,
  CodeList,
  countText,
  heatLevels,
  HeatTable,
  Lead,
  LineName,
  perOneText,
  permille,
  qtyText,
  rateText,
  spread,
  tenths,
  type Bar,
  type HeatRow,
  type Ratio,
} from './DoctorBars'
import { DoctorLineEditor } from './DoctorLineEditor'
import { BitNoteSection, bitState, type BitSectionsShown } from './PatientMixSection'
import { EmptyNote, Note, Section } from './parts'
import type { DoctorLineKind, DoctorLinesView } from './useDoctorLines'

// 원장님별 진료 (spec room-rx REQ-9905, design.md '화면', 시안 docs/mockups/room-rx/index.html 7판, stats-tabs AC-9103.7).
// 원장님별 탭 카드 안 '원장님별 환자·매출' · '원장님별 예약·전환' 다음 칸. 위 고르기 상자(견줄 원장님 · 나눠 보기) 아래 다섯 부분(h4):
// 함께 받은 치료 · 기준 묶음 환자 F/U · 신환 재방문 · 처방별 비교 · 총투여량. 숫자는 Worker가 센 그대로 글자로만 바꾼다.
// 묶음 열쇠(groupKey) → 이름은 지금 묶음으로 붙이고(이름 없는 열쇠는 숨김), 줄 번호 → 줄 이름은 이 보기를 센 줄(asked)로 붙인다

const TITLE = '원장님별 진료'
const DESC = '원장님마다 함께 받은 치료 · F/U · 신환 재방문 · 처방 비교 · 총투여량'
const FOOT = "원장님은 접수할 때 정한 진료의예요('원장님별 환자·매출' 칸과 같아요). 묶음은 '묶음별 추세'의 묶음을 함께 써요. 묶음을 고친 뒤에는 다시 불러와야 맞게 나와요."
const NO_GROUPS_TITLE = '처방 묶음이 없어요'
const NO_GROUPS = "'묶음별 추세'의 [묶음 고치기]에서 묶음을 만들고 다시 불러오면 보여요."
const ONE = '원장님이 한 분이라 나누어 볼 것이 없어요.'
const PICK_ONE = '견줄 원장님을 한 분 이상 골라 주세요.'
const PERIOD_NOTE = '기간은 위 보는 기간을 따라요. [직접 날짜]로 날짜를 골라 정할 수도 있어요.'
const WEEK_NOTE = ' 요일별은 그 날짜의 요일로 나눠 셉니다.'
const MONTH_NOTE = ' 월별은 그 날짜가 든 달로 나눠 셉니다. 기간 첫 달·끝 달은 기간 안 날만이에요.'
const FIRST = 5 // 처음 눌린 원장님 수
const FAINT_BELOW = 10 // 분모가 이보다 작으면 흐리다
const DIFF_SHOWN = 10 // 차이가 큰 곳: 1.0%p 이상(천분율 10)
const SUMMARY_MAX = 3
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']

// 앱 단추 묶음·글자 단추 모양(휴대폰 전용 크기 없이, 웹앱은 PC 화면만)
const SEG_GROUP = 'inline-flex shrink-0 overflow-clip rounded-control border border-line-strong bg-surface'
const SEG_BUTTON =
  'h-7.5 cursor-pointer border-l border-line-strong px-3 text-small whitespace-nowrap first:border-l-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const TEXT_BUTTON = `inline-flex cursor-pointer items-center rounded-control text-small font-medium whitespace-nowrap text-accent no-underline underline-offset-3 transition hover:underline ${ds.focusRing}`
const SELECT = `h-8 min-w-32 cursor-pointer rounded-control border border-line-strong bg-surface px-1.5 text-small text-ink transition hover:border-muted ${ds.focusRing}`
const TOOLS = 'mt-3 grid gap-2 rounded-control bg-canvas px-4 py-3'
const TOOL_ROW = 'flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small text-st-muted'
const TOOL_LABEL = 'min-w-21 font-semibold text-st-ink-2'
const CHIP_BASE = `inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-control border px-3 text-small whitespace-nowrap transition ${ds.focusRing}`
const CHIP_ON = `${CHIP_BASE} border-line-strong bg-surface text-ink-2 hover:bg-canvas`
const CHIP_OFF = `${CHIP_BASE} border-dashed border-line-strong bg-transparent text-st-muted hover:bg-surface`
const CONTROL = 'flex flex-wrap items-center gap-x-3 gap-y-2 text-small text-st-muted'
const H5 = 'mt-4 text-small font-semibold text-st-ink'
const AVERAGE = 'mt-2 text-small text-st-ink-2'

type Ready = Extract<DoctorRxView, { kind: 'ready' }>
type By = 'sum' | 'week' | 'month'
type Fu = 'visit' | 'base'
type Win = 7 | 14 | 30

type Props = {
  view: BitSectionsShown
  groups: readonly StatsRxGroup[] // 지금 묶음(sortOrder 차례) — 열쇠 → 이름
  catalog: readonly RxLine[] // 처방 코드·이름(rxCatalog) — 덧글·찾기 목록
  lines: DoctorLinesView // 만든 줄(useDoctorLines)
  asked?: DoctorLines | null // 이 보기를 센 줄(줄 번호 → 이름). 없으면 lines.asked
  rxId: string // '처방' 칸 자리(묶음 고치기 링크, onEditGroups가 없을 때)
  // 주면 [묶음 고치기]가 이것을 부르는 글자 단추다(통계 화면: 처방 탭 '묶음별 추세'를 고르고 처방 카드 제목에 초점, AC-9103.7). 없으면 #rxId 링크
  onEditGroups?(): void
  className?: string
}

export function DoctorRxSection({ view, groups, catalog, lines, asked, rxId, onEditGroups, className }: Props) {
  const readOnly = useReadOnly()
  const state = bitState(view)
  if (state.kind === 'note') return <BitNoteSection title={TITLE} note={state.note} className={className} />
  if (state.kind === 'waiting') {
    return (
      <Section title={TITLE} desc={DESC} className={className}>
        {null}
      </Section>
    )
  }
  // 보는 의원(읽기만)에는 쓰기 자리를 그리지 않는다('묶음별 추세' 카드와 같은 규칙, spec stats-snapshot AC-4204.7)
  const action = readOnly ? undefined : onEditGroups ? (
    <button type="button" className={TEXT_BUTTON} onClick={() => onEditGroups()}>
      묶음 고치기
    </button>
  ) : (
    <a href={`#${rxId}`} className={TEXT_BUTTON}>
      묶음 고치기
    </a>
  )
  const rx = state.doctorRx
  return (
    <Section title={TITLE} desc={DESC} action={action} className={className}>
      {rx === undefined ? (
        <EmptyNote title={NO_GROUPS_TITLE}>{NO_GROUPS}</EmptyNote>
      ) : rx.kind === 'one' ? (
        <p className="mt-3 text-body text-ink-2">{ONE}</p>
      ) : (
        <ReadyBody view={rx} groups={groups} catalog={catalog} lines={lines} asked={asked ?? lines.asked} />
      )}
    </Section>
  )
}

// ── 이름 붙이기 ──
// 처방 있는 묶음의 groupKey → 이름(sortOrder 차례, 같은 열쇠는 앞 묶음). '몇 번까지 받나'(DropoffSection)와 같은 규칙
function namesOf(groups: readonly StatsRxGroup[]): Map<string, string> {
  const names = new Map<string, string>()
  for (const group of [...groups].sort((a, b) => a.sortOrder - b.sortOrder)) {
    if (group.codes.length === 0) continue
    const key = groupKey(group.codes, group)
    if (!names.has(key)) names.set(key, group.name)
  }
  return names
}

// 줄 덧글: 코드 하나면 그 처방 이름(목록에 없으면 없음), 여럿이면 '묶음 · 코드·코드'
function lineSub(line: DoctorLine, rxNames: ReadonlyMap<string, string>): string | null {
  if (line.codes.length === 1) return rxNames.get(codeKey(line.codes[0]!)) ?? null
  return `묶음 · ${line.codes.join('·')}`
}

// ── 나눠 보기 칸 ──
type Bucket = { label: string; pick<T>(split: Split<T>): T | undefined }

function bucketsOf(view: Ready, by: By): Bucket[] {
  if (by === 'sum') return [{ label: '', pick: (split) => split.sum }]
  if (by === 'week') {
    return WEEKDAYS.flatMap((label, j) => ((view.visits.week[j] ?? []).some((n) => n > 0) ? [{ label, pick: <T,>(split: Split<T>) => split.week[j] }] : []))
  }
  const keys = view.visits.month.map((month) => month.key)
  const years = new Set(keys.map((key) => key.slice(0, 4)))
  return keys.map((key) => ({
    label: years.size > 1 ? `${Number(key.slice(0, 4))}년 ${Number(key.slice(5, 7))}월` : `${Number(key.slice(5, 7))}월`,
    pick: <T,>(split: Split<T>) => split.month.find((month) => month.key === key)?.value,
  }))
}

const at = (per: Per | undefined, doctor: number) => per?.[doctor] ?? 0

// 비율 줄 하나: 칸(기간 합계·요일·달)과 원장님마다 a/b, 값 글의 건수 부분
type RateLine = {
  id: string
  label: string
  sub?: string | null
  ratio(bucket: Bucket, doctor: number): Ratio
  count?(ratio: Ratio): string // 없으면 '{a}건'
}

const countOf = (line: RateLine, ratio: Ratio) => (line.count ? line.count(ratio) : countText(ratio.a))

// 비율 그림: 기간 합계면 막대(폭 = 그 줄 비율 %, 끝 = 100%, bar-scale AC-5701.1), 요일별·월별이면 줄마다 색 칸 표
function RateFigure({ lines, ctx }: { lines: readonly RateLine[]; ctx: Ctx }) {
  if (ctx.by !== 'sum') return <>{lines.map((line) => <RateHeat key={line.id} line={line} ctx={ctx} />)}</>
  const [sum] = ctx.buckets
  const rows = lines.map((line) => ({ line, ratios: ctx.shown.map((doctor) => line.ratio(sum!, doctor)) }))
  return (
    <BarList>
      {rows.map(({ line, ratios }) => (
        <BarRow
          key={line.id}
          head={<LineName label={line.label} sub={line.sub} />}
          bars={rateBars(line, ratios, ctx)}
          diff={spread(ratios.map(permille))}
        />
      ))}
    </BarList>
  )
}

// 원장님 막대: 폭 = 그 줄 비율 %(천분율 ÷ 10 = 값 글과 같은 수, 0~100에서 자름). 그림·줄 안 가장 큰 값으로 나누지 않아
// 같은 %는 어느 그림·묶음 줄·코드 줄에서든 같은 길이다(bar-scale AC-5701.1·AC-5701.2). 분모 0이면 폭 0
function rateBars(line: RateLine, ratios: readonly Ratio[], ctx: Ctx): Bar[] {
  return ratios.map((ratio, i) => {
    const doctor = ctx.shown[i]!
    const p = permille(ratio)
    return {
      who: ctx.doctors[doctor]!,
      tone: catOf(doctor),
      width: percentOf(p ?? 0, 1000),
      value: (
        <>
          <Lead>{rateText(p)}</Lead> · {countOf(line, ratio)}
        </>
      ),
      faint: ratio.b < FAINT_BELOW,
    }
  })
}

function RateHeat({ line, ctx }: { line: RateLine; ctx: Ctx }) {
  const table = ctx.shown.map((doctor) => ctx.buckets.map((bucket) => line.ratio(bucket, doctor)))
  const level = heatLevels(table.flat().map(permille))
  const rows: HeatRow[] = table.map((ratios, i) => ({
    who: ctx.doctors[ctx.shown[i]!]!,
    cells: ratios.map((ratio) => ({ main: rateText(permille(ratio)), sub: countOf(line, ratio), level: level(permille(ratio)) })),
  }))
  return <HeatTable label={line.label} sub={line.sub} columns={ctx.buckets.map((bucket) => bucket.label)} rows={rows} />
}

// 부분 틀: h4(제목만) + 옆 글 + 오른쪽 고르기, 위 얇은 선
function Part({ title, side, control, children }: { title: string; side?: string; control?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="mt-6 min-w-0 border-t border-st-line pt-5">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h4 id={id} className="text-st-15 leading-6 font-semibold text-st-ink">
            {title}
          </h4>
          {side && <span className="text-small text-st-muted">{side}</span>}
        </div>
        {control}
      </div>
      {children}
    </section>
  )
}

// 단추 묶음(aria-pressed)
function Segment<T extends string | number>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange(next: T): void }) {
  return (
    <div role="group" aria-label={label} className={SEG_GROUP}>
      {options.map(([key, text]) => (
        <button
          key={String(key)}
          type="button"
          aria-pressed={key === value}
          className={`${SEG_BUTTON} ${key === value ? ds.segment.on : ds.segment.off}`}
          onClick={() => onChange(key)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

// 그리는 데 함께 쓰는 값
type Ctx = {
  view: Ready
  doctors: readonly string[]
  shown: readonly number[] // 눌린 원장님 차례(보기 차례)
  by: By
  buckets: readonly Bucket[]
  suffix: string // 아래 글 끝(요일별·월별 안내)
}

const BY_OPTIONS: readonly (readonly [By, string])[] = [
  ['sum', '기간 합계'],
  ['week', '요일별'],
  ['month', '월별'],
]
const WIN_OPTIONS: readonly (readonly [Win, string])[] = [
  [7, '7일 안'],
  [14, '14일 안'],
  [30, '30일 안'],
]

function ReadyBody({
  view,
  groups,
  catalog,
  lines,
  asked,
}: {
  view: Ready
  groups: readonly StatsRxGroup[]
  catalog: readonly RxLine[]
  lines: DoctorLinesView
  asked: DoctorLines
}) {
  const { doctors } = view
  const names = useMemo(() => namesOf(groups), [groups])
  const rxNames = useMemo(() => new Map(catalog.map((line) => [codeKey(line.code), line.name])), [catalog])
  const [by, setBy] = useState<By>('sum')
  // 견줄 원장님: 원장님 목록이 바뀌면 처음 값(앞 다섯 분)
  const doctorsKey = doctors.join('\n')
  const [picked, setPicked] = useState<{ key: string; on: readonly number[] } | null>(null)
  const firstOn = useMemo(() => doctors.slice(0, FIRST).map((_, i) => i), [doctors])
  const on = picked !== null && picked.key === doctorsKey ? picked.on : firstOn
  const toggle = (doctor: number) => {
    const next = on.includes(doctor) ? on.filter((i) => i !== doctor) : [...on, doctor].sort((a, b) => a - b)
    setPicked({ key: doctorsKey, on: next })
  }
  const all = () => setPicked({ key: doctorsKey, on: doctors.map((_, i) => i) })

  const buckets = useMemo(() => bucketsOf(view, by), [view, by])
  const ctx: Ctx = { view, doctors, shown: on, by, buckets, suffix: by === 'week' ? WEEK_NOTE : by === 'month' ? MONTH_NOTE : '' }

  return (
    <>
      <div className={TOOLS}>
        <div role="group" aria-label="견줄 원장님" className={TOOL_ROW}>
          <span className={TOOL_LABEL}>견줄 원장님</span>
          {doctors.map((name, i) => {
            const pressed = on.includes(i)
            return (
              <button key={`${i}-${name}`} type="button" aria-pressed={pressed} className={pressed ? CHIP_ON : CHIP_OFF} onClick={() => toggle(i)}>
                <span data-swatch="" aria-hidden="true" className={`inline-block size-2.5 rounded-control ${catOf(i)} ${pressed ? '' : 'opacity-25'}`} />
                {name} <span className="text-st-muted">{countText(at(view.visits.sum, i))}</span>
              </button>
            )
          })}
          {doctors.length > 1 && (
            <button type="button" className={TEXT_BUTTON} onClick={all}>
              모두
            </button>
          )}
        </div>
        {doctors.length > FIRST && (
          <p className="ml-24 text-caption text-st-muted">{`원장님이 ${doctors.length}분이라 진료 건 많은 ${FIRST}분을 먼저 보여요. 눌러서 더하거나 뺄 수 있어요.`}</p>
        )}
        <div className={TOOL_ROW}>
          <span className={TOOL_LABEL}>나눠 보기</span>
          <Segment<By> label="나눠 보기" options={BY_OPTIONS} value={by} onChange={setBy} />
          <span>{PERIOD_NOTE}</span>
        </div>
      </div>
      {on.length === 0 ? (
        <p className="mt-3 text-body text-ink-2">{PICK_ONE}</p>
      ) : (
        <>
          <BaseParts ctx={ctx} names={names} />
          <FreshPart ctx={ctx} lines={lines} asked={asked.fresh} rxNames={rxNames} catalog={catalog} />
          <ComparePart ctx={ctx} names={names} rxNames={rxNames} />
          <DosePart ctx={ctx} lines={lines} asked={asked.dose} rxNames={rxNames} catalog={catalog} />
        </>
      )}
      <p className="mt-4 text-small text-muted">{FOOT}</p>
    </>
  )
}

// ── 첫째·둘째 부분: 기준 묶음 ──
function BaseParts({ ctx, names }: { ctx: Ctx; names: ReadonlyMap<string, string> }) {
  const bases = ctx.view.bases.filter((base) => names.has(base.key))
  const [chosen, setChosen] = useState<string | null>(null)
  const fallback = bases.find((base) => names.get(base.key)!.includes('주사')) ?? bases[0]
  const base = bases.find((b) => b.key === chosen) ?? fallback
  if (base === undefined) return <EmptyNote title={NO_GROUPS_TITLE}>{NO_GROUPS}</EmptyNote>
  const baseName = names.get(base.key)!
  const control = (
    <label className={CONTROL}>
      기준 묶음
      <select value={base.key} className={SELECT} onChange={(e) => setChosen(e.target.value)}>
        {bases.map((b) => (
          <option key={b.key} value={b.key}>
            {names.get(b.key)}
          </option>
        ))}
      </select>
    </label>
  )
  const title = `${baseName} 받은 날 함께 받은 치료`
  if (base.base.sum.every((n) => n <= 0)) {
    return (
      <Part title={title} control={control}>
        <p className="mt-3 text-body text-ink-2">{`이 기간에 ${baseName} 받은 날이 없어요.`}</p>
      </Part>
    )
  }
  return (
    <>
      <MixPart ctx={ctx} names={names} base={base} baseName={baseName} title={title} control={control} />
      <FuPart key={base.key} ctx={ctx} base={base} baseName={baseName} />
    </>
  )
}

function MixPart({
  ctx,
  names,
  base,
  baseName,
  title,
  control,
}: {
  ctx: Ctx
  names: ReadonlyMap<string, string>
  base: DoctorRxBase
  baseName: string
  title: string
  control: ReactNode
}) {
  const others = base.with.flatMap((key, i) => {
    const name = names.get(key)
    return name === undefined ? [] : [{ key, name, counts: base.withCounts[i] }]
  })
  const lines: RateLine[] = [
    ...others.map(
      ({ key, name, counts }): RateLine => ({
        id: key,
        label: `+ ${name}`,
        ratio: (bucket, doctor) => ({ a: at(counts && bucket.pick(counts), doctor), b: at(bucket.pick(base.base), doctor) }),
      }),
    ),
    {
      id: '\u0000only',
      label: `${baseName}만`,
      ratio: (bucket, doctor) => ({ a: at(bucket.pick(base.only), doctor), b: at(bucket.pick(base.base), doctor) }),
    },
  ]
  const note = `${baseName} 받은 날, 같은 날 함께 받은 묶음의 비율이에요. 한 날에 둘 이상 받으면 칸마다 세서, 더하면 100%가 넘을 수 있어요. '${baseName}만'은 그날 ${others.map((other) => other.name).join('·')} 없이 받은 날이에요.`
  return (
    <Part title={title} control={control}>
      <RateFigure lines={lines} ctx={ctx} />
      <Note>
        {note}
        {ctx.suffix}
      </Note>
    </Part>
  )
}

const INTERVAL_LINES: readonly (readonly [keyof RxInterval | 'miss', string])[] = [
  ['d7', '7일 안'],
  ['d14', '14일 안'],
  ['d30', '30일 안'],
  ['miss', '30일 안에 안 옴'],
]
const TIMES_LABELS = ['1회 환자', '2회 환자', '3회 환자', '4회 이상 환자']

function FuPart({ ctx, base, baseName }: { ctx: Ctx; base: DoctorRxBase; baseName: string }) {
  const [fu, setFu] = useState<Fu>('visit')
  const unit = fu === 'visit' ? '방문' : baseName
  const interval = base.interval[fu]
  const times = base.times[fu]
  const counted = ctx.shown.some((doctor) => at(interval.sum.counted, doctor) > 0)
  const intervalLines: RateLine[] = INTERVAL_LINES.map(([field, label]) => ({
    id: field,
    label,
    ratio: (bucket, doctor) => {
      const cell = bucket.pick(interval)
      const all = at(cell?.counted, doctor)
      return { a: field === 'miss' ? all - at(cell?.d30, doctor) : at(cell?.[field], doctor), b: all }
    },
  }))
  const timesLines: RateLine[] = TIMES_LABELS.map((label, i) => ({
    id: label,
    label,
    ratio: (_bucket, doctor) => ({ a: at(times.times[i], doctor), b: at(times.patients, doctor) }),
    count: ({ a }) => countText(a, '명'),
  }))
  const average = (pick: (doctor: number) => string) => ctx.shown.map((doctor) => [doctor, pick(doctor)] as const)
  const how = fu === 'visit' ? '방문 기준은 무슨 진료로든 다시 온 날을 셉니다.' : `${baseName} 기준은 ${baseName} 다시 받은 날만 셉니다.`
  const note = `${how} 간격은 ${baseName} 받은 다음 날부터 세고, 30일이 다 지나지 않은 날은 아직 셀 수 없어 빼요. 평균 F/U 주기는 30일 안에 다시 온 경우만이에요. 몇 번 왔나는 고른 기간 안 횟수이고, 원장님은 그 환자가 기간 안 처음 ${baseName} 받은 날의 원장님이에요. 10건이 안 되는 칸은 흐리게 보여요.`
  const control = (
    <span className={CONTROL}>
      세는 것
      <Segment<Fu>
        label="무엇으로 셀까"
        options={[
          ['visit', '방문 기준'],
          ['base', `${baseName} 기준`],
        ]}
        value={fu}
        onChange={setFu}
      />
    </span>
  )
  return (
    <Part title={`${baseName} 환자 F/U`} control={control}>
      <h5 className={H5}>
        다시 온 간격 <span className="font-normal text-st-muted">{`· ${baseName} 받은 뒤 다음 ${unit}까지`}</span>
      </h5>
      {counted ? (
        <>
          <RateFigure lines={intervalLines} ctx={ctx} />
          {ctx.by === 'sum' && (
            <AverageLine label="평균 F/U 주기:" items={average((doctor) => averageText(at(interval.sum.days, doctor), at(interval.sum.d30, doctor), '일'))} ctx={ctx} />
          )}
        </>
      ) : (
        <p className="mt-2 text-body text-ink-2">30일이 다 지난 날이 없어 아직 셀 수 없어요. 더 앞 기간을 고르면 보여요.</p>
      )}
      <h5 className={H5}>
        몇 번 왔나 <span className="font-normal text-st-muted">{`· 기간 안 ${unit} 횟수, ${baseName} 받은 환자`}</span>
      </h5>
      {ctx.by === 'sum' ? (
        <>
          <RateFigure lines={timesLines} ctx={ctx} />
          <AverageLine label="평균 횟수:" items={average((doctor) => averageText(at(times.sum, doctor), at(times.patients, doctor), '회'))} ctx={ctx} />
        </>
      ) : (
        <Note>몇 번 왔나는 기간 합계로만 봐요(한 환자가 여러 요일·달에 걸쳐 와서).</Note>
      )}
      <Note>
        {note}
        {ctx.suffix}
      </Note>
    </Part>
  )
}

function AverageLine({ label, items, ctx }: { label: string; items: readonly (readonly [number, string])[]; ctx: Ctx }) {
  return (
    <p className={AVERAGE}>
      {label}{' '}
      {items.map(([doctor, text], i) => (
        <span key={doctor}>
          {i > 0 && ' · '}
          {ctx.doctors[doctor]} <b className="font-semibold text-st-ink">{text}</b>
        </span>
      ))}
    </p>
  )
}

// ── 셋째 부분: 신환 재방문 ──
function FreshPart({
  ctx,
  lines,
  asked,
  rxNames,
  catalog,
}: {
  ctx: Ctx
  lines: DoctorLinesView
  asked: readonly DoctorLine[]
  rxNames: ReadonlyMap<string, string>
  catalog: readonly RxLine[]
}) {
  const [win, setWin] = useState<Win>(30)
  const rows = ctx.view.fresh.flatMap((row): RateLine[] => {
    const line = row.line === null ? null : asked[row.line]
    if (line === undefined) return []
    const window = row[`d${win}`]
    return [
      {
        id: row.line === null ? '\u0000all' : `${row.line}`,
        label: line === null ? '모든 신환' : `${line.name} 받은 신환`,
        sub: line === null ? null : lineSub(line, rxNames),
        ratio: (bucket, doctor) => ({ a: at(bucket.pick(window.within), doctor), b: at(bucket.pick(window.cohort), doctor) }),
        count: ({ a, b }) => `${formatCount(a)}/${formatCount(b)}명`,
      },
    ]
  })
  const note = `신환은 우리 병원에 처음 온 환자이고, 원장님은 그 첫날의 원장님이에요. 코드 하나인 줄은 첫날 그 코드를 받은 신환, 묶은 줄은 첫날 그 코드 중 하나라도 받은 신환이에요. '모든 신환'과 견주면 그 처방 뒤에 덜 오는지 보여요. 다시 온 것은 무슨 진료로든 다시 접수한 날이에요. 온 뒤 ${win}일이 다 지난 신환만 세요(12/36명 = 다시 온 신환/센 신환). 만든 줄은 이 병원 계정에 저장돼 다음에도 그대로예요.`
  const control = (
    <span className={CONTROL}>
      날수
      <Segment<Win> label="며칠 안" options={WIN_OPTIONS} value={win} onChange={setWin} />
    </span>
  )
  return (
    <Part title="신환 재방문" side="처음 온 환자가 온 다음 날부터 그 날수 안에 다시 온 비율" control={control}>
      <WriteOnly>
        <Editor kind="fresh" lines={lines} catalog={catalog} />
      </WriteOnly>
      <RateFigure lines={rows} ctx={ctx} />
      <Note>
        {note}
        {ctx.suffix}
      </Note>
    </Part>
  )
}

function Editor({ kind, lines, catalog }: { kind: DoctorLineKind; lines: DoctorLinesView; catalog: readonly RxLine[] }) {
  const error = lines.error !== null && (lines.error.kind === null || lines.error.kind === kind) ? lines.error.code : null
  return (
    <DoctorLineEditor
      kind={kind}
      lines={kind === 'fresh' ? lines.fresh : lines.dose}
      catalog={catalog}
      ready={lines.state === 'ready'}
      error={error}
      onAdd={lines.add}
      onRemove={lines.remove}
      onReread={lines.reread}
    />
  )
}

// ── 넷째 부분: 처방별 비교 ──
function ComparePart({ ctx, names, rxNames }: { ctx: Ctx; names: ReadonlyMap<string, string>; rxNames: ReadonlyMap<string, string> }) {
  const [opened, setOpened] = useState<ReadonlySet<string> | null>(null) // null = 처음(첫 줄만 펼침)
  const { view } = ctx
  const groups = view.compare.flatMap((group) => {
    const name = names.get(group.key)
    return name === undefined ? [] : [{ group, name }]
  })
  const lines: RateLine[] = groups.map(({ group, name }) => ({
    id: group.key,
    label: name,
    ratio: (bucket, doctor) => ({ a: at(bucket.pick(group.counts), doctor), b: at(bucket.pick(view.visits), doctor) }),
  }))
  const note = '진료 건 = 그 원장님이 본 환자·날이에요.'
  if (ctx.by !== 'sum') {
    return (
      <Part title="처방별 비교" side="진료 100건 중 몇 건">
        <RateFigure lines={lines} ctx={ctx} />
        <Note>
          {`${note} 처방 코드별은 기간 합계에서 묶음을 펼쳐 봐요.`}
          {ctx.suffix}
        </Note>
      </Part>
    )
  }
  const [sum] = ctx.buckets
  const rows = lines
    .map((line, order) => {
      const ratios = ctx.shown.map((doctor) => line.ratio(sum!, doctor))
      return { line, order, group: groups[order]!.group, ratios, diff: spread(ratios.map(permille)) }
    })
    .sort((a, b) => (b.diff ?? -1) - (a.diff ?? -1) || a.order - b.order)
  const open = opened ?? new Set(rows.slice(0, 1).map((row) => row.line.id))
  const flip = (key: string) => {
    const next = new Set(open)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setOpened(next)
  }
  const top = rows.filter((row) => row.diff !== null && row.diff >= DIFF_SHOWN).slice(0, SUMMARY_MAX)
  return (
    <Part title="처방별 비교" side="진료 100건 중 몇 건 · 차이 큰 차례">
      {top.length > 0 && (
        <div aria-label="차이가 큰 곳" className="mt-3 grid gap-1 rounded-control bg-canvas px-4 py-3 text-small text-st-ink-2">
          {top.map((row) => (
            <SummaryLine key={row.line.id} name={row.line.label} ratios={row.ratios} diff={row.diff!} ctx={ctx} />
          ))}
        </div>
      )}
      <BarList>
        {rows.map(({ line, group, ratios, diff }) => {
          const isOpen = open.has(line.id)
          const codes = [...group.codes].map((code, i) => ({ code, i, total: code.counts.reduce((s, n) => s + n, 0) })).sort((a, b) => b.total - a.total || a.i - b.i)
          return (
            <BarRow
              key={line.id}
              head={
                <button type="button" aria-expanded={isOpen} className={`flex min-w-0 cursor-pointer items-start gap-1.5 rounded-control text-left ${ds.focusRing}`} onClick={() => flip(line.id)}>
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className={`mt-1 shrink-0 text-st-muted ${isOpen ? 'rotate-90' : ''}`}>
                    <path d="M4.5 3l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                  <LineName label={line.label} sub={`처방 ${group.codes.length}개`} />
                </button>
              }
              bars={rateBars(line, ratios, ctx)}
              diff={diff}
            >
              {isOpen && (
                <CodeList>
                  {codes.map(({ code }) => {
                    const codeLine: RateLine = { id: code.code, label: code.code, ratio: (bucket, doctor) => ({ a: at(code.counts, doctor), b: at(bucket.pick(view.visits), doctor) }) }
                    const codeRatios = ctx.shown.map((doctor) => codeLine.ratio(sum!, doctor)) // 코드 줄도 묶음 줄과 같은 끝 100%(bar-scale AC-5701.2)
                    return (
                      <BarRow
                        key={code.code}
                        kind="code"
                        head={<LineName label={code.code} sub={rxNames.get(codeKey(code.code)) ?? null} code />}
                        bars={rateBars(codeLine, codeRatios, ctx)}
                        diff={spread(codeRatios.map(permille))}
                      />
                    )
                  })}
                </CodeList>
              )}
            </BarRow>
          )
        })}
      </BarList>
      <Note>{`${note} 묶음 줄을 누르면 그 안 처방 코드별로 펼쳐져요.`}</Note>
    </Part>
  )
}

// '{묶음} — 가장 많은 {이름} {x.x}%, 가장 적은 {이름} {x.x}% ({d.d}%p 차이)'. 같은 값이면 앞 원장님
function SummaryLine({ name, ratios, diff, ctx }: { name: string; ratios: readonly Ratio[]; diff: number; ctx: Ctx }) {
  const shown = ratios.flatMap((ratio, i) => {
    const p = permille(ratio)
    return p === null ? [] : [{ p, doctor: ctx.shown[i]! }]
  })
  const high = shown.reduce((a, b) => (b.p > a.p ? b : a))
  const low = shown.reduce((a, b) => (b.p < a.p ? b : a))
  return (
    <p>
      <b className="font-semibold text-st-ink">{name}</b>
      {` — 가장 많은 ${ctx.doctors[high.doctor]} ${rateText(high.p)}, 가장 적은 ${ctx.doctors[low.doctor]} ${rateText(low.p)} (${tenths(diff)}%p 차이)`}
    </p>
  )
}

// ── 다섯째 부분: 총투여량 ──
function DosePart({
  ctx,
  lines,
  asked,
  rxNames,
  catalog,
}: {
  ctx: Ctx
  lines: DoctorLinesView
  asked: readonly DoctorLine[]
  rxNames: ReadonlyMap<string, string>
  catalog: readonly RxLine[]
}) {
  const rows = ctx.view.dose.flatMap((row) => {
    const line = asked[row.line]
    return line === undefined ? [] : [{ row, line }]
  })
  const note =
    '만든 줄은 이 병원 계정에 저장돼 다음에도 그대로예요. 묶은 줄은 그 코드들의 양을 그대로 더하니 단위가 같은 처방끼리 묶어 주세요. 줄끼리는 더하지 않고, 막대는 줄마다 가장 큰 원장님을 끝으로 그려요.'
  let body: ReactNode = null
  if (rows.length > 0 && !ctx.view.hasDose) {
    body = (
      <>
        <p className="mt-3 text-body text-ink-2">
          <b className="font-semibold text-ink">도우미를 올리면 총투여량이 보여요</b>
        </p>
        <Note>지금 도우미는 처방 양을 보내지 않아요. 비트 PC 연결 화면에서 업데이트할 수 있어요.</Note>
      </>
    )
  } else if (rows.length > 0 && ctx.by !== 'sum') {
    body = rows.map(({ row, line }, i) => {
      const table = ctx.shown.map((doctor) => ctx.buckets.map((bucket) => ({ q: bucket.pick(row.q)?.[doctor] ?? null, n: at(bucket.pick(row.n), doctor) })))
      const level = heatLevels(table.flat().map((cell) => cell.q))
      const heat: HeatRow[] = table.map((cells, j) => ({
        who: ctx.doctors[ctx.shown[j]!]!,
        cells: cells.map((cell) => ({ main: qtyText(cell.q), sub: countText(cell.n), level: level(cell.q) })),
      }))
      return <HeatTable key={i} label={line.name} sub={lineSub(line, rxNames)} columns={ctx.buckets.map((bucket) => bucket.label)} rows={heat} />
    })
  } else if (rows.length > 0) {
    body = (
      <BarList>
        {rows.map(({ row, line }, i) => {
          const cells = ctx.shown.map((doctor) => ({ doctor, q: row.q.sum[doctor] ?? null, n: at(row.n.sum, doctor) }))
          const max = Math.max(0, ...cells.map((cell) => cell.q ?? 0))
          const bars: Bar[] = cells.map(({ doctor, q, n }) => ({
            who: ctx.doctors[doctor]!,
            tone: catOf(doctor),
            width: percentOf(q ?? 0, max),
            value: (
              <>
                <Lead>{qtyText(q)}</Lead> · {countText(n)} · 1건당 {perOneText(q, n)}
              </>
            ),
          }))
          return <BarRow key={i} head={<LineName label={line.name} sub={lineSub(line, rxNames)} />} bars={bars} diff="none" />
        })}
      </BarList>
    )
  }
  return (
    <Part title="총투여량" side="고른 처방 · 투여량 × 일수의 합">
      <WriteOnly>
        <Editor kind="dose" lines={lines} catalog={catalog} />
      </WriteOnly>
      {body}
      <Note>
        {note}
        {ctx.suffix}
      </Note>
    </Part>
  )
}
