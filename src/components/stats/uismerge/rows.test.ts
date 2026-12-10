import { describe, expect, it } from 'vitest'
import { uisCapsOf, type UisRowStatus } from '@/lib/analytics/uisCaps'
import type { FileKey, UisCoverage, UisMergeFileResult, UisMergeNotice } from '@/types/uisMerge'
import { UIS_SKIPPED_RSV, UIS_SKIPPED_SAME } from '@/components/uisarang/texts'
import { countsText, fileLabel, missingRows, resultRows, statusView, type UisMergeFile } from './rows'

// 넣을 파일 표 상태 글 · 결과 줄(종류 글 · 묶음 · 칩 · 아래 카드) · 아직 없는 파일(spec uis-merge design.md §6-1 · §6-2, AC-11101.6 · 7 · AC-11102.2~4 · 8 · AC-11107.2).
// 순수 셈만 시험한다(그림은 UisMergeBox.test.tsx). 오늘은 시안처럼 2026-12-10, 보는 기간은 11월 한 달

const TODAY = '2026-12-10'
const NOV = { from: '2026-11-01', to: '2026-11-30' }

const read = (result: UisMergeFileResult, name: string, failed = false): UisMergeFile => ({ name, result, failed })
const rxlog = (from: string, to: string): UisMergeFileResult => ({ status: 'read', kind: 'rxlog', covered: { from, to } })
const paid = (from: string, to = from): UisMergeFileResult => ({ status: 'read', kind: 'paid', covered: { from, to } })
const paysumDay = (day: string): UisMergeFileResult => ({ status: 'read', kind: 'paysum', span: { from: day, to: day, unit: 'day' } })

const emptyCoverage = (): UisCoverage => ({
  kinds: { rxlog: [], paid: [], daysum: [], paysum: [], dayppl: [] },
  rxPeriods: [],
  codes: 0,
  worked: [],
  range: null,
})

describe('AC-11101.6 · AC-11101.7 넣을 파일 표 상태 글', () => {
  const days = (n: number, m: number): UisRowStatus => ({ kind: 'days', tone: m === 0 ? 'none' : m === n ? 'ok' : 'part', n, m })

  it('AC-11101.6: m = n > 0 모두 있어요(초록) · m = 0 없어요(빈 점) · 그 밖 {n}일 가운데 {m}일 있어요(노랑)', () => {
    expect(statusView(days(25, 25))).toEqual({ tone: 'ok', text: '모두 있어요' })
    expect(statusView(days(25, 0))).toEqual({ tone: 'none', text: '없어요' })
    expect(statusView(days(25, 21))).toEqual({ tone: 'part', text: '25일 가운데 21일 있어요' })
    expect(statusView(days(0, 0))).toEqual({ tone: 'none', text: '없어요' })
  })

  it('AC-11101.6: 처방 목록 줄은 n개가 있으면 `있어요 · 처방 {n}개`, 없으면 `없어요`', () => {
    expect(statusView({ kind: 'codes', tone: 'ok', count: 412 })).toEqual({ tone: 'ok', text: '있어요 · 처방 412개' })
    expect(statusView({ kind: 'codes', tone: 'none', count: 0 })).toEqual({ tone: 'none', text: '없어요' })
  })

  it('AC-11101.7: 환자별 수납이 셀 날을 다 덮으면 매출 합계 줄은 `환자별 수납 합으로 채워요`(초록)', () => {
    expect(statusView({ kind: 'byPaid', tone: 'ok' })).toEqual({ tone: 'ok', text: '환자별 수납 합으로 채워요' })
  })

  it('AC-11101.2: 합친 자료가 없을 때 uisCapsOf 표 상태 일곱 줄은 모두 `없어요`', () => {
    const view = uisCapsOf({ coverage: emptyCoverage(), range: NOV, lastDay: '2026-12-09', periodName: '11월 한 달' })
    const keys: FileKey[] = ['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty', 'paysum']
    expect(keys.map((key) => statusView(view.rows[key]))).toEqual(keys.map(() => ({ tone: 'none', text: '없어요' })))
  })

  it('AC-11101.1: 줄 이름 글은 `{쉬운 이름} ({의사랑 표})`', () => {
    expect(fileLabel('rxlog')).toBe('처방 기록 (특정처방병명 기록)')
    expect(fileLabel('paysum')).toBe('매출 합계 (일일수입통계 위쪽 표)')
  })
})

