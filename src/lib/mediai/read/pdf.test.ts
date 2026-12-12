import { describe, expect, it } from 'vitest'
import { readBlocks, ReadError } from './index'
import { pdf, PDF_LOCK, type Line } from './samples.test.data'

// PDF 읽기(specs/mediai REQ-13002, design 4절). 글자표가 든 글꼴 · 글자표가 파일 밖에 있는 글꼴을 직접 짠 지어낸 파일이다

const read = async (bytes: Uint8Array) => (await readBlocks('메뉴얼.pdf', bytes)).map((b) => `${b.kind}|${b.text}`)
const problem = (bytes: Uint8Array) =>
  readBlocks('메뉴얼.pdf', bytes).then(
    () => '읽힘',
    (e: unknown) => (e instanceof ReadError ? e.problem : `다른 오류 ${String(e)}`),
  )
/** 위에서부터 gap 간격으로 줄을 놓는다 */
const stack = (texts: readonly string[], { top = 700, gap = 16, ...rest }: Partial<Line> & { top?: number; gap?: number } = {}): Line[] =>
  texts.map((text, i) => ({ text, y: top - i * gap, ...rest }))
const FULL = '접수는 아홉 시부터 받고 신분증을 꼭 확인한 다음에 접수증을 드리며 자리로'

describe('AC-13002.1 PDF', () => {
  it('AC-13002.1: 이어진 줄은 한 문단, 사이가 넓거나 짧게 끝난 줄 뒤는 새 문단이 된다', async () => {
    const bytes = pdf([[...stack([FULL, '안내해요. 초진은 종이를 적어요.', '짧은 줄 뒤예요.']), ...stack(['멀리 떨어진 글이에요.'], { top: 600 })]])
    expect(await read(bytes)).toEqual([`para|${FULL} 안내해요. 초진은 종이를 적어요.`, 'para|짧은 줄 뒤예요.', 'para|멀리 떨어진 글이에요.'])
  })

  it('AC-13002.1: 번호로 시작하는 줄은 새 문단, 큰 글자 줄은 제목이 된다', async () => {
    const bytes = pdf([
      [
        { text: '접수 메뉴얼', y: 740, size: 18 },
        ...stack([FULL, '1. 접수', '신분증을 봐요.', '2. 수납', '카드를 받아요.']),
      ],
    ])
    expect(await read(bytes)).toEqual(['head|접수 메뉴얼', `para|${FULL}`, 'para|1. 접수', 'para|신분증을 봐요.', 'para|2. 수납', 'para|카드를 받아요.'])
  })

  it('AC-13002.1: 한 줄에 떨어져 놓인 글은 빈칸으로 잇는다(표 줄)', async () => {
    const bytes = pdf([[{ text: '도수치료 사십 분', y: 700 }, { text: '칠만 원', y: 700, x: 300 }, { text: '끝이에요 그렇죠', y: 650 }]])
    expect(await read(bytes)).toEqual(['para|도수치료 사십 분 칠만 원', 'para|끝이에요 그렇죠'])
  })

  it('AC-13002.1: 표 줄은 촘촘히 이어져도 줄마다 따로 남는다', async () => {
    const cells = (y: number, ...texts: string[]): Line[] => texts.map((text, i) => ({ text, y, x: 60 + i * 200 }))
    const bytes = pdf([[...cells(700, '구분', '시간', '금액'), ...cells(684, '도수치료', '사십 분', '칠만 원'), ...cells(668, '충격파', '십 분', '오만 원'), { text: '문의는 원무과로 해요', y: 652 }]])
    expect(await read(bytes)).toEqual(['para|구분 시간 금액', 'para|도수치료 사십 분 칠만 원', 'para|충격파 십 분 오만 원', 'para|문의는 원무과로 해요'])
  })

  it('AC-13002.1: 쪽 번호 줄은 빼고, 쪽마다 되풀이된 줄은 맨 뒤에 한 번만 둔다', async () => {
    const page = (n: number, text: string): Line[] => [
      { text: '새봄의원 안에서만 봄', y: 780, size: 8 },
      ...stack([text, '여기에 12']),
      { text: `- ${n} -`, y: 30, size: 8 },
    ]
    const bytes = pdf([page(1, '첫 쪽 글이에요.'), page(2, '둘째 쪽 글이에요.'), page(3, '셋째 쪽 글이에요.')])
    expect(await read(bytes)).toEqual([
      'para|첫 쪽 글이에요.',
      'para|여기에 12',
      'para|둘째 쪽 글이에요.',
      'para|여기에 12',
      'para|셋째 쪽 글이에요.',
      'para|여기에 12',
      'head|머리말과 꼬리말',
      'para|새봄의원 안에서만 봄',
    ])
    // 쪽 차례와 맞지 않는 숫자 줄은 글이다
    expect(await read(pdf([stack(['내선 번호는 이거예요.', '119']), stack(['주차 번호는 이거예요.', '4885'])]))).toEqual([
      'para|내선 번호는 이거예요.',
      'para|119',
      'para|주차 번호는 이거예요.',
      'para|4885',
    ])
  })

  it('AC-13002.1: 쪽이 바뀌어도 끝나지 않은 문장은 한 문단으로 잇는다', async () => {
    expect(await read(pdf([stack([FULL], { top: 60 }), stack(['안내해요. 그다음은 수납이에요.'])]))).toEqual([`para|${FULL} 안내해요. 그다음은 수납이에요.`])
  })
})

