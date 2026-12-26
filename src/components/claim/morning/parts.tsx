'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { DateRange } from '@/types/dates'
import type { ClaimVisitView } from '@/types/precheck'
import { ClaimError } from '../ClaimError'
import { dayLabel, type DateRow } from '../dateList'
import type { LoadingStep } from '../DateStep'
import { useSplitKeys } from '../memo/useSplitKeys'
import { FixDetail } from '../rows/FixDetail'
import { FixRows } from '../rows/FixRows'
import { fixVisits, spanText } from './plan'

// 저절로 점검의 세 화면(specs/claim-morning, 시안 docs/mockups/claim-morning): 끝남(고칠 환자만) · 하는 중 · 못 함.
// 불러오기 · 점검 · 저장은 청구 화면(ClaimScreen)이 하고 여기는 받은 것만 그린다. 환자 글자는 rows/의 줄이 그린다

const card = `${ds.panel} flex flex-col gap-3.5 px-6 py-5`
/** 카드 아래에 선으로 나눈 자리: 켜고 끄는 줄 */
const Foot = ({ children }: { children: ReactNode }) => (children ? <div className="border-t border-line pt-3.5">{children}</div> : null)
const ROUND = { borderRadius: '50%' } as const
/** 한 번에 보일 환자 수(점검 결과 표와 같다) */
const PAGE = 8

/** 상자 하나(시안 .tile): 이름 · 뜻 · 큰 수. main = 가장 먼저 볼 것 */
function Tile({ label, note, count, main = false }: { label: string; note: string; count: number | '—'; main?: boolean }) {
  return (
    <li className={`flex items-center justify-between gap-3 rounded-control border bg-field px-3.75 py-3.25 ${main ? 'border-accent-rim' : 'border-transparent'}`}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={`text-body font-medium ${main ? 'text-accent' : 'text-ink'}`}>{label}</span>
        <span className="text-small text-muted">{note}</span>
      </span>
      <b className="whitespace-nowrap text-heading-m font-semibold text-ink tabular-nums">{count}</b>
    </li>
  )
}

/** 메모 확인의 '입력할 사람'(이미 넣은 사람을 뺀 수)과 넣은 수. 셀 수 없으면 null */
export type MemoCount = { left: number; done: number } | null
const memoNote = (memo: MemoCount) =>
  memo === null ? '메모 확인에서 볼 수 있어요' : memo.done > 0 ? `${memo.done}명은 넣었어요` : memo.left > 0 ? '아직 넣은 사람은 없어요' : '넣을 사람이 없어요'

export function DoneView({
  visits,
  titles,
  hidden,
  period,
  checkedAt,
  enabledRules,
  memo,
  next,
  foot,
  busy,
  onAll,
  onAgain,
  onOpenMemo,
}: {
  visits: readonly ClaimVisitView[]
  /** 규칙 번호 → 제목 */
  titles: ReadonlyMap<string, string>
  /** 안 보기로 한 규칙 */
  hidden: readonly string[]
  period: DateRange
  checkedAt: string
  enabledRules: number
  memo: MemoCount
  /** [다음: 메모 확인] */
  next: ReactNode
  /** 켜고 끄는 줄 */
  foot?: ReactNode
  /** 다시 점검하는 중 */
  busy: boolean
  /** [전체 결과 보기] */
  onAll(): void
  /** 비트에서 다시 읽어 점검 */
  onAgain(): void
  onOpenMemo(visitKey: string): void
}) {
  const { fix, rest, clean } = useMemo(() => fixVisits(visits, hidden), [visits, hidden])
  return (
    <>
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-small text-ink-2">
            {`${spanText(period)} · 환자 ${visits.length}명 · ${checkedAt}에 점검함 · 켜진 규칙 ${enabledRules}개`}
          </p>
          <div className="flex items-center gap-2">
            <button type="button" className={ds.button.secondary} onClick={onAll}>
              전체 결과 보기
            </button>
            {next}
          </div>
        </div>
        <ul aria-label="점검한 수" className="m-0 grid list-none grid-cols-3 not-print:max-md:grid-cols-1 gap-3 p-0">
          <Tile label="고칠 환자" note={fix.length ? '비트에서 고칠 것이 있어요' : '고칠 것이 없어요'} count={fix.length} main={fix.length > 0} />
          <Tile label="메모 넣을 사람" note={memoNote(memo)} count={memo?.left ?? '—'} />
          <Tile label="이상 없음" note={rest ? `알림만 있는 ${rest}명은 뺐어요` : '걸린 규칙이 없어요'} count={clean} />
        </ul>
        <Foot>{foot}</Foot>
      </div>
      {fix.length > 0 ? <FixList list={fix} titles={titles} rest={rest} busy={busy} onAll={onAll} onAgain={onAgain} onOpenMemo={onOpenMemo} /> : <CleanCard period={period} count={visits.length} rest={rest} onAll={onAll} />}
    </>
  )
}

