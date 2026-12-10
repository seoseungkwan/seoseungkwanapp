import { describe, expect, it } from 'vitest'
import { BOARD_ITEMS, BOARD_TEMPLATES, itemById } from '@/components/stats/board/registry'
import {
  chooseTemplate,
  dayText,
  isChanged,
  matchItems,
  moreMonths,
  pickItems,
  pickMonth,
  PREVIEW_CTX,
  previewSections,
  rangeText,
  savedMap,
  sortItems,
  startReport,
  templateItems,
  templateOf,
  toggleItem,
} from './templates'

// 보고 탭 상태(spec stats-board REQ-10021, TASK-9): 틀 · 고른 항목 · 보고 기간을 순수 함수로 다룬다.
// 고른 항목은 늘 통계 탭 차례(항목 목록 차례)로 둔다. 숫자·이름은 모두 지어낸 값이다

const ORDER = BOARD_ITEMS.map((item) => item.id)
const MONTHLY = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!
const byOrder = (ids: readonly string[]) => [...ids].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))

describe('AC-10021.1 startReport: 처음 틀', () => {
  it('AC-10021.1: 저장된 틀이 없으면 월말 원장님 보고 15개 · 지난달 · 직접 기간 없음이다', () => {
    const state = startReport({})
    expect(state.tpl).toBe('monthly')
    expect(state.per).toBe('last')
    expect(state.custom).toBeNull()
    expect(state.items).toHaveLength(15)
    expect(state.items).toEqual(byOrder(MONTHLY.items))
  })

  it('AC-10021.1: 미리 보기 거르기는 처방 전체 · 원장님 전체 · 지난 기간 비교다', () => {
    expect(PREVIEW_CTX).toEqual({ doc: null, rx: { kind: 'all' }, cmp: 'prev' })
  })

  it('AC-10021.1: 틀 6개는 항목 목록의 틀 그대로다(이름 · 기본 기간)', () => {
    expect(templateOf('monthly')).toBe(MONTHLY)
    expect(templateOf('weekly').name).toBe('주간 회의')
    expect(templateOf('weekly').per).toBe('this')
  })
})

describe('AC-10021.3 sortItems: 통계 탭 차례', () => {
  it('AC-10021.3: 고른 항목은 통계 탭 차례(탭 → 묶음 → 표)로 서고, 겹친 것 · 없는 항목은 빠진다', () => {
    expect(sortItems(['c93', 'c1', 'c18', 'c1', 'c73', 'c999', 'cRX'])).toEqual(['c1', 'c18', 'cRX', 'c93'])
  })
})

describe('AC-10021.4 저장된 틀 · 바뀜', () => {
  it('AC-10021.4: 저장된 틀은 기본 항목 대신 쓰인다(통계 탭 차례, 목록에서 빠진 항목은 버림)', () => {
    const saved = savedMap([{ tpl: 'monthly', items: ['c18', 'c1', 'c73'] }])
    expect(templateItems('monthly', saved)).toEqual(['c1', 'c18'])
    expect(templateItems('weekly', saved)).toEqual(byOrder(templateOf('weekly').items))
    expect(startReport(saved).items).toEqual(['c1', 'c18'])
  })

  it('AC-10021.4: 빈 목록으로 저장된 틀은 빈 고름이다', () => {
    expect(templateItems('monthly', savedMap([{ tpl: 'monthly', items: [] }]))).toEqual([])
  })

  it('AC-10021.4: 바뀜 = 고른 것이 틀(저장된 틀 먼저)과 다를 때다. 차례는 보지 않는다', () => {
    const start = startReport({})
    expect(isChanged(start, {})).toBe(false)
    const fewer = toggleItem(start, 'c93')
    expect(isChanged(fewer, {})).toBe(true)
    expect(isChanged(fewer, { monthly: [...fewer.items].reverse() })).toBe(false)
    expect(isChanged(toggleItem(fewer, 'c93'), {})).toBe(false)
  })
})

