import { describe, expect, it } from 'vitest'
import { addMonths, monthRange } from '@/lib/analytics/dates'
import type { ClinicInput, ReportAudience, ReportBody } from '@/types/consulting'
import { makeCost, makeFacts, makeInput, makeMonth, makeSeries, makeTask } from './fixtures'
import { fmtMetric, metricOf } from './metrics'
import { buildReport, strayNumbers, type ReportArgs } from './report'

const TODAY = '2026-12-13'
const MONTH = '2026-11'
/** 11월부터 내원 · 신환이 줄어드는 의원 */
const clinic = (id: string, name: string, drop = 1, size = 1): ClinicInput =>
  makeInput({
    clinic: { id, name, own: id === 'a', region: '부산' },
    series: makeSeries({
      id, from: '2025-10-01', to: '2026-12-12',
      day: (d) => {
        const k = size * (d >= '2026-11-01' ? drop : 1)
        const wave = Number(d.slice(8)) % 3
        return { visits: Math.round((100 + wave) * k), fresh: Math.round(10 * k), revenue: Math.round((5_000_000 + wave * 10_000) * k), cohort: 10, back7: 3, back14: 4, back30: d >= '2026-10-12' ? 3 : 6 }
      },
    }),
    facts: makeFacts({ id, doctors: [{ id: `${id}1`, name: id === 'a' ? '김가나' : '박다른' }], pay: ['2026-09', '2026-10', '2026-11'].map((month) => ({ month, staff: 30_000_000, employer: 3_000_000, byJob: {} })) }),
    costs: [makeCost('2026-01', { id, rent: 8_000_000, mgmt: 1_000_000, interest: 0, lease: 0, material: 12_000_000, outsourcing: 0, other: 0, doctorPay: 25_000_000 })],
    months: ['2026-09', '2026-10', '2026-11'].map((m) => makeMonth(m, [{ name: id === 'a' ? '김가나' : '박다른', key: `d:${id}1`, patients: 900, fresh: 200, visits: 2000 }])),
    info: { id, manager: null, openedOn: null, district: null, doctors: null, beds: null, rooms: null, memo: '부장만 보는 메모예요' },
    today: TODAY,
  })
const A = clinic('a', '가나정형외과', 0.7)
const OTHERS = [clinic('b', '다라의원', 1, 1.1), clinic('c', '마바의원', 1, 0.9), clinic('d', '사아의원', 1, 1.05), clinic('e', '자차의원', 1, 0.95)]
const TASKS = [
  makeTask({ id: 't1', clinicId: 'a', title: '예약 전날 안내 문자 보내기', owner: '실장', due: '2026-12-20', detail: '다라의원에서 하던 방법' }),
  makeTask({ id: 't2', clinicId: 'a', title: '점심 접수 순서 바꾸기', status: 'done', doneOn: '2026-11-20', startedOn: '2026-09-21', metric: 'visitsPerDay', verdict: 'partial', verdictNote: '부장 결과 메모' }),
  makeTask({ id: 't3', clinicId: 'a', title: '다라의원처럼 안내판 달기', due: '2026-12-28' }),
  makeTask({ id: 't9', clinicId: 'b', title: '남의 과제' }),
]
const made = (audience: ReportAudience, over: Partial<ReportArgs> = {}): ReportBody => buildReport({ input: A, others: OTHERS, tasks: TASKS, month: MONTH, audience, ...over })
const textOf = (r: ReportBody) => JSON.stringify(r.sections)
const part = (r: ReportBody, kind: string) => r.sections.find((s) => s.kind === kind)!