function FixList({ list, titles, rest, busy, onAll, onAgain, onOpenMemo }: Pick<Parameters<typeof DoneView>[0], 'titles' | 'busy' | 'onAll' | 'onAgain' | 'onOpenMemo'> & { list: ReturnType<typeof fixVisits>['fix']; rest: number }) {
  const [selected, setSelected] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const shown = list.slice(0, limit)
  const current = shown.find(({ visit }) => visit.key === selected) ?? shown[0]
  const table = useRef<HTMLTableElement>(null)
  const follow = useRef(false)
  // ↑↓로 옮기고, 보이는 끝을 넘으면 더 보인다(점검 결과 표와 같다). 알림 창 · 메뉴가 열려 있으면 키를 그쪽에 둔다
  useSplitKeys({
    enabled: true,
    onMove: (step) => {
      const at = list.findIndex(({ visit }) => visit.key === current.visit.key) + step
      const next = list[at]
      if (!next) return
      if (at >= limit) setLimit(limit + PAGE)
      follow.current = true
      setSelected(next.visit.key)
    },
    own: '[role="menu"], [role="dialog"]',
    held: () => document.querySelector('[aria-modal="true"], [role="menu"]') !== null,
  })
  const currentKey = current.visit.key
  useEffect(() => {
    if (!follow.current) return
    follow.current = false
    table.current?.querySelector('button[aria-pressed="true"]')?.closest('tr')?.scrollIntoView?.({ block: 'nearest' })
  }, [currentKey])
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className={`${ds.panel} flex flex-col gap-2`}>
        <div className={ds.panelHead}>
          <h2 className={ds.panelTitle}>
            고칠 환자 <span className="text-small font-normal text-muted">{list.length}명</span>
          </h2>
          <div className="flex items-center gap-3">
            <span className="text-small text-muted">비트에서 고친 뒤 누르면 목록에서 빠져요</span>
            <button type="button" className={ds.button.secondarySmall} disabled={busy} onClick={onAgain}>
              다시 점검
            </button>
          </div>
        </div>
        <div className={ds.table.wrap}>
          <table ref={table} aria-label="고칠 환자" className={ds.table.table}>
            <thead>
              <tr>
                <th className={ds.table.th}>진료일</th>
                <th className={ds.table.th}>차트번호</th>
                <th className={ds.table.th}>환자</th>
                <th className={ds.table.th}>무엇을 고칠지</th>
              </tr>
            </thead>
            <tbody>
              <FixRows list={shown} titles={titles} selected={currentKey} onSelect={setSelected} />
            </tbody>
          </table>
        </div>
        {(rest > 0 || shown.length < list.length) && (
          <div className="-mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-6 py-3">
            {shown.length < list.length && (
              <button type="button" className={ds.link} onClick={() => setLimit(limit + PAGE)}>
                다음 {PAGE}명
              </button>
            )}
            {rest > 0 && (
              <>
                <span className="text-small text-muted">{`알림 · 참고만 있는 환자 ${rest}명은 여기서 뺐어요.`}</span>
                <button type="button" className={ds.link} onClick={onAll}>
                  모두 보기
                </button>
              </>
            )}
          </div>
        )}
      </section>
      <section aria-label="환자 자세히" className={ds.panel}>
        <div className={ds.panelBody}>
          <FixDetail key={currentKey} item={current} titles={titles} onOpenMemo={onOpenMemo} />
        </div>
      </section>
    </div>
  )
}

/** 고칠 환자가 없을 때(AC-20702.7) */
function CleanCard({ period, count, rest, onAll }: { period: DateRange; count: number; rest: number; onAll(): void }) {
  return (
    <section className={`${ds.panel} flex flex-col items-center gap-3 px-6 py-12 text-center`}>
      <span aria-hidden="true" style={ROUND} className="grid size-11 place-items-center bg-positive-soft text-positive">
        <Icon name="check" size={24} />
      </span>
      <h2 className={ds.panelTitle}>고칠 환자가 없어요</h2>
      <p className="text-body text-ink-2">{`${spanText(period)} ${count}명을 모두 점검했어요. 바로 메모를 확인하면 돼요.`}</p>
      {rest > 0 && (
        <button type="button" className={ds.link} onClick={onAll}>
          {`알림 · 참고만 있는 환자 ${rest}명 보기`}
        </button>
      )}
    </section>
  )
}

