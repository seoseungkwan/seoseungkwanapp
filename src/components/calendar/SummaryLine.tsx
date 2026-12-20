'use client'

import { useId, useState } from 'react'
import { formatCount } from '@/components/charts/format'
import { rateSummary, ratePct } from '@/lib/calendar/counts'
import type { CalCountRow, CalSettings } from '@/types/calendar'
import { periodLabel, type CalView } from './CalendarToolbar'
import { RateBreakdown } from './RateTable'

// 보이는 기간 합계 줄 + 나눠 보기 (spec clinic-calendar AC-5907.2, 시안 ?s=summary).
// `이 주 합계  예약 N · 취소 N (x.x%) · 변경 N (x.x%) · 안 옴 N (x.x%)   시행자·종류별 ▾`, 누르면 아래에 시행자별·종류별 표.
// 수는 lib/calendar rateSummary(취소 포함·지운 것 빼고, 비트 예약 칸은 줄에 없다). 받은 줄만 센다(읽기는 화면이 한다).
// 구글과 이은 병원(linked, spec google-link AC-8545.1)은 '변경'에 g_moved인 예약만 센다.
// 시안 B(ui-mockb AC-17206.2, 시안 .week-info): 예약표 카드 안 맨 위 줄(아래 선, 둘레 테두리 없음) — 굵은 '이 주 합계' · 이름 + 큰 수 · 오른쪽 글 링크 모양 [시행자·종류별 ▾].
// 줄 전체가 그대로 단추이고(누르면 펼침), 나눠 보기는 그 줄 바로 아래에 펼쳐진다

const PER: Record<CalView, string> = { day: '이 날', week: '이 주', month: '이 달' }
const HINT = '예약 수는 취소 포함·지운 것 빼고 · 비율은 그 줄 예약 수로 나눠요 · 안 옴은 시간이 지난 예약만 · 비트 예약 칸은 세지 않아요'

type SummaryLineProps = {
  view: CalView
  from: string
  to: string
  rows: readonly CalCountRow[] // 보이는 기간 예약(이름·차트번호 없이 세는 칸만)
  settings?: CalSettings // 주면 나눠 보기가 설정 차례·(표시) 이름
  linked?: boolean // 구글과 이은 병원. 주지 않으면 지금 그대로(처음 자리도 변경)
  defaultOpen?: boolean
}

/** 합계 줄(누르면 나눠 보기) */
export function SummaryLine({ view, from, to, rows, settings, linked = false, defaultOpen = false }: SummaryLineProps) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  const sum = rateSummary(rows, linked)
  const items: [string, number, string | null][] = [
    ['예약', sum.total, null],
    ['취소', sum.cancel, ratePct(sum.cancel, sum.total)],
    ['변경', sum.moved, ratePct(sum.moved, sum.total)],
    ['안 옴', sum.noshow, ratePct(sum.noshow, sum.total)],
  ]

  return (
    <div className="grid">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        className={`group flex min-h-12 w-full cursor-pointer flex-wrap items-center gap-x-4.25 gap-y-1 border-b border-line px-4.25 py-3.25 text-left text-small text-muted transition hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
          open ? 'bg-hover' : ''
        }`}
        onClick={() => setOpen((now) => !now)}
      >
        <span className="text-body font-semibold whitespace-nowrap text-ink">{`${PER[view]} 합계`}</span>
        <span className="flex flex-wrap items-baseline gap-x-4.25 gap-y-1 tabular-nums">
          {items.map(([name, n, rate]) => (
            <span key={name} data-item className="whitespace-nowrap">
              {name} <b className="ml-0.5 text-lead font-semibold text-ink">{formatCount(n)}</b>
              {rate !== null && <span>{` (${rate})`}</span>}
            </span>
          ))}
        </span>
        <span className="ml-auto inline-flex items-center gap-1 px-0.75 py-1.25 text-small font-semibold whitespace-nowrap text-accent underline-offset-4 group-hover:underline">
          {open ? '접기 ▴' : '시행자·종류별 ▾'}
        </span>
      </button>
      {open && (
        <section id={panelId} aria-label={`${PER[view]} 나눠 보기`} className="grid min-w-0 gap-3 border-b border-line px-4.25 pt-3 pb-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h3 className="text-body font-semibold text-ink">{`${periodLabel(view, from, to)} · 나눠 보기`}</h3>
            <span className="text-caption text-muted">{HINT}</span>
          </div>
          <RateBreakdown summary={sum} settings={settings} />
        </section>
      )}
    </div>
  )
}
