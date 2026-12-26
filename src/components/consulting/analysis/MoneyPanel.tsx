'use client'

import { useMemo } from 'react'
import { Viz } from '@/components/stats/board/viz/Viz'
import { fmtMetric, wonShort } from '@/lib/consulting/metrics'
import type { ClinicInput } from '@/types/consulting'
import type { NumUnit } from '@/types/statsBoard'
import { Empty, Panel, SubTitle } from '../parts/cards'
import { ScreenTable } from '../parts/DataTable'
import { GoLink } from '../parts/GoLink'
import { monthName, moneyRows } from './calc'
import { Notes, PLAIN, toMan } from './common'

// 사람과 돈(AC-13211.5): 다 찬 최근 열두 달의 인건비 · 인건비율 · 직원 1인당 매출 · 원장님 1인당 매출.
// 급여는 달 단위라 고른 기간과 상관없이 달마다 보인다. 급여를 안 넣은 달은 0이 아니라 '–'

const num = (name: string) => ({ name, num: true })

export function MoneyPanel({ input }: { input: ClinicInput }) {
  const rows = useMemo(() => moneyRows(input), [input])
  const paid = rows.some((r) => r.labor !== null)
  const typed = rows.some((r) => r.labor?.from === 'typed')
  const chart = (title: string, values: (number | null)[], unit: NumUnit) =>
    values.filter((v) => v !== null).length < 2 ? null : (
      <div className="min-w-0">
        <SubTitle>{title}</SubTitle>
        <div className="mt-2">
          <Viz viz={{ kind: 'lines', labels: rows.map((r) => `${Number(r.month.slice(5))}월`), series: [{ name: title, values }], unit }} size="M" ctx={PLAIN} mode="stats" readOnly narrow />
        </div>
      </div>
    )
  return (
    <Panel title="사람과 돈" desc="급여는 달마다 적으니 고른 기간과 상관없이 다 찬 최근 열두 달을 봐요">
      {paid ? null : (
        <div className="mb-4">
          <Empty
            title="인건비를 몰라서 인건비율은 비어 있어요"
            text="그 의원 직원 탭에 급여가 없어요. 업무관리의 의원 정보에 한 달 직원 급여를 적으면 여기서 셈해요."
            action={
              <GoLink href="/consulting/work" clinicId={input.clinic.id} look="button">
                비용 넣기
              </GoLink>
            }
          />
        </div>
      )}
      {rows.length === 0 ? (
        <Empty title="다 찬 달의 매출이 아직 없어요" text="한 달이 다 지나면 그 달 줄이 생겨요." />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 not-print:max-md:grid-cols-1 gap-x-8 gap-y-5">
            {chart('인건비율', rows.map((r) => r.ratio), '%')}
            {chart('직원 1인당 매출(만 원)', rows.map((r) => toMan(r.perStaff)), '만원')}
          </div>
          <ScreenTable
            caption="달마다 사람과 돈"
            head={['달', num('매출'), num('인건비'), num('인건비율'), num('직원'), num('직원 1인당 매출'), num('원장님'), num('원장님 1인당 매출')]}
            rows={[...rows].reverse().map((r) => ({
              key: r.month,
              cells: [
                monthName(r.month),
                fmtMetric('revenue', r.revenue),
                r.labor === null ? '–' : `${wonShort(r.labor.won)}${r.labor.from === 'typed' ? '(적은 값)' : ''}`,
                fmtMetric('laborRatio', r.ratio),
                r.staff === null ? '–' : `${r.staff}명`,
                fmtMetric('revenuePerStaff', r.perStaff),
                r.doctors === null ? '–' : `${r.doctors}명`,
                fmtMetric('revenuePerDoctor', r.perDoctor),
              ],
            }))}
          />
        </>
      )}
      <Notes
        lines={[
          '인건비는 직원 급여에 회사 부담금을 더한 금액이고, 원장님 급여는 넣지 않아요.',
          '직원 수는 그 달 마지막 날의 정규 · 계약 직원이고 시간제는 빼고 세요.',
          typed && '‘적은 값’은 급여 대신 업무관리에 적어 둔 한 달 금액이에요. 새로 적기 전까지 다음 달에도 같은 값을 써요.',
          paid && rows.some((r) => r.labor === null) && '인건비가 ‘–’인 달은 급여를 아직 넣지 않은 달이에요. 0원이라는 뜻은 아니에요.',
        ]}
      />
    </Panel>
  )
}
