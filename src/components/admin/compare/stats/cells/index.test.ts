import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BOARD_ITEMS, BOARD_TABS, itemsOf } from '@/components/stats/board/registry'
import type { ItemId } from '@/types/statsBoard'
import { noteWords, type Span } from '../period'
import type { CardSpec } from '../types'
import { CARD_SPECS } from './index'

// 카드 89개 모음(spec compare-all TASK-13). 통계 탭 목록과 번호를, design.md §7 표와 꼴 · 방향 · 작은 글 · 되는 자리를 견준다.
// 표는 글로 읽는다 — 표와 코드가 어긋나면(표를 고치고 코드를 안 고쳐도) 실패한다

const TODAY = '2026-12-12'
const DESIGN = readFileSync(join(process.cwd(), 'specs/compare-all/design.md'), 'utf8')

type Line = { id: ItemId; title: string; shape: string; dir: string; note: string; seventh: string; old: string; why: string; people: boolean }

/** §7의 일곱 표(### 요약 8 …) → 카드 줄 */
const SECTION = DESIGN.slice(DESIGN.indexOf('\n## 7. '), DESIGN.indexOf('\n## 8. '))
const TABLES = SECTION.split('\n### ').slice(1).map((text) => {
  const lines = text.split('\n')
  const people = lines[0]!.startsWith('원장님')
  return {
    head: lines[0]!,
    lines: lines
      .filter((line) => /^\| c[0-9A-Z]/.test(line))
      .map((line): Line => {
        const [id, title, shape, dir, note, , , seventh, old, why] = line.split('|').slice(1, -1).map((cell) => cell.trim())
        return { id: id as ItemId, title: title!, shape: shape!, dir: dir!, note: note!, seventh: seventh!, old: old!, why: why!, people }
      }),
  }
})
const LINES = TABLES.flatMap((table) => table.lines)
const idsOf = (pick: (spec: CardSpec) => boolean) => CARD_SPECS.filter(pick).map((spec) => spec.id)
const linesOf = (pick: (line: Line) => boolean) => LINES.filter(pick).map((line) => line.id)

describe('AC-12509.1 번호 89개가 통계 탭 목록과 같다', () => {
  it('AC-12509.1: 빠지거나 겹친 번호 없이 목록 차례 그대로다', () => {
    expect(CARD_SPECS).toHaveLength(89)
    expect(new Set(CARD_SPECS.map((spec) => spec.id)).size).toBe(89)
    expect(CARD_SPECS.map((spec) => spec.id)).toEqual(BOARD_ITEMS.map((item) => item.id))
  })

  it('AC-12509.1: 탭 · 묶음 · 이름 · [?] 글을 카드 정의에 새로 적지 않는다', () => {
    const own = new Set(CARD_SPECS.flatMap((spec) => Object.keys(spec)))
    for (const key of ['tab', 'group', 'title', 'how', 'period']) expect(own.has(key)).toBe(false)
  })

  it('AC-12509.1: 숫자 카드는 모두 글 꼴(fmt)이 있고 글 · 펼쳐 보기 · 건너뜀 카드는 없다', () => {
    expect(idsOf((spec) => (spec.fmt !== undefined) !== (spec.shape === 'num'))).toEqual([])
  })
})

