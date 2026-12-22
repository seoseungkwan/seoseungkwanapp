'use client'

import { createContext, useContext } from 'react'
import type { DateRange } from '@/types/dates'
import type { UisWorkerLike } from '@/lib/bridge/uisDoor'
import type { ErrorCode } from '@/types/errors'
import type { UisIndexBlob, UisPullEnd, UisPullProgress } from '@/types/uisPull'
import { OFF_LINK, type UisLink } from './UisDoorContext'

// 자료 불러오기 상태 하나를 대시보드 · 통계 · 환자 · 재고가 함께 쓴다(spec uis-helper design.md 7절). 주는 곳은 앱 틀의 UisPullProvider 하나라 탭을 옮겨도 이어진다(AC-18112.4).
// 날짜 · 숫자 · 번호만 있다. 환자 자료는 불러오기 Worker와 통계 Worker 안에만 있다

/** 통계 카드 수(실제로 센 수): 모두 · 채워짐 · 의사랑 자료가 더 필요함 */
export type CardCount = { all: number; filled: number; need: number }

export type PullView =
  | { kind: 'idle' }
  | { kind: 'run'; span: DateRange; progress: UisPullProgress | null }
  | { kind: 'done'; span: DateRange; days: number; files: number; cards: CardCount | null; gaps: UisPullEnd['gaps']; rsv: boolean; publish: 'ok' | 'failed' }
  /** 멈춤 · 실패. code null = [멈추기]를 누름 */
  | { kind: 'stopped'; span: DateRange; left: DateRange | null; code: ErrorCode | null }

export type DayCount = { all: number; old: number; fresh: number }

export type PullHook = {
  /** 의사랑 병원 원장이고 보는 중 · 체험판 · 데스크가 아님 */
  on: boolean
  today: string
  hospitalId: string | null
  link: UisLink
  /** 이 PC에 가진 날. 도우미가 없거나 아직 못 읽었으면 null */
  index: UisIndexBlob | null
  view: PullView
  /** 이 PC 자료를 다시 읽을 때마다 오른다. 0 = 이 PC에서 읽을 자료가 없음 */
  epoch: number
  /** 서버 숫자를 새로 올릴 때마다 오른다 */
  published: number
  /** 마지막에 고른 기간과 고른 횟수 */
  picked: DateRange | null
  pickedAt: number
  /** 대시보드에서 누른 불러오기가 끝나면 될 pickedAt. 다른 탭에 간 동안 끝났으면 대시보드가 돌아왔을 때 그 기간을 보이고 0으로 비운다(AC-18112.7) */
  dashDue: { current: number }
  count(span: DateRange, again: boolean): DayCount
  start(span: DateRange, again: boolean): void
  resume(): void
  stop(): void
  close(): void
  retryPublish(): void
  /** 통계 · 명단 Worker에 이 PC 자료 통로를 준다. 도우미가 없으면 거짓 */
  attach(worker: UisWorkerLike): boolean
}

const nothing = () => {}
export const OFF_PULL: PullHook = {
  on: false,
  today: '',
  hospitalId: null,
  link: OFF_LINK,
  index: null,
  view: { kind: 'idle' },
  epoch: 0,
  published: 0,
  picked: null,
  pickedAt: 0,
  dashDue: { current: 0 },
  count: () => ({ all: 0, old: 0, fresh: 0 }),
  start: nothing,
  resume: nothing,
  stop: nothing,
  close: nothing,
  retryPublish: nothing,
  attach: () => false,
}
export const PullContext = createContext<PullHook>(OFF_PULL)
export const useUisPull = (): PullHook => useContext(PullContext)
