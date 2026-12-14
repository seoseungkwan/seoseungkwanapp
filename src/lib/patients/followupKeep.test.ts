import { describe, expect, it } from 'vitest'
import { buildFollowup } from '@/workers/patients/jobs'
import { parseFU, prepareSchedule } from './followup'

// 물리치료만 받은 날이 앞 예정을 지우지 않는다(specs/patients-keep-next). 자료는 모두 지어낸 값이다

const HEAD = ['내원번호', '차트번호', '환자명', '증상', '기록날짜']
type Visit = [date: string, ...lines: string[]]

// 한 사람의 내원들 → 83 표
const table = (...visits: Visit[]) => [
  HEAD,
  ...visits.flatMap(([date, ...lines], i) => (lines.length ? lines : ['']).map((line) => [`V${i + 1}`, '900001', '가상환자01', line, date])),
]
const latestOf = (...visits: Visit[]) => prepareSchedule(table(...visits)).latest['900001']

describe('REQ-14801 물리치료만 받은 내원', () => {
  it.each(['PT', 'pt', '견인 PT', '견인PT', '도수치료 2회', '물리치료', '물치', '충격파', 'ESWT 3회', 'PT + 재활'])(
    "AC-14801.1 '2주뒤 주사' 뒤에 '%s'만 받고 가도 예정이 남는다",
    (note) => {
      const visit = latestOf(['2026-12-01', '무릎 통증', '2주뒤 주사'], ['2026-12-03', note])
      expect(visit.visitNo).toBe('V1')
      expect(visit.date).toBe('2026-12-01')
      expect(visit.next.sortDate).toBe('2026-12-15')
    },
  )

  it('AC-14801.1 물리치료를 여러 번 받아도, 같은 날 받아도 예정이 남는다', () => {
    const visit = latestOf(['2026-12-01', '2주뒤 주사'], ['2026-12-01', 'PT'], ['2026-12-03', 'PT'], ['2026-12-07', '견인', 'PT'])
    expect(visit.visitNo).toBe('V1')
    expect(visit.next.sortDate).toBe('2026-12-15')
  })

  it('AC-14801.1 내원 목록(visits)은 그대로다', () => {
    const { visits } = prepareSchedule(table(['2026-12-01', '2주뒤 주사'], ['2026-12-03', 'PT']))
    expect(visits.map((v) => [v.visitNo, v.next.sortDate])).toEqual([
      ['V1', '2026-12-15'],
      ['V2', null],
    ])
  })

  it.each(['2026-12-15', '2026-12-16'])('AC-14801.2 예정일이거나 지난 날(%s)에 오면 마지막 내원을 본다', (day) => {
    const visit = latestOf(['2026-12-01', '2주뒤 주사'], [day, 'PT'])
    expect(visit.visitNo).toBe('V2')
    expect(visit.next.dateStr).toBe('')
  })

  it.each([
    ['주사 말', ['PT', 'TPI']],
    ['주사 말 한 줄', ['주사 PT']],
    ['다시 오라는 말', ['PT f/u']],
    ['스물한 글자', ['PT', '가'.repeat(19)]],
    ['물리치료 말이 없음', ['진단서']],
    ['영어 낱말 속의 pt', ['symptom']],
    ['글이 없음', []],
  ] as [string, string[]][])('AC-14801.3 뒤 내원이 물리치료만이 아니면 마지막 내원을 본다: %s', (_why, lines) => {
    const visit = latestOf(['2026-12-01', '2주뒤 주사'], ['2026-12-03', ...lines])
    expect(visit.visitNo).toBe('V2')
  })

  it('AC-14801.3 빈칸을 빼고 스무 글자까지는 물리치료만 받은 내원이다', () => {
    expect(latestOf(['2026-12-01', '2주뒤 주사'], ['2026-12-03', ' P T ', 'PT', '가 '.repeat(16)]).visitNo).toBe('V1')
  })

  it('AC-14801.3 새 날짜 지시가 있으면 새 지시를 본다', () => {
    const visit = latestOf(['2026-12-01', '2주뒤 주사'], ['2026-12-03', 'PT', '1주뒤 PT'])
    expect(visit.visitNo).toBe('V2')
    expect(visit.next.sortDate).toBe('2026-12-10')
  })

  it.each([
    ['추후 재내원', '미정'],
    ['12월 중순 f/u', '12월 중'],
  ])("AC-14801.4 날짜 미정 지시('%s')도 물리치료가 지우지 않는다", (order, label) => {
    const visit = latestOf(['2026-12-01', order], ['2026-12-03', 'PT'])
    expect(visit.visitNo).toBe('V1')
    expect(visit.next).toMatchObject({ dateStr: label, sortDate: null })
  })

  it('AC-14801.4 앞 내원에 지시가 없으면 마지막 내원을 본다', () => {
    expect(latestOf(['2026-12-01', '무릎 통증'], ['2026-12-03', 'PT']).visitNo).toBe('V2')
  })

  it('AC-14801.5 F/U 줄은 지시를 적은 내원의 것이고 [연락함]이 풀리지 않는다', () => {
    const chart = table(['2026-12-01', '2주뒤 주사'], ['2026-12-03', 'PT'])
    const rx = [['차트번호', '휴대폰'], ['900001', '010-0000-0001']]
    const marks = { 'f|V1|900001|2026-12-15': '2026-12-02' }
    const view = buildFollowup([{ chart, rx }], marks, '2026-12-14')
    expect(view.undecided).toEqual([])
    expect(view.rows).toHaveLength(1)
    expect(view.rows[0]).toMatchObject({
      key: 'f|V1|900001|2026-12-15',
      lastVisit: '2026-12-01',
      next: '2026-12-15',
      evidence: '2주뒤 주사',
      visitKind: '주사',
      contacted: true,
    })
  })
})

