import { describe, expect, it } from 'vitest'
import { jsonbBytes } from '@/lib/payload/jsonbText'
import { MEMO_BOOK_LIMITS, type MemoBook, type MemoBookGroup } from '@/types/memoBook'
import type { CatalogCode, CatalogKind, History, HospitalCatalog } from '@/types/precheck'
import { buildMemoBook } from './memoBook'

// 지난 메모 한 장(specs/memo-book design.md 1절, REQ-10501). 차트번호·날짜·처방 코드·이름·메모 글은 모두 지어낸 값이다

const RANGE = { from: '2025-11-01', to: '2026-11-30' }
const FOCUS = { from: '2026-11-01', to: '2026-11-30' }

const item = (code: string, kind: CatalogKind, name = `${code} 이름`): CatalogCode => ({ code, name, kind, active: true, standardCode: '' })
const CATALOG: HospitalCatalog = {
  codes: [
    item('P10', 'procedure', '가상 신경차단술'),
    item('P20', 'procedure', '가상 관절강내 주사'),
    item('D10', 'drug', '가상 국소마취제'),
    item('D20', 'drug', '가상 연골 주사약'),
    item('L10', 'lab', '가상 혈액검사'),
    item('O10', 'other', '가상 진찰료'),
  ],
  la: [],
}

/** [차트번호, 진료일, 그날 처방 코드, 그날 비트 메모] */
type Row = [chart: string, date: string, codes: string[], memo: string]

function historyOf(rows: Row[]): History {
  const history: History = new Map()
  for (const [chart, date, codes, memo] of rows) {
    const days = history.get(chart) ?? new Map<string, { codes: string[]; memo: string }>()
    days.set(date, { codes, memo })
    history.set(chart, days)
  }
  return history
}

function build(rows: Row[], options: { forbidden?: readonly string[]; catalog?: HospitalCatalog } = {}): MemoBook | null {
  return buildMemoBook({ history: historyOf(rows), catalog: options.catalog ?? CATALOG, range: RANGE, focus: FOCUS, forbidden: options.forbidden ?? [] })
}

function built(rows: Row[], options: { forbidden?: readonly string[]; catalog?: HospitalCatalog } = {}): MemoBook {
  const book = build(rows, options)
  if (!book) throw new Error('장이 없다')
  return book
}

/** 2026-01-01부터 i일 뒤 */
const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)
/** 서로 다른 차트 n명이 같은 글을 한 번씩 */
const people = (prefix: string, n: number, codes: string[], memo: string): Row[] => Array.from({ length: n }, (_, i) => [`${prefix}${i}`, day(i), codes, memo])
const keyOf = (group: MemoBookGroup) => group.codes.map((code) => code.c).join('+')
const groupOf = (book: MemoBook, key: string) => {
  const group = book.groups.find((g) => keyOf(g) === key)
  if (!group) throw new Error(`묶음 '${key}'이 없다`)
  return group
}
const allMemos = (book: MemoBook) => book.groups.flatMap((group) => group.memos)

