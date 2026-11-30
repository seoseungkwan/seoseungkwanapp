import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import type { DayHours } from '@/types/clinicProfile'
import type { FollowupRow, RecallRow, UndecidedRow } from '@/types/patients'
import {
  REVISIT_COLUMNS,
  REVISIT_DEFAULTS,
  blankRevisitRow,
  checkRevisitDefaults,
  isMobile,
  isOffDay,
  nextOpenDay,
  phoneDigits,
  readRevisitDefaults,
  revisitCells,
  revisitMarkKey,
  revisitProblems,
  revisitRange,
  revisitRow,
  revisitSource,
  revisitUrl,
  undecidedRevisitRow,
  type ClosedInfo,
  type RevisitDefaults,
} from './revisit'

// 리비짓 캘린더용 줄 계산(spec patients-excel REQ-9604·9605·9606·9607). 이름·전화·차트번호·날짜는 모두 지어낸 값이다.
// 오늘은 2026-12-01 화요일이다(시안과 같다). 2026-12-06·12-13·12-20·12-27은 일요일이다

const TODAY = '2026-12-01'
const RANGE = { from: '2026-12-02', to: '2026-12-31' }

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

describe('AC-9604.3 넣을 날짜: 오늘 다음 날 ~ 30일 뒤', () => {
  it('AC-9604.3: 오늘 T면 T+1 ~ T+30', () => {
    expect(revisitRange(TODAY)).toEqual({ from: '2026-12-02', to: '2026-12-31' })
  })

  it('AC-9604.3: 월말·연말·윤년을 넘어도 날짜로 센다', () => {
    expect(revisitRange('2026-01-31')).toEqual({ from: '2026-02-01', to: '2026-03-02' })
    expect(revisitRange('2026-12-15')).toEqual({ from: '2026-12-16', to: '2027-01-14' })
    expect(revisitRange('2028-02-28')).toEqual({ from: '2028-02-29', to: '2028-03-29' })
  })

  it('AC-9604.3: 끝이 시작보다 앞이면 시작 하루로 고른다', () => {
    const view = { rows: [fu({ key: 'f|1|1|2026-12-10', name: '가', next: '2026-12-10' }), fu({ key: 'f|2|2|2026-12-11', name: '나', next: '2026-12-11' })], undecided: [] }
    const pick = revisitSource('followup', view, { from: '2026-12-10', to: '2026-12-03' }, false)
    expect(pick.rows.map((row) => row.name)).toEqual(['가'])
  })
})

