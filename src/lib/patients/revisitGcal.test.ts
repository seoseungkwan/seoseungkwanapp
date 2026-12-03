import { describe, expect, it } from 'vitest'
import type { FollowupRow, RevisitGcalAppt } from '@/types/patients'
import { GCAL_MAX_APPTS, buildGcalView, gcalFuCharts, gcalGroups, gcalNote, gcalPhoneBook, readGcalAppts, type GcalPhoneSources } from './revisitGcal'

// 구글 예약 명단 → 리비짓 줄(spec revisit-gcal REQ-9003·9004·9007) [환자 자료 구역]. 순수 함수 시험.
// 이름·전화·차트번호·날짜·예약 id는 모두 지어낸 값이다. 넣을 날짜는 2026-12-02(수)다

const DAY = '2026-12-02'
const YMD = '20261202'

const appt = (over: Partial<RevisitGcalAppt> & Pick<RevisitGcalAppt, 'id'>): RevisitGcalAppt => ({
  start: 600,
  len: 30,
  name: '김하늘',
  chart: '1042',
  kindName: '도수',
  staffMark: null,
  cancelled: false,
  ...over,
})

const fuRow = (over: Partial<FollowupRow> & Pick<FollowupRow, 'chart'>): FollowupRow => ({
  key: `f|1|${over.chart}|${over.next ?? DAY}`,
  name: '가명',
  phone: '',
  lastVisit: '2026-11-18',
  next: DAY,
  nextLabel: '2주 뒤',
  plan: '예정',
  visitKind: 'F/U',
  site: '',
  tx: '',
  evidence: '2주 뒤 재진',
  contacted: false,
  revisit: false,
  ...over,
})

const NO_SOURCES: GcalPhoneSources = { followup: {}, reservations: [], lapsed: [], recall: [] }
const noPhone = () => ''

describe('AC-9003.1 취소 빼기 · 한 분 한 줄(차트번호 > 이름 > 예약마다)', () => {
  it('AC-9003.1: 취소한 예약은 빼고 그 수를 센다', () => {
    const { groups, cancelled } = gcalGroups(
      [appt({ id: 'a1', cancelled: true }), appt({ id: 'a2', chart: '2213', name: '이도윤' }), appt({ id: 'a3', chart: '587', name: '한소율', cancelled: true })],
      DAY,
    )
    expect(cancelled).toBe(2)
    expect(groups.map((g) => g.name)).toEqual(['이도윤'])
  })

  it('AC-9003.1: 취소만 있으면 줄 없음 · 예약이 없으면 줄도 수도 0', () => {
    expect(gcalGroups([appt({ id: 'a1', cancelled: true })], DAY)).toEqual({ groups: [], cancelled: 1 })
    expect(gcalGroups([], DAY)).toEqual({ groups: [], cancelled: 0 })
  })

  it('AC-9003.1: 차트번호(앞뒤 빈칸을 뺀 값)가 같으면 한 분', () => {
    const { groups } = gcalGroups([appt({ id: 'a1', chart: '1042' }), appt({ id: 'a2', chart: ' 1042 ', start: 630, kindName: '충격파' })], DAY)
    expect(groups).toHaveLength(1)
    expect(groups[0].chart).toBe('1042')
    expect(groups[0].key).toBe(`g|${YMD}|1042`)
  })

  it('AC-9003.1: 차트번호가 없으면(null·빈 글) 이름(앞뒤 빈칸을 뺀 값)이 같으면 한 분', () => {
    const { groups } = gcalGroups(
      [appt({ id: 'b2', chart: null, name: '박서준', start: 660 }), appt({ id: 'b1', chart: '', name: ' 박서준 ', start: 600, kindName: '충격파' }), appt({ id: 'b3', chart: '  ', name: '박서준', start: 700 })],
      DAY,
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ name: '박서준', chart: '', time: '10:00', key: `g|${YMD}|#b1` })
  })

  it('AC-9003.1: 차트번호가 있는 예약과 차트번호 없이 이름만 같은 예약은 따로다(차트번호가 기준)', () => {
    const { groups } = gcalGroups([appt({ id: 'c1', chart: '1042', name: '김하늘' }), appt({ id: 'c2', chart: null, name: '김하늘', start: 700 })], DAY)
    expect(groups.map((g) => g.key)).toEqual([`g|${YMD}|1042`, `g|${YMD}|#c2`])
  })

  it('AC-9003.1: 차트번호도 이름도 없는 예약은 예약마다 한 줄(환자명 빈칸)', () => {
    const { groups } = gcalGroups([appt({ id: 'd1', chart: null, name: '' }), appt({ id: 'd2', chart: ' ', name: '  ', start: 600 })], DAY)
    expect(groups.map((g) => [g.key, g.name])).toEqual([
      [`g|${YMD}|#d1`, ''],
      [`g|${YMD}|#d2`, ''],
    ])
  })

  it('AC-9003.1·AC-9003.2: 같은 차트번호에 이름이 다르면 한 분이고 환자명은 가장 이른 예약의 이름', () => {
    const { groups } = gcalGroups([appt({ id: 'e2', chart: '3305', name: '배수야', start: 720 }), appt({ id: 'e1', chart: '3305', name: '배수아', start: 540 })], DAY)
    expect(groups).toHaveLength(1)
    expect(groups[0].name).toBe('배수아')
  })
})

