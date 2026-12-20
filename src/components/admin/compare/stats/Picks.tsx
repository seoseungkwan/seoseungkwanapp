'use client'

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { UNDER_HEADER } from '@/components/shell/headerSize'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { nearestMonth, type CompareMonths } from '@/lib/admin/compare/months'
import { ownFirst } from '@/lib/admin/compare/sort'
import { REGION_UNKNOWN, SIDO_LIST, type Sido } from '@/lib/admin/region'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { comparePeriod, isOldMonth, spanDates, ytdClosed, type Span } from './period'
import { pickRest, SPAN_BUTTONS, TEXT } from './texts'
import type { CompareHospital } from './types'

// 의원 비교 머리 · 고르기(지역 · 기간 · 견줄 의원) · 바로가기(spec compare-all REQ-12508, 시안 docs/mockups/compare-all .picks · .toc).
// props와 onChange만 받는다: 고른 것은 부르는 쪽이 들고(처음 값 firstPick), 새 표와 옛 세 표는 pickedHospitals로 같은 의원을 본다.
// 글자는 texts.ts, 날짜 · 기간 이름은 period.ts(통계 탭 함수), 고를 수 있는 달은 compareMonths 그대로다.
// PC 화면만이라 폰 전용 모양이 든 공통 묶음(ds의 단추 · 기간 묶음)을 쓰지 않고 시안 치수를 여기 적는다

const ALL = '전체'

/** 지역 고르기 값 = 화면 글자 그대로 */
export type RegionPick = typeof ALL | Sido | typeof REGION_UNKNOWN
/** 고른 것. off = 뺀 의원 id(지역을 바꿔도 남는다) */
export type ComparePick = { region: RegionPick; span: Span; off: ReadonlySet<string> }

/** 바로가기 넷과 그 카드 id(순위 · 통계 나란히 보기 · 월급 · 매출 카드가 이 id를 쓴다) */
export const COMPARE_SECTIONS = [
  { id: 'cmp-rank', name: TEXT.section.rank },
  { id: 'cmp-side', name: TEXT.section.side },
  { id: 'cmp-pay', name: TEXT.section.pay },
  { id: 'cmp-sales', name: TEXT.section.sales },
] as const

/** 화면을 처음 열 때: 전체 · 지난달 · 뺀 의원 없음 */
export const firstPick = (today: string): ComparePick => ({ region: ALL, span: { kind: 'month', month: addMonths(monthOf(today), -1) }, off: new Set() })

/** 그 지역 의원(내 의원 먼저 · 이름 차례) */
export const hospitalsIn = (hospitals: readonly CompareHospital[], region: RegionPick): CompareHospital[] =>
  ownFirst(region === ALL ? hospitals : hospitals.filter((one) => one.region === region))

/** 표가 견줄 의원: 그 지역에서 빼지 않은 의원 */
export const pickedHospitals = (hospitals: readonly CompareHospital[], pick: ComparePick): CompareHospital[] =>
  hospitalsIn(hospitals, pick.region).filter((one) => !pick.off.has(one.id))

// 구역 위가 이만큼 안으로 들어오면 그 바로가기에 불을 켠다(시안: 머리줄 · 띠 155px 아래 조금)
const LIT_TOP = 260

/** 지금 보는 구역의 차례: 위가 LIT_TOP 안에 든 마지막 구역, 없으면 첫 구역 */
function sectionNow(): number {
  const passed = COMPARE_SECTIONS.map(({ id }) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < LIT_TOP)
  return Math.max(0, passed.lastIndexOf(true))
}