describe('AC-11102.2 결과 줄 종류 글 · 칩', () => {
  it('AC-11102.2: 종류마다 글 — 시안 R(partial · hapbon) 줄 글과 같다', () => {
    const files = [
      read(rxlog('2026-11-01', '2026-11-30'), '특정처방병명기록_11월.xls'),
      read({ status: 'read', kind: 'codes', count: 412 }, '처방목록.xls'),
      read({ status: 'read', kind: 'dayppl', covered: NOV }, '내원일별_아래_11월.xls'),
      read({ status: 'read', kind: 'daysum', span: { ...NOV, unit: 'month' } }, '내원일별_위_11월.xls'),
      read({ status: 'hapbon', from: '2026-09-01', to: '2026-10-31' }, '의사랑합본_20260901-20261031.xlsx'),
      read({ status: 'hapbon', from: '2026-11-01', to: '2026-11-30' }, '의사랑합본_20261101-20261130.xlsx'),
    ]
    expect(resultRows(files, [], TODAY).map(({ name, kind, chip }) => ({ name, kind, chip }))).toEqual([
      { name: '특정처방병명기록_11월.xls', kind: '처방 기록 (특정처방병명 기록) · 11월 1일 ~ 11월 30일', chip: 'saved' },
      { name: '처방목록.xls', kind: '처방 목록 (기초자료 처방) · 412개', chip: 'saved' },
      { name: '내원일별_아래_11월.xls', kind: '환자 목록 (내원일별환자현황 아래쪽 표) · 11월 1일 ~ 11월 30일', chip: 'saved' },
      { name: '내원일별_위_11월.xls', kind: '날 합계 (내원일별환자현황 위쪽 표) · 11월 한 달', chip: 'saved' },
      { name: '의사랑합본_20260901-20261031.xlsx', kind: '의사랑 합본 · 9월 1일 ~ 10월 31일', chip: 'saved' },
      { name: '의사랑합본_20261101-20261130.xlsx', kind: '의사랑 합본 · 11월 1일 ~ 11월 30일', chip: 'saved' },
    ])
  })

  it('AC-11102.2: 하루 · 한 주 · 하루 덮음은 지금 spanOf · rangeText 규칙', () => {
    const files = [
      read(paid('2026-11-03'), 'a.xls'),
      read({ status: 'read', kind: 'rxqty', span: { from: '2026-11-02', to: '2026-11-08', unit: 'week' } }, 'b.xls'),
      read(paysumDay('2026-11-05'), 'c.xls'),
    ]
    expect(resultRows(files, [], TODAY).map((row) => row.kind)).toEqual([
      '환자별 수납 (일일수입통계 아래쪽 표) · 11월 3일',
      '처방량 (기간별처방통계) · 11월 2일 ~ 11월 8일 (한 주)',
      '매출 합계 (일일수입통계 위쪽 표) · 11월 5일',
    ])
  })

  it('AC-11102.2: 올해가 아니면 연도를 앞에 붙인다(지금 rangeText 규칙)', () => {
    const files = [
      read(rxlog('2025-12-01', '2026-01-31'), 'a.xls'),
      read(rxlog('2025-11-01', '2025-11-30'), 'b.xls'),
      read({ status: 'read', kind: 'daysum', span: { from: '2025-11-01', to: '2025-11-30', unit: 'month' } }, 'c.xls'),
    ]
    expect(resultRows(files, [], TODAY).map((row) => row.kind)).toEqual([
      '처방 기록 (특정처방병명 기록) · 2025년 12월 1일 ~ 2026년 1월 31일',
      '처방 기록 (특정처방병명 기록) · 2025년 11월 1일 ~ 11월 30일',
      '날 합계 (내원일별환자현황 위쪽 표) · 2025년 11월 한 달',
    ])
  })

  it('AC-11102.2 · AC-11112.5: 칩 — 읽음 · 합본은 저장함(저장이 실패하면 저장 못 함), 받지 않음 · 건너뜀', () => {
    const files = [
      read(rxlog('2026-11-01', '2026-11-30'), 'a.xls'),
      read(rxlog('2026-10-01', '2026-10-31'), 'b.xls', true),
      read({ status: 'refused', code: 'E-UIS-KIND', kind: null, span: null }, 'c.xls'),
      read({ status: 'skipped', why: 'rsv', kind: 'rsv', span: null }, 'd.xls'),
    ]
    expect(resultRows(files, [], TODAY).map((row) => row.chip)).toEqual(['saved', 'failed', 'refused', 'skipped'])
  })

  it('AC-11102.2: 셈 글은 파일 수 — 저장 {n}개 · 받지 않음 {n}개 · 건너뜀 {n}개(0인 것 빼고, 저장 못 함은 저장에 넣지 않음)', () => {
    const days = Array.from({ length: 25 }, (_, i) => read(paysumDay(`2026-11-${String(i + 3).padStart(2, '0')}`), `일일수입통계_${i}.xls`))
    expect(countsText(days)).toBe('저장 25개')
    const mixed = [
      ...days,
      read({ status: 'refused', code: 'E-UIS-KIND', kind: null, span: null }, 'x.xls'),
      read({ status: 'skipped', why: 'same', kind: 'paysum', span: null }, 'y.xls'),
      read(rxlog('2026-11-01', '2026-11-30'), 'z.xls', true),
    ]
    expect(countsText(mixed)).toBe('저장 25개 · 받지 않음 1개 · 건너뜀 1개')
  })
})

