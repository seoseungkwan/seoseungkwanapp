'use client'

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ErrorCard } from '@/components/common/ErrorCard'
import { GoogleMark } from '@/components/common/GoogleMark'
import { Icon } from '@/components/common/Icon'
import { Accent } from '@/components/ui/PageHeadline'
import { QBand } from '@/components/ui/QBand'
import { ds } from '@/components/ui/classes'
import { isInAppBrowser } from '@/lib/auth/inAppBrowser'
import { clearDemoCookie, demoCookie } from '@/lib/demo/mode'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ErrorCode } from '@/types/errors'
import { CopyStatus, useCopy } from './CopyStatus'
import { DEMO_NOTE } from './FeatureCards'
import { LoginStage, type EntryBounds } from './LoginAside'

const noSubscribe = () => () => {}

// 서버에서 그릴 때는 브라우저를 모른다(null) → 구글 단추·앱 안 안내는 브라우저에서만 그린다(서버 HTML과 어긋나지 않게)
function useUserAgent(): string | null {
  return useSyncExternalStore(
    noSubscribe,
    () => navigator.userAgent,
    () => null,
  )
}

// 미리보기를 함께 받으면 한 바탕의 로그인 화면을 그린다. 단독 카드와 로그인·실패·복사 처리를 공유한다.
// failed = 구글에서 돌아왔는데 세션을 못 만듦(/login?error=1 → E-AUTH-CALLBACK). 로그인 시작이 실패하면 같은 자리에 E-AUTH-START
// PC 단추 모양: ds.button.googleLarge 위에 1024px 이상만 덧칠한다(누름·기다림·막힘·초점은 ds 그대로)
const GOOGLE_PC =
  'lg:h-12 lg:border-transparent lg:bg-accent lg:text-lead lg:text-surface lg:not-disabled:not-aria-disabled:hover:bg-accent-strong'

// 체험 단추(specs/demo AC-14001.1, 시안 docs/mockups/demo/login-1440.png): 보조 큰 단추. PC에서 구글 단추와 같은 높이 · 글자 크기
const DEMO_PC = 'lg:h-12 lg:text-lead'
const ACTION = 'max-lg:w-full lg:h-[clamp(49px,6vh,59px)] lg:rounded-tile lg:px-6 lg:text-lead'
const ENTER_MS = 470

// 좁은 창은 Q와 질문을 숨기고 방패와 두 문장을 기존 안내 줄로 보인다.
const PRIVACY_SMALL =
  'max-lg:flex max-lg:items-start max-lg:gap-3 max-lg:[&>[data-qband]]:contents max-lg:[&>[data-qband]>:is(span,strong)]:hidden'
const PRIVACY_ROW =
  'mt-6 border-t border-line pt-6 lg:border-t-0 lg:pt-0 lg:[&>[data-qband]]:flex-wrap lg:[&>[data-qband]]:gap-2 lg:[&_.text-q-ink]:basis-full'
const PRIVACY_BAND =
  'max-lg:mt-6 max-lg:border-t max-lg:border-line max-lg:pt-6 lg:[&_.text-q-ink]:flex lg:[&_.text-q-ink]:flex-wrap lg:[&_.text-q-ink]:gap-x-1'

type LoginExit = { root: Element | null; timer?: number; recovery: number; marked?: boolean }

