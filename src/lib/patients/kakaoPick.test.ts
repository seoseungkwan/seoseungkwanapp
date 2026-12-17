import { describe, expect, it } from 'vitest'
import type { FollowupRow } from '@/types/patients'
import { kakaoItems, kakaoPick, kakaoWhen, maskPhone, sendText, wantOf, type KakaoPickPeople, type KakaoPickRow } from './kakaoPick'

// 환자 탭 [카톡 보내기] 줄 계산(spec kakao-alimtalk AC-11317.2 · 11317.3 · 11317.4, design.md 3-4 · 9절 9, TASK-14).
// 이름 · 차트번호 · 전화는 모두 지어낸 것이다

const DAY = '2026-12-15' // 화요일
const TIMES = { preAt: '20:00', dayAt: '08:00' }
const NOW = new Date('2026-12-14T14:20:00+09:00')
const NONE: KakaoPickPeople = { appts: [], made: [] }

const fu = (name: string, chart: string, over: Partial<FollowupRow> = {}): FollowupRow => ({
  key: `f|${chart}|${name}|${DAY}`,
  chart,
  name,
  phone: `010-0000-${chart.padStart(4, '0')}`,
  lastVisit: '2026-12-01',
  next: DAY,
  nextLabel: DAY,
  plan: '예정',
  visitKind: 'F/U',
  site: '',
  tx: '',
  evidence: '화요일 재진',
  contacted: false,
  ...over,
})
const followup = (rows: FollowupRow[], people: KakaoPickPeople = NONE, day = DAY) => kakaoPick({ rows }, day, people, NOW)
const names = (rows: readonly KakaoPickRow[]) => rows.map((row) => row.name)

describe('AC-11317.4 문구와 칸 글', () => {
  it('AC-11317.4 F/U 명단은 구분 주사 → 주사 예정일(inj), F/U → 진료 예정일(fu)이고, 원장님이 쓴 말은 근거 문구 그대로다', () => {
    const rows = followup([fu('가나다', '2204', { visitKind: '주사', evidence: '화요일 3차 주사' }), fu('라마바', '587')])
    expect(rows).toEqual([
      { chart: '2204', name: '가나다', phone: '010-****-2204', kind: '주사', template: 'inj', note: '화요일 3차 주사', why: null },
      { chart: '587', name: '라마바', phone: '010-****-0587', kind: 'F/U', template: 'fu', note: '화요일 재진', why: null },
    ])
  })
})

describe('AC-11317.2 그날 오실 분과 까닭', () => {
  it('AC-11317.2 고른 날의 예정 줄만, 이름 차례다(다른 날 · 조건부는 빠진다)', () => {
    const rows = [fu('하하하', '3'), fu('가가가', '1'), fu('다른날', '4', { next: '2026-12-16' }), fu('조건부', '5', { plan: '조건부' })]
    expect(names(followup(rows))).toEqual(['가가가', '하하하'])
    expect(names(followup(rows, NONE, '2026-12-16'))).toEqual(['다른날'])
  })

  it('AC-11317.2 예약이 있으면 `예약 있음 · 예약 안내에 있어요`, 이미 만든 줄이 있으면 `{날} 시험 · 환자에게 안 나감`, 휴대폰이 아니거나 번호가 없으면 `휴대폰이 아니에요`다', () => {
    const rows = followup(
      [fu('가', '1042'), fu('나', '2204'), fu('다', '3120'), fu('라', '76', { phone: '051-000-1105' }), fu('마', '77', { phone: '' })],
      // 12월 11일 15:10(UTC) = 한국 12월 12일 00:10
      { appts: ['1042'], made: [{ chart: '3120', dueAt: '2026-12-11T15:10:00+00:00' }] },
    )
    expect(rows.map((row) => [row.name, row.why])).toEqual([
      ['가', { kind: 'appt', text: '예약 있음 · 예약 안내에 있어요' }],
      ['나', null],
      ['다', { kind: 'made', text: '12월 12일 시험 · 환자에게 안 나감' }],
      ['라', { kind: 'phone', text: '휴대폰이 아니에요' }],
      ['마', { kind: 'phone', text: '휴대폰이 아니에요' }],
    ])
  })

  it('AC-11317.2 만든 줄의 보낼 때가 아직이면 `{날} {시각} 시험 대기`다. 어느 때도 보냈다고 적지 않는다(시험판은 환자에게 안 나간다)', () => {
    const text = (dueAt: string) => followup([fu('가', '1')], { appts: [], made: [{ chart: '1', dueAt }] })[0]!.why?.text
    expect(text('2026-12-14T11:00:00+00:00')).toBe('12월 14일 20:00 시험 대기')
    expect(text('2026-12-14T23:00:00+00:00')).toBe('12월 15일 08:00 시험 대기')
    expect(text(NOW.toISOString())).toBe('12월 14일 시험 · 환자에게 안 나감')
  })

  it('AC-11317.2 까닭이 겹치면 예약 · 보냄 · 휴대폰 차례로 하나만 보인다', () => {
    const made = [{ chart: '1', dueAt: '2026-12-12T05:00:00+00:00' }]
    expect(followup([fu('가', '1', { phone: '' })], { appts: ['1'], made })[0]!.why?.kind).toBe('appt')
    expect(followup([fu('가', '1', { phone: '' })], { appts: [], made })[0]!.why?.kind).toBe('made')
  })

  it('AC-11317.2 차트번호 앞뒤 빈칸 · 앞자리 0이 달라도 같은 분이다(예약 탭에 손으로 적은 번호)', () => {
    expect(followup([fu('가', ' 0412 ')], { appts: ['412'], made: [] })[0]!.why?.kind).toBe('appt')
    expect(followup([fu('가', '412')], { appts: [], made: [{ chart: '0412', dueAt: '2026-12-12T05:00:00Z' }] })[0]!.why?.kind).toBe('made')
  })

  it('AC-11317.2 같은 날 줄이 둘인 분은 한 줄이다(한 분께 두 번 가지 않는다)', () => {
    const both = followup([fu('가상', '9', { key: 'a', evidence: '재진' }), fu('가상', '9', { key: 'b', visitKind: '주사', evidence: '2차 주사' })])
    expect(both).toHaveLength(1)
    expect(both[0]).toMatchObject({ kind: 'F/U, 주사', note: '재진 / 2차 주사', template: 'inj' })
  })

  it('AC-11317.2 차트번호가 숫자 1~10자리가 아니면 고를 수 없다(한 줄 때문에 모두 실패하지 않게)', () => {
    for (const chart of ['', 'c-12', '12345678901']) expect(followup([fu('가', '1', { chart })])[0]!.why?.kind, chart).toBe('chart')
  })
})

