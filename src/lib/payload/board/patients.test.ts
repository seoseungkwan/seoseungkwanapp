import { describe, expect, it } from 'vitest'
import { ptInput, PT_PREV, PT_RANGE, PT_ROWS } from '@/components/stats/board/fixtures/patients'
import { computePatients, type PatientsTotals } from '@/lib/analytics/board/patients'
import { validateBoardTotals } from './index'
import { checkPatientsTotals } from './patients'

// 환자 탭 board 합계 모양 검사(spec stats-board AC-10007.2, 환자 자료 구역). 시험 자료는 모두 지어낸 값이다(fixtures/patients.ts)

function real(): PatientsTotals {
  const got = computePatients(ptInput(PT_ROWS, PT_RANGE, PT_PREV))
  if (got === null) throw new Error('합계가 없어요')
  return got
}

const board = (patients: unknown) => ({ v: 1, summary: null, revenue: null, patients, retention: null, rx: null, people: null, ops: null })
const copy = (): Record<string, unknown> => JSON.parse(JSON.stringify(real())) as Record<string, unknown>

describe('AC-10007.2 환자 탭 합계 모양 검사', () => {
  it('AC-10007.2: null(셀 수 없음)과 Worker가 낸 합계는 받는다', () => {
    expect(checkPatientsTotals(null)).toBe(true)
    expect(checkPatientsTotals(real())).toBe(true)
    expect(validateBoardTotals(board(real()))).not.toBeNull()
  })

  it('AC-10007.2: 판 · 열쇠 · 칸 모양이 다르면 버린다', () => {
    const cases: [string, (t: Record<string, unknown>) => void][] = [
      ['판', (t) => (t.v = 2)],
      ['모르는 열쇠', (t) => (t.extra = 1)],
      ['빠진 열쇠', (t) => delete t.byDocRx],
      ['칸 이름', (t) => (t.bucket = 'year')],
      ['칸 글이 글이 아님', (t) => (t.buckets = [1, 2])],
      ['now 넷이 아님', (t) => ((t.all as Record<string, unknown>).now = [1, 2, 3])],
      ['음수', (t) => ((t.all as Record<string, unknown>).now = [1, -2, 0, 0])],
      ['소수', (t) => ((t.all as Record<string, unknown>).now = [1.5, 1, 0, 0])],
      ['요일 칸이 여섯 줄이 아님', (t) => ((t.all as Record<string, unknown>).heat = [[0, 0, 0, 0, 0, 0, 0, 0, 0]])],
      ['일별 칸 수가 칸 이름 수와 다름', (t) => ((t.all as Record<string, unknown>).series = [])],
      ['성별 셋이 아님', (t) => ((t.all as Record<string, unknown>).sex = { all: [1, 2], new: [0, 0, 0] })],
      ['환자층 글 자리에 수', (t) => ((t.all as Record<string, unknown>).mix = { all: { people: 1, age: [[3, 1]], insurance: [], town: [] }, new: { people: 0, age: [], insurance: [], town: [] } })],
      ['처방 줄 열쇠에 code: 앞말 없음', (t) => ((t.all as Record<string, unknown>).split = [['PT01', '물리치료', 1, 2]])],
      ['원장님 칸이 칸 모양이 아님', (t) => (t.byDoc = { 'd:D1': { now: [0, 0, 0, 0] } })],
      ['원장님 × 처방이 두 겹이 아님', (t) => (t.byDocRx = { 'd:D1': [1] })],
      ['원장님 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', (t) => (t.byDoc = { D1: t.all })],
      ['원장님 × 처방 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', (t) => (t.byDocRx = { D1: {} })],
      ['환자층 원장님 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', (t) => ((t.doc as Record<string, unknown>).byDoc = { D1: (t.doc as { all: unknown }).all })],
      ['보험 줄 이름', (t) => ((t.doc as { all: Record<string, unknown> }).all.insurance = [['국민연금', 1, 1, 0]])],
      ['단골 줄 넷이 아님', (t) => ((t.doc as { all: { tiers: Record<string, unknown> } }).all.tiers.cells = [[1, 0]])],
      ['단골 칸 이름이 옛 꼴 rows', (t) => {
        const tiers = (t.doc as { all: { tiers: Record<string, unknown> } }).all.tiers
        tiers.rows = tiers.cells
        delete tiers.cells
      }],
      ['30일 무리 줄 모양', (t) => ((t.doc as { all: { revisit: Record<string, unknown> } }).all.revisit.age = [['30대', 5]])],
      ['자보 칸 넷이 아님', (t) => ((t.doc as { all: Record<string, unknown> }).all.auto = [1, 2, 3])],
    ]
    for (const [why, change] of cases) {
      const t = copy()
      change(t)
      expect(checkPatientsTotals(t), why).toBe(false)
      expect(validateBoardTotals(board(t)), why).toBeNull()
    }
  })

  it('AC-10007.2: 금액을 모르면(paysKnown 거짓) 매출 칸 null을 받는다', () => {
    const t = copy()
    const all = (t.doc as { all: Record<string, unknown> }).all
    all.auto = [1, 2, null, null]
    all.insurance = [['건강보험', 1, 1, null]]
    t.paysKnown = false
    expect(checkPatientsTotals(t)).toBe(true)
  })

  it('AC-10007.2: 원장님 열쇠가 차트번호 모양(숫자 5자리 이상)이면 공통 검사가 버린다', () => {
    const t = copy()
    t.byDoc = { '123456': (t.all as object) }
    expect(validateBoardTotals(board(t))).toBeNull()
  })

  it("AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 'd:' 열쇠면 받는다", () => {
    const t = copy()
    t.byDoc = { 'd:123456': t.all }
    t.byDocRx = { 'd:123456': {} }
    expect(checkPatientsTotals(t)).toBe(true)
    expect(validateBoardTotals(board(t))).not.toBeNull()
  })
})
