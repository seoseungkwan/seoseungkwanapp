'use client'

import { createContext, useContext } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'

// 비트 전용 칸의 빈 자리 상자 (stats-tabs REQ-9104 AC-9104.1·9104.2·9104.4·9104.5, design.md §4, 시안 docs/mockups/stats-tabs/index.html .ph).
// 점선 상자(통계 회색 바탕 · 모서리 8 · 높이 124px 이상) 안에 동그란 모니터 그림 · 굵은 제목 · 설명 한 줄 · 오른쪽 보조 단추 [이 기간 불러오기].
// compact(좁은 칸, Block 전환)는 그림 없는 작은 상자이고 단추가 글 아래다. 글은 칸 파일이 정해 넘긴다(받은 그대로 그린다).
// 단추는 기간 카드 [이 기간 불러오기]와 같은 일이다: 통계 화면이 BitLoadContext로 준다. 문맥이 null(이 기기에서 불러올 수 없음)이거나 load={false}면 단추가 없다
// 보는 의원 통째 저장본(stats-snapshot AC-4204.4, design.md §4 '빈 상자'): 통계 화면이 SnapshotBoxContext로 갈래 글을 주면 칸이 넘긴 글 대신 그 글이고 단추가 없다.
// 'reading'(저장본을 읽는 중)이면 상자를 그리지 않는다. null(기본)이면 지금 그대로다. 칸마다 빈 상자 갈래가 달라 이 한 곳에서 글을 바꾼다

// onLoad = 기간 카드 단추와 같은 일 · busy = 무슨 일이든 하는 중(막힘) · loading = 비트 불러오기 중(글 '불러오는 중'). null = 단추 없음
export type BitLoad = { onLoad(): void; busy: boolean; loading: boolean } | null

export const BitLoadContext = createContext<BitLoad>(null)

// 저장본 상자 글 또는 읽는 중. null = 지금 그대로(보는 중 아님 · 이 창에서 불러옴 · 저장본이 그 칸을 채움)
export type SnapshotBox = { title: string; text: string } | 'reading'

export const SnapshotBoxContext = createContext<SnapshotBox | null>(null)

const LOAD = '이 기간 불러오기'
const LOADING = '불러오는 중'

const BOX_BASE = 'mt-3 flex rounded-st-sm border border-dashed border-st-line-2 bg-st-canvas'
const BOX = `${BOX_BASE} min-h-31 flex-wrap items-center gap-x-5 gap-y-3 px-6 py-5`
// 작은 상자: 세로로 쌓아 단추가 글 아래에 온다
const BOX_COMPACT = `${BOX_BASE} flex-col items-start gap-3 px-4 py-3`
const CIRCLE = 'flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-st-muted'
// 글 칸은 남는 폭을 채워 단추를 오른쪽으로 민다(시안 .ph-t flex 1 1 260px)
const WORDS = 'min-w-0 grow basis-65'
const TITLE = 'text-body font-semibold text-st-ink'
const TEXT = 'text-small text-st-ink-2'

export function BitEmpty({ title: given, text: givenText, load = true, compact = false }: { title: string; text: string; load?: boolean; compact?: boolean }) {
  const loadable = useContext(BitLoadContext)
  const box = useContext(SnapshotBoxContext)
  if (box === 'reading') return null
  const title = box === null ? given : box.title
  const text = box === null ? givenText : box.text
  const bit = box === null ? loadable : null
  return (
    <div data-bit-empty="" className={compact ? BOX_COMPACT : BOX}>
      {!compact && (
        <span className={CIRCLE}>
          <Icon name="monitor" size={20} />
        </span>
      )}
      <div className={compact ? 'min-w-0' : WORDS}>
        <p className={TITLE}>{title}</p>
        <p className={TEXT}>{text}</p>
      </div>
      {load && bit !== null && (
        <button
          type="button"
          aria-disabled={bit.busy || undefined}
          className={compact ? ds.button.secondarySmall : ds.button.secondary}
          onClick={bit.busy ? undefined : () => bit.onLoad()}
        >
          <Icon name="monitor" />
          {bit.loading ? LOADING : LOAD}
        </button>
      )}
    </div>
  )
}
