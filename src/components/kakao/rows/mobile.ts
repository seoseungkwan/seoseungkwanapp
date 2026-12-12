// 신환이 적은 휴대폰 꼴(spec kakao-alimtalk AC-11314.2 · AC-11316.2). 도우미 KakaoPhones.IsMobile과 같은 꼴이다 — 틀리면 도우미가 물음을 통째로 거절한다.
// 보낼 카톡 [번호 넣기]와 예약 더하기 판 '카톡 안내'가 같이 쓴다. 번호는 여기서 어디에도 남기지 않는다

export const MOBILE_HELP = '휴대폰 번호 10~11자리로 적어 주세요'

/** '010-1234-5678' → '01012345678'. 휴대폰 꼴이 아니면 null */
export function mobileOf(text: string): string | null {
  const digits = text.replace(/\D/g, '')
  return /^01[016789]\d{7,8}$/.test(digits) ? digits : null
}