export function LoginCard({ failed, preview }: { failed: boolean; preview?: ReactNode }) {
  const staged = preview != null
  const previewRef = useRef<HTMLElement>(null)
  const [entry, setEntry] = useState<EntryBounds | null>(null)
  const userAgent = useUserAgent()
  const section = useRef<HTMLElement>(null)
  // 구글로 넘어가는 동안: 단추는 막힘(disabled)이 아니라 기다림(aria-busy + "구글로 넘어가는 중…")이다(UI_GUIDE '단추' 기다림)
  const [busy, setBusy] = useState(false)
  // 두 단추가 같은 나가기 상태를 본다. 다시 그리기 전에 연달아 눌러도 한 번만 시작한다.
  const leaving = useRef<LoginExit | null>(null)
  const [startFailed, setStartFailed] = useState(false)

  function beginExit(next: (exit: LoginExit) => void, demo = false) {
    const animate = window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches
    const root = !staged && animate ? section.current?.closest('[data-login-root]') ?? null : null
    root?.setAttribute('data-leaving', '')
    // 이동을 중지하면 pageshow 없이 같은 문서에 남는다. 이때도 두 단추를 다시 쓸 수 있게 한다.
    const recovery = window.setTimeout(() => {
      cancelExit()
      setBusy(false)
    }, 4_000)
    const exit: LoginExit = { root, recovery }
    leaving.current = exit
    if (animate && staged && previewRef.current) {
      const box = previewRef.current.getBoundingClientRect()
      // 작은 창에서는 미리보기가 숨으므로 로그인 영역에서 시작한다.
      const card = box.width ? box : section.current?.getBoundingClientRect() ?? box
      setEntry({ card, width: window.innerWidth, height: window.innerHeight })
      exit.timer = window.setTimeout(() => {
        try {
          sessionStorage.setItem('nmedi-enter', '1')
          exit.marked = true
        } catch {
          // 저장소가 막혀도 체험·로그인은 계속한다.
        }
        next(exit)
      }, ENTER_MS)
    } else if (animate && demo && root) {
      exit.timer = window.setTimeout(() => next(exit), 400)
    } else {
      next(exit)
    }
  }

  function cancelExit(unmount = false) {
    const exit = leaving.current
    if (!exit) return
    window.clearTimeout(exit.timer)
    window.clearTimeout(exit.recovery)
    exit.root?.removeAttribute('data-leaving')
    leaving.current = null
    if (unmount) return
    setEntry(null)
    if (exit.marked) {
      try {
        sessionStorage.removeItem('nmedi-enter')
      } catch {
        // 저장소를 쓸 수 없어도 다시 시작할 수 있다.
      }
    }
  }

  // 뒤로 가기 캐시에서 돌아오면 이동 예약도 취소하고 두 단추를 다시 쓸 수 있게 한다.
  // 가림막은 덮은 채 남으므로(motion-smooth AC-17401.1) 이 이벤트 안에서 바로 그려 걷는다 — 다음 그리기까지 덮인 가림막이 번쩍이지 않게
  useEffect(() => {
    const release = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      flushSync(() => {
        cancelExit()
        setBusy(false)
      })
    }
    window.addEventListener('pageshow', release)
    return () => {
      window.removeEventListener('pageshow', release)
      cancelExit(true)
    }
  }, [])

  function startDemo() {
    if (leaving.current) return
    const openDashboard = () => {
      try {
        window.location.assign('/dashboard')
      } catch {
        cancelExit()
      }
    }
    try {
      document.cookie = demoCookie()
      beginExit(openDashboard, true)
    } catch {
      cancelExit()
    }
  }

  function signIn() {
    if (leaving.current) return
    setBusy(true)
    setStartFailed(false) // 앞서 실패한 카드를 지운다 → 구글로 넘어가는 동안·뒤로 가기로 돌아와도 남지 않는다
    beginExit(startGoogle)
  }

  async function startGoogle(exit: LoginExit) {
    try {
      document.cookie = clearDemoCookie() // 다른 창에서 시작한 체험이 남아 있으면 돌아온 로그인 화면 대신 체험이 열린다(demo AC-14001.4)
      const { error } = await supabaseBrowser().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      })
      if (!error) return // 구글로 넘어간다
    } catch {
      // 열쇠 없음 등. 오류 내용은 보이지 않고 E-AUTH-START로만 알린다
    }
    if (leaving.current !== exit) return // 뒤로 돌아온 뒤 늦게 도착한 이전 요청의 오류
    cancelExit()
    setStartFailed(true)
    setBusy(false)
  }

  const code: ErrorCode | null = startFailed ? 'E-AUTH-START' : failed ? 'E-AUTH-CALLBACK' : null
  const label = busy ? '구글로 넘어가는 중…' : code === null ? '구글로 시작하기' : '다시 구글로 시작하기'

  const inApp = userAgent !== null && isInAppBrowser(userAgent)
  const google = userAgent === null ? (
    <div aria-hidden="true" className={staged ? 'h-11 lg:h-[clamp(49px,6vh,59px)] lg:w-48' : 'mt-6 h-11 lg:h-12'} />
  ) : inApp ? (
    <OpenInBrowser />
  ) : (
    <button
      type="button"
      data-sheen={staged ? '' : undefined}
      className={staged
        ? `${ds.button.primaryLarge} ${ACTION} max-lg:border-line-strong max-lg:bg-field max-lg:text-ink max-lg:not-disabled:not-aria-disabled:hover:bg-hover`
        : `${ds.button.googleLarge} ${GOOGLE_PC} mt-6 w-full`}
      aria-busy={busy || undefined}
      onClick={signIn}
    >
      <GoogleMark size={18} className={staged ? 'lg:size-6 lg:rounded-float lg:bg-on-action lg:p-1' : 'lg:size-7 lg:rounded-control lg:bg-surface lg:p-1'} />
      <span>{label}</span>
    </button>
  )
  const demo = (
    <button type="button" className={`${ds.button.secondaryLarge} ${staged ? ACTION : DEMO_PC + ' mt-5 w-full'}`} onClick={startDemo}>
      로그인 없이 체험해 보기
      {staged && <Icon name="arrow" size={19} className="max-lg:hidden" />}
    </button>
  )
  const approval = <p className="mt-3 text-small text-muted max-lg:hidden">처음 가입하면 관리자 승인 후 이용할 수 있어요.</p>
  const footer = (
    <>
      <div className={`${PRIVACY_SMALL} ${staged ? PRIVACY_BAND : PRIVACY_ROW}`}>
        <QBand
          question="환자 정보는 안전한가요?"
          chip={<Icon name="shield" size={16} className={`mt-0.5 shrink-0 text-muted lg:ml-auto lg:text-q-mark ${staged ? 'lg:order-last lg:size-5' : ''}`} />}
        >
          <p className="text-small font-semibold text-ink lg:text-q-ink">환자 개인정보는 병원 PC 밖으로 나가지 않아요</p>
          <p className="text-small text-muted lg:text-q-ink">환자 파일은 이 브라우저 안에서만 읽고, 서버에는 집계 숫자만 저장해요.</p>
        </QBand>
      </div>
      <p className="mt-4 text-small text-muted lg:hidden">처음 가입하면 관리자가 승인한 뒤부터 쓸 수 있어요.</p>
    </>
  )
  // 나가는 동안에는 [data-login-root][data-leaving]이 왼쪽만 움직이도록 표시를 무대에서 이 칸으로 옮긴다.
  const intro = (
    <section
      ref={section}
      aria-label="로그인"
      data-login-root={entry ? '' : undefined}
      data-leaving={entry ? '' : undefined}
      className="flex min-w-0 flex-col"
    >
      <div
        data-rise={staged ? undefined : '0'}
        data-type={staged ? '' : undefined}
        style={staged ? { '--chars': '의원 운영 한눈에 보기'.length + 2 } as CSSProperties : undefined}
        className={`flex items-center gap-3 font-semibold text-accent before:h-0.5 before:w-5.5 before:bg-current max-lg:hidden ${staged ? 'mb-5.75 w-fit pr-1.5 text-lead' : 'mb-2 text-body'}`}
      >
        의원 운영 한눈에 보기
      </div>
      <h1 className={`text-heading-m font-semibold text-ink md:text-heading ${staged ? 'lg:text-login lg:whitespace-nowrap' : 'lg:text-display'}`}>
        <span className="lg:hidden">로그인</span>
        <span className="max-lg:hidden">
          <span data-reveal className="block overflow-clip">
            <span className="block">오늘의 마감과</span>
          </span>{' '}
          <span data-reveal className="block overflow-clip">
            <span className="block">내일의 <Accent><span data-word-light={staged ? '예약까지.' : undefined}>예약까지.</span></Accent></span>
          </span>
        </span>
      </h1>
      <p className="mt-2 text-body text-ink-2 lg:hidden">구글 계정으로 로그인해요. 처음이면 가입 신청으로 이어져요.</p>
      <p
        data-rise="1"
        style={staged ? { '--rise-delay': '380ms' } as CSSProperties : undefined}
        className={`text-ink-2 max-lg:hidden ${staged ? 'mt-5.75 text-card-title leading-[1.72] break-keep' : 'mt-4 text-lead'}`}
      >
        <span className="block">환자 수와 재방문 흐름을 원장님께 한 장으로 보고하세요.</span>{' '}
        <span className="block">확인한 청구메모는 차트에 바로 입력할 수 있어요.</span>
      </p>
      {code !== null && (
        <div className="mt-6">
          <ErrorCard code={code} />
        </div>
      )}
      {staged ? (
        <div data-rise style={{ '--rise-delay': '500ms' } as CSSProperties} className={inApp ? undefined : 'mt-6 lg:mt-8'}>
          <div className={inApp ? 'flex flex-col gap-5' : 'flex flex-col gap-5 lg:flex-row lg:items-center lg:gap-3'}>
            {google}
            {demo}
          </div>
          {approval}
        </div>
      ) : <>{google}{approval}{demo}</>}
      <p className={`mt-3 text-small text-muted ${staged ? 'lg:hidden' : ''}`}>{DEMO_NOTE}</p>
      {!staged && footer}
    </section>
  )

  if (!staged) return intro
  return (
    <LoginStage preview={preview} previewRef={previewRef} entry={entry} onDemo={startDemo} footer={footer}>
      {intro}
    </LoginStage>
  )
}

