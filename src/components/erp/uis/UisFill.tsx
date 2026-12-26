'use client'

import { useId, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ds } from '@/components/ui/classes'
import { HelperDialog } from '@/components/uispull/HelperDialog'
import { useUisLink, type UisLink } from '@/components/uispull/UisDoorContext'
import { addDays, monthOf, monthRange } from '@/lib/analytics/dates'
import { compareVersions } from '@/lib/bridge/handshake'
import { LATEST_UIS_HELPER } from '@/lib/bridge/uisVersions'
import { dayText, firstFillDay, howText, lastRuns, missedSpan, resultText, runWhen, spanText } from '@/lib/erp/uisRuns'
import type { DateRange } from '@/types/dates'
import { AutoCard, Line } from './AutoCard'
import { FillPanel } from './FillPanel'
import { UisPhoneCard } from './UisPhoneCard'
import type { UisFillHook } from './useUisFill'

// 의사랑 의원 ERP 마감 탭 [마감하기](spec uis-helper REQ-18114, 승인 시안 docs/mockups/uis-pull/index.html?s=erp).
// 기간 → [ERP에 채우기] · 저절로 채우기 · 의사랑 도우미 · 채운 기록. 숫자는 도우미가 센 뒤 ERP에 넣고, 화면에는 날짜와 결과만 온다. PC 화면만

export function UisFill({ fill }: { fill: UisFillHook }) {
  const link = useUisLink()
  const [helper, setHelper] = useState(false)
  const { phase } = fill
  const off = phase.kind !== 'idle' && phase.kind !== 'end'

  return (
    <div className="grid min-w-0 gap-4">
      <UisPhoneCard />
      <FillPanel fill={fill} link={link} onHelper={() => setHelper(true)} />
      <GoCard fill={fill} off={off} />
      <div className="grid grid-cols-2 items-start gap-4 not-print:max-md:grid-cols-1">
        <AutoCard auto={fill.auto} off={off} onSave={fill.saveAuto} />
        <HelperCard link={link} onOpen={() => setHelper(true)} />
      </div>
      <Log fill={fill} off={off} />
      {helper && <HelperDialog linked={link.state === 'ready'} onConnect={link.connect} onClose={() => setHelper(false)} />}
    </div>
  )
}

