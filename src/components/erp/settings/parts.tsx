import { useId, type ReactNode } from 'react'
import { ds } from '@/components/ui/classes'

// 코드 설정 화면이 함께 쓰는 모양(승인 시안 docs/mockups/erp-tab/index.html의 sset · srow · band · tbtn · sbtn). PC 화면만

/** 글자 단추(+ 코드 넣기 · + 규칙 넣기) */
export const TEXT_BUTTON = `inline-flex h-7 cursor-pointer items-center gap-1 rounded-control px-1 text-small font-medium whitespace-nowrap text-accent underline-offset-3 transition hover:underline ${ds.focusRing}`
/** 줄 안 작은 단추(넣기 · 빼기) */
export const SMALL_BUTTON = `h-6.5 cursor-pointer rounded-control border border-line-strong bg-surface px-2 text-caption font-medium whitespace-nowrap text-accent-strong transition not-disabled:hover:bg-canvas disabled:cursor-default disabled:border-line disabled:bg-canvas disabled:text-muted ${ds.focusRing}`
/** 찾기 칸 말고 줄 안 작은 입력 칸(기타 이름 · 이 처방) */
export const SMALL_FIELD = `h-7.5 rounded-control border border-line-strong bg-surface px-2.5 text-small text-ink placeholder:text-muted aria-invalid:border-negative ${ds.focusRing}`
export const ABOUT = 'max-w-215 text-small text-ink-2'
export const NONE = 'text-small text-muted'

const SVG = { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'aria-hidden': true } as const

export const SearchIcon = ({ className }: { className: string }) => (
  <svg {...SVG} width={14} height={14} strokeWidth={1.6} className={className}>
    <circle cx="7" cy="7" r="4.5" />
    <path d="m10.5 10.5 3 3" />
  </svg>
)
const WarnIcon = () => (
  <svg {...SVG} width={16} height={16} strokeWidth={1.5} className="mt-0.5 flex-none text-warning">
    <path d="M8 1.75 14.5 13.5h-13z" />
    <path d="M8 6.5v3M8 11.6h.01" />
  </svg>
)

/** 주황 띠: 굵은 한 줄 · 글 한 줄 · 오른쪽 단추 */
export function Band({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control bg-warning-soft px-4 py-3 text-ink">
      <div className="flex min-w-0 flex-1 basis-105 items-start gap-2">
        <WarnIcon />
        <div>
          <p className="text-body font-semibold">{title}</p>
          <p className="mt-0.5 text-small text-ink-2">{text}</p>
        </div>
      </div>
      {action}
    </div>
  )
}

/** 묶음 하나: 제목 · 설명 · 줄들 */
export function SectionBox({ title, about, children }: { title: string; about: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="grid gap-1 border-t border-line pt-4">
      <h2 id={id} className="text-subtitle font-semibold text-ink">
        {title}
      </h2>
      <p data-text="about" className={ABOUT}>
        {about}
      </p>
      {children}
    </section>
  )
}

export const Rows = ({ children }: { children: ReactNode }) => <div className="mt-2 grid">{children}</div>

/** 줄 하나: 왼쪽 이름(과 채우는 칸), 오른쪽 코드. label = 화면 읽기에 쓰는 이름 */
export function Row({ label, name, where, children }: { label: string; name: string; where?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-[260px_minmax(0,1fr)] not-print:max-md:grid-cols-1 gap-x-5 gap-y-1.5 border-t border-line py-2.5 first:border-t-0">
      <div>
        <b className="block text-body font-semibold text-ink">{name}</b>
        {where !== undefined && (
          <span data-text="where" className="block text-caption text-muted">
            {where}
          </span>
        )}
      </div>
      <div className="grid min-w-0 content-start gap-1.5">{children}</div>
    </div>
  )
}

/** 줄 안에 코드 줄이 여럿일 때 이름표 칸(건수로 셀 코드 · 읽지 않을 처방 …). label을 주면 화면 읽기에 묶음으로 알린다 */
export function Captioned({ name, label, line, children }: { name: string; label?: string; line?: string; children: ReactNode }) {
  return (
    <div data-line={line} role={label === undefined ? undefined : 'group'} aria-label={label} className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-x-2.5 gap-y-1">
      <span className="pt-1 text-small font-medium whitespace-nowrap text-ink-2">{name}</span>
      <div className="grid min-w-0 gap-1.5">{children}</div>
    </div>
  )
}
