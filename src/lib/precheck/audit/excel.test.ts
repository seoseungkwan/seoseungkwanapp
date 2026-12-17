import { read, utils } from 'xlsx'
import { describe, expect, it } from 'vitest'
import { NEW_ITEM } from '@/lib/audit/own'
import type { AuditView } from '@/types/audit'
import type { OwnItem } from '@/types/auditOwn'
import { drugWorkbook, riskWorkbook } from './excel'
import type { AuditHit, MonthScan } from './scan'

const hit = (ruleId: string, date: string, more: Partial<AuditHit['row']> = {}, kind: AuditHit['kind'] = 'self'): AuditHit => ({
  ruleId, title: '관절강내주사 + 관절천자', message: '고치세요', basis: [], grade: '확인필요', kind,
  row: { key: `${ruleId}|900001|${date}`, date, chart: '000012', name: '가상환자1', detail: 'KK090 + C8020', ...more },
})
const scan = (hits: AuditHit[]): MonthScan => ({ visits: 1, ran: [], hits, uses: [], names: new Map() })
const open = (bytes: ArrayBuffer) => {
  const book = read(bytes, { type: 'array' })
  const sheet = book.Sheets[book.SheetNames[0]]
  return { sheet, rows: utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' }) }
}

describe('걸린 것 엑셀', () => {
  const scans = new Map([
    ['2026-10', scan([hit('IJ-08', '2026-10-09'), hit('IJ-08', '2026-10-02')])],
    ['2026-09', scan([...Array(400)].map((_, i) => hit('IJ-08', '2026-09-01', { key: `IJ-08|${i}|2026-09-01` })))],
    ['2026-08', scan([hit('IJ-08', '2026-08-01')])],
  ])
  const marks: [string, 'ok' | 'wrong'][] = [['IJ-08|900001|2026-10-09', 'wrong'], ['IJ-08|900001|2026-10-02', 'ok']]

  it('AC-15303.5: 고른 달의 모든 걸린 줄과 표시가 든다(화면의 300건을 넘어도)', () => {
    const { rows } = open(riskWorkbook(scans, ['2026-10', '2026-09'], marks))
    expect(rows).toHaveLength(402)
    expect(rows[0]).toEqual({ 구분: '자율점검 항목', 항목: '관절강내주사 + 관절천자', 진료일: '2026-10-09', 차트번호: '000012', 이름: '가상환자1', '걸린 내용': 'KK090 + C8020', 표시: '잘못 청구', '고치는 법': '고치세요' })
    expect(rows.slice(1, 3).map((row) => row.표시)).toEqual(['문제 없음', ''])
  })

  it('AC-15304.3: 세부내역은 잘못 청구로 표시한 줄만 들고 금액 칸은 비어 있다', () => {
    const { rows } = open(riskWorkbook(scans, ['2026-10', '2026-09'], marks, 'wrong'))
    expect(rows).toEqual([{ 진료일: '2026-10-09', 차트번호: '000012', 이름: '가상환자1', 항목: '관절강내주사 + 관절천자', '걸린 내용': 'KK090 + C8020', 금액: '' }])
  })

  it('AC-15603.4: 더한 항목은 지금 이름 · 메모로 들고 뺀 항목은 들지 않는다', () => {
    const own = (ruleId: string) => hit(ruleId, '2026-10-09', { key: `${ruleId}|900001|2026-10-09` }, 'own')
    const mine = new Map([['2026-10', scan([own('own-a1'), own('own-b1')])]])
    const items: OwnItem[] = [{ ...NEW_ITEM, id: 'own-a1', name: '새 이름', memo: '내 메모' }]
    expect(open(riskWorkbook(mine, ['2026-10'], [], undefined, items)).rows).toMatchObject([{ 구분: '내가 더한 항목', 항목: '새 이름', '고치는 법': '내 메모' }])
    expect(open(riskWorkbook(mine, ['2026-10'], [['own-a1|900001|2026-10-09', 'wrong'], ['own-b1|900001|2026-10-09', 'wrong']], 'wrong', items)).rows).toMatchObject([{ 항목: '새 이름' }])
  })

  it('AC-15303.5: = + - @로 시작하는 글자가 수식으로 풀리지 않는다', () => {
    for (const name of ['=1+1', '+1', '-1', '@SUM(A1)']) {
      const { sheet } = open(riskWorkbook(new Map([['2026-10', scan([hit('IJ-08', '2026-10-09', { name })])]]), ['2026-10'], []))
      expect(sheet.E2).toMatchObject({ t: 's', v: name })
      expect(sheet.E2.f).toBeUndefined()
    }
  })
})

describe('주사약 엑셀', () => {
  it('AC-15305.6: 약마다 · 달마다 산 것 · 청구한 것과 결과가 든다. 산 것이 없으면 견주지 않는다', () => {
    const drug = (key: string, name: string, bought: Record<string, number>, claimed: Record<string, number>, unread = 0) => ({ key, name, cls: 'contrast' as const, bought, claimed, unread })
    const view: Pick<AuditView, 'drugs'> = { drugs: [drug('a', '=가상영상주', { '2026-10': 2 }, { '2026-10': 25, '2026-09': 1 }, 2), drug('b', '가상마취주', { '2026-10': 5 }, { '2026-10': 5 }), drug('c', '가상호르몬주', {}, { '2026-10': 5 })] }
    const { sheet, rows } = open(drugWorkbook(view, ['2026-10', '2026-09'], [['a', { start: 3, pack: 10 }]]))
    expect(rows[0]).toEqual({
      주사약: '=가상영상주', 갈래: '조영제', '시작할 때 남은 것': 3, '한 포장에 든 수': 10,
      '2026-09 산 것': 0, '2026-09 청구한 것': 1, '2026-10 산 것': 20, '2026-10 청구한 것': 25,
      '산 것': 20, '청구한 것': 26, '남아야 할 것': -3, 결과: '청구가 더 많음', '수량을 못 읽은 청구 줄': 2,
    })
    expect(rows.map((row) => row.결과)).toEqual(['청구가 더 많음', '모자라지 않음', '산 기록 없음'])
    expect(sheet.A2).toMatchObject({ t: 's', v: '=가상영상주' })
  })
})
