'use client'

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { errorInfo } from '@/lib/errors'
import { ConsultStoreError } from '@/lib/storage/consulting'
import { privacyProblem } from '@/lib/worklog/notes'
import type { ErrorCode } from '@/types/errors'

// 적는 칸(spec consulting AC-13203.5 · AC-13215.5 · AC-13217.3). 자유 글 칸은 전화 · 주민번호 · 메일 모양을 적는 즉시 칸 아래에 말한다(DB도 막는다).
// 숫자 칸의 빈 칸은 0이 아니라 모름(null)이다

type Common = { label: string; hint?: string; help?: string; error?: string | null; required?: boolean; disabled?: boolean }

/** 칸 하나: 이름 → 입력 → 도움말 · 오류. render에 이을 id들을 준다 */
export function Field({ label, hint, help, error, children }: Common & { children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode }) {
  const id = useId()
  const note = `${id}-note`
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <label htmlFor={id} className={ds.label}>
        {label}
        {hint ? (
          <span aria-hidden="true" className={ds.labelHint}>
            {hint}
          </span>
        ) : null}
      </label>
      {children({ id, describedBy: error || help ? note : undefined, invalid: Boolean(error) })}
      {error ? (
        <p id={note} role="alert" className={ds.fieldError}>
          {error}
        </p>
      ) : help ? (
        <p id={note} className={ds.help}>
          {help}
        </p>
      ) : null}
    </div>
  )
}

const PRIVACY = errorInfo('E-CONSULT-PRIVACY').what
export const textProblem = (text: string): string | null => (privacyProblem(text) ? PRIVACY : null)

type TextProps = Common & { value: string; onChange: (value: string) => void; max: number; placeholder?: string }
export function TextField({ value, onChange, max, placeholder, disabled, ...common }: TextProps) {
  return (
    <Field {...common} error={common.error ?? textProblem(value)}>
      {({ id, describedBy, invalid }) => (
        <input id={id} type="text" value={value} maxLength={max} disabled={disabled} placeholder={placeholder} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)} className={ds.input} />
      )}
    </Field>
  )
}

const AREA = `block w-full min-w-0 resize-y rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-ink placeholder:text-muted not-disabled:hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-none aria-invalid:border-negative`
export function AreaField({ value, onChange, max, placeholder, disabled, rows = 3, ...common }: TextProps & { rows?: number }) {
  return (
    <Field {...common} error={common.error ?? textProblem(value)}>
      {({ id, describedBy, invalid }) => (
        <textarea id={id} rows={rows} value={value} maxLength={max} disabled={disabled} placeholder={placeholder} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)} className={AREA} />
      )}
    </Field>
  )
}

const comma = (raw: string) => {
  const [whole, ...rest] = raw.split('.')
  return [whole.replace(/\B(?=(\d{3})+(?!\d))/g, ','), ...rest].join('.')
}
type NumberProps = Common & { value: number | null; onChange: (value: number | null) => void; min?: number; max: number; unit?: string; /** 소수 첫째 자리까지 */ decimal?: boolean }
export function NumberField({ value, onChange, min = 0, max, unit, decimal = false, disabled, ...common }: NumberProps) {
  // 적는 동안의 글('-' · '45.')은 여기 두고, 숫자로 읽히는 것만 위로 올린다
  const [typing, setTyping] = useState<string | null>(null)
  const shape = decimal ? /^-?\d*(\.\d?)?$/ : /^-?\d*$/
  const change = (text: string) => {
    const raw = text.replace(/[,\s]/g, '')
    if (!shape.test(raw) || (min >= 0 && raw.startsWith('-'))) return
    if (raw === '' || raw === '-' || raw === '.') {
      setTyping(raw)
      if (value !== null) onChange(null)
      return
    }
    const n = Number(raw)
    if (n > max || n < Math.min(min, 0)) return
    setTyping(comma(raw))
    onChange(n)
  }
  const low = value !== null && value < min ? `${min.toLocaleString('ko-KR')} 이상으로 적어 주세요` : null
  return (
    <Field {...common} error={common.error ?? low}>
      {({ id, describedBy, invalid }) => (
        <span className="relative block">
          <input
            id={id}
            type="text"
            inputMode={decimal ? 'decimal' : 'numeric'}
            autoComplete="off"
            value={typing ?? (value === null ? '' : comma(String(value)))}
            disabled={disabled}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            onChange={(e) => change(e.target.value)}
            onBlur={() => setTyping(null)}
            className={`${ds.input} text-right tabular-nums ${unit ? 'pr-12' : ''}`}
          />
          {unit ? (
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-small text-muted">
              {unit}
            </span>
          ) : null}
        </span>
      )}
    </Field>
  )
}

export function DateField({ value, onChange, min, max, disabled, ...common }: Common & { value: string | null; onChange: (value: string | null) => void; min?: string; max?: string }) {
  return (
    <Field {...common}>
      {({ id, describedBy, invalid }) => (
        <input id={id} type="date" value={value ?? ''} min={min} max={max} disabled={disabled} aria-describedby={describedBy} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value || null)} className={ds.input} />
      )}
    </Field>
  )
}

export function SelectField<T extends string>({ value, onChange, options, disabled, ...common }: Common & { value: T; onChange: (value: T) => void; options: readonly { id: T; name: string }[] }) {
  return (
    <Field {...common}>
      {({ id, describedBy }) => (
        <select id={id} value={value} disabled={disabled} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value as T)} className={`${ds.input} cursor-pointer`}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}

/** 저장 단추 하나의 차례: 하는 동안 다시 못 누르고, 실패하면 번호 카드. 성공이면 true */
export function useSave(fallback: ErrorCode = 'E-CONSULT-SAVE') {
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState<ErrorCode | null>(null)
  const running = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const save = useCallback(
    async (run: () => Promise<unknown>): Promise<boolean> => {
      if (running.current) return false
      running.current = true
      setBusy(true)
      setCode(null)
      let failed: ErrorCode | null = null
      try {
        await run()
      } catch (error) {
        failed = error instanceof ConsultStoreError ? error.code : fallback
      }
      running.current = false
      if (alive.current) {
        setBusy(false)
        setCode(failed)
      }
      return failed === null
    },
    [fallback],
  )
  return { busy, save, error: code === null ? null : <ErrorCard code={code} />, clear: useCallback(() => setCode(null), []) }
}
