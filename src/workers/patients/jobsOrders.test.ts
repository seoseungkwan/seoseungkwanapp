import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { buildFollowup } from './jobs'

// F/U 명단이 차트 전체에서 남은 예정을 쓴다(specs/patients-keep-next REQ-14803). 자료는 모두 지어낸 값이다

const HEAD = ['내원번호', '차트번호', '환자명', '증상', '기록날짜']
const TODAY = '2026-12-14'
type Visit = [date: string, ...lines: string[]]

const build = (patients: Record<string, Visit[]>, marks: Record<string, string> = {}, today = TODAY) => {
  const chart = [HEAD]
  for (const [no, visits] of Object.entries(patients)) {
    visits.forEach(([date, ...lines], i) => lines.forEach((line) => chart.push([`${no}${i + 1}`, no, `가상환자${no}`, line, date])))
  }
  return buildFollowup([{ chart, rx: [['차트번호', '휴대폰'], ['900001', '010-0000-0001']] }], marks, today)
}

describe('AC-14803.1 F/U 명단', () => {
  it('AC-14803.1 물리치료를 받고 가도 지시를 적은 내원의 줄이 그대로이고 [연락함]이 풀리지 않는다', () => {
    const view = build({ '900001': [['2026-12-01', '2주뒤 주사'], ['2026-12-03', 'PT']] }, { 'f|9000011|900001|2026-12-15': '2026-12-02' })
    expect(view.undecided).toEqual([])
    expect(view.rows).toHaveLength(1)
    expect(view.rows[0]).toMatchObject({
      key: 'f|9000011|900001|2026-12-15',
      phone: '010-0000-0001',
      lastVisit: '2026-12-01',
      next: '2026-12-15',
      plan: '예정',
      visitKind: '주사',
      evidence: '2주뒤 주사',
      contacted: true,
    })
  })

  it.each([
    ['가까운 날부터', '2026-12-01', '2026-12-02'],
    ['첫날 당일', '2026-12-02', '2026-12-02'],
    ['첫날이 지나면 다음 날짜', '2026-12-03', '2026-12-15'],
    ['모두 지나면 놓친 첫 날짜', '2026-12-20', '2026-12-02'],
  ])('AC-14803.1 예정이 둘이면 오늘 이후 가장 가까운 것 하나다: %s', (_why, today, next) => {
    const view = build({ '900001': [['2026-12-01', '2주뒤 s/o', '내일 드레싱']] }, {}, today)
    expect(view.rows.map((row) => row.next)).toEqual([next])
  })

  it('AC-14803.1 확실한 예정이 지났고 물리치료 예약이 남았으면 남은 것을 본다', () => {
    const view = build({ '900001': [['2026-12-01', '2주뒤 주사'], ['2026-12-11', '1주뒤 PT']] }, {}, '2026-12-16')
    expect(view.rows.map((row) => row.next)).toEqual(['2026-12-18'])
  })

  it('AC-14803.1 먼저 다녀간 분과 날짜를 못 읽은 분은 날짜 미정에 근거와 함께 있다', () => {
    const view = build({
      '900001': [['2026-12-10', '1주뒤 2차주사'], ['2026-12-12', 'TPI']],
      '900002': [['2026-12-12', '3주간격 주사']],
    })
    expect(view.rows).toEqual([])
    expect(view.undecided.map((row) => [row.chart, row.lastVisit, row.evidence])).toEqual([
      ['900001', '2026-12-12', '1주뒤 2차주사 → 12-17 예정 · 12-12에 먼저 오심'],
      ['900002', '2026-12-12', '3주간격 주사'],
    ])
  })
})

it('AC-14803.1 먼저 다녀간 예정은 뒤에 다른 예정이 있어도 날짜 미정에 함께 보인다', () => {
  const view = build({ '900001': [['2026-12-01', '2주뒤 주사', '4주뒤 f/u'], ['2026-12-12', 'TPI']] })
  expect(view.rows.map((row) => row.next)).toEqual(['2026-12-29'])
  expect(view.undecided.map((row) => row.evidence)).toEqual(['2주뒤 주사 → 12-15 예정 · 12-12에 먼저 오심'])
})

// 씨앗이 같으면 늘 같은 차례(실패를 다시 볼 수 있게)
function random(seed: number) {
  let state = seed
  return (n: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return (state >> 8) % n
  }
}

describe('AC-14803.2 조용히 빠지는 환자가 없다', () => {
  const THERAPY = ['PT', '견인 PT', '도수치료', 'ESWT 2회', '물리치료']
  const NOISE = ['무릎 통증 VAS 7/10', 'L-spine MBB', 'TPI', '진단서', 'dressing', '호전됨', '아라간 3차']
  const PLANS: [line: string, days: number][] = [
    ['1주뒤 2차주사', 7],
    ['2주뒤 재내원', 14],
    ['3주 뒤 f/u', 21],
    ['이틀뒤 드레싱', 2],
    ['한달뒤 xr f/u', 28],
    ['10일 뒤 s/o', 10],
    ['내일 주사', 1],
  ]

  it('AC-14803.2 확실한 예정이 오늘 이후로 남은 환자 600명은 모두 명단이나 날짜 미정에 있다', () => {
    const next = random(20261214)
    const pick = <T,>(list: readonly T[]) => list[next(list.length)]
    const patients: Record<string, Visit[]> = {}
    const must: string[] = [] // 빠지면 안 되는 사람
    const exact = new Map<string, string>() // 뒤에 물리치료만 받아 날짜까지 같아야 하는 사람
    while (must.length < 600) {
      const no = String(900001 + Object.keys(patients).length)
      const visits: Visit[] = []
      let day = addDays(TODAY, -29)
      for (let i = next(3); i > 0; i -= 1) {
        visits.push([day, pick(NOISE), ...(next(2) ? [pick(PLANS)[0]] : [])])
        day = addDays(day, 1 + next(6))
      }
      const [line, days] = pick(PLANS)
      const order = day
      const due = addDays(order, days)
      visits.push(next(2) ? [order, pick(NOISE), line] : [order, line, pick(NOISE)])
      let onlyTherapy = true
      for (let i = next(4); i > 0; i -= 1) {
        day = addDays(day, 1 + next(5))
        if (day >= due || day > TODAY) break
        const therapy = next(3) > 0
        onlyTherapy &&= therapy
        visits.push([day, pick(therapy ? THERAPY : NOISE)])
      }
      patients[no] = visits
      if (due < TODAY || order > TODAY) continue
      must.push(no)
      if (onlyTherapy) exact.set(no, due)
    }
    const view = build(patients)
    const rows = new Map(view.rows.map((row) => [row.chart, row.next]))
    const seen = new Set([...rows.keys(), ...view.undecided.map((row) => row.chart)])
    const show = (no: string) => `${no}: ${JSON.stringify(patients[no])}`
    expect(must.filter((no) => !seen.has(no)).map(show)).toEqual([])
    expect(exact.size).toBeGreaterThan(200)
    expect([...exact].filter(([no, due]) => rows.get(no) !== due).map(([no]) => show(no))).toEqual([])
  })
})
