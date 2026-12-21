import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { BoardTabId, ItemId, ItemSize, SummaryCell, TemplateId } from '@/types/statsBoard'
import {
  BOARD_GROUPS,
  BOARD_ITEMS,
  BOARD_TABS,
  BOARD_TEMPLATES,
  REPORT_TAB,
  SOURCE_NAME,
  SUMMARY_CELLS,
  cellName,
  groupsOf,
  itemById,
  itemsOf,
} from './registry'

// 항목 목록(stats-board REQ-10001)을 승인 시안 메모(notes.md)와 줄마다 견준다. 메모를 고치면 이 시험이 목록을 따라오게 한다.
// 12-05 쉬운 말(REQ-10034)로 바뀐 글은 design.md §19 표 가운데 근거가 registry.ts인 줄의 '바꿀 글'이 이기고,
// 치료사 묶음(d3 · 61~67)은 REQ-10032로 뺐다 → notes.md 줄에 §19 바꿀 글을 얹고 치료사 줄을 뺀 것과 목록을 견준다
const read = (path: string) => readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), 'utf8')
const NOTES = read('docs/mockups/stats-board/notes.md')
const DESIGN = read('specs/stats-board/design.md')

/** '## 제목' 줄부터 다음 '## ' 줄 앞까지 */
function section(title: string): string {
  const start = NOTES.indexOf(`\n## ${title}`)
  if (start < 0) throw new Error(`notes.md에 '${title}' 절이 없다`)
  const rest = NOTES.slice(start + 1)
  const end = rest.indexOf('\n## ', 3)
  return end < 0 ? rest : rest.slice(0, end)
}

/** 굵은 글 '**제목**' 아래 '- ' 줄들(다음 빈 줄 뒤 굵은 글이나 절이 나오기 전까지) */
function bullets(body: string, bold: string): string[] {
  const lines = body.split('\n')
  const at = lines.findIndex((line) => line.trim() === `**${bold}**`)
  if (at < 0) throw new Error(`'**${bold}**'가 없다`)
  const out: string[] = []
  for (const line of lines.slice(at + 1)) {
    if (line.startsWith('- ')) out.push(line.slice(2))
    else if (line.startsWith('**') || line.startsWith('#')) break
  }
  return out
}

type NoteRow = {
  tab: string
  group: string
  title: string
  cat: string
  size: string
  status: string
  source: string
  rx: boolean
  doc: boolean
  bit: boolean
}

const TAB_HEAD = /^### (.+) \((\d+)개\)$/

function noteRows(): NoteRow[] {
  const rows: NoteRow[] = []
  let tab = ''
  for (const line of section('탭마다 카드 목록').split('\n')) {
    const head = TAB_HEAD.exec(line.trim())
    if (head !== null) {
      tab = head[1]
      continue
    }
    if (tab === '' || !line.startsWith('|')) continue
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    if (cells.length !== 9 || cells[0] === '묶음' || /^-+$/.test(cells[0])) continue
    const [group, title, cat, size, status, source, rx, doc, bit] = cells
    rows.push({ tab, group, title, cat, size, status, source, rx: rx === '○', doc: doc === '○', bit: bit === '비트' })
  }
  return rows
}

// ── 치료사 묶음 빼기(REQ-10032): notes.md 원장님·치료사 표의 '치료사' 줄 7개 = 61~67 ──
const GONE_GROUP = '치료사'
const GONE: readonly ItemId[] = ['c61', 'c62', 'c63', 'c64', 'c65', 'c66', 'c67']
const GONE_TITLES = noteRows()
  .filter((row) => row.group === GONE_GROUP)
  .map((row) => row.title)
/** notes.md 줄 가운데 남은 89개(new-stay c102 포함) */
const liveNoteRows = () => noteRows().filter((row) => row.group !== GONE_GROUP)

// ── design.md §19 쉬운 말 표 가운데 근거가 registry.ts인 줄 ──
type SpecRow = { part: 'A' | 'B' | 'C'; card: string; place: string; now: string; next: string }