describe('AC-10021.1 chooseTemplate: 틀 고르기', () => {
  it('AC-10021.1 · AC-10032.3: 틀을 고르면 그 틀 항목과 기본 기간(주간 회의만 이번 달)이 되고 직접 기간은 지운다', () => {
    const weekly = chooseTemplate('weekly', {})
    expect(weekly).toEqual({ tpl: 'weekly', items: byOrder(templateOf('weekly').items), per: 'this', custom: null, month: null })
    expect(chooseTemplate('marketing', {}).per).toBe('last')
    // 주간 회의 6개(비트 예약 안 옴률 95는 12-05 뺌, 치료사 61 · 64는 REQ-10032로 뺌)
    expect(weekly.items).toHaveLength(6)
    expect(weekly.items).not.toContain('c95')
    expect(weekly.items).not.toContain('c61')
    expect(weekly.items).not.toContain('c64')
    expect(chooseTemplate('injweek', { injweek: ['c56'] }).items).toEqual(['c56'])
  })

  it('AC-10032.3: 저장된 틀에 남은 61~67은 읽을 때 버린다(목록에 없는 id)', () => {
    const saved = savedMap([{ tpl: 'weekly', items: ['c61', 'c72', 'c62', 'c63', 'c64', 'c18', 'c65', 'c66', 'c67'] }])
    expect(templateItems('weekly', saved)).toEqual(['c72', 'c18'])
    expect(chooseTemplate('weekly', saved).items).toEqual(['c72', 'c18'])
    for (const id of ['c61', 'c62', 'c63', 'c64', 'c65', 'c66', 'c67']) expect(toggleItem(startReport({}), id)).toEqual(startReport({}))
  })
})

describe('AC-10021.2·AC-10021.5 고르기 · 빼기', () => {
  it('AC-10021.5: toggleItem은 넣으면 통계 탭 차례 자리에, 다시 부르면 뺀다(없는 항목은 그대로)', () => {
    const start = startReport({})
    const added = toggleItem(start, 'c42')
    expect(added.items).toEqual(byOrder([...MONTHLY.items, 'c42']))
    expect(toggleItem(added, 'c42').items).toEqual(start.items)
    expect(toggleItem(start, 'c999')).toEqual(start)
  })

  it('AC-10021.2: pickItems는 여럿을 한꺼번에 넣고 뺀다(모두 · 모두 빼기 · 묶음 칸)', () => {
    const start = startReport({})
    expect(pickItems(start, ORDER, true).items).toEqual(ORDER)
    expect(pickItems(start, ORDER, false).items).toEqual([])
    expect(pickItems(start, ['c1', 'c5', 'c15'], false).items).toEqual(byOrder(MONTHLY.items.filter((id) => id !== 'c1' && id !== 'c5')))
    // 틀 · 기간은 그대로
    expect(pickItems(start, ['c42'], true)).toMatchObject({ tpl: 'monthly', per: 'last', custom: null })
  })
})

describe('AC-10021.2 matchItems: 항목 찾기', () => {
  it('AC-10021.2 · AC-10032.1 · AC-10907.1: 빈 글이면 89개 모두다', () => {
    expect(matchItems('')).toHaveLength(89)
    expect(matchItems('   ')).toHaveLength(89)
  })

  it('AC-10021.2: 카드 이름이나 탭 이름에 그 글이 든 항목이다(앞뒤 빈칸 무시 · 영문 대소문자 무시)', () => {
    const ids = matchItems(' 재방문 ').map((item) => item.id)
    expect(ids).toContain('c28') // 신환이 다시 오나요? — 탭 이름 '재방문·끊김'
    expect(ids).toContain('c53b') // 원장님별 신환 재방문(원장님 탭)
    expect(ids).toContain('c40') // 안 온 예약 뒤 다시 옴 — 탭 이름 '재방문·끊김'
    expect(ids).not.toContain('c1')
    expect(matchItems('block').map((item) => item.id)).toEqual(['c51']) // 원장님별 Block·물리치료 받은 내원
    expect(matchItems('없는 항목 이름')).toEqual([])
  })
})

