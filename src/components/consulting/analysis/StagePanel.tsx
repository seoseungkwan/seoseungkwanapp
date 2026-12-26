'use client'

import { useMemo } from 'react'
import { Viz } from '@/components/stats/board/viz/Viz'
import { ds } from '@/components/ui/classes'
import { stageOf } from '@/lib/consulting/stage'
import type { ClinicInput } from '@/types/consulting'
import { BasisTag, Evidence, Panel, SubTitle } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { LIST, Notes, PLAIN, toMan } from './common'

// 성장 단계와 근거(AC-13221.3). 개원일을 모르면 단계를 정하지 않고 읽은 자료의 첫날부터 본 흐름만 보인다

export function StagePanel({ input }: { input: ClinicInput }) {
  const stage = useMemo(() => stageOf(input), [input])
  const { trend } = stage
  return (
    <Panel
      title="성장 단계"
      action={
        <>
          {stage.name ? <span className={ds.chip.accent}>{stage.name}</span> : null}
          <BasisTag basis="estimate" />
          {stage.since?.from === 'typed' ? null : (
            <GoLink href="/consulting/work" clinicId={input.clinic.id} look="button">
              개원일 적기
            </GoLink>
          )}
        </>
      }
    >
      <p className="text-body text-st-ink">{stage.text}.</p>
      <div className="mt-4 grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 gap-y-5">
        <div className="min-w-0">
          {'why' in trend ? (
            <p className="text-small text-st-ink-2">{trend.why}</p>
          ) : (
            <>
              <SubTitle>{trend.key === 'visits' ? '달마다 하루 평균 내원' : '달마다 하루 평균 매출'}</SubTitle>
              <div className="mt-2">
                <Viz
                  viz={{
                    kind: 'lines',
                    labels: trend.months.map((m) => `${Number(m.month.slice(5))}월`),
                    series: [{ name: '하루 평균', values: trend.months.map((m) => (trend.key === 'revenue' ? toMan(m.perDay) : m.perDay)) }],
                    unit: trend.key === 'revenue' ? '만원' : '명',
                  }}
                  size="M"
                  ctx={PLAIN}
                  mode="stats"
                  readOnly
                  narrow
                />
              </div>
            </>
          )}
        </div>
        <div className="min-w-0">
          <SubTitle>근거</SubTitle>
          <div className="mt-2">
            <Evidence rows={stage.evidence} />
          </div>
          <div className="mt-4">
            <SubTitle>함께 확인해 볼 것</SubTitle>
            <ul className={`mt-1 ${LIST} text-small text-st-ink-2`}>
              {stage.checks.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <Notes lines={[stage.rule]} />
    </Panel>
  )
}