describe('AC-9003.2 한 줄 만들기: 가장 이른 시간 · 진료항목 · 구글 예약 글', () => {
  it('AC-9003.2: 예약시간은 가장 이른 시작의 HH:MM(0:05 → 00:05)', () => {
    expect(gcalGroups([appt({ id: 'a', start: 5 })], DAY).groups[0].time).toBe('00:05')
    expect(gcalGroups([appt({ id: 'a', start: 870 }), appt({ id: 'b', start: 615 })], DAY).groups[0].time).toBe('10:15')
    expect(gcalGroups([appt({ id: 'a', start: 1439, len: 1 })], DAY).groups[0].time).toBe('23:59')
  })

  it('AC-9003.2: 진료항목은 종류 이름(앞뒤 빈칸 뺌·빈 것 뺌)을 시작 차례로 겹침 없이 ", "', () => {
    const { groups } = gcalGroups(
      [
        appt({ id: 'a4', start: 720, kindName: '도수' }),
        appt({ id: 'a2', start: 630, kindName: '  ' }),
        appt({ id: 'a3', start: 660, kindName: '충격파' }),
        appt({ id: 'a1', start: 600, kindName: ' 도수 ' }),
      ],
      DAY,
    )
    expect(groups[0].items).toBe('도수, 충격파')
  })

  it('AC-9003.2: 구글 예약 글은 예약마다 시작 차례로 " · "', () => {
    const { groups } = gcalGroups(
      [appt({ id: 'x2', start: 630, len: 20, kindName: '충격파', staffMark: '박' }), appt({ id: 'x1', start: 600, len: 50, kindName: '도수', staffMark: '김' })],
      DAY,
    )
    expect(groups[0].note).toBe('10:00 도수 50분 (김) · 10:30 충격파 20분 (박)')
    expect(groups[0].items).toBe('도수, 충격파')
  })

  it('AC-9003.2: 시작이 같으면 예약 id 차례(이름·진료항목·글·열쇠 모두)', () => {
    const { groups } = gcalGroups(
      [appt({ id: 'k2', chart: null, name: '오지환', kindName: '충격파' }), appt({ id: 'k1', chart: null, name: '오지환', kindName: '도수' })],
      DAY,
    )
    expect(groups[0]).toMatchObject({ items: '도수, 충격파', note: '10:00 도수 30분 · 10:00 충격파 30분', key: `g|${YMD}|#k1` })
  })

  it('AC-9003.2: gcalNote — {HH:MM} {종류} {N}분 ({표시})', () => {
    expect(gcalNote(appt({ id: 'n', start: 600, len: 50, kindName: '도수', staffMark: '김' }))).toBe('10:00 도수 50분 (김)')
    expect(gcalNote(appt({ id: 'n', start: 0, len: 10, kindName: '상담', staffMark: null }))).toBe('00:00 상담 10분')
  })

  it('AC-9003.2: gcalNote — 종류 이름에 같은 N분이 있으면 길이를 붙이지 않고, 다른 N분이면 붙인다', () => {
    expect(gcalNote(appt({ id: 'n', len: 50, kindName: '도수 50분', staffMark: '김' }))).toBe('10:00 도수 50분 (김)')
    expect(gcalNote(appt({ id: 'n', len: 50, kindName: '도수50 분', staffMark: null }))).toBe('10:00 도수50 분')
    expect(gcalNote(appt({ id: 'n', len: 50, kindName: '도수 30분', staffMark: '김' }))).toBe('10:00 도수 30분 50분 (김)')
    expect(gcalNote(appt({ id: 'n', len: 30, kindName: '도수 30분·충격파 20분', staffMark: null }))).toBe('10:00 도수 30분·충격파 20분')
  })

  it('AC-9003.2: gcalNote — 시행자가 없거나 종류 이름 끝이 그 (표시)면 표시를 붙이지 않는다', () => {
    expect(gcalNote(appt({ id: 'n', len: 50, kindName: '도수', staffMark: null }))).toBe('10:00 도수 50분')
    expect(gcalNote(appt({ id: 'n', len: 50, kindName: '도수(김)', staffMark: '김' }))).toBe('10:00 도수(김) 50분')
    expect(gcalNote(appt({ id: 'n', len: 50, kindName: '도수(박)', staffMark: '김' }))).toBe('10:00 도수(박) 50분 (김)')
    expect(gcalNote(appt({ id: 'n', len: 50, kindName: '도수 50분 (김)', staffMark: '김' }))).toBe('10:00 도수 50분 (김)')
  })
})

