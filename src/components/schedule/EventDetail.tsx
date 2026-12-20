'use client'

import { useEffect, useRef } from 'react'
import { colorVars, detailRows } from '@/lib/schedule/text'
import type { Occurrence } from '@/types/schedule'
import { look } from './EventForm'

// 일정 보기 칸의 몸과 아래 줄 (spec schedule REQ-10110 AC-10110.1, design.md 6절 EventDetail, 승인 시안 ?s=detail detailHtml).
// 왼쪽 6px 색 막대 + 24px 제목 · 날짜·시간·반복·색(동그라미 + 이름)·메모(없으면 옅은 '없음') — 글은 lib/schedule detailRows(날짜는 그 회차, 반복 글은 묶음 시작 날 기준).
// 아래 줄: 왼쪽 [지우기](빨간 글자) · 오른쪽 [고치기](주 단추). 열리면 초점은 [고치기]. 틀(머리 '일정'·[닫기])은 EventDrawer가 그린다

type EventDetailProps = {
  occ: Occurrence
  onEdit(): void
  onDelete(): void
}

export function EventDetail({ occ, onEdit, onDelete }: EventDetailProps) {
  const editRef = useRef<HTMLButtonElement>(null)
  const paint = colorVars(occ.event.color).borderLeftColor

  useEffect(() => {
    editRef.current?.focus()
  }, [])

  return (
    <>
      <div className={look.body}>
        <div className="grid grid-cols-[6px_minmax(0,1fr)] gap-3">
          <span data-bar aria-hidden="true" className="rounded-control" style={{ background: paint }} />
          <div className="min-w-0">
            <p className="text-heading-m font-semibold wrap-anywhere text-ink">{occ.event.title}</p>
          </div>
        </div>
        <dl className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-body">
          {detailRows(occ).map((row) => {
            const none = row.label === '메모' && occ.event.memo === ''
            return (
              <div key={row.label} className="contents">
                <dt className="text-muted">{row.label}</dt>
                <dd className={`wrap-anywhere whitespace-pre-wrap ${none ? 'text-muted' : 'text-ink'}`}>
                  {row.label === '색' && (
                    <span aria-hidden="true" className="mr-1.5 inline-block size-2.5 rounded-control align-baseline" style={{ background: paint }} />
                  )}
                  {row.text}
                </dd>
              </div>
            )
          })}
        </dl>
      </div>
      <div className={look.foot}>
        <button type="button" className={look.danger} onClick={onDelete}>
          지우기
        </button>
        <span className="flex-1" />
        <button ref={editRef} type="button" className={look.primary} onClick={onEdit}>
          고치기
        </button>
      </div>
    </>
  )
}
