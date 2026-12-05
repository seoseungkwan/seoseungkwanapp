import { describe, expect, it } from 'vitest'
import { BODY_PARTS, bodyPartOf, partOfWith } from './bodyParts'

// 상병 → 부위 표(stats-board design.md §7, AC-10014.5). 주상병 KCD 코드를 대문자 · 점 뺀 앞글자로 아홉 칸에 묶는다.
// 긴 앞글자가 먼저 맞고, 표 밖 코드는 모두 '기타'다. 코드는 모두 지어낸 예다

const TABLE: Record<string, readonly string[]> = {
  목: ['M50', 'M542', 'M531', 'S13', 'S12'],
  어깨: ['M75', 'M1901', 'M2551', 'S43', 'S42'],
  팔꿈치: ['M770', 'M771', 'M702', 'M2552', 'S53'],
  '손목·손': ['G560', 'M653', 'M654', 'M18', 'M700', 'S63', 'S62', 'S61'],
  허리: ['M51', 'M543', 'M544', 'M545', 'M480', 'M431', 'M533', 'S33', 'S32'],
  엉덩이: ['M16', 'M2555', 'M706', 'M707', 'S73', 'S72'],
  무릎: ['M17', 'M22', 'M23', 'M705', 'M765', 'M2556', 'S83', 'S82'],
  '발목·발': ['M722', 'M766', 'M773', 'M201', 'M2557', 'S93', 'S92'],
}

const nameOf = (code: string) => BODY_PARTS.find((part) => part.id === bodyPartOf(code))?.name

describe('AC-10014.5 부위 표: 주상병 코드 → 아홉 부위', () => {
  it('AC-10014.5: 부위 차례는 목 → 발목·발, 기타가 끝이고 아홉 칸이다', () => {
    expect(BODY_PARTS.map((part) => part.name)).toEqual(['목', '어깨', '팔꿈치', '손목·손', '허리', '엉덩이', '무릎', '발목·발', '기타'])
    expect(new Set(BODY_PARTS.map((part) => part.id)).size).toBe(9)
    expect(BODY_PARTS.at(-1)).toMatchObject({ id: 'other', prefixes: [] })
  })

  it('AC-10014.5: 표의 앞글자는 design.md §7 그대로다', () => {
    for (const part of BODY_PARTS.slice(0, 8)) expect([...part.prefixes]).toEqual(TABLE[part.name])
  })

  it('AC-10014.5: 앞글자로 시작하는 코드는 그 부위다(뒤 글자가 더 붙어도)', () => {
    for (const [name, prefixes] of Object.entries(TABLE)) {
      for (const prefix of prefixes) {
        expect(nameOf(prefix)).toBe(name)
        expect(nameOf(`${prefix}9`)).toBe(name)
      }
    }
    expect(nameOf('M5420')).toBe('목')
    expect(nameOf('S8301')).toBe('무릎')
    expect(nameOf('M2551')).toBe('어깨')
    expect(nameOf('M2556')).toBe('무릎')
  })

  it('AC-10014.5: 점 · 소문자 · 앞뒤 빈칸이 있어도 같은 부위다', () => {
    expect(nameOf('M54.5')).toBe('허리')
    expect(nameOf(' m17.0 ')).toBe('무릎')
    expect(nameOf('s83.01')).toBe('무릎')
  })

  it('AC-10014.5: 표 밖 주상병은 모두 기타다(M25 혼자 · M54 혼자 · 빈 코드 포함)', () => {
    for (const code of ['M7966', 'J00', 'R51', 'M25', 'M54', 'M541', 'Z000', '']) expect(bodyPartOf(code)).toBe('other')
  })

  it('AC-10014.5: 긴 앞글자가 먼저 맞는다', () => {
    const table = [
      { id: 'a', prefixes: ['M5'] },
      { id: 'b', prefixes: ['M54'] },
      { id: 'c', prefixes: ['M545'] },
    ] as const
    expect(partOfWith('M5451', table, 'z')).toBe('c')
    expect(partOfWith('M5401', table, 'z')).toBe('b')
    expect(partOfWith('M5001', table, 'z')).toBe('a')
    expect(partOfWith('S1', table, 'z')).toBe('z')
  })
})