describe('AC-13002.4 읽을 수 없는 PDF', () => {
  it('AC-13002.4: 글자 없는 PDF(사진) → picture', async () => {
    expect(await problem(pdf([[]]))).toBe('picture')
    expect(await problem(pdf([[{ text: '표지', y: 700 }], [], []]))).toBe('picture')
  })

  it('AC-13002.4: 글자표가 파일 밖에 있는 글꼴 → font(모두 그 글꼴이어도 picture가 아니라 font)', async () => {
    expect(await problem(pdf([stack([FULL, FULL], { outer: true })]))).toBe('font')
  })

  it('AC-13002.4: 한 쪽만 그 글꼴이고 다른 쪽은 잘 읽혀도 → font', async () => {
    const good = stack([FULL, FULL, FULL])
    expect(await problem(pdf([good, [...good, { text: '빠질 글', y: 300, outer: true }], good]))).toBe('font')
  })

  it('AC-13002.4: 알 수 없는 글자가 한 쪽의 1할을 넘음 → font, 그보다 적으면 읽는다', async () => {
    const good = stack([FULL, FULL, FULL])
    expect(await problem(pdf([good, [{ text: FULL, y: 700 }, { text: '가나다라마바사아자차', y: 680, junk: true }]]))).toBe('font')
    expect(await problem(pdf([[...good, { text: '가', y: 300, junk: true }]]))).toBe('읽힘')
  })

  it('AC-13002.4: 암호를 물어야 열리는 PDF → locked', async () => {
    expect(await problem(pdf([stack([FULL])], { trailer: PDF_LOCK }))).toBe('locked')
  })

  it('AC-13002.4: 깨진 PDF · 끝이 잘린 PDF → kind', async () => {
    const whole = pdf([stack([FULL, FULL]), stack([FULL, FULL])])
    expect(await problem(new TextEncoder().encode('%PDF-1.7\n깨진 파일'))).toBe('kind')
    expect(await problem(whole.subarray(0, whole.length - 900))).toBe('kind')
  })

  it('AC-13002.1: 받은 바이트를 바꾸거나 비우지 않는다', async () => {
    const bytes = pdf([stack([FULL])])
    const before = bytes.slice()
    await readBlocks('a.pdf', bytes)
    expect(bytes).toEqual(before)
  })
})