describe('AC-9003.3 줄 차례: 예약시간 → 환자명(가나다) → 줄 열쇠', () => {
  it('AC-9003.3: 시간 먼저, 같은 시간이면 이름, 같은 이름이면 열쇠', () => {
    const { groups } = gcalGroups(
      [
        appt({ id: 'p1', chart: '3001', name: '한소율', start: 600 }),
        appt({ id: 'p2', chart: '2213', name: '김하늘', start: 600 }),
        appt({ id: 'p3', chart: '1042', name: '김하늘', start: 600 }),
        appt({ id: 'p4', chart: '587', name: '이도윤', start: 540 }),
        appt({ id: 'p5', chart: '700', name: '가람', start: 900 }),
      ],
      DAY,
    )
    expect(groups.map((g) => `${g.time} ${g.name} ${g.chart}`)).toEqual(['09:00 이도윤 587', '10:00 김하늘 1042', '10:00 김하늘 2213', '10:00 한소율 3001', '15:00 가람 700'])
  })
})

describe('AC-9003.4 줄 열쇠', () => {
  it('AC-9003.4: 차트번호가 있으면 g|{YYYYMMDD}|{차트번호}(앞뒤 빈칸 뺌)', () => {
    expect(gcalGroups([appt({ id: 'a', chart: ' 0076 ' })], DAY).groups[0].key).toBe('g|20261202|0076')
    expect(gcalGroups([appt({ id: 'a', chart: '1042' })], '2027-01-09').groups[0].key).toBe('g|20270109|1042')
  })

  it('AC-9003.4: 차트번호가 없으면 g|{YYYYMMDD}|#{가장 이른 예약 id} — 이름은 열쇠에 넣지 않는다', () => {
    const { groups } = gcalGroups([appt({ id: 'late', chart: null, name: '서다인', start: 700 }), appt({ id: 'early', chart: null, name: '서다인', start: 610 })], DAY)
    expect(groups[0].key).toBe('g|20261202|#early')
    expect(groups[0].key).not.toContain('서다인')
  })
})

