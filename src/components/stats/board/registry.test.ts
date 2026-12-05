import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { BoardTabId, ItemSize } from '@/types/statsBoard'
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

// 항목 목록(stats-board REQ-10001)을 승인 시안 메모(notes.md)와 줄마다 견준다. 메모를 고치면 이 시험이 목록을 따라오게 한다
const NOTES = readFileSync(fileURLToPath(new URL('../../../../docs/mockups/stats-board/notes.md', import.meta.url)), 'utf8')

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

/** '### 요약 (9개)' 머리의 탭 이름과 수 */
function noteTabCounts(): [string, number][] {
  return section('탭마다 카드 목록')
    .split('\n')
    .flatMap((line) => {
      const head = TAB_HEAD.exec(line.trim())
      return head === null ? [] : [[head[1], Number(head[2])] as [string, number]]
    })
}

const SIZE_WORD: Record<ItemSize, string> = { S: '작은', M: '중간', L: '큰' }
const tabName = (id: BoardTabId) => BOARD_TABS.find((tab) => tab.id === id)?.name
const groupName = (id: string) => BOARD_GROUPS.find((group) => group.id === id)?.name
const byTitle = (title: string) => BOARD_ITEMS.find((item) => item.title === title)

// 요구사항 '시안과 다르게 정한 것' 5 · 6 · 9의 [?] 글(73 · 12 · 68 · 90 · 95는 사용자 지시로 뺌)
const HOW_CHANGED: Record<string, (notes: string) => string> = {
  c39: () => '예약 탭에 잡힌 예약 날 ±3일 안에 그 환자가 온 몫이에요.',
  c66: () => '시행자별 도수·충격파 건수와 담당 매출을 모아요. […] → 표 복사로 직원 탭 급여 계산에 붙여 넣어요.',
  c92: (notes) => notes.replace('9곳', '{n}곳'),
}

