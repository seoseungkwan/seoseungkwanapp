import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'
import { DEMO_EMAIL, DEMO_USER_ID, isDemoInstalled } from '@/lib/demo/mode'
import { supabaseEnv } from './env'
import { VIEW_HEADER, readOnlyFetch, readViewKey } from './viewKey'

// 브라우저(화면)에서 쓰는 Supabase 클라이언트. 만들기만 한다 — DB 읽기·쓰기는 lib/storage·lib/auth가 한다.
// 세션은 쿠키에 두어 서버(middleware·화면을 그리기 전 확인)와 나눠 쓴다.
// 관리자가 다른 의원을 보는 중(보기 쿠키 ssk_view)이면 모든 요청에 머리 x-ssk-view를 붙이고 쓰기를 거른다
// (admin-view AC-8004.2). 쿠키는 처음 만들 때 한 번만 본다 — 보기를 시작·끝낼 때는 페이지를 새로 연다
let client: SupabaseClient | undefined

// 체험판(specs/demo design.md 3절): 통로를 모두 바꿔 끼운 창이면 바꿔 끼운 window.fetch로만 말하고, 세션은 이 창 메모리에만 있는 지어낸 것이다.
// 진짜 로그인 쿠키는 읽지도 쓰지도 않는다. 체험 쿠키만으로는 여기 오지 않는다(로그인 화면의 구글 로그인은 진짜 통로, AC-14003.4)
let demoClient: SupabaseClient | undefined
const DEMO_SESSION = 'ssk-demo-session'
const DEMO_EXPIRES = 4_102_444_800 // 2100년: 새로 받으러 가지 않는다

/** 체험의 지어낸 세션(권한이 없는 글자일 뿐이다 — 진짜 서버에 보내도 아무것도 열리지 않는다) */
export function demoSession() {
  const part = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_')
  const token = `${part({ alg: 'none', typ: 'JWT' })}.${part({ sub: DEMO_USER_ID, role: 'authenticated', exp: DEMO_EXPIRES })}.ZGVtbw`
  const user = { id: DEMO_USER_ID, aud: 'authenticated', role: 'authenticated', email: DEMO_EMAIL, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  return { access_token: token, refresh_token: 'demo', token_type: 'bearer', expires_in: DEMO_EXPIRES, expires_at: DEMO_EXPIRES, user }
}

function createDemoClient(): SupabaseClient {
  const { url, anonKey } = supabaseEnv()
  const jar = new Map([[DEMO_SESSION, JSON.stringify(demoSession())]])
  return createBrowserClient(url, anonKey, {
    isSingleton: false,
    global: { fetch: (...args) => window.fetch(...args) },
    cookieOptions: { name: DEMO_SESSION },
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value === '') jar.delete(name)
          else jar.set(name, value)
        }
      },
    },
  })
}

export function supabaseBrowser(): SupabaseClient {
  if (isDemoInstalled()) return (demoClient ??= createDemoClient())
  if (client === undefined) {
    const { url, anonKey } = supabaseEnv()
    const key = typeof document === 'undefined' ? null : readViewKey(document.cookie)
    client =
      key === null
        ? createBrowserClient(url, anonKey)
        : createBrowserClient(url, anonKey, { global: { headers: { [VIEW_HEADER]: key }, fetch: readOnlyFetch(fetch) } })
  }
  return client
}