describe('AC-10021.3 previewSections: 미리 보기 묶음 · 줄', () => {
  it('AC-10021.3: 고른 것이 있는 묶음만 통계 탭 차례로, 작은·중간 카드는 둘씩 · 큰 카드는 한 줄 · 혼자 남으면 한 줄이다', () => {
    const sections = previewSections(MONTHLY.items)
    expect(sections.map((section) => `${section.tabName} · ${section.group.name}`)).toEqual([
      '요약 · 알림·목표',
      '요약 · 흐름·비교·자료 확인',
      '매출 · 한눈에',
      '매출 · 매출 나눠 보기',
      '매출 · 왜 달라졌나·언제 많나',
      '환자 · 신환·내원',
      '재방문·끊김 · 재방문',
      '재방문·끊김 · 끝까지 다니나',
      '재방문·끊김 · 다니는 환자·끊긴 환자',
      '원장님 · 환자·매출',
      '운영·예약 · 예약',
    ])
    const rows = Object.fromEntries(sections.map((section) => [section.group.id, section.rows.map((row) => row.map((item) => item.id))]))
    expect(rows.r1).toEqual([['c1', 'c5'], ['c2']])
    expect(rows.r2).toEqual([['c3', 'c4']])
    expect(rows.p1).toEqual([['c18'], ['c19']])
    expect(rows.s1).toEqual([['c85']])
    expect(sections.flatMap((section) => section.rows.flat()).length).toBe(15)
  })

  it('AC-10021.3: 큰 카드 앞에 쌓인 카드는 큰 카드 앞에서 짝을 짓고, 셋이면 마지막은 한 줄이다', () => {
    // 매출 한눈에: c1 S · c5 S · c15 S · c2 L
    const [section] = previewSections(['c2', 'c15', 'c5', 'c1'])
    expect(section!.rows.map((row) => row.map((item) => item.id))).toEqual([['c1', 'c5'], ['c15'], ['c2']])
    expect(section!.tab).toBe('revenue')
    expect(itemById('c2')!.size).toBe('L')
  })

  it('AC-10021.3: 하나도 없으면 빈 목록이다', () => {
    expect(previewSections([])).toEqual([])
  })
})

describe('AC-10028.1 moreMonths: 다른 달 고르기 목록', () => {
  it('AC-10028.1: 지난달 앞 10달이 새 달부터 {YYYY}년 {M}월이고, 저장본 board가 없는 달은 saved = false다', () => {
    const list = moreMonths('2026-12-05', ['2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02'])
    expect(list.map((one) => one.month)).toEqual(['2026-10', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01'])
    expect(list.map((one) => one.name)).toEqual(['2026년 10월', '2026년 9월', '2026년 8월', '2026년 7월', '2026년 6월', '2026년 5월', '2026년 4월', '2026년 3월', '2026년 2월', '2026년 1월'])
    expect(list.filter((one) => !one.saved).map((one) => one.month)).toEqual(['2026-01'])
  })

  it('AC-10028.1: 해를 넘기는 달도 이어지고, 이번 달 · 지난달 · 목록 밖 저장 달은 넣지 않는다', () => {
    const list = moreMonths('2026-02-10', ['2026-02', '2026-01', '2025-12', '2025-03', '2025-02'])
    expect(list.map((one) => one.month)).toEqual(['2025-12', '2025-11', '2025-10', '2025-09', '2025-08', '2025-07', '2025-06', '2025-05', '2025-04', '2025-03'])
    expect(list[0]!.name).toBe('2025년 12월')
    expect(list.filter((one) => one.saved).map((one) => one.month)).toEqual(['2025-12', '2025-03'])
  })

  it('AC-10028.1: 저장된 달이 없으면 열 달 모두 고를 수 없다', () => {
    expect(moreMonths('2026-12-05', []).every((one) => !one.saved)).toBe(true)
  })
})

describe('AC-10028.2 pickMonth: 다른 달을 고른 상태', () => {
  it('AC-10028.2: 달을 고르면 per = month · 그 달이고 틀 · 고른 항목은 그대로다', () => {
    const start = startReport({})
    expect(start.month).toBeNull()
    const october = pickMonth(start, '2026-10')
    expect(october).toEqual({ ...start, per: 'month', month: '2026-10' })
  })

  it('AC-10028.2: 틀을 고르면 그 틀 기간으로 돌아가고 고른 달은 지운다', () => {
    const october = pickMonth(startReport({}), '2026-10')
    expect(chooseTemplate('weekly', {})).toMatchObject({ per: 'this', month: null })
    expect(chooseTemplate(october.tpl, {})).toMatchObject({ per: 'last', month: null })
  })

  it('AC-10028.2: 달 모양이 아닌 글이면 그대로 둔다', () => {
    const start = startReport({})
    expect(pickMonth(start, '')).toBe(start)
    expect(pickMonth(start, '2026-13')).toBe(start)
  })
})

describe('AC-10021.3 기간 글', () => {
  it('AC-10021.3: 범위는 M/D–M/D, 하루는 M/D (요일)이다', () => {
    expect(rangeText({ from: '2026-11-01', to: '2026-11-30' })).toBe('11/1–11/30')
    expect(rangeText({ from: '2026-12-01', to: '2026-12-04' })).toBe('12/1–12/4')
    expect(dayText('2026-12-05')).toBe('12/5 (토)')
    expect(dayText('2026-11-30')).toBe('11/30 (월)')
    expect(dayText('2026-12-06')).toBe('12/6 (일)')
  })
})
