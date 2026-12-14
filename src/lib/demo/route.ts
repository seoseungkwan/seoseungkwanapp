import { DEMO_COOKIE } from './mode'

// 체험판 길 정하기(specs/demo design.md 1절, REQ-14001) — src/middleware.ts가 지금 문지기(lib/auth/gate.ts)보다 먼저 묻는다. 순수 함수다.
// 로그인 우회가 아니다: 체험 쿠키는 로그인 안 한 사람을 따로 만든 화면 나무(/demo/…)로 보낼 뿐이고, 진짜 화면과 /api/는 none → 지금 문지기가 판정한다.
// 돌려주는 주소는 정해 둔 고정 경로(/dashboard · /login)와 /demo 아래뿐이다(열린 리디렉트 금지)

export type DemoRoute =
  /** 체험과 상관없다 → 지금 문지기가 정한다 */
  | { kind: 'none' }
  /** 정해 둔 정적 파일 → 그대로 준다 */
  | { kind: 'pass' }
  /** 주소는 그대로 두고 체험용 나무로 바꿔 그린다 */
  | { kind: 'rewrite'; to: string }
  | { kind: 'redirect'; to: '/dashboard' | '/login' }
  /** 로그인한 사람에게 체험 쿠키가 남았다 → 쿠키를 지우고 같은 주소를 다시 연다 */
  | { kind: 'drop' }

// 로그인한 사람이 받던 public/의 공개 파일 가운데 middleware를 거치는 것(그림 · 영상은 matcher가 처음부터 거른다). 비밀값 · 자료가 없다.
// /board-viewer.js는 빌드할 때 생기는 파일로, 통계 보고서 [HTML로 받기]가 읽는다.
// 관리자 화면(/location)의 파일은 넣지 않는다. public/과 다르면 route.test.ts가 떨어진다
export const DEMO_STATIC_FILES: readonly string[] = [
  '/board-viewer.js',
  '/contacts/contacts-template.xlsx',
  '/staff/staff-template.xlsx',
  '/poster/fonts/OFL.txt',
  '/poster/fonts/Pretendard-Black.subset.woff2',
  '/poster/fonts/Pretendard-Bold.subset.woff2',
]

// 체험에서 열지 않는 화면(AC-14001.3): 그 주소 하나 · 그 주소와 그 아래
const BLOCKED = ['/login', '/signup', '/pending', '/mediai/computer']
const BLOCKED_TREES = ['/admin', '/location', '/consulting', '/demo']

// 응답에서 체험 쿠키를 지우는 값 — 속성은 mode.ts clearDemoCookie()와 같다.
// 지난 날짜(Expires)도 준다: Next가 서버 경로의 응답 쿠키를 합칠 때 Max-Age=0을 떨어뜨려, 그것만 두면 쿠키가 지워지지 않고 빈 값으로 남는다
export const DEMO_COOKIE_GONE = {
  name: DEMO_COOKIE,
  value: '',
  path: '/',
  sameSite: 'lax',
  secure: true,
  maxAge: 0,
  expires: new Date(0),
} as const

/** 같은 주소를 다시 열 때의 경로. 앞 빗금이 겹치면(//evil.example) 브라우저가 다른 사이트로 읽으므로 하나로 줄인다 */
export function samePath(path: string): string {
  return path.replace(/^[/\\]+/, '/')
}

// 견줄 때만 쓰는 모양: 겹친 빗금 · % 글자 · 끝 빗금을 풀어 '/%64emo/'도 '/demo'로 본다
function plainPath(path: string): string {
  let text = path
  try {
    text = decodeURIComponent(path)
  } catch {
    // 깨진 % 글자는 그대로 견준다
  }
  return text.replace(/[/\\]+/g, '/').replace(/(?<=.)\/$/, '')
}

const isUnder = (path: string, base: string) => path === base || path.startsWith(`${base}/`)

/** demo = 체험 쿠키가 있나(값이 정확히 1) */
export function decideDemo({ path, signedIn, demo }: { path: string; signedIn: boolean; demo: boolean }): DemoRoute {
  if (signedIn && demo) return { kind: 'drop' }

  const at = plainPath(path)
  // 체험이 아닌 사람이 체험용 나무를 바로 열었다
  if (!demo) return isUnder(at, '/demo') ? { kind: 'redirect', to: signedIn ? '/dashboard' : '/login' } : { kind: 'none' }

  if (at === '/' || at === '/auth/callback' || isUnder(at, '/api')) return { kind: 'none' }
  if (DEMO_STATIC_FILES.includes(path)) return { kind: 'pass' }
  if (BLOCKED.includes(at) || BLOCKED_TREES.some((base) => isUnder(at, base))) return { kind: 'redirect', to: '/dashboard' }
  return { kind: 'rewrite', to: `/demo${samePath(path)}` }
}