describe('AC-11102.3 같은 달 하루 파일 묶음', () => {
  // 매출 합계 하루 파일 25개(11월 3일부터 25일) — 시안 R.partial 마지막 줄
  const DAYS = Array.from({ length: 25 }, (_, i) => `2026-11-${String(i + 3).padStart(2, '0')}`)
  const dayFiles = DAYS.map((day) => read(paysumDay(day), `일일수입통계_${day.slice(5, 7)}${day.slice(8)}.xls`))

  it('AC-11102.3: 모두 저장된 같은 종류 하루 파일 둘 이상은 한 줄 — `{첫 파일 이름} 외 {n−1}개` · `{쉬운 이름} ({의사랑 표}) · {M}월 진료한 {n}일`', () => {
    const rows = resultRows([read(rxlog('2026-11-01', '2026-11-30'), '특정처방병명기록_11월.xls'), ...dayFiles], [], TODAY)
    expect(rows).toHaveLength(2)
    expect(rows[1]).toEqual({
      name: '일일수입통계_1103.xls 외 24개',
      kind: '매출 합계 (일일수입통계 위쪽 표) · 11월 진료한 25일',
      chip: 'saved',
      files: DAYS.map((_, i) => i + 1),
      below: [],
    })
  })

  it('AC-11102.3: 받지 않음 · 건너뜀 · 저장 못 함 파일은 묶지 않고 따로 줄', () => {
    const files = [
      ...dayFiles.slice(0, 3),
      read({ status: 'refused', code: 'E-UIS-DATE', kind: 'paysum', span: null }, '틀린.xls'),
      read({ status: 'skipped', why: 'same', kind: 'paysum', span: { from: DAYS[0]!, to: DAYS[0]!, unit: 'day' } }, '같은.xls'),
      read(paysumDay('2026-11-28'), '못함.xls', true),
    ]
    const rows = resultRows(files, [], TODAY)
    expect(rows.map((row) => [row.name, row.chip])).toEqual([
      ['일일수입통계_1103.xls 외 2개', 'saved'],
      ['틀린.xls', 'refused'],
      ['같은.xls', 'skipped'],
      ['못함.xls', 'failed'],
    ])
    expect(rows[0]!.kind).toBe('매출 합계 (일일수입통계 위쪽 표) · 11월 진료한 3일')
  })

  it('AC-11102.3: 달이 다르거나 종류가 다르면 따로 묶고, 하나뿐이면 묶지 않는다', () => {
    const files = [
      read(paid('2026-10-30'), '수납_1030.xls'),
      read(paid('2026-10-31'), '수납_1031.xls'),
      read(paid('2026-11-02'), '수납_1102.xls'),
      read(paysumDay('2026-11-02'), '매출_1102.xls'),
      read(paysumDay('2026-11-03'), '매출_1103.xls'),
    ]
    expect(resultRows(files, [], TODAY).map(({ name, kind }) => [name, kind])).toEqual([
      ['수납_1030.xls 외 1개', '환자별 수납 (일일수입통계 아래쪽 표) · 10월 진료한 2일'],
      ['수납_1102.xls', '환자별 수납 (일일수입통계 아래쪽 표) · 11월 2일'],
      ['매출_1102.xls 외 1개', '매출 합계 (일일수입통계 위쪽 표) · 11월 진료한 2일'],
    ])
  })
})