const unquote = (text: string) => text.replace(/^`([^`]*)`$/, '$1')

function specRows(): SpecRow[] {
  const start = DESIGN.indexOf('\n## 19.')
  const end = DESIGN.indexOf('\n## 20.')
  if (start < 0 || end < start) throw new Error('design.md에 §19 표가 없다')
  const rows: SpecRow[] = []
  let part: SpecRow['part'] | null = null
  for (const line of DESIGN.slice(start, end).split('\n')) {
    const head = /^### §19-([ABC]) /.exec(line)
    if (head !== null) {
      part = head[1] as SpecRow['part']
      continue
    }
    if (part === null || !line.startsWith('|')) continue
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    if (cells.length !== 5 || !/registry\.ts/.test(cells[4])) continue
    rows.push({ part, card: cells[0], place: cells[1], now: unquote(cells[2]), next: unquote(cells[3]) })
  }
  return rows
}

const SPEC = specRows()
const CARD_HEAD = /^c?(\d+[a-d]?|RX)$/
/** 카드 줄이면 항목 id('7' → c7 · 'c53a' · 'cRX'), 아니면 null */
function idOf(row: SpecRow): ItemId | null {
  const head = row.card.split(' ')[0] ?? ''
  if (!CARD_HEAD.test(head)) return null
  return head.startsWith('c') ? head : `c${head}`
}
/** 카드 줄 칸 이름 = '{번호} {옛 제목}' */
const oldTitleOf = (row: SpecRow) => row.card.slice(row.card.indexOf(' ') + 1)
const isTabRow = (row: SpecRow) => row.card.startsWith('(탭)')
const isCardRow = (row: SpecRow) => idOf(row) !== null
const isCellRow = (row: SpecRow) => !isCardRow(row) && row.place === '칸 이름'
const isGroupRow = (row: SpecRow) => !isCardRow(row) && !isTabRow(row) && row.place === '제목'
const groupIdOf = (row: SpecRow) => /\b([a-z]\d)\b/.exec(row.card)?.[1] ?? ''
const tabIdOf = (row: SpecRow) => row.card.split(' ')[1] ?? ''

// notes.md의 옛 탭 이름(BOARD_TABS 차례) · 위 칸 줄 이름 앞머리('원장님 위 칸 3')
const TAB_IDS: readonly BoardTabId[] = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops']
const NOTE_TAB: Readonly<Record<BoardTabId, string>> = {
  summary: '요약',
  revenue: '매출',
  patients: '환자',
  retention: '재방문·이탈',
  rx: '진료·처방',
  people: '원장님·치료사',
  ops: '운영·예약',
}
const CELL_ROW_TAB: Readonly<Record<BoardTabId, string>> = { ...NOTE_TAB, people: '원장님' }
function cellTabOf(row: SpecRow): BoardTabId {
  const label = row.card.replace(/^\(위 칸\) /, '')
  const tab = TAB_IDS.find((id) => label.startsWith(CELL_ROW_TAB[id]))
  if (tab === undefined) throw new Error(`위 칸 줄의 탭을 모른다: ${row.card}`)
  return tab
}
// AC-10034.4 탭 이름(원장님 = AC-10032.1)
const NEW_TAB: Readonly<Record<BoardTabId, string>> = {
  summary: '요약',
  revenue: '매출',
  patients: '환자',
  retention: '재방문·끊김',
  rx: '진료·처방',
  people: '원장님',
  ops: '운영·예약',
}
const newTabOfNote = (name: string) => NEW_TAB[TAB_IDS.find((id) => NOTE_TAB[id] === name) ?? 'summary']

/** 옛 카드 제목 → §19 바꿀 제목 */
const TITLE_NEXT = new Map(SPEC.filter((row) => isCardRow(row) && row.place === '제목').map((row) => [oldTitleOf(row), row.next]))
const newTitle = (old: string) => TITLE_NEXT.get(old) ?? old
/** 그 항목의 옛 제목(notes.md 이름) */
const oldTitle = (id: ItemId) => SPEC.find((row) => idOf(row) === id && row.place === '제목')?.now ?? itemById(id)?.title ?? ''
/** (탭 id, 옛 묶음 이름) → §19 바꿀 묶음 이름 */
function newGroupName(tab: BoardTabId, old: string): string {
  const row = SPEC.filter(isGroupRow).find((one) => one.now === old && BOARD_GROUPS.find((group) => group.id === groupIdOf(one))?.tab === tab)
  return row?.next ?? old
}

const SIZE_WORD: Record<ItemSize, string> = { S: '작은', M: '중간', L: '큰' }
const tabName = (id: BoardTabId) => BOARD_TABS.find((tab) => tab.id === id)?.name
const groupName = (id: string) => BOARD_GROUPS.find((group) => group.id === id)?.name
const byOldTitle = (title: string) => BOARD_ITEMS.find((item) => oldTitle(item.id) === title)

// new-stay AC-10905.1 [?] 글(시안 docs/mockups/new-stay 글 그대로)
const STAY_HOW =
  '환자가 병원에 와서 수납을 마칠 때까지 몇 분 있었는지 신환·90일초진·재진으로 나눠 봐요(줄면 좋아요). 비트 접수 시각부터 그 내원의 마지막 수납 시각까지 잰 시간을 줄 세운 가운데값이에요(절반은 이보다 빨리 갔어요). 볼 처방 코드를 고르면 그 코드가 든 내원만 세고, 뺄 처방 코드가 든 내원은 볼 코드가 있어도 빼요.'

// 요구사항 '시안과 다르게 정한 것' 5 · 9의 [?] 글(73 · 12 · 68 · 90 · 95는 사용자 지시로 뺌, 66은 REQ-10032로 뺌)
const HOW_CHANGED: Record<string, (notes: string) => string> = {
  c39: () => '예약 탭에 잡힌 예약 날 ±3일 안에 그 환자가 온 몫이에요.',
  c92: (notes) => notes.replace('9곳', '{n}곳'),
  // AC-10037.9: 점 그림을 문장으로 바꿔 '노란 점' 말을 뺌
  c101: () => '진료한 날마다 내원·매출 숫자가 다 저장됐는지 봐요. 빠진 날이 있으면 그 날짜를 적어 줘요.',
  // AC-10905.1: 102 [?] 글은 new-stay 시안 글(notes.md 줄은 짧은 설명)
  c102: () => STAY_HOW,
}

// stats-restore(통계 판에 옛 통계 화면 기능 되살리기)가 바꾼 것 — notes.md · §19 표(stats-board 시안 · 설계)는 옛 글 그대로라 그 위에 얹어 견준다
// AC-17711.2 71 [?] 글 · AC-17709.4 6 크기 · AC-17712.1 월간 보고서 틀 끝에 다섯 장
const HOLIDAY_HOW = '연휴 전날·다음 날에 환자가 평소보다 많이 오는지 봐요. 그런 날의 하루 평균 내원을 평소 날과 견주고, 연휴는 공휴일이나 병원 휴진일이 든 쉬는 날을 세요.'
const RESTORE_HOW: Partial<Record<ItemId, string>> = { c71: HOLIDAY_HOW }
const RESTORE_SIZE: Partial<Record<ItemId, ItemSize>> = { c6: 'M' }
const MONTHREPORT_ADDED: readonly ItemId[] = ['c6', 'c85', 'c21', 'c31', 'c93']
const RESTORE_TEMPLATE: Partial<Record<TemplateId, readonly ItemId[]>> = { monthreport: MONTHREPORT_ADDED }

describe('AC-10001.1 항목 목록: 89개 · id 겹침 없음 · 탭별 수', () => {
  it('AC-10001.1 · AC-10032.1 · AC-10905.1: 모두 89개(c102 더함)이고 id가 겹치지 않으며 DB 항목 모양(c + 숫자[a-d] 또는 cRX)이다', () => {
    expect(BOARD_ITEMS).toHaveLength(89)
    const ids = BOARD_ITEMS.map((item) => item.id)
    expect(new Set(ids).size).toBe(89)
    for (const id of ids) expect(id).toMatch(/^c([0-9]{1,3}[a-d]?|RX)$/)
  })

  it('AC-10001.1 · AC-10032.1 · AC-10905.1: 탭 차례와 탭별 수는 요약 8 · 매출 16 · 환자 15 · 재방문·끊김 14 · 진료·처방 9 · 원장님 15 · 운영·예약 12이다', () => {
    const counts = BOARD_TABS.map((tab) => [tab.name, itemsOf(tab.id).length])
    expect(counts).toEqual([
      ['요약', 8],
      ['매출', 16],
      ['환자', 15],
      ['재방문·끊김', 14],
      ['진료·처방', 9],
      ['원장님', 15],
      ['운영·예약', 12],
    ])
    // notes.md 탭 머리 수에서 치료사 줄을 뺀 수
    const notes = liveNoteRows()
    expect(counts).toEqual(TAB_IDS.map((id) => [NEW_TAB[id], notes.filter((row) => row.tab === NOTE_TAB[id]).length]))
    expect(BOARD_TABS.map((tab) => tab.id)).toEqual(['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops'])
    expect(REPORT_TAB).toEqual({ id: 'report', name: '보고' })
  })

  it('AC-10001.1: 뺀 항목 — 대기·머문 시간(73) · 남은 미수금 잔액(12) · 비트 시행 치료사(68) · 다음 달 예상 내원(90) · 비트 예약 안 옴률(95)은 항목 · 위 4칸 · 틀 어디에도 없다', () => {
    for (const id of ['c73', 'c12', 'c68', 'c90', 'c95'] as const) {
      expect(itemById(id)).toBeUndefined()
      expect(Object.values(SUMMARY_CELLS).flat().map((cell) => cell.item)).not.toContain(id)
      expect(BOARD_TEMPLATES.flatMap((tpl) => tpl.items)).not.toContain(id)
    }
  })

  it('AC-10001.1: itemById · itemsOf · groupsOf가 목록과 같은 것을 준다', () => {
    for (const item of BOARD_ITEMS) expect(itemById(item.id)).toBe(item)
    for (const tab of BOARD_TABS) {
      const groups = groupsOf(tab.id)
      expect(groups.every((group) => group.tab === tab.id)).toBe(true)
      expect(itemsOf(tab.id)).toEqual(BOARD_ITEMS.filter((item) => item.tab === tab.id))
    }
    expect(BOARD_GROUPS.length).toBe(BOARD_TABS.reduce((n, tab) => n + groupsOf(tab.id).length, 0))
  })
})

describe('AC-10032.1 치료사 묶음 빼기', () => {
  it('AC-10032.1: 탭 people 이름은 원장님이고 묶음 치료사(d3)와 카드 61~67은 목록 · 위 칸 · 보고 틀 어디에도 없다', () => {
    expect(tabName('people')).toBe('원장님')
    expect(BOARD_GROUPS.map((group) => group.id)).not.toContain('d3')
    expect(BOARD_GROUPS.map((group) => group.name)).not.toContain('치료사')
    expect(groupsOf('people').map((group) => group.id)).toEqual(['d1', 'd2'])
    expect(GONE_TITLES).toHaveLength(7)
    for (const id of GONE) {
      expect(itemById(id), id).toBeUndefined()
      expect(Object.values(SUMMARY_CELLS).flat().map((cell) => cell.item)).not.toContain(id)
      expect(BOARD_TEMPLATES.flatMap((tpl) => tpl.items)).not.toContain(id)
    }
    for (const title of GONE_TITLES) expect(BOARD_ITEMS.map((item) => item.title)).not.toContain(title)
    expect(itemsOf('people')).toHaveLength(15)
  })
})

describe('AC-10001.2 notes.md 표와 줄마다 같다(§19 바꿀 글 · 치료사 뺌 반영)', () => {
  it('AC-10001.2: 탭 · 묶음 · 카드 이름 · 목록 번호 · 크기 · 상태 · 자료 출처 · 처방별 · 원장님별 · 비트 표시가 표 차례대로 같다', () => {
    const mine: NoteRow[] = BOARD_ITEMS.map((item) => ({
      tab: tabName(item.tab) ?? '',
      group: groupName(item.group) ?? '',
      title: item.title,
      cat: item.cat,
      size: SIZE_WORD[item.size],
      status: item.status,
      source: SOURCE_NAME[item.source],
      rx: item.rx,
      doc: item.doc,
      bit: item.bit,
    }))
    expect(noteRows()).toHaveLength(96)
    const want = liveNoteRows().map((row) => {
      const tab = TAB_IDS.find((id) => NOTE_TAB[id] === row.tab) ?? 'summary'
      const size = RESTORE_SIZE[byOldTitle(row.title)?.id ?? 'c0']
      return { ...row, tab: NEW_TAB[tab], group: newGroupName(tab, row.group), title: newTitle(row.title), size: size === undefined ? row.size : SIZE_WORD[size] }
    })
    expect(want).toHaveLength(89)
    expect(mine).toEqual(want)
  })

  it('AC-10001.2 · AC-10905.1: 줄면 좋은 카드(말 규칙: 안 옴률 · 인건비율 · 1회 신환 · 광고비 대비 신환 · 머문 시간 …)에 27 광고비 대비 신환 · 102 환자가 머문 시간이 든다', () => {
    expect(itemById('c27')?.lowerIsBetter).toBe(true)
    expect(BOARD_ITEMS.filter((item) => item.lowerIsBetter).map((item) => item.id)).toEqual(['c17', 'c16', 'c27', 'c32', 'c46', 'c52', 'c102', 'c98'])
  })

  it('AC-10001.2: 항목의 묶음은 같은 탭의 묶음이다', () => {
    for (const item of BOARD_ITEMS) expect(BOARD_GROUPS.find((group) => group.id === item.group)?.tab).toBe(item.tab)
  })
})

describe('AC-10001.3 자료 출처별 수', () => {
  it('AC-10001.3 · AC-10907.3: 저장본 54 · 웹+서버 26 · 서버 표 새로 4 · 도우미 새 판 5 (치료사 61~67 뺌: 저장본 5 · 웹+서버 2, 102 더함: 도우미 새 판 1)', () => {
    const count = (source: string) => BOARD_ITEMS.filter((item) => item.source === source).length
    expect({
      saved: count('saved'),
      web: count('web'),
      server: count('server'),
      helper: count('helper'),
    }).toEqual({ saved: 54, web: 26, server: 4, helper: 5 })
    expect(Object.keys(SOURCE_NAME)).toEqual(['saved', 'web', 'server', 'helper'])
  })

  it('AC-10001.3: 출처 이름은 notes.md 자료 출처 표와 같고 표의 카드 수에서 치료사 줄을 뺀 수와 맞는다', () => {
    const rows = section('자료 출처')
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
      .filter((cells) => cells.length === 3 && cells[0] !== '자료 출처' && !/^-+$/.test(cells[0]))
    expect(rows.map((cells) => cells[0])).toEqual(Object.values(SOURCE_NAME))
    const gone = noteRows().filter((row) => row.group === GONE_GROUP)
    for (const [name, , n] of rows) {
      const source = Object.entries(SOURCE_NAME).find(([, text]) => text === name)?.[0]
      expect(BOARD_ITEMS.filter((item) => item.source === source)).toHaveLength(Number(n) - gone.filter((row) => row.source === name).length)
    }
  })
})

describe('AC-10001.4 묶음 차례 · 묶음 안 카드 차례', () => {
  it('AC-10001.4: 탭마다 묶음 차례가 notes.md 표에 나온 차례와 같다(묶음 이름은 §19 바꿀 글, 예: 진료·처방 = 처방별 · 많이 한 치료 · 골라 보기 · 함께·다음에 받는 치료 · 아픈 부위)', () => {
    const notes = liveNoteRows()
    for (const id of TAB_IDS) {
      const order = [...new Set(notes.filter((row) => row.tab === NOTE_TAB[id]).map((row) => newGroupName(id, row.group)))]
      expect(groupsOf(id).map((group) => group.name)).toEqual(order)
    }
    expect(groupsOf('rx').map((group) => group.name)).toEqual(['처방별', '많이 한 치료', '골라 보기', '함께·다음에 받는 치료', '아픈 부위'])
  })

  it('AC-10001.4: 목록 차례는 탭 → 묶음 → 표 차례라 묶음 안 카드가 한데 모여 있다', () => {
    const order = BOARD_TABS.flatMap((tab) => groupsOf(tab.id).flatMap((group) => BOARD_ITEMS.filter((item) => item.group === group.id)))
    expect(order).toEqual(BOARD_ITEMS)
  })
})

describe('AC-10001.5 · AC-10032.3 보고 틀 6개', () => {
  it('AC-10001.5 · AC-10032.3: 이름 · 기본 기간(주간 회의만 이번 달) · 항목과 차례가 notes.md 보고 틀 6개에서 치료사 카드를 뺀 것과 같다', () => {
    const notes = bullets(section('화면에 나오는 글 (카드 밖)'), '보고 틀 6개').map((line) => {
      const match = /^(.+?) \((\d+)개(?:, 기본 (이번 달|지난달))?\): (.+)$/.exec(line)
      if (match === null) throw new Error(`틀 줄 모양이 다르다: ${line}`)
      const titles = match[4].split(' · ')
      expect(titles).toHaveLength(Number(match[2]))
      const live = titles.filter((title) => !GONE_TITLES.includes(title))
      return { name: match[1], per: match[3] === '이번 달' ? 'this' : 'last', items: live.map((title) => byOldTitle(title)?.id ?? `없음:${title}`) }
    })
    const ids = BOARD_TEMPLATES.map((tpl) => tpl.id)
    const want = notes.map((tpl, i) => ({ ...tpl, items: [...tpl.items, ...(RESTORE_TEMPLATE[ids[i]!] ?? [])] }))
    expect(BOARD_TEMPLATES.map(({ name, per, items }) => ({ name, per, items: [...items] }))).toEqual(want)
    expect(ids).toEqual(['monthly', 'weekly', 'marketing', 'sentence', 'monthreport', 'injweek'])
    expect(BOARD_TEMPLATES.map((tpl) => tpl.items.length)).toEqual([15, 6, 11, 6, 15, 6])
  })

  it('AC-10032.3: 주간 회의 기본 항목에 61 · 64가 없다', () => {
    const weekly = BOARD_TEMPLATES.find((tpl) => tpl.id === 'weekly')!
    expect(weekly.items).toEqual(['c72', 'c18', 'c69', 'c70', 'c98', 'c85'])
    expect(weekly.items).not.toContain('c61')
    expect(weekly.items).not.toContain('c64')
  })
})

describe('AC-10001.6 항목마다 [?] 글', () => {
  it('AC-10001.6 · AC-10037.9: notes.md 카드 [?] 설명과 같고, §19 표에 도움말 줄이 있는 카드는 그 바꿀 글이다(101은 새 도움말)', () => {
    const notes = new Map<string, string>()
    for (const line of section('카드 [?] 설명 (어떻게 세나요?)').split('\n')) {
      if (!line.startsWith('- ')) continue
      const at = line.indexOf(': ')
      notes.set(line.slice(2, at), line.slice(at + 2))
    }
    expect(notes.size).toBe(96)
    for (const item of BOARD_ITEMS) {
      const text = notes.get(oldTitle(item.id))
      expect(text, `${item.id} ${item.title}의 [?] 글이 notes.md에 없다`).toBeDefined()
      const now = HOW_CHANGED[item.id]?.(text ?? '') ?? text
      const row = SPEC.find((one) => idOf(one) === item.id && one.place === '도움말')
      // §19 '지금 글'은 지금 목록 글과 같아야 그 줄이 그 카드를 가리킨다
      if (row !== undefined) expect(row.now, `${item.id} §19 지금 글`).toBe(now)
      expect(item.how, item.id).toBe(RESTORE_HOW[item.id] ?? row?.next ?? now)
    }
  })
})

describe('AC-10034.1 · AC-10034.2 · AC-10034.3 §19 표 가운데 근거가 registry.ts인 줄', () => {
  it('AC-10034.1: §19 표의 registry.ts 줄은 카드 제목 · 도움말 · 묶음 · 위 칸 · 탭 줄로 모두 나뉜다', () => {
    expect(SPEC.length).toBeGreaterThan(150)
    for (const row of SPEC) {
      const kinds = [isCardRow(row) && (row.place === '제목' || row.place === '도움말'), isTabRow(row), isGroupRow(row), isCellRow(row)]
      expect(kinds.filter(Boolean), `${row.card} · ${row.place}`).toHaveLength(1)
    }
    expect(new Set(SPEC.map((row) => row.part))).toEqual(new Set(['A', 'B', 'C']))
  })

  const applied = (row: SpecRow) => {
    const where = `${row.card} · ${row.place}`
    if (isCardRow(row)) {
      const item = itemById(idOf(row)!)
      expect(item, where).toBeDefined()
      expect(row.place === '제목' ? item!.title : item!.how, where).toBe(row.place === '제목' ? row.next : (RESTORE_HOW[item!.id] ?? row.next))
    } else if (isTabRow(row)) {
      expect(tabName(tabIdOf(row) as BoardTabId), where).toBe(row.next)
    } else if (isGroupRow(row)) {
      expect(groupName(groupIdOf(row)), where).toBe(row.next)
    } else {
      const names = SUMMARY_CELLS[cellTabOf(row)].map((cell) => cell.name)
      for (const next of row.next.split(' · ')) expect(names, where).toContain(next)
      for (const now of row.now.split(' · ')) expect(names, where).not.toContain(now)
    }
  }

  it('AC-10034.1: 요약 · 매출(§19-A) 제목 · 도움말 · 묶음 · 위 칸 이름이 바꿀 글이다', () => {
    const rows = SPEC.filter((row) => row.part === 'A')
    expect(rows.length).toBeGreaterThan(40)
    rows.forEach(applied)
  })

  it('AC-10034.2: 환자 · 재방문(§19-B) 제목 · 도움말 · 묶음 · 위 칸 이름 · 탭 이름이 바꿀 글이다', () => {
    const rows = SPEC.filter((row) => row.part === 'B')
    expect(rows.length).toBeGreaterThan(50)
    rows.forEach(applied)
  })

  it('AC-10034.3: 진료·처방 · 원장님 · 운영·예약(§19-C) 제목 · 도움말 · 묶음 · 위 칸 이름이 바꿀 글이다', () => {
    const rows = SPEC.filter((row) => row.part === 'C')
    expect(rows.length).toBeGreaterThan(60)
    rows.forEach(applied)
  })

  it('AC-10034.4: 탭 이름은 요약 · 매출 · 환자 · 재방문·끊김 · 진료·처방 · 원장님 · 운영·예약 · 보고 차례다', () => {
    expect([...BOARD_TABS.map((tab) => tab.name), REPORT_TAB.name]).toEqual(['요약', '매출', '환자', '재방문·끊김', '진료·처방', '원장님', '운영·예약', '보고'])
  })
})

describe('AC-10001.7 탭마다 위 4칸', () => {
  const names = { doctors: ['원장 A', '원장 B'], groups: ['물리치료', '도수치료', '주사'], month: '11월' }
  const fill = (name: string) => cellName({ name, item: 'c1', pick: 'num' }, names)

  it('AC-10001.7 · AC-10034.1~3: 이름 차례가 notes.md 탭마다 위 4칸에 §19 위 칸 바꿀 글을 얹은 것과 같다(원장님 · 처방 묶음 이름 · 지난달은 그 병원 값으로 채움)', () => {
    const notes = bullets(section('화면에 나오는 글 (카드 밖)'), '탭마다 위 4칸').map((line) => {
      const at = line.indexOf(': ')
      const tab = TAB_IDS.find((id) => NOTE_TAB[id] === line.slice(0, at)) ?? 'summary'
      const pairs = SPEC.filter((row) => isCellRow(row) && cellTabOf(row) === tab).flatMap((row) => {
        const nexts = row.next.split(' · ')
        return row.now.split(' · ').map((now, i) => [fill(now), fill(nexts[i] ?? '')] as const)
      })
      const cells = line
        .slice(at + 2)
        .split(' · ')
        .map((cell) => pairs.find(([now]) => now === cell)?.[1] ?? cell)
      return [newTabOfNote(line.slice(0, at)), cells] as const
    })
    const mine = BOARD_TABS.map((tab) => [tab.name, SUMMARY_CELLS[tab.id].map((cell) => cellName(cell, names))] as const)
    expect(mine).toEqual(notes)
  })

  it('AC-10034.1~3 · AC-10032.2: 위 칸 이름 틀은 탭마다 이 글이다', () => {
    const raw = (tab: BoardTabId) => SUMMARY_CELLS[tab].map((cell) => cell.name)
    expect(raw('summary')).toEqual(['내원', '신환', '총매출', '한 번 평균 진료비'])
    expect(raw('revenue')).toEqual(['총매출', '하루 평균 매출', '한 번 평균 진료비', '매출 중 비급여'])
    expect(raw('patients')).toEqual(['신환', '다녀간 환자', '내원', '90일초진'])
    expect(raw('retention')).toEqual(['30일 안에 다시 온 신환', '다니는 환자', '끊긴 환자 ({month})', '한 번만 온 신환'])
    expect(raw('rx')).toEqual(['치료 받은 내원 비율 ({month})', '{grp1} 처방 건수', '{grp2} 처방 건수', '{grp3} 처방 건수'])
    expect(raw('people')).toEqual(['{doc1} 매출', '{doc2} 매출', '{doc3} 매출', '{doc4} 매출'])
    expect(raw('ops')).toEqual(['하루 평균 내원', '예약하고 안 온 비율 ({month})', '예약 안 와서 놓친 매출', '예약하고 온 비율'])
  })

  it('AC-10032.2: 원장님 탭 위 칸은 카드 50의 doc1~doc4 네 칸이다', () => {
    const want: SummaryCell[] = [1, 2, 3, 4].map((n) => ({ name: `{doc${n}} 매출`, item: 'c50', pick: `doc${n}` }))
    expect(SUMMARY_CELLS.people).toEqual(want)
  })

  it('AC-10001.7: 칸마다 가리키는 카드가 목록에 있고 칸은 넷이다', () => {
    for (const tab of BOARD_TABS) {
      expect(SUMMARY_CELLS[tab.id]).toHaveLength(4)
      for (const cell of SUMMARY_CELLS[tab.id]) {
        expect(itemById(cell.item), `${tab.id} ${cell.name}`).toBeDefined()
        expect(cell.pick.length).toBeGreaterThan(0)
      }
    }
  })

  it('AC-10001.7: 원장님 · 묶음이 모자라면 차례 이름(원장님 2 · 묶음 3)으로 채운다', () => {
    expect(cellName(SUMMARY_CELLS.people[1], { doctors: ['원장 A'], groups: [], month: '11월' })).toBe('원장님 2 매출')
    expect(cellName(SUMMARY_CELLS.rx[3], { doctors: [], groups: ['물리치료'], month: '11월' })).toBe('묶음 3 처방 건수')
  })

  it('AC-10002.7: 재방문·끊김 30일 안에 다시 온 신환 · 끊긴 환자 칸은 그 카드 큰 숫자(num = 28 30일 몫 · 36 마지막 다 찬 달 끊긴 수)를 읽는다', () => {
    expect(SUMMARY_CELLS.retention[0]).toEqual({ name: '30일 안에 다시 온 신환', item: 'c28', pick: 'num' })
    expect(SUMMARY_CELLS.retention[2]).toEqual({ name: '끊긴 환자 ({month})', item: 'c36', pick: 'num' })
  })

  it('AC-10001.7: 운영·예약 넷째 칸은 대기 시간 대신 예약하고 온 비율(97)이다', () => {
    expect(SUMMARY_CELLS.ops[3]).toEqual({ name: '예약하고 온 비율', item: 'c97', pick: 'num' })
  })

  it('AC-10001.7 · AC-10034.3: 운영·예약 둘째 칸은 비트 예약 안 옴률(95) 대신 93의 마지막 다 찬 달 안 온 비율(93 칸 이름 안 온 비율)이다', () => {
    expect(SUMMARY_CELLS.ops[1]).toEqual({ name: '예약하고 안 온 비율 ({month})', item: 'c93', pick: '안 온 비율' })
    expect(cellName(SUMMARY_CELLS.ops[1], { doctors: [], groups: [], month: '11월' })).toBe('예약하고 안 온 비율 (11월)')
  })
  it('AC-10053.16: c55 · c54 도움말은 [묶음 고르기]로 고른 처방 묶음을 말한다(시안 board-group-pick notes.md 글 그대로)', () => {
    expect(itemById('c55')?.how).toBe(
      '원장님마다 신환·재진 환자가 그날 주사·도수 같은 치료를 얼마나 받았는지 봐요. [묶음 고르기]로 고른 처방 묶음마다(처음엔 주사·도수가 든 묶음부터 3개), 신환(또는 재진) 가운데 그날 그 묶음을 받은 비율을 세요.',
    )
    expect(itemById('c54')?.how).toBe(
      '원장님마다 주사·도수 같은 치료를 받은 환자 비율이 주마다 어떻게 바뀌는지 봐요. [묶음 고르기]로 고른 처방 묶음마다(처음엔 주사·도수가 든 묶음부터 2개), 주마다 그 원장님 신환·재진 가운데 그날 그 묶음을 받은 비율이고, 이번 주는 아직 세는 중이에요.',
    )
  })
})

// ── new-stay: 카드 102 '환자가 머문 시간'(REQ-10905 · REQ-10907) ──
describe('AC-10905.1 · AC-10907.3 카드 102 환자가 머문 시간', () => {
  it('AC-10905.1: c102는 운영·예약 묶음 o1(언제 붐비나)의 c70 바로 뒤, 큰 카드 · 상태 c · 도우미 새 판 · 줄면 좋은 카드만(처방별 · 원장님별 · 비트 표시 없음) · 보는 기간이다', () => {
    const item = itemById('c102')
    expect(item).toEqual({
      id: 'c102',
      cat: '102',
      tab: 'ops',
      group: 'o1',
      title: '환자가 머문 시간',
      size: 'L',
      status: 'c',
      source: 'helper',
      rx: false,
      doc: false,
      bit: false,
      period: 'view',
      how: STAY_HOW,
      lowerIsBetter: true,
    })
    const ids = itemsOf('ops').map((one) => one.id)
    expect(ids.slice(0, 3)).toEqual(['c70', 'c102', 'c69'])
    expect(groupName('o1')).toBe('언제 붐비나')
    // 12-05에 뺀 73 번호는 다시 쓰지 않는다
    expect(itemById('c73')).toBeUndefined()
  })

  it('AC-10907.3: notes.md 운영·예약 표에 c102 줄이 70 줄 바로 다음에 있다', () => {
    const lines = section('탭마다 카드 목록').split('\n')
    const at70 = lines.findIndex((line) => line.startsWith('| 진료 시간 | 시간대별 접수 | 70 |'))
    expect(at70).toBeGreaterThan(0)
    expect(lines[at70 + 1]).toBe('| 진료 시간 | 환자가 머문 시간 | 102 | 큰 | c | 도우미 새 판 |  |  |  |')
  })

  it('AC-10907.3: notes.md 탭 카드 수는 운영·예약 12 · 합계 96이고 탭 머리 수가 표 줄 수와 같다', () => {
    const body = section('탭마다 카드 목록')
    expect(body).toContain('| 운영·예약 | 12 |')
    expect(body).toContain('| **합계** | **96** |')
    expect(body).toContain('### 운영·예약 (12개)')
    const heads = body.split('\n').flatMap((line) => {
      const head = TAB_HEAD.exec(line.trim())
      return head === null ? [] : [[head[1], Number(head[2])] as const]
    })
    for (const [tab, n] of heads) expect(noteRows().filter((row) => row.tab === tab), tab).toHaveLength(n)
  })

  it("AC-10907.3: notes.md 자료 출처 '도우미 새 판'은 5개이고 [?] 설명 줄이 있다", () => {
    const helper = section('자료 출처')
      .split('\n')
      .find((line) => line.startsWith('| 도우미 새 판 |'))
    expect(helper?.trim().endsWith('| 5 |')).toBe(true)
    expect(section('카드 [?] 설명 (어떻게 세나요?)')).toContain(
      '- 환자가 머문 시간: 접수부터 그 내원의 마지막 수납까지 잰 분을 줄 세운 가운데값이에요. 볼·뺄 처방 코드로 거른 내원만 세요.',
    )
  })
})

// ── stats-restore: ⑪ 71 [?] 글 · ⑨ 6 크기 · ⑬ 월간 보고서 틀 ──
describe('AC-17711.2 · AC-17709.4 · AC-17712.1 stats-restore 카드 목록 고침', () => {
  it('AC-17711.2: 71 연휴 앞뒤 날 내원 [?](어떻게 세나요?) 글은 공휴일이나 병원 휴진일이 든 쉬는 날을 센다는 글이다', () => {
    const item = itemById('c71')!
    expect(item.title).toBe('연휴 앞뒤 날 내원')
    expect(item.how).toBe('연휴 전날·다음 날에 환자가 평소보다 많이 오는지 봐요. 그런 날의 하루 평균 내원을 평소 날과 견주고, 연휴는 공휴일이나 병원 휴진일이 든 쉬는 날을 세요.')
  })

  it('AC-17709.4: 6 신환 1명당 매출의 크기는 M이고 나머지 칸은 그대로다', () => {
    expect(itemById('c6')).toMatchObject({ id: 'c6', cat: '6', tab: 'patients', group: 'p1', title: '신환 1명당 매출', size: 'M', status: 'a', source: 'saved', rx: true, doc: true, bit: false, period: 'view' })
  })

  it('AC-17712.1: 월간 보고서 틀은 지금 열 장 뒤에 6 · 85 · 21 · 31 · 93을 이 차례로 더한 열다섯 장(15 / 89)이고 다른 틀은 그대로다', () => {
    const tpl = BOARD_TEMPLATES.find((one) => one.id === 'monthreport')!
    expect(tpl.name).toBe('월간 보고서')
    expect(tpl.per).toBe('last')
    expect(tpl.items).toEqual(['c88', 'c1', 'c2', 'c18', 'c19', 'c28', 'c42', 'c50', 'c87', 'c3', 'c6', 'c85', 'c21', 'c31', 'c93'])
    expect(tpl.items.map((id) => itemById(id)!.title).slice(10)).toEqual(['신환 1명당 매출', '목표를 얼마나 채웠나요?', '연령·보험·동네', '치료를 몇 번까지 받나', '12달 예약·취소·안 옴'])
    expect(`${new Set(tpl.items).size} / ${BOARD_ITEMS.length} 고름`).toBe('15 / 89 고름')
    const others = Object.fromEntries(BOARD_TEMPLATES.filter((one) => one.id !== 'monthreport').map((one) => [one.id, [...one.items]]))
    expect(others).toEqual({
      monthly: ['c1', 'c2', 'c5', 'c3', 'c4', 'c7', 'c18', 'c19', 'c28', 'c35', 'c31', 'c50', 'c85', 'c87', 'c93'],
      weekly: ['c72', 'c18', 'c69', 'c70', 'c98', 'c85'],
      marketing: ['c18', 'c25', 'c21', 'c79', 'c27', 'c6', 'c28', 'c37', 'c22', 'c23', 'c84'],
      sentence: ['c18', 'c1', 'c45', 'c87', 'c28', 'c42'],
      injweek: ['c54', 'c55', 'c56', 'c33', 'c34', 'c52'],
    })
  })
})
