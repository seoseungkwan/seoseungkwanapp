// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { errorInfo } from '@/lib/errors'
import type { ErrorCode } from '@/types/errors'
import { ErrorCard } from './ErrorCard'

// 채울 자리({file}·{size})가 있는 번호는 흉내 낸다 — lib/errors.ts에 번호를 더하는 갈래(spec announce TASK-2)를 기다리지 않는다(tasks.md TASK-3).
// E-ANNOUNCE-FILE-SIZE 글은 spec announce requirements.md '화면 글자'의 너무 큰 파일 카드 그대로, E-FAKE-FILL은 채우기 규칙만 보려고 지어낸 번호다.
// 나머지 번호는 진짜 글이다
vi.mock('@/lib/errors', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/errors')>()
  const fake: Record<string, { what: string; fix: string }> = {
    'E-ANNOUNCE-FILE-SIZE': {
      what: '{file} 파일이 너무 커요({size}). 붙이지 않았어요.',
      fix: '한 파일에 50MB까지 붙일 수 있어요. 나눠서 압축하거나 더 작은 파일을 골라 주세요.',
    },
    'E-FAKE-FILL': { what: '{file}·{file}·{size}·{missing}·{constructor}', fix: '{file}은 그대로' },
  }
  return {
    ...real,
    errorInfo: (code: Parameters<typeof real.errorInfo>[0]) => fake[code] ?? real.errorInfo(code),
  }
})

const FILE_SIZE = 'E-ANNOUNCE-FILE-SIZE' as string as ErrorCode
const FAKE_FILL = 'E-FAKE-FILL' as string as ErrorCode
const SIZE_FIX = '한 파일에 50MB까지 붙일 수 있어요. 나눠서 압축하거나 더 작은 파일을 골라 주세요.'

const cardLines = () => [...screen.getByRole('alert').querySelectorAll('p')].map((p) => p.textContent)

afterEach(cleanup)

const AUTH_CODES = [
  'E-AUTH-CALLBACK',
  'E-AUTH-START',
  'E-SIGNUP-FAILED',
  'E-ADMIN-FAILED',
  'E-PAGE-FAILED',
] as const satisfies readonly ErrorCode[]

