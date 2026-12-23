// 폰 연결(specs/phone-memo)의 열쇠 보관 · 서버 말 오류. 번호만 싣는다(AC-19114.4): 서버가 준 글 · 풀린 글 · 잠긴 글은 싣지 않고 cause도 달지 않는다.
// 번호의 글(무엇이 · 어떻게)은 lib/errors.ts에 있다(design.md 9절)

export type PhoneLinkCode = 'E-PHONE-LINK' | 'E-PHONE-NO-PC' | 'E-PHONE-BAD' | 'E-PHONE-TOO-BIG'

export class PhoneLinkError extends Error {
  constructor(readonly code: PhoneLinkCode = 'E-PHONE-LINK') {
    super(code)
    this.name = 'PhoneLinkError'
  }
}

/** 어떤 오류든 번호로: 우리 오류면 그 번호, 아니면 E-PHONE-LINK */
export const linkCodeOf = (error: unknown): PhoneLinkCode => (error instanceof PhoneLinkError ? error.code : 'E-PHONE-LINK')

/** 짝 id: 소문자 uuid(잠금 열쇠 salt와 같은 글자, design.md 2-1) */
export const LINK_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export const isLinkId = (x: unknown): x is string => typeof x === 'string' && LINK_ID.test(x)