describe('AC-10501.1 메모 글 맞추기 · 진료 수 · 환자 수', () => {
  it('AC-10501.1: \\r\\n·\\r은 \\n, 줄 끝 공백과 앞뒤 빈 줄을 지운 글끼리 한 글이고 진료 수(차트·날짜 수) · 환자 수(차트 수)를 센다', () => {
    const book = built([
      ['810001', '2026-11-02', [], 'L4,5 가상 시술 시행  \r\n좌측\r\n'],
      ['810001', '2026-11-09', [], 'L4,5 가상 시술 시행\r좌측'],
      ['810002', '2026-11-03', [], '\n  \nL4,5 가상 시술 시행\t\n좌측\n\n'],
    ])
    expect(allMemos(book)).toEqual([{ t: 'L4,5 가상 시술 시행\n좌측', v: 3, p: 2 }])
  })

  it('AC-10501.1: 줄 앞 공백과 글 가운데 빈 줄은 그대로 둔다', () => {
    const book = built(people('820', 2, [], '  들여 쓴 첫 줄\n\n셋째 줄'))
    expect(allMemos(book)).toEqual([{ t: '  들여 쓴 첫 줄\n\n셋째 줄', v: 2, p: 2 }])
  })

  it('AC-10501.1: 메모가 빈 날(공백·빈 줄뿐 포함)은 세지 않는다', () => {
    const book = built([
      ...people('830', 2, [], '가상 메모'),
      ['8300', '2026-03-01', [], ''],
      ['8301', '2026-03-02', [], '  \r\n \n'],
      ['8309', '2026-03-03', [], ''],
    ])
    expect(book.groups).toHaveLength(1)
    expect(book.groups[0]).toMatchObject({ v: 2, p: 2, once: { k: 0, v: 0 } })
    expect(book.memoVisits).toBe(2)
    expect(build([['8300', '2026-03-01', ['P10'], ''], ['8301', '2026-03-02', ['P10'], ' \r\n ']])).toBeNull()
  })

  it.each([
    '2026-11-03',
    '2026.11.03',
    '2026/11/03',
    '2026. 11. 3.',
    '2026.11.3',
    '1999-1-5',
    '26.11.03',
    '26. 11. 3.',
    '20261103',
    '2026년 11월 3일',
    '2026년11월3일',
    '26년 11월 3일',
    '26년11월3일',
  ])('AC-10501.1: 연도 든 날짜 %s는 {날짜}로 바꾼다', (form) => {
    const book = built([...people('840', 1, [], `재진 ${form} 가상 주사`), ...people('841', 1, [], `재진 ${form} 가상 주사`)])
    expect(allMemos(book).map((memo) => memo.t)).toEqual(['재진 {날짜} 가상 주사'])
  })

  it('AC-10501.1: 날짜가 다른 같은 글은 한 글이 되고, 괄호 안 · 한 글에 여럿인 날짜도 바꾼다', () => {
    const book = built([
      ['850001', '2026-10-01', [], '가상 주사(2026.10.1) 다음 2026-10-15'],
      ['850002', '2026-10-08', [], '가상 주사(2026.10.8) 다음 26.10.22.'],
    ])
    expect(allMemos(book)).toEqual([{ t: '가상 주사({날짜}) 다음 {날짜}', v: 2, p: 2 }])
  })

  it('AC-10501.1: 연도 없는 날짜 · 레벨 · 수치는 그대로 둔다', () => {
    const texts = ['11/3 재진', '11월 3일 재진', 'L4/5 가상 시술', '4/5', 'PDRN 2cc 1.5', 'K-L grade 3']
    const book = built(texts.flatMap((text, i) => people(`86${i}-`, 2, [], text)))
    expect(allMemos(book).map((memo) => memo.t).sort()).toEqual([...texts].sort())
  })

  it('AC-10501.1: 날짜를 바꾼 뒤 500자까지 자르고, 자른 글이 같으면 한 글이다', () => {
    const long = built([['870001', '2026-02-01', [], `${'가'.repeat(500)}A`], ['870002', '2026-02-02', [], `${'가'.repeat(500)}B`]])
    expect(allMemos(long)).toEqual([{ t: '가'.repeat(500), v: 2, p: 2 }])
    const dated = built(people('871', 2, [], `2026-11-03 ${'나'.repeat(495)}`))
    expect(allMemos(dated)[0].t).toBe(`{날짜} ${'나'.repeat(495)}`)
    expect(allMemos(dated)[0].t).toHaveLength(500)
  })

  it('AC-10501.1: 결과에 차트번호 · 이름 · 진료 날짜가 없고 날짜는 기간 네 값뿐이며 정해 둔 칸만 있다', () => {
    const book = built(
      [
        ['700123', '2026-11-05', ['P10'], '가상 시술 시행'],
        ['700456', '2026-11-06', ['P10'], '가상 시술 시행'],
        ['700789', '2026-10-07', ['P10'], '한 명만 쓴 가상 글'],
      ],
      { forbidden: ['가나다'] },
    )
    const text = JSON.stringify(book)
    for (const secret of ['700123', '700456', '700789', '2026-11-05', '2026-11-06', '2026-10-07', '한 명만 쓴']) expect(text).not.toContain(secret)
    expect(new Set(text.match(/\d{4}-\d{2}-\d{2}/g))).toEqual(new Set([RANGE.from, RANGE.to, FOCUS.from, FOCUS.to]))
    expect(Object.keys(book).sort()).toEqual(['extraGroups', 'focusFrom', 'focusTo', 'from', 'groups', 'memoVisits', 'to', 'v'])
    expect(book).toMatchObject({ v: 1, from: RANGE.from, to: RANGE.to, focusFrom: FOCUS.from, focusTo: FOCUS.to })
    for (const group of book.groups) {
      expect(Object.keys(group).sort()).toEqual(['codes', 'extra', 'memos', 'once', 'p', 'v'])
      expect(Object.keys(group.once).sort()).toEqual(['k', 'v'])
      for (const code of group.codes) expect(Object.keys(code).sort()).toEqual(['c', 'n'])
      for (const memo of group.memos) expect(Object.keys(memo).sort()).toEqual(['p', 't', 'v'])
    }
  })
})

