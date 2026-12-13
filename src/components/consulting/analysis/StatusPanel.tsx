'use client'

import { longDate } from '@/components/stats/sections/parts'
import type { ClinicInput } from '@/types/consulting'
import { Empty, Panel, SignalItem, StatusBadge } from '../parts/cards'
import { GoLink } from '../parts/GoLink'
import { useConsulting } from '../provider'
import { Notes } from './common'

// 이 의원의 지금 상태와 이상 신호(AC-13207.1 · AC-13207.4). 기간과 상관없이 늘 최근 4주를 본다. 신호마다 [과제로]가 첫 값을 들고 업무관리로 간다

export function StatusPanel({ input }: { input: ClinicInput }) {
  const { health } = useConsulting()
  const { clinic, series } = input
  const one = health[clinic.id]
  if (!one) return null
  return (
    <Panel
      title={`${clinic.name} 지금 상태`}
      desc={series.lastDay ? `${longDate(series.lastDay)} 숫자까지 들어왔어요. 고른 기간과 상관없이 최근 4주를 봐요` : undefined}
      action={
        <>
          <StatusBadge status={one.status} />
          <GoLink href="/consulting/meeting" clinicId={clinic.id} look="button">
            미팅 열기
          </GoLink>
        </>
      }
    >
      {one.signals.length === 0 ? (
        one.status === 'none' ? (
          <Empty title="최근 14일 숫자가 없어서 살피지 못했어요" text="새 숫자가 들어오면 신호를 다시 찾아요." />
        ) : (
          <Empty title="기준을 넘은 신호가 없어요" text="매출 · 내원 · 신환 · 재방문 · 예약 · 인건비를 정해 둔 기준으로 살폈어요." />
        )
      ) : (
        <div>
          {one.signals.map((signal) => (
            <div key={signal.id} className="border-t border-st-line first:border-t-0">
              <SignalItem
                signal={signal}
                actions={
                  <GoLink
                    href="/consulting/work"
                    clinicId={clinic.id}
                    look="button"
                    hand={{ draft: { clinicId: clinic.id, title: signal.title, detail: signal.detail, kind: 'problem', priority: signal.level === 'danger' ? 'high' : 'mid' } }}
                  >
                    과제로
                  </GoLink>
                }
              />
            </div>
          ))}
        </div>
      )}
      <Notes lines={one.notes} />
    </Panel>
  )
}
