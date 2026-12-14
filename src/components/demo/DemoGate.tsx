'use client'

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import Loading from '@/app/(app)/loading'
import { AuthFrame } from '@/components/auth/AuthFrame'
import { SignOutButton } from '@/components/auth/SignOutButton'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { isDemoInstalled, readDemo } from '@/lib/demo/mode'
import { DemoContext } from './useDemo'

// 체험 문(specs/demo REQ-14003, design.md 2절). 이 창의 바깥 통로를 모두 체험 것으로 바꿔 끼운 뒤에만 화면을 그린다(AC-14003.5).
// 체험 자료 · 응답기는 여기 import() 하나로만 받는다 → 체험이 아닌 사람은 받지 않는다(AC-14003.6).
//  - 처음 HTML부터 체험인 문서에만 얹는다. 쓰던 진짜 창에서 화면 안 이동으로 넘어왔으면 페이지를 새로 연다(AC-14003.8 — 진짜 자료를 쥔 Worker가 남지 않게)
//  - 다른 창에서 로그인 · 로그아웃해 체험 쿠키가 없어졌으면, 이 창으로 돌아올 때 새로 연다(AC-14003.7). 화면을 옮길 때는 lib/demo/install.ts의 fetch가 본다
//  - 바꿔 끼우기에 실패하면 화면을 그리지 않고 오류 카드. [로그아웃]이 있어 체험에 갇히지 않는다

// 서버가 그린 HTML에만 붙는 표시
const FIRST_HTML = 'data-demo-first'
const LEAVING_MS = 5_000 // 나가기 시작한 뒤 이만큼은 끼어들지 않는다(나가기가 멈추면 그 뒤 다시 본다)
const noChange = () => () => {}

/** 이 문서가 처음부터 체험인가. 처음 그릴 때 한 번만 정해 붙들어 둔다 — 다시 물으면 새로 열기가 되풀이된다 */
function useDemoDocument(): boolean {
  // 서버와 '이어 붙이는' 첫 그림에서만 참이다
  const hydrating = useSyncExternalStore(noChange, () => false, () => true)
  // 이어 붙이기가 어긋나 처음부터 다시 그리면(번역 프로그램이 글을 바꿈 등) 거짓이 되지만, 그때도 서버가 그린 HTML은 아직 문서에 있다
  const [mine] = useState(() => hydrating || isDemoInstalled() || document.querySelector(`[${FIRST_HTML}]`) !== null)
  return mine
}

/** 체험 쿠키가 없어진 창으로 돌아오면 새로 연다 */
function watchCookie(): () => void {
  let leftAt = -Infinity
  const leaving = () => {
    leftAt = Date.now()
  }
  const check = () => {
    if (document.visibilityState !== 'visible' || Date.now() - leftAt < LEAVING_MS) return
    if (!readDemo(document.cookie)) window.location.reload()
  }
  // 나갔던 창이 [뒤로]로 되살아났다 → 나가는 중이 아니다
  const back = (event: PageTransitionEvent) => {
    if (event.persisted) leftAt = -Infinity
    check()
  }
  window.addEventListener('beforeunload', leaving)
  window.addEventListener('focus', check)
  window.addEventListener('pageshow', back)
  document.addEventListener('visibilitychange', check)
  return () => {
    window.removeEventListener('beforeunload', leaving)
    window.removeEventListener('focus', check)
    window.removeEventListener('pageshow', back)
    document.removeEventListener('visibilitychange', check)
  }
}

export function DemoGate({ today, children }: { today: string; children: ReactNode }) {
  const mine = useDemoDocument()
  const [state, setState] = useState<'wait' | 'ready' | 'failed'>('wait')

  useEffect(() => {
    if (!mine) {
      window.location.reload()
      return
    }
    let here = true
    const done = (next: 'ready' | 'failed') => () => {
      if (here) setState(next)
    }
    import('@/lib/demo/install').then(({ installDemo }) => installDemo(today)).then(done('ready'), done('failed'))
    const stop = watchCookie()
    return () => {
      here = false
      stop()
    }
    // today는 바꿔 끼울 때 한 번만 쓴다(installDemo는 두 번째부터 같은 약속을 준다)
  }, [mine, today])

  if (state === 'ready') return <DemoContext.Provider value={true}>{children}</DemoContext.Provider>
  if (state === 'failed') return <Failed />
  return (
    <div {...(mine ? { [FIRST_HTML]: '' } : {})}>
      <Loading />
    </div>
  )
}

// 틀 · 단추는 app/error.tsx와 같다. 실패한 까닭은 보이지 않는다
function Failed() {
  return (
    <AuthFrame>
      <div className="mt-6">
        <ErrorCard code="E-PAGE-FAILED" />
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="button" className={ds.button.primary} onClick={() => window.location.reload()}>
          다시 시도
        </button>
        <SignOutButton className={ds.button.ghost} />
      </div>
    </AuthFrame>
  )
}