// 테두리 상자(overflow-clip) 안 단추는 초점 고리를 안쪽으로 그린다
const INNER_RING = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
// 시안 .picks: 흰 카드, 줄 사이 14px(gap 12 + 뒤 줄 위 2)
const CARD = 'mt-4 flex flex-col gap-3 rounded-st bg-surface px-5 py-4 shadow-st-card'
const NEXT_LINE = 'pt-0.5'
const CAPTION = 'mb-1.5 text-caption text-muted'
const SELECT = `h-8 min-w-28 cursor-pointer rounded-control border border-line-strong bg-surface px-1.5 text-small ${ds.focusRing}`
// 시안 .seg: 32px 한 상자(안 단추 30px)
const SEGMENT = 'inline-flex shrink-0 overflow-clip rounded-control border border-line-strong bg-surface'
const SEGMENT_BUTTON = `h-7.5 cursor-pointer whitespace-nowrap border-l border-line-strong px-3 text-small first:border-l-0 disabled:cursor-not-allowed disabled:opacity-40 ${INNER_RING}`
const SEGMENT_ON = `${SEGMENT_BUTTON} bg-accent-soft font-semibold text-accent-strong`
const SEGMENT_OFF = `${SEGMENT_BUTTON} font-medium text-ink-2 transition not-disabled:hover:bg-canvas`
// 시안 .stepbox: ◀ [연도] [월] ▶, 사이 1px line. 고르기 안쪽은 왼 10 · 오 6px 대신 좌우 8px(간격 단계, 칸 너비는 같다)
const STEP_BOX = 'inline-flex h-8 shrink-0 items-stretch overflow-clip rounded-control border border-line-strong bg-surface'
const STEP_BUTTON = `flex w-8 cursor-pointer items-center justify-center text-ink-2 transition not-disabled:hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40 ${INNER_RING}`
const STEP_SELECT = `h-full cursor-pointer border-l border-line bg-surface px-2 text-small font-semibold ${INNER_RING}`
// 시안 .who label: 32px, 왼쪽 10px(안쪽 8 + 체크 앞 2)
const HOSPITAL = 'inline-flex h-8 cursor-pointer items-center gap-2 whitespace-nowrap rounded-control border border-line-strong bg-surface pr-3 pl-2 text-small hover:bg-canvas'
const HOSPITAL_ON = `${HOSPITAL} font-medium text-ink`
const HOSPITAL_OFF = `${HOSPITAL} text-muted`
const CHECK = `ml-0.5 size-3.75 cursor-pointer accent-accent ${ds.focusRing}`
const MINE_CHIP = 'inline-flex h-4.5 shrink-0 items-center whitespace-nowrap rounded-control bg-accent-soft px-1.5 text-caption font-medium text-accent-strong'
const TEXT_BUTTON = `h-7 cursor-pointer whitespace-nowrap rounded-control px-2 text-small font-medium text-accent-strong transition hover:bg-accent-soft ${ds.focusRing}`
// 시안 .toc: 앱 머리 묶음(117px — shell/headerSize UNDER_HEADER) 아래 붙는 회색 띠. 앱 머리 묶음이 z 10이라 그 아래 9다.
// 높이 53px(위아래 8 + 링크 36 + 아래 선 1) — StatsTable 이름 줄이 그 아래 붙는다. 본문 안쪽 감싸개에 좌우 여백이 없어(ui-mockb AC-17202.1) 옆으로 넓히지 않는다
const TOC = `sticky ${UNDER_HEADER} z-9 mt-3 flex gap-1 border-b border-st-line bg-st-canvas py-2`
const TOC_LINK = `inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-body font-semibold no-underline transition ${INNER_RING}`
const TOC_IDLE = `${TOC_LINK} text-st-ink-2 hover:bg-st-line`
const TOC_CURRENT = `${TOC_LINK} ${ds.tone.on}`

type Props = ComparePick & {
  /** 한국 날짜 'YYYY-MM-DD' */
  today: string
  /** 고를 수 있는 달(compareMonths) */
  months: CompareMonths
  /** 승인된 의원 모두(지역을 거르기 전) */
  hospitals: readonly CompareHospital[]
  onChange(next: ComparePick): void
  /** 관리자 안쪽 메뉴 자리(h1 아래) */
  nav?: ReactNode
}

