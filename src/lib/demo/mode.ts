// 체험판(specs/demo)의 이름표 — 쿠키·체험 병원·저장 열쇠 앞글자. 순수하고, 체험 자료·응답기를 import하지 않는다
// (진짜 화면이 이 파일만 가져다 쓴다, AC-14003.6). 쿠키는 '로그인 안 한 사람을 체험용 화면 나무로 보낸다'는 표시일 뿐이고
// 로그인이나 권한이 아니다 — 진짜 화면의 문지기·RLS·API 로그인 검사는 이 쿠키를 보지 않는다.

export const DEMO_COOKIE = 'ssk_demo'
const ATTRIBUTES = 'Path=/; SameSite=Lax; Secure'

/** 체험에서 적은 것을 두는 sessionStorage 열쇠, 바꿔 끼운 창끼리 신호·잠금 이름의 앞글자 */
export const DEMO_STORE_PREFIX = 'ssk-demo:'

export const DEMO_HOSPITAL = { id: '00000000-0000-4000-8000-0000000000de', name: '샘플정형외과의원 · 체험판' } as const
export const DEMO_USER_ID = '00000000-0000-4000-8000-0000000000aa'
export const DEMO_EMAIL = 'sample@example.com'

/** 쿠키 값 하나가 체험인가(값이 정확히 1) */
export function isDemoCookie(value: string | null | undefined): boolean {
  return value === '1'
}

/** 쿠키 글(document.cookie)에 체험 쿠키가 있나 */
export function readDemo(cookieText: string): boolean {
  return cookieText.split(';').some((part) => {
    const at = part.indexOf('=')
    return at > 0 && part.slice(0, at).trim() === DEMO_COOKIE && isDemoCookie(part.slice(at + 1).trim())
  })
}

/** 세션 쿠키(Max-Age 없음) — 브라우저를 닫으면 사라진다 */
export function demoCookie(): string {
  return `${DEMO_COOKIE}=1; ${ATTRIBUTES}`
}

export function clearDemoCookie(): string {
  return `${DEMO_COOKIE}=; ${ATTRIBUTES}; Max-Age=0`
}

// 이 문서에 체험 통로를 다 바꿔 끼웠나. 쿠키로 가리지 않는다: 로그인 화면을 열어 둔 채 다른 창에서 체험을 시작해도
// 그 화면의 구글 로그인은 진짜 통로를 써야 한다(design.md 3절)
let installed = false

/** installDemo()가 통로를 모두 바꿔 끼운 뒤 한 번 부른다 */
export function markDemoInstalled(): void {
  installed = true
}

export function isDemoInstalled(): boolean {
  return installed
}
