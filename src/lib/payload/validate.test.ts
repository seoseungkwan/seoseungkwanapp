import { describe, expect, it, vi } from 'vitest'
import { aggregate } from '@/lib/analytics/aggregate'
import type { BoardTotals } from '@/lib/analytics/board'
import { buildSummary } from '@/lib/analytics/compare'
import { addDays, compareYmd, eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { injWeekMonth } from '@/lib/analytics/injWeek'
import { injWeekMore } from '@/lib/analytics/injWeekMore'
import type { ConsumptionRow } from '@/types/consumption'
import type { InjCell, InjWeekMonth, InjWeekSaveBody, InjWeekSpan } from '@/types/injWeek'
import { AGAIN_WINDOWS, type AgainWindow, type DayAgainPayload, type DayPayload, type MonthPayload, type MonthSections, type RevisitPayload } from '@/types/payload'
import { validateBoardTotals } from './board'
import { jsonbBytes } from './jsonbText'
import { toDayPayloads } from './toDayPayloads'
import { toMonthPayload } from './toMonthPayload'
import {
  hasPrivateShape,
  SNAPSHOT_BOARD_BYTES,
  SNAPSHOT_PART_BYTES,
  validateDayPayload,
  validateDoctorLine,
  validateInjWeekSave,
  validateMonthPayload,
  validateMonthSections,
  validateRxPick,
  validateSnapshotRow,
  validateStayCode,
} from './validate'

// board 몸 검사가 validateBoardTotals를 부르는지 보려고 흉내(spy)로 감싼다. 하는 일은 진짜 함수 그대로다(spec stats-board AC-10007.2)
vi.mock('./board', async (importOriginal) => {
  const real = await importOriginal<typeof import('./board')>()
  return { ...real, validateBoardTotals: vi.fn(real.validateBoardTotals) }
})

// 주민번호 모양은 소스에 통째로 쓰지 않는다(검문소가 막는다) — 조각을 이어 만든다
const idLike = () => ['900101', '1234567'].join('-')
const joinedIdLike = () => ['900101', '1234567'].join('')
const long = (n: number) => '가'.repeat(n)

// 정상 달 숫자. 시험마다 새로 만든다(고친 값이 다른 시험에 새지 않게)
function good(): MonthPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    month: '2026-09',
    partial: false,
    totals: { patients: 12, newPatients: 3, returning: 8, unknown: 1 },
    rx: [
      { code: '643503420', name: '가짜정 10mg', type: '약품', patients: 10, newPatients: 3, returning: 6, followup: [4, 3, 2, 1] },
      { code: 'AA154', name: '0.9% 가짜식염수 1000mL', type: '행위', patients: 2, newPatients: 0, returning: 2, followup: [2, 0, 0, 0] },
    ],
    groups: [{ id: 'g-manual', patients: 4, newPatients: 1, returning: 3, followup: [2, 1, 1, 0] }],
    revisit: { cohort: 3, within7: 1, within14: 2, within30: 2, after30: 1 },
    regions: [
      { name: '서울특별시 강남구 역삼1동', patients: 5 },
      { name: '주소 없음', patients: 7 },
    ],
  }
}

const REMOVE = Symbol('remove')

// good()의 path 자리를 value로 바꾼(REMOVE면 지운) 값. 검사는 unknown을 받으니 모양을 일부러 깨뜨린다
function edited(path: (string | number)[], value: unknown): unknown {
  const payload: unknown = good()
  let at = payload as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === REMOVE) delete at[last]
  else at[last] = value
  return payload
}

const rxList = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ code: `X${i}`, name: '가짜', type: '', patients: 1, newPatients: 0, returning: 1, followup: [1, 0, 0, 0] }))
const regionList = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `가짜동${i}`, patients: 5 }))

describe('AC-008.4 맞는 값은 새 객체로 그대로 돌려준다', () => {
  it('같은 내용', () => {
    expect(validateMonthPayload(good())).toEqual(good())
  })

  it('새 객체 — 돌려받은 것을 고쳐도 넣은 값은 그대로', () => {
    const input = good()
    const output = validateMonthPayload(input)!
    expect(output).not.toBe(input)
    output.totals.patients = 99
    output.rx[0].followup[0] = 99
    output.regions.pop()
    expect(input).toEqual(good())
  })

  it.each<[string, (string | number)[], unknown]>([
    ['일부 달', ['partial'], true],
    ['12월', ['month'], '2026-12'],
    ['처방명 100자', ['rx', 0, 'name'], long(100)],
    ['동네 이름 100자', ['regions', 1, 'name'], long(100)],
    // 비트 파일에 유형 칸이 없거나 처방명칭이 빈 칸이면 빈 글자다(집계 필수값이 아니라 오류가 아님)
    ['빈 유형', ['rx', 0, 'type'], ''],
    ['빈 처방명', ['rx', 0, 'name'], ''],
    ['처방·동네가 없는 달', ['rx'], []],
    ['동네가 없는 달', ['regions'], []],
    ['처방 5,000개', ['rx'], rxList(5_000)],
    ['동네 2,000개', ['regions'], regionList(2_000)],
  ])('경계: %s → 통과', (_, path, value) => {
    const payload = edited(path, value)
    expect(validateMonthPayload(payload)).toEqual(payload)
  })

  it('숫자가 모두 0인 달', () => {
    const payload = {
      ...good(),
      totals: { patients: 0, newPatients: 0, returning: 0, unknown: 0 },
      rx: [],
      groups: [],
      revisit: { cohort: 0, within7: 0, within14: 0, within30: 0, after30: 0 },
      regions: [],
    }
    expect(validateMonthPayload(payload)).toEqual(payload)
  })
})

describe('AC-008.4·AC-008.5 하나라도 어긋나면 null', () => {
  it.each([null, undefined, 'x', 42, true, [], [good()]])('객체가 아님: %j', (value) => {
    expect(validateMonthPayload(value)).toBeNull()
  })

  it.each<[string, (string | number)[], unknown]>([
    // 겉
    ['schemaVersion 1(파일럿 모양은 읽지 않는다)', ['schemaVersion'], 1],
    ["schemaVersion '2'", ['schemaVersion'], '2'],
    ['schemaVersion 없음', ['schemaVersion'], REMOVE],
    ['quality incomplete', ['quality'], 'incomplete'],
    ['quality 없음', ['quality'], REMOVE],
    ['13월', ['month'], '2026-13'],
    ['0월', ['month'], '2026-00'],
    ['한 자리 달', ['month'], '2026-9'],
    ['날짜', ['month'], '2026-09-01'],
    ['숫자 달', ['month'], 202609],
    ['달 없음', ['month'], REMOVE],
    ["partial 'false'", ['partial'], 'false'],
    ['partial 0', ['partial'], 0],
    ['partial 없음', ['partial'], REMOVE],
    ['정해진 열쇠 밖: 파일 이름', ['fileName'], '가짜환자.xls'],
    ['정해진 열쇠 밖: 저장 시각', ['savedAt'], '2026-10-27'],
    // 합계
    ['totals null', ['totals'], null],
    ['totals 배열', ['totals'], [12, 3, 8, 1]],
    ['totals 없음', ['totals'], REMOVE],
    ['환자 수 음수', ['totals', 'patients'], -1],
    ['환자 수 소수', ['totals', 'patients'], 12.5],
    ['환자 수 NaN', ['totals', 'patients'], NaN],
    ['환자 수 Infinity', ['totals', 'patients'], Infinity],
    ['환자 수 글자', ['totals', 'patients'], '12'],
    ['patients ≠ 신환+재진+알 수 없음', ['totals', 'patients'], 13],
    ['unknown 없음', ['totals', 'unknown'], REMOVE],
    ['totals에 열쇠 밖 칸', ['totals', 'patientIds'], [1, 2]],
    // 처방
    ['rx 객체', ['rx'], {}],
    ['rx null', ['rx'], null],
    ['rx 줄이 null', ['rx', 0], null],
    ['rx 줄이 글자', ['rx', 0], 'x'],
    ['빈 처방코드', ['rx', 0, 'code'], ''],
    ['처방코드 101자', ['rx', 0, 'code'], long(101)],
    ['처방코드 숫자', ['rx', 0, 'code'], 643503420],
    ['처방명 101자', ['rx', 0, 'name'], long(101)],
    ['처방명 null', ['rx', 0, 'name'], null],
    ['유형 101자', ['rx', 0, 'type'], long(101)],
    ['유형 undefined', ['rx', 0, 'type'], undefined],
    ['처방 환자 수 음수', ['rx', 0, 'patients'], -1],
    ['처방 환자 수 소수', ['rx', 0, 'patients'], 2.5],
    ['처방 신환 > 환자', ['rx', 0, 'newPatients'], 11],
    ['F/U 3칸', ['rx', 0, 'followup'], [4, 3, 3]],
    ['F/U 5칸', ['rx', 0, 'followup'], [4, 3, 2, 1, 0]],
    ['F/U 합 ≠ 환자 수', ['rx', 0, 'followup'], [4, 3, 2, 2]],
    ['F/U 음수(합은 맞음)', ['rx', 0, 'followup'], [5, 3, 3, -1]],
    ['F/U 글자', ['rx', 0, 'followup'], '4,3,2,1'],
    ['F/U 없음', ['rx', 0, 'followup'], REMOVE],
    ['처방별 동네(정해진 열쇠 밖)', ['rx', 0, 'regions'], []],
    ['처방에 환자 번호', ['rx', 0, 'patient'], 7],
    // 동네
    ['regions 객체', ['regions'], {}],
    ['동네 4명', ['regions', 0, 'patients'], 4],
    ['동네 0명', ['regions', 1, 'patients'], 0],
    ['빈 동네 이름', ['regions', 0, 'name'], ''],
    ['동네 이름 101자', ['regions', 0, 'name'], long(101)],
    ['동네에 환자 번호', ['regions', 0, 'patientIds'], [1, 2, 3, 4, 5]],
    // 개인정보 모양 글자
    ['처방명에 휴대폰(붙임표)', ['rx', 0, 'name'], '가짜정 010-1234-5678'],
    ['처방명에 휴대폰(붙여 씀)', ['rx', 0, 'name'], '01012345678'],
    ['처방명에 지역 번호 전화', ['rx', 0, 'name'], '02-123-4567'],
    ['유형에 점으로 나눈 전화', ['rx', 0, 'type'], '031.123.4567'],
    ['동네 이름에 빈칸으로 나눈 휴대폰', ['regions', 0, 'name'], '010 1234 5678'],
    ['처방명에 이메일', ['rx', 0, 'name'], 'fake@example.com'],
    ['처방코드에 주민번호', ['rx', 0, 'code'], idLike()],
    ['동네 이름에 주민번호', ['regions', 0, 'name'], `서울 ${idLike()}`],
    // 개수
    ['처방 5,001개', ['rx'], rxList(5_001)],
    ['동네 2,001개', ['regions'], regionList(2_001)],
  ])('%s', (_, path, value) => {
    expect(validateMonthPayload(edited(path, value))).toBeNull()
  })
})

describe('AC-008.4 toMonthPayload가 만든 달 숫자는 모두 통과한다', () => {
  // 9/1~10/24 매일 환자 셋: 신환·재진·알 수 없음, 처방 둘(하나는 유형·이름이 빈 칸), 동네 둘
  const range = { from: '2026-09-01', to: '2026-10-24' }
  const rows: ConsumptionRow[] = eachDay(range).flatMap((date, d) =>
    [true, false, null].map((firstVisit, i) => ({
      rxCode: i === 0 ? 'D1001' : 'AA154',
      rxName: i === 0 ? '가짜정 10mg' : '',
      rxType: i === 0 ? '약품' : '',
      date,
      firstVisit,
      outpatient: true,
      patient: (d % 9) * 3 + i + 1, // 같은 환자가 여러 날 와서 F/U가 2회 이상으로도 나뉜다
      region: i === 2 ? null : '서울특별시 강남구 역삼동',
    })),
  )
  const aggregates = aggregate(rows)
  const payloads = toMonthPayload({
    quality: 'valid',
    skippedInvalidRows: 0,
    unknownVisitRows: 0,
    aggregates,
    summary: buildSummary({ aggregates, covered: [range], quality: 'valid', today: '2026-10-25' }),
  })!

  it('두 달 모두 그대로 통과', () => {
    expect(payloads).toHaveLength(2)
    expect(payloads.some((p) => p.rx.some((x) => x.followup[1] + x.followup[2] + x.followup[3] > 0))).toBe(true)
    for (const payload of payloads) expect(validateMonthPayload(payload)).toEqual(payload)
  })

  it('JSON으로 저장했다 읽어도 통과한다(읽은 뒤 검사)', () => {
    for (const payload of payloads) {
      expect(validateMonthPayload(JSON.parse(JSON.stringify(payload)))).toEqual(payload)
    }
  })
})

const groupList = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `g-${i}`, patients: 1, newPatients: 0, returning: 1, followup: [1, 0, 0, 0] }))

describe('AC-008.4 v2 달 숫자: 처방 재진 · 그룹 · 재방문', () => {
  it.each<[string, (string | number)[], unknown]>([
    ['그룹이 없는 달', ['groups'], []],
    ['그룹 1,000개', ['groups'], groupList(1_000)],
    ['그룹 id uuid', ['groups', 0, 'id'], '0b9f4d6e-3c2a-4e8b-9a1f-2d7c5e6b8a90'],
    ['그룹 id 64자', ['groups', 0, 'id'], 'g'.repeat(64)],
    ['처방 신환 + 재진 = 환자', ['rx', 0, 'returning'], 7],
    ['재방문 모두 집계 중', ['revisit'], { cohort: 3, within7: null, within14: null, within30: null, after30: null }],
    ['재방문 7일만 숫자', ['revisit'], { cohort: 3, within7: 1, within14: null, within30: null, after30: null }],
    ['집단 = 그 달 신환, 모두 재방문', ['revisit'], { cohort: 3, within7: 3, within14: 3, within30: 3, after30: 0 }],
  ])('경계: %s → 통과', (_, path, value) => {
    const payload = edited(path, value)
    expect(validateMonthPayload(payload)).toEqual(payload)
  })

  it.each<[string, (string | number)[], unknown]>([
    ['처방 재진 없음', ['rx', 0, 'returning'], REMOVE],
    ['처방 재진 음수', ['rx', 0, 'returning'], -1],
    ['처방 신환 + 재진 > 환자', ['rx', 0, 'returning'], 8],
    ['groups 없음', ['groups'], REMOVE],
    ['groups 객체', ['groups'], {}],
    ['그룹 줄 null', ['groups', 0], null],
    ['그룹 신환 + 재진 > 환자', ['groups', 0, 'returning'], 4],
    ['그룹 F/U 합 ≠ 환자', ['groups', 0, 'followup'], [2, 1, 1, 1]],
    ['그룹 재진 없음', ['groups', 0, 'returning'], REMOVE],
    ['그룹에 이름(정해진 열쇠 밖)', ['groups', 0, 'name'], '도수치료'],
    ['그룹에 코드 목록(정해진 열쇠 밖)', ['groups', 0, 'codes'], ['MM101']],
    ['빈 그룹 id', ['groups', 0, 'id'], ''],
    ['그룹 id 65자', ['groups', 0, 'id'], 'g'.repeat(65)],
    ['그룹 id 한글', ['groups', 0, 'id'], '도수치료'],
    ['그룹 id에 빈칸', ['groups', 0, 'id'], 'g manual'],
    ['그룹 id에 밑줄', ['groups', 0, 'id'], 'g_manual'],
    ['그룹 id 숫자', ['groups', 0, 'id'], 7],
    ['그룹 1,001개', ['groups'], groupList(1_001)],
    ['revisit 없음', ['revisit'], REMOVE],
    ['revisit null', ['revisit'], null],
    ['revisit 배열', ['revisit'], [3, 1, 2]],
    ['7일 > 14일', ['revisit', 'within7'], 3],
    ['14일 > 집단', ['revisit', 'within14'], 4],
    ['집단 > 그 달 신환', ['revisit', 'cohort'], 4],
    ['7일만 집계 중(14일은 숫자)', ['revisit', 'within7'], null],
    ['14일 집계 중, 7일 > 집단', ['revisit'], { cohort: 3, within7: 4, within14: null }],
    ['집단 음수', ['revisit', 'cohort'], -1],
    ['14일 소수', ['revisit', 'within14'], 1.5],
    ['7일 글자', ['revisit', 'within7'], '1'],
    ['집단 null', ['revisit', 'cohort'], null],
    ['revisit에 열쇠 밖 칸(비율)', ['revisit', 'rate7'], 0.3],
  ])('%s → null', (_, path, value) => {
    expect(validateMonthPayload(edited(path, value))).toBeNull()
  })
})

describe('AC-008.5 붙여 쓴 주민번호 모양 · 처방코드의 의약품 표준코드', () => {
  it.each<[string, (string | number)[], unknown]>([
    ['처방명에 붙여 쓴 주민번호', ['rx', 0, 'name'], `가짜정 ${joinedIdLike()}`],
    ['유형에 붙여 쓴 주민번호', ['rx', 0, 'type'], joinedIdLike()],
    ['동네 이름에 붙여 쓴 주민번호', ['regions', 0, 'name'], `서울 ${joinedIdLike()}`],
    ['처방코드에 휴대폰', ['rx', 0, 'code'], '01012345678'],
    ['처방코드에 이메일', ['rx', 0, 'code'], 'fake@example.com'],
  ])('%s → null', (_, path, value) => {
    expect(validateMonthPayload(edited(path, value))).toBeNull()
  })

  it('처방코드의 13자리 의약품 표준코드(880…)는 통과한다', () => {
    const payload = edited(['rx', 0, 'code'], ['880612', '1012345'].join(''))
    expect(validateMonthPayload(payload)).toEqual(payload)
  })

  it('월·일·성별 자리가 맞지 않는 13자리 숫자는 처방명에 있어도 통과한다', () => {
    const payload = edited(['rx', 0, 'name'], `가짜정 ${['901301', '1234567'].join('')}`)
    expect(validateMonthPayload(payload)).toEqual(payload)
  })
})

// ── 일 숫자 ───────────────────────────────────────────────