describe('AC-9604.4 줄 고르기: F/U는 예정만 · 정기 주사는 다음 예정일 · 예약일자 → 이름 차례', () => {
  const rows = [
    fu({ key: 'f|5|1880|2026-12-06', name: '한소율', next: '2026-12-06', chart: '1880' }),
    fu({ key: 'f|3|587|2026-12-03', name: '이도윤', next: '2026-12-03', chart: '587' }),
    fu({ key: 'f|1|1042|2026-12-02', name: '김하늘', next: '2026-12-02', visitKind: '주사' }),
    fu({ key: 'f|2|2213|2026-12-02', name: '가나다', next: '2026-12-02', chart: '2213' }),
    fu({ key: 'f|9|700|2026-12-04', name: '조건부', next: '2026-12-04', plan: '조건부' }),
    fu({ key: 'f|7|701|2026-12-01', name: '오늘분', next: '2026-12-01' }),
    fu({ key: 'f|8|702|2027-01-01', name: '넘은분', next: '2027-01-01' }),
    fu({ key: 'f|6|703|2026-12-31', name: '끝날분', next: '2026-12-31' }),
  ]

  it('AC-9604.4: 조건부·기간 밖은 빼고 예약일자 → 이름 차례(끝 날 포함)', () => {
    const pick = revisitSource('followup', { rows, undecided: [] }, RANGE, false)
    expect(pick.rows.map((row) => row.name)).toEqual(['가나다', '김하늘', '이도윤', '한소율', '끝날분'])
    expect(pick.hidden).toBe(0)
  })

  it('AC-9604.4: F/U 줄은 열쇠·이름·전화·차트번호·다음 날짜·구분·원장님이 쓴 말을 싣는다', () => {
    const pick = revisitSource('followup', { rows: [rows[2]], undecided: [] }, RANGE, false)
    expect(pick.rows).toEqual([
      { key: 'f|1|1042|2026-12-02', name: '김하늘', phone: '010-0000-1101', chart: '1042', date: '2026-12-02', visitKind: '주사', label: '', note: '2주 뒤 재진' },
    ])
  })

  it('AC-9604.4: 아직 안 넣은 분만이면 리비짓에 넣음 줄을 빼고 뺀 수를 센다', () => {
    const marked = rows.map((row) => (row.name === '김하늘' || row.name === '넘은분' ? { ...row, revisit: true } : row))
    const pick = revisitSource('followup', { rows: marked, undecided: [] }, RANGE, true)
    expect(pick.rows.map((row) => row.name)).toEqual(['가나다', '이도윤', '한소율', '끝날분'])
    // 기간 밖(넘은분)은 원래 안 나오므로 세지 않는다
    expect(pick.hidden).toBe(1)
    const all = revisitSource('followup', { rows: marked, undecided: [] }, RANGE, false)
    expect(all.rows.map((row) => row.name)).toContain('김하늘')
    expect(all.hidden).toBe(0)
  })

  it('AC-9604.4: revisit 칸이 없는 줄(지금 시험 자료)은 안 넣은 줄이다', () => {
    const plain: FollowupRow = { ...rows[2] }
    delete plain.revisit
    expect(revisitSource('followup', { rows: [plain], undecided: [] }, RANGE, true).rows).toHaveLength(1)
  })

  it('AC-9604.4: 정기 주사는 다음 예정일이 넣을 날짜 안인 줄 · 예약일자 → 이름 차례 · 종류 이름을 싣는다', () => {
    const recall = [
      rc({ key: 'r|cartilage|58|2026-12-13', name: '임채원', due: '2026-12-13', chart: '58' }),
      rc({ key: 'r|vitd|3305|2026-12-07', name: '배수아', due: '2026-12-07', chart: '3305', ruleId: 'vitd', label: '비타민D 주사', months: 3, evidence: '비타민D 근육주사' }),
      rc({ key: 'r|cartilage|412|2026-12-10', name: '문지호', due: '2026-12-10' }),
      rc({ key: 'r|cartilage|9|2026-11-20', name: '지난분', due: '2026-11-20', status: '지남' }),
      rc({ key: 'r|cartilage|8|2026-12-07', name: '가람', due: '2026-12-07', chart: '8' }),
    ]
    const pick = revisitSource('recall', { rows: recall }, RANGE, false)
    expect(pick.rows.map((row) => row.name)).toEqual(['가람', '배수아', '문지호', '임채원'])
    expect(pick.undecided).toEqual([])
    expect(pick.rows[1]).toEqual({
      key: 'r|vitd|3305|2026-12-07',
      name: '배수아',
      phone: '010-0000-3301',
      chart: '3305',
      date: '2026-12-07',
      visitKind: null,
      label: '비타민D 주사',
      note: '비타민D 근육주사',
    })
  })

  it('AC-9604.4: 정기 주사도 아직 안 넣은 분만이면 넣음 줄을 빼고 센다', () => {
    const recall = [rc({ key: 'r|c|1|2026-12-10', name: '가', due: '2026-12-10', revisit: true }), rc({ key: 'r|c|2|2026-12-11', name: '나', due: '2026-12-11' })]
    const pick = revisitSource('recall', { rows: recall }, RANGE, true)
    expect(pick.rows.map((row) => row.name)).toEqual(['나'])
    expect(pick.hidden).toBe(1)
  })

  it('AC-9604.4: 받은 보기 모양 줄을 고치지 않는다', () => {
    const view = { rows: rows.map((row) => ({ ...row })), undecided: [] }
    const before = JSON.stringify(view)
    revisitSource('followup', view, RANGE, true)
    expect(JSON.stringify(view)).toBe(before)
  })
})

