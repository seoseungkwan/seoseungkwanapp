import { describe, expect, it } from 'vitest'
import type { RecallRow } from '@/types/patients'
import { recallSend } from './recallSend'

// 정기 주사 명단에서 고른 줄 → 카톡 보낼 분(spec kakao-alimtalk AC-11321.4 · 11321.5, design.md 3-7, TASK-23). 이름 · 차트번호 · 전화는 지어낸 것이다

const TODAY = '2026-12-14'
const rc = (name: string, chart: string, due: string, over: Partial<RecallRow> = {}): RecallRow => ({
  key: `r|cartilage|${chart}|${due}`,
  ruleId: 'cartilage',
  label: '연골주사',
  months: 6,
  chart,
  name,
  phone: '010-0000-3301',
  last: '2026-06-15',
  due,
  status: '',
  evidence: '양 무릎 3차',
  contacted: false,
  ...over,
})

describe('AC-11321.4 지난 분 · 앞으로 오실 분', () => {
  it('AC-11321.4 예정일이 오늘보다 앞이면 지난 예정일 안내(late), 오늘부터는 주사 예정일 안내(inj)다. 고른 차례 그대로다', () => {
    const send = recallSend([rc('가', '1', '2026-12-15'), rc('나', '2', '2026-12-13'), rc('다', '3', TODAY), rc('라', '4', '2026-10-08')], TODAY)
    expect(send.late.map((one) => one.name)).toEqual(['나', '라'])
    expect(send.soon.map((one) => one.name)).toEqual(['가', '다'])
    expect(send.items).toEqual([
      { chart: '2', day: '2026-12-13', template: 'late' },
      { chart: '4', day: '2026-10-08', template: 'late' },
      { chart: '1', day: '2026-12-15', template: 'inj' },
      { chart: '3', day: TODAY, template: 'inj' },
    ])
  })

  it('AC-11321.4 휴대폰이 아니거나 번호가 없으면 빼고 센다', () => {
    const send = recallSend([rc('가', '1', TODAY, { phone: '051-000-3311' }), rc('나', '2', TODAY, { phone: '' }), rc('다', '3', TODAY)], TODAY)
    expect(send.items.map((one) => one.chart)).toEqual(['3'])
    expect([send.noPhone, send.noChart, send.old]).toEqual([2, 0, 0])
  })

  it('AC-11321.6 서버가 받지 않는 값은 미리 빼고 센다: 차트번호가 숫자가 아님 · 예정일이 730일보다 오래됨(한 줄 때문에 모두 실패하지 않게)', () => {
    const send = recallSend([rc('가', 'c-12', TODAY), rc('나', '2', '2024-12-13'), rc('다', '3', '2024-12-14')], TODAY)
    expect(send.items).toEqual([{ chart: '3', day: '2024-12-14', template: 'late' }])
    expect([send.noPhone, send.noChart, send.old]).toEqual([0, 1, 1])
  })
})

describe('AC-11321.5 한 분께 한 통 · 보내는 값', () => {
  it('AC-11321.5 같은 분이 두 줄이면(차트번호 앞자리 0 · 빈칸이 달라도) 예정일이 이른 줄 하나다. 너무 오래된 줄은 건너뛴다', () => {
    const rows = [rc('가', '412', '2026-12-20'), rc('가', ' 0412 ', '2026-12-04', { label: '비타민D' }), rc('가', '412', '2024-01-01')]
    const send = recallSend(rows, TODAY)
    expect(send.items).toEqual([{ chart: '0412', day: '2026-12-04', template: 'late' }])
    expect([send.late.length, send.soon.length, send.old]).toEqual([1, 0, 0])
  })

  it('AC-11321.5 보내는 값은 차트번호 · 예정일 · 문구 id 세 칸뿐이다(이름 · 전화 · 근거 문구 없음)', () => {
    const { items } = recallSend([rc('문지호', '412', TODAY)], TODAY)
    expect(Object.keys(items[0]!)).toEqual(['chart', 'day', 'template'])
    expect(JSON.stringify(items)).not.toMatch(/문지호|3301|무릎/)
  })

  it('AC-11321.4 고른 줄이 없으면 모두 비어 있다', () => {
    expect(recallSend([], TODAY)).toEqual({ late: [], soon: [], noPhone: 0, noChart: 0, old: 0, items: [] })
  })
})