function goodDay(): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: '2026-09-02',
    partial: false,
    totals: { patients: 12, newPatients: 3, returning: 8, unknown: 1 },
    rx: [
      { code: '643503420', name: '가짜정 10mg', type: '약품', patients: 10, newPatients: 3, returning: 6 },
      { code: 'AA154', name: '', type: '', patients: 2, newPatients: 0, returning: 2 },
    ],
    groups: [{ id: 'g-manual', patients: 4, newPatients: 1, returning: 3 }],
    revisit: { cohort: 3, within7: 2, within14: null, within30: null, after30: null },
  }
}

function editedDay(path: (string | number)[], value: unknown): unknown {
  const payload: unknown = goodDay()
  let at = payload as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === REMOVE) delete at[last]
  else at[last] = value
  return payload
}

describe('AC-008.4 일 숫자 검사', () => {
  it('맞는 값은 새 객체로 그대로 돌려준다', () => {
    const input = goodDay()
    const output = validateDayPayload(input)!
    expect(output).toEqual(goodDay())
    expect(output).not.toBe(input)
    output.rx[0].patients = 99
    output.groups.pop()
    expect(input).toEqual(goodDay())
  })

  it.each<[string, (string | number)[], unknown]>([
    ['일부인 날', ['partial'], true],
    ['처방·그룹이 없는 날', ['rx'], []],
    ['재방문 모두 집계 중', ['revisit'], { cohort: 3, within7: null, within14: null, within30: null, after30: null }],
  ])('경계: %s → 통과', (_, path, value) => {
    const payload = editedDay(path, value)
    expect(validateDayPayload(payload)).toEqual(payload)
  })

  it.each([null, 'x', [], [goodDay()]])('객체가 아님: %j', (value) => {
    expect(validateDayPayload(value)).toBeNull()
  })

  it.each<[string, (string | number)[], unknown]>([
    ['schemaVersion 1', ['schemaVersion'], 1],
    ['quality incomplete', ['quality'], 'incomplete'],
    ['날 없음', ['day'], REMOVE],
    ['없는 날', ['day'], '2026-09-31'],
    ['달 모양', ['day'], '2026-09'],
    ['날짜 숫자', ['day'], 20260902],
    ['partial 없음', ['partial'], REMOVE],
    ['달 칸(정해진 열쇠 밖)', ['month'], '2026-09'],
    ['동네(정해진 열쇠 밖)', ['regions'], []],
    ['patients ≠ 신환+재진+알 수 없음', ['totals', 'patients'], 13],
    ['처방에 F/U(정해진 열쇠 밖)', ['rx', 0, 'followup'], [10, 0, 0, 0]],
    ['처방에 동네(정해진 열쇠 밖)', ['rx', 0, 'regions'], []],
    ['처방 신환 + 재진 > 환자', ['rx', 0, 'returning'], 8],
    ['처방 재진 없음', ['rx', 0, 'returning'], REMOVE],
    ['그룹에 F/U(정해진 열쇠 밖)', ['groups', 0, 'followup'], [4, 0, 0, 0]],
    ['그룹 신환 + 재진 > 환자', ['groups', 0, 'returning'], 4],
    ['그룹 id 한글', ['groups', 0, 'id'], '도수치료'],
    ['집단 > 그 날 신환', ['revisit', 'cohort'], 4],
    ['7일만 집계 중(14일은 숫자)', ['revisit'], { cohort: 3, within7: null, within14: 2 }],
    ['14일 집계 중, 7일 > 집단', ['revisit'], { cohort: 3, within7: 4, within14: null }],
    ['처방명에 붙여 쓴 주민번호', ['rx', 0, 'name'], joinedIdLike()],
    ['처방명에 붙임표 주민번호', ['rx', 0, 'name'], idLike()],
    ['처방코드에 붙임표 주민번호', ['rx', 0, 'code'], idLike()],
    ['유형에 전화', ['rx', 0, 'type'], '010-1234-5678'],
    ['처방 5,001개', ['rx'], Array.from({ length: 5_001 }, (_, i) => ({ code: `X${i}`, name: '', type: '', patients: 1, newPatients: 0, returning: 1 }))],
  ])('%s → null', (_, path, value) => {
    expect(validateDayPayload(editedDay(path, value))).toBeNull()
  })
})

// 달·일 검사는 재방문 규칙이 같다. good()·goodDay() 모두 그 칸 신환이 3명이다
const revisitChecks: [string, (revisit: unknown) => unknown][] = [
  ['달', (revisit) => validateMonthPayload({ ...good(), revisit })?.revisit ?? null],
  ['일', (revisit) => validateDayPayload({ ...goodDay(), revisit })?.revisit ?? null],
]

describe.each(revisitChecks)('AC-502.2 재방문 검사(%s)', (_, revisitAfterCheck) => {
  it.each<[string, object, object]>([
    ['두 칸 없음 → null로 읽힘', { cohort: 3, within7: 1, within14: 2 }, { within30: null, after30: null }],
    ['두 칸 없고 14일 집계 중', { cohort: 3, within7: 1, within14: null }, { within30: null, after30: null }],
    ['두 칸 없고 모두 집계 중', { cohort: 3, within7: null, within14: null }, { within30: null, after30: null }],
    ['두 칸이 undefined면 없는 것과 같다(JSON에 남지 않는 값)', { cohort: 3, within7: 1, within14: 2, within30: undefined, after30: undefined }, { within30: null, after30: null }],
    ['after30만 없음 → null로 읽힘', { cohort: 3, within7: 1, within14: 2, within30: 2 }, { within30: 2, after30: null }],
    ['within30만 없고 after30은 null', { cohort: 3, within7: 1, within14: 2, after30: null }, { within30: null, after30: null }],
    ['30일 집계 중', { cohort: 3, within7: 1, within14: 2, within30: null, after30: null }, { within30: null, after30: null }],
    ['30일 숫자, after30 null(뒤만 null)', { cohort: 3, within7: 1, within14: 2, within30: 2, after30: null }, { within30: 2, after30: null }],
    ['30일 + after30 = 집단', { cohort: 3, within7: 1, within14: 2, within30: 2, after30: 1 }, { within30: 2, after30: 1 }],
    ['7일 = 14일 = 30일 = 집단', { cohort: 3, within7: 3, within14: 3, within30: 3, after30: 0 }, { within30: 3, after30: 0 }],
    ['창 안에 아무도 안 오고 모두 after30', { cohort: 3, within7: 0, within14: 0, within30: 0, after30: 3 }, { within30: 0, after30: 3 }],
  ])('경계: %s → 통과', (_, input, readAs) => {
    const { cohort, within7, within14 } = input as { cohort: number; within7: number | null; within14: number | null }
    expect(revisitAfterCheck(input)).toStrictEqual({ cohort, within7, within14, ...readAs })
  })

  it.each<[string, object]>([
    // 여분 열쇠
    ['열쇠 밖 칸(30일 비율)', { cohort: 3, within7: 1, within14: 2, within30: 2, after30: 1, rate30: 0.6 }],
    ['열쇠 밖 칸(60일)', { cohort: 3, within7: 1, within14: 2, within60: 2 }],
    ['열쇠 밖 칸(차트번호)', { cohort: 3, within7: 1, within14: 2, chartNo: 'C-0001' }],
    // 꼭 있어야 하는 열쇠
    ['집단 없음', { within7: 1, within14: 2, within30: 2, after30: 1 }],
    ['7일 없음', { cohort: 3, within14: 2, within30: 2, after30: 1 }],
    ['14일 없음', { cohort: 3, within7: 1, within30: 2, after30: 1 }],
    // 순서
    ['14일 > 30일', { cohort: 3, within7: 1, within14: 2, within30: 1, after30: 0 }],
    ['7일 > 30일', { cohort: 3, within7: 2, within14: 2, within30: 1, after30: 0 }],
    ['30일 > 집단', { cohort: 3, within7: 1, within14: 2, within30: 4, after30: null }],
    ['14일 > 집단(30일 집계 중)', { cohort: 3, within7: 1, within14: 4, within30: null, after30: null }],
    ['14일 > 집단(두 칸 없음)', { cohort: 3, within7: 1, within14: 4 }],
    ['집단 > 그 칸 신환(두 칸 있어도)', { cohort: 4, within7: 1, within14: 2, within30: 2, after30: 1 }],
    // 합
    ['30일 + after30 > 집단', { cohort: 3, within7: 1, within14: 2, within30: 2, after30: 2 }],
    ['after30 혼자 집단을 넘음', { cohort: 3, within7: 0, within14: 0, within30: 0, after30: 4 }],
    // null 번짐
    ['7일 null인데 14일 숫자', { cohort: 3, within7: null, within14: 2, within30: null, after30: null }],
    ['7일 null인데 30일 숫자', { cohort: 3, within7: null, within14: null, within30: 2, after30: null }],
    ['7일 null인데 after30 숫자', { cohort: 3, within7: null, within14: null, within30: null, after30: 1 }],
    ['14일 null인데 30일 숫자', { cohort: 3, within7: 1, within14: null, within30: 2, after30: null }],
    ['14일 null인데 after30 숫자', { cohort: 3, within7: 1, within14: null, within30: null, after30: 1 }],
    ['30일 null인데 after30 숫자', { cohort: 3, within7: 1, within14: 2, within30: null, after30: 1 }],
    ['30일 없는데 after30 숫자', { cohort: 3, within7: 1, within14: 2, after30: 1 }],
    // 값 모양
    ['30일 글자', { cohort: 3, within7: 1, within14: 2, within30: '2', after30: 0 }],
    ['30일 소수', { cohort: 3, within7: 1, within14: 2, within30: 2.5, after30: 0 }],
    ['30일 음수', { cohort: 3, within7: 0, within14: 0, within30: -1, after30: 0 }],
    ['30일 불리언', { cohort: 3, within7: 1, within14: 2, within30: true, after30: 0 }],
    ['after30 글자', { cohort: 3, within7: 1, within14: 2, within30: 2, after30: '1' }],
    ['after30 소수', { cohort: 3, within7: 1, within14: 2, within30: 2, after30: 0.5 }],
    ['after30 음수', { cohort: 3, within7: 1, within14: 2, within30: 2, after30: -1 }],
    ['after30 객체', { cohort: 3, within7: 1, within14: 2, within30: 2, after30: {} }],
  ])('%s → null', (_, input) => {
    expect(revisitAfterCheck(input)).toBeNull()
  })
})

describe('AC-502.2 돌려주는 것은 새 객체다', () => {
  it('두 칸 없는 값을 넣어도 넣은 값은 그대로이고, 돌려받은 것에는 두 칸이 있다', () => {
    const input = { ...good(), revisit: { cohort: 3, within7: 1, within14: 2 } }
    const output = validateMonthPayload(input)!
    expect(output.revisit).not.toBe(input.revisit)
    expect(Object.keys(output.revisit).sort()).toEqual(['after30', 'cohort', 'within14', 'within30', 'within7'])
    expect(Object.keys(input.revisit).sort()).toEqual(['cohort', 'within14', 'within7'])
  })
})

describe('AC-502.3 두 칸이 없는 지금 가짜 자료는 타입도 검사도 고치지 않고 통과한다', () => {
  // 타입을 일부러 적었다: tsc가 두 칸이 '선택'임을 함께 증명한다(payload 밖 시험·feat-ai-report의 가짜 자료와 같은 모양)
  const oldRevisit: RevisitPayload = { cohort: 3, within7: 1, within14: 2 }
  const readAs = { cohort: 3, within7: 1, within14: 2, within30: null, after30: null }

  it('달 숫자', () => {
    const old: MonthPayload = { ...good(), revisit: oldRevisit }
    expect(validateMonthPayload(old)).toStrictEqual({ ...old, revisit: readAs })
  })

  it('일 숫자', () => {
    const old: DayPayload = { ...goodDay(), revisit: oldRevisit }
    expect(validateDayPayload(old)).toStrictEqual({ ...old, revisit: readAs })
  })
})

describe('AC-502.1·AC-502.2 toMonthPayload·toDayPayloads가 만든 30일 숫자는 저장했다 읽어도 그대로다', () => {
  // 9/3 신환이 9/25(22일째)에, 9/4 신환이 10/20(46일째)에 다시 왔다. 9/5 신환은 오지 않았다. 9월 칸의 30일 창은 9/1~10/30
  const line = (patient: number, date: string, firstVisit: boolean): ConsumptionRow => ({
    rxCode: 'D1001',
    rxName: '가짜정 10mg',
    rxType: '약품',
    date,
    firstVisit,
    outpatient: true,
    patient,
    region: null,
  })
  const lines = [
    line(1, '2026-09-03', true),
    line(1, '2026-09-25', false),
    line(2, '2026-09-04', true),
    line(2, '2026-10-20', false),
    line(3, '2026-09-05', true),
  ]
  const aggregates = aggregate(lines)
  const result = {
    quality: 'valid' as const,
    skippedInvalidRows: 0,
    unknownVisitRows: 0,
    aggregates,
    summary: buildSummary({ aggregates, covered: [{ from: '2026-09-01', to: '2026-11-15' }], quality: 'valid', today: '2026-11-16' }),
  }

  it('달 숫자', () => {
    const payload = toMonthPayload(result)!.find((p) => p.month === '2026-09')!
    expect(payload.revisit).toEqual({ cohort: 3, within7: 0, within14: 0, within30: 1, after30: 1 })
    expect(validateMonthPayload(JSON.parse(JSON.stringify(payload)))).toStrictEqual(payload)
  })

  it('일 숫자', () => {
    const payload = toDayPayloads(result)!.find((p) => p.day === '2026-09-04')!
    expect(payload.revisit).toEqual({ cohort: 1, within7: 0, within14: 0, within30: 0, after30: 1 })
    expect(validateDayPayload(JSON.parse(JSON.stringify(payload)))).toStrictEqual(payload)
  })
})

describe('AC-008.4 toMonthPayload·toDayPayloads가 그룹과 함께 만든 숫자는 모두 통과한다', () => {
  // 9/1~10/24 매일 환자 셋(신환·재진·알 수 없음), 같은 환자가 여러 날 와서 재방문·F/U가 생긴다
  const range = { from: '2026-09-01', to: '2026-10-24' }
  const rows: ConsumptionRow[] = eachDay(range).flatMap((date, d) =>
    [true, false, null].map((firstVisit, i) => ({
      rxCode: ['MM101', 'MM102', 'D1001'][i],
      rxName: i === 2 ? '' : '가짜 도수',
      rxType: i === 2 ? '' : '행위',
      date,
      firstVisit,
      outpatient: true,
      patient: (d % 9) * 3 + i + 1,
      region: i === 2 ? null : '서울특별시 강남구 역삼동',
    })),
  )
  const groups = [
    { id: 'g-manual', codes: ['MM101', 'MM102'] },
    { id: '0b9f4d6e-3c2a-4e8b-9a1f-2d7c5e6b8a90', codes: ['D1001'] },
  ]
  const aggregates = aggregate(rows, groups)
  const result = {
    quality: 'valid' as const,
    skippedInvalidRows: 0,
    unknownVisitRows: 0,
    aggregates,
    summary: buildSummary({ aggregates, covered: [range], quality: 'valid', today: '2026-10-25' }),
  }

  it('달 숫자: 그룹·재방문이 있고 모두 통과(JSON으로 저장했다 읽어도)', () => {
    const months = toMonthPayload(result)!
    // 신환은 9일마다 다시 온다 → 14일 재방문만 생긴다
    expect(months.some((p) => p.groups.length === 2 && p.revisit.within14 !== null && p.revisit.within14 > 0)).toBe(true)
    for (const payload of months) {
      expect(validateMonthPayload(payload)).toEqual(payload)
      expect(validateMonthPayload(JSON.parse(JSON.stringify(payload)))).toEqual(payload)
    }
  })

  it('일 숫자: 54일 모두 통과(JSON으로 저장했다 읽어도)', () => {
    const days = toDayPayloads(result)!
    expect(days).toHaveLength(54)
    expect(days.some((p) => p.revisit.within14 !== null && p.revisit.within14 > 0)).toBe(true)
    for (const payload of days) {
      expect(validateDayPayload(payload)).toEqual(payload)
      expect(validateDayPayload(JSON.parse(JSON.stringify(payload)))).toEqual(payload)
    }
  })
})

describe('AC-811.1 validateRxPick', () => {
  const pick = () => ({ code: 'AA154', name: '가짜 주사 1mL' })

  it('AC-811.1: 코드·이름 두 열쇠면 같은 값의 새 객체를 돌려준다', () => {
    const value = pick()
    const checked = validateRxPick(value)
    expect(checked).toEqual(value)
    expect(checked).not.toBe(value)
  })

  it.each([
    ['9자리', '643503420'],
    ['13자리', ['880612', '1012345'].join('')],
  ])('AC-811.1: %s 처방코드는 통과한다', (_, code) => {
    expect(validateRxPick({ code, name: '가짜정' })).toEqual({ code, name: '가짜정' })
  })

  it('AC-811.1: 빈 이름은 통과하고 빈 코드는 거부한다', () => {
    expect(validateRxPick({ code: 'AA154', name: '' })).toEqual({ code: 'AA154', name: '' })
    expect(validateRxPick({ code: '', name: '가짜정' })).toBeNull()
  })

  it.each([
    ['전화(붙임표)', '010-1234-5678'],
    ['전화(붙여 씀)', '01012345678'],
    ['주민번호', idLike()],
    ['메일', 'fake@example.com'],
  ])('AC-811.1: 코드나 이름이 %s 모양이면 거부한다', (_, text) => {
    expect(validateRxPick({ code: text, name: '가짜정' })).toBeNull()
    expect(validateRxPick({ code: 'AA154', name: text })).toBeNull()
  })

  it('AC-811.1: 이름은 붙여 쓴 주민번호 모양도 거부한다', () => {
    expect(validateRxPick({ code: 'AA154', name: joinedIdLike() })).toBeNull()
  })

  it('AC-811.1: 코드·이름은 100자까지 통과하고 101자는 거부한다', () => {
    expect(validateRxPick({ code: long(100), name: long(100) })).toEqual({ code: long(100), name: long(100) })
    expect(validateRxPick({ code: long(101), name: '가짜정' })).toBeNull()
    expect(validateRxPick({ code: 'AA154', name: long(101) })).toBeNull()
  })

  // 표 칸 제약(`[[:cntrl:]]`)보다 일부러 좁게 받는다. 줄·문단 나눔 글자는 글자 분류 설정에 따라 표가 받기도 하지만 여기서는 거른다
  it.each([
    ['줄바꿈', '\n'],
    ['탭', '\t'],
    ['캐리지 리턴', '\r'],
    ['NUL', '\u0000'],
    ['단위 구분', '\u001f'],
    ['DEL', '\u007f'],
    ['C1 제어', '\u0085'],
    ['줄 나눔', ' '],
    ['문단 나눔', ' '],
  ])('AC-811.1: 코드나 이름에 제어 문자(%s)가 있으면 거부한다', (_, char) => {
    expect(validateRxPick({ code: `AA${char}154`, name: '가짜정' })).toBeNull()
    expect(validateRxPick({ code: 'AA154', name: `가짜${char}정` })).toBeNull()
  })

  it('AC-811.1: 다른 열쇠가 더 있거나 열쇠가 모자라면 거부한다', () => {
    expect(validateRxPick({ ...pick(), hospital_id: 'fake-hospital' })).toBeNull()
    expect(validateRxPick({ ...pick(), pick_order: 1 })).toBeNull()
    expect(validateRxPick({ code: 'AA154' })).toBeNull()
    expect(validateRxPick({ name: '가짜정' })).toBeNull()
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['글자', 'AA154'],
    ['숫자', 154],
    ['배열', [{ code: 'AA154', name: '가짜정' }]],
    ['숫자 코드', { code: 154, name: '가짜정' }],
    ['null 이름', { code: 'AA154', name: null }],
  ])('AC-811.1: %s은(는) 거부한다', (_, value) => {
    expect(validateRxPick(value)).toBeNull()
  })
})