describe('AC-10501.2 2명 이상 글만 글 그대로', () => {
  it('AC-10501.2: 2명 이상이 쓴 글은 보이는 줄, 1명뿐인 글은 글 없이 한 명 메모 수(글 수 · 진료 수)로만 센다', () => {
    const book = built([
      ['910001', '2026-05-01', [], '한 사람 가상 글 가'],
      ['910001', '2026-05-08', [], '한 사람 가상 글 가'],
      ['910002', '2026-05-02', [], '한 사람 가상 글 나'],
      ['910003', '2026-05-03', [], '두 사람 가상 글'],
      ['910004', '2026-05-04', [], '두 사람 가상 글'],
    ])
    expect(book.groups).toHaveLength(1)
    expect(book.groups[0]).toEqual({ codes: [], v: 5, p: 4, memos: [{ t: '두 사람 가상 글', v: 2, p: 2 }], once: { k: 2, v: 3 }, extra: 0 })
    expect(JSON.stringify(book)).not.toContain('한 사람')
  })
})

describe('AC-10501.3 개인정보가 든 2명 이상 글은 빼기', () => {
  it('AC-10501.3: 전화 · 주민번호 · 메일 모양이나 금지어(이름 · 차트번호, 띄어쓰기 · 대소문자 무시)가 든 글은 보이는 줄에도 묶음 수에도 넣지 않는다', () => {
    const bad = ['연락 010-1234-5678 가상 시술', '900101-1234567 확인', '회신 a.b@clinic.kr', '홍 길동 님 가상 주사', '차트 123456 재진', 'Kim GILDONG 재진']
    const book = built(
      [
        ...people('920-', 2, ['P10'], '가상 시술 시행'),
        ...bad.flatMap((text, i) => people(`92${i + 1}-`, 2, ['P10'], text)),
      ],
      { forbidden: ['홍길동', '123456', 'kim gildong'] },
    )
    expect(book.groups).toHaveLength(1)
    expect(book.groups[0]).toMatchObject({ v: 2, p: 2, memos: [{ t: '가상 시술 시행', v: 2, p: 2 }], once: { k: 0, v: 0 }, extra: 0 })
    expect(book.memoVisits).toBe(2)
    const text = JSON.stringify(book)
    for (const t of bad) expect(text).not.toContain(t)
  })

  it('AC-10501.3: 1명 글은 글이 나가지 않으므로 검사하지 않고 센다', () => {
    const book = built([...people('930-', 2, [], '가상 시술 시행'), ['939999', '2026-06-01', [], '연락 010-1234-5678 홍길동']], { forbidden: ['홍길동'] })
    expect(book.groups[0]).toMatchObject({ v: 3, p: 3, once: { k: 1, v: 1 } })
    expect(JSON.stringify(book)).not.toContain('010-1234-5678')
  })

  it('AC-10501.3: 금지어는 장 하나 만들 때 한 번만 다듬는다', () => {
    let reads = 0
    const forbidden = new Proxy(['홍길동'], {
      get(target, prop, receiver) {
        if (prop === '0') reads += 1
        return Reflect.get(target, prop, receiver) as unknown
      },
    })
    const book = built([...people('940-', 2, [], '가상 글 가'), ...people('941-', 2, [], '가상 글 나'), ...people('942-', 3, [], '가상 글 다'), ...people('943-', 2, [], '홍길동 가상 글')], { forbidden })
    expect(allMemos(book).map((memo) => memo.t)).toEqual(['가상 글 다', '가상 글 가', '가상 글 나'])
    expect(reads).toBe(1)
  })

  it('AC-10501.3: 보이는 글이 모두 개인정보라 빠지고 1명 글도 없으면 장이 없다', () => {
    expect(build(people('950-', 2, ['P10'], '연락 010-1234-5678'))).toBeNull()
  })
})

