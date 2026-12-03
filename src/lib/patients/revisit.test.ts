import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { DayHours } from '@/types/clinicProfile'
import type { FollowupRow, RecallRow, RevisitGcalRow, UndecidedRow } from '@/types/patients'
import {
  REVISIT_COLUMNS,
  REVISIT_DEFAULTS,
  REVISIT_RRN,
  blankRevisitRow,
  checkRevisitDefaults,
  gcalRevisitRow,
  isMobile,
  isOffDay,
  isRevisitTime,
  phoneDigits,
  readRevisitDefaults,
  revisitCells,
  revisitDay,
  revisitExcelName,
  revisitMarkKey,
  revisitProblems,
  revisitRow,
  revisitSource,
  revisitUrl,
  undecidedRevisitRow,
  type ClosedInfo,
  type RevisitDefaults,
} from './revisit'

// 리비짓 캘린더용 줄 계산(spec revisit-day REQ-8602·8603·8604, 바탕 patients-excel). 이름·전화·차트번호·날짜는 모두 지어낸 값이다.
// 오늘은 2026-12-01 화요일, 넣을 날짜는 다음 날 2026-12-02 수요일이다. 2026-12-06은 일요일이다

const TODAY = '2026-12-01'
const DAY = '2026-12-02'

const fu = (over: Partial<FollowupRow> & Pick<FollowupRow, 'key' | 'name' | 'next'>): FollowupRow => ({
  chart: '1042',
  phone: '010-0000-1101',
  lastVisit: '2026-11-17',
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
const und = (over: Partial<UndecidedRow> & Pick<UndecidedRow, 'key' | 'name'>): UndecidedRow => ({
  chart: '920',
  phone: '010-0000-1201',
  lastVisit: '2026-12-01',
  nextLabel: '미정',
  evidence: '좋아지지 않으면 다시 오세요',
  revisit: false,
  ...over,
})
const rc = (over: Partial<RecallRow> & Pick<RecallRow, 'key' | 'name' | 'due'>): RecallRow => ({
  ruleId: 'cartilage',
  label: '연골주사',
  months: 6,
  chart: '412',
  phone: '010-0000-3301',
  last: '2026-06-10',
  status: '예정',
  evidence: '아라간 3회째',
  contacted: false,
  revisit: false,
  ...over,
})

const D: RevisitDefaults = { ...REVISIT_DEFAULTS }

describe('AC-8602.1 넣을 날짜: 오늘 다음 날 하루', () => {
  it('AC-8602.1: 오늘 T면 T+1 하루', () => {
    expect(revisitDay(TODAY)).toBe('2026-12-02')
  })

  it('AC-8602.1: 월말·연말·윤년을 넘어도 날짜로 센다', () => {
    expect(revisitDay('2026-01-31')).toBe('2026-02-01')
    expect(revisitDay('2026-11-30')).toBe('2026-12-01')
    expect(revisitDay('2026-12-31')).toBe('2027-01-01')
    expect(revisitDay('2028-02-28')).toBe('2028-02-29')
  })
})

describe('AC-8602.2 줄 고르기: 그날 줄만 · F/U는 예정만 · 정기 주사는 다음 예정일 · 이름 차례', () => {
  const rows = [
    fu({ key: 'f|5|1880|2026-12-02', name: '한소율', next: DAY, chart: '1880' }),
    fu({ key: 'f|3|587|2026-12-02', name: '이도윤', next: DAY, chart: '587' }),
    fu({ key: 'f|1|1042|2026-12-02', name: '김하늘', next: DAY, visitKind: '주사' }),
    fu({ key: 'f|2|2213|2026-12-03', name: '가나다', next: '2026-12-03', chart: '2213' }),
    fu({ key: 'f|9|700|2026-12-02', name: '조건부', next: DAY, plan: '조건부' }),
    fu({ key: 'f|7|701|2026-12-01', name: '오늘분', next: '2026-12-01' }),
    fu({ key: 'f|8|702|2027-01-01', name: '먼날분', next: '2027-01-01' }),
  ]

  it('AC-8602.2: 다음 날짜가 넣을 날짜인 예정 줄만(조건부·다른 날은 뺌) 이름 차례', () => {
    const pick = revisitSource('followup', { rows, undecided: [] }, DAY, false)
    expect(pick.rows.map((row) => row.name)).toEqual(['김하늘', '이도윤', '한소율'])
    expect(pick.hidden).toBe(0)
    expect(revisitSource('followup', { rows, undecided: [] }, '2026-12-03', false).rows.map((row) => row.name)).toEqual(['가나다'])
    expect(revisitSource('followup', { rows, undecided: [] }, '2026-12-04', false).rows).toEqual([])
  })

  it('AC-8602.2: 이름이 같으면 줄 열쇠 차례', () => {
    const same = [fu({ key: 'f|9|9|2026-12-02', name: '김하늘', next: DAY }), fu({ key: 'f|1|1|2026-12-02', name: '김하늘', next: DAY })]
    expect(revisitSource('followup', { rows: same, undecided: [] }, DAY, false).rows.map((row) => row.key)).toEqual(['f|1|1|2026-12-02', 'f|9|9|2026-12-02'])
  })

  it('AC-8602.2: F/U 줄은 열쇠·이름·전화·차트번호·다음 날짜·구분·원장님이 쓴 말을 싣는다', () => {
    const pick = revisitSource('followup', { rows: [rows[2]], undecided: [] }, DAY, false)
    expect(pick.rows).toEqual([
      { key: 'f|1|1042|2026-12-02', name: '김하늘', phone: '010-0000-1101', chart: '1042', date: DAY, visitKind: '주사', label: '', note: '2주 뒤 재진' },
    ])
  })

  it('AC-8602.2: 아직 안 넣은 분만이면 리비짓에 넣음 줄을 빼고 그날 줄 수만 센다', () => {
    const marked = rows.map((row) => (row.name === '김하늘' || row.name === '가나다' ? { ...row, revisit: true } : row))
    const pick = revisitSource('followup', { rows: marked, undecided: [] }, DAY, true)
    expect(pick.rows.map((row) => row.name)).toEqual(['이도윤', '한소율'])
    // 다른 날(가나다)은 원래 안 나오므로 세지 않는다
    expect(pick.hidden).toBe(1)
    const all = revisitSource('followup', { rows: marked, undecided: [] }, DAY, false)
    expect(all.rows.map((row) => row.name)).toContain('김하늘')
    expect(all.hidden).toBe(0)
  })

  it('AC-8602.2: revisit 칸이 없는 줄은 안 넣은 줄이다', () => {
    const plain: FollowupRow = { ...rows[2] }
    delete plain.revisit
    expect(revisitSource('followup', { rows: [plain], undecided: [] }, DAY, true).rows).toHaveLength(1)
  })

  it('AC-8602.2: 정기 주사는 다음 예정일이 넣을 날짜인 줄 · 이름 차례 · 종류 이름을 싣는다', () => {
    const recall = [
      rc({ key: 'r|cartilage|58|2026-12-02', name: '임채원', due: DAY, chart: '58' }),
      rc({ key: 'r|vitd|3305|2026-12-02', name: '배수아', due: DAY, chart: '3305', ruleId: 'vitd', label: '비타민D 주사', months: 3, evidence: '비타민D 근육주사' }),
      rc({ key: 'r|cartilage|412|2026-12-10', name: '문지호', due: '2026-12-10' }),
      rc({ key: 'r|cartilage|9|2026-11-20', name: '지난분', due: '2026-11-20', status: '지남' }),
      rc({ key: 'r|cartilage|8|2026-12-02', name: '가람', due: DAY, chart: '8' }),
    ]
    const pick = revisitSource('recall', { rows: recall }, DAY, false)
    expect(pick.rows.map((row) => row.name)).toEqual(['가람', '배수아', '임채원'])
    expect(pick.undecided).toEqual([])
    expect(pick.rows[1]).toEqual({
      key: 'r|vitd|3305|2026-12-02',
      name: '배수아',
      phone: '010-0000-3301',
      chart: '3305',
      date: DAY,
      visitKind: null,
      label: '비타민D 주사',
      note: '비타민D 근육주사',
    })
  })

  it('AC-8602.2: 정기 주사도 아직 안 넣은 분만이면 넣음 줄을 빼고 그날 줄 수만 센다', () => {
    const recall = [
      rc({ key: 'r|c|1|2026-12-02', name: '가', due: DAY, revisit: true }),
      rc({ key: 'r|c|2|2026-12-02', name: '나', due: DAY }),
      rc({ key: 'r|c|3|2026-12-03', name: '다', due: '2026-12-03', revisit: true }),
    ]
    const pick = revisitSource('recall', { rows: recall }, DAY, true)
    expect(pick.rows.map((row) => row.name)).toEqual(['나'])
    expect(pick.hidden).toBe(1)
  })

  it('AC-8602.2: 받은 보기 모양 줄을 고치지 않는다', () => {
    const view = { rows: rows.map((row) => ({ ...row })), undecided: [und({ key: 'f|11|920|', name: '오지환' })] }
    const before = JSON.stringify(view)
    revisitSource('followup', view, DAY, true)
    expect(JSON.stringify(view)).toBe(before)
  })
})

describe('AC-8602.2 날짜 미정 줄: 날짜와 상관없이 고르고 뺀 수에 든다', () => {
  const undecided = [
    und({ key: 'f|11|920|', name: '오지환' }),
    und({ key: 'f|12|2650|', name: '서다인', chart: '2650', phone: '010-0000-1202', lastVisit: '2026-11-30', evidence: '경과 보고 재진' }),
  ]

  it('AC-8602.2: 날짜 미정 줄을 그대로(열쇠·이름·전화·차트번호·마지막 진료·원장님이 쓴 말) 싣고 넣을 날짜와 상관없다', () => {
    const want = [
      { key: 'f|11|920|', name: '오지환', phone: '010-0000-1201', chart: '920', lastVisit: '2026-12-01', note: '좋아지지 않으면 다시 오세요' },
      { key: 'f|12|2650|', name: '서다인', phone: '010-0000-1202', chart: '2650', lastVisit: '2026-11-30', note: '경과 보고 재진' },
    ]
    expect(revisitSource('followup', { rows: [], undecided }, DAY, false).undecided).toEqual(want)
    expect(revisitSource('followup', { rows: [], undecided }, '2027-03-01', false).undecided).toEqual(want)
  })

  it('AC-8602.2: 아직 안 넣은 분만이면 넣음 표시가 있는 사람은 목록에 없고 뺀 수에 든다', () => {
    const marked = [{ ...undecided[0], revisit: true }, undecided[1]]
    const pick = revisitSource('followup', { rows: [fu({ key: 'f|1|1|2026-12-02', name: '가', next: DAY, revisit: true })], undecided: marked }, DAY, true)
    expect(pick.undecided.map((row) => row.name)).toEqual(['서다인'])
    expect(pick.hidden).toBe(2)
    // 그날 줄이 아니어도 날짜 미정에서 뺀 줄은 센다
    expect(revisitSource('followup', { rows: [], undecided: marked }, '2027-03-01', true).hidden).toBe(1)
    expect(revisitSource('followup', { rows: [], undecided: marked }, DAY, false).undecided).toHaveLength(2)
  })
})

describe('AC-8603.2 7칸 채우기', () => {
  it('AC-8603.2: 칸은 리비짓 양식(날짜 지정) 7칸 차례 그대로다', () => {
    expect(REVISIT_COLUMNS).toEqual(['환자명', '전화번호', '주민등록번호', '차트번호', '예약시간', '진료항목', '담당자'])
  })

  it('AC-8603.2·AC-9006.1: F/U 구분이 주사면 진료항목 주사 값, F/U면 F/U 값. 전화는 숫자만 · 주민등록번호 930710-1', () => {
    const pick = revisitSource(
      'followup',
      {
        rows: [
          fu({ key: 'f|1|1042|2026-12-02', name: '김하늘', next: DAY, visitKind: '주사', evidence: '2주 뒤 주사 예정' }),
          fu({ key: 'f|2|0076|2026-12-02', name: '박서준', next: DAY, chart: '0076', phone: '010 0000-1102' }),
        ],
        undecided: [],
      },
      DAY,
      false,
    )
    const [injection, followup] = pick.rows.map((source) => revisitRow(source, D, 'followup'))
    expect(injection).toEqual({
      id: 'f|1|1042|2026-12-02',
      key: 'f|1|1042|2026-12-02',
      cells: { 환자명: '김하늘', 전화번호: '01000001101', 주민등록번호: '930710-1', 차트번호: '1042', 예약시간: '', 진료항목: '주사', 담당자: '' },
      initial: injection.cells,
      note: '2주 뒤 주사 예정',
    })
    expect(injection.initial).not.toBe(injection.cells)
    expect(Object.keys(injection.cells)).toEqual([...REVISIT_COLUMNS])
    expect(followup.cells.진료항목).toBe('진료')
    expect(followup.cells.전화번호).toBe('01000001102')
    expect(followup.cells.차트번호).toBe('0076')
  })

  it('AC-8603.2: 처음 넣는 값(예약시간·진료항목·담당자)을 따른다', () => {
    const d: RevisitDefaults = { ...D, itemInjection: '연골주사', itemFollowup: '재진', time: '10:00', staff: '이원장' }
    const source = { key: 'f|1|1|2026-12-02', name: '가', phone: '010-0000-0001', chart: '1', date: DAY, visitKind: '주사' as const, label: '', note: '' }
    expect(revisitRow(source, d, 'followup').cells).toEqual({ 환자명: '가', 전화번호: '01000000001', 주민등록번호: '930710-1', 차트번호: '1', 예약시간: '10:00', 진료항목: '연골주사', 담당자: '이원장' })
    expect(revisitRow({ ...source, visitKind: 'F/U' }, d, 'followup').cells.진료항목).toBe('재진')
  })

  it('AC-8603.2: 정기 주사는 진료항목 — 정기 주사가 비면 그 줄 주사 종류 이름, 있으면 그 값', () => {
    const source = { key: 'r|c|412|2026-12-02', name: '문지호', phone: '010-0000-3301', chart: '412', date: DAY, visitKind: null, label: '연골주사', note: '아라간 3회째' }
    const row = revisitRow(source, D, 'recall')
    expect(row.cells).toEqual({ 환자명: '문지호', 전화번호: '01000003301', 주민등록번호: '930710-1', 차트번호: '412', 예약시간: '', 진료항목: '연골주사', 담당자: '' })
    expect(row.note).toBe('아라간 3회째')
    expect(revisitRow(source, { ...D, itemRecall: '주사' }, 'recall').cells.진료항목).toBe('주사')
  })

  it('AC-8603.2·AC-9006.1: [줄 더하기] 새 줄은 예약시간·담당자만 처음 넣는 값, 주민등록번호 930710-1, 나머지·원장님이 쓴 말은 빈칸, 열쇠 없음', () => {
    const row = blankRevisitRow('n1', { ...D, time: '14:30', staff: '김원장', itemFollowup: '재진' })
    expect(row).toEqual({
      id: 'n1',
      key: null,
      cells: { 환자명: '', 전화번호: '', 주민등록번호: '930710-1', 차트번호: '', 예약시간: '14:30', 진료항목: '', 담당자: '김원장' },
      initial: row.cells,
      note: '',
    })
    expect(row.initial).not.toBe(row.cells)
  })

  it('AC-8603.2·AC-9006.1: 날짜 미정에서 [넣기]한 줄은 진료항목 = F/U 구분이 F/U 값, 열쇠는 날짜 미정 줄 열쇠, 주민등록번호 930710-1', () => {
    const d = { ...D, itemFollowup: '재진', time: '09:40', staff: '김원장' }
    const u = revisitSource('followup', { rows: [], undecided: [und({ key: 'f|11|920|', name: '오지환' })] }, DAY, false).undecided[0]
    const row = undecidedRevisitRow(u, d)
    expect(row.id).toBe('f|11|920|')
    expect(row.key).toBe('f|11|920|')
    expect(row.cells).toEqual({ 환자명: '오지환', 전화번호: '01000001201', 주민등록번호: '930710-1', 차트번호: '920', 예약시간: '09:40', 진료항목: '재진', 담당자: '김원장' })
    expect(row.initial).toEqual(row.cells)
    expect(row.initial).not.toBe(row.cells)
    expect(row.note).toBe('좋아지지 않으면 다시 오세요')
  })

  it('AC-8603.2: 파일에 쓰는 7칸 글은 칸 차례이고 원장님이 쓴 말은 들어가지 않는다', () => {
    const source = { key: 'r|c|58|2026-12-02', name: '임채원', phone: '010-0000-3303', chart: '58', date: DAY, visitKind: null, label: '연골주사', note: '연골주사 1회' }
    const row = revisitRow(source, { ...D, time: '09:40', staff: '김원장' }, 'recall')
    expect(revisitCells({ ...row, cells: { ...row.cells, 주민등록번호: '900101-1' } })).toEqual(['임채원', '01000003303', '900101-1', '58', '09:40', '연골주사', '김원장'])
  })
})

describe('AC-8603.4·AC-9006.3 칸 문제(환자명 · 전화번호 · 예약시간)', () => {
  const cells = { ...blankRevisitRow('n1', D).cells, 환자명: '김하늘', 전화번호: '01000001101' }

  it('AC-9006.3: 전화번호가 빈칸이거나 줄표·빈칸뿐이면 그 칸(칸 차례: 환자명 → 전화번호 → 예약시간)', () => {
    for (const phone of ['', '   ', '-', ' - - ', '－—', '\t']) expect(revisitProblems({ ...cells, 전화번호: phone }), JSON.stringify(phone)).toEqual(['전화번호'])
    expect(revisitProblems({ ...cells, 환자명: '', 전화번호: '', 예약시간: 'x' })).toEqual(['환자명', '전화번호', '예약시간'])
  })

  it('AC-9006.3: 숫자가 있으면 휴대폰이 아니어도 막지 않는다(휴대폰 검사는 알림만)', () => {
    for (const phone of ['0212345678', '02-1234-5678', '010-0000-1101', '1']) expect(revisitProblems({ ...cells, 전화번호: phone }), phone).toEqual([])
  })

  it('AC-9006.3: 환자명·예약시간 막기는 그대로', () => {
    expect(revisitProblems({ ...cells, 환자명: ' ' })).toEqual(['환자명'])
    expect(revisitProblems({ ...cells, 예약시간: '9:40' })).toEqual(['예약시간'])
  })

  it('AC-8603.4: 환자명이 있고 예약시간이 빈칸이거나 HH:MM이면 문제 없음', () => {
    expect(revisitProblems(cells)).toEqual([])
    expect(revisitProblems({ ...cells, 예약시간: '00:00' })).toEqual([])
    expect(revisitProblems({ ...cells, 예약시간: '23:59' })).toEqual([])
    expect(revisitProblems({ ...cells, 예약시간: ' 14:30 ', 환자명: ' 김하늘 ' })).toEqual([])
    expect(revisitProblems({ ...cells, 예약시간: '   ' })).toEqual([])
  })

  it('AC-8603.4: 환자명 빈칸 · 틀린 예약시간은 그 칸(칸 차례)', () => {
    expect(revisitProblems({ ...cells, 환자명: '  ' })).toEqual(['환자명'])
    for (const time of ['24:00', '9:40', '14:60', '오후 2시', '14:30:00', '1430']) expect(revisitProblems({ ...cells, 예약시간: time }), time).toEqual(['예약시간'])
    expect(revisitProblems({ ...cells, 환자명: '', 예약시간: 'x' })).toEqual(['환자명', '예약시간'])
  })

  it('AC-8603.4: 예약시간 글 판단은 빈칸 또는 HH:MM(00:00~23:59)', () => {
    for (const time of ['', '00:00', '09:40', '23:59']) expect(isRevisitTime(time), time).toBe(true)
    for (const time of ['24:00', '9:40', '14:60', ' 14:30', '1430', '오전 10시']) expect(isRevisitTime(time), time).toBe(false)
  })
})

describe('AC-8601.5 파일 이름', () => {
  it('AC-8601.5: 리비짓_FU_{넣을 날짜}.xlsx · 리비짓_정기주사_{넣을 날짜}.xlsx', () => {
    expect(revisitExcelName('followup', DAY)).toBe('리비짓_FU_2026-12-02.xlsx')
    expect(revisitExcelName('recall', DAY)).toBe('리비짓_정기주사_2026-12-02.xlsx')
  })

  it('AC-8601.5: 날짜가 아니면 날짜를 넣지 않는다', () => {
    expect(revisitExcelName('recall', '김하늘')).toBe('리비짓_정기주사.xlsx')
    expect(revisitExcelName('followup', '')).toBe('리비짓_FU.xlsx')
    expect(revisitExcelName('followup', '2026-12-32')).toBe('리비짓_FU.xlsx')
  })

  it('AC-9005.8: 구글 예약 명단은 리비짓_예약_{넣을 날짜}.xlsx, 날짜가 아니면 리비짓_예약.xlsx', () => {
    expect(revisitExcelName('gcal', DAY)).toBe('리비짓_예약_2026-12-02.xlsx')
    expect(revisitExcelName('gcal', '김하늘')).toBe('리비짓_예약.xlsx')
    expect(revisitExcelName('gcal', '')).toBe('리비짓_예약.xlsx')
    expect(revisitExcelName('gcal', '2026-02-30')).toBe('리비짓_예약.xlsx')
  })
})

describe('AC-9605.4 휴대폰 판단 · 전화 숫자만', () => {
  it('AC-8603.2: 전화는 줄표·빈칸을 뺀 글', () => {
    expect(phoneDigits('010-0000-1101')).toBe('01000001101')
    expect(phoneDigits(' 010 0000 1101 ')).toBe('01000001101')
    expect(phoneDigits('010－0000—1101')).toBe('01000001101')
    expect(phoneDigits('')).toBe('')
  })

  it('AC-9605.4: 01[016789]로 시작하는 10~11자리(숫자만 본 값)만 휴대폰', () => {
    for (const phone of ['010-0000-1101', '01000001101', '011-000-1101', '016-0000-1101', '017 000 1101', '018-0000-1101', '019-0000-1101']) {
      expect(isMobile(phone), phone).toBe(true)
    }
    for (const phone of ['', '02-0000-1101', '031-000-1101', '012-0000-1101', '010-000-110', '010-0000-11011', '010.0000.1101', '+82-10-0000-1101', '010-0000-110가']) {
      expect(isMobile(phone), phone).toBe(false)
    }
  })
})

describe('AC-9605.3 일요일 · 휴진일 · 휴진 요일', () => {
  const open = { open: 540, close: 1080, lunchFrom: null, lunchTo: null }
  // 월~금 진료 · 토요일 휴진 요일 · 일요일 휴진
  const hours: DayHours[] = [open, open, open, open, open, null, null]
  const closed: ClosedInfo = { hours, closedDates: ['2026-12-25', '2026-12-28'] }

  it('AC-9605.3: 병원 정보가 없으면 일요일만 쉬는 날', () => {
    expect(isOffDay('2026-12-06', null)).toBe(true)
    expect(isOffDay('2026-12-05', null)).toBe(false)
    expect(isOffDay('2026-12-25', null)).toBe(false)
  })

  it('AC-9605.3: 휴진일 · 휴진 요일(예약 탭 휴진과 같은 규칙) · 일요일은 병원 정보와 상관없이', () => {
    expect(isOffDay('2026-12-25', closed)).toBe(true)
    expect(isOffDay('2026-12-05', closed)).toBe(true)
    expect(isOffDay('2026-12-04', closed)).toBe(false)
    const sundayOpen: ClosedInfo = { hours: [open, open, open, open, open, open, open], closedDates: [] }
    expect(isOffDay('2026-12-06', sundayOpen)).toBe(true)
  })

  it('AC-9605.3: 날짜가 아닌 글은 쉬는 날로 보지 않는다', () => {
    expect(isOffDay('', null)).toBe(false)
    expect(isOffDay('2026-12-32', closed)).toBe(false)
  })
})

describe('AC-9606.3 리비짓에 넣음 표시 열쇠', () => {
  it('AC-9606.3: 줄 열쇠 앞에 v|', () => {
    expect(revisitMarkKey('f|1001|1042|2026-12-02')).toBe('v|f|1001|1042|2026-12-02')
    expect(revisitMarkKey('f|1001|920|')).toBe('v|f|1001|920|')
    expect(revisitMarkKey('r|cartilage|412|2026-12-10')).toBe('v|r|cartilage|412|2026-12-10')
  })
})

describe('AC-8604.2 처음 넣는 값 읽기(진료상태·메모 없음)', () => {
  it('AC-8604.2: 기본값은 여섯 칸', () => {
    expect(REVISIT_DEFAULTS).toEqual({ itemInjection: '주사', itemFollowup: '진료', itemRecall: '', time: '', staff: '', url: '' })
    expect(Object.isFrozen(REVISIT_DEFAULTS)).toBe(true)
  })

  it('AC-8604.2: 저장한 값이 없거나 객체가 아니면 모두 기본값', () => {
    for (const x of [null, undefined, 'x', 1, [], { v: 1 }]) expect(readRevisitDefaults(x)).toEqual(REVISIT_DEFAULTS)
  })

  it('AC-8604.2: 옛 칸(status·memo)은 버리고 맞는 칸은 그대로, 리비짓 주소는 https를 붙인 값', () => {
    const saved = {
      v: 1,
      status: '접수 예정',
      itemInjection: '연골주사',
      itemFollowup: '재진',
      itemRecall: '정기 주사',
      time: '09:40',
      staff: '김원장',
      memo: '카톡 예약',
      url: 're-visit.kr/clinic/hospital/calendar',
    }
    expect(readRevisitDefaults(saved)).toEqual({
      itemInjection: '연골주사',
      itemFollowup: '재진',
      itemRecall: '정기 주사',
      time: '09:40',
      staff: '김원장',
      url: 'https://re-visit.kr/clinic/hospital/calendar',
    })
  })

  it('AC-8604.2: 틀린 칸만 기본값으로 바꾼다', () => {
    const saved = {
      v: 1,
      status: '',
      itemInjection: 'x'.repeat(31),
      itemFollowup: 5,
      itemRecall: '정기 주사',
      time: '9시',
      staff: '010-0000-1101',
      memo: 'm'.repeat(101),
      url: 'https://evil.example/re-visit.kr',
    }
    expect(readRevisitDefaults(saved)).toEqual({ ...REVISIT_DEFAULTS, itemRecall: '정기 주사' })
    expect(readRevisitDefaults({ v: 1, staff: 's'.repeat(30), itemFollowup: ' 재진 ' })).toEqual({ ...REVISIT_DEFAULTS, staff: 's'.repeat(30), itemFollowup: '재진' })
  })
})

describe('AC-8604.3 처음 넣는 값 검사', () => {
  it('AC-8604.3: 맞으면 null', () => {
    expect(checkRevisitDefaults(D)).toBeNull()
    expect(checkRevisitDefaults({ ...D, itemInjection: 'i'.repeat(30), itemFollowup: 'f'.repeat(30), itemRecall: 'r'.repeat(30), staff: 's'.repeat(30), time: '23:59', url: 're-visit.kr/a' })).toBeNull()
  })

  it('AC-8604.3: 진료항목·담당자는 30자까지', () => {
    for (const key of ['itemInjection', 'itemFollowup', 'itemRecall', 'staff'] as const) {
      expect(checkRevisitDefaults({ ...D, [key]: 'x'.repeat(31) }), key).toBe('length')
    }
  })

  it('AC-8604.3: 옛 칸(진료상태·메모)은 보지 않는다', () => {
    const old = { ...D, status: '', memo: 'm'.repeat(101) }
    expect(checkRevisitDefaults(old)).toBeNull()
  })

  it('AC-8604.3: 예약시간은 빈칸 또는 HH:MM', () => {
    for (const time of ['9:40', '24:00', '오전 10시', '10:00:00']) expect(checkRevisitDefaults({ ...D, time }), time).toBe('time')
  })

  it('AC-8604.3: 리비짓 주소는 빈칸 또는 re-visit.kr 주소', () => {
    for (const url of ['https://example.com', 'http://re-visit.kr/a', 'javascript:alert(1)', 'https://re-visit.kr.evil.com/a', 'https://user@re-visit.kr/a']) {
      expect(checkRevisitDefaults({ ...D, url }), url).toBe('url')
    }
  })

  it('AC-8604.3: 리비짓 주소 밖의 칸에 전화·주민번호·메일 모양이면 private', () => {
    expect(checkRevisitDefaults({ ...D, staff: '900101-1234567' })).toBe('private')
    expect(checkRevisitDefaults({ ...D, itemRecall: 'a@b.kr' })).toBe('private')
    expect(checkRevisitDefaults({ ...D, itemInjection: '010-0000-1101' })).toBe('private')
  })
})

describe('AC-9607.3 리비짓 주소', () => {
  it('AC-9607.3: 빈칸은 빈칸, https가 없으면 붙이고 re-visit.kr와 그 아래 주소만', () => {
    expect(revisitUrl('')).toBe('')
    expect(revisitUrl('   ')).toBe('')
    expect(revisitUrl('re-visit.kr/clinic/hospital/calendar')).toBe('https://re-visit.kr/clinic/hospital/calendar')
    expect(revisitUrl(' https://re-visit.kr/clinic ')).toBe('https://re-visit.kr/clinic')
    expect(revisitUrl('https://www.re-visit.kr/x')).toBe('https://www.re-visit.kr/x')
    expect(revisitUrl('RE-VISIT.KR/a')).toBe('https://re-visit.kr/a')
    for (const bad of ['example.com', 'http://re-visit.kr', 'ftp://re-visit.kr', 'javascript:alert(1)', 'https://re-visit.kr.evil.com', 'https://evilre-visit.kr', 'https://a:b@re-visit.kr', 'https://re-visit.kr:8443/a', 're visit.kr']) {
      expect(revisitUrl(bad), bad).toBeNull()
    }
  })

  it('AC-9607.3: 리비짓 주소는 300자까지', () => {
    const base = 'https://re-visit.kr/'
    expect(revisitUrl(base + 'a'.repeat(300 - base.length))).toBe(base + 'a'.repeat(300 - base.length))
    expect(revisitUrl(base + 'a'.repeat(301 - base.length))).toBeNull()
  })
})

describe('AC-9608.2·AC-8601.1 화면이 부르는 계산은 파일 만들기를 불러오지 않는다', () => {
  it.each(['./revisit.ts', './revisitGcal.ts'])('AC-8601.1·AC-9005.8: %s는 xlsx·fflate·excel.ts·revisitExcel.ts를 import하지 않는다(파일 바이트는 Worker가 누를 때만 만든다)', (file) => {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    expect(source).not.toMatch(/from ['"]xlsx['"]/)
    expect(source).not.toMatch(/from ['"]fflate['"]/)
    expect(source).not.toMatch(/['"]\.\/excel['"]/)
    expect(source).not.toMatch(/['"]\.\/revisitExcel['"]/)
    expect(source).not.toMatch(/revisitExcel['"]/)
    expect(source).not.toMatch(/import\(/)
  })
})

describe('AC-9006.1 세 칸 모든 줄의 주민등록번호 = 930710-1(처음 채운 값)', () => {
  const d: RevisitDefaults = { ...D, time: '09:40', staff: '김원장' }

  it('AC-9006.1: 값은 리비짓 양식 예시 930710-1 하나', () => {
    expect(REVISIT_RRN).toBe('930710-1')
  })

  it('AC-9006.1: F/U 줄 · 정기 주사 줄 · 날짜 미정 줄 · [줄 더하기] 줄 · 구글 예약 줄 모두 930710-1이고 initial도 같은 값(파란 칸 아님)', () => {
    const source = { key: 'f|1|1|2026-12-02', name: '가', phone: '010-0000-0001', chart: '1', date: DAY, visitKind: 'F/U' as const, label: '', note: '' }
    const u = { key: 'f|11|920|', name: '오지환', phone: '010-0000-1201', chart: '920', lastVisit: '2026-12-01', note: '' }
    const g: RevisitGcalRow = { key: 'g|20261202|1042', name: '김하늘', chart: '1042', phone: '01000001101', time: '10:00', items: '도수', note: '10:00 도수 50분', fu: false, revisit: false }
    const rows = [
      revisitRow(source, d, 'followup'),
      revisitRow({ ...source, key: 'r|c|1|2026-12-02', visitKind: null, label: '연골주사' }, d, 'recall'),
      undecidedRevisitRow(u, d),
      blankRevisitRow('n1', d),
      gcalRevisitRow(g, d),
    ]
    for (const row of rows) {
      expect(row.cells.주민등록번호, row.id).toBe('930710-1')
      expect(row.initial.주민등록번호, row.id).toBe(row.cells.주민등록번호)
    }
  })
})

describe('AC-9005.3 구글 예약 줄 → 7칸', () => {
  const g = (over: Partial<RevisitGcalRow> = {}): RevisitGcalRow => ({
    key: 'g|20261202|1042',
    name: '김하늘',
    chart: '1042',
    phone: '010-0000-1101',
    time: '10:00',
    items: '도수, 충격파',
    note: '10:00 도수 50분 (김) · 10:30 충격파 20분 (박)',
    fu: false,
    revisit: false,
    ...over,
  })
  const d: RevisitDefaults = { ...D, itemInjection: '연골주사', itemFollowup: '재진', itemRecall: '정기', time: '14:30', staff: '김원장' }

  it('AC-9005.3: 환자명·전화(줄표·빈칸 뺌)·930710-1·차트번호·가장 이른 시간·진료항목·담당자(처음 넣는 값 예약시간·진료항목은 쓰지 않음)', () => {
    const row = gcalRevisitRow(g(), d)
    expect(row).toEqual({
      id: 'g|20261202|1042',
      key: 'g|20261202|1042',
      cells: { 환자명: '김하늘', 전화번호: '01000001101', 주민등록번호: '930710-1', 차트번호: '1042', 예약시간: '10:00', 진료항목: '도수, 충격파', 담당자: '김원장' },
      initial: row.cells,
      note: '10:00 도수 50분 (김) · 10:30 충격파 20분 (박)',
      fu: false,
      missed: false,
    })
    expect(row.initial).not.toBe(row.cells)
    expect(Object.keys(row.cells)).toEqual([...REVISIT_COLUMNS])
    expect(revisitCells(row)).toEqual(['김하늘', '01000001101', '930710-1', '1042', '10:00', '도수, 충격파', '김원장'])
  })

  it('AC-9005.3: 진료항목이 빈 글이어도 처음 넣는 값으로 채우지 않는다 · 차트번호 없으면 빈칸', () => {
    const row = gcalRevisitRow(g({ key: 'g|20261202|#a1', chart: '', items: '' }), d)
    expect(row.cells.진료항목).toBe('')
    expect(row.cells.차트번호).toBe('')
    expect(row.cells.예약시간).toBe('10:00')
  })

  it('AC-9005.4·AC-9005.5: fu는 그대로, 번호를 못 찾은 줄(전화 빈 글)은 missed', () => {
    expect(gcalRevisitRow(g({ fu: true }), d).fu).toBe(true)
    const missed = gcalRevisitRow(g({ phone: '' }), d)
    expect(missed.missed).toBe(true)
    expect(missed.cells.전화번호).toBe('')
    expect(revisitProblems(missed.cells)).toEqual(['전화번호'])
    expect(gcalRevisitRow(g({ phone: '02-123-4567' }), d).missed).toBe(false)
  })

  it('AC-9005.3: F/U·정기 주사 줄에는 fu·missed가 없다(거짓)', () => {
    const source = { key: 'f|1|1|2026-12-02', name: '가', phone: '', chart: '1', date: DAY, visitKind: 'F/U' as const, label: '', note: '' }
    const row = revisitRow(source, d, 'followup')
    expect(row.fu ?? false).toBe(false)
    expect(row.missed ?? false).toBe(false)
  })
})
