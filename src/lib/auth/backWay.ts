// 구글 로그인 뒤 돌아올 곳(specs/phone-always AC-19702.3). 로그인 서버는 허용 목록에 글자 그대로 있는 /auth/callback만 받아서
// 주소에 돌아올 곳을 붙일 수 없다. 늘 연결 창이 로그인하러 가기 전에 이 쿠키를 적고, 콜백이 읽고 바로 지운다.
// 값은 정해 둔 낱말 둘(비트 · 의사랑 창) 가운데 하나뿐이고 로그인이나 권한이 아니다: 콜백이 그 낱말을 고정 경로로 바꿔 듣는다(받은 글로 주소를 만들지 않는다)

export const BACK_COOKIE = 'ssk_back'
export const BACK_PHONE_HOST = 'phone-host'
/** 의사랑 병원의 같은 창(specs/phone-erp-uis AC-20002.4) */
export const BACK_UIS_PHONE = 'uis-phone'
export type BackWord = typeof BACK_PHONE_HOST | typeof BACK_UIS_PHONE
const PATH = '/auth/callback'

export function backCookie(word: BackWord = BACK_PHONE_HOST): string {
  return `${BACK_COOKIE}=${word}; Path=${PATH}; Max-Age=600; SameSite=Lax; Secure`
}

/** 응답에서 지우는 값. 지난 날짜도 주는 까닭은 lib/demo/route.ts DEMO_COOKIE_GONE과 같다 */
export const BACK_COOKIE_GONE = { name: BACK_COOKIE, value: '', path: PATH, sameSite: 'lax', secure: true, maxAge: 0, expires: new Date(0) } as const
