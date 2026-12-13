import { describe, expect, it } from 'vitest'
import type { SectionDraft } from '@/types/mediai'
import type { Block } from './read/types'
import { splitSections } from './split'

// 글 조각 → 꼭지(specs/mediai AC-13002.3, design 4절 '나누기'). 글은 모두 지어낸 것이다

const head = (text: string, level?: number): Block => ({ kind: 'head', text, level })
const p = (text: string): Block => ({ kind: 'para', text })
const row = (text: string): Block => ({ kind: 'row', text })
const show = (sections: readonly SectionDraft[]) => sections.map((s) => `${s.title}|${s.body}`)
const split = (...blocks: Block[]) => show(splitSections(blocks, '접수 메뉴얼'))
const bare = (text: string) => text.replace(/\s+/g, '')

/**
 * 꼭지를 차례로 이어 붙인 글: 앞 꼭지와 같은 제목은 다시 쓰지 않고, `앞 > 뒤` 제목은 앞 꼭지와 다른 데부터 쓴다.
 * 메뉴얼 이름과 본문 첫머리에서 딴 제목은 원문의 글이 아니므로 쓰지 않는다
 */
function joined(sections: readonly SectionDraft[], docName: string): string {
  let last: string[] = []
  const untitled = sections.every(({ title, body }) => body.startsWith(title))
  return bare(
    sections
      .map(({ title, body }) => {
        const path = title === docName || untitled ? [] : title.split(' > ')
        let same = 0
        while (same < path.length && same < last.length && path[same] === last[same]) same += 1
        last = path
        return `${path.slice(same).join('')}${body}`
      })
      .join(''),
  )
}

