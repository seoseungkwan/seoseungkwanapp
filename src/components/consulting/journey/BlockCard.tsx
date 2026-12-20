'use client'

import { useState } from 'react'
import { oneText } from '@/lib/consulting/metrics'
import { ds } from '@/components/ui/classes'
import type { BlockCell, Journey } from '@/lib/consulting/journey'
import type { Asked } from '../provider'
import { Panel, Segment } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { Loading, Retry } from '../parts/LoadState'
import { days, missing, monthName, Note, people, percent, WhyLine } from './parts'

// 첫날 블락 받은 신환(AC-13212.2): 주사 저장본을 달마다 · 원장님별로. 기간 고르기와 상관없이 저장된 달을 모두 보인다

const VIEWS = [{ id: 'month', name: '달마다' }, { id: 'doctor', name: '원장님별' }] as const
const HEAD = ['신환', '첫날 받음', '뒤에 받음', '그 달 안에 다시', '다음 달 말까지 다시', '다시 받은 비율', '평균 다시 받은 횟수', '평균 간격'].map((name) => ({ name, num: true }))
const cells = (c: BlockCell) => [people(c.fresh), people(c.first), people(c.later), people(c.backInMonth), people(c.back), percent(c.backRate), c.repeat === null ? '–' : `${oneText(c.repeat)}번`, days(c.gap)]

export function BlockCard({ path, asked }: { path: Journey['blockPath']; asked: Asked<unknown> }) {
  const [view, setView] = useState<(typeof VIEWS)[number]['id']>('month')
  const [month, setMonth] = useState<string | null>(null)
  const title = missing(path) || path.group === '' ? '첫날 치료 받은 신환' : `첫날 ${path.group} 받은 신환`
  if (asked.state === 'loading') return <Panel title={title}><Loading text="주사 저장본을 읽는 중이에요" /></Panel>
  if (asked.state === 'failed') return <Panel title={title}><Retry onRetry={asked.retry} /></Panel>
  if (missing(path)) return <Panel title={title}><WhyLine>{path.why}</WhyLine></Panel>
  const newest = [...path.months].reverse()
  const shown = newest.find((m) => m.month === month) ?? newest.find((m) => !m.partial) ?? newest[0]!
  return (
    <Panel
      title={title}
      desc={path.text}
      action={
        <>
          {view === 'doctor' ? (
            <select aria-label="볼 달" value={shown.month} onChange={(e) => setMonth(e.target.value)} className={`${ds.input} w-40 cursor-pointer`}>
              {newest.map((m) => (
                <option key={m.month} value={m.month}>
                  {monthName(m.month)}
                </option>
              ))}
            </select>
          ) : null}
          <Segment label="보는 방법" options={VIEWS} value={view} onPick={setView} />
        </>
      }
    >
      {view === 'month' ? (
        <ScreenTable
          caption={`달마다 ${title}`}
          head={['달', ...HEAD]}
          rows={[
            ...newest.map((m) => ({ key: m.month, cells: [`${monthName(m.month)}${m.partial ? ' (덜 지남)' : ''}`, ...cells(m.all)] })),
            ...(path.total ? [{ key: 'total', cells: ['다 지난 달 합', ...cells(path.total)] }] : []),
          ]}
        />
      ) : (
        <ScreenTable caption={`${monthName(shown.month)} 원장님별 ${title}`} head={['원장님', ...HEAD]} rows={shown.doctors.map((d) => ({ key: d.name, cells: [d.name, ...cells(d)] }))} empty="이 달 저장본에 원장님별 숫자가 없어요" />
      )}
      <Note>저장된 달을 모두 보여요(위 기간과 상관없어요). 다시 받은 수는 첫날 받은 분이 다음 달 말까지 한 번이라도 더 받은 수예요. 치료가 끝나 더 받지 않은 분도 ‘다시 안 받음’에 들어 있어요.</Note>
    </Panel>
  )
}
