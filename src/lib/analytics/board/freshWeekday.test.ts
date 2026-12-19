import { describe, expect, it } from 'vitest'
import { fakeInput, OCT, retentionPatients, SEP } from '@/components/stats/board/fixtures/retention'
import { checkRetentionTotals } from '@/lib/payload/board/retention'
import type { BoardTotals } from './index'
import { rebaseTotals } from './rebase'
import { computeRetention, docKey, type RetentionTotals } from './retention'

// 처음 온 요일마다 신환 재방문(spec fresh-weekday REQ-16601, 환자 자료 구역 — Worker 안). 시험 자료는 fixtures/retention.ts의 지어낸 환자.
// 10월 신환 다섯: A 10/12(월, D1, 3일 뒤) · C 10/5(월, D1, 18일 뒤) · D 10/10(토, D1, 49일 뒤) · E 10/14(수, D2, 10일 뒤) · F 10/20(화, D2, 다시 안 옴).
// 9월 신환 하나: S 9/10(목, D1, 4일 뒤)

const D1 = docKey('D1')
const D2 = docKey('D2')

function totals(prev = true): RetentionTotals {
  const t = computeRetention(fakeInput(retentionPatients(), { range: OCT, prev: prev ? SEP : null }))
  if (t === null) throw new Error('합계 없음')
  return t
}

describe('AC-16601.1 처음 온 요일마다 28과 같은 칸', () => {
  it('AC-16601.1: 병원 전체 — 신환이 있던 요일만, 손으로 센 n · 7 · 14 · 30일 안 · 30일 넘어', () => {
    const wd = totals().freshWd
    expect(wd?.cur.all).toEqual({
      '1': { n: 2, d7: 1, d14: 1, d30: 2, later: 0 },
      '2': { n: 1, d7: 0, d14: 0, d30: 0, later: 0 },
      '3': { n: 1, d7: 0, d14: 1, d30: 1, later: 0 },
      '6': { n: 1, d7: 0, d14: 0, d30: 0, later: 1 },
    })
  })

  it('AC-16601.1: 요일 칸을 다 더하면 28 병원 전체 칸과 같다', () => {
    const t = totals()
    const sum = { n: 0, d7: 0, d14: 0, d30: 0, later: 0 }
    for (const c of Object.values(t.freshWd!.cur.all)) for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += c[key]
    expect(sum).toEqual(t.fresh.cur.all)
  })

  it('AC-16601.1: 원장님은 첫날 접수 원장님', () => {
    const wd = totals().freshWd!
    expect(wd.cur.byDoc[D1]).toEqual({ '1': { n: 2, d7: 1, d14: 1, d30: 2, later: 0 }, '6': { n: 1, d7: 0, d14: 0, d30: 0, later: 1 } })
    expect(wd.cur.byDoc[D2]).toEqual({ '2': { n: 1, d7: 0, d14: 0, d30: 0, later: 0 }, '3': { n: 1, d7: 0, d14: 1, d30: 1, later: 0 } })
  })

  it('AC-16601.1: 비교 기간도 같은 셈이고, 비교 기간이 없으면 null', () => {
    expect(totals().freshWd!.prev).toEqual({ all: { '4': { n: 1, d7: 1, d14: 1, d30: 1, later: 0 } }, byDoc: { [D1]: { '4': { n: 1, d7: 1, d14: 1, d30: 1, later: 0 } } } })
    expect(totals(false).freshWd!.prev).toBeNull()
  })
})

describe('AC-16601.2 저장본 모양 검사: 요일 칸이 있어도 없어도', () => {
  it('AC-16601.2: 새 모양과 요일 칸이 없는 옛 모양을 둘 다 받는다', () => {
    const t = totals()
    expect(checkRetentionTotals(t)).toBe(true)
    const { freshWd: _drop, ...old } = t
    expect(checkRetentionTotals(old)).toBe(true)
  })

  it('AC-16601.2: 요일 열쇠가 1~7이 아니거나 원장님 열쇠가 모양이 아니거나 칸이 모자라면 버린다', () => {
    const t = totals()
    const badDay: unknown = { ...t, freshWd: { ...t.freshWd, cur: { ...t.freshWd!.cur, all: { ...t.freshWd!.cur.all, '8': { n: 1, d7: 0, d14: 0, d30: 0, later: 0 } } } } }
    expect(checkRetentionTotals(badDay)).toBe(false)
    const badDoc: unknown = { ...t, freshWd: { ...t.freshWd, cur: { ...t.freshWd!.cur, byDoc: { '10001': { '1': { n: 1, d7: 0, d14: 0, d30: 0, later: 0 } } } } } }
    expect(checkRetentionTotals(badDoc)).toBe(false)
    const short: unknown = { ...t, freshWd: { cur: t.freshWd!.cur } }
    expect(checkRetentionTotals(short)).toBe(false)
    const negative: unknown = { ...t, freshWd: { ...t.freshWd, cur: { ...t.freshWd!.cur, all: { '1': { n: -1, d7: 0, d14: 0, d30: 0, later: 0 } } } } }
    expect(checkRetentionTotals(negative)).toBe(false)
  })
})

describe('AC-16601.3 비교 칸을 바꾸어 다시 묶기', () => {
  const board = (retention: RetentionTotals): BoardTotals => ({ v: 1, summary: null, revenue: null, patients: null, retention, rx: null, people: null, ops: null })

  it('AC-16601.3: 요일 칸의 비교 값은 비교 기간 합계의 지금 값', () => {
    const now = totals(false)
    const base = computeRetention(fakeInput(retentionPatients(), { range: SEP, prev: null }))!
    const got = rebaseTotals(board(now), board(base)).retention!
    expect(got.freshWd).toEqual({ cur: now.freshWd!.cur, prev: base.freshWd!.cur })
    expect(checkRetentionTotals(got)).toBe(true)
  })

  it('AC-16601.3: 비교할 합계가 요일 칸 없는 옛 것이면 비교 값 null, 지금 합계가 옛 것이면 열쇠를 만들지 않는다', () => {
    const now = totals(false)
    const { freshWd: _drop, ...old } = computeRetention(fakeInput(retentionPatients(), { range: SEP, prev: null }))!
    expect(rebaseTotals(board(now), board(old)).retention!.freshWd).toEqual({ cur: now.freshWd!.cur, prev: null })
    const { freshWd: _gone, ...oldNow } = now
    const got = rebaseTotals(board(oldNow), board(now)).retention!
    expect(Object.hasOwn(got, 'freshWd')).toBe(false)
    expect(checkRetentionTotals(got)).toBe(true)
  })
})
