import { describe, expect, it } from 'vitest'
import { linkParts } from './links'

// 공지 내용의 인터넷 주소 조각 나누기 (spec announce REQ-2755 AC-2755.4, design.md 5절, 시안 linkify의 정규식 /https?:\/\/[^\s<]+/g).
// http·https 주소만 링크 조각이고 나머지는 모두 글자 조각이다. 조각을 이으면 늘 처음 글 그대로다. 글·주소는 모두 지어낸 값이다

const text = (t: string) => ({ kind: 'text', text: t })
const link = (t: string) => ({ kind: 'link', text: t })
const joined = (s: string) =>
  linkParts(s)
    .map((p) => p.text)
    .join('')

describe('AC-2755.4 linkParts — http·https 주소만 링크 조각', () => {
  it('AC-2755.4: 글 속 https 주소는 링크 조각, 앞뒤는 글자 조각이다', () => {
    expect(linkParts('설치 방법은 https://example.com/guide?v=1&x=2 에 있어요')).toEqual([
      text('설치 방법은 '),
      link('https://example.com/guide?v=1&x=2'),
      text(' 에 있어요'),
    ])
  })

  it('AC-2755.4: http 주소도 링크다', () => {
    expect(linkParts('http://example.org')).toEqual([link('http://example.org')])
  })

  it('AC-2755.4: 주소가 여럿이면 하나씩 나눈다(줄바꿈 사이·바로 이어진 글)', () => {
    expect(linkParts('1. https://a.example/1\n2. http://b.example/2 끝')).toEqual([
      text('1. '),
      link('https://a.example/1'),
      text('\n2. '),
      link('http://b.example/2'),
      text(' 끝'),
    ])
  })

  it.each([
    ['javascript:', 'javascript:alert(1)'],
    ['ftp:', 'ftp://files.example/a.zip'],
    ['mailto:', 'mailto:someone@example.com'],
    ['data:', 'data:text/html,<script>alert(1)</script>'],
    ['//로 시작', '//example.com/a'],
    ['주소 없이 http://만', '여기 http:// 보세요'],
    ['https: 뒤 / 하나', 'https:/example.com'],
  ])('AC-2755.4: %s는 링크가 아니다(글자 조각 하나)', (_, s) => {
    expect(linkParts(s)).toEqual([text(s)])
  })

  it('AC-2755.4: 주소는 빈칸에서 끊긴다(빈칸·탭·줄바꿈)', () => {
    expect(linkParts('https://a.example/x y')).toEqual([link('https://a.example/x'), text(' y')])
    expect(linkParts('https://a.example/x\ty')).toEqual([link('https://a.example/x'), text('\ty')])
    expect(linkParts('https://a.example/x\r\ny')).toEqual([link('https://a.example/x'), text('\r\ny')])
  })

  it('AC-2755.4: 주소는 글 속 < 에서 끊긴다(뒤는 글자)', () => {
    expect(linkParts('https://a.example/x<b>굵게</b>')).toEqual([link('https://a.example/x'), text('<b>굵게</b>')])
  })

  it('AC-2755.4: 큰따옴표·작은따옴표·> 는 끊지 않는다(시안 정규식 그대로 — 링크 주소는 늘 http(s)://로 시작한다)', () => {
    expect(linkParts(`https://a.example/"x'>y`)).toEqual([link(`https://a.example/"x'>y`)])
  })

  it('AC-2755.4: 다른 글자 바로 뒤의 주소도 http(s)://부터 링크다', () => {
    expect(linkParts('주소:https://a.example')).toEqual([text('주소:'), link('https://a.example')])
  })

  it('AC-2755.4: 빈 글은 조각이 없다', () => {
    expect(linkParts('')).toEqual([])
  })

  it('AC-2755.4: 주소가 없으면 글 전체가 글자 조각 하나다(줄바꿈 그대로)', () => {
    expect(linkParts('첫 줄\n\n셋째 줄  끝')).toEqual([text('첫 줄\n\n셋째 줄  끝')])
  })

  it.each([
    '설치 방법은 https://example.com/guide 에 있어요',
    'a https://x.example b http://y.example\nc',
    'https://a.example/x<script>alert(1)</script>',
    'javascript:alert(1) https://ok.example',
    '',
  ])('AC-2755.4: 조각을 이으면 처음 글 그대로다 — %j', (s) => {
    expect(joined(s)).toBe(s)
  })

  it('AC-2755.4: 같은 글을 두 번 나눠도 같다(정규식 상태가 남지 않는다)', () => {
    const s = 'a https://x.example b https://y.example'
    expect(linkParts(s)).toEqual(linkParts(s))
    expect(linkParts(s).filter((p) => p.kind === 'link')).toHaveLength(2)
  })
})
