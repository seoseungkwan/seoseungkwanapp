import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// ui-mockb AC-17210.1: 시안 B로 배치 · 움직임 · 장식을 바꾼 뒤에도 기능 · 단추는 하나도 빠지지 않는다
// (사용자: "Html처럼 만들어 기능은 다.그대로 두고", "배치도 바꿔 기능은 다 똑같이 쓸수있게하고").
// 바꾸기 전(f5997023 = 89267b5e와 단추 같음)과 뒤의 체험판 1440 사진 훑기에서 모은 화면별 button · a · input 글 목록을 견준다.
// 목록은 지어낸 체험 자료에서 모았고, 사람 이름(○ 가림) · 메일 모양 줄은 빼고 숫자는 #로 바꿔 두었다(날짜 · 건수 차이를 없앰).
type Controls = { base: string; note: string; screens: Record<string, string[]> }

const read = (name: string): Controls =>
  JSON.parse(readFileSync(path.join(process.cwd(), 'docs/mockups/ui-mockb', name), 'utf8')) as Controls

// design.md §7 '바뀐 글' 표에 든 단추 · 링크 글만 여기에 적는다(전 → 뒤). 표 밖의 글은 바뀌면 안 된다
const RENAMED: Record<string, string> = {}

describe('AC-17210.1: 바꾼 뒤 단추 · 링크 · 입력 칸 목록은 바꾸기 전 목록을 모두 품는다', () => {
  const before = read('controls-before.json')
  const after = read('controls-after.json')

  it('AC-17210.1: 바꾸기 전에 찍은 화면은 바꾼 뒤에도 모두 찍혔다', () => {
    expect(Object.keys(before.screens).length).toBeGreaterThanOrEqual(90)
    expect(Object.keys(before.screens).filter((name) => !(name in after.screens))).toEqual([])
  })

  it('AC-17210.1: 화면마다 바꾸기 전의 단추 · 링크 · 입력 칸 글이 바꾼 뒤에도 있다(§7 바뀐 글만 예외)', () => {
    const missing: string[] = []
    for (const [name, rows] of Object.entries(before.screens)) {
      const now = new Set(after.screens[name] ?? [])
      for (const row of rows) {
        if (!now.has(RENAMED[row] ?? row)) missing.push(`${name}: ${row}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('AC-17210.1: 목록에는 사람 이름 가림(○) · 메일 모양 줄이 없고 숫자는 #로 바뀌어 있다', () => {
    for (const list of [before, after]) {
      const rows = Object.values(list.screens).flat()
      expect(rows.length).toBeGreaterThan(1000)
      expect(rows.filter((row) => /○|@|\d/.test(row))).toEqual([])
    }
  })
})