describe('AC-9004.1·AC-9004.2 전화번호 찾기(F/U 전화표 → 예약 명단 → 장기 미방문 → 정기 주사)', () => {
  it('AC-9004.1: ① F/U 전화표에서 찾으면 그 휴대폰(줄표·빈칸 뺀 번호)', () => {
    const phoneOf = gcalPhoneBook({ ...NO_SOURCES, followup: { '1042': '010-0000-1101' } })
    expect(phoneOf('1042')).toBe('01000001101')
  })

  it('AC-9004.1: 앞 자료의 휴대폰이 뒤 자료보다 먼저(① → ② → ③ → ④)', () => {
    const sources: GcalPhoneSources = {
      followup: { '1': '010-0000-0001' },
      reservations: [
        { chart: '1', phone: '010-0000-0002' },
        { chart: '2', phone: '010-0000-0012' },
      ],
      lapsed: [
        { chart: '2', phone: '010-0000-0013' },
        { chart: '3', phone: '010-0000-0023' },
      ],
      recall: [
        { chart: '3', date: '2026-11-01', phone: '010-0000-0024' },
        { chart: '4', date: '2026-11-01', phone: '010-0000-0034' },
      ],
    }
    const phoneOf = gcalPhoneBook(sources)
    expect(phoneOf('1')).toBe('01000000001')
    expect(phoneOf('2')).toBe('01000000012')
    expect(phoneOf('3')).toBe('01000000023')
    expect(phoneOf('4')).toBe('01000000034')
  })

  it('AC-9004.1: 앞 자료에 휴대폰이 없고 뒤 자료에 있으면 뒤 휴대폰', () => {
    const phoneOf = gcalPhoneBook({
      followup: { '1': '02-1234-5678' },
      reservations: [],
      lapsed: [{ chart: '1', phone: '031-000-1111' }],
      recall: [{ chart: '1', date: '2026-10-01', phone: '010-0000-0101' }],
    })
    expect(phoneOf('1')).toBe('01000000101')
  })

  it('AC-9004.1: 한 칸에 번호가 여럿이면 나눠서 휴대폰을 먼저 본다', () => {
    const phoneOf = gcalPhoneBook({ ...NO_SOURCES, reservations: [{ chart: '5', phone: '02-111-2222 / 010-0000-3303' }] })
    expect(phoneOf('5')).toBe('01000003303')
  })

  it('AC-9004.1: 휴대폰이 하나도 없으면 처음 나온 번호', () => {
    const phoneOf = gcalPhoneBook({
      followup: {},
      reservations: [{ chart: '6', phone: '031-000-1111' }],
      lapsed: [{ chart: '6', phone: '02-000-2222' }],
      recall: [],
    })
    expect(phoneOf('6')).toBe('0310001111')
  })

  it('AC-9004.1: 앞자리 0을 뗀 차트번호도 같은 차트(양쪽 모두)', () => {
    const phoneOf = gcalPhoneBook({
      followup: { '0076': '010-0000-0076', '76': '010-0000-0076' },
      reservations: [{ chart: '0088', phone: '010-0000-0088' }],
      lapsed: [{ chart: '99', phone: '010-0000-0099' }],
      recall: [{ chart: '00123', date: '2026-01-01', phone: '010-0000-0123' }],
    })
    expect(phoneOf('76')).toBe('01000000076')
    expect(phoneOf('088')).toBe('01000000088')
    expect(phoneOf('0099')).toBe('01000000099')
    expect(phoneOf('123')).toBe('01000000123')
    expect(phoneOf('8')).toBe('')
  })

  it('AC-9004.1: 정기 주사 기록은 날짜가 늦은 것 먼저', () => {
    const phoneOf = gcalPhoneBook({
      ...NO_SOURCES,
      recall: [
        { chart: '58', date: '2026-01-10', phone: '010-0000-5801' },
        { chart: '58', date: '2026-11-20', phone: '010-0000-5802' },
        { chart: '58', date: '2026-05-01', phone: '010-0000-5803' },
      ],
    })
    expect(phoneOf('58')).toBe('01000005802')
  })

  it('AC-9004.1: 한 자료 안에서는 처음 맞는 줄(예약 명단의 차트 없는 줄은 보지 않는다)', () => {
    const phoneOf = gcalPhoneBook({
      ...NO_SOURCES,
      reservations: [
        { chart: null, phone: '010-0000-9999' },
        { chart: '7', phone: '010-0000-0701' },
        { chart: '7', phone: '010-0000-0702' },
      ],
    })
    expect(phoneOf('7')).toBe('01000000701')
  })

  it('AC-9004.2: 차트번호가 없거나 네 자료 어디에도 없으면 빈 글', () => {
    const phoneOf = gcalPhoneBook({ ...NO_SOURCES, reservations: [{ chart: null, phone: '010-0000-9999' }], lapsed: [{ chart: '1', phone: '010-0000-0001' }] })
    expect(phoneOf('')).toBe('')
    expect(phoneOf('  ')).toBe('')
    expect(phoneOf('2')).toBe('')
    expect(gcalPhoneBook(NO_SOURCES)('1')).toBe('')
  })

  it('AC-9004.2: 번호 모양이 아닌 전화 글만 있으면 빈 글', () => {
    const phoneOf = gcalPhoneBook({ ...NO_SOURCES, lapsed: [{ chart: '1', phone: '없음' }] })
    expect(phoneOf('1')).toBe('')
  })
})

