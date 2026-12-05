import { beforeEach, describe, expect, it, vi } from 'vitest'
import { diffDays } from '@/lib/analytics/dates'
import { toDayPayloads } from '@/lib/payload/toDayPayloads'
import { toMonthPayload } from '@/lib/payload/toMonthPayload'
import type { AnalysisResult, FileReport } from '@/types/analyze'
import type { DayPayload, MonthPayload } from '@/types/payload'
import { runAnalysis } from '@/workers/runAnalysis'
import { fileCovered, readFiles } from './SourcePicker'

// 파일 읽기 (stats REQ-514 AC-514.4·514.6). 파일 이름·숫자는 모두 가짜다.
// 자료 고르기 상자 부품 시험은 불러오기 줄(LoadControls.test.tsx, stats-tabs REQ-9105 — 옛 PeriodCard.test.tsx는 stats-board AC-10027.8로 지움)과 통계 화면 시험으로 옮겼다(stats-tabs TASK-12)

vi.mock('@/workers/runAnalysis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/workers/runAnalysis')>()),
  runAnalysis: vi.fn(),
}))
// compareText 등 나머지는 진짜다(fillGroupCounts가 줄 차례에 쓴다)
vi.mock('@/lib/payload/toMonthPayload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/payload/toMonthPayload')>()),
  toMonthPayload: vi.fn(),
}))
vi.mock('@/lib/payload/toDayPayloads', () => ({ toDayPayloads: vi.fn() }))

const TODAY = '2026-11-13'
const YESTERDAY = '2026-11-12'

const fileNamed = (name: string) => new File(['가짜'], name)
const okReport = (index: number, range: { from: string; to: string }, period: { from: string; to: string } | null = range): FileReport => ({
  index,
  ok: true,
  period,
  range,
  rowCount: 3,
  skippedSummaryRows: 0,
  invalidRows: 0,
  unknownVisitRows: 0,
  staleDays: null,
})

beforeEach(() => {
  vi.mocked(runAnalysis).mockReset()
  vi.mocked(toMonthPayload).mockReset()
  vi.mocked(toDayPayloads).mockReset()
})

describe('AC-514.4 파일이 덮은 기간', () => {
  it('AC-514.4 기간 줄과 받아들인 줄 범위를 합친다', () => {
    const covered = fileCovered([okReport(0, { from: '2026-10-05', to: '2026-10-20' }, { from: '2026-10-01', to: '2026-10-31' })], TODAY)
    expect(covered).toEqual({ from: '2026-10-01', to: '2026-10-31' })
  })

  it('AC-514.4 기간 줄이 없으면 받아들인 줄 범위다', () => {
    expect(fileCovered([okReport(0, { from: '2026-10-05', to: '2026-10-20' }, null)], TODAY)).toEqual({ from: '2026-10-05', to: '2026-10-20' })
  })

  it('AC-514.4 이어지지 않으면 가장 최근 이어진 구간이다', () => {
    const covered = fileCovered(
      [okReport(0, { from: '2026-08-01', to: '2026-08-31' }), okReport(1, { from: '2026-10-01', to: '2026-10-15' }), okReport(2, { from: '2026-10-16', to: '2026-10-31' })],
      TODAY,
    )
    expect(covered).toEqual({ from: '2026-10-01', to: '2026-10-31' })
  })

  it('AC-514.4 끝은 어제 이하다(파일 길에는 오늘 진료 끝이 없다)', () => {
    expect(fileCovered([okReport(0, { from: '2026-11-01', to: TODAY })], TODAY)).toEqual({ from: '2026-11-01', to: YESTERDAY })
  })

  it('AC-514.4 오늘 하루만 든 구간은 덮은 날이 아니라 앞 구간을 고른다. 그런 구간뿐이면 null이다', () => {
    expect(fileCovered([okReport(0, { from: '2026-11-01', to: '2026-11-05' }), okReport(1, { from: TODAY, to: TODAY })], TODAY)).toEqual({ from: '2026-11-01', to: '2026-11-05' })
    expect(fileCovered([okReport(0, { from: TODAY, to: TODAY })], TODAY)).toBeNull()
  })

  it('AC-514.4 실패한 파일은 보지 않고 성공한 파일이 없으면 null이다', () => {
    const failed: FileReport = { index: 0, ok: false, code: 'E-PARSE-EMPTY' }
    expect(fileCovered([failed], TODAY)).toBeNull()
    expect(fileCovered([failed, okReport(1, { from: '2026-10-01', to: '2026-10-02' })], TODAY)).toEqual({ from: '2026-10-01', to: '2026-10-02' })
  })

  it('AC-507.1 801일 파일은 덮은 기간을 끝에서 800일로 줄인다(표 제약에 걸리지 않게)', () => {
    const to = YESTERDAY
    const from = '2024-09-03'
    expect(diffDays(from, to)).toBe(800) // 양 끝을 합쳐 801일
    const covered = fileCovered([okReport(0, { from, to })], TODAY)
    expect(covered?.to).toBe(to)
    expect(diffDays(covered!.from, covered!.to)).toBe(799) // 양 끝을 합쳐 800일
  })

  it('AC-507.1 800일 파일은 줄이지 않는다', () => {
    const from = '2024-09-04'
    expect(fileCovered([okReport(0, { from, to: YESTERDAY })], TODAY)).toEqual({ from, to: YESTERDAY })
  })
})

