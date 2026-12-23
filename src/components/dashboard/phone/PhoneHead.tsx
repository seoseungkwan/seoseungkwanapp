'use client'

import type { ReactNode } from 'react'
import { DeltaText } from '@/components/charts/DeltaText'
import { Icon } from '@/components/common/Icon'
import { PhoneDate, type DateControlProps } from '@/components/dashboard/live/DateControl'
import { clockText, koreaParts, ReadSpin, type DashHeadline, type SavedRefresh } from '@/components/dashboard/live/ReadStatus'
import { longDate, todayView } from '@/components/dashboard/summary/view'
import { useReadOnly } from '@/components/shell/viewing'
import { CountUp } from '@/components/ui/CountUp'
import { Accent } from '@/components/ui/PageHeadline'
import type { DayPayload } from '@/types/payload'

// 폰 대시보드 머리 (specs/phone-app REQ-19306, design.md 6절, 시안 docs/mockups/phone-app 1-dashboard): 날짜(누르면 달력) · 읽은 때 한 마디 · 한 줄 머리말 ·
// 지난주 비교 한 줄 · 오른쪽 다시 읽기 그림 단추 하나. 컴퓨터 화면의 StatusHeader · DateControl과 같은 값을 받는다. 오류 상자 · 안내는 놓는 쪽(BitDashboard)이 아래에 그린다

type Props = {
  readAt: number | null
  savedAt: string | null
  reading: boolean
  failed: boolean
  onReread(): void
  bitReadable: boolean
  savedRefresh: SavedRefresh | null
  /** 직접 눌렀는데 이 기기에서 비트를 읽을 수 없었음 */
  unreadable: boolean
  variant: 'bit' | 'uisarang'
  patients: DashHeadline | null
  action?: ReactNode
  dates: DateControlProps
  days: readonly DayPayload[]
}

/** 오늘이면 시각만, 아니면 날짜도("11월 1일 오전 11:30"). 앱은 밤새 켜 둘 수 있어 어제 읽은 숫자를 오늘 것처럼 적지 않는다 */
function stamp(at: number, today: string, clock: (parts: Record<string, string>) => string): string {
  const parts = koreaParts(at)
  const date = `${Number(parts.month)}월 ${Number(parts.day)}일`
  return date === longDate(today) ? clock(parts) : `${date} ${clock(parts)}`
}

function whenText({ busy, uis, readAt, savedAt, today }: { busy: boolean; uis: boolean; readAt: number | null; savedAt: string | null; today: string }): string | null {
  if (busy) return '읽는 중'
  if (readAt !== null) return `${stamp(readAt, today, clockText)} 읽음`
  const saved = savedAt === null ? NaN : Date.parse(savedAt)
  if (Number.isNaN(saved)) return null // 시각을 지어내지 않는다
  return uis ? `마지막 올림 ${stamp(saved, today, (parts) => `${parts.hour}:${parts.minute}`)}` : `마지막 저장 ${stamp(saved, today, clockText)}`
}

// 지난주 같은 요일 비교 한 줄. 그날 숫자가 없으면 줄도 없다
function Compare({ day, today, days }: { day: string; today: string; days: readonly DayPayload[] }) {
  const { counts, compare } = todayView(day, days)
  if (counts === null) return null
  if (compare.kind === 'delta') {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-small text-muted">
        <span>{`지난주 ${compare.weekday}요일보다`}</span> <DeltaText delta={compare.delta} unit="명" className="flex items-center gap-1 font-medium" />
      </div>
    )
  }
  const wait = compare.kind === 'wait' && day === today
  return <p className="mt-1 text-small text-muted">{wait ? '지난주 같은 요일 비교는 진료가 끝나면 나와요' : '지난주와 비교할 자료가 없어요'}</p>
}

export function PhoneHead({ readAt, savedAt, reading, failed, onReread, bitReadable, savedRefresh, unreadable, variant, patients, action, dates, days }: Props) {
  const uis = variant === 'uisarang'
  const busy = reading || savedRefresh?.refreshing === true
  const readOnly = useReadOnly()
  // 단추는 하나다: 이 기기가 비트를 읽을 수 있으면 비트에서, 아니면(눌러 봤는데 못 읽은 때도) 저장된 숫자를. 실패했으면 아래 오류 상자의 단추가 맡는다(StatusHeader와 같은 규칙)
  const bit = bitReadable && !failed && !readOnly && !uis ? { label: '비트에서 다시 읽기', run: onReread } : null
  const saved = savedRefresh !== null && readAt === null && !savedRefresh.failed ? { label: '저장된 숫자 새로고침', run: savedRefresh.onRefresh } : null
  const reload = unreadable ? (saved ?? bit) : (bit ?? saved)
  const when = whenText({ busy, uis, readAt, savedAt, today: dates.today })
  return (
    <header data-part="phone-head" className="pt-1">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3">
            <PhoneDate {...dates} />
            {when !== null && <span className="text-small text-muted">{when}</span>}
          </div>
          <h1 className="mt-0.5 text-heading-m font-semibold break-keep text-ink">
            {patients === null ? (
              '대시보드'
            ) : (
              <>
                {`${patients.when} 환자는 `}
                <Accent>
                  <CountUp value={patients.count} />명
                </Accent>
                이에요.
              </>
            )}
          </h1>
          <Compare day={dates.selected} today={dates.today} days={days} />
        </div>
        {reload !== null && (
          <button
            type="button"
            aria-label={reload.label}
            disabled={busy}
            onClick={reload.run}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-tile border border-line-strong bg-surface text-ink active:bg-hover disabled:cursor-default disabled:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {busy ? <ReadSpin /> : <Icon name="reload" size={18} />}
          </button>
        )}
      </div>
      {action != null && <div className="mt-3 grid">{action}</div>}
    </header>
  )
}