describe('보고서 짓기(buildReport)', () => {
  it('AC-13219.1: AI 없이도 요약 · 문제 · 원인 · 확인할 것 · 개선 방법 · 다음 달 계획 · 지난 과제가 채워진다', () => {
    for (const audience of ['internal', 'owner'] as const) {
      const r = made(audience)
      for (const kind of ['kpi', 'summary', 'problems', 'causes', 'checks', 'actions', 'plan', 'past']) expect(part(r, kind).items.length, `${audience} ${kind}`).toBeGreaterThan(0)
      expect(part(r, 'problems').items).toHaveLength(3)
      expect(r.evidence.length).toBeGreaterThan(8)
      expect(r.ai).toBe(false)
    }
    const r = made('internal')
    expect(part(r, 'plan').items.some((i) => i.text.includes('예약 전날 안내 문자') && i.sub?.includes('실장'))).toBe(true)
    expect(part(r, 'past').items.some((i) => i.text.includes('점심 접수 순서') && i.sub?.includes('일부'))).toBe(true)
    expect(textOf(r)).not.toContain('남의 과제')
  })
  it('AC-13219.1: 개선 방법은 급한 차례이고, 환자를 더 오게 하라는 말이 없다', () => {
    const r = made('internal')
    expect(part(r, 'actions').items[0]!.sub).toContain('가장 먼저')
    expect(textOf(r)).not.toMatch(/늘리세요|더 오게|더 받게/)
  })
  it('AC-13219.2, AC-21703.1: 보고서 하나에 의원 이름이 든 비교 · 추정 금액 · 예상 질문이 있다', () => {
    const r = made('internal')
    expect(JSON.stringify(part(r, 'peers'))).toContain('다라의원')
    expect(JSON.stringify(part(r, 'problems'))).toContain('추정')
    const qna = part(r, 'qna')
    expect(qna.items.length).toBeGreaterThanOrEqual(3)
    expect(qna.items.every((q) => q.text.endsWith('?') && (q.sub ?? '').length > 0)).toBe(true)
    // AC-21703.1: 같은 보고서에 의원 이름이 나오므로 이름을 말하지 않는다는 답은 두지 않는다
    expect(textOf(r)).not.toContain('말씀드리지 않아요')
  })
  it('AC-13219.2: 원장님용에는 다른 의원 이름 · 부장 메모 · 내부 점수 · 추정 손실이 없다', () => {
    const r = made('owner')
    const all = JSON.stringify(r)
    for (const word of ['다라의원', '마바의원', '사아의원', '자차의원', '박다른', '부장', '메모', '점수', '상위 25%']) expect(all, word).not.toContain(word)
    expect(r.sections.some((s) => s.kind === 'qna')).toBe(false)
    expect(JSON.stringify(part(r, 'problems'))).not.toContain('추정')
    expect(JSON.stringify(part(r, 'peers'))).toContain('비슷한 의원')
    expect(part(r, 'plan').items.some((i) => i.text === '다른 의원처럼 안내판 달기')).toBe(true)
  })
  it('AC-13219.5: 글에 나오는 숫자는 모두 그 줄이 가리키는 근거에 있고, 근거는 지표 셈과 같다', () => {
    for (const month of [MONTH, '2026-10', '2026-12']) {
      for (const audience of ['internal', 'owner'] as const) {
        const r = made(audience, { month })
        const ids = new Set(r.evidence.map((e) => e.id))
        for (const item of r.sections.flatMap((s) => s.items)) {
          expect(item.refs.every((id) => ids.has(id))).toBe(true)
          expect([item.text, item.sub, strayNumbers(item, r.evidence).join()]).toEqual([item.text, item.sub, ''])
        }
      }
    }
    const r = made('internal')
    const revenue = metricOf('revenue', A, monthRange(MONTH))
    expect(r.evidence.find((e) => e.label === '11월 매출')).toMatchObject({ value: fmtMetric('revenue', revenue.value), basis: 'actual' })
    const item = r.sections.flatMap((s) => s.items).find((i) => i.refs.length > 0)!
    expect(strayNumbers({ ...item, text: `${item.text} 77.7% 좋아져요` }, r.evidence)).toEqual(['77.7'])
  })
  it('AC-13219.1: 자료가 없으면 숫자를 지어내지 않고 무엇이 없는지 적는다', () => {
    const empty = makeInput({ series: makeSeries({ from: '2025-10-01', to: '2026-12-12', day: () => null }), facts: null, today: TODAY })
    const r = buildReport({ input: empty, others: [], tasks: [], month: MONTH, audience: 'internal' })
    expect(textOf(r)).not.toMatch(/ 0원| 0명/)
    expect(part(r, 'summary').items[0]!.text).toMatch(/아직/)
    expect(part(r, 'past').items[0]!.text).toContain('아직')
  })
  it('AC-13205.3, AC-13206.3: 앞 달 숫자가 빠졌으면 늘었다고 쓰지 않고 빠진 날을 적는다', () => {
    const flat = clinic('a', '가나정형외과', 1)
    const hole = { ...flat, series: { ...flat.series, days: flat.series.days.filter((d) => d.day < '2026-10-01' || d.day > '2026-10-15') } }
    const r = made('owner', { input: hole })
    const revenue = part(r, 'kpi').items.find((i) => i.id === 'kpi:revenue')!
    expect(revenue.sub).toContain('숫자가 안 들어온 날')
    expect(textOf(r)).not.toMatch(/10월보다 \d+% 늘었어요|문 연 날이 \d+일 늘어|11일 많아요/)
    expect(part(r, 'causes').items.some((i) => i.text.includes('숫자가 안 들어온 날'))).toBe(true)
    for (const item of r.sections.flatMap((s) => s.items)) expect([item.text, strayNumbers(item, r.evidence).join()]).toEqual([item.text, ''])
  })
  it('AC-13219.2: 숫자를 못 읽은 의원의 이름도 원장님용에서 가린다', () => {
    const r = made('owner', { tasks: [makeTask({ id: 't5', clinicId: 'a', title: '하하의원처럼 안내 문자 보내기', due: '2026-12-20' })], clinics: [{ id: 'z', name: '하하의원', own: false, region: '부산' }] })
    expect(JSON.stringify(r)).not.toContain('하하의원')
    expect(part(r, 'plan').items.some((i) => i.text.startsWith('다른 의원처럼'))).toBe(true)
  })
  it('AC-13219.4: 열두 달 흐름 숫자가 함께 있고 모르는 달은 비운다', () => {
    const r = made('owner')
    expect(r.trend).toHaveLength(12)
    expect(r.trend!.at(-1)).toMatchObject({ month: MONTH, revenue: metricOf('revenue', A, monthRange(MONTH)).value })
    expect(r.trend![0]!.month).toBe(addMonths(MONTH, -11))
    const short = made('owner', { input: { ...A, series: { ...A.series, days: A.series.days.filter((d) => d.day >= '2026-06-01') } } })
    expect(short.trend![0]).toMatchObject({ revenue: null, visits: null })
  })
})