describe('AC-9004.3 F/U 겹침(fu)', () => {
  const view = {
    rows: [
      fuRow({ chart: '1042' }),
      fuRow({ chart: '2213', plan: '조건부' }),
      fuRow({ chart: '587', next: '2026-12-03' }),
      fuRow({ chart: '0076' }),
      fuRow({ chart: '3305', revisit: true, contacted: true }),
    ],
  }

  it('AC-9004.3: 예정이고 다음 날짜가 넣을 날짜인 F/U 줄의 차트번호(앞자리 0 뗀 값 포함)만', () => {
    const set = gcalFuCharts(view, DAY)
    expect([...set].sort()).toEqual(['0076', '1042', '3305', '76'])
    expect(gcalFuCharts(view, '2026-12-03').has('587')).toBe(true)
    expect(gcalFuCharts(null, DAY).size).toBe(0)
  })

  it('AC-9004.3: 같은 차트번호(앞자리 0 뗀 값도)면 fu 참, 조건부·다른 날·차트 없음·F/U 보기 없음은 거짓', () => {
    const appts = [
      appt({ id: 'a', chart: '1042', name: '김하늘' }),
      appt({ id: 'b', chart: '2213', name: '이도윤' }),
      appt({ id: 'c', chart: '587', name: '한소율' }),
      appt({ id: 'd', chart: '76', name: '박서준' }),
      appt({ id: 'e', chart: null, name: '서다인' }),
      appt({ id: 'f', chart: '3305', name: '배수아' }),
    ]
    const fuOf = (fu: Set<string>) =>
      Object.fromEntries(buildGcalView({ day: DAY, appts, phoneOf: noPhone, fu, marks: {} }).rows.map((row) => [row.name, row.fu]))
    expect(fuOf(gcalFuCharts(view, DAY))).toEqual({ 김하늘: true, 이도윤: false, 한소율: false, 박서준: true, 서다인: false, 배수아: true })
    expect(Object.values(fuOf(gcalFuCharts(null, DAY))).every((fu) => fu === false)).toBe(true)
  })
})

