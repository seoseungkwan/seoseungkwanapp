'use client'

import { useEffect, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { GoogleMark } from '@/components/common/GoogleMark'
import { ds } from '@/components/ui/classes'
import { backCookie, type BackWord } from '@/lib/auth/backWay'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ErrorCode } from '@/types/errors'

// 시안 ②의 흰 단추. on-action(흰색) 바탕 + canvas 글자는 어두운 화면에서 18:1이다
const google = `inline-flex h-13 w-full cursor-pointer items-center justify-center gap-2.5 rounded-float border border-transparent bg-on-action px-4 text-lead font-semibold text-canvas transition enabled:hover:opacity-90 enabled:active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-40 ${ds.focusRing}`

/** 늘 연결 창의 로그인(specs/phone-always AC-19702.3, 시안 ②). 로그인이 끝나면 이 쪽(back)으로 돌아오고 도우미가 창을 닫는다 */
export function HostLogin({ failed, back: word }: { failed: boolean; back: BackWord }) {
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState<ErrorCode | null>(failed ? 'E-AUTH-CALLBACK' : null)

  // 구글 화면에서 뒤로 돌아오면(뒤로 가기 캐시) 다시 누를 수 있게 한다
  useEffect(() => {
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false)
    }
    window.addEventListener('pageshow', back)
    return () => window.removeEventListener('pageshow', back)
  }, [])

  async function start() {
    setBusy(true)
    setCode(null)
    try {
      document.cookie = backCookie(word) // 로그인 뒤 이 창으로 돌아오게
      const { error } = await supabaseBrowser().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/auth/callback` } })
      if (!error) return // 구글로 넘어간다
    } catch {
      // 원래 오류 글은 보이지 않고 번호로만 알린다
    }
    setCode('E-AUTH-START')
    setBusy(false)
  }

  return (
    <main className="app-ui flex min-h-dvh flex-col gap-4 bg-canvas px-8 py-8 text-ink">
      <h1 className="text-heading-m font-semibold text-ink">
        이 PC에서 <em className="text-accent-strong not-italic">한 번만</em> 로그인해 주세요.
      </h1>
      <p className="text-body leading-relaxed text-muted">웹앱을 닫아도 이 PC가 폰 · 태블릿과 이어져 있게 해요. 지금 쓰는 계정으로 로그인하면 이 창은 저절로 닫혀요.</p>
      {code && <ErrorCard code={code} />}
      <button type="button" className={google} disabled={busy} onClick={() => void start()}>
        <GoogleMark size={18} />
        <span>Google로 로그인</span>
      </button>
      <p className="text-small leading-relaxed text-muted">이 병원에 쓰는 PC에서만 켜 주세요.</p>
    </main>
  )
}