describe('AC-10501.4 늘 함께 나온 처방 묶음', () => {
  it('AC-10501.4: 진료 날 수 n의 ceil(0.8n) 이상 날에 나온 시술 · 약 코드가 열쇠이고 검사 · 기타 · 목록에 없는 코드는 넣지 않는다', () => {
    const rows: Row[] = Array.from({ length: 5 }, (_, i): Row => {
      const codes = ['P10', 'L10', 'O10', 'X99']
      if (i < 4) codes.push('D10') // 5일 가운데 4일 = ceil(4) 이상
      if (i < 3) codes.push('P20') // 3일은 모자람
      return [`96${i % 2}`, day(i), codes, '가상 묶음 글']
    })
    const book = built(rows)
    expect(book.groups).toHaveLength(1)
    expect(book.groups[0].codes).toEqual([
      { c: 'P10', n: '가상 신경차단술' },
      { c: 'D10', n: '가상 국소마취제' },
    ])
  })

  it('AC-10501.4: 진료 날이 3일이면 3일 모두 나와야 한다(ceil(2.4))', () => {
    const book = built([
      ['961', day(1), ['P10', 'D10'], '가상 세 날 글'],
      ['962', day(2), ['P10', 'D10'], '가상 세 날 글'],
      ['963', day(3), ['P10'], '가상 세 날 글'],
    ])
    expect(keyOf(book.groups[0])).toBe('P10')
  })

  it('AC-10501.4: 시술 먼저 · 같은 종류는 코드 차례 · 6개까지, 목록 코드는 대문자로 맞추고 첫 줄 이름을 40자까지 붙인다', () => {
    const catalog: HospitalCatalog = {
      codes: [
        item('d05', 'drug', '가상 약 다섯'),
        item('P50', 'procedure', '가상 시술 오'),
        item('p30', 'procedure', '가'.repeat(45)),
        item('P30', 'procedure', '두 번째 줄 이름'),
        item('P10', 'procedure', ''),
        item('D01', 'drug', '가상 약 하나'),
        item('P40', 'procedure', '가상 시술 사'),
        item('P20', 'procedure', '가상 시술 이'),
      ],
      la: [],
    }
    const codes = ['D05', 'P50', 'P30', 'P10', 'D01', 'P40', 'P20']
    const book = built(people('970-', 2, codes, '가상 많은 코드 글'), { catalog })
    expect(book.groups[0].codes).toEqual([
      { c: 'P10', n: '' },
      { c: 'P20', n: '가상 시술 이' },
      { c: 'P30', n: '가'.repeat(40) },
      { c: 'P40', n: '가상 시술 사' },
      { c: 'P50', n: '가상 시술 오' },
      { c: 'D01', n: '가상 약 하나' },
    ])
    expect(MEMO_BOOK_LIMITS.codes).toBe(6)
  })

  it('AC-10501.4: 같은 열쇠의 글끼리 한 묶음, 늘 함께 나온 처방이 없는 글은 빈 열쇠 묶음이다', () => {
    const book = built([
      ...people('980-', 2, ['P10', 'L10'], '가상 글 가'),
      ...people('981-', 3, ['P10'], '가상 글 나'),
      ...people('982-', 2, ['O10'], '가상 글 다'),
      ...people('983-', 2, [], '가상 글 라'),
    ])
    expect(book.groups.map(keyOf)).toEqual(['P10', ''])
    expect(groupOf(book, 'P10').memos.map((memo) => memo.t)).toEqual(['가상 글 나', '가상 글 가'])
    expect(groupOf(book, '').memos.map((memo) => memo.t)).toEqual(['가상 글 다', '가상 글 라'])
  })

  it('AC-10501.4: 서버 코드 모양(영문 대문자 · 숫자 · 점 · 줄표, 20자까지)이 아닌 목록 코드는 열쇠에 넣지 않는다', () => {
    const catalog: HospitalCatalog = { codes: [...CATALOG.codes, item('가상도수', 'procedure'), item('P_1', 'drug'), item(`P${'1'.repeat(20)}`, 'procedure'), item('P-1.A', 'procedure')], la: [] }
    const book = built(people('990-', 2, ['가상도수', 'P_1', `P${'1'.repeat(20)}`, 'P-1.A', 'P10'], '가상 코드 모양 글'), { catalog })
    expect(keyOf(book.groups[0])).toBe('P-1.A+P10')
  })
})