describe('AC-514.4 파일 읽기', () => {
  const MONTH = { month: '2026-10' } as MonthPayload
  const DAY = { day: '2026-10-05' } as DayPayload
  const VALID = { quality: 'valid', skippedInvalidRows: 0 } as AnalysisResult

  it('AC-514.4 성공하면 저장 모양과 덮은 기간을 source file로 돌려주고 파일 이름은 그 안에 없다', async () => {
    const file = fileNamed('가짜환자.xlsx')
    vi.mocked(runAnalysis).mockResolvedValue({ files: [okReport(0, { from: '2026-10-01', to: '2026-10-31' })], result: VALID })
    vi.mocked(toMonthPayload).mockReturnValue([MONTH])
    vi.mocked(toDayPayloads).mockReturnValue([DAY])

    const outcome = await readFiles([file], TODAY)

    expect(runAnalysis).toHaveBeenCalledWith([file], { today: TODAY })
    expect(outcome.failures).toEqual([])
    expect(outcome.save).toEqual({ months: [MONTH], days: [DAY], covered: { from: '2026-10-01', to: '2026-10-31' }, source: 'file' })
    expect(JSON.stringify(outcome.save)).not.toContain('가짜환자')
  })

  it('AC-514.4 파일마다 실패는 그 파일 이름과 번호로 돌려준다', async () => {
    const files = [fileNamed('가짜하나.xlsx'), fileNamed('가짜둘.xlsx')]
    vi.mocked(runAnalysis).mockResolvedValue({
      files: [{ index: 0, ok: false, code: 'E-PARSE-EMPTY' }, { index: 1, ok: false, code: 'E-PARSE-TOO-BIG' }],
      result: null,
    })
    const outcome = await readFiles(files, TODAY)
    expect(outcome.failures).toEqual([
      { name: '가짜하나.xlsx', code: 'E-PARSE-EMPTY' },
      { name: '가짜둘.xlsx', code: 'E-PARSE-TOO-BIG' },
    ])
    expect(outcome.save).toBeNull()
    expect(outcome.incomplete).toBeNull()
  })

  it('AC-507.1 801일 파일도 저장 모양이 있고 덮은 기간이 800일이며 일 숫자는 줄이지 않는다', async () => {
    const days = [DAY, { day: '2024-09-03' } as DayPayload]
    vi.mocked(runAnalysis).mockResolvedValue({ files: [okReport(0, { from: '2024-09-03', to: YESTERDAY })], result: VALID })
    vi.mocked(toMonthPayload).mockReturnValue([MONTH])
    vi.mocked(toDayPayloads).mockReturnValue(days)

    const outcome = await readFiles([fileNamed('가짜환자.xlsx')], TODAY)

    expect(outcome.save?.days).toEqual(days)
    expect(diffDays(outcome.save!.covered!.from, outcome.save!.covered!.to)).toBe(799)
  })

  it('AC-514.6 품질이 incomplete면 저장 모양이 없고 확인 건수를 돌려준다', async () => {
    const files = [fileNamed('가짜하나.xlsx'), fileNamed('가짜둘.xlsx')]
    vi.mocked(runAnalysis).mockResolvedValue({
      files: [{ index: 0, ok: false, code: 'E-PARSE-EMPTY' }, okReport(1, { from: '2026-10-01', to: '2026-10-31' })],
      result: { quality: 'incomplete', skippedInvalidRows: 3 } as AnalysisResult,
    })
    vi.mocked(toMonthPayload).mockReturnValue(null)
    vi.mocked(toDayPayloads).mockReturnValue(null)

    const outcome = await readFiles(files, TODAY)
    expect(outcome.save).toBeNull()
    expect(outcome.incomplete).toEqual({ failedFiles: 1, skippedRows: 3 })
    expect(outcome.failures).toEqual([{ name: '가짜하나.xlsx', code: 'E-PARSE-EMPTY' }])
  })
})

