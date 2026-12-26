'use client'

import type { ReactNode } from 'react'
import { Viz } from '@/components/stats/board/viz/Viz'
import { josa } from '@/lib/calendar/josa'
import { leverOf, type LeverValues } from '@/lib/consulting/levers'
import { wonShort } from '@/lib/consulting/metrics'
import { CASE_NAMES, type CaseId, type CaseRates, type CaseResult, type SimResult } from '@/lib/consulting/simulate'
import type { BoardCtx } from '@/types/statsBoard'
import { BasisTag, Panel } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { NumberField } from '../parts/fields'

// 세 경우의 결과(AC-13215.3 · AC-13215.4 · AC-13215.7). 지금은 실제 · 세 경우는 추정이다. 낙관 · 보수 비율은 늘어날 매출에만 곱한다

export const CASES: readonly CaseId[] = ['good', 'base', 'bad']
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }

const won = (v: number | null) => (v === null ? '–' : wonShort(v))
const people = (v: number | null) => (v === null ? '–' : `${v.toLocaleString('ko-KR')}명`)

/** +120만 원 · −30만 원 · 그대로. good = 늘면 좋은 값인가 */
export function Gap({ value, good }: { value: number | null; good: 'up' | 'down' }) {
  if (value === null) return <span className="text-st-muted">–</span>
  if (value === 0) return <span className="text-st-muted">그대로</span>
  const nice = value > 0 === (good === 'up')
  return (
    <span className={nice ? 'text-positive' : 'text-negative'}>
      {value > 0 ? '+' : ''}
      {wonShort(value)}
      <span className="sr-only">{nice ? ' 좋아짐' : ' 나빠짐'}</span>
    </span>
  )
}

const Two = ({ main, under }: { main: ReactNode; under: ReactNode }) => (
  <span className="inline-flex flex-col items-end leading-tight">
    <span>{main}</span>
    {under ? <span className="text-caption">{under}</span> : null}
  </span>
)

export const paybackText = (r: Pick<CaseResult, 'paybackMonths'>, invest: number) => (invest <= 0 ? '투자 없음' : r.paybackMonths === null ? '회수 안 됨' : `${r.paybackMonths.toLocaleString('ko-KR')}개월`)

export function ResultCard({ result, cases, onCases, levers }: { result: SimResult; cases: CaseRates; onCases: (next: CaseRates) => void; levers: LeverValues }) {
  const { now, invest, missing, unknown } = result
  // 지금과 같으면 차이 줄을 비운다
  const gap = (value: number | null, good: 'up' | 'down') => (value === 0 ? null : <Gap value={value} good={good} />)
  const each = (draw: (r: CaseResult) => ReactNode) => CASES.map((id) => draw(result.cases[id]))
  const idle = Object.entries(levers).flatMap(([id, values]) => {
    const lever = leverOf(id)
    const grows = lever?.fields.find((f) => f.id === 'visits' || f.id === 'perDay')
    return lever && grows && lever.id !== 'hours' && (values?.[grows.id] ?? grows.base) === 0 ? [lever.name] : []
  })
  return (
    <Panel title="이렇게 돼요" desc="한 달을 기준으로 한 추정이에요" action={<BasisTag basis="estimate" />}>
      <ScreenTable
        caption="지금과 세 경우의 한 달 결과"
        head={['', { name: '지금(실제)', num: true }, ...CASES.map((id) => ({ name: CASE_NAMES[id], num: true }))].map((h) => (h === '' ? { name: '항목', hidden: true } : h))}
        rows={[
          { key: 'revenue', cells: ['한 달 매출', won(now.revenue), ...each((r) => <Two main={won(r.revenue)} under={gap(r.delta.revenue, 'up')} />)] },
          { key: 'cost', cells: ['한 달 비용', won(now.cost), ...each((r) => <Two main={won(r.cost)} under={gap(r.delta.cost, 'down')} />)] },
          { key: 'profit', cells: [<b key="p" className="font-semibold">한 달 이익</b>, won(now.profit), ...each((r) => <Two main={<b className="font-semibold">{won(r.profit)}</b>} under={gap(r.delta.profit, 'up')} />)] },
          { key: 'even', cells: ['손익분기 매출', won(now.breakevenRevenue), ...each((r) => won(r.breakevenRevenue))] },
          { key: 'evenDay', cells: ['손익분기 하루 환자', people(now.breakevenVisitsPerDay), ...each((r) => people(r.breakevenVisitsPerDay))] },
          { key: 'need', cells: ['늘어난 비용을 메울 환자(한 달)', '–', ...each((r) => people(r.needVisits))] },
          { key: 'back', cells: ['투자금 회수', '–', ...each((r) => paybackText(r, invest))] },
        ].map((row) => ({ ...row, cells: row.cells.map((cell, i) => <span key={i}>{cell}</span>) }))}
      />
      {now.cost === null ? null : (
        <div className="mt-4">
          <Viz
            viz={{ kind: 'pair', rows: [{ name: '지금 이익', value: Math.max(0, now.profit ?? 0), text: won(now.profit) }, { name: '기본 경우 이익', value: Math.max(0, result.cases.base.profit ?? 0), text: won(result.cases.base.profit) }] }}
            size="M"
            ctx={CTX}
            mode="stats"
            readOnly
          />
        </div>
      )}
      <div className="mt-4 border-t border-st-line pt-4">
        <p className="text-small text-st-ink-2">낙관과 보수는 늘어날 매출에만 아래 비율을 곱해요. 줄어드는 매출과 비용에는 곱하지 않아요.</p>
        <div className="mt-3 grid grid-cols-3 not-print:max-md:grid-cols-1 gap-4">
          {CASES.map((id) => (
            <NumberField key={id} label={`${CASE_NAMES[id]} 비율`} unit="%" max={500} value={Math.round(cases[id] * 100)} onChange={(v) => onCases({ ...cases, [id]: (v ?? 0) / 100 })} />
          ))}
        </div>
      </div>
      <ul className="list-none mt-4 grid gap-1 text-small text-st-ink-2">
        {invest > 0 ? <li>처음 드는 돈은 {wonShort(invest)}이에요.</li> : null}
        {missing.length > 0 ? <li>{`${missing.join(' · ')}${josa(missing.at(-1)!, '을/를')} 몰라서 비용과 이익을 비워 뒀어요. 위 [지금]에서 넣을 수 있어요. 지금과의 차이는 그대로 볼 수 있어요.`}</li> : null}
        {unknown.length > 0 ? <li>{`${unknown.join(' · ')}${josa(unknown.at(-1)!, '은/는')} 지금 값을 몰라 얼마가 바뀌는지 셈하지 못했어요.`}</li> : null}
        {idle.length > 0 ? <li>늘어날 환자를 적지 않은 가정({idle.join(' · ')})은 비용만 늘려요. 사람이나 방을 늘린다고 환자가 저절로 는다고 보지 않아요.</li> : null}
        <li>세금 · 대출 원금 · 할부 이자는 넣지 않았어요.</li>
      </ul>
    </Panel>
  )
}