describe('AC-9004.4 리비짓에 넣음 표시 · marksLoaded', () => {
  const appts = [appt({ id: 'a', chart: '1042', name: '김하늘' }), appt({ id: 'b', chart: null, name: '서다인' })]

  it('AC-9004.4: v|{줄 열쇠} 표시가 있으면 revisit 참', () => {
    const marks = { [`v|g|${YMD}|1042`]: '2026-12-01', [`v|g|${YMD}|#b`]: '2026-12-01' }
    const view = buildGcalView({ day: DAY, appts, phoneOf: noPhone, fu: new Set(), marks })
    expect(view.marksLoaded).toBe(true)
    expect(view.rows.map((row) => row.revisit)).toEqual([true, true])
  })

  it('AC-9004.4: v| 없는 열쇠 · 다른 날 열쇠는 넣음이 아니다', () => {
    const marks = { [`g|${YMD}|1042`]: '2026-12-01', 'v|g|20261201|1042': '2026-11-30' }
    const view = buildGcalView({ day: DAY, appts, phoneOf: noPhone, fu: new Set(), marks })
    expect(view.rows.map((row) => row.revisit)).toEqual([false, false])
  })

  it('AC-9004.4: 저장을 못 불러왔으면(marks null) 모두 거짓이고 marksLoaded 거짓', () => {
    const view = buildGcalView({ day: DAY, appts, phoneOf: noPhone, fu: new Set(), marks: null })
    expect(view.marksLoaded).toBe(false)
    expect(view.rows.map((row) => row.revisit)).toEqual([false, false])
  })
})

describe('AC-9003·AC-9004 buildGcalView 모양', () => {
  it('AC-9003.2·AC-9004.1·AC-9004.2: 넣을 날짜·줄·취소 수·marksLoaded, 줄은 열쇠·이름·차트·전화·시간·진료항목·글·fu·revisit', () => {
    const appts = [
      appt({ id: 'g2', chart: '1042', name: '김하늘', start: 630, len: 20, kindName: '충격파', staffMark: '박' }),
      appt({ id: 'g1', chart: '1042', name: '김하늘', start: 600, len: 50, kindName: '도수', staffMark: '김' }),
      appt({ id: 'g3', chart: null, name: '신환분', start: 900, len: 30, kindName: '도수', staffMark: '김' }),
      appt({ id: 'g4', chart: '2213', name: '이도윤', cancelled: true }),
    ]
    const asked: string[] = []
    const phoneOf = (chart: string) => {
      asked.push(chart)
      return chart === '1042' ? '01000001101' : ''
    }
    const view = buildGcalView({ day: DAY, appts, phoneOf, fu: new Set(['1042']), marks: {} })
    expect(view).toEqual({
      day: DAY,
      cancelled: 1,
      marksLoaded: true,
      rows: [
        { key: 'g|20261202|1042', name: '김하늘', chart: '1042', phone: '01000001101', time: '10:00', items: '도수, 충격파', note: '10:00 도수 50분 (김) · 10:30 충격파 20분 (박)', fu: true, revisit: false },
        { key: 'g|20261202|#g3', name: '신환분', chart: '', phone: '', time: '15:00', items: '도수', note: '15:00 도수 30분 (김)', fu: false, revisit: false },
      ],
    })
    // 차트번호가 없는 줄은 번호를 찾지 않는다
    expect(asked).toEqual(['1042'])
  })

  it('AC-9003.1: 받은 예약 줄을 고치지 않는다', () => {
    const appts = [appt({ id: 'a', chart: ' 1042 ', name: ' 김하늘 ', kindName: ' 도수 ' })]
    const before = JSON.stringify(appts)
    buildGcalView({ day: DAY, appts, phoneOf: noPhone, fu: new Set(), marks: null })
    expect(JSON.stringify(appts)).toBe(before)
  })
})