describe('AC-11102.8 · AC-11107.2 · AC-11107.3 줄 아래 카드', () => {
  it('AC-11102.8: 받지 않은 파일은 번호 · 빠진 칸 · 줄 번호 덧붙임, 종류 글은 `{종류} · 조회일 {기간}`', () => {
    const files = [
      read({ status: 'refused', code: 'E-UIS-COLUMN', kind: 'paid', span: null, columns: ['총진료비', '차트번호'] }, 'a.xls'),
      read({ status: 'refused', code: 'E-UIS-ROW', kind: 'rxlog', span: NOV, row: 7 }, 'b.xls'),
      read({ status: 'refused', code: 'E-UIS-KIND', kind: null, span: null, columns: ['일자'] }, 'c.xls'),
      read({ status: 'refused', code: 'E-UIS-HAP-VERSION', kind: 'hapbon', span: null }, 'd.xlsx'),
    ]
    expect(resultRows(files, [], TODAY).map(({ kind, below }) => ({ kind, below }))).toEqual([
      { kind: '환자별 수납 (일일수입통계 아래쪽 표)', below: [{ type: 'error', code: 'E-UIS-COLUMN', detail: '빠진 칸: 총진료비, 차트번호' }] },
      { kind: '처방 기록 (특정처방병명 기록) · 조회일 11월 1일 ~ 11월 30일', below: [{ type: 'error', code: 'E-UIS-ROW', detail: '빈 줄을 빼고 위에서 7번째 줄' }] },
      { kind: '모르는 엑셀', below: [{ type: 'error', code: 'E-UIS-KIND' }] },
      { kind: '의사랑 합본', below: [{ type: 'error', code: 'E-UIS-HAP-VERSION' }] },
    ])
  })

  it('AC-11102.8: 건너뛴 파일은 지금 건너뜀 글(예약환자통계 · 같은 엑셀)', () => {
    const files = [
      read({ status: 'skipped', why: 'rsv', kind: 'rsvPatients', span: { from: '2026-11-03', to: '2026-11-03', unit: 'day' } }, 'a.xls'),
      read({ status: 'skipped', why: 'same', kind: 'rxlog', span: NOV }, 'b.xls'),
      read({ status: 'skipped', why: 'same', kind: 'codes', span: null }, 'c.xls'),
    ]
    expect(resultRows(files, [], TODAY).map(({ kind, below }) => ({ kind, below }))).toEqual([
      { kind: '예약환자통계 · 11월 3일', below: [{ type: 'text', text: UIS_SKIPPED_RSV }] },
      { kind: '처방 기록 (특정처방병명 기록) · 11월 1일 ~ 11월 30일', below: [{ type: 'text', text: UIS_SKIPPED_SAME }] },
      { kind: '처방 목록 (기초자료 처방)', below: [{ type: 'text', text: UIS_SKIPPED_SAME }] },
    ])
  })

  it('AC-11107.2: 바뀐 날은 그 파일 줄 아래 E-UIS-REPLACED 한 번(덧붙임 `{쉬운 이름} · {날 글}`), 칩은 저장함', () => {
    const files = [read(rxlog('2026-11-01', '2026-11-30'), 'a.xls'), read(paid('2026-11-01', '2026-11-30'), 'b.xls')]
    const notices: UisMergeNotice[] = [{ file: 0, kind: 'rxlog', days: ['2026-11-04', '2026-11-03', '2026-11-10'] }]
    const rows = resultRows(files, notices, TODAY)
    expect(rows[0]).toMatchObject({ chip: 'saved', below: [{ type: 'error', code: 'E-UIS-REPLACED', detail: '처방 기록 · 11월 3일~4일, 11월 10일' }] })
    expect(rows[1]!.below).toEqual([])
  })

  it('AC-11107.3: 진 합본 줄 아래에도 같은 카드 · 묶음 줄은 묶인 파일의 알림을 종류마다 한 번으로 모은다', () => {
    const files = [
      read({ status: 'hapbon', from: '2026-11-01', to: '2026-11-30' }, '합본.xlsx'),
      read(paysumDay('2026-11-03'), '매출_1103.xls'),
      read(paysumDay('2026-11-04'), '매출_1104.xls'),
    ]
    const notices: UisMergeNotice[] = [
      { file: 0, kind: 'paysum', days: ['2026-11-03', '2026-11-04'] },
      { file: 0, kind: 'rxlog', days: ['2026-11-03'] },
      { file: 1, kind: 'paysum', days: ['2026-11-03'] },
      { file: 2, kind: 'paysum', days: ['2026-11-04'] },
    ]
    const rows = resultRows(files, notices, TODAY)
    expect(rows.map((row) => row.below)).toEqual([
      [
        { type: 'error', code: 'E-UIS-REPLACED', detail: '매출 합계 · 11월 3일~4일' },
        { type: 'error', code: 'E-UIS-REPLACED', detail: '처방 기록 · 11월 3일' },
      ],
      [{ type: 'error', code: 'E-UIS-REPLACED', detail: '매출 합계 · 11월 3일~4일' }],
    ])
  })
})

