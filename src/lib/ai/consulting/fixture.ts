import { groupKey } from '@/components/stats/treatmentView'
import type { RxLineTotals } from '@/lib/analytics/board/rx'
import { makeCost, makeFacts, makeInput, makeMonth, makeSeries, makeTask } from '@/lib/consulting/fixtures'
import type { ReportArgs } from '@/lib/consulting/report'
import type { ClinicInput, MonthDoctor } from '@/types/consulting'
import type { StatsRxGroup } from '@/types/rxGroups'

// 시험용 가짜 자료(앱 코드에서 부르지 않는다). 이름과 숫자는 모두 지어낸 것이다.
// 사람이 적은 글 칸마다 '표식…'을 심고, 이름이 보고서 글에 들어가는 신호 셋(원장님 재방문 · 치료 건수 · 안 온 예약)이 나오게 만든다

export const TODAY = '2026-12-13'
export const MONTH = '2026-11'
export const NAMES = ['가나정형외과', '가나', '다라의원', '다라', '마바의원', '마바', '사아의원', '사아', '자차의원', '자차', '김가나', '이다라', '박마바']
export const FREE_TEXT = ['표식치료', '표식예약', '표식담당', '표식상권', '표식메모', '표식비용', '표식제목', '표식자세히', '표식책임', '표식결과']

const GROUP: StatsRxGroup = { id: 'g1', name: '표식치료', codes: ['MM301'], sortOrder: 1 }
const KEY = groupKey(GROUP.codes, GROUP)
const lineOf = (visits: number): RxLineTotals =>
  ({ patients: visits, newPatients: 0, visits, returning: 0, prevVisits: null, cohort: 0, back7: 0, back14: 0, back30: 0, once: 0 })
const revisit = (n: number, d30: number): MonthDoctor['revisit'] => ({ n, d7: 0, d14: 0, d30, later: 0 })

function clinic(id: string, name: string, doctor: string, size = 1): ClinicInput {
  const own = id === 'hosp-a'
  const series = makeSeries({
    id, from: '2025-10-01', to: '2026-12-12',
    day: () => ({ visits: Math.round(100 * size), fresh: 20, revenue: Math.round(5_000_000 * size), cohort: 20, back7: 8, back14: 9, back30: 10 }),
  })
  return makeInput({
    clinic: { id, name, own, region: '부산' },
    series: { ...series, appts: series.days.map((d) => ({ day: d.day, kindId: 'k1', kind: '표식예약', n: 10, came: 8, noshow: own && d.day >= '2026-11-01' ? 3 : 1, cancel: 0, moved: 0 })) },
    facts: makeFacts({ id, doctors: [{ id: '1', name: doctor }], groups: [GROUP] }),
    months: ['2026-08', '2026-09', '2026-10', '2026-11'].map((month) => {
      const last = own && month === MONTH
      return makeMonth(
        month,
        [{ name: doctor, key: 'd:1', patients: 900, fresh: 200, visits: 1800, revisit: revisit(60, last ? 18 : 36) }, ...(own ? [{ name: '이다라', key: 'd:2', patients: 500, fresh: 100, visits: 700, revisit: revisit(60, 36) }] : [])],
        { lines: { [KEY]: lineOf(last ? 100 : 300) }, mix: { [KEY]: [last ? 100 : 300, last ? 3_000_000 : 9_000_000] } },
      )
    }),
    info: { id, manager: '표식담당', openedOn: '2020-03-02', district: '표식상권', doctors: null, beds: null, rooms: null, memo: '표식메모' },
    costs: [makeCost('2026-01', { id, note: '표식비용', rent: 8_000_000 })],
    today: TODAY,
  })
}

export function namedArgs(): Pick<ReportArgs, 'input' | 'others' | 'tasks'> {
  const task = (id: string, over: Parameters<typeof makeTask>[0]) => makeTask({ id, clinicId: 'hosp-a', title: '표식제목', detail: '표식자세히', owner: '표식책임', verdictNote: '표식결과', ...over })
  return {
    input: clinic('hosp-a', '가나정형외과의원', '김가나'),
    others: [clinic('hosp-b', '다라의원', '박마바', 1.1), clinic('hosp-c', '마바의원', '박마바', 0.9), clinic('hosp-d', '사아의원', '박마바', 1.05), clinic('hosp-e', '자차의원', '박마바', 0.95)],
    tasks: [
      task('t1', { due: '2026-12-20' }),
      task('t2', { title: '표식제목 3개 바꾸기', status: 'done', doneOn: '2026-11-20', startedOn: '2026-09-21', metric: 'openDays', verdict: 'partial' }),
      task('t3', { clinicId: 'hosp-b', title: '표식제목 남의 과제' }),
    ],
  }
}