describe('AC-13002.3 제목에서 나눈다', () => {
  it('AC-13002.3: 문서의 제목 모양에서 나누고, 첫 제목 앞 글은 메뉴얼 이름을 제목으로 쓴다', () => {
    expect(split(p('머리 글.'), head('접수'), p('신분증을 봐요.'), row('가: 1, 나: 2'), head('수납'), p('카드를 받아요.'))).toEqual([
      '접수 메뉴얼|머리 글.',
      '접수|신분증을 봐요.\n가: 1, 나: 2',
      '수납|카드를 받아요.',
    ])
  })

  it.each(['1. 접수', '1) 접수', '가. 접수', '제1조 접수', '제 2 장 접수', '■ 접수', '▶ 접수', '[접수]', '<접수>', '1-2. 접수', 'Ⅱ. 접수'])(
    'AC-13002.3: 번호 붙은 짧은 줄은 제목이다 — %s',
    (title) => {
      expect(split(p('앞 글.'), p(title), p('신분증을 봐요.'))).toEqual(['접수 메뉴얼|앞 글.', `${title}|신분증을 봐요.`])
    },
  )

  it.each([
    '1. 신분증을 확인한다.',
    '1. 신분증을 확인하고 접수증을 뽑은 다음 환자분을 자리로 안내하고 이름을 다시 한번 부르기',
    '3.5cc 주사',
    '2026. 12. 1 바뀜',
    '1,000원 할인',
    '가나다 병원',
    '- 신분증',
  ])('AC-13002.3: 마침표로 끝나거나 길거나 번호가 아닌 줄은 본문이다 — %s', (text) => {
    expect(split(head('접수'), p(text), p('다음 글.'))).toEqual([`접수|${text}\n다음 글.`])
  })

  it('AC-13002.3: 표 줄은 번호로 시작해도 제목이 아니다', () => {
    expect(split(head('접수'), row('1. 가 / 2. 나'), p('글.'))).toEqual(['접수|1. 가 / 2. 나\n글.'])
  })

  it('AC-13002.3: 본문 없는 제목은 다음 제목 앞에 붙고, 그 아래 꼭지마다 같이 붙는다', () => {
    expect(split(head('접수', 1), head('초진', 2), p('가.'), head('재진', 2), p('나.'), head('수납', 1), p('다.'))).toEqual(['접수 > 초진|가.', '접수 > 재진|나.', '수납|다.'])
    expect(split(p('■ 접수'), p('1. 초진'), p('가.'), p('2. 재진'), p('나.'), p('■ 수납'), p('다.'))).toEqual(['■ 접수 > 1. 초진|가.', '■ 접수 > 2. 재진|나.', '■ 수납|다.'])
    // 단계를 모르는 제목끼리도 붙는다
    expect(split(head('접수'), head('초진'), p('가.'), head('재진'), p('나.'))).toEqual(['접수 > 초진|가.', '재진|나.'])
  })

  it('AC-13002.3: 본문 없이 이어진 짧은 번호 줄(차례 목록)은 제목이 아니라 그 꼭지의 본문이다', () => {
    expect(split(p('■ 접수 차례'), p('1. 이름 확인'), p('2. 접수증 출력'), p('3. 자리 안내'), p('■ 수납'), p('카드를 받아요.'))).toEqual([
      '■ 접수 차례|1. 이름 확인\n2. 접수증 출력\n3. 자리 안내',
      '■ 수납|카드를 받아요.',
    ])
  })

  it('AC-13002.3: 번호 목록 바로 뒤에 글이 와도 목록의 끝 줄을 제목으로 보지 않는다', () => {
    expect(split(head('초진'), p('1. 신분증 확인'), p('2. 접수증 출력'), p('3. 대기실 안내'), p('가격은 표와 같아요.'))).toEqual([
      '초진|1. 신분증 확인\n2. 접수증 출력\n3. 대기실 안내\n가격은 표와 같아요.',
    ])
    // 뒤에 다음 번호가 글과 함께 이어지면 목록이 아니라 제목들이다
    expect(split(p('1. 접수'), p('2. 수납'), p('카드를 받아요.'), p('3. 예약'), p('전화로 받아요.'))).toEqual(['접수 메뉴얼|1. 접수', '2. 수납|카드를 받아요.', '3. 예약|전화로 받아요.'])
    // 차례 뒤에 번호가 처음부터 다시 시작하면 제목이다
    expect(split(p('1. 접수'), p('2. 수납'), p('1. 접수'), p('신분증을 봐요.'), p('2. 수납'), p('카드를 받아요.'))).toEqual([
      '접수 메뉴얼|1. 접수\n2. 수납',
      '1. 접수|신분증을 봐요.',
      '2. 수납|카드를 받아요.',
    ])
  })

  it('AC-13002.3: 문서의 개요 번호로 적은 차례 목록도 제목이 아니라 본문이다', () => {
    // 한글 문서는 차례 목록도 개요 모양(제목)으로 적는 일이 많다
    expect(split(head('접수', 1), head('1. 이름 확인', 2), head('2. 접수증 출력', 2), head('3. 자리 안내', 2), p('웃으며 해요.'), head('수납', 1), p('카드를 받아요.'))).toEqual([
      '접수|1. 이름 확인\n2. 접수증 출력\n3. 자리 안내\n웃으며 해요.',
      '수납|카드를 받아요.',
    ])
    // 글이 딸린 개요 번호와 아래 단계가 있는 개요 번호는 제목이다
    expect(split(head('1. 접수', 1), head('가. 초진', 2), p('가.'), head('나. 재진', 2), p('나.'), head('2. 수납', 1), p('다.'))).toEqual([
      '1. 접수 > 가. 초진|가.',
      '1. 접수 > 나. 재진|나.',
      '2. 수납|다.',
    ])
    expect(split(head('1. 접수', 1), head('2. 수납', 1), head('가. 카드', 2), p('다.'))).toEqual(['접수 메뉴얼|1. 접수', '2. 수납 > 가. 카드|다.'])
  })

  it('AC-13002.3: 맨 끝에 본문 없이 남은 제목도 잃지 않는다', () => {
    expect(split(head('접수'), p('가.'), head('수납'))).toEqual(['접수|가.', '수납|수납'])
    expect(split(head('접수'), p('가.'), head('수납'), head('예약'))).toEqual(['접수|가.', '수납 > 예약|수납 > 예약'])
    expect(split(p('1. 접수'))).toEqual(['1. 접수|1. 접수'])
  })

  it('AC-13002.3: 120자를 넘는 제목은 자르고 온 글을 본문에 남긴다', () => {
    const names = Array.from({ length: 4 }, (_, i) => `${i}${'긴'.repeat(39)}`)
    const [section, ...rest] = splitSections([...names.map((n, i) => head(n, i + 1)), p('글.')], '메뉴얼')
    expect(rest).toEqual([])
    expect(section.title).toHaveLength(120)
    expect(section.body).toBe(`${names.join(' > ')}\n글.`)
    // 제목 모양이 걸린 긴 글 · 문장은 본문이다
    const sentence = `${'가나다라마바사아자차 '.repeat(5)}해요.`
    expect(split(head('접수'), head(sentence), head('긴'.repeat(130)), p('글.'))).toEqual([`접수|${sentence}\n${'긴'.repeat(130)}\n글.`])
  })

  it('AC-13002.3: 제목이 하나도 없으면 500자로 나누고 본문 첫 문장 앞 30자를 제목으로 쓴다', () => {
    const line = (i: number) => `${i}번째 문단은 이렇게 길게 이어지는 설명이라서 서른 자를 넘겨요. 둘째 문장이에요.`
    const sections = splitSections(Array.from({ length: 30 }, (_, i) => p(line(i))), '접수 메뉴얼')
    expect(sections.length).toBeGreaterThan(2)
    for (const { title, body } of sections) {
      expect(body.length).toBeLessThanOrEqual(500)
      expect(title).toBe(body.slice(0, 30).trim())
    }
    expect(split(p('짧아요. 다음 문장이에요.'))).toEqual(['짧아요.|짧아요. 다음 문장이에요.'])
  })
})