// ── 같은 처방 재방문(again) ────────────────────────────────
// goodDay()의 처방: 643503420(환자 10명) · AA154(환자 2명). 숫자는 모두 지어낸 값이다

function goodAgain(): DayAgainPayload {
  return {
    ready: [true, true, false],
    rx: [
      { code: '643503420', starts: 3, back: [1, 2, null], more: [2, 5, null] },
      { code: 'AA154', starts: 1, back: [0, 0, null], more: [0, 0, null] },
    ],
  }
}

function goodAgainDay(): DayPayload {
  return { ...goodDay(), again: goodAgain() }
}

function editedAgainDay(path: (string | number)[], value: unknown): unknown {
  const payload: unknown = goodAgainDay()
  let at = payload as Record<string | number, unknown>
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === REMOVE) delete at[last]
  else at[last] = value
  return payload
}

type AgainRowInput = { starts: unknown; back: unknown; more: unknown }

// 처방 643503420(환자 10명) 한 줄만 있는 again. ready는 기본으로 세 창 모두 셀 수 있음
function dayWithAgainRow(row: AgainRowInput, ready: unknown = [true, true, true]): unknown {
  return { ...goodDay(), again: { ready, rx: [{ code: '643503420', ...row }] } }
}

// 처방 n개인 날과 그날 처방마다 시작 1명씩인 again
function manyRxDay(rxCount: number, againCount: number): unknown {
  const rx = Array.from({ length: rxCount }, (_, i) => ({ code: `X${i}`, name: '', type: '', patients: 1, newPatients: 0, returning: 1 }))
  const againRx = Array.from({ length: againCount }, (_, i) => ({ code: `X${i}`, starts: 1, back: [0, 0, 0], more: [0, 0, 0] }))
  return { ...goodDay(), rx, again: { ready: [true, true, true], rx: againRx } }
}

