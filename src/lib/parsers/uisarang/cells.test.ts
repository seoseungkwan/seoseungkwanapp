import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Cell } from '@/types/parse'
import type { FileKey, UisDayKind, UisMergeRead, Ymd } from '@/types/uisMerge'
import { dayOf, findRoles, squash } from './cells'

// 합치기 모드 칸 읽기 도움(specs/uis-merge design.md §2-2, TASK-1): 날 글자 → YYYY-MM-DD(dayOf) · 역할 → 칸 번호(findRoles)

describe('AC-11103.2 날 칸 글자 → YYYY-MM-DD (dayOf)', () => {
  it.each<[string, Cell]>([
    ['YYYY-MM-DD', '2026-11-03'],
    ['YYYYMMDD', '20261103'],
    ['YYYY.MM.DD', '2026.11.03'],
    ['YYYY/MM/DD', '2026/11/03'],
    ['앞뒤 빈칸', '  2026-11-03 '],
    ['한 자리 달·날', '2026.11.3'],
    ['뒤에 시각', '2026-11-03 09:30'],
    ['엑셀 날짜 숫자', 46329],
    ['엑셀 날짜 숫자 + 시각 소수', 46329.75],
    ['엑셀 날짜 숫자 글자', '46329'],
    ['숫자 칸에 든 YYYYMMDD', 20261103],
  ])('AC-11103.2: %s → 2026-11-03', (_, cell) => {
    expect(dayOf(cell)).toBe('2026-11-03')
  })

  it('AC-11103.2: 윤날은 받고 없는 날은 null이다(달을 짐작하지 않음)', () => {
    expect(dayOf('2024-02-29')).toBe('2024-02-29')
    expect(dayOf(45351)).toBe('2024-02-29')
    expect(dayOf('2026-02-30')).toBeNull()
    expect(dayOf('20260230')).toBeNull()
    expect(dayOf(20260230)).toBeNull()
    expect(dayOf('2026-13-01')).toBeNull()
  })

  it.each<[string, Cell | undefined]>([
    ['빈 칸', null],
    ['칸 없음', undefined],
    ['빈 글자', '   '],
    ['합계 줄', '합계'],
    ['차트번호 같은 숫자', 12345],
    ['날짜 범위 밖 엑셀 숫자', 100],
    ['시간대가 붙은 시각', '2026-11-03T09:30:00+09:00'],
    ['두 자리 해', '26-11-03'],
    ['소수 YYYYMMDD', 20261103.5],
  ])('AC-11103.2: %s는 날로 읽지 않는다(null)', (_, cell) => {
    expect(dayOf(cell)).toBeNull()
  })

  it('AC-11103.2: 돌려주는 것은 YYYY-MM-DD 글자 또는 null이다', () => {
    expectTypeOf(dayOf).returns.toEqualTypeOf<Ymd | null>()
  })
})

// 처방 기록 역할(design.md §2-2 표)
const RXLOG_ROLES = {
  chart: ['차트번호', '차트'],
  code: ['사용자코드', '처방코드', '코드'],
  day: ['내원일', '진료일', '처방일', '처방일자', '일자'],
  name: ['처방명', '처방명칭', '명칭'],
  doctor: ['진료의', '주치의', '진료의사'],
  first: ['초/재진', '초재진', '초재진구분'],
  room: ['진료실'],
  patient: ['수진자명', '성명', '환자명'],
} as const

describe('AC-11103.4 역할 → 칸 번호 (findRoles)', () => {
  it('AC-11103.4: 역할마다 후보 이름 하나가 머리 줄에 있으면 그 칸 번호, 없으면 null이다', () => {
    const header: Cell[] = ['순번', '차트번호', '수진자명', '내원일', '사용자코드', '처방명', '수량']
    expect(findRoles(header, RXLOG_ROLES)).toStrictEqual({
      chart: 1,
      code: 4,
      day: 3,
      name: 5,
      doctor: null,
      first: null,
      room: null,
      patient: 2,
    })
  })

  it('AC-11103.4: 칸 이름은 빈칸을 뺀 글자(squash)로 견준다 — 머리 줄 쪽도 후보 쪽도', () => {
    const header: Cell[] = [' 차트 번호 ', '처방 일자', '사 용 자 코 드', '초 / 재진']
    const roles = findRoles(header, { chart: ['차트번호'], day: ['처방일자'], code: ['사용자 코드'], first: ['초/재진'] })
    expect(roles).toStrictEqual({ chart: 0, day: 1, code: 2, first: 3 })
  })

  it('AC-11103.4: 한 역할에 후보 둘이 함께 있으면(한 역할 두 칸) twice다', () => {
    const header: Cell[] = ['차트번호', '차트', '내원일', '처방일자', '사용자코드']
    const roles = findRoles(header, RXLOG_ROLES)
    expect(roles.chart).toBe('twice')
    expect(roles.day).toBe('twice')
    expect(roles.code).toBe(4)
  })

  it('AC-11103.4: 같은 후보 이름이 두 칸이어도 twice다', () => {
    expect(findRoles(['차트번호', '코드', '코드'], { chart: ['차트번호'], code: ['코드'] })).toStrictEqual({ chart: 0, code: 'twice' })
    expect(findRoles(['내원일', null, ' 내원 일 '], { day: ['내원일'] })).toStrictEqual({ day: 'twice' })
  })

  it('AC-11103.4: 후보는 칸 이름 전체가 같아야 맞는다 — 코드는 사용자코드·청구코드 안 글자로 맞지 않는다', () => {
    expect(findRoles(['사용자코드', '청구코드', '처방명칭'], { code: ['코드'], name: ['명칭'] })).toStrictEqual({ code: null, name: null })
  })

  it('AC-11103.4: 빈 칸·없는 칸은 어느 역할에도 맞지 않고, 숫자 칸은 글자로 견준다(findHeader와 같음)', () => {
    const header: Cell[] = [null, 2026, '', '차트번호']
    expect(findRoles(header, { chart: ['차트번호'], none: ['2026'] })).toStrictEqual({ chart: 3, none: 1 })
    expect(findRoles([], { chart: ['차트번호'] })).toStrictEqual({ chart: null })
  })

  it('AC-11103.4: 이미 squash한 머리 줄(HeaderHit.header)을 줘도 같은 답이다', () => {
    const raw: Cell[] = ['차 트 번 호', '내원 일', '사용자코드']
    expect(findRoles(raw.map(squash), RXLOG_ROLES)).toStrictEqual(findRoles(raw, RXLOG_ROLES))
  })

  it('AC-11103.4: 답의 열쇠는 역할 이름 그대로다(타입)', () => {
    const roles = findRoles(['차트번호'], { chart: ['차트번호'], day: ['내원일'] })
    expectTypeOf(roles).toEqualTypeOf<Record<'chart' | 'day', number | 'twice' | null>>()
  })
})

// tsc가 보는 모양 못박음(vitest는 타입을 돌리지 않는다): design.md §2-3 · tasks.md TASK-1 메모
describe('TASK-1 공통 모양 (types/uisMerge.ts)', () => {
  it('AC-11103.2: 종류 열쇠 일곱과 날 종류 넷 · 읽은 결과 종류', () => {
    expectTypeOf<FileKey>().toEqualTypeOf<'rxlog' | 'paid' | 'dayppl' | 'codes' | 'daysum' | 'rxqty' | 'paysum'>()
    expectTypeOf<UisDayKind>().toEqualTypeOf<'rxlog' | 'paid' | 'daysum' | 'paysum'>()
    expectTypeOf<UisMergeRead['kind']>().toEqualTypeOf<FileKey | 'hapbon'>()
  })
})