describe('AC-9605.7 날짜 미정 거르기와 넣기', () => {
  const undecided = [
    und({ key: 'f|11|920|', name: '오지환' }),
    und({ key: 'f|12|2650|', name: '서다인', chart: '2650', phone: '010-0000-1202', lastVisit: '2026-11-30', evidence: '경과 보고 재진' }),
  ]

  it('AC-9605.7: 날짜 미정 줄을 그대로(열쇠·이름·전화·차트번호·마지막 진료·원장님이 쓴 말) 싣는다', () => {
    const pick = revisitSource('followup', { rows: [], undecided }, RANGE, false)
    expect(pick.undecided).toEqual([
      { key: 'f|11|920|', name: '오지환', phone: '010-0000-1201', chart: '920', lastVisit: '2026-12-01', note: '좋아지지 않으면 다시 오세요' },
      { key: 'f|12|2650|', name: '서다인', phone: '010-0000-1202', chart: '2650', lastVisit: '2026-11-30', note: '경과 보고 재진' },
    ])
  })

  it('AC-9605.7: 아직 안 넣은 분만이면 넣음 표시가 있는 사람은 목록에 없고 뺀 수에 든다', () => {
    const marked = [{ ...undecided[0], revisit: true }, undecided[1]]
    const pick = revisitSource('followup', { rows: [fu({ key: 'f|1|1|2026-12-03', name: '가', next: '2026-12-03', revisit: true })], undecided: marked }, RANGE, true)
    expect(pick.undecided.map((row) => row.name)).toEqual(['서다인'])
    expect(pick.hidden).toBe(2)
    expect(revisitSource('followup', { rows: [], undecided: marked }, RANGE, false).undecided).toHaveLength(2)
  })

  it('AC-9605.7: [넣기] 줄은 예약일자 = 고른 날, 진료항목 = F/U 구분이 F/U 값, 열쇠는 날짜 미정 줄 열쇠', () => {
    const d = { ...D, itemFollowup: '재진', time: '09:40', staff: '김원장', memo: '전화 예약' }
    const pick = revisitSource('followup', { rows: [], undecided }, RANGE, false)
    const row = undecidedRevisitRow(pick.undecided[0], '2026-12-09', d)
    expect(row.id).toBe('f|11|920|')
    expect(row.key).toBe('f|11|920|')
    expect(row.cells).toEqual({
      진료상태: '예약 예정',
      이름: '오지환',
      전화번호: '01000001201',
      주민등록번호: '',
      차트번호: '920',
      예약일자: '2026-12-09',
      예약시간: '09:40',
      진료항목: '재진',
      담당자: '김원장',
      메모: '전화 예약',
    })
    expect(row.initial).toEqual(row.cells)
    expect(row.initial).not.toBe(row.cells)
    expect(row.note).toBe('좋아지지 않으면 다시 오세요')
  })
})

