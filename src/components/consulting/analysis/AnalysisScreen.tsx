'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { isOpenRow, pairOf, rangeText } from '@/lib/consulting/period'
import type { ClinicInput } from '@/types/consulting'
import { useConsulting, useLong } from '../provider'
import { Empty, Panel, Segment } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { ClinicGate, LoadState, Loading, Retry } from '../parts/LoadState'
import { ClinicPicker, PeriodPicker } from '../parts/pickers'
import { AwayPanel } from './AwayPanel'
import { sumIn } from './calc'
import { CardsPanel } from './CardsPanel'
import { Anchor } from './common'
import { FlowPanel } from './FlowPanel'
import { FreshPanel } from './FreshPanel'
import { GlancePanel } from './GlancePanel'
import { HoursPanel } from './HoursPanel'
import { MoneyPanel } from './MoneyPanel'
import { StagePanel } from './StagePanel'
import { StatusPanel } from './StatusPanel'
import { WhyPanel } from './WhyPanel'

// 컨설팅 › 병원 정밀분석(spec consulting TASK-8, REQ-13211 · REQ-13221). 한 의원의 매출이 왜 달라졌는지 위에서 아래로 파고든다:
// 지금 상태 → 한눈에 → 흐름 → 왜 → 원장님 · 치료별 카드 → 사람과 돈 → 신환의 값 → 시간대별 사람 → 쉰 날 → 성장 단계.
// 위 네 칸과 사람 · 쉰 날 · 단계는 틀이 이미 읽은 숫자로 바로 그리고, 통계 저장본 · 예약 줄은 그 칸을 처음 볼 때만 읽는다(Later).
// 제목(h1)과 왼쪽 메뉴는 ConsultingFrame이 그린다

const PARTS = [
  { id: 'analysis-now', name: '지금 상태' },
  { id: 'analysis-glance', name: '한눈에' },
  { id: 'analysis-flow', name: '흐름' },
  { id: 'analysis-why', name: '왜 달라졌나요' },
  { id: 'analysis-cards', name: '원장님 · 치료별' },
  { id: 'analysis-money', name: '사람과 돈' },
  { id: 'analysis-fresh', name: '신환의 값' },
  { id: 'analysis-hours', name: '시간대별 사람' },
  { id: 'analysis-away', name: '원장님이 쉰 날' },
  { id: 'analysis-stage', name: '성장 단계' },
] as const

const WAYS = [
  { id: 'real', name: '실제 숫자' },
  { id: 'same', name: '하루 평균으로 맞춤' },
] as const

export function AnalysisScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  const [same, setSame] = useState(false)
  return (
    <LoadState>
      <div data-today={today} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-st bg-surface px-6 py-4 shadow-st-card">
        <ClinicPicker />
        <PeriodPicker />
        <Segment label="숫자 보는 법" options={WAYS} value={same ? 'same' : 'real'} onPick={(id) => setSame(id === 'same')} />
        <nav aria-label="화면 안 바로가기" className="flex w-full flex-wrap items-center gap-x-1 gap-y-1 border-t border-st-line pt-3">
          {PARTS.map((part) => (
            <a key={part.id} href={`#${part.id}`} className={`${ds.button.ghostSmall} no-underline`}>
              {part.name}
            </a>
          ))}
        </nav>
      </div>
      <ClinicGate>{(input) => <Body input={input} same={same} />}</ClinicGate>
    </LoadState>
  )
}

function Body({ input, same }: { input: ClinicInput; same: boolean }) {
  const { period, today, needLong } = useConsulting()
  const { id } = input.clinic
  const long = useLong(id)
  const { now, prev } = useMemo(() => pairOf(period.range, period.compare, today), [period, today])
  const sums = useMemo(() => ({ now: sumIn(input, now), prev: sumIn(input, prev) }), [input, now, prev])
  const uisarang = input.facts?.emr === 'uisarang'
  const uisText = uisarang ? (
    <p className="rounded-st bg-warning-soft px-6 py-3 text-small text-st-ink">
      의사랑을 쓰는 의원이라 엑셀로 올린 매출과 내원으로만 그려요. 원장님별 · 치료별 · 시간대 칸은 저장된 통계가 없어 비어 있을 수 있어요.
    </p>
  ) : null

  if (!input.series.days.some(isOpenRow))
    return (
      <>
        {uisText}
        <Panel title={input.clinic.name}>
          <Empty
            title="저장된 숫자가 아직 없어요"
            text={uisarang ? '그 의원에서 의사랑 엑셀을 올리면 여기에 나와요. 매출이 0원이라는 뜻은 아니에요.' : '그 의원에서 통계 탭이나 매출 탭을 한 번 열면 숫자가 저장돼요. 매출이 0원이라는 뜻은 아니에요.'}
            action={<GoLink href="/consulting/work" clinicId={id} look="button">의원 정보 보기</GoLink>}
          />
        </Panel>
      </>
    )

  // 처음 읽은 430일보다 앞을 고르면 800일 숫자를 기다린다(덜 읽은 합을 보이지 않게)
  const far = (now.from < prev.from ? now.from : prev.from) < input.series.from
  const wait = far && long === 'loading'
  const lost = far && long === 'failed'
  const prevWhy = prev.from < input.series.from ? '견줄 때가 읽을 수 있는 800일보다 앞이라 견주지 않아요' : sums.prev.openDays === 0 ? '견줄 기간에는 저장된 숫자가 없어요' : null
  const before = prevWhy === null ? sums.prev : null
  const gate = (title: string, children: ReactNode) =>
    wait ? (
      <Panel title={title}>
        <Loading text="더 앞의 숫자를 읽는 중이에요" />
      </Panel>
    ) : lost ? (
      <Panel title={title}>
        <Retry onRetry={() => needLong(id)} />
      </Panel>
    ) : (
      children
    )
  return (
    <>
      {uisText}
      <Anchor id="analysis-now">
        <StatusPanel input={input} />
      </Anchor>
      <Anchor id="analysis-glance">{gate('한눈에', <GlancePanel input={input} now={sums.now} prev={before} prevWhy={prevWhy} same={same} label={`${rangeText(now)} · 견준 때 ${rangeText(prev)}`} />)}</Anchor>
      <Anchor id="analysis-flow">
        <FlowPanel input={input} range={now} same={same} long={long} onRetry={() => needLong(id)} />
      </Anchor>
      <Anchor id="analysis-why">{gate('왜 달라졌나요', <WhyPanel input={input} now={now} prev={prev} sums={{ now: sums.now, prev: before }} same={same} />)}</Anchor>
      <Anchor id="analysis-cards">
        <CardsPanel key={id} input={input} />
      </Anchor>
      <Anchor id="analysis-money">
        <MoneyPanel input={input} />
      </Anchor>
      <Anchor id="analysis-fresh">
        <FreshPanel key={id} input={input} now={sums.now} prev={before} label={rangeText(now)} />
      </Anchor>
      <Anchor id="analysis-hours">
        <HoursPanel key={id} input={input} />
      </Anchor>
      <Anchor id="analysis-away">
        <AwayPanel input={input} />
      </Anchor>
      <Anchor id="analysis-stage">
        <StagePanel input={input} />
      </Anchor>
    </>
  )
}
