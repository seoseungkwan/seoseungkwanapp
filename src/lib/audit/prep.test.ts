import { describe, expect, it } from 'vitest'
import { BASIS, cleanPrep, DOCS, DONTS, EMPTY_PREP, FIELD_STEPS, LAWYER, periodProblem, prepProblem, SELF_STEPS } from './prep'

const CHART = { ok: true, place: '서류함 2번', day: '2026-12-17' }
const FIELD = { got: '2026-12-17', start: '2026-12-24', from: '2026-06', to: '2026-11', done: ['letter'] }

describe('서류 · 할 일 글', () => {
  it('AC-15306.1: 내야 하는 서류 다섯과 신고 견주기 둘이 있고, 약 · 재료 산 서류와 현황은 그 앞 6달까지다', () => {
    expect(DOCS.filter((doc) => doc.group === 'must')).toHaveLength(5)
    expect(DOCS.filter((doc) => doc.group === 'same')).toHaveLength(2)
    expect(DOCS.filter((doc) => doc.when === '조사 기간 + 그 앞 6달').map((doc) => doc.name)).toEqual(['약 · 재료 산 서류 (거래명세서, 구입 목록)', '병원 현황 · 직원 현황'])
    expect(DOCS.every((doc) => doc.when !== '')).toBe(true)
  })

  it('AC-15307.2: 할 일 번호는 서류와 할 일 안에서 겹치지 않는다', () => {
    for (const list of [DOCS, FIELD_STEPS, SELF_STEPS]) expect(new Set(list.map((item) => item.id)).size).toBe(list.length)
  })

  it('AC-15307.4: 하지 말 것 셋 · 두 통보의 근거 · 변호사 글이 있고, 할 일에 차트를 고치라는 글이 없다', () => {
    expect(DONTS.map((item) => item.title)).toEqual(['차트나 장부를 고치거나 지우기', '조사를 막거나 자리를 피하기', '읽지 않고 확인서에 서명하기'])
    expect(BASIS.field).toContain('현지조사 지침(2026년 10월)')
    expect(BASIS.self).toContain('현지조사 지침(2026년 10월)')
    expect(LAWYER).toContain('변호사와 정하세요')
    expect([...FIELD_STEPS, ...SELF_STEPS].filter((step) => /차트/.test(`${step.title} ${step.text}`)).map((step) => step.text)).toEqual(['무엇이 걸릴지 미리 알고 설명을 준비해요. 차트는 고치지 않아요.'])
  })
})

describe('저장하는 값 고르기', () => {
  it('AC-15309.3: 아는 서류 · 할 일 번호와 정해진 칸만 남긴다', () => {
    const dirty = {
      docs: { chart: { ...CHART, name: '가상환자01' }, unknown: CHART, receipt: 'x' },
      notice: { kind: 'self', field: { ...FIELD, done: ['letter', 'letter', 'zz', 3], count: 14 }, self: { got: '2026-12-17', item: '국소마취제', done: ['report'], rule: 'IJ-08' }, chart: '00001' },
      rows: [1],
    }
    expect(cleanPrep(dirty)).toEqual({ docs: { chart: CHART }, notice: { kind: 'self', field: FIELD, self: { got: '2026-12-17', item: '국소마취제', done: ['report'] } } })
  })

  it('AC-15309.3: 빈 줄이나 모양이 틀린 값은 빈 값이 된다', () => {
    for (const value of [null, 'x', [], {}, { docs: [], notice: null }]) expect(cleanPrep(value)).toEqual(EMPTY_PREP)
    const odd = cleanPrep({ docs: { chart: { ok: 1, place: 3, day: '2026-02-30' } }, notice: { kind: 'zz', field: { ...FIELD, got: '17일', start: '0026-12-24', from: '2026-13', to: '2026' } } })
    expect(odd).toEqual({ docs: { chart: { ok: false, place: '', day: '' } }, notice: { ...EMPTY_PREP.notice, field: { got: '', start: '', from: '', to: '', done: ['letter'] } } })
  })

  it('AC-15306.3: 자유 글은 100자까지이고 전화 · 주민번호 · 메일 모양이면 걸러진다', () => {
    const place = (text: string) => cleanPrep({ docs: { chart: { ...CHART, place: text } } }).docs.chart.place
    expect(place('가'.repeat(120))).toHaveLength(100)
    for (const text of ['총무과 010-0000-1234', '900101-1234567', '9001011234567', 'a@fake.test']) {
      expect(prepProblem(text)).toMatch(/전화번호 · 주민번호 · 메일/)
      expect(place(text)).toBe('')
      expect(cleanPrep({ notice: { self: { item: text } } }).notice.self.item).toBe('')
    }
    expect(prepProblem('총무과 파일 2번')).toBeNull()
  })
})

describe('조사하는 진료 기간', () => {
  it('AC-15307.3: 첫 달 ~ 끝 달이 차례대로이고 이번 달 안이며 36달까지일 때만 괜찮다', () => {
    const problem = (from: string, to: string) => periodProblem(from, to, '2026-12-17')
    expect(problem('2026-06', '2026-11')).toBeNull()
    expect(problem('2026-12', '2026-12')).toBeNull()
    expect(problem('2024-01', '2026-12')).toBeNull()
    expect(problem('2023-12', '2026-12')).toMatch(/36달/)
    expect(problem('2026-11', '2026-06')).toMatch(/첫 달/)
    expect(problem('2026-11', '2027-01')).toMatch(/이번 달/)
    expect(problem('', '2026-11')).toMatch(/적어 주세요/)
    expect(problem('2026-11', '')).toMatch(/적어 주세요/)
  })
})