describe('AC-9007.1 gcal-list 예약 줄 모양 검사(readGcalAppts)', () => {
  const ok = (over: Record<string, unknown> = {}) => ({
    id: 'a0000000-0000-4000-8000-000000000001',
    start: 600,
    len: 30,
    name: '김하늘',
    chart: '1042',
    kindName: '도수',
    staffMark: '김',
    cancelled: false,
    ...over,
  })

  it('AC-9007.1: 맞는 줄은 8칸만 그대로 읽는다(다른 칸은 버림)', () => {
    expect(readGcalAppts([ok({ memo: '메모', gTitle: '제목' })])).toEqual([
      { id: 'a0000000-0000-4000-8000-000000000001', start: 600, len: 30, name: '김하늘', chart: '1042', kindName: '도수', staffMark: '김', cancelled: false },
    ])
    expect(readGcalAppts([])).toEqual([])
    expect(readGcalAppts([ok({ chart: null, staffMark: null, cancelled: true, name: '', kindName: '' })])).toEqual([
      { id: 'a0000000-0000-4000-8000-000000000001', start: 600, len: 30, name: '', chart: null, kindName: '', staffMark: null, cancelled: true },
    ])
  })

  it('AC-9007.1: 2,000줄까지 받고 2,001줄은 null', () => {
    expect(GCAL_MAX_APPTS).toBe(2000)
    const many = Array.from({ length: 2000 }, (_, i) => ok({ id: `id-${i}` }))
    expect(readGcalAppts(many)).toHaveLength(2000)
    expect(readGcalAppts([...many, ok({ id: 'id-2000' })])).toBeNull()
  })

  it('AC-9007.1: 경계 안 값은 받는다(id 64자 · start 0/1439 · len 0/1440 · name·kindName 100자 · chart 20자 · staffMark 10자)', () => {
    const edge = [
      ok({ id: 'x'.repeat(64) }),
      ok({ start: 0 }),
      ok({ start: 1439 }),
      ok({ len: 0 }),
      ok({ len: 1440 }),
      ok({ name: '가'.repeat(100) }),
      ok({ kindName: '나'.repeat(100) }),
      ok({ chart: '1'.repeat(20) }),
      ok({ chart: '' }),
      ok({ staffMark: '다'.repeat(10) }),
    ]
    expect(readGcalAppts(edge)).toHaveLength(edge.length)
  })

  it.each([
    ['id 0자', { id: '' }],
    ['id 65자', { id: 'x'.repeat(65) }],
    ['id 글 아님', { id: 1 }],
    ['start −1', { start: -1 }],
    ['start 1440', { start: 1440 }],
    ['start 정수 아님', { start: 600.5 }],
    ['start 글', { start: '600' }],
    ['len −1', { len: -1 }],
    ['len 1441', { len: 1441 }],
    ['len NaN', { len: Number.NaN }],
    ['name 101자', { name: '가'.repeat(101) }],
    ['name null', { name: null }],
    ['chart 21자', { chart: '1'.repeat(21) }],
    ['chart 숫자', { chart: 1042 }],
    ['kindName 101자', { kindName: '나'.repeat(101) }],
    ['kindName 없음', { kindName: undefined }],
    ['staffMark 11자', { staffMark: '다'.repeat(11) }],
    ['cancelled 글자', { cancelled: 'false' }],
    ['cancelled 없음', { cancelled: undefined }],
  ])('AC-9007.1: %s → null', (_name, over) => {
    expect(readGcalAppts([ok(), ok(over)])).toBeNull()
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['객체', { 0: {} }],
    ['글', 'x'],
    ['줄이 null', [null]],
    ['줄이 배열', [[]]],
    ['줄이 글', ['x']],
  ])('AC-9007.1: 배열 아님·줄 모양 아님(%s) → null', (_name, x) => {
    expect(readGcalAppts(x)).toBeNull()
  })
})
