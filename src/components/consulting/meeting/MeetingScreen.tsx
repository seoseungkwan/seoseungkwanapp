'use client'

import { useState } from 'react'
import { printReport } from '@/components/stats/board/report/print'
import { ds } from '@/components/ui/classes'
import type { ClinicInput } from '@/types/consulting'
import { Segment } from '../parts/cards'
import { ClinicGate, Loading, LoadState } from '../parts/LoadState'
import { ClinicPicker, PeriodPicker } from '../parts/pickers'
import { useKept } from '../provider'
import { Present } from './Present'
import { RecordView } from './RecordView'
import { slidesOf } from './slides'
import { ScopePanel, TalkPanel } from './TalkEditor'
import { useDeck, type Look } from './useDeck'

// 컨설팅 › 원장님 미팅(specs/consulting REQ-13213 · REQ-13214). [발표 준비]에서 보이는 장이 곧 발표 화면이고 PDF다.
// [미팅 적기]는 부장만 보는 칸이다

const VIEWS = [{ id: 'ready', name: '발표 준비' }, { id: 'record', name: '미팅 적기' }] as const

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 화면 부품 아홉의 모양을 같게 둔다(today는 틀이 쥔다)
export function MeetingScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  return (
    <LoadState>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <ClinicPicker />
        <PeriodPicker />
      </div>
      <ClinicGate>{(input) => <Meeting key={input.clinic.id} input={input} />}</ClinicGate>
    </LoadState>
  )
}

function Meeting({ input }: { input: ClinicInput }) {
  const { deck, change, reset } = useDeck(input)
  const [view, setView] = useKept<'ready' | 'record'>('meeting-view', () => 'ready')
  const [showing, setShowing] = useState(false)
  const look = (patch: Partial<Look>) => change((now) => ({ look: { ...now.look, ...patch } }))
  const slides = slidesOf(deck, look)
  const print = () => printReport({ fileName: `${input.clinic.name} 경영 미팅 ${deck.nowText}`, count: slides.length })
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Segment tabs label="무엇을 할까요" options={VIEWS} value={view} onPick={setView} />
        <span className="ml-auto flex items-center gap-2">
          {view === 'ready' ? (
            <button type="button" onClick={print} className={ds.button.secondary}>
              PDF로 저장
            </button>
          ) : null}
          <button type="button" onClick={() => setShowing(true)} className={ds.button.primary}>
            발표 화면
          </button>
        </span>
      </div>
      {deck.long === 'loading' && deck.prev.from < input.series.from ? <Loading text="오래된 날짜의 숫자를 더 읽는 중이에요" /> : null}
      {view === 'ready' ? (
        <div className="grid grid-cols-3 not-print:max-lg:grid-cols-1 items-start not-print:max-lg:items-stretch gap-4">
          <div data-board-preview className="col-span-2 not-print:max-lg:col-span-1 flex min-w-0 flex-col gap-4">
            {slides.map((slide) => (
              <div key={slide.id} className="min-w-0">
                {slide.node}
              </div>
            ))}
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <ScopePanel deck={deck} change={change} />
            <TalkPanel deck={deck} change={change} />
          </div>
        </div>
      ) : (
        <RecordView deck={deck} change={change} reset={reset} onOpened={() => setView('record')} />
      )}
      {showing ? <Present slides={slides} clinicName={input.clinic.name} onClose={() => setShowing(false)} /> : null}
    </>
  )
}