describe('AC-13002.5 긴 표를 나눠도 표 이름과 단위가 남는다', () => {
  const rows = Array.from({ length: 30 }, (_, i) => row(`품목: 가짜 품목 ${i + 1}, 금액: ${i + 1}0,000, 비고: 하루 전에 미리 말한다`))

  it('AC-13002.5: 500자를 넘어 나뉜 꼭지마다 표 이름과 (단위: 원)이 앞에 다시 있다', () => {
    const got = splitSections([head('비급여'), p('2026년 품목 가격'), p('(단위: 원)'), ...rows], '메뉴얼')
    expect(got.length).toBeGreaterThan(2)
    for (const { title, body } of got) {
      expect(title).toBe('비급여')
      expect(body.startsWith('2026년 품목 가격\n(단위: 원)\n품목: ')).toBe(true)
      expect(body.length).toBeLessThanOrEqual(500)
      for (const line of body.split('\n').slice(2)) expect(rows.map((r) => r.text)).toContain(line)
    }
    expect(got.flatMap((s) => s.body.split('\n').slice(2))).toEqual(rows.map((r) => r.text))
  })

  it('AC-13002.5: 표 위의 문장은 표 이름이 아니고, 표 뒤의 글에는 표 이름을 붙이지 않는다', () => {
    const after = Array.from({ length: 12 }, (_, i) => p(`표 뒤에 이어지는 ${i + 1}번째 설명 문장은 표와 상관이 없는 긴 글이라서 따로 나뉜다.`))
    const got = splitSections([head('비급여'), p('아래 표를 본다.'), ...rows.slice(0, 12), ...after], '메뉴얼')
    expect(got.filter((s) => s.body.includes('아래 표를 본다.'))).toHaveLength(1)
    const named = splitSections([head('비급여'), p('품목 가격'), ...rows.slice(0, 12), ...after], '메뉴얼')
    const last = named[named.length - 1].body
    expect(last.startsWith('표 뒤에')).toBe(true)
    expect(named.filter((s) => s.body.startsWith('품목 가격')).length).toBeGreaterThan(1)
  })
})

describe('AC-13002.3 500자마다 문장 자리에서 자른다', () => {
  it('AC-13002.3: 자른 꼭지는 같은 제목을 갖고 문단 끝이나 문장 끝에서 잘린다', () => {
    const para1 = '접수는 아홉 시부터예요. '.repeat(30).trim()
    const para2 = '점심은 한 시부터예요. '.repeat(50).trim()
    const sections = splitSections([head('접수'), p(para1), p(para2)], '메뉴얼')
    expect(sections.length).toBeGreaterThan(2)
    expect(new Set(sections.map((s) => s.title))).toEqual(new Set(['접수']))
    for (const { body } of sections) {
      expect(body.length).toBeLessThanOrEqual(500)
      expect(body).toMatch(/요\.$/)
    }
    expect(joined(sections, '메뉴얼')).toBe(bare(`접수${para1}${para2}`))
  })

  it('AC-13002.3: 문장이 500자를 넘으면 빈칸에서, 빈칸도 없으면 글자 사이에서 자른다(그림 글자를 반으로 가르지 않음)', () => {
    const spaced = splitSections([p('가나다라마 '.repeat(200).trim())], '메뉴얼')
    for (const { body } of spaced) expect(body).toMatch(/^가나다라마.*가나다라마$/)
    const solid = splitSections([p(`가${'😀'.repeat(700)}`)], '메뉴얼')
    for (const { body, title } of solid) {
      expect(body.length).toBeLessThanOrEqual(500)
      expect(body.isWellFormed()).toBe(true)
      expect(title.isWellFormed()).toBe(true)
    }
    expect(solid.map((s) => s.body).join('')).toBe(`가${'😀'.repeat(700)}`)
  })

  it.each(['값은 3.5배예요. 다음 문장이에요.', '바뀐 날은 2026. 12. 1. 부터예요. 다음 문장이에요.', '할 일은 가. 접수 나. 수납 이에요. 다음 문장이에요.'])(
    'AC-13002.3: 소수점 · 날짜 · 번호의 점에서는 문장을 자르지 않는다 — %s',
    (rest) => {
      for (let pad = 440; pad < 490; pad++) {
        const text = `${'가'.repeat(pad)} 앞이에요. ${rest}`
        const bodies = splitSections([p(text)], '메뉴얼').map((s) => s.body)
        expect(bodies.join(' ')).toBe(text)
        for (const body of bodies) expect(body).toMatch(/요\.$/)
      }
    },
  )
})

