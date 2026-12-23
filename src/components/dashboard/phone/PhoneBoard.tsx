'use client'

import { useId, type ReactNode } from 'react'
import { formatCount } from '@/components/charts/format'
import { InventoryAlertCard } from '@/components/dashboard/inventory/InventoryAlertCard'
import type { DataBoardProps } from '@/components/dashboard/live/DataBoard'
import { rxTitle, rxView, salesView, type RxGroupSectionProps, type SalesCardProps } from '@/components/dashboard/live/MoneySection'
import { NoticesCard } from '@/components/dashboard/notices/NoticesCard'
import { dayCells, NO_DATA, type CountCell } from '@/components/dashboard/summary/DailySection'
import { FlowMoreCards, FlowTrendCard, type FlowState } from '@/components/dashboard/summary/FlowSection'
import { ReportBlock } from '@/components/dashboard/summary/ReportBlock'
import { longDate } from '@/components/dashboard/summary/view'
import { fmtMan } from '@/components/stats/board/format'
import { ds } from '@/components/ui/classes'
import { CountUp } from '@/components/ui/CountUp'
import { firstMonth, shortMonth } from '@/lib/ai/reportScreen'
import { Fold, Folds } from './Fold'
import { TodoList } from './Todo'

// 숫자가 있는 폰 대시보드의 몸 (specs/phone-app REQ-19306 · REQ-19307 · REQ-19308, design.md 6절, 시안 docs/mockups/phone-app 1-dashboard).
// 숫자 넷 한 묶음 → 매출 → 챙길 것 → 처방 묶음 → 접어 둔 줄 셋(보고 문장 · 기간별 흐름 · AI 경영 리포트, REQ-19309). 셈은 컴퓨터 화면(DataBoard)과 같은 함수를 쓰고 모양만 다르다.
// 모르는 값은 "–"이고 까닭은 묶음 아래 한 줄로 모은다(좁은 칸마다 긴 글을 넣지 않게)

/** 접는 줄마다: 없음 = 아직 편 적 없음, 참 = 펼침, 거짓 = 접음 */
export type FoldState = Readonly<Record<string, boolean>>
/** AI 경영 리포트 줄의 열쇠. DataBoard가 이 줄을 처음 펼 때 리포트를 읽기 시작한다 */
export const AI_FOLD = 'ai'

type Props = Pick<DataBoardProps, 'today' | 'selected' | 'days' | 'source' | 'uis' | 'ptKey' | 'rules' | 'notice' | 'money' | 'statsLink'> & {
  flow: FlowState
  /** AI 경영 리포트 카드. null = 일 숫자가 하나도 없음(줄도 없다) */
  ai: ReactNode
  folds: FoldState
  onFolds(update: (now: FoldState) => FoldState): void
}

const REASON = 'mt-1.5 text-small text-muted'
const NO_SPLIT = '급여 · 비급여는 나눠 볼 수 없는 날이에요'

/** 까닭이 같은 칸끼리 한 줄로: "90일초진 · 물리치료: 의사랑 엑셀로는 셀 수 없어요". 네 칸이 모두 같은 까닭이면 까닭만 */
function reasonsOf(cells: readonly CountCell[]): string[] {
  const byText = new Map<string, string[]>()
  for (const { label, value, emptyText = NO_DATA, note } of cells) {
    const text = value === null ? emptyText : note
    if (text !== undefined) byText.set(text, [...(byText.get(text) ?? []), label])
  }
  return [...byText].map(([text, labels]) => (labels.length === cells.length ? text : `${labels.join(' · ')}: ${text}`))
}