describe('AC-1303.1 again이 없으면 지금과 같고, 있으면 검사한 새 객체로 담는다', () => {
  it('AC-1303.1: again이 없는 옛 줄은 지금처럼 통과하고 돌려준 객체에 again 열쇠가 없다', () => {
    const output = validateDayPayload(goodDay())
    expect(output).toStrictEqual(goodDay())
    expect(Object.keys(output!)).not.toContain('again')
  })

  it('AC-1303.1: again이 undefined면 없는 것과 같다(JSON에 남지 않는 값)', () => {
    const output = validateDayPayload({ ...goodDay(), again: undefined })
    expect(output).toStrictEqual(goodDay())
    expect(Object.keys(output!)).not.toContain('again')
  })

  it('AC-1303.1: again이 있으면 같은 내용으로 담는다', () => {
    expect(validateDayPayload(goodAgainDay())).toStrictEqual(goodAgainDay())
  })

  it('AC-1303.1: 새 객체 — 돌려준 again.rx[0].back을 고쳐도 넣은 값이 그대로다', () => {
    const input = goodAgainDay()
    const output = validateDayPayload(input)!
    expect(output.again).not.toBe(input.again)
    expect(output.again!.ready).not.toBe(input.again!.ready)
    expect(output.again!.rx).not.toBe(input.again!.rx)
    expect(output.again!.rx[0]).not.toBe(input.again!.rx[0])
    output.again!.rx[0].back[0] = 99
    output.again!.rx[0].more[0] = 99
    output.again!.ready[2] = true
    output.again!.rx.pop()
    expect(input).toStrictEqual(goodAgainDay())
  })

  it('AC-1303.1: 저장했다 읽어도(JSON) 그대로다', () => {
    expect(validateDayPayload(JSON.parse(JSON.stringify(goodAgainDay())))).toStrictEqual(goodAgainDay())
  })

  it.each<[string, (string | number)[], unknown]>([
    ['세 창 모두 셀 수 없음', ['again'], { ready: [false, false, false], rx: [{ code: 'AA154', starts: 2, back: [null, null, null], more: [null, null, null] }] }],
    ['세 창 모두 셀 수 있음', ['again'], { ready: [true, true, true], rx: [{ code: 'AA154', starts: 2, back: [1, 1, 2], more: [1, 3, 6] }] }],
    ['시작이 하나도 없는 날', ['again', 'rx'], []],
    ['시작 = 그날 처방 환자 수', ['again', 'rx', 1, 'starts'], 2],
  ])('AC-1303.1: 경계 %s → 통과', (_, path, value) => {
    const payload = editedAgainDay(path, value)
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it('AC-1303.2: 일부인 날(partial)에 ready가 모두 false면 통과', () => {
    const payload = {
      ...goodDay(),
      partial: true,
      again: { ready: [false, false, false], rx: [{ code: '643503420', starts: 1, back: [null, null, null], more: [null, null, null] }] },
    }
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })
})

describe('AC-1303.2 again 모양이 틀리면 날 줄 전체가 null', () => {
  it.each<[string, unknown]>([
    ['null', null],
    ['글자', 'x'],
    ['숫자', 42],
    ['배열', [goodAgain()]],
    ['빈 객체', {}],
  ])('AC-1303.2: again이 %s → null', (_, again) => {
    expect(validateDayPayload({ ...goodDay(), again })).toBeNull()
  })

  it.each<[string, (string | number)[], unknown]>([
    // 열쇠
    ['열쇠 밖 칸(날 수)', ['again', 'days'], 7],
    ['열쇠 밖 칸(차트번호)', ['again', 'chartNo'], 'C-0001'],
    ['ready 없음', ['again', 'ready'], REMOVE],
    ['rx 없음', ['again', 'rx'], REMOVE],
    // ready: 참·거짓 셋
    ['ready 둘', ['again', 'ready'], [true, true]],
    ['ready 넷', ['again', 'ready'], [true, true, false, false]],
    ['ready 숫자', ['again', 'ready'], [1, 1, 0]],
    ['ready에 null', ['again', 'ready'], [true, true, null]],
    ['ready 글자', ['again', 'ready'], 'true'],
    ['ready 객체', ['again', 'ready'], { 0: true, 1: true, 2: false }],
    // rx 모양
    ['rx 객체', ['again', 'rx'], {}],
    ['rx null', ['again', 'rx'], null],
  ])('AC-1303.2: %s → null', (_, path, value) => {
    expect(validateDayPayload(editedAgainDay(path, value))).toBeNull()
  })

  // 뒤가 true면 앞도 true. 줄 숫자는 ready에 맞춰(숫자·null) 이 규칙 하나만 어긋나게 한다
  it.each<[string, [boolean, boolean, boolean]]>([
    ['[false, true, false]', [false, true, false]],
    ['[true, false, true]', [true, false, true]],
    ['[false, false, true]', [false, false, true]],
    ['[false, true, true]', [false, true, true]],
  ])('AC-1303.2: ready %s(뒤가 true인데 앞이 false) → null', (_, ready) => {
    const count = (k: number) => (ready[k] ? 0 : null)
    const row = { code: '643503420', starts: 1, back: [count(0), count(1), count(2)], more: [count(0), count(1), count(2)] }
    expect(validateDayPayload({ ...goodDay(), again: { ready, rx: [row] } })).toBeNull()
    expect(validateDayPayload({ ...goodDay(), again: { ready, rx: [] } })).toBeNull()
  })

  it.each<[string, unknown]>([
    ['7일만', [true, false, false]],
    ['7·14일', [true, true, false]],
    ['세 창 모두', [true, true, true]],
  ])('AC-1303.2: 일부인 날(partial)에 ready가 true(%s) → null', (_, ready) => {
    const flags = ready as boolean[]
    const count = (k: number) => (flags[k] ? 0 : null)
    const payload = {
      ...goodDay(),
      partial: true,
      again: { ready, rx: [{ code: '643503420', starts: 1, back: [count(0), count(1), count(2)], more: [count(0), count(1), count(2)] }] },
    }
    expect(validateDayPayload(payload)).toBeNull()
  })
})

describe('AC-1303.3 again.rx 줄 검사', () => {
  it.each<[string, (string | number)[], unknown]>([
    // 네 열쇠만
    ['열쇠 밖 칸(처방명)', ['again', 'rx', 0, 'name'], '가짜정 10mg'],
    ['열쇠 밖 칸(환자 수)', ['again', 'rx', 0, 'patients'], 10],
    ['열쇠 밖 칸(차트번호)', ['again', 'rx', 0, 'chartNo'], 'C-0001'],
    ['열쇠 밖 칸(날짜 목록)', ['again', 'rx', 0, 'dates'], ['2026-09-03']],
    ['code 없음', ['again', 'rx', 0, 'code'], REMOVE],
    ['starts 없음', ['again', 'rx', 0, 'starts'], REMOVE],
    ['back 없음', ['again', 'rx', 0, 'back'], REMOVE],
    ['more 없음', ['again', 'rx', 0, 'more'], REMOVE],
    ['줄이 null', ['again', 'rx', 0], null],
    ['줄이 글자', ['again', 'rx', 0], '643503420'],
    ['줄이 배열', ['again', 'rx', 0], ['643503420', 3]],
    // 코드: 처방 코드 검사(isCode)
    ['코드 빈 글자', ['again', 'rx', 0, 'code'], ''],
    ['코드 101자', ['again', 'rx', 0, 'code'], long(101)],
    ['코드 전화', ['again', 'rx', 0, 'code'], '010-1234-5678'],
    ['코드 붙임표 주민번호', ['again', 'rx', 0, 'code'], idLike()],
    ['코드 메일', ['again', 'rx', 0, 'code'], 'fake@example.com'],
    ['코드 숫자', ['again', 'rx', 0, 'code'], 643503420],
    // starts: 1 이상 정수
    ['starts 0(back·more도 0)', ['again', 'rx', 1, 'starts'], 0],
    ['starts 음수', ['again', 'rx', 0, 'starts'], -1],
    ['starts 소수', ['again', 'rx', 0, 'starts'], 1.5],
    ['starts 글자', ['again', 'rx', 0, 'starts'], '3'],
    ['starts null', ['again', 'rx', 0, 'starts'], null],
    // back·more: 길이 3 배열
    ['back 둘', ['again', 'rx', 0, 'back'], [1, 2]],
    ['back 넷', ['again', 'rx', 0, 'back'], [1, 2, null, null]],
    ['back 글자', ['again', 'rx', 0, 'back'], '1,2'],
    ['back null', ['again', 'rx', 0, 'back'], null],
    ['more 둘', ['again', 'rx', 0, 'more'], [2, 5]],
    ['more 객체', ['again', 'rx', 0, 'more'], { 0: 2, 1: 5, 2: null }],
    // ready[k] true → 0 이상 정수 (goodAgain()의 ready = [true, true, false])
    ['ready true인데 back null', ['again', 'rx', 0, 'back'], [null, 2, null]],
    ['ready true인데 more null', ['again', 'rx', 0, 'more'], [2, null, null]],
    ['back 음수', ['again', 'rx', 0, 'back'], [-1, 2, null]],
    ['back 소수', ['again', 'rx', 0, 'back'], [1.5, 2, null]],
    ['back에 글자', ['again', 'rx', 0, 'back'], ['1', 2, null]],
    ['more 음수', ['again', 'rx', 0, 'more'], [2, -5, null]],
    ['more 불리언', ['again', 'rx', 0, 'more'], [true, 5, null]],
    // ready[k] false → null
    ['ready false인데 back 숫자', ['again', 'rx', 0, 'back'], [1, 2, 2]],
    ['ready false인데 more 숫자', ['again', 'rx', 0, 'more'], [2, 5, 5]],
    ['ready false인데 back 0', ['again', 'rx', 1, 'back'], [0, 0, 0]],
  ])('AC-1303.3: %s → null', (_, path, value) => {
    expect(validateDayPayload(editedAgainDay(path, value))).toBeNull()
  })

  it('AC-1303.3: 줄 5,000개까지 통과한다', () => {
    const payload = manyRxDay(5_000, 5_000)
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it('AC-1303.3: 줄이 5,000개를 넘으면 거부한다', () => {
    expect(validateDayPayload(manyRxDay(5_000, 5_001))).toBeNull()
  })
})

describe('AC-1303.4 숫자 관계', () => {
  it.each<[string, AgainRowInput, unknown?]>([
    ['back = starts(모든 창)', { starts: 3, back: [3, 3, 3], more: [3, 3, 3] }],
    ['more = N × starts', { starts: 2, back: [2, 2, 2], more: [14, 28, 60] }],
    ['아무도 다시 오지 않음', { starts: 1, back: [0, 0, 0], more: [0, 0, 0] }],
    ['7 = 14 = 30', { starts: 3, back: [1, 1, 1], more: [2, 2, 2] }],
    ['7일만 숫자, 7일 more = 7 × starts', { starts: 1, back: [1, null, null], more: [7, null, null] }, [true, false, false]],
    ['7·14일만 숫자(30일과 견주지 않음)', { starts: 2, back: [2, 2, null], more: [3, 28, null] }, [true, true, false]],
  ])('AC-1303.4: 경계 %s → 통과', (_, row, ready) => {
    const payload = dayWithAgainRow(row, ready)
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it.each<[string, AgainRowInput, unknown?]>([
    // back ≤ starts
    ['7일 back > starts', { starts: 2, back: [3, 3, 3], more: [3, 3, 3] }],
    ['14일 back > starts', { starts: 2, back: [2, 3, 3], more: [2, 3, 3] }],
    ['30일 back > starts', { starts: 2, back: [2, 2, 3], more: [2, 2, 3] }],
    ['7일만 숫자, back > starts', { starts: 1, back: [2, null, null], more: [2, null, null] }, [true, false, false]],
    // back ≤ more
    ['7일 more < back', { starts: 3, back: [2, 2, 2], more: [1, 2, 2] }],
    ['14일 more < back', { starts: 3, back: [1, 2, 2], more: [1, 1, 2] }],
    ['30일 more < back', { starts: 3, back: [1, 1, 3], more: [1, 1, 2] }],
    // more ≤ N × starts
    ['7일 more > 7 × starts', { starts: 1, back: [1, 1, 1], more: [8, 8, 8] }],
    ['14일 more > 14 × starts', { starts: 1, back: [1, 1, 1], more: [7, 15, 15] }],
    ['30일 more > 30 × starts', { starts: 1, back: [1, 1, 1], more: [7, 14, 31] }],
    ['7일만 숫자, more > 7 × starts', { starts: 2, back: [1, null, null], more: [15, null, null] }, [true, false, false]],
    // 7 ≤ 14 ≤ 30
    ['back 7일 > 14일', { starts: 3, back: [2, 1, 2], more: [2, 2, 2] }],
    ['back 14일 > 30일', { starts: 3, back: [1, 2, 1], more: [2, 2, 2] }],
    ['back 7일 > 30일', { starts: 3, back: [2, 2, 1], more: [2, 2, 2] }],
    ['more 7일 > 14일', { starts: 3, back: [1, 1, 1], more: [3, 2, 3] }],
    ['more 14일 > 30일', { starts: 3, back: [1, 1, 1], more: [2, 3, 2] }],
    ['7·14일만 숫자, back 7일 > 14일', { starts: 3, back: [2, 1, null], more: [3, 3, null] }, [true, true, false]],
    ['7·14일만 숫자, more 7일 > 14일', { starts: 3, back: [1, 1, null], more: [3, 2, null] }, [true, true, false]],
  ])('AC-1303.4: %s → null', (_, row, ready) => {
    expect(validateDayPayload(dayWithAgainRow(row, ready))).toBeNull()
  })
})

describe('AC-1303.5 그날 rx와 견준다', () => {
  it.each<[string, (string | number)[], unknown]>([
    ['그날 rx에 없는 코드', ['again', 'rx', 1, 'code'], 'ZZ999'],
    ['대소문자만 다른 코드(같은 코드가 아니다)', ['again', 'rx', 1, 'code'], 'aa154'],
    ['starts > 그 처방 환자 수', ['again', 'rx', 1, 'starts'], 3],
    ['같은 코드 두 번', ['again', 'rx', 1, 'code'], '643503420'],
  ])('AC-1303.5: %s → null', (_, path, value) => {
    expect(validateDayPayload(editedAgainDay(path, value))).toBeNull()
  })

  it('AC-1303.5: 같은 코드 두 번(숫자까지 같아도) → null', () => {
    const again = goodAgain()
    expect(validateDayPayload({ ...goodDay(), again: { ...again, rx: [again.rx[0], again.rx[0]] } })).toBeNull()
  })

  it('AC-1303.5: 처방이 없는 날에 again 줄이 있으면 → null, 둘 다 없으면 통과', () => {
    expect(validateDayPayload({ ...goodAgainDay(), rx: [] })).toBeNull()
    const empty = { ...goodDay(), rx: [], again: { ready: [true, true, true], rx: [] } }
    expect(validateDayPayload(empty)).toStrictEqual(empty)
  })
})

describe('AC-1303.6 타입: AGAIN_WINDOWS · AgainWindow · DayAgainPayload, 달 숫자는 그대로', () => {
  it('AC-1303.6: AGAIN_WINDOWS는 7·14·30이다', () => {
    expect(AGAIN_WINDOWS).toStrictEqual([7, 14, 30])
    const windows: readonly AgainWindow[] = AGAIN_WINDOWS
    expect(windows).toHaveLength(3)
  })

  it('AC-1303.6: 타입 — AgainWindow는 세 값뿐, AGAIN_WINDOWS는 읽기 전용, DayPayload.again은 있어도 없어도 된다', () => {
    // 아래 @ts-expect-error는 tsc가 증명한다(줄이 틀리지 않으면 tsc가 실패한다)
    const win: AgainWindow = 14
    // @ts-expect-error 7·14·30 밖의 날 수는 AgainWindow가 아니다
    const outside: AgainWindow = 60
    const neverCalled = () => {
      // @ts-expect-error 읽기 전용이다
      AGAIN_WINDOWS.push(60)
    }
    const old: DayPayload = goodDay() // again 없이
    const withAgain: DayPayload = { ...goodDay(), again: goodAgain() }
    const pending: DayAgainPayload = { ready: [false, false, false], rx: [{ code: 'AA154', starts: 1, back: [null, null, null], more: [null, null, null] }] }
    expect([win, outside, typeof neverCalled, 'again' in old, withAgain.again, pending.ready]).toStrictEqual([14, 60, 'function', false, goodAgain(), [false, false, false]])
  })

  it('AC-1303.6: 달 숫자에는 again이 없다(정해진 열쇠 밖 → null), 지금 달 숫자는 그대로 통과', () => {
    expect(validateMonthPayload({ ...good(), again: goodAgain() })).toBeNull()
    expect(validateMonthPayload(good())).toStrictEqual(good())
  })
})

// ── 세 칸 합계(sections) 검사 (spec stats-bit-ai AC-2902.2·AC-2903.2) ──
// 이름은 모두 지어낸 것이다. 시험마다 새로 만든다
function goodSections(): MonthSections {
  return {
    v: 1,
    month: '2026-10',
    partial: false,
    mix: {
      people: 40,
      age: [
        { name: '10세 미만', people: 1 },
        { name: '10대', people: 2 },
        { name: '20대', people: 3 },
        { name: '30대', people: 4 },
        { name: '40대', people: 10 },
        { name: '50대', people: 8 },
        { name: '60대', people: 6 },
        { name: '70대', people: 4 },
        { name: '80세 이상', people: 0 },
        { name: '생년월일 없음', people: 2 },
      ],
      insurance: [
        { name: '건강보험', people: 30 },
        { name: '의료급여', people: 5 },
      ],
      town: [
        { name: '가상동', people: 12 },
        { name: '나무동 (가상시 다구)', people: 5 },
      ],
    },
    hours: {
      openDays: [4, 4, 5, 5, 4, 4, 0],
      weekdays: [30, 20, 25, 22, 18, 10, 0],
      hours: [5, 15, 20, 18, 2, 10, 12, 11, 9, 8, 6, 4, 5],
      unknown: 3,
    },
    doctors: [
      { name: '김가상', patients: 25, newPatients: 4, amount: 1_234_560 },
      { name: '이가상', patients: 20, newPatients: 0, amount: -3_000 },
    ],
  }
}

const SECTIONS_REMOVE = Symbol('remove')

// goodSections()의 path 자리를 value로 바꾼(SECTIONS_REMOVE면 지운) 값
function editedSections(path: (string | number)[], value: unknown): unknown {
  const copy = goodSections() as unknown as Record<string | number, unknown>
  let at = copy
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>
  const last = path[path.length - 1]
  if (value === SECTIONS_REMOVE) {
    if (Array.isArray(at)) at.splice(last as number, 1)
    else delete at[last]
  } else at[last] = value
  return copy
}

describe('AC-2902.2·AC-2903.2 validateMonthSections: 맞는 값은 새 객체로 돌려준다', () => {
  it('AC-2902.2 맞는 세 칸 합계는 같은 값의 새 객체다(안쪽 줄도 새 객체)', () => {
    const value = goodSections()
    const checked = validateMonthSections(value)
    expect(checked).toStrictEqual(goodSections())
    expect(checked).not.toBe(value)
    expect(checked?.mix).not.toBe(value.mix)
    expect(checked?.mix.age[0]).not.toBe(value.mix.age[0])
    expect(checked?.hours.hours).not.toBe(value.hours.hours)
    expect(checked?.doctors[0]).not.toBe(value.doctors[0])
  })

  it('AC-2903.2 덜 덮인 달·빈 보험·빈 동네·원장님 없음(한 분)·접수 0건 달도 받는다', () => {
    const empty: MonthSections = {
      v: 1,
      month: '2026-11',
      partial: true,
      mix: { people: 0, age: goodSections().mix.age.map(({ name }) => ({ name, people: 0 })), insurance: [], town: [] },
      hours: { openDays: [0, 0, 0, 0, 0, 0, 0], weekdays: [0, 0, 0, 0, 0, 0, 0], hours: Array(13).fill(0), unknown: 0 },
      doctors: [],
    }
    expect(validateMonthSections(empty)).toStrictEqual(empty)
  })

  it('AC-2903.2 금액은 원 단위 안전 정수다(환불로 0·음수도 된다)', () => {
    for (const amount of [0, -1, Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER]) {
      expect(validateMonthSections(editedSections(['doctors', 0, 'amount'], amount)), String(amount)).not.toBeNull()
    }
  })

  it('AC-2903.2 줄 수 한도까지는 받는다: 보험 100줄 · 동네 10줄 · 원장님 100줄', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `가상${i}`, people: 5 }))
    expect(validateMonthSections(editedSections(['mix', 'insurance'], rows(100)))).not.toBeNull()
    expect(validateMonthSections(editedSections(['mix', 'town'], rows(10)))).not.toBeNull()
    const doctors = Array.from({ length: 100 }, (_, i) => ({ name: `가상${i}`, patients: 1, newPatients: 0, amount: 0 }))
    expect(validateMonthSections(editedSections(['doctors'], doctors))).not.toBeNull()
  })
})

describe('AC-2902.2·AC-2903.2 validateMonthSections: 하나라도 어긋나면 null', () => {
  const cases: Array<[string, unknown]> = [
    ['객체가 아님(배열)', []],
    ['객체가 아님(null)', null],
    ['객체가 아님(글자)', '{}'],
    ['모르는 열쇠', { ...goodSections(), extra: 1 }],
    ['열쇠 빠짐(doctors)', editedSections(['doctors'], SECTIONS_REMOVE)],
    ['v가 2', editedSections(['v'], 2)],
    ['v가 글자', editedSections(['v'], '1')],
    ['달 글자 틀림(13월)', editedSections(['month'], '2026-13')],
    ['달 글자 틀림(날짜)', editedSections(['month'], '2026-10-01')],
    ['partial이 글자', editedSections(['partial'], 'false')],
    ['mix 모르는 열쇠', editedSections(['mix', 'city'], [])],
    ['mix 열쇠 빠짐', editedSections(['mix', 'town'], SECTIONS_REMOVE)],
    ['연령대 아홉 줄', editedSections(['mix', 'age', 9], SECTIONS_REMOVE)],
    ['연령대 열한 줄', editedSections(['mix', 'age', 10], { name: '90대', people: 0 })],
    ['연령대 합이 실환자와 다름', editedSections(['mix', 'age', 0, 'people'], 2)],
    ['연령대 줄 모르는 열쇠', editedSections(['mix', 'age', 0, 'visits'], 1)],
    ['연령대 이름이 같은 줄', editedSections(['mix', 'age', 1, 'name'], '10세 미만')],
    ['보험 4명 줄', editedSections(['mix', 'insurance', 1, 'people'], 4)],
    ['보험이 실환자보다 많음', editedSections(['mix', 'insurance', 0, 'people'], 41)],
    ['보험 이름이 같은 줄', editedSections(['mix', 'insurance', 1, 'name'], '건강보험')],
    ['보험 101줄', editedSections(['mix', 'insurance'], Array.from({ length: 101 }, (_, i) => ({ name: `가상${i}`, people: 5 })))],
    ['동네 4명 줄', editedSections(['mix', 'town', 1, 'people'], 4)],
    ['동네 11줄', editedSections(['mix', 'town'], Array.from({ length: 11 }, (_, i) => ({ name: `가상${i}동`, people: 5 })))],
    ['동네 이름이 같은 줄', editedSections(['mix', 'town', 1, 'name'], '가상동')],
    ['문 연 날 여섯 칸', editedSections(['hours', 'openDays', 6], SECTIONS_REMOVE)],
    ['문 연 날 여덟 칸', editedSections(['hours', 'openDays', 7], 0)],
    ['요일 합 여섯 칸', editedSections(['hours', 'weekdays', 6], SECTIONS_REMOVE)],
    ['시간 열두 칸', editedSections(['hours', 'hours', 12], SECTIONS_REMOVE)],
    ['시간 열네 칸', editedSections(['hours', 'hours', 13], 0)],
    ['한 요일 문 연 날이 6일(한 달에 많아야 5번)', editedSections(['hours', 'openDays', 0], 6)],
    ['요일 합과 시간 합이 다름', editedSections(['hours', 'hours', 0], 6)],
    ['접수가 있는데 문 연 날 0', editedSections(['hours', 'openDays', 0], 0)],
    ['문 열었는데 접수 0', editedSections(['hours', 'openDays', 6], 1)],
    ['hours 모르는 열쇠', editedSections(['hours', 'cells'], [])],
    ['원장님 101줄', editedSections(['doctors'], Array.from({ length: 101 }, (_, i) => ({ name: `가상${i}`, patients: 1, newPatients: 0, amount: 0 })))],
    ['원장님 신환이 실환자보다 많음', editedSections(['doctors', 1, 'newPatients'], 21)],
    ['원장님 이름이 같은 줄', editedSections(['doctors', 1, 'name'], '김가상')],
    ['원장님 줄 모르는 열쇠', editedSections(['doctors', 0, 'visits'], 3)],
    ['원장님 줄 열쇠 빠짐', editedSections(['doctors', 0, 'amount'], SECTIONS_REMOVE)],
  ]
  it.each(cases)('AC-2902.2 %s', (_, value) => {
    expect(validateMonthSections(value)).toBeNull()
  })

  // 수: 0 이상 안전 정수(금액만 음수 가능)
  const counts: Array<(string | number)[]> = [
    ['mix', 'people'],
    ['mix', 'age', 4, 'people'],
    ['mix', 'insurance', 0, 'people'],
    ['mix', 'town', 0, 'people'],
    ['hours', 'openDays', 0],
    ['hours', 'weekdays', 0],
    ['hours', 'hours', 0],
    ['hours', 'unknown'],
    ['doctors', 0, 'patients'],
    ['doctors', 0, 'newPatients'],
  ]
  for (const path of counts) {
    it(`AC-2902.2 ${path.join('.')}이 음수·소수·안전 정수 밖·글자·NaN이면 null`, () => {
      for (const bad of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, '3', Number.NaN, null]) {
        expect(validateMonthSections(editedSections(path, bad)), String(bad)).toBeNull()
      }
    })
  }

  it('AC-2902.2 금액이 소수·안전 정수 밖·글자면 null', () => {
    for (const bad of [0.5, Number.MAX_SAFE_INTEGER + 1, -Number.MAX_SAFE_INTEGER - 1, '1000', Number.NaN, null]) {
      expect(validateMonthSections(editedSections(['doctors', 0, 'amount'], bad)), String(bad)).toBeNull()
    }
  })

  // 묶음 이름: isText(…, true)를 넘어야 한다(연락처·식별 번호 모양·메일·100자 넘음·빈 글자·글자 아님)
  const names: Array<(string | number)[]> = [
    ['mix', 'age', 0, 'name'],
    ['mix', 'insurance', 0, 'name'],
    ['mix', 'town', 0, 'name'],
    ['doctors', 0, 'name'],
  ]
  for (const path of names) {
    it(`AC-2903.2 ${path.join('.')}이 isText를 못 넘거나 빈 이름이면 null`, () => {
      for (const bad of ['', '010-1234-5678', idLike(), joinedIdLike(), 'a@b.co', long(101), 3, null]) {
        expect(validateMonthSections(editedSections(path, bad)), String(bad)).toBeNull()
      }
      expect(validateMonthSections(editedSections(path, long(100)))).not.toBeNull()
    })
  }
})

// 서식 탭 휴진 안내(specs/forms TASK-1): 지금 있는 개인정보 모양 검사를 하나로 내보낸다(새 모양 없음)
describe('AC-3503.4 hasPrivateShape: 전화·붙임표 주민번호·붙여 쓴 13자리·메일 모양', () => {
  it.each([
    ['붙임표 전화', '010-1234-5678'],
    ['점 전화', '02.123.4567'],
    ['빈칸 전화', '031 123 4567'],
    ['붙여 쓴 휴대폰', '01012345678'],
    ['붙임표 주민번호', '900101-1234567'],
    ['붙여 쓴 13자리', '9001011234567'],
    ['메일', 'clinic@example.kr'],
    ['글 사이', '5/5 휴진 문의 010-1234-5678'],
  ])('AC-3503.4 %s: 개인정보 모양이다', (_, text) => {
    expect(hasPrivateShape(text)).toBe(true)
  })

  it.each([
    ['빗금 날짜', '5/5 어린이날 휴진'],
    ['점 범위', '10.3~10.5 추석 연휴'],
    ['붙임표 날짜', '2027-05-05 휴진'],
    ['점 날짜', '2026.10.03'],
    ['시각', '13시까지 진료, 14:00부터 휴진'],
    ['9자리 처방코드', '641900120'],
    ['빈 글', ''],
  ])('AC-3503.4 %s: 개인정보 모양이 아니다', (_, text) => {
    expect(hasPrivateShape(text)).toBe(false)
  })
})

// ── first90: 합계 다섯 열쇠(90일초진) · 날 처방 줄 once(1회 신환) ──
// good()·goodDay() 모두 합계가 환자 12 = 신환 3 + 재진 8 + 알 수 없음 1이다. 숫자는 모두 지어낸 값이다
const totalsChecks: [string, (totals: unknown) => unknown][] = [
  ['달', (totals) => validateMonthPayload({ ...good(), totals })?.totals ?? null],
  ['일', (totals) => validateDayPayload({ ...goodDay(), totals })?.totals ?? null],
]

describe.each(totalsChecks)('AC-4402.5 합계 검사(%s): 네 열쇠 또는 다섯 열쇠', (_, totalsAfterCheck) => {
  it.each<[string, object]>([
    ['네 열쇠, patients = 신환 + 재진 + 알 수 없음(지금 그대로)', { patients: 12, newPatients: 3, returning: 8, unknown: 1 }],
    ['다섯 열쇠, patients = 신환 + 90일초진 + 재진 + 알 수 없음', { patients: 12, newPatients: 3, first90: 2, returning: 6, unknown: 1 }],
    ['다섯 열쇠, 90일초진 0', { patients: 12, newPatients: 3, first90: 0, returning: 8, unknown: 1 }],
    ['다섯 열쇠, 모두 90일초진', { patients: 12, newPatients: 3, first90: 9, returning: 0, unknown: 0 }],
  ])('AC-4402.5: 받는다: %s', (_name, totals) => {
    expect(totalsAfterCheck(totals)).toStrictEqual(totals)
  })

  it('AC-4402.5: first90이 undefined면 네 열쇠와 같다(JSON에 남지 않는 값)', () => {
    expect(totalsAfterCheck({ patients: 12, newPatients: 3, first90: undefined, returning: 8, unknown: 1 })).toStrictEqual({
      patients: 12,
      newPatients: 3,
      returning: 8,
      unknown: 1,
    })
  })

  it.each<[string, object]>([
    ['다섯 열쇠인데 90일초진을 빼고 맞춘 합', { patients: 12, newPatients: 3, first90: 2, returning: 8, unknown: 1 }],
    ['다섯 열쇠 합보다 환자가 많음', { patients: 13, newPatients: 3, first90: 2, returning: 6, unknown: 1 }],
    ['다섯 열쇠 합보다 환자가 적음', { patients: 11, newPatients: 3, first90: 2, returning: 6, unknown: 1 }],
    ['네 열쇠인데 합이 모자람', { patients: 12, newPatients: 3, returning: 6, unknown: 1 }],
    ['90일초진 음수(합은 맞음)', { patients: 12, newPatients: 3, first90: -1, returning: 9, unknown: 1 }],
    ['90일초진 소수', { patients: 12, newPatients: 3, first90: 1.5, returning: 6.5, unknown: 1 }],
    ['90일초진 글자', { patients: 12, newPatients: 3, first90: '2', returning: 6, unknown: 1 }],
    ['90일초진 null', { patients: 12, newPatients: 3, first90: null, returning: 8, unknown: 1 }],
    ['90일초진 NaN', { patients: 12, newPatients: 3, first90: NaN, returning: 8, unknown: 1 }],
    ['여섯 열쇠(열쇠 밖 칸)', { patients: 12, newPatients: 3, first90: 2, returning: 6, unknown: 1, patientIds: [1] }],
    ['90일초진 대신 다른 이름', { patients: 12, newPatients: 3, f90: 2, returning: 6, unknown: 1 }],
    ['unknown 없이 다섯째 칸', { patients: 12, newPatients: 3, first90: 3, returning: 6 }],
  ])('AC-4402.5: null: %s', (_name, totals) => {
    expect(totalsAfterCheck(totals)).toBeNull()
  })

  it('AC-4402.5: 돌려준 합계는 새 객체다', () => {
    const totals = { patients: 12, newPatients: 3, first90: 2, returning: 6, unknown: 1 }
    const checked = totalsAfterCheck(totals)
    expect(checked).not.toBe(totals)
    expect(checked).toStrictEqual(totals)
  })
})

describe('AC-4409.2 날 처방 줄 once: 선택 열쇠, 0 이상 newPatients 이하 정수', () => {
  // goodDay().rx[0]은 신환 3명, rx[1]은 신환 0명이다
  it('AC-4409.2: once가 없으면 지금처럼 통과하고 돌려준 줄에 열쇠가 없다(이 기능 전에 저장한 날)', () => {
    const checked = validateDayPayload(goodDay())
    expect(checked).toStrictEqual(goodDay())
    for (const line of checked?.rx ?? []) expect('once' in line).toBe(false)
  })

  it.each<[string, number, number]>([
    ['0', 0, 0],
    ['1', 0, 1],
    ['= newPatients', 0, 3],
    ['신환 0명 줄의 0', 1, 0],
  ])('AC-4409.2: 받는다: once %s', (_name, at, once) => {
    const payload = editedDay(['rx', at, 'once'], once)
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it('AC-4409.2: once가 undefined면 없는 것과 같다(JSON에 남지 않는 값)', () => {
    const checked = validateDayPayload(editedDay(['rx', 0, 'once'], undefined))
    expect(checked).toStrictEqual(goodDay())
  })

  it.each<[string, number, unknown]>([
    ['newPatients보다 큼', 0, 4],
    ['신환 0명 줄에 1', 1, 1],
    ['음수', 0, -1],
    ['소수', 0, 0.5],
    ['글자', 0, '1'],
    ['null', 0, null],
    ['불리언', 0, true],
    ['안전한 정수를 넘음', 0, Number.MAX_SAFE_INTEGER + 2],
  ])('AC-4409.2: null: once %s', (_name, at, once) => {
    expect(validateDayPayload(editedDay(['rx', at, 'once'], once))).toBeNull()
  })

  it('AC-4409.2: 달 처방 줄에는 once를 받지 않는다(정해진 열쇠 밖)', () => {
    expect(validateMonthPayload(edited(['rx', 0, 'once'], 1))).toBeNull()
  })

  it('AC-4409.2: 돌려준 줄은 새 객체다 — 고쳐도 넣은 값은 그대로', () => {
    const payload = editedDay(['rx', 0, 'once'], 2) as DayPayload
    const checked = validateDayPayload(payload)!
    checked.rx[0].once = 99
    expect(payload.rx[0].once).toBe(2)
  })
})

// ── 그 달 1회 신환(rx-month-once REQ-4302): 날 줄 monthOnceTo·pickOnce · 처방 줄 monthOnce ──
// goodDay(): 2026-09-02, 처방 643503420(신환 3명) · AA154(신환 0명) → 처방 줄 신환 합 3. 숫자·열쇠는 모두 지어낸 값이다
const PICK = 't0123456789abcdef'
type OnceFields = Record<string, unknown>

function monthOnceDay(over: OnceFields = {}, rx0: OnceFields = {}): DayPayload {
  const base = goodDay()
  return {
    ...base,
    rx: [{ ...base.rx[0], once: 1, monthOnce: 2, ...rx0 }, base.rx[1]],
    monthOnceTo: '2026-09-30',
    pickOnce: { key: PICK, newPatients: 2, once: 1 },
    ...over,
  } as DayPayload
}
const withPickOnce = (pickOnce: unknown) => monthOnceDay({ pickOnce })
const withoutKeys = (value: object, ...keys: string[]): OnceFields => Object.fromEntries(Object.entries(value).filter(([own]) => !keys.includes(own)))

describe('AC-4302.2 날 줄 monthOnceTo·pickOnce·처방 줄 monthOnce: 없으면 지금 그대로, 있으면 검사한 새 객체로 담는다', () => {
  it('AC-4302.2: 세 칸이 없는 줄은 지금처럼 통과하고 돌려준 값에 열쇠가 없다. undefined는 없는 것과 같다', () => {
    const checked = validateDayPayload(goodDay())!
    expect(checked).toStrictEqual(goodDay())
    for (const key of ['monthOnceTo', 'pickOnce']) expect(key in checked).toBe(false)
    for (const line of checked.rx) expect('monthOnce' in line).toBe(false)
    const blank = { ...goodDay(), monthOnceTo: undefined, pickOnce: undefined, rx: goodDay().rx.map((line) => ({ ...line, monthOnce: undefined })) }
    expect(validateDayPayload(blank)).toStrictEqual(goodDay())
  })

  it('AC-4302.2: 세 칸이 있으면 같은 내용으로 담고, 저장했다 읽어도(JSON) 그대로다. schemaVersion은 2 그대로다', () => {
    expect(validateDayPayload(monthOnceDay())).toStrictEqual(monthOnceDay())
    expect(validateDayPayload(JSON.parse(JSON.stringify(monthOnceDay())))).toStrictEqual(monthOnceDay())
    expect(validateDayPayload({ ...monthOnceDay(), schemaVersion: 3 })).toBeNull()
  })

  it('AC-4302.2: again·sunap·once와 함께 있어도 받는다', () => {
    const sunap = { visits: 10, first_n: 3, d90_n: 2, ret_n: 5, block_n: 4, pt_n: 6, first_block: 1, d90_block: 1, ret_block: 2 }
    const all = { ...monthOnceDay(), again: goodAgain(), sunap }
    expect(validateDayPayload(all)).toStrictEqual(all)
  })

  it.each<[string, OnceFields, OnceFields]>([
    ['monthOnceTo만(처방 줄 monthOnce·pickOnce 없음)', { pickOnce: undefined }, { monthOnce: undefined }],
    ['monthOnceTo + 처방 줄 monthOnce(pickOnce 없음)', { pickOnce: undefined }, {}],
    ['monthOnceTo + pickOnce(처방 줄 monthOnce 없음)', {}, { monthOnce: undefined }],
    ['monthOnceTo = 그날 − 1일', { monthOnceTo: '2026-09-01' }, {}],
    ['monthOnceTo = 그날', { monthOnceTo: '2026-09-02' }, {}],
    ['monthOnceTo = 그 달 말일', { monthOnceTo: '2026-09-30' }, {}],
    ['monthOnce 0(once 없음)', {}, { once: undefined, monthOnce: 0 }],
    ['monthOnce = once', {}, { once: 2, monthOnce: 2 }],
    ['monthOnce = newPatients', {}, { once: 3, monthOnce: 3 }],
    ['pickOnce 0·0', { pickOnce: { key: PICK, newPatients: 0, once: 0 } }, {}],
    ['pickOnce.newPatients = 처방 줄 신환 합', { pickOnce: { key: PICK, newPatients: 3, once: 3 } }, {}],
  ])('AC-4302.2: 받는다: %s', (_name, over, rx0) => {
    const payload = JSON.parse(JSON.stringify(monthOnceDay(over, rx0)))
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it('AC-4302.2: 신환 0명인 처방 줄의 monthOnce 0은 받는다', () => {
    const base = monthOnceDay()
    const payload = { ...base, rx: [base.rx[0], { ...base.rx[1], monthOnce: 0 }] }
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it('AC-4302.2: 달 첫날의 monthOnceTo는 지난 달 말일(그날 − 1일)까지 받는다', () => {
    const payload = monthOnceDay({ day: '2026-10-01', monthOnceTo: '2026-09-30' })
    expect(validateDayPayload(payload)).toStrictEqual(payload)
    expect(validateDayPayload(monthOnceDay({ day: '2026-10-01', monthOnceTo: '2026-09-29' }))).toBeNull()
    expect(validateDayPayload(monthOnceDay({ day: '2026-10-01', monthOnceTo: '2026-10-31' }))).toStrictEqual(
      monthOnceDay({ day: '2026-10-01', monthOnceTo: '2026-10-31' }),
    )
  })

  it.each<[string, unknown]>([
    ['날짜 모양이 아님', '2026-9-30'],
    ['없는 날', '2026-09-31'],
    ['그날 − 1일보다 앞', '2026-08-31'],
    ['그 달 말일 뒤', '2026-10-01'],
    ['숫자', 20260930],
    ['null', null],
    ['빈 글자', ''],
  ])('AC-4302.2: null: monthOnceTo %s', (_name, monthOnceTo) => {
    expect(validateDayPayload(monthOnceDay({ monthOnceTo }))).toBeNull()
  })

  it('AC-4302.2: null: monthOnceTo = 그날 − 2일', () => {
    expect(validateDayPayload(monthOnceDay({ day: '2026-09-10', monthOnceTo: '2026-09-08' }))).toBeNull()
    expect(validateDayPayload(monthOnceDay({ day: '2026-09-10', monthOnceTo: '2026-09-09' }))).not.toBeNull()
  })

  it.each<[string, OnceFields]>([
    ['newPatients보다 큼', { once: undefined, monthOnce: 4 }],
    ['once보다 작음', { once: 2, monthOnce: 1 }],
    ['소수', { once: undefined, monthOnce: 0.5 }],
    ['음수', { once: undefined, monthOnce: -1 }],
    ['글자', { once: undefined, monthOnce: '1' }],
    ['null', { once: undefined, monthOnce: null }],
    ['불리언', { once: undefined, monthOnce: true }],
    ['안전한 정수를 넘음', { once: undefined, monthOnce: Number.MAX_SAFE_INTEGER + 2 }],
  ])('AC-4302.2: null: 처방 줄 monthOnce %s', (_name, rx0) => {
    expect(validateDayPayload(monthOnceDay({}, rx0))).toBeNull()
  })

  it('AC-4302.2: null: 신환 0명인 처방 줄에 monthOnce 1', () => {
    const base = monthOnceDay()
    expect(validateDayPayload({ ...base, rx: [base.rx[0], { ...base.rx[1], monthOnce: 1 }] })).toBeNull()
  })

  it('AC-4302.2: null: monthOnceTo 없이 처방 줄 monthOnce나 pickOnce가 있음', () => {
    expect(validateDayPayload(withoutKeys(monthOnceDay({ pickOnce: undefined }), 'monthOnceTo', 'pickOnce'))).toBeNull()
    expect(validateDayPayload(withoutKeys(monthOnceDay({}, { monthOnce: undefined }), 'monthOnceTo'))).toBeNull()
    expect(validateDayPayload(withoutKeys(monthOnceDay(), 'monthOnceTo'))).toBeNull()
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['배열', [PICK, 2, 1]],
    ['글자', PICK],
    ['열쇠 더(환자 번호)', { key: PICK, newPatients: 2, once: 1, patients: [1, 2] }],
    ['열쇠 덜(once 없음)', { key: PICK, newPatients: 2 }],
    ['열쇠 덜(key 없음)', { newPatients: 2, once: 1 }],
    ['key 모양: 묶음 이름 모양', { key: 'g-manual', newPatients: 2, once: 1 }],
    ['key 모양: 대문자 16진수', { key: 't0123456789ABCDEF', newPatients: 2, once: 1 }],
    ['key 모양: 짧음', { key: 't0123456789abcde', newPatients: 2, once: 1 }],
    ['key 모양: 김', { key: 't0123456789abcdef0', newPatients: 2, once: 1 }],
    ['key 모양: 앞 글자', { key: 'x0123456789abcdef', newPatients: 2, once: 1 }],
    ['key 숫자', { key: 123, newPatients: 2, once: 1 }],
    ['once > newPatients', { key: PICK, newPatients: 1, once: 2 }],
    ['newPatients > 처방 줄 신환 합', { key: PICK, newPatients: 4, once: 1 }],
    ['newPatients 소수', { key: PICK, newPatients: 1.5, once: 1 }],
    ['newPatients 음수', { key: PICK, newPatients: -1, once: 0 }],
    ['once 음수', { key: PICK, newPatients: 2, once: -1 }],
    ['once 글자', { key: PICK, newPatients: 2, once: '1' }],
    ['once null', { key: PICK, newPatients: 2, once: null }],
  ])('AC-4302.2: null: pickOnce %s', (_name, pickOnce) => {
    expect(validateDayPayload(withPickOnce(pickOnce))).toBeNull()
  })

  it('AC-4302.2: 날 줄에 모르는 열쇠가 있으면 지금처럼 null', () => {
    expect(validateDayPayload({ ...monthOnceDay(), monthOnceFrom: '2026-09-01' })).toBeNull()
  })

  it('AC-4302.2: 돌려주는 값은 아는 열쇠만 새로 만든다 — 고쳐도 넣은 값은 그대로', () => {
    const input = monthOnceDay()
    const output = validateDayPayload(input)!
    expect(Object.keys(output).sort()).toEqual(['day', 'groups', 'monthOnceTo', 'partial', 'pickOnce', 'quality', 'revisit', 'rx', 'schemaVersion', 'totals'])
    expect(Object.keys(output.pickOnce!).sort()).toEqual(['key', 'newPatients', 'once'])
    expect(Object.keys(output.rx[0]).sort()).toEqual(['code', 'monthOnce', 'name', 'newPatients', 'once', 'patients', 'returning', 'type'])
    expect(output.pickOnce).not.toBe(input.pickOnce)
    expect(output.rx[0]).not.toBe(input.rx[0])
    output.pickOnce!.once = 99
    output.rx[0].monthOnce = 99
    expect(input).toStrictEqual(monthOnceDay())
  })

  it('AC-4302.2: 달 줄에는 monthOnceTo·pickOnce·처방 줄 monthOnce를 받지 않는다(정해진 열쇠 밖)', () => {
    expect(validateMonthPayload({ ...good(), monthOnceTo: '2026-09-30' })).toBeNull()
    expect(validateMonthPayload({ ...good(), pickOnce: { key: PICK, newPatients: 0, once: 0 } })).toBeNull()
    expect(validateMonthPayload(edited(['rx', 0, 'monthOnce'], 0))).toBeNull()
  })

  it('AC-4302.2: 그 달 말일을 셀 수 없는 해(9999년 12월)여도 던지지 않는다', () => {
    expect(() => validateDayPayload(monthOnceDay({ day: '9999-12-31', monthOnceTo: '9999-12-31' }))).not.toThrow()
  })
})

// ── 원장님 몫(rx-once-doctor REQ-2302 AC-2302.2·AC-2302.3): 처방 줄 onceDoctors · pickOnce.doctors ──
// monthOnceDay(): 처방 643503420 신환 3명·monthOnce 2, pickOnce 2·1. 원장님 이름·숫자는 모두 지어낸 값이다
const NO_DOCTOR_NAME = '진료의 미지정'
const oneDoctor = (name: string, newPatients: number, once: number) => ({ name, newPatients, once })
const RX_DOCTORS = [oneDoctor('김원장', 2, 1), oneDoctor(NO_DOCTOR_NAME, 1, 1)] // 합 3·2 = 그 줄 newPatients·monthOnce
const PICK_DOCTORS = [oneDoctor('김원장', 1, 0), oneDoctor('이원장', 1, 1)] // 합 2·1 = pickOnce
const phoneName = () => ['010', '1234', '5678'].join('-')

// 처방 줄 onceDoctors(REMOVE면 없음)와 pickOnce.doctors(REMOVE면 없음)를 붙인 날 줄
function doctorsDay(rxDoctors: unknown = RX_DOCTORS, pickDoctors: unknown = PICK_DOCTORS): DayPayload {
  const base = monthOnceDay()
  const rx0 = rxDoctors === REMOVE ? base.rx[0] : { ...base.rx[0], onceDoctors: rxDoctors }
  const pickOnce = pickDoctors === REMOVE ? base.pickOnce : { ...base.pickOnce, doctors: pickDoctors }
  return { ...base, rx: [rx0, base.rx[1]], pickOnce } as DayPayload
}

// 처방 줄 하나(신환 n명·monthOnce 0)와 pickOnce(신환 n명·0)에 같은 목록을 붙인 날 줄 — 목록 수 한도를 본다
function crowdDay(n: number, doctors: unknown[]): unknown {
  const base = goodDay()
  return {
    ...base,
    rx: [{ ...base.rx[0], patients: n, newPatients: n, returning: 0, monthOnce: 0, onceDoctors: doctors }],
    monthOnceTo: '2026-09-30',
    pickOnce: { key: PICK, newPatients: n, once: 0, doctors },
  }
}
const crowd = (n: number) => Array.from({ length: n }, (_, i) => oneDoctor(`가짜원장${i}`, 1, 0))

describe('AC-2302.2 날 줄 원장님 몫: 없으면 지금 그대로, 있으면 검사한 새 객체로 담는다', () => {
  it('AC-2302.2: 두 칸이 없는 줄은 지금처럼 받고 돌려준 값에 열쇠가 없다. undefined는 없는 것과 같다', () => {
    expect(validateDayPayload(monthOnceDay())).toStrictEqual(monthOnceDay())
    const checked = validateDayPayload(doctorsDay(REMOVE, REMOVE))!
    expect('doctors' in checked.pickOnce!).toBe(false)
    for (const line of checked.rx) expect('onceDoctors' in line).toBe(false)
    const base = monthOnceDay()
    const blank = { ...base, rx: [{ ...base.rx[0], onceDoctors: undefined }, base.rx[1]], pickOnce: { ...base.pickOnce, doctors: undefined } }
    expect(validateDayPayload(blank)).toStrictEqual(monthOnceDay())
  })

  it.each<[string, unknown, unknown]>([
    ['처방 줄 onceDoctors만', RX_DOCTORS, REMOVE],
    ['pickOnce.doctors만', REMOVE, PICK_DOCTORS],
    ['둘 다', RX_DOCTORS, PICK_DOCTORS],
    ['진료의 미지정 하나뿐', [oneDoctor(NO_DOCTOR_NAME, 3, 2)], [oneDoctor(NO_DOCTOR_NAME, 2, 1)]],
    ['원장님 셋(once 0 항목 포함)', [oneDoctor('가원장', 1, 0), oneDoctor('나원장', 1, 1), oneDoctor('다원장', 1, 1)], [oneDoctor('가원장', 2, 1)]],
    ['100자 이름', [oneDoctor('가'.repeat(100), 3, 2)], PICK_DOCTORS],
  ])('AC-2302.2: 받는다: %s — 같은 내용으로 담고 저장했다 읽어도(JSON) 그대로다', (_name, rxDoctors, pickDoctors) => {
    const payload = JSON.parse(JSON.stringify(doctorsDay(rxDoctors, pickDoctors)))
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it('AC-2302.2: 빈 목록 []은 목표 신환 수가 0일 때만 받는다(신환 0명 줄의 monthOnce 0 · pickOnce 0·0)', () => {
    const base = doctorsDay()
    const payload = { ...base, rx: [base.rx[0], { ...base.rx[1], monthOnce: 0, onceDoctors: [] }], pickOnce: { key: PICK, newPatients: 0, once: 0, doctors: [] } }
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it('AC-2302.2: 목록 100개까지 받는다', () => {
    const payload = crowdDay(100, crowd(100))
    expect(validateDayPayload(payload)).toStrictEqual(payload)
  })

  it('AC-2302.2: again·sunap·once와 함께 있어도 받는다', () => {
    const sunap = { visits: 10, first_n: 3, d90_n: 2, ret_n: 5, block_n: 4, pt_n: 6, first_block: 1, d90_block: 1, ret_block: 2 }
    const all = { ...doctorsDay(), again: goodAgain(), sunap }
    expect(validateDayPayload(all)).toStrictEqual(all)
  })

  it('AC-2302.2: 돌려주는 값은 아는 열쇠만 새로 만든다 — 고쳐도 넣은 값은 그대로', () => {
    const input = doctorsDay()
    const output = validateDayPayload(input)!
    expect(Object.keys(output.rx[0]).sort()).toEqual(['code', 'monthOnce', 'name', 'newPatients', 'once', 'onceDoctors', 'patients', 'returning', 'type'])
    expect(Object.keys(output.pickOnce!).sort()).toEqual(['doctors', 'key', 'newPatients', 'once'])
    for (const item of [...output.rx[0].onceDoctors!, ...output.pickOnce!.doctors!]) expect(Object.keys(item).sort()).toEqual(['name', 'newPatients', 'once'])
    expect(output.rx[0].onceDoctors).not.toBe(input.rx[0].onceDoctors)
    expect(output.rx[0].onceDoctors![0]).not.toBe(input.rx[0].onceDoctors![0])
    expect(output.pickOnce!.doctors).not.toBe(input.pickOnce!.doctors)
    expect(output.pickOnce!.doctors![0]).not.toBe(input.pickOnce!.doctors![0])
    output.rx[0].onceDoctors![0].once = 99
    output.pickOnce!.doctors![0].name = '바꾼 이름'
    expect(input).toStrictEqual(doctorsDay())
  })

  it('AC-2302.2: 달 줄 처방 줄에는 onceDoctors를 받지 않는다(정해진 열쇠 밖)', () => {
    expect(validateMonthPayload(edited(['rx', 0, 'onceDoctors'], RX_DOCTORS))).toBeNull()
  })
})

// 처방 줄(합 3·2)과 pickOnce(합 2·1) 두 자리에 같은 틀린 목록을 넣어 본다
const badDoctorLists: [string, (target: { newPatients: number; once: number }) => unknown][] = [
  ['null', () => null],
  ['객체(배열 아님)', ({ newPatients, once }) => ({ name: '김원장', newPatients, once })],
  ['글자', () => '김원장'],
  ['항목 null', ({ newPatients, once }) => [oneDoctor('김원장', newPatients, once), null]],
  ['항목 배열', ({ newPatients, once }) => [['김원장', newPatients, once]]],
  ['열쇠 더(환자 번호)', ({ newPatients, once }) => [{ ...oneDoctor('김원장', newPatients, once), patients: [1, 2] }]],
  ['열쇠 더(진료의 코드)', ({ newPatients, once }) => [{ ...oneDoctor('김원장', newPatients, once), doc: 'D01' }]],
  ['열쇠 덜(once 없음)', ({ newPatients }) => [{ name: '김원장', newPatients }]],
  ['열쇠 덜(name 없음)', ({ newPatients, once }) => [{ newPatients, once }]],
  ['newPatients 합이 다름(적음)', ({ newPatients, once }) => [oneDoctor('김원장', newPatients - 1, Math.min(once, newPatients - 1))]],
  ['newPatients 합이 다름(많음)', ({ newPatients, once }) => [oneDoctor('김원장', newPatients + 1, once)]],
  ['once 합이 다름', ({ newPatients, once }) => [oneDoctor('김원장', newPatients, once - 1)]],
  ['빈 목록(목표 신환 수가 0이 아님)', () => []],
  ['이름 빈 글', ({ newPatients, once }) => [oneDoctor('', newPatients, once)]],
  ['이름 개인정보 모양(전화)', ({ newPatients, once }) => [oneDoctor(phoneName(), newPatients, once)]],
  ['이름 개인정보 모양(주민번호)', ({ newPatients, once }) => [oneDoctor(idLike(), newPatients, once)]],
  ['이름 101자', ({ newPatients, once }) => [oneDoctor('가'.repeat(101), newPatients, once)]],
  ['이름 숫자', ({ newPatients, once }) => [{ name: 7, newPatients, once }]],
  ['이름 겹침', ({ newPatients, once }) => [oneDoctor('김원장', newPatients - 1, once - 1), oneDoctor('김원장', 1, 1)]],
  ['newPatients 소수', ({ newPatients, once }) => [oneDoctor('김원장', newPatients - 0.5, once), oneDoctor('이원장', 0.5, 0)]],
  ['once 음수', ({ newPatients, once }) => [oneDoctor('김원장', newPatients - 1, once + 1), oneDoctor('이원장', 1, -1)]],
  ['newPatients 0 항목', ({ newPatients, once }) => [oneDoctor('김원장', newPatients, once), oneDoctor('이원장', 0, 0)]],
  ['once > newPatients 항목', ({ newPatients, once }) => [oneDoctor('김원장', newPatients - 1, once - 2 < 0 ? 0 : once - 2), oneDoctor('이원장', 1, 2)]],
  ['once 글자', ({ newPatients }) => [{ name: '김원장', newPatients, once: '1' }]],
]

describe('AC-2302.3 원장님 몫 규칙을 하나라도 어긴 날 줄은 null', () => {
  it.each(badDoctorLists)('AC-2302.3: null: 처방 줄 onceDoctors %s', (_name, make) => {
    expect(validateDayPayload(doctorsDay(make({ newPatients: 3, once: 2 }), PICK_DOCTORS))).toBeNull()
  })

  it.each(badDoctorLists)('AC-2302.3: null: pickOnce.doctors %s', (_name, make) => {
    expect(validateDayPayload(doctorsDay(RX_DOCTORS, make({ newPatients: 2, once: 1 })))).toBeNull()
  })

  it('AC-2302.3: null: 목록 101개(처방 줄 · pickOnce 각각)', () => {
    const over = crowd(101)
    const payload = crowdDay(101, over) as { rx: Record<string, unknown>[]; pickOnce: Record<string, unknown> }
    expect(validateDayPayload(payload)).toBeNull()
    expect(validateDayPayload({ ...payload, rx: [{ ...payload.rx[0], onceDoctors: undefined }] })).toBeNull()
    expect(validateDayPayload({ ...payload, pickOnce: { ...payload.pickOnce, doctors: undefined } })).toBeNull()
    expect(validateDayPayload({ ...payload, rx: [{ ...payload.rx[0], onceDoctors: undefined }], pickOnce: { ...payload.pickOnce, doctors: undefined } })).not.toBeNull()
  })

  it('AC-2302.3: null: monthOnce가 없는 처방 줄의 onceDoctors(신환 0명 줄 []도)', () => {
    expect(validateDayPayload(monthOnceDay({}, { monthOnce: undefined, onceDoctors: RX_DOCTORS }))).toBeNull()
    const base = doctorsDay()
    expect(validateDayPayload({ ...base, rx: [base.rx[0], { ...base.rx[1], onceDoctors: [] }] })).toBeNull()
  })

  it('AC-2302.3: null: monthOnceTo 없는 날 줄의 onceDoctors', () => {
    const base = goodDay()
    expect(validateDayPayload({ ...base, rx: [{ ...base.rx[0], onceDoctors: RX_DOCTORS }, base.rx[1]] })).toBeNull()
  })
})

// ── 통계 합계 저장(admin-view REQ-8018): 날 줄 sunap(그날 Block 전환 아홉 칸) · 달 줄 dropoff(첫 진료가 그달인 신환의 몇 번까지 받나).
// 둘 다 있어도 되고 없어도 되는 열쇠다(schemaVersion 2 그대로). 숫자는 모두 지어낸 값이다
const DAY_SUNAP = { visits: 10, first_n: 3, d90_n: 2, ret_n: 5, block_n: 4, pt_n: 6, first_block: 1, d90_block: 1, ret_block: 2 }
const sunapDay = (over: Record<string, unknown> = {}): DayPayload => ({ ...goodDay(), sunap: { ...DAY_SUNAP, ...over } }) as DayPayload
// 4명이 1·2·3·5번 받음: 평균 11/4 = 2.75 → 2.8, 가장 많이 빠지는 곳 1(1·1·1·0·1 가운데 같으면 작은 k)
const DROP_LINE = { group: 'g-manual', n: 4, atLeast: [4, 3, 2, 1, 1, 0], ten: 0, once: 1, average: 2.8, drop: 1 }
const monthDropoff = (over: Record<string, unknown> = {}) => ({ asOf: '2026-10-31', lines: [DROP_LINE], ...over })
const dropoffMonth = (over: Record<string, unknown> = {}): MonthPayload => ({ ...good(), dropoff: monthDropoff(over) }) as MonthPayload
const dropLine = (over: Record<string, unknown>) => dropoffMonth({ lines: [{ ...DROP_LINE, ...over }] })

describe('AC-8018.4 날 줄 sunap: 없는 옛 줄은 지금 그대로, 있으면 검사한 새 객체로 담는다', () => {
  it('AC-8018.4: sunap이 없는 옛 날 줄은 지금처럼 통과하고 돌려준 객체에 열쇠가 없다. undefined는 없는 것과 같다', () => {
    expect(validateDayPayload(goodDay())).toStrictEqual(goodDay())
    expect(Object.keys(validateDayPayload(goodDay())!)).not.toContain('sunap')
    expect(validateDayPayload({ ...goodDay(), sunap: undefined })).toStrictEqual(goodDay())
  })

  it('AC-8018.4: sunap이 있으면 같은 내용으로 담고, 저장했다 읽어도(JSON) 그대로다. schemaVersion은 2 그대로다', () => {
    expect(validateDayPayload(sunapDay())).toStrictEqual(sunapDay())
    expect(validateDayPayload(JSON.parse(JSON.stringify(sunapDay())))).toStrictEqual(sunapDay())
    expect(validateDayPayload({ ...sunapDay(), schemaVersion: 3 })).toBeNull()
    expect(validateDayPayload({ ...goodAgainDay(), sunap: DAY_SUNAP })).toStrictEqual({ ...goodAgainDay(), sunap: DAY_SUNAP })
  })

  it('AC-8018.4: 새 객체 — 돌려준 sunap을 고쳐도 넣은 값은 그대로다', () => {
    const input = sunapDay()
    const output = validateDayPayload(input)!
    expect(output.sunap).not.toBe(input.sunap)
    output.sunap!.visits = 99
    expect(input).toStrictEqual(sunapDay())
  })

  it.each<[string, Record<string, unknown>]>([
    ['모두 0', { visits: 0, first_n: 0, d90_n: 0, ret_n: 0, block_n: 0, pt_n: 0, first_block: 0, d90_block: 0, ret_block: 0 }],
    ['물리치료 = 내원', { pt_n: 10 }],
    ['구분마다 모두 Block', { block_n: 10, first_block: 3, d90_block: 2, ret_block: 5 }],
  ])('AC-8018.4: 경계 %s → 통과', (_name, over) => {
    expect(validateDayPayload(sunapDay(over))).toStrictEqual(sunapDay(over))
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['배열', [10, 3, 2, 5, 4, 6, 1, 1, 2]],
    ['열쇠 빠짐', Object.fromEntries(Object.entries(DAY_SUNAP).filter(([key]) => key !== 'pt_n'))],
    ['모르는 열쇠(장부 칸)', { ...DAY_SUNAP, rsv_first: 1 }],
    ['음수', { ...DAY_SUNAP, pt_n: -1 }],
    ['소수', { ...DAY_SUNAP, pt_n: 1.5 }],
    ['글자', { ...DAY_SUNAP, pt_n: '6' }],
    ['내원 ≠ 초진 + 90일초진 + 재진', { ...DAY_SUNAP, visits: 11 }],
    ['Block ≠ 구분별 Block 합', { ...DAY_SUNAP, block_n: 5 }],
    ['초진 Block > 초진', { ...DAY_SUNAP, first_n: 0, ret_n: 8, first_block: 1 }],
    ['90일 Block > 90일초진', { ...DAY_SUNAP, d90_n: 0, ret_n: 7, d90_block: 1 }],
    ['재진 Block > 재진', { ...DAY_SUNAP, ret_n: 1, first_n: 7, ret_block: 2 }],
    ['물리치료 > 내원', { ...DAY_SUNAP, pt_n: 11 }],
  ])('AC-8018.4: sunap이 %s이면 날 줄 전체가 null', (_name, sunap) => {
    expect(validateDayPayload({ ...goodDay(), sunap })).toBeNull()
  })

  it('AC-8018.4: 달 줄에는 sunap을 받지 않는다(정해진 열쇠 밖)', () => {
    expect(validateMonthPayload({ ...good(), sunap: DAY_SUNAP })).toBeNull()
  })
})

describe('AC-8018.4 달 줄 dropoff: 없는 옛 줄은 지금 그대로, 있으면 검사한 새 객체로 담는다', () => {
  it('AC-8018.4: dropoff가 없는 옛 달 줄은 지금처럼 통과하고 돌려준 객체에 열쇠가 없다. undefined는 없는 것과 같다', () => {
    expect(validateMonthPayload(good())).toStrictEqual(good())
    expect(Object.keys(validateMonthPayload(good())!)).not.toContain('dropoff')
    expect(validateMonthPayload({ ...good(), dropoff: undefined })).toStrictEqual(good())
  })

  it('AC-8018.4: dropoff가 있으면 같은 내용으로 담고, 저장했다 읽어도(JSON) 그대로다. schemaVersion은 2 그대로다', () => {
    expect(validateMonthPayload(dropoffMonth())).toStrictEqual(dropoffMonth())
    expect(validateMonthPayload(JSON.parse(JSON.stringify(dropoffMonth())))).toStrictEqual(dropoffMonth())
    expect(validateMonthPayload({ ...dropoffMonth(), schemaVersion: 3 })).toBeNull()
  })

  it('AC-8018.4: 새 객체 — 돌려준 dropoff를 고쳐도 넣은 값은 그대로다', () => {
    const input = dropoffMonth()
    const output = validateMonthPayload(input)!
    expect(output.dropoff).not.toBe(input.dropoff)
    expect(output.dropoff!.lines[0]).not.toBe(input.dropoff!.lines[0])
    output.dropoff!.lines[0].atLeast[0] = 99
    output.dropoff!.lines.pop()
    expect(input).toStrictEqual(dropoffMonth())
  })

  it.each<[string, MonthPayload]>([
    ['대상이 없는 달(빈 목록)', dropoffMonth({ lines: [] })],
    ['자료 끝 날 = 그달 말일', dropoffMonth({ asOf: '2026-09-30' })],
    ['묶음 둘(묶음 차례 그대로)', dropoffMonth({ lines: [{ ...DROP_LINE, group: 'tb' }, { ...DROP_LINE, group: 'ta' }] })],
    ['1명이 1번만', dropLine({ n: 1, atLeast: [1, 0, 0, 0, 0, 0], once: 1, average: 1 })],
    ['10번 이상', dropLine({ n: 2, atLeast: [2, 2, 2, 2, 2, 2], ten: 2, once: 0, average: 12.5, drop: 1 })],
    ['가장 많이 빠지는 곳 5', dropLine({ drop: 5 })],
  ])('AC-8018.4: 경계 %s → 통과', (_name, payload) => {
    expect(validateMonthPayload(payload)).toStrictEqual(payload)
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['배열', [DROP_LINE]],
    ['열쇠 빠짐', { lines: [DROP_LINE] }],
    ['모르는 열쇠', { ...monthDropoff(), patients: [1] }],
    ['자료 끝 날이 날짜가 아님', monthDropoff({ asOf: '2026-10-32' })],
    ['자료 끝 날이 그달 말일보다 앞', monthDropoff({ asOf: '2026-09-29' })],
    ['목록이 아님', monthDropoff({ lines: DROP_LINE })],
    ['같은 묶음 두 줄', monthDropoff({ lines: [DROP_LINE, DROP_LINE] })],
  ])('AC-8018.4: dropoff가 %s이면 달 줄 전체가 null', (_name, dropoff) => {
    expect(validateMonthPayload({ ...good(), dropoff })).toBeNull()
  })

  it.each<[string, Record<string, unknown>]>([
    ['묶음 열쇠 모양이 틀림', { group: 'g manual' }],
    ['묶음 열쇠가 65자', { group: 'g'.repeat(65) }],
    ['대상 0명(0명 줄은 내지 않는다)', { n: 0, atLeast: [0, 0, 0, 0, 0, 0], once: 0 }],
    ['1회 이상 ≠ 대상', { atLeast: [3, 3, 2, 1, 1, 0], once: 0 }],
    ['k회 이상이 늘어남', { atLeast: [4, 3, 2, 1, 2, 0], once: 1 }],
    ['다섯 칸', { atLeast: [4, 3, 2, 1, 1] }],
    ['10회 이상 > 6회 이상', { ten: 1 }],
    ['1회만 ≠ 1회 이상 − 2회 이상', { once: 2 }],
    ['평균 1보다 작음', { average: 0.9 }],
    ['평균 소수 둘째 자리', { average: 2.75 }],
    ['평균 글자', { average: '2.8' }],
    ['평균 무한', { average: Number.POSITIVE_INFINITY }],
    ['빠지는 곳 0', { drop: 0 }],
    ['빠지는 곳 6', { drop: 6 }],
    ['빠지는 곳 소수', { drop: 1.5 }],
    ['음수', { ten: -1 }],
    ['환자 번호 열쇠', { patients: [1, 2] }],
  ])('AC-8018.4: dropoff 줄이 %s이면 달 줄 전체가 null', (_name, over) => {
    expect(validateMonthPayload(dropLine(over))).toBeNull()
  })

  it('AC-8018.4: 날 줄에는 dropoff를 받지 않는다(정해진 열쇠 밖)', () => {
    expect(validateDayPayload({ ...goodDay(), dropoff: monthDropoff() })).toBeNull()
  })
})

// ── 통계 '원장님별 진료' 만든 줄(room-rx REQ-9904) ──────────────────────
// 줄 이름·처방 코드는 모두 지어낸 것이다
describe('AC-9904.3 validateDoctorLine', () => {
  const line = () => ({ kind: 'fresh', name: '주사', codes: ['AA154', 'BB200'] })
  const codesOf = (n: number) => Array.from({ length: n }, (_, at) => `RX${at}`)

  it('AC-9904.3: 열쇠 셋(kind·name·codes)이면 같은 값의 새 객체를 돌려준다(코드 목록도 새 배열)', () => {
    const value = line()
    const checked = validateDoctorLine(value)
    expect(checked).toEqual(value)
    expect(checked).not.toBe(value)
    expect(checked?.codes).not.toBe(value.codes)
    expect(Object.keys(checked ?? {}).sort()).toEqual(['codes', 'kind', 'name'])
  })

  it('AC-9904.3: 종류는 fresh·dose 둘 중 하나만 받는다', () => {
    expect(validateDoctorLine({ ...line(), kind: 'dose' })).toEqual({ ...line(), kind: 'dose' })
    for (const kind of ['FRESH', 'Dose', 'all', '', null, 1, undefined]) expect(validateDoctorLine({ ...line(), kind }), String(kind)).toBeNull()
  })

  it('AC-9904.3: 이름은 1~40자를 받는다(표 char_length처럼 글자 수로 센다)', () => {
    expect(validateDoctorLine({ ...line(), name: '주' })?.name).toBe('주')
    expect(validateDoctorLine({ ...line(), name: long(40) })?.name).toBe(long(40))
    expect(validateDoctorLine({ ...line(), name: '😀'.repeat(40) })?.name).toBe('😀'.repeat(40))
    expect(validateDoctorLine({ ...line(), name: '' })).toBeNull()
    expect(validateDoctorLine({ ...line(), name: long(41) })).toBeNull()
    expect(validateDoctorLine({ ...line(), name: '😀'.repeat(41) })).toBeNull()
    expect(validateDoctorLine({ ...line(), name: 40 })).toBeNull()
    expect(validateDoctorLine({ ...line(), name: null })).toBeNull()
  })

  it.each([
    ['줄바꿈', '\n'],
    ['탭', '\t'],
    ['캐리지 리턴', '\r'],
    ['NUL', '\u0000'],
    ['단위 구분', '\u001f'],
    ['DEL', '\u007f'],
    ['C1 제어', '\u0085'],
    ['줄 나눔', ' '],
    ['문단 나눔', ' '],
  ])('AC-9904.3: 이름이나 코드에 제어 문자(%s)가 있으면 거부한다', (_, char) => {
    expect(validateDoctorLine({ ...line(), name: `주${char}사` })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: ['AA154', `BB${char}200`] })).toBeNull()
  })

  it.each([
    ['전화(붙임표)', '010-1234-5678'],
    ['전화(붙여 씀)', '01012345678'],
    ['주민번호', idLike()],
    ['메일', 'fake@example.com'],
  ])('AC-9904.3: 이름이나 코드가 %s 모양이면 거부한다', (_, text) => {
    expect(validateDoctorLine({ ...line(), name: text })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: [text] })).toBeNull()
  })

  it('AC-9904.3: 13자리 의약품 표준코드는 코드로도, 하나씩 더한 줄 이름(이름 = 코드)으로도 받는다', () => {
    const code = ['880612', '1012345'].join('')
    expect(validateDoctorLine({ kind: 'dose', name: code, codes: [code] })).toEqual({ kind: 'dose', name: code, codes: [code] })
  })

  it('AC-9904.3: 코드는 1~30개를 받는다(빈 목록·31개·목록 아님은 거부)', () => {
    expect(validateDoctorLine({ ...line(), codes: ['AA154'] })?.codes).toEqual(['AA154'])
    expect(validateDoctorLine({ ...line(), codes: codesOf(30) })?.codes).toEqual(codesOf(30))
    expect(validateDoctorLine({ ...line(), codes: [] })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: codesOf(31) })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: 'AA154' })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: null })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: { 0: 'AA154' } })).toBeNull()
  })

  it('AC-9904.3: 코드마다 1~100자 글자다(빈 글자·101자·글자 아닌 값·빈 자리는 거부)', () => {
    expect(validateDoctorLine({ ...line(), codes: ['X'.repeat(100)] })?.codes).toEqual(['X'.repeat(100)])
    expect(validateDoctorLine({ ...line(), codes: ['X'.repeat(101)] })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: ['AA154', ''] })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: ['AA154', 154] })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: ['AA154', null] })).toBeNull()
    expect(validateDoctorLine({ ...line(), codes: ['AA154', , 'BB200'] })).toBeNull() // 빈 자리(성긴 배열)
  })

  it('AC-9904.3: 코드는 대문자로 바꾸고, 겹친 코드(대소문자만 다른 것 포함)는 처음 자리에 한 번만 둔다', () => {
    expect(validateDoctorLine({ ...line(), codes: ['aa154', 'BB200', 'AA154', 'Aa154', 'bb200', 'cc300'] })?.codes).toEqual(['AA154', 'BB200', 'CC300'])
    expect(validateDoctorLine({ ...line(), codes: ['mm010'] })?.codes).toEqual(['MM010'])
  })

  it('AC-9904.3: 받은 코드가 31개면 겹쳐서 30개 아래로 줄어도 거부한다(받은 목록 1~30개)', () => {
    expect(validateDoctorLine({ ...line(), codes: [...codesOf(30), 'RX0'] })).toBeNull()
  })

  it('AC-9904.3: 대문자로 바꾸어 100자를 넘는 코드는 거부한다', () => {
    expect(validateDoctorLine({ ...line(), codes: ['ß'.repeat(60)] })).toBeNull()
  })

  it('AC-9904.3: 다른 열쇠가 더 있거나 열쇠가 모자라면 거부한다', () => {
    expect(validateDoctorLine({ ...line(), hospital_id: 'fake-hospital' })).toBeNull()
    expect(validateDoctorLine({ ...line(), id: '20000000-0000-4000-8000-000000000001' })).toBeNull()
    expect(validateDoctorLine({ ...line(), line_order: 1 })).toBeNull()
    expect(validateDoctorLine({ kind: 'fresh', name: '주사' })).toBeNull()
    expect(validateDoctorLine({ kind: 'fresh', codes: ['AA154'] })).toBeNull()
    expect(validateDoctorLine({ name: '주사', codes: ['AA154'] })).toBeNull()
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['글자', 'AA154'],
    ['숫자', 154],
    ['배열', [line()]],
  ])('AC-9904.3: %s은(는) 거부한다', (_, value) => {
    expect(validateDoctorLine(value)).toBeNull()
  })
})

