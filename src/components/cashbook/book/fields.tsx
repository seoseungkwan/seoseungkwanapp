'use client'

import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { ds } from '@/components/ui/classes'
import { isYmd, monthOf } from '@/lib/analytics/dates'
import { monthName } from '@/lib/cashbook/format'

// 장부 넣는 줄 · 고치기 창과 달마다 나가는 돈 창이 같이 쓰는 칸(시안 .field · .inp · .tbtn). 금액 칸은 parts/WonInput이다

/** 표 줄 끝 글자 단추 */
export const ROW_BUTTON = `inline-flex h-7 cursor-pointer items-center rounded-control px-1 text-small font-medium whitespace-nowrap text-accent underline-offset-3 transition hover:underline aria-busy:cursor-progress aria-busy:opacity-60 ${ds.focusRing}`

const BOX =
  'h-9 w-full min-w-0 rounded-control border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-muted hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden'

/** 저장할 수 있는 날(20261214100000_cashbook.sql 제약과 같다) */
const [DAY_MIN, DAY_MAX] = ['2000-01-01', '2100-12-31']
export const isBookDay = (day: string) => isYmd(day) && day >= DAY_MIN && day <= DAY_MAX
export const DAY_WRONG = '날짜를 2000년부터 2100년 사이로 적어 주세요'
/** 다음 달부터의 장부는 아직 열 수 없다(AC-13508.1) → 쪽지 글 뒤에 언제 보이는지 붙인다 */
export const laterText = (day: string, today: string) => (monthOf(day) > monthOf(today) ? `. ${monthName(monthOf(day))}이 되면 보여요` : '')

/** 보낼 글: 앞뒤 빈칸과 제어 문자(엑셀에서 붙여 넣은 탭)를 뺀다. 남아 있으면 저장이 거절된다 */
export const cleanText = (text: string) => text.replace(/\p{Cc}+/gu, ' ').trim()

/** 그 이름(name)의 칸에 초점 */
export const focusField = (form: HTMLFormElement, name: string) => form.querySelector<HTMLElement>(`[name="${name}"]`)?.focus()

/** 칸 이름 → 칸 */
export function Field({ name, className = '', children }: { name: string; className?: string; children: ReactNode }) {
  return (
    <label className={`grid content-start gap-1 ${className}`}>
      <span className="text-small font-semibold text-ink">{name}</span>
      {children}
    </label>
  )
}

type BoxProps = Omit<ComponentPropsWithoutRef<'input'>, 'value' | 'onChange' | 'type' | 'max' | 'className'> & { value: string; onChange(value: string): void }

/** max는 코드포인트 수다(저장 규칙). maxLength는 UTF-16으로 세므로 그 차이를 더해 준다 */
export function TextBox({ value, onChange, max, ...rest }: BoxProps & { max: number }) {
  return <input autoComplete="off" {...rest} type="text" value={value} maxLength={max + value.length - [...value].length} onChange={(event) => onChange(event.target.value)} className={BOX} />
}

export function DayBox({ value, onChange, ...rest }: BoxProps) {
  return <input {...rest} type="date" value={value} min={DAY_MIN} max={DAY_MAX} onChange={(event) => onChange(event.target.value)} className={BOX} />
}

type PickBoxProps = Omit<ComponentPropsWithoutRef<'select'>, 'value' | 'onChange' | 'className' | 'children'> & { value: string; options: readonly { value: string; name: string }[]; onChange(value: string): void }

export function PickBox({ value, options, onChange, ...rest }: PickBoxProps) {
  return (
    <select {...rest} value={value} onChange={(event) => onChange(event.target.value)} className={`${BOX} cursor-pointer`}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.name}
        </option>
      ))}
    </select>
  )
}