const STEPS: readonly (readonly [string, readonly LoadingStep[]])[] = [
  ['이 기간 자료와 12개월 이력', ['month']],
  ['비트 메모', ['memos']],
  ['저장한 작업', ['store']],
  ['점검', ['learn', 'check']],
]
const STATE = [
  { word: '기다리는 중', bar: 'w-0', name: 'text-muted', note: 'text-muted' },
  { word: '하는 중', bar: 'w-1/2', name: 'text-ink', note: 'text-accent' },
  { word: '다 받음', bar: 'w-full', name: 'text-ink', note: 'text-muted' },
] as const

/** 하는 중(AC-20703.1) */
export function RunCard({ period, step, onStop, foot }: { /** 아직 날짜를 읽는 중이면 null */ period: DateRange | null; step: LoadingStep; onStop(): void; foot?: ReactNode }) {
  const at = STEPS.findIndex(([, steps]) => steps.includes(step))
  return (
    <>
      <div className={card}>
        <div role="status" className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={ds.chip.accent}>진행중</span>
              <span className="text-body font-semibold text-ink">{`${period ? spanText(period) : '덜 끝난 날'} ${at === STEPS.length - 1 ? '점검하는 중' : '자료를 비트에서 읽는 중'}`}</span>
            </div>
            <button type="button" className={ds.button.secondarySmall} onClick={onStop}>
              멈추기
            </button>
          </div>
          <ul aria-label="점검 단계" className="m-0 grid list-none grid-cols-4 not-print:max-md:grid-cols-2 gap-3 p-0">
            {STEPS.map(([name], index) => {
              const state = STATE[index < at ? 2 : index === at ? 1 : 0]
              return (
                <li key={name} className="flex flex-col gap-2 rounded-control bg-field px-3.75 py-3.25">
                  <span aria-hidden="true" className="block h-1 overflow-clip rounded-float bg-line">
                    <span className={`block h-full bg-accent ${state.bar}`} />
                  </span>
                  <span className={`text-body font-medium ${state.name}`}>{name}</span>
                  <span className={`text-small ${state.note}`}>{state.word}</span>
                </li>
              )
            })}
          </ul>
          <p className="text-small text-ink-2">다른 탭으로 가도 알아서 마저 해요. 끝나면 위쪽 ‘청구’ 옆에 고칠 환자 수가 떠요.</p>
        </div>
        <Foot>{foot}</Foot>
      </div>
      <section className={`${ds.panel} flex flex-col gap-2 pb-6`}>
        <div className={ds.panelHead}>
          <h2 className={ds.panelTitle}>고칠 환자</h2>
        </div>
        <p className="px-6 text-body text-muted">점검이 끝나면 고칠 환자만 여기에 나와요.</p>
      </section>
    </>
  )
}

/** 못 함(AC-20704.1). retries = 연결되면 저절로 다시 한다(하루 다섯 번까지) */
export function OffView({ code, triedAt, retries, days, onAgain, onDates, foot }: { code: string; triedAt: string; retries: boolean; /** 날짜 목록도 못 읽었으면 null */ days: readonly DateRow[] | null; onAgain(): void; onDates(): void; foot?: ReactNode }) {
  return (
    <>
      <div className={card}>
        <div className="flex flex-col gap-3">
          <ClaimError code={code} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={ds.button.primary} onClick={onAgain}>
              다시 점검
            </button>
            <Link href="/claim/setup" className={`${ds.button.secondary} no-underline`}>
              비트 PC 연결 확인
            </Link>
            {!days && (
              <button type="button" className={ds.button.secondary} onClick={onDates}>
                날짜 고르기
              </button>
            )}
            <span className="ml-1 text-small text-muted">{`${retries ? '연결되면 저절로 다시 점검해요 · ' : ''}${triedAt}에 해 봤어요`}</span>
          </div>
        </div>
        <Foot>{foot}</Foot>
      </div>
      {days && (
        <section className={`${ds.panel} flex flex-col gap-2`}>
          <div className={ds.panelHead}>
            <h2 className={ds.panelTitle}>
              아직 점검 안 한 날 <span className="text-small font-normal text-muted">{days.length}일</span>
            </h2>
            <button type="button" className={ds.button.secondarySmall} onClick={onDates}>
              날짜 고르기
            </button>
          </div>
          <div className={ds.table.wrap}>
            <table aria-label="아직 점검 안 한 날" className={ds.table.table}>
              <thead>
                <tr>
                  {['날짜', '고칠 환자', '메모 넣을 사람', '상태'].map((name) => (
                    <th key={name} className={ds.table.th}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map(({ date }) => (
                  <tr key={date} className={ds.table.row}>
                    <td className={ds.table.td}>{dayLabel(date)}</td>
                    <td className={ds.table.tdSub}>점검하면 나와요</td>
                    <td className={ds.table.tdSub}>점검하면 나와요</td>
                    <td className={ds.table.td}>
                      <span className={ds.chip.neutral}>점검 전</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}