describe('AC-10501.5 한 명 글의 묶음 자리', () => {
  const visible: Row[] = [...people('a1-', 2, ['P10', 'P20'], '가상 글 AB'), ...people('a2-', 2, ['P10'], '가상 글 A'), ...people('a3-', 2, [], '가상 글 없음')]

  it('AC-10501.5: 글 {A,B}이고 묶음 {A,B} · {A} · {}가 있으면 {A,B}에 센다', () => {
    const book = built([...visible, ['a9', day(30), ['P10', 'P20'], '한 명 가상 글']])
    expect(groupOf(book, 'P10+P20').once).toEqual({ k: 1, v: 1 })
    expect(groupOf(book, 'P10').once).toEqual({ k: 0, v: 0 })
    expect(groupOf(book, '').once).toEqual({ k: 0, v: 0 })
  })

  it('AC-10501.5: 글 {C}이고 묶음 {A,B} · {A}만 있으면 빈 열쇠 묶음을 만들어 센다', () => {
    const book = built([...people('b1-', 2, ['P10', 'P20'], '가상 글 AB'), ...people('b2-', 2, ['P10'], '가상 글 A'), ['b9', day(30), ['D10'], '한 명 가상 글'], ['b9', day(31), ['D10'], '한 명 가상 글']])
    expect(book.groups.map(keyOf).sort()).toEqual(['', 'P10', 'P10+P20'])
    expect(groupOf(book, '')).toEqual({ codes: [], v: 2, p: 1, memos: [], once: { k: 1, v: 2 }, extra: 0 })
  })

  it('AC-10501.5: 코드 수가 같으면 진료 수(보이는 글 합) 많은 묶음, 그것도 같으면 열쇠 차례 앞 묶음', () => {
    const more = built([...people('c1-', 2, ['P10'], '가상 글 A'), ...people('c2-', 3, ['P20'], '가상 글 B'), ['c9', day(30), ['P10', 'P20'], '한 명 가상 글']])
    expect(groupOf(more, 'P20').once.k).toBe(1)
    expect(groupOf(more, 'P10').once.k).toBe(0)
    const tie = built([...people('d1-', 2, ['P10'], '가상 글 A'), ...people('d2-', 2, ['P20'], '가상 글 B'), ['d9', day(30), ['P10', 'P20'], '한 명 가상 글']])
    expect(groupOf(tie, 'P10').once.k).toBe(1)
    expect(groupOf(tie, 'P20').once.k).toBe(0)
  })

  it('AC-10501.5: 진료 수가 적어도 코드가 더 많은 묶음이 먼저다', () => {
    const book = built([...people('e1-', 2, ['P10', 'P20'], '가상 글 AB'), ...people('e2-', 9, ['P10'], '가상 글 A'), ['e9', day(30), ['P10', 'P20', 'D10'], '한 명 가상 글']])
    expect(groupOf(book, 'P10+P20').once.k).toBe(1)
    expect(groupOf(book, 'P10').once.k).toBe(0)
  })
})