describe('AC-1205.5 파일 길에 묶음 넘기기', () => {
  const MONTH = { month: '2026-10' } as MonthPayload
  const VALID = { quality: 'valid', skippedInvalidRows: 0 } as AnalysisResult
  // 묶음 열쇠는 treatment-trend AC-1206.1의 고정 값(t2538… = ESWT1·ESWT7, t0c99… = 도수)
  const ESWT = 't2538e307d10103cb'
  const MANUAL = 't0c99afbb8431612f'
  const counted = { id: ESWT, patients: 2, newPatients: 1, returning: 1 }
  const DAY = { day: '2026-10-05', groups: [counted] } as DayPayload
  const report = okReport(0, { from: '2026-10-01', to: '2026-10-31' })

  it('AC-1205.5 셋째 인자로 준 묶음이 runAnalysis에 { id, codes }로만 가고 저장할 일 줄은 fillGroupCounts를 거친다', async () => {
    const file = fileNamed('가짜환자.xlsx')
    vi.mocked(runAnalysis).mockResolvedValue({ files: [report], result: VALID })
    vi.mocked(toMonthPayload).mockReturnValue([MONTH])
    vi.mocked(toDayPayloads).mockReturnValue([DAY])
    // 이름 칸이 붙어 와도 Worker로는 열쇠·처방 코드만 간다
    const groups = [
      { id: ESWT, codes: ['ESWT1', 'ESWT7'], name: '충격파' },
      { id: MANUAL, codes: ['도수'], name: '도수치료' },
    ]

    const outcome = await readFiles([file], TODAY, groups)

    expect(runAnalysis).toHaveBeenCalledWith([file], {
      today: TODAY,
      groups: [
        { id: ESWT, codes: ['ESWT1', 'ESWT7'] },
        { id: MANUAL, codes: ['도수'] },
      ],
    })
    // 그날 아무도 안 받은 묶음은 0줄, 줄은 id 글자 차례
    expect(outcome.save?.days).toEqual([
      {
        day: '2026-10-05',
        groups: [
          { id: MANUAL, patients: 0, newPatients: 0, returning: 0 },
          { id: ESWT, patients: 2, newPatients: 1, returning: 1 },
        ],
      },
    ])
    expect(DAY.groups).toEqual([counted]) // 넣은 값은 그대로
    expect(outcome.save?.months).toEqual([MONTH])
    expect(JSON.stringify(outcome.save)).not.toContain('충격파')
  })

  it('AC-1205.5 묶음을 주지 않거나 빈 목록이면 지금과 같다(runAnalysis에 groups 칸이 없고 일 줄을 그대로 저장한다)', async () => {
    const file = fileNamed('가짜환자.xlsx')
    const plain = { day: '2026-10-05' } as DayPayload
    vi.mocked(runAnalysis).mockResolvedValue({ files: [report], result: VALID })
    vi.mocked(toMonthPayload).mockReturnValue([MONTH])
    vi.mocked(toDayPayloads).mockReturnValue([plain])

    for (const outcome of [await readFiles([file], TODAY), await readFiles([file], TODAY, [])]) {
      expect(outcome.save?.days).toEqual([plain])
      expect(outcome.save?.days[0]).toBe(plain)
    }
    expect(vi.mocked(runAnalysis).mock.calls.map(([, opts]) => opts)).toEqual([{ today: TODAY }, { today: TODAY }])
    expect(vi.mocked(runAnalysis).mock.calls.every(([, opts]) => !('groups' in (opts ?? {})))).toBe(true)
  })

  it('AC-1205.5 묶음을 줘도 품질이 incomplete면 저장 모양이 없다', async () => {
    vi.mocked(runAnalysis).mockResolvedValue({ files: [report], result: { quality: 'incomplete', skippedInvalidRows: 2 } as AnalysisResult })
    vi.mocked(toMonthPayload).mockReturnValue(null)
    vi.mocked(toDayPayloads).mockReturnValue(null)

    const outcome = await readFiles([fileNamed('가짜환자.xlsx')], TODAY, [{ id: ESWT, codes: ['ESWT1', 'ESWT7'] }])

    expect(outcome.save).toBeNull()
    expect(outcome.incomplete).toEqual({ failedFiles: 0, skippedRows: 2 })
  })
})

