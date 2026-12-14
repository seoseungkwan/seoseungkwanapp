import { NextResponse, type NextRequest } from 'next/server'
import { DEMO_COOKIE_GONE } from '@/lib/demo/route'
import { supabaseServer } from '@/lib/supabase/server'

// 구글 로그인에서 돌아오는 곳. code로 세션을 만들고 늘 같은 origin의 /dashboard로 보낸다.
// 돌아갈 주소 쿼리(next·redirect·returnTo 등)는 읽지 않는다(열린 리디렉트 금지).
// 실패하면 /login?error=1 — 오류 내용은 응답·로그에 남기지 않는다.
// origin은 request.url에서 얻는다(Vercel·localhost에서는 공개 origin과 같다. 다른 프록시 뒤에 두면 다시 본다)
export async function GET(request: NextRequest): Promise<NextResponse> {
  const code = request.nextUrl.searchParams.get('code')
  if (code) {
    try {
      const supabase = await supabaseServer()
      const { error } = await supabase.auth.exchangeCodeForSession(code)
      if (!error) {
        const response = NextResponse.redirect(new URL('/dashboard', request.url))
        response.cookies.set(DEMO_COOKIE_GONE) // 로그인한 사람에게 체험판 가짜 자료가 보이지 않게(specs/demo AC-14001.4)
        return response
      }
    } catch {
      // 열쇠 없음·인터넷 끊김 등. 아래 /login?error=1(E-AUTH-CALLBACK)로 알린다
    }
  }
  return NextResponse.redirect(new URL('/login?error=1', request.url))
}