// ── 주사치료 현황 저장본(spec inj-save AC-8202.1) ──
// 원장님 이름·숫자·묶음 이름은 모두 지어낸 값이다. 2026-11-01은 일요일 → 11월 주차 1~7 · 8~14 · 15~21 · 22~28 · 29~30
const injCell = (n: number): InjCell => ({ days: n, fresh: 2 * n, freshInj: n, again: 3 * n, againInj: n, amount: 10_000 * n })

// 그 달 안을 일~토로 자른 주차(lib/analytics/injWeek와 같은 자름), to까지 불러옴
function injSpans(month: string, to: string): InjWeekSpan[] {
  const { from, to: last } = monthRange(month)
  const spans: InjWeekSpan[] = []
  for (let start = from; compareYmd(start, last) <= 0; ) {
    let end = start
    while (weekdayOf(end) !== 6 && compareYmd(end, last) < 0) end = addDays(end, 1)
    spans.push({ from: start, to: end, loaded: compareYmd(start, to) <= 0 })
    start = addDays(end, 1)
  }
  return spans
}

function injMonth(month: string, to = monthRange(month).to, names = ['가원장', '나원장']): InjWeekMonth {
  const weeks = injSpans(month, to)
  const loaded = weeks.filter((week) => week.loaded).length
  const doctors = names.map((name) => ({ name, weeks: weeks.map((week) => (week.loaded ? injCell(1) : null)), total: injCell(loaded) }))
  return { month, from: `${month}-01`, to, last: monthRange(month).to, weeks, doctors, total: injCell(loaded) }
}