describe('AC-12509.2 design.md §7 표와 같다', () => {
  it('AC-12509.2: 표 일곱 개가 탭 차례 · 개수 · 이름까지 통계 탭 목록과 같다', () => {
    expect(TABLES.map((table) => table.lines.length)).toEqual([8, 16, 15, 14, 9, 15, 12])
    BOARD_TABS.forEach((tab, i) => {
      expect(TABLES[i]!.head).toBe(`${tab.name} ${itemsOf(tab.id).length}`)
      expect(TABLES[i]!.lines.map(({ id, title }) => [id, title])).toEqual(itemsOf(tab.id).map(({ id, title }) => [id, title]))
    })
  })

  it('AC-12509.2: 꼴(숫자 · 글 · 펼쳐 보기 · 건너뜀)과 끝 묶음', () => {
    const SHAPES: Record<string, [CardSpec['shape'], boolean]> = { 수: ['num', false], 글: ['text', false], 펼: ['open', false], '수·끝': ['num', true], '끝·건너뜀': ['skip', true] }
    expect(CARD_SPECS.map(({ id, shape, tail }) => [id, shape, tail === true])).toEqual(LINES.map(({ id, shape }) => [id, ...SHAPES[shape]!]))
  })

  it('AC-12509.2: 방향', () => {
    const DIRS: Record<string, CardSpec['dir']> = { '↑': 1, '↓': -1, '0': 0, '–': 0 }
    expect(CARD_SPECS.map(({ id, dir }) => [id, dir])).toEqual(LINES.map(({ id, dir }) => [id, DIRS[dir]]))
  })

  // 백틱 안이 글이다. 둘째 글이 있는 카드: c85 끝난 달 · c2 달로 그리는 긴 기간('날' 자리가 '달')
  const expected = ({ id, note }: Line, span: Span): string => {
    const words = noteWords(span, TODAY)
    const texts = [...note.matchAll(/`([^`]*)`/g)].map((found) => found[1]!)
    const long = span.kind === 'q12m' || span.kind === 'ytd'
    const text = id === 'c85' && span.kind === 'month' ? texts[1]! : id === 'c2' && long ? texts[0]!.replace(/날$/, texts[2]!) : (texts[0] ?? '')
    return text.replaceAll('{지난달}', words.last).replaceAll('{지지난달}', words.before).replaceAll('{그 달}', words.goal).replaceAll('{앞 기간}', words.prevName)
  }
  it.each<[string, Span]>([
    ['2026년 9월', { kind: 'month', month: '2026-09' }],
    ['최근 30일', { kind: 'q30d' }],
    ['최근 12달', { kind: 'q12m' }],
    ['올해 누적', { kind: 'ytd' }],
  ])('AC-12509.2: 줄 작은 글(%s)', (_name, span) => {
    const words = noteWords(span, TODAY)
    expect(CARD_SPECS.map((spec) => [spec.id, spec.note(words)])).toEqual(LINES.map((line) => [line.id, expected(line, span)]))
  })

  it('AC-12510.3: 의사랑에서 되는 카드가 표의 ○ 스물둘이다', () => {
    const marked = linesOf((line) => !line.people && line.seventh === '○')
    expect(marked).toHaveLength(22)
    expect(idsOf((spec) => spec.uis)).toEqual(marked)
  })

  it('AC-12510.4: 옛 달에 되는 카드가 표의 ○ 서른하나 + ◎ 여섯이다', () => {
    const [byDays, byToday] = [linesOf((line) => line.old === '○'), linesOf((line) => line.old === '◎')]
    expect([byDays.length, byToday.length]).toEqual([31, 6])
    expect(idsOf((spec) => spec.old === 'month')).toEqual(byDays)
    expect(idsOf((spec) => spec.old === 'today')).toEqual(byToday)
  })

  it('AC-12509.2: 원장님이 한 분이면 채우는 여덟 장과 비우는 여덟 장(c34 포함)', () => {
    const show = linesOf((line) => line.people && line.seventh.startsWith('채움'))
    const blank = linesOf((line) => (line.people && line.seventh === '비움') || line.why === '원장님 한 분 = 비움')
    expect([show.length, blank.length]).toEqual([8, 8])
    expect(idsOf((spec) => spec.single === 'show')).toEqual(show)
    expect(idsOf((spec) => spec.single === 'blank')).toEqual(blank)
  })

  it('AC-12510.10: 오늘 기준 달 조각만 쓰는 카드는 다섯이고, 고른 기간 저장본은 보지 않는다', () => {
    expect(idsOf((spec) => spec.months === true)).toEqual(['c32', 'c33', 'c35', 'c36', 'c46'])
    expect(idsOf((spec) => spec.months === true && spec.snap)).toEqual([])
  })
})