describe('REQ-14802 이틀뒤 · 한달뒤', () => {
  const next = (line: string) => parseFU('2026-12-01', [line]).sortDate

  it.each([
    ['이틀뒤 드레싱', '2026-12-03'],
    ['이틀 뒤 dressing', '2026-12-03'],
    ['사흘뒤 재내원', '2026-12-04'],
    ['나흘 뒤 s/o', '2026-12-05'],
    ['열흘뒤 f/u', '2026-12-11'],
    ['보름 뒤 오세요', '2026-12-16'],
  ])('AC-14802.1 %s → %s', (line, day) => {
    expect(next(line)).toBe(day)
  })

  it.each(['한달뒤 f/u', '한 달 뒤 재내원', '1달 뒤 f/u', '1개월 뒤 xr f/u'])('AC-14802.2 %s는 4주 뒤 같은 요일이다', (line) => {
    expect(parseFU('2026-12-01', [line])).toEqual({ dateStr: '2026-12-29 (화)', sortDate: '2026-12-29', kind: '예정', evidence: line })
  })

  it('AC-14802.2 11개월 뒤는 읽지 않는다', () => {
    expect(next('11개월 뒤 f/u')).toBeNull()
  })

  it.each(['다친 이틀뒤부터 통증', '수술 한달뒤 통증', '이틀뒤'])('AC-14802.3 다시 오라는 말이 없으면 날짜가 없다: %s', (line) => {
    expect(parseFU('2026-12-01', [line])).toEqual({ dateStr: '', sortDate: null, kind: '', evidence: '' })
  })

  it.each([
    ['이틀뒤 드레싱, 2주뒤 s/o', '2026-12-15'],
    ['한달뒤 말고 다음주 화 재내원', '2026-12-08'],
    ['보름 뒤 12/15 f/u', '2026-12-15'],
  ])('AC-14802.4 지금도 읽히는 날짜 말이 먼저다: %s → %s', (line, day) => {
    expect(next(line)).toBe(day)
  })
})