// 정상 저장본: 11월은 20일까지(덜 불러온 달), 앞 달 10월은 다 불러옴. 시험마다 새로 만든다
function injBody(): InjWeekSaveBody {
  return {
    v: 1,
    group: '신경주사',
    month: injMonth('2026-11', '2026-11-20'),
    previous: injMonth('2026-10'),
    fates: [
      { name: '가원장', cohort: 5, same: 3, other: 1, none: 1, waiting: 2 },
      { name: '나원장', cohort: 0, same: 0, other: 0, none: 0, waiting: 1 },
    ],
    fees: [{ name: '가원장', inj: { n: 4, amount: 120_000 }, plain: { n: 6, amount: 90_000 } }],
  }
}

type Loose = Record<string, unknown>
const omitKey = (value: object, key: string): Loose => Object.fromEntries(Object.entries(value).filter(([own]) => own !== key))
const atMonth = (b: InjWeekSaveBody, over: Loose): Loose => ({ ...b, month: { ...b.month, ...over } })
const atDoctor = (b: InjWeekSaveBody, over: Loose): Loose => atMonth(b, { doctors: [{ ...b.month.doctors[0]!, ...over }, ...b.month.doctors.slice(1)] })
const atCell = (b: InjWeekSaveBody, over: Loose): Loose => {
  const [first, ...rest] = b.month.doctors[0]!.weeks
  return atDoctor(b, { weeks: [{ ...first!, ...over }, ...rest] })
}
// 주차를 바꾸면 원장님 줄 칸도 그 주차에 맞춘다(불러온 주차만 칸) — 주차 규칙 하나만 어긋나게
const atWeeks = (b: InjWeekSaveBody, weeks: Loose[]): Loose =>
  atMonth(b, { weeks, doctors: b.month.doctors.map((doctor) => ({ ...doctor, weeks: weeks.map((week) => (week.loaded === true ? injCell(1) : null)) })) })
