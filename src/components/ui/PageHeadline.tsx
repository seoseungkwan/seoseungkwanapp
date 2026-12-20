import type { ReactNode } from 'react'

type PageHeadlineProps = {
  eyebrow?: ReactNode
  children: ReactNode
  size?: 'hero' | 'page'
  aside?: ReactNode
  className?: string
}

export function PageHeadline({ eyebrow, children, size = 'page', aside, className = '' }: PageHeadlineProps) {
  const label = typeof eyebrow === 'string' && eyebrow === children ? null : eyebrow
  const headingSize = size === 'hero' ? 'text-display' : 'text-display-m'

  return (
    <div data-rise="0" className={`flex items-end justify-between gap-6 ${className}`}>
      <div className="min-w-0">
        {label ? (
          <p className="mb-2 flex items-center gap-3 text-body font-semibold text-accent before:h-0.5 before:w-5.5 before:shrink-0 before:bg-current">
            {label}
          </p>
        ) : null}
        <h1 className={`${headingSize} font-semibold text-ink`}>{children}</h1>
      </div>
      {aside ? <div className="flex shrink-0 items-center gap-3">{aside}</div> : null}
    </div>
  )
}

export function Accent({ children }: { children: ReactNode }) {
  return <span className="text-accent whitespace-nowrap tabular-nums">{children}</span>
}