describe('AC-10001.1 항목 목록: 95개 · id 겹침 없음 · 탭별 수', () => {
  it('AC-10001.1: 모두 95개이고 id가 겹치지 않으며 DB 항목 모양(c + 숫자[a-d] 또는 cRX)이다', () => {
    expect(BOARD_ITEMS).toHaveLength(95)
    const ids = BOARD_ITEMS.map((item) => item.id)
    expect(new Set(ids).size).toBe(95)
    for (const id of ids) expect(id).toMatch(/^c([0-9]{1,3}[a-d]?|RX)$/)
  })

  it('AC-10001.1: 탭 차례와 탭별 수는 요약 8 · 매출 16 · 환자 15 · 재방문·이탈 14 · 진료·처방 9 · 원장님·치료사 22 · 운영·예약 11이다', () => {
    const counts = BOARD_TABS.map((tab) => [tab.name, itemsOf(tab.id).length])
    expect(counts).toEqual([
      ['요약', 8],
      ['매출', 16],
      ['환자', 15],
      ['재방문·이탈', 14],
      ['진료·처방', 9],
      ['원장님·치료사', 22],
      ['운영·예약', 11],
    ])
    expect(counts).toEqual(noteTabCounts())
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

describe('AC-10001.2 notes.md 표와 줄마다 같다', () => {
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
    const notes = noteRows()
    expect(notes).toHaveLength(95)
    expect(mine).toEqual(notes)
  })

  it('AC-10001.2: 줄면 좋은 카드(말 규칙: 안 옴률 · 인건비율 · 1회 신환 · 광고비 대비 신환 …)에 27 광고비 대비 신환이 든다', () => {
    expect(itemById('c27')?.lowerIsBetter).toBe(true)
    expect(BOARD_ITEMS.filter((item) => item.lowerIsBetter).map((item) => item.id)).toEqual(['c17', 'c16', 'c27', 'c32', 'c46', 'c52', 'c98'])
  })

  it('AC-10001.2: 항목의 묶음은 같은 탭의 묶음이다', () => {
    for (const item of BOARD_ITEMS) expect(BOARD_GROUPS.find((group) => group.id === item.group)?.tab).toBe(item.tab)
  })
})

describe('AC-10001.3 자료 출처별 수', () => {
  it('AC-10001.3: 저장본 59 · 웹+서버 28 · 서버 표 새로 4 · 도우미 새 판 4 (네 가지, 비트 칸 확인 출처는 12 · 68과 함께 뺌)', () => {
    const count = (source: string) => BOARD_ITEMS.filter((item) => item.source === source).length
    expect({
      saved: count('saved'),
      web: count('web'),
      server: count('server'),
      helper: count('helper'),
    }).toEqual({ saved: 59, web: 28, server: 4, helper: 4 })
    expect(Object.keys(SOURCE_NAME)).toEqual(['saved', 'web', 'server', 'helper'])
  })

  it('AC-10001.3: 출처 이름은 notes.md 자료 출처 표와 같고 표의 카드 수와 맞는다', () => {
    const rows = section('자료 출처')
      .split('\n')
      .filter((line) => line.startsWith('|'))
      .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
      .filter((cells) => cells.length === 3 && cells[0] !== '자료 출처' && !/^-+$/.test(cells[0]))
    expect(rows.map((cells) => cells[0])).toEqual(Object.values(SOURCE_NAME))
    for (const [name, , n] of rows) {
      const source = Object.entries(SOURCE_NAME).find(([, text]) => text === name)?.[0]
      expect(BOARD_ITEMS.filter((item) => item.source === source)).toHaveLength(Number(n))
    }
  })
})

describe('AC-10001.4 묶음 차례 · 묶음 안 카드 차례', () => {
  it('AC-10001.4: 탭마다 묶음 차례가 notes.md 표에 나온 차례와 같다(예: 진료·처방 = 처방별 · 구성 · 골라 보기 · 조합·흐름 · 진단·부위)', () => {
    const notes = noteRows()
    for (const tab of BOARD_TABS) {
      const order = [...new Set(notes.filter((row) => row.tab === tab.name).map((row) => row.group))]
      expect(groupsOf(tab.id).map((group) => group.name)).toEqual(order)
    }
    expect(groupsOf('rx').map((group) => group.name)).toEqual(['처방별', '구성', '골라 보기', '조합·흐름', '진단·부위'])
  })

  it('AC-10001.4: 목록 차례는 탭 → 묶음 → 표 차례라 묶음 안 카드가 한데 모여 있다', () => {
    const order = BOARD_TABS.flatMap((tab) => groupsOf(tab.id).flatMap((group) => BOARD_ITEMS.filter((item) => item.group === group.id)))
    expect(order).toEqual(BOARD_ITEMS)
  })
})

describe('AC-10001.5 보고 틀 6개', () => {
  it('AC-10001.5: 이름 · 기본 기간(주간 회의만 이번 달) · 항목과 차례가 notes.md 보고 틀 6개와 같다(주간 회의 8개 — 비트 예약 안 옴률 빠짐)', () => {
    const notes = bullets(section('화면에 나오는 글 (카드 밖)'), '보고 틀 6개').map((line) => {
      const match = /^(.+?) \((\d+)개(?:, 기본 (이번 달|지난달))?\): (.+)$/.exec(line)
      if (match === null) throw new Error(`틀 줄 모양이 다르다: ${line}`)
      const titles = match[4].split(' · ')
      expect(titles).toHaveLength(Number(match[2]))
      return { name: match[1], per: match[3] === '이번 달' ? 'this' : 'last', items: titles.map((title) => byTitle(title)?.id ?? `없음:${title}`) }
    })
    expect(BOARD_TEMPLATES.map(({ name, per, items }) => ({ name, per, items: [...items] }))).toEqual(notes)
    expect(BOARD_TEMPLATES.map((tpl) => tpl.id)).toEqual(['monthly', 'weekly', 'marketing', 'sentence', 'monthreport', 'injweek'])
    expect(BOARD_TEMPLATES.map((tpl) => tpl.items.length)).toEqual([15, 8, 11, 6, 10, 6])
  })
})

describe('AC-10001.6 항목마다 [?] 글', () => {
  it('AC-10001.6: notes.md 카드 [?] 설명과 같다(시안과 다른 것 5 · 6 · 9의 세 카드는 requirements.md 글, 6 · 22 · 53a · 55는 Phase 2 셈대로 고친 notes.md 글)', () => {
    const notes = new Map<string, string>()
    for (const line of section('카드 [?] 설명 (어떻게 세나요?)').split('\n')) {
      if (!line.startsWith('- ')) continue
      const at = line.indexOf(': ')
      notes.set(line.slice(2, at), line.slice(at + 2))
    }
    expect(notes.size).toBe(95)
    for (const item of BOARD_ITEMS) {
      const text = notes.get(item.title)
      expect(text, `${item.id} ${item.title}의 [?] 글이 notes.md에 없다`).toBeDefined()
      const want = HOW_CHANGED[item.id]?.(text ?? '') ?? text
      expect(item.how, item.id).toBe(want)
    }
  })
})

describe('AC-10001.7 탭마다 위 4칸', () => {
  it('AC-10001.7: 이름 차례가 notes.md 탭마다 위 4칸과 같다(원장님 · 처방 묶음 이름 · 지난달은 그 병원 값으로 채움)', () => {
    const notes = bullets(section('화면에 나오는 글 (카드 밖)'), '탭마다 위 4칸').map((line) => {
      const at = line.indexOf(': ')
      return [line.slice(0, at), line.slice(at + 2).split(' · ')] as const
    })
    const names = { doctors: ['원장 A', '원장 B'], groups: ['물리치료', '도수치료', '주사'], month: '11월' }
    const mine = BOARD_TABS.map((tab) => [tab.name, SUMMARY_CELLS[tab.id].map((cell) => cellName(cell, names))] as const)
    expect(mine).toEqual(notes)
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
    expect(cellName(SUMMARY_CELLS.rx[3], { doctors: [], groups: ['물리치료'], month: '11월' })).toBe('묶음 3')
  })

  it('AC-10002.7: 재방문·이탈 30일 재방문율 · 끊긴 환자 칸은 그 카드 큰 숫자(num = 28 30일 몫 · 36 마지막 다 찬 달 끊긴 수)를 읽는다', () => {
    expect(SUMMARY_CELLS.retention[0]).toEqual({ name: '30일 재방문율', item: 'c28', pick: 'num' })
    expect(SUMMARY_CELLS.retention[2]).toEqual({ name: '끊긴 환자 ({month})', item: 'c36', pick: 'num' })
  })

  it('AC-10001.7: 운영·예약 넷째 칸은 대기 시간 대신 예약하고 온 몫(97)이다', () => {
    expect(SUMMARY_CELLS.ops[3]).toEqual({ name: '예약하고 온 몫', item: 'c97', pick: 'num' })
  })

  it('AC-10001.7: 운영·예약 둘째 칸은 비트 예약 안 옴률(95) 대신 93의 마지막 다 찬 달 안 옴률이다', () => {
    expect(SUMMARY_CELLS.ops[1]).toEqual({ name: '예약 안 옴률 ({month})', item: 'c93', pick: '안 옴률' })
    expect(cellName(SUMMARY_CELLS.ops[1], { doctors: [], groups: [], month: '11월' })).toBe('예약 안 옴률 (11월)')
  })
})