function Numbers({ today, day, days, ptKey, uis }: { today: string; day: string } & Pick<Props, 'days' | 'ptKey' | 'uis'>) {
  const cells = dayCells(today, day, days, ptKey, uis).slice(1) // 첫 칸(환자 수)은 머리말에 있다
  return (
    <section aria-label={`${day === today ? '오늘' : longDate(day)} 숫자`} className="mt-4">
      <dl className={`grid grid-cols-4 divide-x divide-line py-3.5 ${ds.panel}`}>
        {cells.map(({ label, value }) => (
          <div key={label} className="min-w-0 text-center">
            <dt className="text-small whitespace-nowrap text-muted">{label}</dt>
            <dd className="mt-0.5 text-heading-m font-semibold text-ink tabular-nums">
              {value === null ? (
                '–'
              ) : (
                <>
                  <CountUp value={value} />
                  <span className="sr-only">명</span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {reasonsOf(cells).map((text) => (
        <p key={text} className={REASON}>
          {text}
        </p>
      ))}
    </section>
  )
}

function Sales(props: SalesCardProps) {
  const titleId = useId()
  const view = salesView(props)
  return (
    <section aria-labelledby={titleId} className={`mt-2.5 flex flex-wrap items-end justify-between gap-x-4 gap-y-1 border-accent-rim px-4 py-3 ${ds.panel.replace('border-line ', '')}`}>
      <div className="min-w-0">
        <h2 id={titleId} className="text-small text-muted">
          {view.label}
        </h2>{' '}
        <p className="mt-0.5 text-heading-m font-semibold text-accent tabular-nums">
          {view.amount === null ? (
            '–'
          ) : (
            <>
              <CountUp value={view.amount} format={fmtMan} />
              <span className="ml-0.5 text-body font-medium">만원</span>
            </>
          )}
        </p>
      </div>{' '}
      {view.amount !== null && view.pay !== null ? (
        <p className="text-small text-ink-2 tabular-nums">{`${view.pay} · ${view.non}`}</p>
      ) : (
        <p className="text-small text-muted">{view.amount === null ? view.why : NO_SPLIT}</p>
      )}
    </section>
  )
}

function RxGroups({ today, ...props }: RxGroupSectionProps) {
  const titleId = useId()
  const view = rxView(props)
  if (view === null) return null
  const unknown = typeof view === 'string' ? [] : [...new Set(view.filter((line) => line.patients === undefined).map((line) => line.why))]
  return (
    <section aria-labelledby={titleId} className="mt-6">
      <h2 id={titleId} className={ds.panelTitle}>
        {rxTitle(today, props.day)}
      </h2>
      {typeof view === 'string' ? (
        <p className={`mt-2.5 px-4 py-3.5 text-small text-muted ${ds.panel}`}>{view}</p>
      ) : (
        <dl className={`mt-2.5 grid grid-cols-2 px-4 py-2 ${ds.panel}`}>
          {view.map(({ name, key, patients }, i) => (
            // 이름은 묶음마다 다르지 않을 수 있어 열쇠와 차례로 가른다
            <div key={`${key}-${i}`} className="flex min-w-0 items-baseline justify-between gap-2 border-line py-1.75 odd:border-r odd:pr-4 even:pl-4">
              <dt className="min-w-0 text-body break-keep wrap-anywhere text-ink-2">{name}</dt>
              <dd className="shrink-0 text-lead font-semibold text-ink tabular-nums">
                {patients === undefined ? (
                  '–'
                ) : (
                  <>
                    {formatCount(patients)}
                    <span className="ml-0.5 text-small font-normal text-muted">건</span>
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {unknown.map((why) => (
        <p key={why} className={REASON}>
          {why}
        </p>
      ))}
    </section>
  )
}

export function PhoneBoard({ today, selected, days, source, uis, ptKey, rules, notice, money, statsLink, flow, ai, folds, onFolds }: Props) {
  const fold = (key: string) => ({ open: folds[key], onToggle: () => onFolds((now) => ({ ...now, [key]: now[key] !== true })) })
  return (
    <>
      <Numbers today={today} day={selected} days={days} ptKey={ptKey} uis={uis} />
      {statsLink && <Sales today={today} day={selected} {...money} />}
      <TodoList>
        {rules}
        <InventoryAlertCard today={today} look="todo" />
        {notice}
        <NoticesCard look="todo" />
      </TodoList>
      <RxGroups today={today} day={selected} days={days} groups={source.kind === 'data' ? source.groups : []} ptKey={ptKey} uis={uis} />
      <Folds>
        <Fold title={`${selected === today ? '오늘' : longDate(selected)} 보고 문장`} hint="복사하기" {...fold('report')}>
          <ReportBlock key={selected} today={today} days={days} selected={selected} uis={uis} />
        </Fold>
        <Fold title="기간별 흐름" hint={typeof flow.choice === 'number' ? `최근 ${flow.choice}일` : flow.flow.head} {...fold('flow')}>
          <FlowTrendCard state={flow} statsLink={statsLink} />
          <FlowMoreCards state={flow} uis={uis} />
        </Fold>
        {ai !== null && (
          <Fold title="AI 경영 리포트" hint={shortMonth(firstMonth(today))} {...fold(AI_FOLD)}>
            {ai}
          </Fold>
        )}
      </Folds>
    </>
  )
}
