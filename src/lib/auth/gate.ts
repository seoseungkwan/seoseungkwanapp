// 경로 문지기 — middleware(병원 상태 'unknown')와 페이지 guard가 같이 쓴다.
// 돌려주는 값은 같은 origin의 고정 경로뿐이다(열린 리디렉트 금지).

// 'desk' = 내 병원 줄 없음 + 데스크 줄 있음(desk-feedback, ADR-031)
export type HospitalState = 'none' | 'pending' | 'approved' | 'rejected' | 'unknown' | 'desk'

export type GateInput = { path: string; signedIn: boolean; hospital: HospitalState; isAdmin: boolean }

// '/api/ai/notices/collect' = Vercel Cron이 세션 없이 부르는 고시·공지 모으기(specs/notices REQ-7416, ADR-036).
// 그 경로가 CRON_SECRET 머리를 검사해 지킨다. 정확히 이 주소 하나만(아래 경로·비슷한 이름은 공개가 아니다)
// '/quiet' = 비트 PC 도우미가 켠 창 없는 브라우저가 여는 조용한 쪽(specs/quiet-upload REQ-18205, ADR-100). 숫자를 보여 주지 않고, 도우미가 주는 올리기 열쇠로만 일한다.
// 이것도 정확히 이 주소 하나만이다. '/uis-pull' = 의사랑 도우미의 같은 쪽(specs/uis-helper REQ-18118)
// '/phone-host' = 도우미가 켠 전용 크롬이 여는 폰을 이어 주는 쪽(specs/phone-always REQ-19702). 로그인이 없으면 로그인이 필요하다고 도우미에 알리기만 하고,
// 자료는 로그인한 계정의 RLS로만 읽는다(페이지가 phoneHostDoor.server.ts로 계정을 확인한다). 이것도 정확히 이 주소 하나만이다.
// '/uis-phone' = 의사랑 도우미의 같은 쪽(specs/phone-erp-uis REQ-20002, ADR-110)
const PUBLIC_PATHS = new Set(['/', '/login', '/auth/callback', '/api/ai/notices/collect', '/quiet', '/uis-pull', '/phone-host', '/uis-phone'])

export function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.has(path)
}

// 관리자만 여는 화면: 가입 승인(/admin)과 입지 분석(/location, specs/location AC-7901.2), 컨설팅(/consulting 아홉 주소, specs/consulting AC-13201.2). 그 주소와 그 아래만(비슷한 이름은 아니다)
const ADMIN_PATHS = ['/admin', '/location', '/consulting']

function isAdminPath(path: string): boolean {
  return ADMIN_PATHS.some((base) => path === base || path.startsWith(`${base}/`))
}

/** null = 그대로 연다, 문자열 = 보낼 경로. 정해 둔 경로 밖은 막는 쪽으로 정한다. */
export function decideRoute({ path, signedIn, hospital, isAdmin }: GateInput): string | null {
  // 랜딩과 콜백은 누구에게나 연다. 콜백은 코드 교환 뒤 스스로 /dashboard로 보낸다
  if (path === '/' || path === '/auth/callback') return null
  if (!signedIn) return isPublicPath(path) ? null : '/login'

  switch (hospital) {
    // middleware는 DB를 읽지 않는다. 병원 상태는 페이지 guard가 정한다
    case 'unknown':
      return path === '/login' ? '/dashboard' : null
    case 'none':
      return path === '/signup' ? null : '/signup'
    case 'pending':
    case 'rejected':
      return path === '/pending' ? null : '/pending'
    case 'approved':
      if (path === '/login' || path === '/signup' || path === '/pending') return '/dashboard'
      if (isAdminPath(path) && !isAdmin) return '/dashboard'
      return null
    // 데스크: 가입·대기·관리자 화면 대신 수납일지(관리자 값과 상관없이). 앱 경로는 연다 — '/dashboard'도 연다:
    // (app) 레이아웃은 경로와 상관없이 '/dashboard'로 판정하므로 여기서 돌리면 모든 화면이 수납일지로 간다.
    // 첫 화면 바꾸기와 막힌 화면은 화면 쪽 DeskGate가 하고, 자료는 RLS가 막는다
    case 'desk':
      if (path === '/login' || path === '/signup' || path === '/pending' || isAdminPath(path)) return '/sunap'
      return null
  }
}