// 앱 안 브라우저(카카오톡 등): 구글 단추 대신 크롬·엣지로 열라는 안내 + [주소 복사](AC-003.2). 복사가 막혀도 주소는 보인다.
// 모양(AC-214.2): canvas 바탕·4px, 테두리 없음(안의 읽기 전용 주소 칸이 테두리를 가져서 상자 안 상자가 되지 않게) + 보조 단추
function OpenInBrowser() {
  const address = `${window.location.origin}/login`
  const [copied, copy] = useCopy(address)

  return (
    <div className="mt-6 flex flex-col gap-3 rounded-control bg-canvas p-4">
      <div className="flex flex-col gap-1">
        <p className="text-body font-semibold text-ink">크롬·엣지에서 열어 주세요</p>
        {/* "크롬·엣지"는 한 덩이로 줄을 바꾼다(가운뎃점 앞에서 끊기면 줄이 "·"로 시작한다) */}
        <p className="text-small text-ink-2">
          구글은 앱 안에서 여는 로그인을 막아요. 주소를 복사해 <span className="whitespace-nowrap">크롬·엣지</span> 주소창에 붙여
          넣어 주세요.
        </p>
      </div>
      {/* 읽기 전용 주소 칸. 누르면 주소 전체가 잡힌다(select-all은 -webkit-user-select도 낸다) */}
      <p className={`${ds.readonly} select-all wrap-anywhere`}>{address}</p>
      <button type="button" className={`${ds.button.secondary} w-full`} onClick={() => void copy()}>
        주소 복사
      </button>
      <CopyStatus result={copied} className="text-small text-ink-2" />
    </div>
  )
}
