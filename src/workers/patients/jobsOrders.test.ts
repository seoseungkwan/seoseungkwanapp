import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { prepareSchedule } from '@/lib/patients/followup'
import { buildFollowup, filterFollowup } from './jobs'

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
    ['적은 날', '2026-12-01', ['2026-12-02', '2026-12-15']],
    ['첫날 당일', '2026-12-02', ['2026-12-02', '2026-12-15']],
    ['첫날이 지나면 남은 날짜', '2026-12-03', ['2026-12-15']],
    ['모두 지나면 없음(지난 예정을 켜면 보임)', '2026-12-20', []],
  ])('AC-14803.1 예정이 둘이면 날짜마다 한 줄이다: %s', (_why, today, want) => {
    const view = build({ '900001': [['2026-12-01', '2주뒤 s/o', '내일 드레싱']] }, {}, today)
    expect(view.rows.map((row) => [row.key, row.next])).toEqual([
      ['f|9000011|900001|2026-12-02', '2026-12-02'],
      ['f|9000011|900001|2026-12-15', '2026-12-15'],
    ])
    const shown = (includePast: boolean) => filterFollowup(view, { kind: '', includeCond: false, includePast }).rows.map((row) => row.next)
    expect(shown(false)).toEqual(want)
    expect(shown(true)).toEqual(['2026-12-02', '2026-12-15'])
  })

  it('AC-14803.1 같은 날 예정이 둘이면 주사 줄 하나다', () => {
    const view = build({ '900001': [['2026-12-01', '2주뒤 주사'], ['2026-12-08', '1주뒤 PT']] })
    expect(view.rows.map((row) => [row.next, row.evidence])).toEqual([['2026-12-15', '2주뒤 주사']])
  })

  it.each([
    ['안 오시면 추후 줄이 보인다', [['2026-12-01', '추후 재내원', '내일 드레싱']], '2026-12-05', ['추후 재내원']],
    ['앞날 예정이 있으면 숨는다', [['2026-12-01', '추후 재내원', '2주뒤 드레싱']], '2026-12-05', []],
    ['조건부만 있으면 보인다', [['2026-12-01', '아프면 1주뒤 재내원', '추후 MBB 예정']], '2026-12-05', ['추후 MBB 예정']],
    ['진료 지시가 치료 예약보다 먼저다', [['2026-12-01', '3주간격 주사'], ['2026-12-03', 'PT', '주2회 PT']], '2026-12-05', ['3주간격 주사']],
  ] as [string, Visit[], string, string[]][])('AC-14803.1 날짜 미정: %s', (_why, visits, today, want) => {
    expect(build({ '900001': visits }, {}, today).undecided.map((row) => row.evidence)).toEqual(want)
  })

  it.each([
    ['오늘 물리치료 예약, 내일 주사', [['2026-12-01', '2주뒤 주사'], ['2026-12-07', '1주뒤 PT']]],
    ['내일 드레싱과 모레 주사를 어제 적음', [['2026-12-13', '모레 주사', '내일 드레싱']]],
  ] as [string, Visit[]][])('AC-14803.3 [내일]로 골라도 보이고 복사 글에 있다: %s', (_why, visits) => {
    const out = filterFollowup(build({ '900001': visits }), { kind: '', from: '2026-12-15', to: '2026-12-15', includeCond: false, includePast: false })
    expect(out.rows.map((row) => [row.next, row.visitKind])).toEqual([['2026-12-15', '주사']])
    expect(out.copy.list).toContain('가상환자900001')
  })

  it('AC-14803.1 확실한 예정이 지났고 물리치료 예약이 남았으면 남은 것을 본다', () => {
    const view = build({ '900001': [['2026-12-01', '2주뒤 주사'], ['2026-12-11', '1주뒤 PT']] }, {}, '2026-12-16')
    expect(filterFollowup(view, { kind: '', includeCond: false, includePast: false }).rows.map((row) => row.next)).toEqual(['2026-12-18'])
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

const THERAPY = ['PT', '견인 PT', '도수치료', 'ESWT 2회', '물리치료']
const ONSET = ['11월 초부터 무릎 통증', '10월 말 넘어짐'] // 옛 계산은 날짜 미정으로 읽었지만 지시가 아니다(AC-14801.8)
const NOISE = ['무릎 통증 VAS 7/10', 'L-spine MBB', 'TPI', '진단서', 'dressing', '호전됨', '아라간 3차', '약만', '수요일 주사 효과 없음', '금요일 주사 취소', '3월 5일 MBB', 's/p ACLR 6주차', ...ONSET]
const PLANS: [line: string, days: number][] = [
  ['1주뒤 2차주사', 7],
  ['2주뒤 재내원', 14],
  ['3주 뒤 f/u', 21],
  ['이틀뒤 드레싱', 2],
  ['한달뒤 xr f/u', 28],
  ['10일 뒤 s/o', 10],
  ['내일 주사', 1],
  ['1주뒤 골절부위 xr f/u', 7],
  ['내일 수술부위 드레싱', 1],
  ['1주뒤 충격파', 7],
  ['1주뒤 PT', 7],
]
const OTHERS = ['추후 재내원', '12월 중순 f/u', '1월 초 f/u', '아프면 1주뒤 재내원', '2주뒤 아프면 재내원', '필요시 재내원', '3주간격 주사', '아라간 1차', '수술 2주뒤 f/u', '수술 후 4주, 2주뒤 xr f/u', 's/p ACLR, 2주뒤 f/u', '다음주 화 재내원', '금요일 2차']
const orderLines = new Set([...PLANS.map(([text]) => text), ...OTHERS])

describe('AC-14803.2 조용히 빠지는 환자가 없다', () => {
  it('AC-14803.2 옛 계산으로 기본 화면에 보이던 분은 새 화면에도 보인다(지어낸 환자 4,000명)', () => {
    const next = random(20261214)
    const pick = <T,>(list: readonly T[]) => list[next(list.length)]
    const line = () => (next(100) < 35 ? pick(PLANS)[0] : next(100) < 30 ? pick(OTHERS) : next(2) ? pick(THERAPY) : pick(NOISE))
    const patients: Record<string, Visit[]> = {}
    for (let n = 0; n < 4000; n += 1) {
      const visits: Visit[] = []
      let day = addDays(TODAY, -1 - next(28))
      for (let i = 1 + next(4); i > 0 && day <= TODAY; i -= 1) {
        visits.push([day, ...Array.from({ length: 1 + next(3) }, line)])
        day = addDays(day, next(8))
      }
      patients[String(900001 + n)] = visits
    }
    const view = build(patients)
    const shown = filterFollowup(view, { kind: '', includeCond: false, includePast: false })
    const rows = new Set(shown.rows.map((row) => `${row.chart}|${row.next}`))
    const charts = new Set([...shown.rows, ...shown.undecided].map((row) => row.chart))
    const chart = [HEAD, ...Object.entries(patients).flatMap(([no, visits]) => visits.flatMap(([date, ...lines], i) => lines.map((text) => [`${no}${i + 1}`, no, '가상', text, date])))]
    const lost: string[] = []
    const moved: string[] = []
    let old = 0
    for (const [no, visit] of Object.entries(prepareSchedule(chart).latest)) {
      const { dateStr, sortDate, kind, evidence } = visit.next
      const ahead = sortDate !== null && kind === '예정' && sortDate >= TODAY
      if (!ahead && !(dateStr && sortDate === null)) continue
      // '필요시 재내원'은 꼭 오라는 말이 아니다. 같은 글의 다른 지시를 가리던 줄은 견주지 않는다(AC-14801.2)
      if (kind === '조건부' && visit.lines.some((text) => text !== evidence && orderLines.has(text))) continue
      if (ONSET.includes(evidence)) continue
      old += 1
      // '금요일 2차'를 직접 적은 아라간 1차는 자동 1주 뒤 대신 그 금요일이다(AC-14801.3). 금요일에 안 오셨으면 지난 예정이다
      if (evidence.endsWith('(자동)') && visit.lines.includes('금요일 2차')) continue
      if (!charts.has(no)) lost.push(`${no} ${dateStr} ${JSON.stringify(patients[no])}`)
      // 수술 날에서 센 날짜는 다른 지시가 있으면 명단 날짜에서 빠지고 날짜 미정에 있다(AC-14801.5)
      if (ahead && evidence !== '수술 2주뒤 f/u' && !rows.has(`${no}|${sortDate}`)) moved.push(`${no} ${dateStr} ${JSON.stringify(patients[no])}`)
    }
    expect(old).toBeGreaterThan(1000)
    expect(lost).toEqual([])
    expect(moved).toEqual([])
    expect(new Set(view.rows.map((row) => row.key)).size).toBe(view.rows.length)
    expect(new Set(view.rows.map((row) => `${row.chart}|${row.next}`)).size).toBe(view.rows.length)
  })

  it('AC-14803.2 확실한 예정이 오늘 이후로 남은 환자 600명은 기본 화면에 있고, 물리치료만 받고 갔으면 날짜도 같다', () => {
    const next = random(1214)
    const pick = <T,>(list: readonly T[]) => list[next(list.length)]
    const doctor = PLANS.filter(([line]) => !/충격파|PT/.test(line))
    const patients: Record<string, Visit[]> = {}
    const must: string[] = [] // 빠지면 안 되는 사람
    const exact = new Map<string, string>() // 뒤에 물리치료만 받아 날짜까지 같아야 하는 사람
    for (let n = 0; must.length < 600; n += 1) {
      const no = String(900001 + n)
      const visits: Visit[] = []
      let day = addDays(TODAY, -29 + next(20))
      for (let i = next(3); i > 0; i -= 1) {
        visits.push([day, pick(NOISE), ...(next(2) ? [pick(PLANS)[0]] : [])])
        day = addDays(day, 1 + next(6))
      }
      const [line, days] = pick(doctor)
      const order = day
      const due = addDays(order, days)
      visits.push(next(2) ? [order, pick(NOISE), line] : [order, line, pick(NOISE)])
      let onlyTherapy = true
      for (let i = next(4); i > 0; i -= 1) {
        day = addDays(day, 1 + next(5))
        if (day >= due || day > TODAY) break
        const therapy = next(3) > 0
        onlyTherapy &&= therapy
        // 치료실이 다음 치료를 적거나, 다시 본 진료에서 조건부만 적은 날도 섞는다
        visits.push([day, pick(therapy ? THERAPY : NOISE), ...(next(3) ? [] : [therapy ? '1주뒤 PT' : '아프면 1주뒤 재내원'])])
      }
      patients[no] = visits
      if (due < TODAY || order > TODAY) continue
      must.push(no)
      if (onlyTherapy) exact.set(no, due)
    }
    const shown = filterFollowup(build(patients), { kind: '', includeCond: false, includePast: false })
    const rows = new Set(shown.rows.map((row) => `${row.chart}|${row.next}`))
    const seen = new Set([...shown.rows, ...shown.undecided].map((row) => row.chart))
    const show = (no: string) => `${no}: ${JSON.stringify(patients[no])}`
    expect(must.filter((no) => !seen.has(no)).map(show)).toEqual([])
    expect(exact.size).toBeGreaterThan(200)
    expect([...exact].filter(([no, due]) => !rows.has(`${no}|${due}`)).map(([no]) => show(no))).toEqual([])
  })
})