describe('AC-3705.2 파일 길(readFiles → runAnalysis)에 빼는 처방·조건 싣기', () => {
  const MONTH = { month: '2026-10' } as MonthPayload
  const VALID = { quality: 'valid', skippedInvalidRows: 0 } as AnalysisResult
  // 가짜 묶음 열쇠(t + 16자리). PT = 넣는 MM010·MM015, 빼는 ESWT7 · COND = 조건 MM080 ← MM020 · PLAIN = 빈 out·cond
  const PT = 't00000000000000c3'
  const COND = 't00000000000000d4'
  const PLAIN = 't00000000000000e5'
  const report = okReport(0, { from: '2026-10-01', to: '2026-10-31' })
  const counted = { id: COND, patients: 1, newPatients: 0, returning: 1 }

  it('AC-3705.2: runAnalysis에 { id, codes }와 함께 새로 만든 out·cond({ code, unless }만)가 가고, 빈 out·cond 묶음은 { id, codes }뿐이다. 일 줄은 묶음마다 채운다', async () => {
    const file = fileNamed('가짜환자.xlsx')
    vi.mocked(runAnalysis).mockResolvedValue({ files: [report], result: VALID })
    vi.mocked(toMonthPayload).mockReturnValue([MONTH])
    vi.mocked(toDayPayloads).mockReturnValue([{ day: '2026-10-05', groups: [counted] } as DayPayload])
    // 이름·차례·조건 메모가 붙어 와도 Worker로는 열쇠와 코드만 간다
    const groups = [
      { id: PT, codes: ['MM010', 'MM015'], out: ['ESWT7'], name: '가짜 기본 PT', sortOrder: 0 },
      { id: COND, codes: ['MM010', 'MM080'], cond: [{ code: 'MM080', unless: ['MM020', 'TENS'], note: '가짜 메모' }], name: '가짜 조건 묶음' },
      { id: PLAIN, codes: ['B4001'], out: [], cond: [] },
    ]

    const outcome = await readFiles([file], TODAY, groups)

    const [[, opts]] = vi.mocked(runAnalysis).mock.calls
    expect(opts).toStrictEqual({
      today: TODAY,
      groups: [
        { id: PT, codes: ['MM010', 'MM015'], out: ['ESWT7'] },
        { id: COND, codes: ['MM010', 'MM080'], cond: [{ code: 'MM080', unless: ['MM020', 'TENS'] }] },
        { id: PLAIN, codes: ['B4001'] },
      ],
    })
    const [pt, cond] = opts?.groups ?? []
    expect(pt.out).not.toBe(groups[0].out)
    expect(cond.cond?.[0]).not.toBe(groups[1].cond?.[0])
    expect(cond.cond?.[0].unless).not.toBe(groups[1].cond?.[0].unless)
    expect(JSON.stringify(opts)).not.toMatch(/가짜 기본 PT|가짜 조건 묶음|가짜 메모|sortOrder|name|note/)
    // 그날 아무도 안 받은 묶음은 0줄(fillGroupCounts 그대로), 줄은 id 글자 차례
    expect(outcome.save?.days).toEqual([
      {
        day: '2026-10-05',
        groups: [
          { id: PT, patients: 0, newPatients: 0, returning: 0 },
          counted,
          { id: PLAIN, patients: 0, newPatients: 0, returning: 0 },
        ],
      },
    ])
  })

  it('AC-3705.2: 빼는 처방·조건이 없는 묶음만 주면 runAnalysis에 가는 묶음은 지금 모양과 글자까지 같다', async () => {
    vi.mocked(runAnalysis).mockResolvedValue({ files: [report], result: VALID })
    vi.mocked(toMonthPayload).mockReturnValue([MONTH])
    vi.mocked(toDayPayloads).mockReturnValue([{ day: '2026-10-05', groups: [counted] } as DayPayload])

    await readFiles([fileNamed('가짜환자.xlsx')], TODAY, [{ id: PLAIN, codes: ['B4001'] }])

    const [[, opts]] = vi.mocked(runAnalysis).mock.calls
    expect(JSON.stringify(opts?.groups)).toBe(`[{"id":"${PLAIN}","codes":["B4001"]}]`)
  })
})
