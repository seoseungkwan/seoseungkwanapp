import { describe, expect, it } from 'vitest'
import type { AuditGroup, AuditMark, AuditView } from '@/types/audit'
import { REPORT_ITEMS, reportDraft, summaryOf, titleOf, wrongOf } from './report'

const TODAY = '2026-12-17'
const group = (ruleId: string, months: Record<string, number>, more: Partial<AuditGroup> = {}): AuditGroup => ({
  ruleId,
  title: `규칙표 이름 ${ruleId}`,
  message: '이렇게 고쳐요',
  basis: [],
  grade: '확인필요',
  kind: 'self',
  total: Object.values(months).reduce((sum, count) => sum + count, 0),
  months,
  last: Object.keys(months).sort().at(-1) ?? '',
  rows: [],
  ...more,
})
const view = (groups: AuditGroup[], states: Record<string, AuditView['months'][number]['state']> = { '2026-12': 'done', '2026-11': 'done', '2026-10': 'done' }): AuditView => ({
  months: Object.entries(states).map(([month, state]) => ({ month, state, visits: state === 'done' ? 10 : 0 })),
  ran: [],
  groups,
  drugs: [],
  purchase: { files: [], months: [], loose: 0 },
})
const marks = (...list: [string, AuditMark][]) => new Map(list)

describe('요약 글', () => {
  it('AC-15303.6: 걸린 항목 수와 최근 두 달에도 나온 항목 수, 걸린 수와 한 달 평균(버림)을 적는다', () => {
    const summary = summaryOf(view([group('IJ-08', { '2026-11': 9, '2026-10': 4 }), group('LA-25', { '2026-10': 1 }), group('LA-21', {}), group('US-01', { '2026-11': 50 }, { kind: 'rule' })]), TODAY)
    expect(summary.head).toBe('정부 자율점검에서 걸렸던 항목 3가지 중 2가지가 우리 의원에도 있어요')
    expect(summary.recent).toBe('이 가운데 1가지는 11월이나 12월에도 나왔어요. 먼저 멈추는 것이 좋아요.')
    expect(summary.total).toBe(14)
    expect(summary.average).toBe(4.6)
    expect(summary.missed).toBeNull()
  })

  it('AC-15303.6: 못 읽은 달을 함께 적고, 0건이어도 문제가 없다는 뜻의 글을 쓰지 않는다', () => {
    const summary = summaryOf(view([group('IJ-08', {}), group('LA-25', {})], { '2026-12': 'done', '2026-11': 'failed', '2026-10': 'failed' }), TODAY)
    expect(summary.missed).toBe('2026년 10월 · 2026년 11월은 못 읽어서 이 숫자에 없어요.')
    expect(summary.recent).toBeNull()
    expect(summary.head).toBe('살펴본 달에서는 자율점검 항목에 걸린 진료를 찾지 못했어요')
    expect(Object.values(summary).join(' ')).not.toMatch(/문제가? 없|안전|괜찮/)
  })

  it('AC-15303.6: 한 달도 못 읽었으면 아직 모른다고 적는다. 진료가 없던 달만 있으면 찾지 못한 것이다', () => {
    const zero = [group('IJ-08', {})]
    expect(summaryOf(view(zero, { '2026-12': 'failed', '2026-11': 'empty' }), TODAY)).toMatchObject({ unknown: true, head: '읽은 달이 없어 아직 알 수 없어요' })
    expect(summaryOf(view(zero, { '2026-12': 'empty' }), TODAY).unknown).toBe(false)
    expect(summaryOf(view(zero, { '2026-12': 'done', '2026-11': 'failed' }), TODAY).unknown).toBe(false)
  })

  it('AC-15303.1: 자율점검 일곱은 쉬운 이름으로, 나머지는 규칙표의 이름 그대로 보인다', () => {
    for (const ruleId of ['IJ-08', 'LA-25', 'IJ-18', 'LA-21', 'VF-01', 'IJ-10', 'LA-27']) expect(titleOf(group(ruleId, {}))).not.toContain('규칙표 이름')
    expect(titleOf(group('US-01', {}))).toBe('규칙표 이름 US-01')
  })
})

describe('자진신고서 채우기', () => {
  const groups = [group('IJ-08', { '2026-11': 2 }), group('LA-25', { '2026-09': 1, '2026-10': 1 }), group('VF-01', { '2026-10': 1 })]
  const seen = view(groups, { '2026-11': 'done', '2026-10': 'done', '2026-09': 'done' })
  const picked = marks(
    ['IJ-08|가상0001|2026-11-03', 'wrong'],
    ['IJ-08|가상0002|2026-11-20', 'wrong'],
    ['LA-25|가상0003|2026-09-14', 'wrong'],
    ['VF-01|가상0004|2026-10-02', 'ok'],
  )

  it("AC-15304.1: '잘못 청구' 줄로 신고 항목 · 내용 · 대상기간을 채우고, 차트번호와 날은 글에 넣지 않는다", () => {
    const draft = reportDraft(seen, picked)
    expect(draft).toMatchObject({ count: 3, items: ['주사료', '마취료'], period: '2026년 9월 ~ 2026년 11월' })
    expect(draft.content).toContain(`${titleOf(groups[0])}: 2건`)
    expect(draft.content).toContain(`${titleOf(groups[1])}: 1건`)
    expect(draft.content).not.toContain(titleOf(groups[2]))
    expect(JSON.stringify(draft)).not.toMatch(/가상|\d{4}-\d{2}-\d{2}/)
  })

  it('AC-15304.1: 신고 항목은 서식 제15호의 열네 가지 가운데서만 고른다(모르는 규칙은 기타)', () => {
    expect(REPORT_ITEMS).toHaveLength(14)
    const ids = ['VF-01', 'TP-03', 'XR-01', 'HD-01', 'DR-01', 'BM-01', 'CL-17']
    const all = view(ids.map((ruleId) => group(ruleId, { '2026-11': 1 })), { '2026-11': 'done' })
    const { items } = reportDraft(all, marks(...ids.map((ruleId): [string, 'wrong'] => [`${ruleId}|가상0001|2026-11-03`, 'wrong'])))
    expect(items).toEqual(['기본진료료', '검사료', '영상진단 및 방사선치료료', '이학요법료', '약제비', '기타'])
  })

  it('AC-15304.1: 지금 보는 기간 밖의 표시는 세지 않는다(세부내역 엑셀에도 없다)', () => {
    expect(wrongOf(view(groups, { '2026-11': 'done' }), picked)).toHaveLength(2)
    expect(reportDraft(view(groups, { '2026-11': 'done' }), picked)).toMatchObject({ count: 2, items: ['주사료'], period: '2026년 11월' })
  })
})
