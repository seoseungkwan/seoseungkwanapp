import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// ui-mockb AC-17210.1: 시안 B로 배치 · 움직임 · 장식을 바꾼 뒤에도 기능 · 단추는 하나도 빠지지 않는다
// (사용자: "Html처럼 만들어 기능은 다.그대로 두고", "배치도 바꿔 기능은 다 똑같이 쓸수있게하고").
// 바꾸기 전(운영 89267b5e)과 뒤(2a3f4099)의 체험판 1440 사진 훑기에서 모은 화면별 button · a · input 글 목록을 견준다.
// 체험 자료는 서버 '오늘'에 맞춰 지어지므로 두 판을 같은 날 찍었다(12-21).
// 목록은 지어낸 체험 자료에서 모았고, 사람 이름(○ 가림) · 메일 모양 줄은 빼고 숫자는 #로 바꿔 두었다(날짜 · 건수 차이를 없앰).
// 글은 화면에 보이는 글(innerText)이라 aria-hidden 장식(단계 숫자 · 구분점)도 섞인다.
// 같은 글의 단추가 여럿이면 목록에 그 수만큼 있다 — 같은 이름 단추 둘 가운데 하나가 빠져도 잡는다(예: 통계 [이 기간 불러오기] 둘, AC-17205.1).
type Controls = { base: string; note: string; screens: Record<string, string[]> }

const read = (name: string): Controls =>
  JSON.parse(readFileSync(path.join(process.cwd(), 'docs/mockups/ui-mockb', name), 'utf8')) as Controls

// design.md §7 '바뀐 글' 표에 든 단추 · 링크 글, 그리고 읽는 이름은 같고 aria-hidden 장식만 바뀐 글만 여기에 적는다(전 → 뒤).
// 그 밖의 글은 바뀌면 안 된다
const RENAMED: Record<string, string> = {
  // 청구 단계 줄(design.md §5 '단계 줄 26px 동그라미'): 끝난 단계는 숫자 대신 ✓ 그림 — 숫자 · 그림은 aria-hidden이라 읽는 이름은 그대로
  'button # 날짜 고르기': 'button 날짜 고르기',
  'button # 점검 결과': 'button 점검 결과',
  // 예약 합계 줄(시안 .week-info, AC-17206.2): 항목 사이 aria-hidden '·' 대신 간격. 사진 훑기는 글을 80자에서 자른다
  'button 이 주 합계 예약 # · 취소 # (#.#%) · 변경 # (#.#%) · 안 옴 # (#.#%) 시행자': 'button 이 주 합계 예약 # 취소 # (#.#%) 변경 # (#.#%) 안 옴 # (#.#%) 시행자·종류별 ▾',
  'button 이 날 합계 예약 # · 취소 # (#.#%) · 변경 # (#.#%) · 안 옴 # (#.#%) 시행자': 'button 이 날 합계 예약 # 취소 # (#.#%) 변경 # (#.#%) 안 옴 # (#.#%) 시행자·종류별 ▾',
  'button 이 달 합계 예약 # · 취소 # (#.#%) · 변경 # (#.#%) · 안 옴 # (#.#%)': 'button 이 달 합계 예약 # 취소 # (#.#%) 변경 # (#.#%) 안 옴 # (#.#%) 시행자·종류',
}

const countOf = (rows: readonly string[]) => {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row, (counts.get(row) ?? 0) + 1)
  return counts
}

/** 화면마다 바꾸기 전 글이 바꾼 뒤에 모자라는 것('화면: 글 (전 n → 뒤 m)'). 바뀐 글은 옛 글 수 + 새 글 수로 센다 */
function missingRows(before: Record<string, readonly string[]>, after: Record<string, readonly string[]>): string[] {
  const missing: string[] = []
  for (const [name, rows] of Object.entries(before)) {
    const now = countOf(after[name] ?? [])
    for (const [row, need] of countOf(rows)) {
      const renamed = RENAMED[row]
      const have = (now.get(row) ?? 0) + (renamed === undefined ? 0 : (now.get(renamed) ?? 0))
      if (have < need) missing.push(`${name}: ${row} (전 ${need} → 뒤 ${have})`)
    }
  }
  return missing
}

describe('AC-17210.1: 바꾼 뒤 단추 · 링크 · 입력 칸 목록은 바꾸기 전 목록을 모두 품는다', () => {
  const before = read('controls-before.json')
  const after = read('controls-after.json')

  it('AC-17210.1: 바꾸기 전에 찍은 화면은 바꾼 뒤에도 모두 찍혔다', () => {
    expect(Object.keys(before.screens).length).toBeGreaterThanOrEqual(90)
    expect(Object.keys(before.screens).filter((name) => !(name in after.screens))).toEqual([])
  })

  it('AC-17210.1: 화면마다 바꾸기 전의 단추 · 링크 · 입력 칸 글이 바꾼 뒤에도 그 수만큼 있다(§7 바뀐 글만 예외)', () => {
    // 바뀐 글은 그 화면에 옛 글과 새 글을 합쳐 그 수만큼 있으면 된다(지금 단계는 숫자 그대로라 옛 글 그대로)
    expect(missingRows(before.screens, after.screens)).toEqual([])
  })

  it('AC-17210.1: 같은 글 단추 둘 가운데 하나만 빠져도 견주기가 잡는다', () => {
    const was = { stats: ['button 이 기간 불러오기', 'button 이 기간 불러오기', 'button 더 불러오기'] }
    expect(missingRows(was, { stats: ['button 이 기간 불러오기', 'button 더 불러오기'] })).toEqual(['stats: button 이 기간 불러오기 (전 2 → 뒤 1)'])
    expect(missingRows(was, { stats: ['button 더 불러오기', 'button 이 기간 불러오기', 'button 이 기간 불러오기', 'button 새 단추'] })).toEqual([])
  })

  it('AC-17210.1: 목록은 같은 글을 그 수만큼 남긴다 — 통계 요약의 [이 기간 불러오기]는 머리말 · 거르기 카드 둘이다', () => {
    for (const list of [before, after]) {
      expect((list.screens.stats ?? []).filter((row) => row === 'button 이 기간 불러오기')).toHaveLength(2)
    }
  })

  it('AC-17210.1: 목록에는 사람 이름 가림(○) · 메일 모양 줄이 없고 숫자는 #로 바뀌어 있다', () => {
    for (const list of [before, after]) {
      const rows = Object.values(list.screens).flat()
      expect(rows.length).toBeGreaterThan(1000)
      expect(rows.filter((row) => /○|@|\d/.test(row))).toEqual([])
    }
  })
})