describe('AC-11102.4 아직 없는 파일', () => {
  const coverage = (over: Partial<UisCoverage> = {}): UisCoverage => ({
    ...emptyCoverage(),
    kinds: { rxlog: [NOV], paid: [], daysum: [NOV], paysum: [NOV], dayppl: [NOV] },
    codes: 412,
    worked: ['2026-10-30', '2026-11-03', '2026-11-04', '2026-11-05'],
    range: { from: '2026-10-30', to: '2026-11-30' },
    ...over,
  })
  const files: UisMergeFileResult[] = [rxlog('2026-11-01', '2026-11-30'), { status: 'read', kind: 'codes', count: 412 }, paysumDay('2026-11-03')]

  it('AC-11102.4: 이번 파일이 덮은 날 가운데 일한 날을 덮지 않는 종류마다 `{쉬운 이름} ({의사랑 표})` · 날 글, 시안 차례', () => {
    expect(missingRows(files, coverage(), TODAY)).toEqual([
      { key: 'paid', label: '환자별 수납 (일일수입통계 아래쪽 표)', days: ['2026-11-03', '2026-11-04', '2026-11-05'], dayText: '11월 3일~5일' },
      { key: 'rxqty', label: '처방량 (기간별처방통계)', days: ['2026-11-03', '2026-11-04', '2026-11-05'], dayText: '11월 3일~5일' },
    ])
  })

  it('AC-11102.4: 처방량은 처방량 기간이 덮은 날을 뺀다 · 매출 합계 · 처방 목록은 목록에 넣지 않는다', () => {
    const got = missingRows(files, coverage({ rxPeriods: [{ from: '2026-11-03', to: '2026-11-04' }], kinds: { ...coverage().kinds, paysum: [] }, codes: 0 }), TODAY)
    expect(got.map((row) => [row.key, row.days])).toEqual([
      ['paid', ['2026-11-03', '2026-11-04', '2026-11-05']],
      ['rxqty', ['2026-11-05']],
    ])
  })

  it('AC-11102.4: 받지 않음 · 건너뜀 파일의 날은 이번에 넣은 날이 아니고, 합본이 덮은 날은 이번에 넣은 날이다', () => {
    const refused: UisMergeFileResult[] = [
      { status: 'refused', code: 'E-UIS-TWICE', kind: 'rxlog', span: NOV },
      { status: 'skipped', why: 'same', kind: 'rxlog', span: NOV },
    ]
    expect(missingRows(refused, coverage(), TODAY)).toEqual([])
    const hapbon: UisMergeFileResult[] = [{ status: 'hapbon', from: '2026-10-30', to: '2026-10-31' }]
    expect(missingRows(hapbon, coverage(), TODAY).map((row) => [row.key, row.days])).toEqual([
      ['rxlog', ['2026-10-30']],
      ['paid', ['2026-10-30']],
      ['dayppl', ['2026-10-30']],
      ['daysum', ['2026-10-30']],
      ['rxqty', ['2026-10-30']],
    ])
  })

  it('AC-11102.4: 다 덮였으면 빈 목록', () => {
    const full = coverage({ kinds: { rxlog: [NOV], paid: [NOV], daysum: [NOV], paysum: [NOV], dayppl: [NOV] }, rxPeriods: [NOV] })
    expect(missingRows(files, full, TODAY)).toEqual([])
  })
})