describe('AC-9604.5 10칸 채우기', () => {
  it('AC-9604.5: F/U 구분이 주사면 진료항목 주사 값, F/U면 F/U 값. 전화는 숫자만 · 주민등록번호 빈칸', () => {
    const pick = revisitSource(
      'followup',
      {
        rows: [
          fu({ key: 'f|1|1042|2026-12-02', name: '김하늘', next: '2026-12-02', visitKind: '주사', evidence: '2주 뒤 주사 예정' }),
          fu({ key: 'f|2|0076|2026-12-03', name: '박서준', next: '2026-12-03', chart: '0076', phone: '010 0000-1102' }),
        ],
        undecided: [],
      },
      RANGE,
      false,
    )
    const [injection, followup] = pick.rows.map((source) => revisitRow(source, D, 'followup'))
    expect(injection).toEqual({
      id: 'f|1|1042|2026-12-02',
      key: 'f|1|1042|2026-12-02',
      cells: {
        진료상태: '예약 예정',
        이름: '김하늘',
        전화번호: '01000001101',
        주민등록번호: '',
        차트번호: '1042',
        예약일자: '2026-12-02',
        예약시간: '',
        진료항목: '주사',
        담당자: '',
        메모: '',
      },
      initial: injection.cells,
      note: '2주 뒤 주사 예정',
    })
    expect(injection.initial).not.toBe(injection.cells)
    expect(followup.cells.진료항목).toBe('진료')
    expect(followup.cells.전화번호).toBe('01000001102')
    expect(followup.cells.차트번호).toBe('0076')
  })

  it('AC-9604.5: 처음 넣는 값(진료상태·예약시간·진료항목·담당자·메모)을 따른다', () => {
    const d: RevisitDefaults = { ...D, status: '접수 예정', itemInjection: '연골주사', itemFollowup: '재진', time: '10:00', staff: '이원장', memo: '카톡 예약' }
    const source = { key: 'f|1|1|2026-12-02', name: '가', phone: '010-0000-0001', chart: '1', date: '2026-12-02', visitKind: '주사' as const, label: '', note: '' }
    expect(revisitRow(source, d, 'followup').cells).toMatchObject({ 진료상태: '접수 예정', 예약시간: '10:00', 진료항목: '연골주사', 담당자: '이원장', 메모: '카톡 예약' })
    expect(revisitRow({ ...source, visitKind: 'F/U' }, d, 'followup').cells.진료항목).toBe('재진')
  })

  it('AC-9604.5: 정기 주사는 진료항목 — 정기 주사가 비면 그 줄 주사 종류 이름, 있으면 그 값', () => {
    const source = { key: 'r|c|412|2026-12-10', name: '문지호', phone: '010-0000-3301', chart: '412', date: '2026-12-10', visitKind: null, label: '연골주사', note: '아라간 3회째' }
    const row = revisitRow(source, D, 'recall')
    expect(row.cells).toEqual({
      진료상태: '예약 예정',
      이름: '문지호',
      전화번호: '01000003301',
      주민등록번호: '',
      차트번호: '412',
      예약일자: '2026-12-10',
      예약시간: '',
      진료항목: '연골주사',
      담당자: '',
      메모: '',
    })
    expect(row.note).toBe('아라간 3회째')
    expect(revisitRow(source, { ...D, itemRecall: '주사' }, 'recall').cells.진료항목).toBe('주사')
  })

  it('AC-9606.1: 파일 10칸은 리비짓 양식 차례이고 원장님이 쓴 말은 들어가지 않는다', () => {
    expect(REVISIT_COLUMNS).toEqual(['진료상태', '이름', '전화번호', '주민등록번호', '차트번호', '예약일자', '예약시간', '진료항목', '담당자', '메모'])
    const source = { key: 'r|c|58|2026-12-13', name: '임채원', phone: '010-0000-3303', chart: '58', date: '2026-12-13', visitKind: null, label: '연골주사', note: '연골주사 1회' }
    const row = revisitRow(source, { ...D, time: '09:40' }, 'recall')
    expect(revisitCells({ ...row, cells: { ...row.cells, 주민등록번호: '900101-1******' } })).toEqual([
      '예약 예정',
      '임채원',
      '01000003303',
      '900101-1******',
      '58',
      '2026-12-13',
      '09:40',
      '연골주사',
      '',
      '',
    ])
  })
})

describe('AC-9605.2 빈 줄 더하기', () => {
  it('AC-9605.2: 진료상태·예약시간·담당자·메모는 처음 넣는 값, 나머지·원장님이 쓴 말은 빈칸, 열쇠 없음', () => {
    const row = blankRevisitRow('n1', { ...D, time: '14:30', staff: '김원장', memo: '추가' })
    expect(row).toEqual({
      id: 'n1',
      key: null,
      cells: { 진료상태: '예약 예정', 이름: '', 전화번호: '', 주민등록번호: '', 차트번호: '', 예약일자: '', 예약시간: '14:30', 진료항목: '', 담당자: '김원장', 메모: '추가' },
      initial: row.cells,
      note: '',
    })
    expect(row.initial).not.toBe(row.cells)
  })
})

