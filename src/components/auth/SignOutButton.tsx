'use client'

import type { ReactNode } from 'react'
import { isHandheld } from '@/components/shell/handheld'
import { clearLater } from '@/lib/announce/live'
import { stopAdminView } from '@/lib/auth/adminView'
import { clearDemoCookie, DEMO_STORE_PREFIX, isDemoInstalled, readDemo } from '@/lib/demo/mode'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { dropViewKey, readViewKey } from '@/lib/supabase/viewKey'

// 체험판을 끝낸다(specs/demo AC-14001.5): 체험 쿠키와 이 창에서 적은 것(sessionStorage ssk-demo:…)을 지운다. 던지지 않는다
function endDemo() {
  document.cookie = clearDemoCookie()
  try {
    const store = window.sessionStorage
    for (const key of Object.keys(store)) if (key.startsWith(DEMO_STORE_PREFIX)) store.removeItem(key)
  } catch {
    // 저장소가 막힘: 적힌 것도 없다
  }
}

// 세션을 끊고 /login을 새로 연다(AC-003.6) → 메모리에 있던 화면 상태까지 사라진다. 파일럿 SignOutButton 이식.
// 끊기 전에 다른 의원 보기 쿠키(ssk_view)를 지운다(admin-view AC-8006.5 — 다음 로그인이 보던 의원으로 이어지지 않게).
// 보는 중이면 그 앞에 띠 [내 의원으로]처럼 보기를 끝낸다(stopAdminView 한 번, 실패해도 — 보기 열쇠 머리가 남아 있을 때 불러야 그 줄이 끝난다).
// 끊기 전에 그 탭의 공지 '다음에 보기'도 지운다(spec announce AC-2758.3 — 다시 로그인하면 안 읽은 공지가 다시 뜬다, clearLater는 던지지 않는다)
// 체험(통로를 바꿔 끼운 문서)이면 체험만 끝낸다. 쿠키가 아니라 문서로 가린다: 진짜로 로그인한 화면에 쿠키만 남았으면 쿠키를 지우고 로그아웃도 한다
async function signOutAndLeave() {
  if (isDemoInstalled()) {
    endDemo()
    clearLater()
    window.location.assign('/login')
    return
  }
  if (readDemo(document.cookie)) endDemo()
  if (readViewKey(document.cookie) !== null) await stopAdminView().catch(() => {})
  dropViewKey()
  clearLater()
  try {
    const { auth } = supabaseBrowser()
    // 기본(전역) → 그 계정의 갱신 토큰을 모두 끊는다. 돌려준 오류도 보지 않는다.
    // 폰 · 태블릿은 이 기기 것만: 계정을 바꿔 다른 병원을 볼 때 병원 PC의 늘 연결(전용 자리의 로그인)까지 풀리지 않게(phone-erp-uis AC-20008.5)
    await (isHandheld() ? auth.signOut({ scope: 'local' }) : auth.signOut())
  } catch {
    // 끊기가 실패해도(인터넷·열쇠 없음) /login으로 간다. 오류 내용은 보이지 않는다
  }
  window.location.assign('/login')
}

// [로그아웃]·[다른 계정으로 로그인]. 모양은 쓰는 곳이 className으로 정한다(오류 화면 Secondary, 승인 대기 머리띠 글자 단추 등)
export function SignOutButton({ className, children = '로그아웃' }: { className?: string; children?: ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => void signOutAndLeave()}>
      {children}
    </button>
  )
}