// 원장님 이름만 보려고 fates·fees를 비운 몸(이름을 바꾸어도 fates·fees 이름 규칙에 걸리지 않게)
const bare = (b: InjWeekSaveBody): InjWeekSaveBody => ({ ...b, fates: [], fees: null })
const extraWeek = { from: '2026-11-30', to: '2026-11-30', loaded: false }

describe('AC-8202.1 validateInjWeekSave: 맞는 저장본은 새 객체로 그대로 돌려준다', () => {
  it('AC-8202.1: 정해진 열쇠만 담은 새 객체다(안쪽 객체도 새것)', () => {
    const body = injBody()
    const out = validateInjWeekSave(body)
    expect(out).toEqual(body)
    expect(out).not.toBe(body)
    expect(out!.month).not.toBe(body.month)
    expect(out!.month.doctors[0]).not.toBe(body.month.doctors[0])
    expect(out!.month.doctors[0]!.weeks[0]).not.toBe(body.month.doctors[0]!.weeks[0])
    expect(out!.previous).not.toBe(body.previous)
    expect(out!.fates[0]).not.toBe(body.fates[0])
    expect(out!.fees![0]!.inj).not.toBe(body.fees![0]!.inj)
  })

  it('AC-8202.1: 같은 이름 원장님 줄이 둘 이상이어도 된다(진료의 코드마다 한 줄, inj-week AC-8403.3)', () => {
    const body = { ...injBody(), month: injMonth('2026-11', '2026-11-20', ['가원장', '가원장', '나원장']) }
    expect(validateInjWeekSave(body)).toEqual(body)
  })

  it('AC-8202.1: 앞 달 없음·fees null·fates 빈 목록·원장님 0줄·주차 4개(2026-02)와 6개(2026-08) 달도 된다', () => {
    const four = { v: 1, group: '주사', month: injMonth('2026-02', '2026-02-28', []), previous: null, fates: [], fees: null }
    expect(four.month.weeks).toHaveLength(4)
    expect(validateInjWeekSave(four)).toEqual(four)
    const six = { v: 1, group: '주사', month: injMonth('2026-08', '2026-08-31', ['가원장']), previous: injMonth('2026-07', '2026-07-31', ['다원장']), fates: [], fees: [] }
    expect(six.month.weeks).toHaveLength(6)
    expect(validateInjWeekSave(six)).toEqual(six)
  })

  it('AC-8202.1: fates·fees가 그 달 원장님 일부만 있어도 된다', () => {
    const body = { ...injBody(), fates: [{ name: '나원장', cohort: 1, same: 0, other: 0, none: 1, waiting: 0 }] }
    expect(validateInjWeekSave(body)).toEqual(body)
  })

  it('AC-8202.1: 그 달 1일만 불러온 달(to = from)·말일까지 불러온 달 모두 된다', () => {
    const first = { ...injBody(), month: injMonth('2026-11', '2026-11-01') }
    expect(validateInjWeekSave(first)).toEqual(first)
    const full = { ...injBody(), month: injMonth('2026-11', '2026-11-30') }
    expect(validateInjWeekSave(full)).toEqual(full)
  })

  it('AC-8202.1: 금액은 음수(환불)여도 안전한 정수면 된다 · 묶음 이름 30자 · 원장님 이름 100자 · 원장님 100줄', () => {
    const b = injBody()
    const negative = atCell(b, { amount: -5_000 })
    expect(validateInjWeekSave(negative)).toEqual(negative)
    const fees = { ...b, fees: [{ name: '가원장', inj: { n: 1, amount: -3_000 }, plain: { n: 0, amount: 0 } }] }
    expect(validateInjWeekSave(fees)).toEqual(fees)
    const longGroup = { ...b, group: long(30) }
    expect(validateInjWeekSave(longGroup)).toEqual(longGroup)
    const longName = atDoctor(b, { name: long(100) })
    expect(validateInjWeekSave({ ...longName, fates: [], fees: null })).not.toBeNull()
    const hundred = { ...b, month: injMonth('2026-11', '2026-11-20', ['가원장', '나원장', ...Array.from({ length: 98 }, (_, i) => `원장${i}`)]) }
    expect(validateInjWeekSave(hundred)).toEqual(hundred)
  })

  it('AC-8202.1: 통계 Worker 셈(injWeekMonth·injWeekMore)이 만든 장에 v·group을 붙이면 통과한다', () => {
    const range = { from: '2026-10-01', to: '2026-11-20' }
    const doctors = new Map<string, string | null>([
      ['DA', '가원장'],
      ['DB', null],
      ['DD', '가원장'],
    ])
    const group = { id: 't0123456789abcdef', codes: ['INJ1'] }
    const visits = [
      { p: 1, d: '2026-11-03', doc: 'DA' },
      { p: 2, d: '2026-11-03', doc: 'DB' },
      { p: 1, d: '2026-11-10', doc: 'DD' },
      { p: 3, d: '2026-10-05', doc: 'DA' },
    ]
    const rows = [
      { patient: 1, date: '2026-11-03', rxCode: 'INJ1' },
      { patient: 2, date: '2026-11-03', rxCode: 'MAN1' },
      { patient: 3, date: '2026-10-05', rxCode: 'INJ1' },
    ]
    const days = [
      { patient: 1, date: '2026-11-03', firstVisit: true },
      { patient: 2, date: '2026-11-03', firstVisit: false },
      { patient: 3, date: '2026-10-05', firstVisit: true },
    ]
    const doctorDays = [
      { d: '2026-11-03', doc: 'DA', amount: 30_000 },
      { d: '2026-11-10', doc: 'DD', amount: -5_000 },
    ]
    const same = { range, rows, visits, days, doctors, group }
    const month = injWeekMonth({ ...same, month: '2026-11', doctorDays })
    const previous = injWeekMonth({ ...same, month: '2026-10', doctorDays })
    const more = injWeekMore({ ...same, month: '2026-11', pays: [{ p: 1, d: '2026-11-03', amount: 30_000 }], order: month.doctors.map((d) => d.name) })
    const body = { v: 1, group: '신경주사', month, previous, ...more }
    expect(month.doctors.filter((d) => d.name === '가원장')).toHaveLength(2)
    expect(validateInjWeekSave(body)).toEqual(body)
  })
})