describe('AC-9605.4 휴대폰 판단 · 전화 숫자만', () => {
  it('AC-9604.5: 전화는 줄표·빈칸을 뺀 글', () => {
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

describe('AC-9605.3 일요일 · 휴진일 · 휴진 요일과 다음 진료일', () => {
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

  it('AC-9605.3: 다음 진료일은 그 다음 날부터 쉬는 날이 아닌 첫날', () => {
    expect(nextOpenDay('2026-12-06', null)).toBe('2026-12-07')
    // 12-25(금) 휴진 → 26 토요일 휴진 요일 → 27 일요일 → 28 휴진일 → 29(화)
    expect(nextOpenDay('2026-12-25', closed)).toBe('2026-12-29')
    expect(nextOpenDay('2026-12-31', closed)).toBe('2027-01-01')
  })

  it('AC-9605.3: 60일 안에 진료일이 없거나 날짜가 아니면 null', () => {
    const allClosed: ClosedInfo = { hours: [null, null, null, null, null, null, null], closedDates: [] }
    expect(nextOpenDay('2026-12-06', allClosed)).toBeNull()
    // 월요일만 진료: 2026-12-06(일) 다음은 12-07(월), 12-07 다음은 12-14(월)
    const mondayOnly: ClosedInfo = { hours: [open, null, null, null, null, null, null], closedDates: [] }
    expect(nextOpenDay('2026-12-06', mondayOnly)).toBe('2026-12-07')
    expect(nextOpenDay('2026-12-07', mondayOnly)).toBe('2026-12-14')
    expect(nextOpenDay('', null)).toBeNull()
    expect(nextOpenDay('2026-02-30', null)).toBeNull()
  })

  it('AC-9605.3: 60일째는 되고 61일째는 안 된다', () => {
    const everyDay: DayHours[] = [open, open, open, open, open, open, open]
    // 2026-11-30(월)에서 1~59일째(12-01 ~ 2027-01-28) 휴진 → 60일째 2027-01-29(금)
    const days59 = Array.from({ length: 59 }, (_, i) => addDays('2026-11-30', i + 1))
    expect(nextOpenDay('2026-11-30', { hours: everyDay, closedDates: days59 })).toBe('2027-01-29')
    // 60일째도 휴진이면 61일째 2027-01-30(토)는 진료일이지만 보지 않는다
    expect(nextOpenDay('2026-11-30', { hours: everyDay, closedDates: [...days59, '2027-01-29'] })).toBeNull()
  })
})

describe('AC-9605.6 칸 문제(이름 · 예약일자 · 예약시간)', () => {
  const ok = blankRevisitRow('n1', D).cells
  const cells = { ...ok, 이름: '김하늘', 예약일자: '2026-12-02' }

  it('AC-9605.6: 이름이 있고 예약일자가 있는 날짜, 예약시간이 빈칸이거나 HH:MM이면 문제 없음', () => {
    expect(revisitProblems(cells)).toEqual([])
    expect(revisitProblems({ ...cells, 예약시간: '00:00' })).toEqual([])
    expect(revisitProblems({ ...cells, 예약시간: '23:59' })).toEqual([])
    expect(revisitProblems({ ...cells, 예약시간: ' 14:30 ', 이름: ' 김하늘 ' })).toEqual([])
  })

  it('AC-9605.6: 이름 빈칸 · 날짜가 아닌 예약일자 · 틀린 예약시간은 그 칸', () => {
    expect(revisitProblems({ ...cells, 이름: '  ' })).toEqual(['이름'])
    for (const day of ['', '2026-12-32', '2026-2-3', '12월 2일', '2026/12/02']) expect(revisitProblems({ ...cells, 예약일자: day }), day).toEqual(['예약일자'])
    for (const time of ['24:00', '9:40', '14:60', '오후 2시', '14:30:00']) expect(revisitProblems({ ...cells, 예약시간: time }), time).toEqual(['예약시간'])
    expect(revisitProblems({ ...cells, 이름: '', 예약일자: '', 예약시간: 'x' })).toEqual(['이름', '예약일자', '예약시간'])
  })
})

describe('AC-9606.3 리비짓에 넣음 표시 열쇠', () => {
  it('AC-9606.3: 줄 열쇠 앞에 v|', () => {
    expect(revisitMarkKey('f|1001|1042|2026-12-02')).toBe('v|f|1001|1042|2026-12-02')
    expect(revisitMarkKey('f|1001|920|')).toBe('v|f|1001|920|')
    expect(revisitMarkKey('r|cartilage|412|2026-12-10')).toBe('v|r|cartilage|412|2026-12-10')
  })
})

describe('AC-9607.2 처음 넣는 값 읽기', () => {
  it('AC-9607.2: 기본값', () => {
    expect(REVISIT_DEFAULTS).toEqual({ status: '예약 예정', itemInjection: '주사', itemFollowup: '진료', itemRecall: '', time: '', staff: '', memo: '', url: '' })
  })

  it('AC-9607.2: 저장한 값이 없거나 객체가 아니면 모두 기본값', () => {
    for (const x of [null, undefined, 'x', 1, [], { v: 1 }]) expect(readRevisitDefaults(x)).toEqual(REVISIT_DEFAULTS)
  })

  it('AC-9607.2: 맞는 칸은 그대로, 리비짓 주소는 https를 붙인 값', () => {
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
      status: '접수 예정',
      itemInjection: '연골주사',
      itemFollowup: '재진',
      itemRecall: '정기 주사',
      time: '09:40',
      staff: '김원장',
      memo: '카톡 예약',
      url: 'https://re-visit.kr/clinic/hospital/calendar',
    })
  })

  it('AC-9607.2: 틀린 칸만 기본값으로 바꾼다', () => {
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
    expect(readRevisitDefaults({ v: 1, memo: 'm'.repeat(100), staff: 's'.repeat(30) })).toEqual({ ...REVISIT_DEFAULTS, memo: 'm'.repeat(100), staff: 's'.repeat(30) })
  })
})

describe('AC-9607.3 처음 넣는 값 검사와 리비짓 주소', () => {
  it('AC-9607.3: 맞으면 null', () => {
    expect(checkRevisitDefaults(D)).toBeNull()
    expect(checkRevisitDefaults({ ...D, status: 's'.repeat(30), itemInjection: 'i'.repeat(30), staff: 's'.repeat(30), memo: 'm'.repeat(100), time: '23:59', url: 're-visit.kr/a' })).toBeNull()
  })

  it('AC-9607.3: 진료상태 1~30자', () => {
    expect(checkRevisitDefaults({ ...D, status: '' })).toBe('status')
    expect(checkRevisitDefaults({ ...D, status: '   ' })).toBe('status')
    expect(checkRevisitDefaults({ ...D, status: 's'.repeat(31) })).toBe('status')
  })

  it('AC-9607.3: 진료항목·담당자 30자, 메모 100자까지', () => {
    for (const key of ['itemInjection', 'itemFollowup', 'itemRecall', 'staff'] as const) {
      expect(checkRevisitDefaults({ ...D, [key]: 'x'.repeat(31) }), key).toBe('length')
    }
    expect(checkRevisitDefaults({ ...D, memo: 'm'.repeat(101) })).toBe('length')
  })

  it('AC-9607.3: 예약시간은 빈칸 또는 HH:MM', () => {
    for (const time of ['9:40', '24:00', '오전 10시', '10:00:00']) expect(checkRevisitDefaults({ ...D, time }), time).toBe('time')
  })

  it('AC-9607.3: 리비짓 주소는 빈칸 또는 re-visit.kr 주소', () => {
    for (const url of ['https://example.com', 'http://re-visit.kr/a', 'javascript:alert(1)', 'https://re-visit.kr.evil.com/a', 'https://user@re-visit.kr/a']) {
      expect(checkRevisitDefaults({ ...D, url }), url).toBe('url')
    }
  })

  it('AC-9607.3: 리비짓 주소 밖의 칸에 전화·주민번호·메일 모양이면 private', () => {
    expect(checkRevisitDefaults({ ...D, memo: '010-0000-1101로 연락' })).toBe('private')
    expect(checkRevisitDefaults({ ...D, staff: '900101-1234567' })).toBe('private')
    expect(checkRevisitDefaults({ ...D, itemRecall: 'a@b.kr' })).toBe('private')
    expect(checkRevisitDefaults({ ...D, status: '예약 010-0000-1101' })).toBe('private')
  })

  it('AC-9607.3: 리비짓 주소 — 빈칸은 빈칸, https가 없으면 붙이고 re-visit.kr와 그 아래 주소만', () => {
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

describe('AC-9608.2 화면이 부르는 계산은 xlsx를 불러오지 않는다', () => {
  it('AC-9608.2: revisit.ts는 xlsx·excel.ts를 import하지 않는다(엑셀 바이트는 Worker가 누를 때만 만든다)', () => {
    const source = readFileSync(new URL('./revisit.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/from ['"]xlsx['"]/)
    expect(source).not.toMatch(/['"]\.\/excel['"]/)
    expect(source).not.toMatch(/import\(/)
  })
})