describe('ErrorCard', () => {
  it.each(AUTH_CODES)('AC-012.1: %s 카드의 문구는 lib/errors.ts의 errorInfo에서 온다', (code) => {
    render(<ErrorCard code={code} />)
    const card = screen.getByRole('alert')
    const info = errorInfo(code)
    expect(within(card).getByText(info.what).tagName).toBe('P')
    expect(within(card).getByText(info.fix).tagName).toBe('P')
  })

  it('AC-012.2: 무엇이 · 어떻게 고치나 · "오류 번호 E-…" 순서로 보인다(목업 로그인 실패 카드)', () => {
    render(<ErrorCard code="E-AUTH-CALLBACK" />)
    const card = screen.getByRole('alert')
    const lines = [...card.querySelectorAll('p')].map((p) => p.textContent)
    expect(lines).toEqual([
      '구글 로그인을 마치지 못했어요',
      '다시 시도해 보세요. 계속되면 오류 번호와 함께 문의해 주세요.',
      '오류 번호 E-AUTH-CALLBACK',
    ])
  })

  it('AC-012.2: 카드 글자는 무엇이·어떻게 고치나·오류 번호뿐이다(링크·단추·다른 글자 없음)', () => {
    render(<ErrorCard code="E-PAGE-FAILED" />)
    const card = screen.getByRole('alert')
    const info = errorInfo('E-PAGE-FAILED')
    expect(card.textContent).toBe(`${info.what}${info.fix}오류 번호 E-PAGE-FAILED`)
    expect(within(card).queryAllByRole('link')).toHaveLength(0)
    expect(within(card).queryAllByRole('button')).toHaveLength(0)
  })

  it('AC-012.2: 원래 오류 내용을 넘길 자리가 없다(속성은 code 하나)', () => {
    // 오류 객체를 넘겨도 화면에 나오지 않는다 — 타입이 막고, 실제로도 그리지 않는다
    const leak = { code: 'E-SIGNUP-FAILED' as const, error: new Error('duplicate key value violates unique constraint') }
    render(<ErrorCard {...(leak as { code: ErrorCode })} />)
    expect(document.body.textContent).not.toContain('duplicate key')
    expect(document.body.textContent).not.toContain('Error')
  })

  it('AC-2102.3: 이유(detail)를 넘기지 않으면 번호 줄은 지금처럼 "오류 번호 <번호>"뿐이다', () => {
    render(<ErrorCard code="E-PATIENTS-SOURCE" />)
    const lines = [...screen.getByRole('alert').querySelectorAll('p')].map((p) => p.textContent)
    expect(lines[2]).toBe('오류 번호 E-PATIENTS-SOURCE')
  })

  it('AC-2102.1: 이유를 넘기면 번호 줄 한 덩어리 글자 끝에 " (<이유>)"가 붙는다', () => {
    render(<ErrorCard code="E-PATIENTS-SOURCE" detail="row-unreadable" />)
    const number = within(screen.getByRole('alert')).getByText('오류 번호 E-PATIENTS-SOURCE (row-unreadable)')
    expect(number.tagName).toBe('P')
  })

  // spec announce REQ-2754 AC-2754.2, design.md 5절: 너무 큰 파일 카드의 무엇이에 파일 이름·크기를 넣는다
  describe('AC-2754.2 fill — 무엇이 글의 {key}를 글자로 채운다', () => {
    it('AC-2754.2: { file, size }를 주면 무엇이 글의 {file}·{size}만 바뀌고 어떻게 고치나·번호 줄은 그대로다', () => {
      render(<ErrorCard code={FILE_SIZE} fill={{ file: '비트_사진_모음.zip', size: '63.4MB' }} />)
      expect(cardLines()).toEqual([
        '비트_사진_모음.zip 파일이 너무 커요(63.4MB). 붙이지 않았어요.',
        SIZE_FIX,
        '오류 번호 E-ANNOUNCE-FILE-SIZE',
      ])
    })

    it('AC-2754.2: 채운 값은 HTML이 아니라 글자다(<b>·<img>도 글자 그대로 보인다)', () => {
      const file = '<b>굵게</b><img src=x onerror=alert(1)>.zip'
      render(<ErrorCard code={FILE_SIZE} fill={{ file, size: '<i>1.0MB</i>' }} />)
      const card = screen.getByRole('alert')
      expect(card.querySelector('b, i, img')).toBeNull()
      const what = within(card).getByText(`${file} 파일이 너무 커요(<i>1.0MB</i>). 붙이지 않았어요.`)
      expect(what.tagName).toBe('P')
      expect(what.children).toHaveLength(0)
    })

    it('AC-2754.2: 값 속 $&·$1·{size} 같은 글도 그대로다(한 번에 한 번만 바꾼다)', () => {
      render(<ErrorCard code={FILE_SIZE} fill={{ file: '$&_$1_$$_{size}.zip', size: '2KB' }} />)
      expect(cardLines()[0]).toBe('$&_$1_$$_{size}.zip 파일이 너무 커요(2KB). 붙이지 않았어요.')
    })

    it('AC-2754.2: 같은 자리가 여럿이면 모두 채우고, 주지 않은 이름·물려받은 이름(constructor)은 그대로, 어떻게 고치나 글은 채우지 않는다', () => {
      render(<ErrorCard code={FAKE_FILL} fill={{ file: 'a.zip', size: '1KB' }} />)
      expect(cardLines()).toEqual(['a.zip·a.zip·1KB·{missing}·{constructor}', '{file}은 그대로', '오류 번호 E-FAKE-FILL'])
    })

    it('AC-2754.2: fill을 주지 않으면 지금 그대로다(무엇이 글을 바꾸지 않는다)', () => {
      render(<ErrorCard code={FILE_SIZE} />)
      expect(cardLines()).toEqual(['{file} 파일이 너무 커요({size}). 붙이지 않았어요.', SIZE_FIX, '오류 번호 E-ANNOUNCE-FILE-SIZE'])
    })

    it('AC-2754.2: 채울 자리가 없는 번호는 fill을 줘도 지금 글 그대로다', () => {
      render(<ErrorCard code="E-AUTH-CALLBACK" fill={{ file: 'a.zip', size: '1KB' }} />)
      expect(cardLines()).toEqual([
        '구글 로그인을 마치지 못했어요',
        '다시 시도해 보세요. 계속되면 오류 번호와 함께 문의해 주세요.',
        '오류 번호 E-AUTH-CALLBACK',
      ])
    })

    it('AC-2754.2: 채운 카드도 모양·글 세 줄 차례가 같다(무엇이 small 600 negative)', () => {
      render(<ErrorCard code={FILE_SIZE} fill={{ file: 'a.zip', size: '1KB' }} />)
      const what = within(screen.getByRole('alert')).getByText('a.zip 파일이 너무 커요(1KB). 붙이지 않았어요.')
      expect((what.getAttribute('class') ?? '').split(/\s+/)).toEqual(expect.arrayContaining(['text-small', 'font-semibold', 'text-negative']))
    })
  })

  it('AC-012.2: 아이콘은 읽지 않는다(aria-hidden)', () => {
    render(<ErrorCard code="E-ADMIN-FAILED" />)
    const svg = screen.getByRole('alert').querySelector('svg')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
  })

  // b2b-redesign REQ-217 AC-217.1, UI_GUIDE '오류 카드·확인 창'
  it('AC-217.1·AC-407.3: 오류 카드 모양 — negative-soft 바탕·rounded-control·테두리 없음·안쪽 12px 16px, 아이콘 16(negative), 무엇이 small 600 negative, 어떻게 small ink-2, 오류 번호 caption ink-2 고정폭, 임의 색 없음', () => {
    render(<ErrorCard code="E-SIGNUP-FAILED" />)
    const card = screen.getByRole('alert')
    const info = errorInfo('E-SIGNUP-FAILED')
    const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
    // 글자 크기 클래스는 줄마다 하나(옛 크기가 겹쳐 남지 않게)
    const sizes = (el: Element) =>
      classes(el).filter((c) => /^text-(?:caption|small|body|lead|subtitle|title|heading-m|heading|metric|display-m|display|table)$/.test(c))

    expect(classes(card)).toEqual(expect.arrayContaining(['bg-negative-soft', 'rounded-control', 'px-4', 'py-3']))
    expect(classes(card).filter((c) => /^(?:[\w-]+:)?(?:border|shadow|ring|outline)(?:-|$)/.test(c))).toEqual([])

    const svg = card.querySelector('svg') as Element
    expect(svg.getAttribute('width')).toBe('16')
    expect(svg.getAttribute('height')).toBe('16')
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(classes(svg)).toContain('text-negative')

    const what = within(card).getByText(info.what)
    const fix = within(card).getByText(info.fix)
    const number = within(card).getByText('오류 번호 E-SIGNUP-FAILED')
    expect(classes(what)).toEqual(expect.arrayContaining(['font-semibold', 'text-negative']))
    expect(sizes(what)).toEqual(['text-small'])
    expect(classes(fix)).toContain('text-ink-2')
    expect(sizes(fix)).toEqual(['text-small'])
    // ui-90 AC-407.3: negative-soft 위에서 muted는 4.5:1이 안 된다(4.33:1) → ink-2
    expect(classes(number)).toEqual(expect.arrayContaining(['text-ink-2', 'tabular-nums']))
    expect(classes(number).filter((c) => /^text-(?!caption$)/.test(c))).toEqual(['text-ink-2'])
    expect(sizes(number)).toEqual(['text-caption'])

    // 옛 별칭(danger·rounded-card·rounded-chip·text-table — TASK-23에서 지운다)을 쓰지 않는다
    for (const el of [card, ...card.querySelectorAll('[class]')]) {
      expect(classes(el).filter((c) => /(?:^|-)danger(?:-|$)|^rounded-(?:card|chip)$|^text-table$/.test(c))).toEqual([])
      expect(el.getAttribute('class') ?? '').not.toMatch(/\[#|rgba?\(|hsla?\(|color-mix\(/)
    }
  })
})
