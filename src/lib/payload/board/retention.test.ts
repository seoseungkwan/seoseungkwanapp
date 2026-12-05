import { describe, expect, it } from 'vitest'
import { fakeInput, OCT, retentionPatients, SEP } from '@/components/stats/board/fixtures/retention'
import { computeRetention, type RetentionTotals } from '@/lib/analytics/board/retention'
import { validateBoardTotals } from './index'
import { checkRetentionTotals } from './retention'

// 재방문·이탈 탭 board 합계 모양 검사(stats-board AC-10007.2, 환자 자료 구역). 공통 검사(열쇠 · 차트번호 모양 글 · 날짜 줄)는 index.ts가 먼저 한다.
// 이 파일은 탭 모양(정해 둔 열쇠 · 0 이상 수 · 달 열쇠 'YYYY-MM')만 본다

function good(): RetentionTotals {
  const t = computeRetention(fakeInput(retentionPatients(), { range: OCT, prev: SEP }))
  if (t === null) throw new Error('합계 없음')
  return t
}

const clone = (t: RetentionTotals) => JSON.parse(JSON.stringify(t)) as Record<string, unknown>
const board = (retention: unknown) => ({ v: 1, summary: null, revenue: null, patients: null, retention, rx: null, people: null, ops: null })

describe('AC-10007.2 재방문·이탈 합계 모양', () => {
  it('AC-10007.2: 셈이 낸 합계와 null(그 탭을 세지 못함)을 받고, board 몸 전체 검사도 지난다', () => {
    expect(checkRetentionTotals(good())).toBe(true)
    expect(checkRetentionTotals(null)).toBe(true)
    expect(validateBoardTotals(board(good()))).not.toBeNull()
    expect(validateBoardTotals(board(null))).not.toBeNull()
  })

  it('AC-10007.2: 정해 둔 열쇠가 빠지거나 모르는 열쇠가 있으면 버린다', () => {
    const missing = clone(good())
    delete missing.flow
    expect(checkRetentionTotals(missing)).toBe(false)
    expect(checkRetentionTotals({ ...clone(good()), patients: [] })).toBe(false)
    const fresh = clone(good()) as { fresh: { cur: { all: Record<string, unknown> } } }
    fresh.fresh.cur.all.name = 'x'
    expect(checkRetentionTotals(fresh)).toBe(false)
    expect(validateBoardTotals(board({ ...clone(good()), extra: 1 }))).toBeNull()
  })

  it('AC-10007.2: 수는 0 이상 유한한 수만, 달 열쇠는 YYYY-MM만, 몇 달 뒤 칸은 네 칸(수 또는 null)만', () => {
    const negative = clone(good()) as { flow: Record<string, { active: number }> }
    negative.flow['2026-10']!.active = -1
    expect(checkRetentionTotals(negative)).toBe(false)
    const text = clone(good()) as { keep: { cur: { all: { n: unknown } } } }
    text.keep.cur.all.n = '5'
    expect(checkRetentionTotals(text)).toBe(false)
    const badMonth = clone(good()) as { cohort: Record<string, unknown> }
    badMonth.cohort['10월'] = { n: 1, after: [null, null, null, null] }
    expect(checkRetentionTotals(badMonth)).toBe(false)
    const shortAfter = clone(good()) as { cohort: Record<string, { after: unknown[] }> }
    shortAfter.cohort['2026-10']!.after = [1, 2]
    expect(checkRetentionTotals(shortAfter)).toBe(false)
    const badSteps = clone(good()) as { gaps: { all: Record<string, { steps: unknown[] }> } }
    const firstKey = Object.keys(badSteps.gaps.all)[0]!
    badSteps.gaps.all[firstKey]!.steps = [1, 2, 3]
    expect(checkRetentionTotals(badSteps)).toBe(false)
  })

  it('AC-10007.2: 줄 이름(원장님 이름 · 몇 번까지 받나 묶음 열쇠)은 글이어야 하고 배열 모양이 맞아야 한다', () => {
    const fate = clone(good()) as { fates: { cur: { all: { name: unknown }[] } } }
    fate.fates.cur.all[0]!.name = 3
    expect(checkRetentionTotals(fate)).toBe(false)
    const drop = clone(good()) as { dropoff: { all: unknown } }
    drop.dropoff.all = {}
    expect(checkRetentionTotals(drop)).toBe(false)
  })
})