describe('AC-8202.1 validateInjWeekSave: 하나라도 어긋나면 null', () => {
  const breakers: [string, (b: InjWeekSaveBody) => unknown][] = [
    // 몸
    ['다른 열쇠가 더 있음', (b) => ({ ...b, hospital_id: 'fake-hospital' })],
    ['fees 열쇠가 없음', (b) => omitKey(b, 'fees')],
    ['group 열쇠가 없음', (b) => omitKey(b, 'group')],
    ['v가 2', (b) => ({ ...b, v: 2 })],
    ["v가 글자 '1'", (b) => ({ ...b, v: '1' })],
    ['묶음 이름이 빈 글자', (b) => ({ ...b, group: '' })],
    ['묶음 이름이 31자', (b) => ({ ...b, group: long(31) })],
    ['묶음 이름에 줄바꿈', (b) => ({ ...b, group: '신경\n주사' })],
    ['묶음 이름에 제어 문자', (b) => ({ ...b, group: '신경\u0007주사' })],
    ['묶음 이름이 전화 모양', (b) => ({ ...b, group: '주사 010-1234-5678' })],
    ['묶음 이름이 주민번호 모양', (b) => ({ ...b, group: idLike() })],
    ['묶음 이름이 메일 모양', (b) => ({ ...b, group: 'a@b.kr' })],
    ['묶음 이름이 숫자', (b) => ({ ...b, group: 1 })],
    // 장(그 달)
    ['그 달이 객체가 아님', (b) => ({ ...b, month: null })],
    ['그 달 열쇠가 더 있음', (b) => atMonth(b, { partial: true })],
    ['그 달 열쇠가 모자람', (b) => ({ ...b, month: omitKey(b.month, 'total') })],
    ['달 모양이 아님', (b) => atMonth(b, { month: '2026-13' })],
    ['from이 1일이 아님', (b) => atMonth(b, { from: '2026-11-02' })],
    ['to가 앞 달', (b) => atMonth(b, { to: '2026-10-31' })],
    ['to가 말일 뒤', (b) => atMonth(b, { to: '2026-12-01' })],
    ['to가 없는 날', (b) => atMonth(b, { to: '2026-11-31' })],
    ['last가 말일이 아님', (b) => atMonth(b, { last: '2026-11-29' })],
    ['주차 3개', (b) => atWeeks(b, b.month.weeks.slice(0, 3))],
    ['주차 7개', (b) => atWeeks(b, [...b.month.weeks, extraWeek, extraWeek])],
    ['주차 날짜가 그 달 밖', (b) => atWeeks(b, [...b.month.weeks.slice(0, 4), { from: '2026-11-29', to: '2026-12-01', loaded: true }])],
    ['주차 from이 to 뒤', (b) => atWeeks(b, [{ from: '2026-11-07', to: '2026-11-01', loaded: true }, ...b.month.weeks.slice(1)])],
    ['주차 loaded가 참거짓이 아님', (b) => atWeeks(b, [{ ...b.month.weeks[0]!, loaded: 'yes' }, ...b.month.weeks.slice(1)])],
    ['주차 열쇠가 더 있음', (b) => atWeeks(b, [{ ...b.month.weeks[0]!, no: 1 }, ...b.month.weeks.slice(1)])],
    ['주차가 배열이 아님', (b) => atMonth(b, { weeks: {} })],
    // 원장님 줄
    ['원장님 101줄', (b) => ({ ...b, month: injMonth('2026-11', '2026-11-20', ['가원장', '나원장', ...Array.from({ length: 99 }, (_, i) => `원장${i}`)]) })],
    ['원장님 이름이 빈 글자', (b) => atDoctor(bare(b), { name: '' })],
    ['원장님 이름이 101자', (b) => atDoctor(bare(b), { name: long(101) })],
    ['원장님 이름이 전화 모양', (b) => atDoctor(bare(b), { name: '010-1234-5678' })],
    ['원장님 이름이 주민번호 모양', (b) => atDoctor(bare(b), { name: idLike() })],
    ['원장님 이름이 숫자', (b) => atDoctor(bare(b), { name: 7 })],
    ['주차 칸 수가 주차 수와 다름', (b) => atDoctor(b, { weeks: b.month.doctors[0]!.weeks.slice(0, 4) })],
    ['불러오지 않은 주차에 칸이 있음', (b) => atDoctor(b, { weeks: b.month.doctors[0]!.weeks.map(() => injCell(1)) })],
    ['원장님 줄 열쇠가 더 있음', (b) => atDoctor(b, { code: 'DA' })],
    ['원장님 합 칸이 없음', (b) => atDoctor(b, { total: null })],
    ['원장님 줄이 배열이 아님', (b) => atMonth(b, { doctors: null })],
    // 칸
    ['진료일수 32', (b) => atCell(b, { days: 32 })],
    ['신환 -1', (b) => atCell(b, { fresh: -1, freshInj: 0 })],
    ['재진 1.5', (b) => atCell(b, { again: 1.5 })],
    ['신환 주사 > 신환', (b) => atCell(b, { fresh: 1, freshInj: 2 })],
    ['재진 주사 > 재진', (b) => atCell(b, { again: 1, againInj: 2 })],
    ['금액 1.5', (b) => atCell(b, { amount: 1.5 })],
    ['금액이 안전한 정수를 넘음', (b) => atCell(b, { amount: Number.MAX_SAFE_INTEGER + 1 })],
    ["금액 글자 '1000'", (b) => atCell(b, { amount: '1000' })],
    ['칸 열쇠가 더 있음', (b) => atCell(b, { patient: 1 })],
    ['칸 열쇠가 모자람', (b) => atDoctor(b, { total: omitKey(b.month.doctors[0]!.total, 'amount') })],
    ['병원 합 칸이 틀림', (b) => atMonth(b, { total: { ...b.month.total, freshInj: b.month.total.fresh + 1 } })],
    // 앞 달
    ['앞 달이 앞 달이 아님', (b) => ({ ...b, previous: injMonth('2026-09') })],
    ['앞 달이 그 달과 같음', (b) => ({ ...b, previous: injMonth('2026-11') })],
    ['앞 달이 말일까지가 아님', (b) => ({ ...b, previous: injMonth('2026-10', '2026-10-20') })],
    ['앞 달 안이 틀림', (b) => ({ ...b, previous: { ...injMonth('2026-10'), from: '2026-10-02' } })],
    ['앞 달 열쇠가 없음', (b) => omitKey(b, 'previous')],
    // 신환 행방
    ['fates가 배열이 아님', (b) => ({ ...b, fates: null })],
    ['fates 이름이 겹침', (b) => ({ ...b, fates: [b.fates[0]!, b.fates[0]!] })],
    ['fates 이름이 그 달 원장님에 없음', (b) => ({ ...b, fates: [{ ...b.fates[0]!, name: '다원장' }] })],
    [
      'fates 이름이 앞 달 원장님에만 있음',
      (b) => ({ ...b, previous: injMonth('2026-10', '2026-10-31', ['다원장']), fates: [{ ...b.fates[0]!, name: '다원장' }] }),
    ],
    ['cohort ≠ same + other + none', (b) => ({ ...b, fates: [{ ...b.fates[0]!, cohort: 6 }] })],
    ['waiting -1', (b) => ({ ...b, fates: [{ ...b.fates[0]!, waiting: -1 }] })],
    ['same 1.5', (b) => ({ ...b, fates: [{ ...b.fates[0]!, same: 1.5, cohort: 3.5 }] })],
    ['fates 열쇠가 더 있음', (b) => ({ ...b, fates: [{ ...b.fates[0]!, patient: 1 }] })],
    ['fates 열쇠가 모자람', (b) => ({ ...b, fates: [omitKey(b.fates[0]!, 'waiting')] })],
    // 주사한 날 진료비
    ['fees가 객체', (b) => ({ ...b, fees: {} })],
    ['fees 이름이 겹침', (b) => ({ ...b, fees: [b.fees![0]!, b.fees![0]!] })],
    ['fees 이름이 그 달 원장님에 없음', (b) => ({ ...b, fees: [{ ...b.fees![0]!, name: '다원장' }] })],
    ['fees n -1', (b) => ({ ...b, fees: [{ ...b.fees![0]!, inj: { n: -1, amount: 0 } }] })],
    ['fees 금액 1.5', (b) => ({ ...b, fees: [{ ...b.fees![0]!, plain: { n: 1, amount: 1.5 } }] })],
    ['fees inj 열쇠가 모자람', (b) => ({ ...b, fees: [{ ...b.fees![0]!, inj: { n: 1 } }] })],
    ['fees inj가 null', (b) => ({ ...b, fees: [{ ...b.fees![0]!, inj: null }] })],
    ['fees 열쇠가 더 있음', (b) => ({ ...b, fees: [{ ...b.fees![0]!, patient: 1 }] })],
    // 값
    ['null', () => null],
    ['undefined', () => undefined],
    ['글자', () => '{"v":1}'],
    ['배열', (b) => [b]],
  ]

  it.each(breakers)('AC-8202.1: %s이면 null', (_, breakOf) => {
    expect(validateInjWeekSave(injBody())).not.toBeNull() // 고치기 전 몸은 통과한다
    expect(validateInjWeekSave(breakOf(injBody()))).toBeNull()
  })

  it('AC-8202.1: 다음 달이 네 자리 해를 넘는 달(9999-12)도 던지지 않는다', () => {
    const weeks = [
      ['01', '07'],
      ['08', '14'],
      ['15', '21'],
      ['22', '28'],
      ['29', '31'],
    ].map(([from, to]) => ({ from: `9999-12-${from}`, to: `9999-12-${to}`, loaded: true }))
    const month = { month: '9999-12', from: '9999-12-01', to: '9999-12-31', last: '9999-12-31', weeks, doctors: [], total: injCell(1) }
    expect(() => validateInjWeekSave({ v: 1, group: '주사', month, previous: null, fates: [], fees: null })).not.toThrow()
  })
})

// ── 통계 카드 저장본 board 칸 · ytd 열쇠(spec stats-board AC-10007.1·AC-10007.2·AC-10024.1) ──
// board 몸 = { v: 1, totals: BoardTotals }. 탭 합계 모양은 lib/payload/board(validateBoardTotals)가 본다 — 여기서는 그 검사를 부르는지와
// 몸 열쇠 · 기간 열쇠와 칸 짝 · ytd 기간 · 크기 한도(1,048,576바이트)를 본다. 탭이 모두 null인 합계(그 탭을 세지 못함)는 늘 지난다.
// 날짜·숫자는 지어낸 값이다. 차트번호 모양 글은 소스에 통째로 쓰지 않고 이어 만든다
describe('AC-10007.1·AC-10007.2 validateSnapshotRow — board 칸 · ytd 열쇠', () => {
  const SIG = 's0123456789abcdef'
  const Q30 = { from: '2026-11-03', to: '2026-12-02', prevFrom: '2026-10-04', prevTo: '2026-11-02' }
  const M11 = { from: '2026-11-01', to: '2026-11-30', prevFrom: '2026-10-01', prevTo: '2026-10-31' }
  const YTD = { from: '2026-01-01', to: '2026-11-30', prevFrom: '2025-01-01', prevTo: '2025-11-30' }
  const ALL = { from: '2025-01-01', to: '2026-11-30', prevFrom: null, prevTo: null }
  const chartLike = () => ['9', '00001'].join('')
  const noTabs = (): BoardTotals => ({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })
  const mix0 = () => ({ total: { people: 0, visits: 0 }, compared: false, age: [], insurance: [], city: [], town: [] })
  const bitBody = () => ({
    v: 1,
    mix: { all: mix0(), new: mix0() },
    hours: { hours: [], rows: [], unknown: 0, peak: null },
    doctors: { kind: 'single' },
    sunap: null,
    sunapDoctors: null,
    period: null,
    checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  })
  const bodyOf = (part: string): unknown => (part === 'bit' ? bitBody() : part === 'split' ? { v: 1, split: null } : { v: 1, totals: noTabs() })
  const row = (key: string, part: string, span: object, asOf: string, body: unknown = bodyOf(part)) => ({ key, part, asOf, span: { ...span }, sig: SIG, body })
  const boardRow = (body: unknown = { v: 1, totals: noTabs() }) => row('q30d', 'board', Q30, '2026-12-02', body)
  const withTotals = (over: Record<string, unknown>) => boardRow({ v: 1, totals: { ...noTabs(), ...over } })

  it('AC-10007.1: board 칸은 q7d·q30d·q90d·q12m·m01~m12·ytd 열쇠와 짝이고, 몸 { v: 1, totals }는 같은 값의 새 객체로 지난다', () => {
    for (const key of ['q7d', 'q30d', 'q90d', 'q12m']) {
      const value = row(key, 'board', Q30, '2026-12-02')
      const checked = validateSnapshotRow(value)
      expect(checked).toEqual(value)
      expect(checked).not.toBe(value)
      expect(checked!.body).not.toBe(value.body)
      expect((checked!.body as { totals: BoardTotals }).totals).not.toBe((value.body as { totals: BoardTotals }).totals)
    }
    expect(validateSnapshotRow(row('m11', 'board', M11, '2026-11-30'))).not.toBeNull()
    expect(validateSnapshotRow(row('ytd', 'board', YTD, '2026-11-30'))).not.toBeNull()
  })

  it('AC-10007.1: all 열쇠의 board 줄은 짝이 아니라 null이다(board는 기간 열쇠에만)', () => {
    expect(validateSnapshotRow(row('all', 'board', ALL, '2026-11-30'))).toBeNull()
  })

  it('AC-10007.1: ytd 열쇠는 bit·split·board 칸에 쓰고 wide·report와는 짝이 아니다', () => {
    for (const part of ['bit', 'split', 'board']) expect(validateSnapshotRow(row('ytd', part, YTD, '2026-11-30'))).not.toBeNull()
    expect(validateSnapshotRow(row('ytd', 'wide', { ...YTD, prevFrom: null, prevTo: null }, '2026-11-30', { v: 1, dropoff: null, values: null }))).toBeNull()
    expect(validateSnapshotRow(row('ytd', 'wide', YTD, '2026-11-30', { v: 1, dropoff: null, values: null }))).toBeNull()
  })

  it.each([
    ['1월 1일이 아닌 날부터', { ...YTD, from: '2026-01-02' }, '2026-11-30'],
    ['해를 넘어 끝남', { ...YTD, to: '2027-01-03' }, '2027-01-03'],
    ['견줄 기간이 없음', { ...YTD, prevFrom: null, prevTo: null }, '2026-11-30'],
  ])('AC-10007.1: ytd 기간이 %s이면 null', (_name, span, asOf) => {
    expect(validateSnapshotRow(row('ytd', 'board', span, asOf))).toBeNull()
    expect(validateSnapshotRow(row('ytd', 'split', span, asOf))).toBeNull()
  })

  it('AC-10007.2: board 몸 검사는 totals를 validateBoardTotals(lib/payload/board)에 넘기고, 그 검사가 null이면 줄을 버린다', () => {
    vi.mocked(validateBoardTotals).mockClear()
    const value = boardRow()
    expect(validateSnapshotRow(value)).not.toBeNull()
    expect(validateBoardTotals).toHaveBeenCalledWith(noTabs())
    vi.mocked(validateBoardTotals).mockReturnValueOnce(null)
    expect(validateSnapshotRow(boardRow())).toBeNull()
  })

  it.each<[string, () => unknown]>([
    ['몸 열쇠가 하나 더(rows)', () => boardRow({ v: 1, totals: noTabs(), rows: [] })],
    ['몸 v = 2', () => boardRow({ v: 2, totals: noTabs() })],
    ['몸에 totals가 없음', () => boardRow({ v: 1 })],
    ['몸이 배열', () => boardRow([noTabs()])],
    ['totals가 null', () => boardRow({ v: 1, totals: null })],
    ['totals에 정해 둔 열쇠 밖의 칸(charts)', () => withTotals({ charts: null })],
    ['totals v = 2', () => withTotals({ v: 2 })],
    ['탭 칸이 빠짐', () => boardRow({ v: 1, totals: { v: 1, summary: null } })],
    ['차트번호 모양 글(숫자 5자리 이상) 값', () => withTotals({ summary: { top: chartLike() } })],
    ['차트번호 모양 글 열쇠', () => withTotals({ summary: { [chartLike()]: 1 } })],
    ["'YYYY-MM-DD' 날짜 줄 목록", () => withTotals({ retention: { days: ['2026-11-03', '2026-11-04'] } })],
    ['NaN 숫자', () => withTotals({ ops: { n: Number.NaN } })],
  ])('AC-10007.2·AC-10024.1: board 몸에 %s이면 줄을 버린다(null)', (_name, make) => {
    expect(validateSnapshotRow(make())).toBeNull()
  })

  it('AC-10007.1: board 몸 크기 한도는 1,048,576바이트다(N바이트는 지나고 N + 1바이트는 걸린다)', () => {
    expect(SNAPSHOT_BOARD_BYTES).toBe(1_048_576)
    expect(SNAPSHOT_PART_BYTES.board).toBe(SNAPSHOT_BOARD_BYTES)
    // 탭 모양 검사는 lib/payload/board 몫이라 여기서는 그 검사를 지난 것으로 두고 크기만 본다
    const padded = (n: number) => ({ v: 1, totals: { ...noTabs(), summary: { pad: 'x'.repeat(n) } } })
    const base = jsonbBytes(padded(0))
    const exact = padded(SNAPSHOT_BOARD_BYTES - base)
    expect(jsonbBytes(exact)).toBe(SNAPSHOT_BOARD_BYTES)
    vi.mocked(validateBoardTotals).mockImplementationOnce((value) => value as BoardTotals)
    expect(validateSnapshotRow(boardRow(exact))).not.toBeNull()
    vi.mocked(validateBoardTotals).mockImplementationOnce((value) => value as BoardTotals)
    expect(validateSnapshotRow(boardRow(padded(SNAPSHOT_BOARD_BYTES - base + 1)))).toBeNull()
  })
})

// ── 통계 '환자가 머문 시간' 고른 처방 코드(new-stay REQ-10904) ──────────────────
// 처방 코드는 모두 지어낸 것이다
describe('AC-10904.4 validateStayCode', () => {
  it('AC-10904.4: 앞뒤 빈칸을 없애고 대문자로 바꾼 글자를 돌려준다', () => {
    expect(validateStayCode('AA154')).toBe('AA154')
    expect(validateStayCode('  pt101 ')).toBe('PT101')
    expect(validateStayCode('\tmm010\n')).toBe('MM010')
    expect(validateStayCode('Pt 101')).toBe('PT 101')
  })

  it('AC-10904.4: 1~40자를 받는다(표 char_length처럼 글자 수로 센다)', () => {
    expect(validateStayCode('A')).toBe('A')
    expect(validateStayCode('X'.repeat(40))).toBe('X'.repeat(40))
    expect(validateStayCode(long(40))).toBe(long(40))
    expect(validateStayCode('😀'.repeat(40))).toBe('😀'.repeat(40))
    expect(validateStayCode('X'.repeat(41))).toBeNull()
    expect(validateStayCode(long(41))).toBeNull()
    expect(validateStayCode('😀'.repeat(41))).toBeNull()
    expect(validateStayCode(`  ${'X'.repeat(40)}  `)).toBe('X'.repeat(40))
  })

  it('AC-10904.4: 빈 글자·빈칸뿐인 글자는 거부한다', () => {
    expect(validateStayCode('')).toBeNull()
    expect(validateStayCode('   ')).toBeNull()
    expect(validateStayCode('\n\t')).toBeNull()
  })

  it('AC-10904.4: 대문자로 바꾸어 40자를 넘는 코드는 거부한다', () => {
    expect(validateStayCode('ß'.repeat(20))).toBe('SS'.repeat(20))
    expect(validateStayCode('ß'.repeat(21))).toBeNull()
  })

  it.each([
    ['탭', '\t'],
    ['줄바꿈', '\n'],
    ['캐리지 리턴', '\r'],
    ['NUL', '\u0000'],
    ['단위 구분', '\u001f'],
    ['DEL', '\u007f'],
    ['C1 제어', '\u0085'],
    ['줄 나눔', ' '],
    ['문단 나눔', ' '],
  ])('AC-10904.4: 코드 가운데에 제어 문자(%s)가 있으면 거부한다', (_, char) => {
    expect(validateStayCode(`AA${char}154`)).toBeNull()
  })

  it.each([
    ['전화(붙임표)', '010-1234-5678'],
    ['전화(붙여 씀)', '01012345678'],
    ['지역 전화', '02-123-4567'],
    ['주민번호', idLike()],
    ['메일', 'fake@example.com'],
  ])('AC-10904.4: %s 모양이면 거부한다', (_, text) => {
    expect(validateStayCode(text)).toBeNull()
    expect(validateStayCode(` ${text} `)).toBeNull()
  })

  it('AC-10904.4: 13자리 의약품 표준코드·9자리 EDI 코드는 받는다(붙여 쓴 13자리는 보지 않는다)', () => {
    expect(validateStayCode(joinedIdLike())).toBe(joinedIdLike())
    expect(validateStayCode(['880612', '1012345'].join(''))).toBe(['880612', '1012345'].join(''))
    expect(validateStayCode('643503420')).toBe('643503420')
  })

  it.each([
    ['숫자', 154],
    ['null', null],
    ['undefined', undefined],
    ['배열', ['AA154']],
    ['객체', { code: 'AA154' }],
  ])('AC-10904.4: 글자가 아니면(%s) 거부한다', (_, value) => {
    expect(validateStayCode(value)).toBeNull()
  })
})