describe('AC-10501.6 묶음 수와 차례', () => {
  it('AC-10501.6: 묶음 v = 보이는 글 v + 한 명 글 v, p = 그 묶음 글들의 서로 다른 차트 수', () => {
    const book = built([
      ['f-a', day(1), ['P10'], '가상 글 가'],
      ['f-b', day(2), ['P10'], '가상 글 가'],
      ['f-a', day(3), ['P10'], '가상 글 나'],
      ['f-c', day(4), ['P10'], '가상 글 나'],
      ['f-c', day(5), ['P10'], '가상 글 나'],
      ['f-a', day(6), ['P10'], '한 명 가상 글 가'],
      ['f-d', day(7), ['P10'], '한 명 가상 글 나'],
      ['f-d', day(8), ['P10'], '한 명 가상 글 나'],
    ])
    expect(book.groups).toHaveLength(1)
    expect(book.groups[0]).toMatchObject({ v: 8, p: 4, once: { k: 2, v: 3 } })
    expect(book.groups[0].memos).toEqual([
      { t: '가상 글 나', v: 3, p: 2 },
      { t: '가상 글 가', v: 2, p: 2 },
    ])
    expect(book.memoVisits).toBe(8)
  })

  it('AC-10501.6: 묶음 안 글은 진료 수 → 환자 수 → 글 차례로 줄 선다', () => {
    const book = built([
      ['g-a', day(1), [], '가상 다'],
      ['g-a', day(2), [], '가상 다'],
      ['g-b', day(3), [], '가상 다'],
      ...people('g1-', 3, [], '가상 라'),
      ...people('g2-', 2, [], '가상 마'),
      ...people('g3-', 2, [], '가상 가'),
    ])
    expect(book.groups[0].memos.map((memo) => [memo.t, memo.v, memo.p])).toEqual([
      ['가상 라', 3, 3],
      ['가상 다', 3, 2],
      ['가상 가', 2, 2],
      ['가상 마', 2, 2],
    ])
  })

  it('AC-10501.6: 묶음은 진료 수 → 열쇠 차례로 줄 선다', () => {
    const book = built([...people('h1-', 2, ['P10'], '가상 글 A'), ...people('h2-', 5, ['P20'], '가상 글 B'), ...people('h3-', 2, [], '가상 글 없음'), ...people('h4-', 2, ['D10'], '가상 글 D')])
    expect(book.groups.map(keyOf)).toEqual(['P20', '', 'D10', 'P10'])
    expect(book.groups.map((group) => group.v)).toEqual([5, 2, 2, 2])
    expect(book.memoVisits).toBe(11)
  })
})

