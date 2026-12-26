'use client'

import { Viz } from '@/components/stats/board/viz/Viz'
import { josa } from '@/lib/calendar/josa'
import { splitIssue } from '@/lib/consulting/meeting'
import { dayText } from '@/lib/consulting/timeline'
import { gapWon, LIST, PLAIN } from '../analysis/common'
import { BasisTag } from '../parts/cards'
import { NumbersSlide } from './NumbersSlide'
import { DoctorsSlide, TreatmentsSlide } from './PeopleSlides'
import { SameSlide } from './SameSlide'
import { Slide, type SlideDef } from './Slide'
import type { Deck, Look } from './useDeck'

// 발표 차례(AC-13213.1): 표지 → 핵심 숫자 → 왜 달라졌나 → 원장님별 → 치료별 → 같은 조건 → 핵심 문제 → 여쭤볼 것과 제안 → 정한 일.
// 사람이 적은 글은 모두 deck.hide를 지난다(다른 의원 이름이 나오지 않게, AC-13213.4). 나눈 이야기 · 요청 · 답은 발표에 넣지 않는다

export function slidesOf(deck: Deck, look: (patch: Partial<Look>) => void): SlideDef[] {
  const { months, draft, talk, hide, doctors } = deck
  const side = 'why' in months ? null : months
  const clean = (list: readonly string[]) => list.map((t) => hide(t).trim()).filter(Boolean)
  const [issues, asks, tips] = [clean(talk.issues), clean(talk.asks), clean(talk.tips)]
  const plans = draft.plans.filter((p) => p.title.trim())
  return [
    { id: 'cover', name: '표지', node: <Cover deck={deck} /> },
    { id: 'numbers', name: '핵심 숫자', node: <NumbersSlide deck={deck} onLook={(metric) => look({ metric })} /> },
    { id: 'why', name: '왜 달라졌나', node: <WhySlide deck={deck} /> },
    ...(side && doctors.size > 1 ? [{ id: 'doctors', name: '원장님별', node: <DoctorsSlide deck={deck} side={side} onLook={(doctor) => look({ doctor })} /> }] : []),
    ...(side && side.treats.length > 0 ? [{ id: 'treatments', name: '치료별', node: <TreatmentsSlide deck={deck} side={side} onLook={(treat) => look({ treat })} /> }] : []),
    { id: 'same', name: '같은 조건', node: <SameSlide deck={deck} onSame={(same) => look({ same })} /> },
    ...(issues.length > 0 ? [{ id: 'issues', name: '핵심 문제', node: <IssuesSlide issues={issues} /> }] : []),
    ...(asks.length + tips.length > 0 ? [{ id: 'asks', name: '여쭤볼 것', node: <AsksSlide asks={asks} tips={tips} /> }] : []),
    ...(plans.length > 0 ? [{ id: 'plans', name: '정한 일', node: <PlansSlide plans={plans.map((p) => ({ ...p, title: hide(p.title), owner: hide(p.owner) }))} today={deck.today} /> }] : []),
  ]
}

