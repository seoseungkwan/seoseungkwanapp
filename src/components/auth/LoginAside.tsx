import Link from 'next/link'
import type { CSSProperties, ReactNode, Ref } from 'react'
import { LogoMark } from '@/components/common/LogoMark'
import { PointerGlow } from '@/components/ui/PointerGlow'
import { FeatureCards } from './FeatureCards'
import { LoginPreview } from './LoginPreview'

// 로그인 화면 오른쪽 칸 (b2b-redesign REQ-214 → login-numbers REQ-9801 → login-report REQ-13102·REQ-13105).
// 탭 상자([의원 통계]·[원장님 보고 예시]) → 기능 카드 둘, 사이 12px. AuthFrame이 aside(canvas 바탕)에 넣고 1024px 미만에서는 숨긴다.
// 숫자는 모두 예시이고 실제 의원 자료를 읽지 않는다. 옛 소개 문장은 왼쪽 설명(LoginCard)과 겹쳐 뺐다
export function LoginAside() {
  return (
    <div className="flex flex-col gap-3">
      <LoginPreview layout="compact" />
      <FeatureCards />
    </div>
  )
}

// 시안 B stageLights의 수열을 1/100% 단위 정수로 계산한다. 서버와 브라우저에서 반올림 오차 없이 같은 자리다.
const dust = Array.from({ length: 72 }, (_, i) => ({
  left: `${((i * 3713) % 10000) / 100}%`,
  top: `${((i * 1941) % 11400) / 100}%`,
  width: i % 11 === 0 ? 3 : 1 + (i % 3) * 0.7,
}))

function StageLights() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-clip max-lg:hidden">
      <div data-roam className="absolute -top-[37%] -left-[4%] h-[75vh] w-[69vw]" />
      <div data-roam className="absolute -right-[5%] -bottom-[38%] h-[75vh] w-[69vw]" />
      <div data-login-glow className="absolute inset-0" />
      {dust.map((style, i) => <span key={i} data-drift className="absolute aspect-square" style={style} />)}
    </div>
  )
}

export type EntryBounds = { card: DOMRect; width: number; height: number }

function EntryVeil({ card, width, height }: EntryBounds) {
  const sheet = {
    '--vx': `${card.left}px`, '--vy': `${card.top}px`,
    '--sx': card.width / width, '--sy': card.height / height,
    '--dx': `${card.left + (card.width - width) / 2}px`,
    '--dy': `${card.top + (card.height - height) / 2}px`,
  } as CSSProperties
  return (
    <div data-veil data-on aria-hidden="true" className="fixed inset-0 z-50 grid place-items-center overflow-clip" style={sheet}>
      <div data-expand />
      {Array.from({ length: 6 }, (_, i) => {
        const angle = (i * Math.PI) / 3
        const dx = Math.round(Math.cos(angle) * width * 0.33)
        const dy = Math.round(Math.sin(angle) * height * 0.35)
        return <i key={i} data-ray style={{ '--dx': `${dx}px`, '--dy': `${dy}px` } as CSSProperties} />
      })}
      <span data-mark className="relative"><LogoMark size={62} /></span>
    </div>
  )
}

type StageProps = {
  children: ReactNode
  preview: ReactNode
  previewRef: Ref<HTMLElement>
  footer: ReactNode
  entry: EntryBounds | null
  onDemo: () => void
}

export function LoginStage({ children, preview, previewRef, footer, entry, onDemo }: StageProps) {
  return (
    <div data-login-root={entry ? undefined : ''} className="app-ui relative isolate flex min-h-dvh flex-col overflow-clip bg-canvas text-ink max-lg:bg-surface">
      <PointerGlow />
      <StageLights />
      <header className="mx-auto flex h-18 w-full items-center max-lg:h-14 max-lg:max-w-100 max-lg:px-4">
        <div className="flex items-center gap-1 lg:mx-auto lg:w-[92.8%]">
          <Link href="/" aria-label="처음 화면으로 가기" className="inline-flex size-11 items-center rounded-control hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent">
            <LogoMark size={31} className="max-lg:size-6" />
          </Link>
          <span className="text-body font-medium text-ink-2 max-lg:hidden">통증 의원 관리자를 위한 AI 업무 도구</span>
        </div>
      </header>
      {/* 시안의 좁은 PC 너비(1340px의 89% ≈ 1192px)에서 큰 화면의 84%로 이어진다. */}
      <main data-leaving={entry ? '' : undefined} className="mx-auto w-full max-w-100 px-4 py-8 lg:my-auto lg:w-[clamp(84%,1192px,89%)] lg:max-w-[1456px] lg:px-0 lg:pb-16">
        <div className="lg:grid lg:grid-cols-[45%_49%] lg:items-center lg:justify-between">
          {children}
          <aside ref={previewRef} data-dissolve aria-label="미리보기" className="min-w-0 max-lg:hidden">
            {preview}
          </aside>
        </div>
        <FeatureCards onDemo={onDemo} />
        <div data-lift>
          <div data-rise style={{ '--rise-delay': '940ms' } as CSSProperties} className="lg:mt-6">{footer}</div>
        </div>
      </main>
      {entry && <EntryVeil {...entry} />}
    </div>
  )
}