describe('AC-10501.7 한도 · 크기 · 장 모양', () => {
  const codes = (n: number) => Array.from({ length: n }, (_, i) => `P${String(i).padStart(3, '0')}`)
  const catalogOf = (list: string[]): HospitalCatalog => ({ codes: list.map((code) => item(code, 'procedure')), la: [] })

  it('AC-10501.7: 묶음은 120개까지 싣고 넘친 묶음은 extraGroups로 센다', () => {
    const list = codes(121)
    const book = built(
      list.flatMap((code) => people(`${code}-`, 2, [code], `가상 글 ${code}`)),
      { catalog: catalogOf(list) },
    )
    expect(MEMO_BOOK_LIMITS.groups).toBe(120)
    expect(book.groups).toHaveLength(120)
    expect(book.extraGroups).toBe(1)
    expect(book.groups.map(keyOf)).toEqual(list.slice(0, 120))
    expect(book.memoVisits).toBe(240)
  })

  it('AC-10501.7: 묶음마다 보이는 글 30개까지, 넘친 글은 그 묶음 extra로 센다', () => {
    const rows = Array.from({ length: 31 }, (_, i) => people(`m${i}-`, i === 0 ? 3 : 2, ['P10'], `가상 글 ${String(i).padStart(2, '0')}`)).flat()
    const book = built(rows)
    expect(MEMO_BOOK_LIMITS.memosPerGroup).toBe(30)
    expect(book.groups[0].memos).toHaveLength(30)
    expect(book.groups[0].extra).toBe(1)
    expect(book.groups[0].memos[0].t).toBe('가상 글 00')
    expect(book.groups[0].memos.map((memo) => memo.t)).not.toContain('가상 글 30')
    expect(book.groups[0].v).toBe(63)
    expect(book.memoVisits).toBe(63)
  })

  it('AC-10501.7: 모든 보이는 글은 1,500개까지 묶음 차례대로 채운다', () => {
    const list = codes(51)
    const rows = list.flatMap((code) => Array.from({ length: 30 }, (_, i) => people(`${code}-${i}-`, 2, [code], `가상 글 ${code} ${i}`)).flat())
    const book = built(rows, { catalog: catalogOf(list) })
    expect(MEMO_BOOK_LIMITS.memos).toBe(1500)
    expect(allMemos(book)).toHaveLength(1500)
    expect(book.groups).toHaveLength(51)
    expect(book.groups.slice(0, 50).every((group) => group.memos.length === 30 && group.extra === 0)).toBe(true)
    expect(book.groups[50]).toMatchObject({ memos: [], extra: 30, v: 60 })
    expect(book.memoVisits).toBe(51 * 60)
  })

  it('AC-10501.7: jsonb 글 바이트가 1,000,000을 넘으면 진료 수가 가장 적은 글(같으면 뒤 묶음 · 뒤 글)부터 빼서 extra로 센다', () => {
    const list = codes(25)
    const text = (g: number, i: number) => `${'가'.repeat(490)}${String(g).padStart(2, '0')}-${String(i).padStart(2, '0')}`
    const rows: Row[] = []
    for (const [g, code] of list.entries()) {
      for (let i = 0; i < 30; i += 1) {
        rows.push([`k${g}-${i}-a`, day(1), [code], text(g, i)], [`k${g}-${i}-b`, day(2), [code], text(g, i)])
        if (i === 0) rows.push([`k${g}-${i}-a`, day(3), [code], text(g, i)]) // 묶음마다 첫 글만 v 3
      }
    }
    const book = built(rows, { catalog: catalogOf(list) })
    const bytes = jsonbBytes(book)
    expect(MEMO_BOOK_LIMITS.bytes).toBe(1_000_000)
    expect(bytes).toBeLessThanOrEqual(1_000_000)
    expect(bytes).toBeGreaterThan(1_000_000 - 1600) // 글 하나(약 1,500바이트)보다 더 빼지 않는다
    const kept = allMemos(book)
    expect(kept.length).toBeLessThan(750)
    expect(kept.filter((memo) => memo.v === 3)).toHaveLength(25)
    expect(book.groups.map(keyOf)).toEqual(list)
    for (const [g, group] of book.groups.entries()) {
      expect(group.memos.length + group.extra).toBe(30)
      expect(group.v).toBe(61)
      expect(group.memos.map((memo) => memo.t)).toEqual(Array.from({ length: group.memos.length }, (_, i) => text(g, i)))
    }
    const trimmed = book.groups.map((group) => group.extra)
    const first = trimmed.findIndex((extra) => extra > 0)
    expect(first).toBeGreaterThan(0)
    expect(trimmed.slice(0, first).every((extra) => extra === 0)).toBe(true)
    expect(trimmed.slice(first + 1).every((extra) => extra === 29)).toBe(true)
    expect(book.memoVisits).toBe(25 * 61)
  })

  it('AC-10501.7: 장 모양은 { v: 1, from, to, focusFrom, focusTo, memoVisits, groups, extraGroups }이고 memoVisits는 실은 묶음 v의 합이다', () => {
    const book = built([...people('n1-', 2, ['P10'], '가상 글 A'), ...people('n2-', 3, [], '가상 글 B'), ['n9', day(40), ['P10'], '한 명 가상 글']])
    expect(book).toEqual({
      v: 1,
      from: RANGE.from,
      to: RANGE.to,
      focusFrom: FOCUS.from,
      focusTo: FOCUS.to,
      memoVisits: 6,
      extraGroups: 0,
      groups: [
        { codes: [], v: 3, p: 3, memos: [{ t: '가상 글 B', v: 3, p: 3 }], once: { k: 0, v: 0 }, extra: 0 },
        { codes: [{ c: 'P10', n: '가상 신경차단술' }], v: 3, p: 3, memos: [{ t: '가상 글 A', v: 2, p: 2 }], once: { k: 1, v: 1 }, extra: 0 },
      ],
    })
  })

  it('AC-10501.7: 실은 묶음이 없으면 장을 만들지 않는다(null)', () => {
    expect(build([])).toBeNull()
    expect(build([['p1', day(1), ['P10'], '']])).toBeNull()
  })

  it('AC-10501.7: 1명 글뿐이어도 빈 열쇠 묶음에 세어 장을 만든다', () => {
    const book = built([['q1', day(1), ['P10'], '한 명 가상 글']])
    expect(book.groups).toEqual([{ codes: [], v: 1, p: 1, memos: [], once: { k: 1, v: 1 }, extra: 0 }])
    expect(book.memoVisits).toBe(1)
  })
})
