import { NextResponse, type NextRequest } from 'next/server'
import { decideRoute } from '@/lib/auth/gate'
import { DEMO_COOKIE, isDemoCookie } from '@/lib/demo/mode'
import { decideDemo, DEMO_COOKIE_GONE, samePath } from '@/lib/demo/route'
import { updateSession } from '@/lib/supabase/middleware'

// 새 응답을 만들면 updateSession이 정한 세션 쿠키와 캐시 금지 헤더를 옮긴다(안 옮기면 세션이 끊긴다)
function carry(from: NextResponse, to: NextResponse): NextResponse {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie)
  for (const name of ['Cache-Control', 'Expires', 'Pragma']) {
    const value = from.headers.get(name)
    if (value !== null) to.headers.set(name, value)
  }
  return to
}

// 안드로이드 앱 확인 파일(specs/android-app): 크롬이 로그인 없이 읽어야 앱이 주소 줄 없이 뜬다. 글자 비교라 대소문자를 가린다
// (matcher로 빼면 Vercel이 대소문자 없이 맞춰 /.Well-Known/…도 건너뛰었다 — 그래서 여기서 정확한 경로 하나만 그대로 준다)
export const ASSET_LINKS = '/.well-known/assetlinks.json'

// 세션 새로 고침 + 로그인 여부만 본다. 병원 상태는 DB를 읽지 않고 'unknown'으로 두고 페이지 guard가 정한다.
// 열쇠가 없으면 supabaseEnv가 던진다 — 그대로 둔다(열쇠 없이 앱을 열 수 없다)
export async function middleware(request: NextRequest): Promise<NextResponse> {
  if (request.nextUrl.pathname === ASSET_LINKS) return NextResponse.next()
  const { response, userId } = await updateSession(request)
  const path = request.nextUrl.pathname
  const signedIn = userId !== null

  // 체험판(specs/demo)을 먼저 본다. 체험과 상관없으면(none) 아래 지금 문지기가 정한다 — 진짜 화면과 /api/는 체험 쿠키로 열리지 않는다
  const demo = decideDemo({ path, signedIn, demo: isDemoCookie(request.cookies.get(DEMO_COOKIE)?.value) })
  if (demo.kind === 'pass') return response
  if (demo.kind === 'redirect') return carry(response, NextResponse.redirect(new URL(demo.to, request.url)))
  if (demo.kind === 'drop') {
    // 로그인한 사람에게 남은 체험 쿠키: 지우고 같은 주소(쿼리까지)를 다시 연다. 다음 요청에는 쿠키가 없어 되풀이하지 않는다
    const here = request.nextUrl.clone()
    here.pathname = samePath(path)
    const again = carry(response, NextResponse.redirect(here))
    again.cookies.set(DEMO_COOKIE_GONE)
    return again
  }
  if (demo.kind === 'rewrite') {
    // 주소는 그대로 두고 체험용 화면 나무(/demo/…)를 그린다. 브라우저가 담아 두면 로그인한 뒤 [뒤로]로 같은 주소의 가짜 화면이 나온다 → no-store
    const tree = request.nextUrl.clone()
    tree.pathname = demo.to
    const shown = NextResponse.rewrite(tree, { request })
    shown.headers.set('Cache-Control', 'private, no-store')
    return carry(response, shown)
  }

  // 경로만 넘긴다(쿼리 없이). '/login?error=1'도 '/login'으로 본다
  const to = decideRoute({ path, signedIn, hospital: 'unknown', isAdmin: false })
  if (to === null) return response
  // to는 gate가 정한 고정 경로뿐이라 같은 origin으로만 간다
  return carry(response, NextResponse.redirect(new URL(to, request.url)))
}

export const config = {
  // _next/·favicon.ico·옛 landing/ 경로(그 그림은 landing-v2에서 뺐고 matcher는 그대로 둔다)·가짜 견본(public/fake-sample/)·그림·영상 파일은 거치지 않는다
  // helper-update/(public/helper-update/latest.json): 도우미가 로그인 없이 새 판 알림 파일을 읽는다(specs/helper-direct design.md 5.3). uis-helper-update/는 의사랑 도우미의 것(specs/uis-helper design.md 8절)
  // .well-known/assetlinks.json은 여기서 빼지 않고 middleware 맨 앞에서 그대로 준다(specs/android-app design.md 2절)
  matcher: [
    '/((?!_next/|favicon\\.ico|landing/|fake-sample/|helper-update/|uis-helper-update/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|mp4|webm)$).*)',
  ],
}