describe('AC-13002.3 원문의 글이 빠지지 않는다', () => {
  // 정해진 씨앗으로 여러 모양의 글을 만든다(같은 씨앗 = 같은 글)
  const random = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const WORDS = ['접수', '신분증', '원무과', '도수치료', '40분', '70,000원', '확인', '안내', '예약', '3.5배', '“꼭”', '(오전)', 'X-ray', '😀', '전화', '대기실에서', '하세요']

  function makeBlocks(seed: number): Block[] {
    const next = random(seed)
    const pick = (n: number) => Math.floor(next() * n)
    const words = (n: number) => Array.from({ length: n }, () => WORDS[pick(WORDS.length)]).join(' ')
    const MARKS = [(i: number) => `${i}. `, (i: number) => `${i}) `, (i: number) => `${'가나다라마바사'[i % 7]}. `, () => '■ ', () => '▶ ', (i: number) => `제${i}조 `, () => '- ']
    return Array.from({ length: 1 + pick(60) }, (_, i): Block => {
      const kind = pick(10)
      if (kind < 2) return { kind: 'head', text: `${words(1 + pick(pick(8) === 0 ? 45 : 4))}${i}`, level: pick(3) === 0 ? undefined : 1 + pick(3) }
      if (kind < 5) return { kind: 'para', text: `${MARKS[pick(MARKS.length)](i + 1)}${words(1 + pick(4))}${pick(3) === 0 ? '.' : ''}` }
      if (kind < 6) return { kind: 'row', text: `구분: ${words(1 + pick(5))}, 값: ${words(pick(12) === 0 ? 200 : 3)}` }
      const sentences = Array.from({ length: 1 + pick(pick(6) === 0 ? 60 : 4) }, () => `${words(1 + pick(9))}.`)
      return { kind: 'para', text: pick(15) === 0 ? words(250) : sentences.join(' ') }
    })
  }

  it.each(Array.from({ length: 300 }, (_, i) => i + 1))('AC-13002.3: 나눈 꼭지를 이어 붙이면 원문과 같다 — 글 %i', (seed) => {
    const blocks = makeBlocks(seed)
    const sections = splitSections(blocks, '메뉴얼')
    for (const { title, body } of sections) {
      expect(title.length).toBeGreaterThan(0)
      expect(title.length).toBeLessThanOrEqual(120)
      expect(body.length).toBeGreaterThan(0)
      expect(body.length).toBeLessThanOrEqual(500)
      expect(title + body).toBe((title + body).trim())
    }
    // 모든 조각의 글이 차례대로 들어 있다(제목이 잘리면 온 글이 본문에 있다)
    const all = joined(sections, '메뉴얼')
    let at = 0
    for (const block of blocks) {
      const found = all.indexOf(bare(block.text), at)
      expect(found, `빠진 글: ${block.text}`).toBeGreaterThanOrEqual(0)
      at = found + bare(block.text).length
    }
  })

  it('AC-13002.3: 본문만 있는 글 · 제목마다 본문이 있는 글은 이어 붙인 것이 원문과 글자 그대로 같다', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const paras = makeBlocks(seed).filter((b) => b.kind !== 'head' && !/^([■▶]|제\d|\d+[.)]|[가-사]\.)/.test(b.text))
      const blocks = paras.flatMap((b, i) => (i % 3 === 0 ? [head(`제목 ${i}`), b] : [b]))
      expect(joined(splitSections(blocks, '메뉴얼'), '메뉴얼')).toBe(bare(blocks.map((b) => b.text).join('')))
      if (paras.length > 0) expect(bare(splitSections(paras, '메뉴얼').map((s) => s.body).join(''))).toBe(bare(paras.map((b) => b.text).join('')))
    }
  })

  it('AC-13002.4: 꼭지가 1,000개를 넘으면 long으로 멈추고, 글이 없으면 빈 목록이다', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => [head(`제목 ${i}`), p('글.')]).flat()
    expect(splitSections(many(1000), '메뉴얼')).toHaveLength(1000)
    expect(() => splitSections(many(1001), '메뉴얼')).toThrow(expect.objectContaining({ name: 'ReadError', problem: 'long' }))
    expect(splitSections([], '메뉴얼')).toEqual([])
  })

  it('AC-13002.3: 메뉴얼 이름이 비었거나 길어도 제목은 1~120자다', () => {
    expect(splitSections([p('앞 글이에요.'), head('접수'), p('가.')], ' ')[0].title).toBe('앞 글이에요.')
    expect(splitSections([p('앞 글.'), head('접수'), p('가.')], '긴'.repeat(150))[0].title).toBe('긴'.repeat(120))
  })
})