function GoCard({ fill, off }: { fill: UisFillHook; off: boolean }) {
  const { today, span, setSpan, problem, phase } = fill
  const yesterday = addDays(today, -1)
  const quick: readonly (readonly [string, DateRange | null])[] = [
    ['오늘', { from: today, to: today }],
    ['어제', { from: yesterday, to: yesterday }],
    ['못 채운 날', missedSpan(fill.runs, today)],
    ['이번 달', { from: monthRange(monthOf(today)).from, to: today }],
  ]
  const working = phase.kind === 'run' || phase.kind === 'starting'
  const day = (name: string, key: 'from' | 'to') => (
    <input
      type="date"
      aria-label={name}
      min={firstFillDay(today)}
      max={today}
      value={span[key]}
      disabled={off}
      onChange={(event) => setSpan({ ...span, [key]: event.target.value })}
      className={ds.input.replace('w-full', 'w-40')}
    />
  )
  return (
    <section aria-label="ERP에 채울 기간" className={`${ds.panel} grid gap-3 px-6 py-5`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="grid gap-2.5">
          <div className="flex flex-wrap gap-1.5">
            {quick.map(([name, range]) => (
              <button
                key={name}
                type="button"
                aria-pressed={range !== null && range.from === span.from && range.to === span.to}
                disabled={off || range === null}
                onClick={() => range !== null && setSpan(range)}
                className={`${ds.button.compact} aria-pressed:border-accent aria-pressed:text-accent`}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {day('시작 날짜', 'from')}
            <span className="text-small text-ink-2">~</span>
            {day('끝 날짜', 'to')}
          </div>
        </div>
        <button type="button" className={ds.button.primaryLarge} disabled={off || problem !== null} onClick={() => void fill.start(span)}>
          {working ? <ReadSpin /> : <Icon name="arrow" className="shrink-0" />}
          {working ? '채우는 중' : 'ERP에 채우기'}
        </button>
      </div>
      {problem !== null && !off && (
        <p role="alert" className="text-small font-medium text-negative">
          {problem}
        </p>
      )}
      <p className="text-small text-ink-2">의사랑 통계에서 엑셀을 받아 ERP 마감일지 칸을 채우고 저장까지 해요. 이미 적힌 숫자는 새 숫자로 바뀌고, ERP에서 확정된 날은 건너뛰어요.</p>
    </section>
  )
}

function HelperCard({ link: { version, status }, onOpen }: { link: UisLink; onOpen(): void }) {
  const id = useId()
  const changing = status?.update.applying === true
  const newest = version !== null && compareVersions(version, LATEST_UIS_HELPER) >= 0
  return (
    <section aria-labelledby={id} className={`${ds.panel} px-6 py-5`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Icon name="monitor" size={18} className="shrink-0 text-accent" />
          <h2 id={id} className={ds.panelTitle}>
            의사랑 도우미
          </h2>
          {version !== null && <span className={changing || !newest ? ds.chip.accent : ds.chip.positive}>{changing ? '바꾸는 중' : newest ? '가장 새 판' : '곧 새 판으로 바뀜'}</span>}
        </div>
        {version !== null && <span className="text-small text-ink-2 tabular-nums">{version}</span>}
      </div>
      <dl className="mt-3 mb-2 grid">
        <Line name="새 판">저절로 바뀜</Line>
        <Line name="하는 일">자료 불러오기 · ERP 마감</Line>
      </dl>
      <button type="button" className={ds.link} onClick={onOpen}>
        도우미 자세히
      </button>
    </section>
  )
}

const TONE = { positive: ds.chip.positive, warning: ds.chip.warning, negative: ds.chip.negative } as const

function Log({ fill, off }: { fill: UisFillHook; off: boolean }) {
  const id = useId()
  const rows = [...fill.runs].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const last = lastRuns(fill.runs)
  return (
    <section aria-labelledby={id} className={`${ds.panel} overflow-clip`}>
      <div className={`${ds.panelHead} pb-4`}>
        <div className="flex items-center gap-2.5">
          <Icon name="doc" size={18} className="shrink-0 text-accent" />
          <h2 id={id} className={ds.panelTitle}>
            채운 기록
          </h2>
        </div>
        <span className={ds.count}>날짜와 결과만 남아요. 환자 정보는 없어요</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-6 pb-5 text-body text-ink-2">아직 채운 기록이 없어요.</p>
      ) : (
        <div className={ds.table.wrap}>
          <table className={ds.table.table}>
            <thead>
              <tr>
                {['채운 날', '언제', '어떻게', '결과', '까닭'].map((name) => (
                  <th key={name} scope="col" className={ds.table.th}>
                    {name}
                  </th>
                ))}
                <th scope="col" className={ds.table.th}>
                  <span className="sr-only">다시 채우기</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((run, i) => {
                const { text, tone } = resultText(run)
                const missed = run.result === 'failed' && last.get(run.date) === run && run.date >= firstFillDay(fill.today)
                const day = { from: run.date, to: run.date }
                return (
                  <tr key={`${run.date}|${run.at}|${i}`} className={ds.table.row}>
                    <td className={`${ds.table.td} font-semibold`}>{dayText(run.date)}</td>
                    <td className={ds.table.tdSub}>{runWhen(run.at)}</td>
                    <td className={ds.table.tdSub}>{howText(run.by)}</td>
                    <td className={ds.table.td}>
                      <span className={TONE[tone]}>{text}</span>
                    </td>
                    <td className={ds.table.tdSub}>{run.why ?? ''}</td>
                    <td className={ds.table.td}>
                      {missed && (
                        <button type="button" aria-label={`${spanText(day, fill.today)} 다시 채우기`} className={ds.button.compact} disabled={off} onClick={() => void fill.start(day)}>
                          다시 채우기
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