function Cover({ deck: { input, nowText, prevText, draft, doctors, treatments, today } }: { deck: Deck }) {
  const people = draft.scope.keys.map((k) => doctors.get(k)).filter(Boolean).join(' · ')
  const rx = draft.rx.map((k) => treatments.get(k)).filter(Boolean).join(' · ')
  const lines: [string, string][] = [
    ['보는 기간', nowText],
    ['견준 때', prevText],
    ...(people && draft.scope.mode !== 'all' ? ([['원장님', draft.scope.mode === 'only' ? people : `${people} 원장님 빼고`]] as [string, string][]) : []),
    ...(rx ? ([['치료', rx]] as [string, string][]) : []),
    ['만든 날', dayText(today, '')],
  ]
  return (
    <section data-paper="" aria-label="표지" data-board-card className="min-w-0 rounded-st bg-surface p-8 shadow-st-card">
      <p className="text-body font-medium text-st-muted">경영 미팅</p>
      <h2 className="mt-1 text-st-34 font-semibold text-st-ink">{input.clinic.name}</h2>
      <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3">
        {lines.map(([name, value]) => (
          <div key={name}>
            <dt className="text-small text-st-muted">{name}</dt>
            <dd className="text-body font-medium text-st-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function WhySlide({ deck: { parts, nowText, prevText } }: { deck: Deck }) {
  if ('why' in parts) {
    return (
      <Slide title="매출이 왜 달라졌나요">
        <p className="text-body text-st-ink-2">{parts.why}.</p>
      </Slide>
    )
  }
  return (
    <Slide title="매출이 왜 달라졌나요" desc={parts.holes === null ? `${prevText}에서 ${nowText}${josa(nowText, '로/으로')} ${gapWon(parts.total)}` : '숫자가 있는 날만 더해 견줬어요'}>
      <div className="grid gap-5">
        <Viz viz={{ kind: 'waterfall', steps: [{ label: '견준 때', value: parts.used.prev.revenue }, ...parts.parts.map((p) => ({ label: p.name, value: p.won })), { label: '이번', value: parts.used.now.revenue }] }} size="M" ctx={PLAIN} mode="stats" readOnly />
        <div className="min-w-0">
          <BasisTag basis="estimate" />
          {parts.sentences.length === 0 ? (
            <p className="mt-2 text-body text-st-ink-2">{parts.holes === null ? '매출을 바꾼 네 가지가 거의 그대로예요.' : '숫자가 있는 날끼리 보면 하루 신환 · 재진 · 1회 진료비가 거의 그대로예요.'}</p>
          ) : (
            <ul className={`mt-2 ${LIST} text-body text-st-ink`}>
              {parts.sentences.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {parts.holes === null ? null : <p className="mt-3 text-small text-st-ink-2">{parts.holes}</p>}
          <p className="mt-3 text-caption text-st-muted">{parts.note}</p>
        </div>
      </div>
    </Slide>
  )
}

function IssuesSlide({ issues }: { issues: readonly string[] }) {
  return (
    <Slide title="함께 볼 핵심 문제">
      <ol className="grid list-none gap-5">
        {issues.map((text, i) => {
          const { title, detail } = splitIssue(text)
          return (
            <li key={`${i}-${text}`} className="flex gap-4">
              <span aria-hidden="true" className="text-st-22 leading-8 font-semibold text-accent tabular-nums">
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="text-st-18 leading-8 font-semibold text-st-ink">{title}</p>
                {detail ? <p className="text-body text-st-ink-2">{detail}</p> : null}
              </div>
            </li>
          )
        })}
      </ol>
    </Slide>
  )
}

function AsksSlide({ asks, tips }: { asks: readonly string[]; tips: readonly string[] }) {
  const column = (title: string, list: readonly string[]) =>
    list.length === 0 ? null : (
      <div className="min-w-0">
        <h3 className="text-body font-semibold text-st-ink">{title}</h3>
        <ul className={`mt-2 ${LIST} text-body text-st-ink-2`}>
          {list.map((line, i) => (
            <li key={`${i}-${line}`}>{line}</li>
          ))}
        </ul>
      </div>
    )
  return (
    <Slide title="여쭤볼 것과 제안">
      <div className="grid grid-cols-2 not-print:max-md:grid-cols-1 items-start not-print:max-md:items-stretch gap-x-8 not-print:max-md:gap-y-5">
        {column('원장님께 여쭤볼 것', asks)}
        {column('이렇게 해 보면 어떨까요', tips)}
      </div>
    </Slide>
  )
}

function PlansSlide({ plans, today }: { plans: readonly { title: string; owner: string; due: string | null }[]; today: string }) {
  return (
    <Slide title="오늘 정한 일">
      <ol className="grid list-none gap-4">
        {plans.map((p, i) => (
          <li key={`${i}-${p.title}`} className="border-b border-st-line pb-4 last:border-b-0">
            <p className="text-st-18 leading-7 font-semibold text-st-ink">{p.title}</p>
            <p className="text-small text-st-ink-2">{[p.owner.trim() ? `담당 ${p.owner.trim()}` : '담당을 정해요', p.due ? `${dayText(p.due, today)}까지` : '기한을 정해요'].join(' · ')}</p>
          </li>
        ))}
      </ol>
    </Slide>
  )
}