export function Picks({ region, span, off, today, months, hospitals, onChange, nav }: Props) {
  const here = hospitalsIn(hospitals, region)
  const picked = here.filter((one) => !off.has(one.id)).length
  const regions: readonly RegionPick[] = hospitals.some((one) => one.region === REGION_UNKNOWN) ? [ALL, ...SIDO_LIST, REGION_UNKNOWN] : [ALL, ...SIDO_LIST]

  const change = (next: Partial<ComparePick>) => onChange({ region, span, off, ...next })
  const pickMonth = (month: string) => change({ span: { kind: 'month', month } })
  // 다른 기간에서 '한 달'은 지난달로. 이미 눌린 단추를 다시 누르면 그대로 둔다(고른 달이 지워지지 않게)
  const pickSpan = (kind: Span['kind']) => {
    if (kind === span.kind) return
    if (kind === 'month') pickMonth(months.last)
    else change({ span: { kind } })
  }
  const setOff = (ids: readonly string[], out: boolean) => {
    const next = new Set(off)
    for (const id of ids) {
      if (out) next.add(id)
      else next.delete(id)
    }
    change({ off: next })
  }
  const all = picked === here.length

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-3">
        <PageHeadline
          eyebrow={
            <>
              <Icon name="userCheck" size={14} className="shrink-0" />
              관리자
            </>
          }
        >
          의원 비교
        </PageHeadline>
        {nav}
      </div>
      <p className="mt-4 max-w-190 text-body text-ink-2">{TEXT.intro}</p>

      <div className={CARD}>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div>
            <p className={CAPTION}>{TEXT.pick.region}</p>
            <select aria-label={TEXT.pick.region} value={region} onChange={(event) => change({ region: event.target.value as RegionPick })} className={SELECT}>
              {regions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className={CAPTION}>{TEXT.pick.period}</p>
            <div className="flex flex-wrap gap-2">
              <div role="group" aria-label={TEXT.pick.periodGroup} className={SEGMENT}>
                {SPAN_BUTTONS.map(({ kind, text }) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={kind === span.kind}
                    disabled={kind === 'ytd' && ytdClosed(today)}
                    onClick={() => pickSpan(kind)}
                    className={kind === span.kind ? SEGMENT_ON : SEGMENT_OFF}
                  >
                    {text}
                  </button>
                ))}
              </div>
              {span.kind === 'month' && <MonthStep month={span.month} months={months} onPick={pickMonth} />}
            </div>
          </div>
        </div>

        {here.length > 0 && (
          <div className={NEXT_LINE}>
            <p className={CAPTION}>{TEXT.pick.hospitals}</p>
            <div role="group" aria-label={TEXT.pick.hospitals} className="flex flex-wrap items-center gap-2">
              {here.map((one) => (
                <label key={one.id} className={off.has(one.id) ? HOSPITAL_OFF : HOSPITAL_ON}>
                  <input type="checkbox" checked={!off.has(one.id)} onChange={(event) => setOff([one.id], !event.target.checked)} className={CHECK} />
                  {one.name}{' '}
                  {one.own ? <span className={MINE_CHIP}>{TEXT.chip.mine}</span> : <span className="text-caption font-normal text-muted">{one.region}</span>}
                </label>
              ))}
              {here.length > 1 && (
                <button type="button" onClick={() => setOff(here.map((one) => one.id), all)} className={TEXT_BUTTON}>
                  {all ? TEXT.pick.dropAll : TEXT.pick.pickAll}
                </button>
              )}
            </div>
          </div>
        )}

        <p className={`${NEXT_LINE} text-small text-st-ink-2`}>
          <b className="font-semibold text-st-ink">{comparePeriod(span, today).name}</b>
          {pickRest({ dates: spanDates(span, today), region, total: here.length, picked, old: isOldMonth(span, today) })}
        </p>
      </div>

      <SectionLinks />
    </div>
  )
}

// ◀ [연도] [월] ▶
function MonthStep({ month, months, onPick }: { month: string; months: CompareMonths; onPick(month: string): void }) {
  const year = Number(month.slice(0, 4))
  const monthNumber = Number(month.slice(5, 7))
  const yearMonths = months.years.find((entry) => entry.year === year)?.months ?? []
  return (
    <div role="group" aria-label={TEXT.pick.monthGroup} className={STEP_BOX}>
      <button type="button" aria-label={TEXT.pick.prevMonth} disabled={month <= months.first} onClick={() => onPick(addMonths(month, -1))} className={STEP_BUTTON}>
        <Icon name="chev" size={16} className="rotate-90" />
      </button>
      <select aria-label="연도" value={String(year)} onChange={(event) => onPick(nearestMonth(months.years, Number(event.target.value), monthNumber))} className={STEP_SELECT}>
        {months.years.map((entry) => (
          <option key={entry.year} value={String(entry.year)}>
            {`${entry.year}년`}
          </option>
        ))}
      </select>
      <select aria-label="월" value={String(monthNumber)} onChange={(event) => onPick(`${month.slice(0, 4)}-${event.target.value.padStart(2, '0')}`)} className={STEP_SELECT}>
        {yearMonths.map((value) => (
          <option key={value} value={String(value)}>
            {`${value}월`}
          </option>
        ))}
      </select>
      <button type="button" aria-label={TEXT.pick.nextMonth} disabled={month >= months.last} onClick={() => onPick(addMonths(month, 1))} className={`${STEP_BUTTON} border-l border-line`}>
        <Icon name="chev" size={16} className="-rotate-90" />
      </button>
    </div>
  )
}

// 바로가기 띠. 누르거나 스크롤해 지금 보는 구역에 불(aria-current)을 켠다
function SectionLinks() {
  const [current, setCurrent] = useState(0)

  useEffect(() => {
    const follow = () => setCurrent(sectionNow())
    window.addEventListener('scroll', follow, { passive: true })
    return () => window.removeEventListener('scroll', follow)
  }, [])

  const jump = (event: MouseEvent<HTMLAnchorElement>, index: number) => {
    event.preventDefault()
    setCurrent(index)
    document.getElementById(COMPARE_SECTIONS[index]!.id)?.scrollIntoView({ block: 'start' })
  }

  return (
    <nav aria-label="의원 비교 바로가기" className={TOC}>
      {COMPARE_SECTIONS.map((section, index) => (
        <a
          key={section.id}
          href={`#${section.id}`}
          aria-current={index === current ? 'true' : undefined}
          onClick={(event) => jump(event, index)}
          className={index === current ? TOC_CURRENT : TOC_IDLE}
        >
          {section.name}
        </a>
      ))}
    </nav>
  )
}
