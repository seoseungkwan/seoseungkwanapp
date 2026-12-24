import { NextResponse, type NextRequest } from 'next/server'
import { BACK_COOKIE, BACK_COOKIE_GONE, BACK_PHONE_HOST, BACK_UIS_PHONE } from '@/lib/auth/backWay'
import { DEMO_COOKIE_GONE } from '@/lib/demo/route'
import { supabaseServer } from '@/lib/supabase/server'

// 구글 로그인에서 돌아오는 곳. code로 세션을 만들고 같은 origin의 /dashboard로 보낸다. 실패하면 /login?error=1 — 오류 내용은 응답·로그에 남기지 않는다.
// 늘 연결 창이 적어 둔 쿠키가 정해 둔 낱말이면 그 창으로 돌려보낸다: 받은 글로 주소를 만들지 않는다(열린 리디렉트 금지). 주소의 next·redirect·returnTo 등은 읽지 않는다.
// origin은 request.url에서 얻는다(Vercel·localhost에서는 공개 origin과 같다. 다른 프록시 뒤에 두면 다시 본다)
type Way = { done: string; failed: string }
const HOME: Way = { done: '/dashboard', failed: '/login?error=1' }
/** 늘 연결 창에서 로그인하면 그 창으로 돌아온다(specs/phone-always AC-19702.3) */
const PHONE_HOST: Way = { done: '/phone-host', failed: '/phone-host?error=1' }
/** 의사랑 병원의 같은 창(specs/phone-erp-uis AC-20002.4) */
const UIS_PHONE: Way = { done: '/uis-phone', failed: '/uis-phone?error=1' }

export async function GET(request: NextRequest): Promise<NextResponse> {
  const back = request.cookies.get(BACK_COOKIE)?.value
  const way = back === BACK_PHONE_HOST ? PHONE_HOST : back === BACK_UIS_PHONE ? UIS_PHONE : HOME
  const goTo = (path: string) => {
    const response = NextResponse.redirect(new URL(path, request.url))
    if (back !== undefined) response.cookies.set(BACK_COOKIE_GONE)
    return response
  }
  const code = request.nextUrl.searchParams.get('code')
  if (code) {
    try {
      const supabase = await supabaseServer()
      const { error } = await supabase.auth.exchangeCodeForSession(code)
      if (!error) {
        const response = goTo(way.done)
        response.cookies.set(DEMO_COOKIE_GONE) // 로그인한 사람에게 체험판 가짜 자료가 보이지 않게(specs/demo AC-14001.4)
        return response
      }
    } catch {
      // 열쇠 없음·인터넷 끊김 등. 아래 실패 주소(E-AUTH-CALLBACK)로 알린다
    }
  }
  return goTo(way.failed)
}