describe('AC-11317.1 휴대폰 칸', () => {
  it('AC-11317.1 번호는 도우미와 같은 꼴로 가린다(010-****-1104 · 051-***-1105). 번호가 없으면 빈 글이다', () => {
    expect(maskPhone('010-0000-1104')).toBe('010-****-1104')
    expect(maskPhone('01000001104')).toBe('010-****-1104')
    expect(maskPhone('011-000-1104')).toBe('011-***-1104')
    expect(maskPhone('051-000-1105')).toBe('051-***-1105')
    expect(maskPhone('02-000-1105')).toBe('02-***-1105')
    expect(maskPhone('02-0000-1105')).toBe('02-****-1105')
    expect(maskPhone('000-1105')).toBe('00-***-1105')
    expect(maskPhone('1500-1105')).toBe('15-****-1105')
    for (const text of ['', '없음', '123']) expect(maskPhone(text), text).toBe('')
  })

  it('AC-11317.1 줄에는 전체 번호가 어디에도 없다', () => {
    const text = JSON.stringify(followup([fu('가', '1104')]))
    expect(text).not.toMatch(/0000/)
  })
})

describe('AC-11317.3 보내는 값 · 보낼 때', () => {
  it('AC-11317.3 보내는 값은 고른 분의 차트번호와 문구 id 두 칸뿐이다', () => {
    const rows = followup([fu('가', ' 2204 ', { visitKind: '주사' }), fu('나', '587'), fu('다', '76', { phone: '' })])
    expect(kakaoItems(rows, new Set())).toEqual([
      { chart: '2204', template: 'inj' },
      { chart: '587', template: 'fu' },
    ])
    expect(kakaoItems(rows, new Set(['587', '76']))).toEqual([{ chart: '2204', template: 'inj' }])
  })

  it('AC-11317.3 보낼 때는 고른 것 그대로이고, 지난 때면 전날 → 당일 → 지금 차례로 남은 첫 때다', () => {
    const at = (text: string) => new Date(`${text}:00+09:00`)
    expect(kakaoWhen('pre', DAY, TIMES, NOW)).toBe('pre')
    expect(kakaoWhen('now', DAY, TIMES, NOW)).toBe('now')
    expect(kakaoWhen('pre', DAY, TIMES, at('2026-12-14T20:00'))).toBe('day')
    expect(kakaoWhen('day', DAY, TIMES, at('2026-12-15T08:00'))).toBe('now')
  })

  it('AC-11317.3 단추 글: 오늘이면 `오늘 20:00에`, 다른 날이면 날짜, 지금이면 `지금 보내기`다(design 9절 9)', () => {
    expect(sendText(2, 'pre', DAY, TIMES, NOW)).toBe('2명 오늘 20:00에 보내기')
    expect(sendText(3, 'day', DAY, TIMES, NOW)).toBe('3명 12월 15일 08:00에 보내기')
    expect(sendText(1, 'now', DAY, TIMES, NOW)).toBe('1명 지금 보내기')
    expect(sendText(1, 'pre', '2026-12-31', TIMES, NOW)).toBe('1명 12월 30일 20:00에 보내기')
  })
})

describe('AC-15401.2 더하기 칸에 친 글 가르기', () => {
  it('AC-15401.2 숫자만 10자리까지는 차트번호, 01로 시작하는 10 · 11자리는 휴대폰, 그 밖은 이름이다', () => {
    expect(['4433', ' 0587 ', '1234567890'].map(wantOf)).toEqual(['4433', '0587', '1234567890'].map((chart) => ({ kind: 'chart', chart })))
    expect(['010-0000-1234', '010 0000 1234', '010.0000.1234', '01000001234'].map(wantOf)).toEqual(Array(4).fill({ kind: 'phone', digits: '01000001234' }))
    expect(wantOf('011-000-1234')).toEqual({ kind: 'phone', digits: '0110001234' })
    expect([' 이가상 ', '이가', 'Kim Ga'].map(wantOf)).toEqual(['이가상', '이가', 'Kim Ga'].map((name) => ({ kind: 'name', name })))
  })

  it('AC-15401.2 덜 친 번호 · 없는 앞자리 · 한 글자 · 아직 덜 만든 글자는 찾지 않고 까닭이 있다', () => {
    for (const text of ['010-0000', '0101', '012-0000-1234', '이', '김ㅎ', '', '   ', '12345678901', '12-34', '이가상 4433']) {
      const want = wantOf(text)
      expect(want.kind, text).toBe('none')
      expect(want.kind === 'none' && want.why.length > 0, text).toBe(true)
    }
    expect(wantOf('010-0000')).toMatchObject({ why: expect.stringContaining('휴대폰 번호') })
    expect(wantOf('이')).toMatchObject({ why: expect.stringContaining('두 글자') })
  })
})
