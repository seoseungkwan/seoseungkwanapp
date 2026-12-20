import type { ReactNode } from 'react'

type QBandProps = {
  question: string
  children: ReactNode
  chip?: ReactNode
  action?: ReactNode
  icon?: ReactNode
  role?: 'status'
}

export function QBand({ question, children, chip, action, icon, role }: QBandProps) {
  return (
    <div data-qband role={role} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4">
      <span aria-hidden="true" className="text-title font-semibold text-q-mark">Q</span>
      <strong className="shrink-0 text-subtitle text-ink">{question}</strong>
      {chip}
      <div className="min-w-64 flex-1 text-body text-q-ink">{children}</div>
      {icon ? <span aria-hidden="true" className="shrink-0 text-q-mark">{icon}</span> : null}
      {action ? <div className="ml-auto shrink-0 text-q-link">{action}</div> : null}
    </div>
  )
}
