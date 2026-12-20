'use client'

import { useMemo, type ReactNode } from 'react'
import { absenceOf, type AbsenceGap, type AbsenceRow } from '@/lib/consulting/absence'
import { oneText } from '@/lib/consulting/metrics'
import { rangeText } from '@/lib/consulting/period'
import type { ClinicInput } from '@/types/consulting'
import { BasisTag, Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { gapPeople, gapWon, LIST, Notes, OnlyHint } from './common'

// 원장님이 쉰 날의 영향(AC-13221.2): 같은 요일 앞뒤 4주의 보통 날과 견준 하루 평균 차이. 쉬는 날이 적어서 고른 기간이 아니라
// 읽은 기간 전체의 휴무를 본다. 5일이 안 되면 '참고만'

const num = (name: string) => ({ name, num: true })
const rate = (gap: AbsenceGap) => (gap.rate === null ? '' : ` (${oneText(gap.rate)}%)`)
const people = (gap: AbsenceGap | null) => (gap === null ? '–' : `${gapPeople(gap.gap)}${rate(gap)}`)
const won = (gap: AbsenceGap | null) => (gap === null ? '–' : `${gapWon(gap.gap)}${rate(gap)}`)

function skippedText({ name, skipped }: AbsenceRow): string | null {
  const parts = [
    skipped.half > 0 ? `반차 ${skipped.half}일` : null,
    skipped.shared > 0 ? `다른 원장님과 함께 쉰 ${skipped.shared}일` : null,
    skipped.unknown > 0 ? `숫자가 안 들어온 ${skipped.unknown}일` : null,
    skipped.noNormal > 0 ? `견줄 보통 날이 모자란 ${skipped.noNormal}일` : null,
  ].filter(Boolean)
  return parts.length === 0 ? null : `${name}: ${parts.join(' · ')}은 뺐어요.`
}

function cellsOf(name: string, effect: AbsenceRow['effect']): ReactNode[] {
  if ('why' in effect) return [name, '–', '–', '–', '–', '–', '–']
  return [
    name,
    <span key="days" className="inline-flex items-center justify-end gap-1.5">
      {effect.days}일{effect.few ? <OnlyHint /> : null}
    </span>,
    people(effect.visits),
    won(effect.revenue),
    people(effect.fresh),
    effect.total.revenue === null ? '–' : gapWon(effect.total.revenue),
    'why' in effect.covered ? '–' : `하루 ${oneText(effect.covered.n)}명쯤`,
  ]
}

/** 표에 못 적는 말: 문장 · 어림 · 의원도 문을 닫은 날, 못 세었으면 까닭 */
function lineOf({ name, effect }: AbsenceRow): string {
  if ('why' in effect) return `${name} — ${effect.why}.`
  const cover = 'why' in effect.covered ? '' : ` ${effect.covered.text}.`
  const closed = effect.closedDays > 0 ? ` 이 가운데 ${effect.closedDays}일은 의원도 문을 닫았어요.` : ''
  return `${name} — ${effect.text}.${cover}${closed}`
}

export function AwayPanel({ input }: { input: ClinicInput }) {
  const away = useMemo(() => absenceOf(input), [input])
  const { from, to } = input.series
  return (
    <Panel title="원장님이 쉰 날" desc={`쉬는 날은 드물어서 고른 기간이 아니라 ${rangeText({ from, to })}을 다 봐요`} action={<BasisTag basis="estimate" />}>
      {'why' in away ? (
        <p className="text-body text-st-ink-2">{away.why}. 예약 탭에 원장님 휴무를 적으면 여기에서 견줘요.</p>
      ) : (
        <>
          <ScreenTable
            caption="원장님이 쉰 날과 보통 날의 하루 평균 차이"
            head={['원장님', num('견준 쉰 날'), num('하루 내원 차이'), num('하루 매출 차이'), num('하루 신환 차이'), num('모두 더한 매출 차이'), num('다른 원장님이 본 환자')]}
            rows={[
              ...away.rows.map((row) => ({ key: row.doctorId, cells: cellsOf(row.name, row.effect) })),
              ...(away.rows.length > 1 ? [{ key: 'all', cells: cellsOf('쉰 날 모두', away.all) }] : []),
            ]}
          />
          <ul className={`mt-3 ${LIST} text-body text-st-ink-2`}>
            {away.rows.map((row) => (
              <li key={row.doctorId}>{lineOf(row)}</li>
            ))}
          </ul>
          <div className="mt-4 border-t border-st-line pt-4">
            <SubTitle>함께 확인해 볼 것</SubTitle>
            <ul className={`mt-1 ${LIST} text-small text-st-ink-2`}>
              {away.checks.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <Notes lines={[...away.caveats, ...away.rows.map(skippedText)]} />
        </>
      )}
    </Panel>
  )
}
