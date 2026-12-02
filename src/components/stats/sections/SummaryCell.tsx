import { formatDelta, type DeltaUnit } from '@/components/charts/format'
import { ds } from '@/components/ui/classes'
import type { Delta } from '@/types/analysis'
import { PartialChip } from './parts'

// 요약 칸 하나 (first90 REQ-4403·REQ-4408, design.md 5-0, 시안 docs/mockups/first90/redesign.html .s-kpi). 환자 요약과 매출 요약이 같이 쓴다(대시보드 KpiStat은 그대로 둔다).
// 이름(+ 꼬리표 · 옆 글 · 일부 기간) → 큰 숫자 + 작은 단위 → 증감 줄(0~2) → 아래 글. 768px 미만은 옆 글이 이름 아래로 내려간다.
// 증감은 꾸밈 ▲·▼(aria-hidden) + 글 + 옅은 꼬리 글('늘어남'·'지난 30일보다 줄어듦')이라 색만으로 뜻을 주지 않는다(UI_GUIDE)
// go를 주면(stats-tabs AC-9107.1, 시안 docs/mockups/stats-tabs .lk/.go) 칸 전체를 덮는 단추가 그 탭으로 간다: 오른쪽 위 흐린 `›`, 올림·키보드 초점이면
// 칸 바탕이 통계 회색 · `›`와 그 앞 갈 곳 글이 파랑, 키보드 초점이면 파란 2px 고리. 칸 글은 그대로 두고 단추를 위에 덮는다(화면 읽기는 칸 글 + 단추 이름)

/** 누르면 갈 곳: text = 보이는 글 '{탭} 탭에서 보기'(goText), onGo = 누름 */
export type CellGo = { text: string; onGo(): void }

/** 증감 줄 하나. lead = 줄 앞말(작년 둘째 줄 '{작년 이름}보다'), tail = 줄 끝 옅은 글(없으면 '') */
export type SummaryLine = { dir: 'up' | 'down' | 'flat' | 'none'; text: string; tail: string; lead?: string }

type Props = {
  label: string
  hint?: string | null
  tag?: boolean // "참고 포함" 꼬리표(매출 요약 켜짐)
  partial?: boolean // 덜 끝난 칸이 든 합("일부 기간")
  value: string | null // null = '–'
  unit?: string | null
  size?: 'base' | 'xl'
  tone?: 'ink' | 'warn' | 'na' // na = '확인 불가'(단위·증감 없음)
  lines?: readonly SummaryLine[]
  neutral?: boolean // 90일초진·재진·건당 진료비: 증감 줄을 ink-2로(늘고 줆이 좋고 나쁨이 아니다)
  notes?: readonly string[]
  className?: string
  go?: CellGo // 주면 칸 전체가 그 탭으로 가는 단추다. 안 주면 지금 그대로
}

const NO_COMPARE = '비교할 자료가 없어요'
const ARROW = { up: '▲', down: '▼' } as const
const DIR_TONE = { up: 'text-positive', down: 'text-negative', flat: 'text-st-ink-2', none: 'text-st-muted' } as const
const NUMBER = { base: 'text-st-34', xl: 'text-st-40' } as const
const TAG = 'st-tag-in ml-0.5 inline-flex items-center rounded-full bg-warning-soft px-2 text-caption font-semibold text-st-warn-ink max-md:mt-0.5'
const HEAD = 'flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-small max-md:block'

// 덮는 단추를 받는 칸·줄(놓는 자리 기준). 올림·키보드 초점이면 바탕이 통계 회색이다(시안 .lk:hover)
export const GO_HOST = 'relative rounded-st-sm hover:bg-st-canvas has-[:focus-visible]:bg-st-canvas'
// 칸 전체를 덮는 단추: 글은 아래 칸이 그리고 단추는 이름·`›`만. 초점 고리는 2px 띄운 파란 2px(ds.focusRing)
const COVER = `group/go absolute inset-0 cursor-pointer rounded-st-sm ${ds.focusRing}`
// 오른쪽 위 갈 곳 표시(시안 .go: 12px 500, 평소 흐림 · 올림·초점 파랑). 요약 칸은 위 8px, 알림 줄은 위 12px(.arow .go).
// 평소 색은 통계 muted다(UI_GUIDE '대비': 글자·아이콘은 muted 이상, faint는 글자에 쓰지 않는다 — 시안 --faint 대신)
const GO_MARK = 'pointer-events-none absolute right-2.5 inline-flex items-center gap-0.5 text-caption font-medium text-st-muted group-hover/go:text-accent group-focus-visible/go:text-accent'
const GO_TOP = { cell: 'top-2', row: 'top-3' } as const
const GO_TEXT = 'opacity-0 group-hover/go:opacity-100 group-focus-visible/go:opacity-100'
// 이름 줄이 오른쪽 위 갈 곳 글(약 100px)과 겹치지 않게 비켜 둔다(칸 안쪽 여백 16px + 96px)
const HEAD_GO = 'pr-24'

// 누르는 칸을 놓는 격자(환자 요약·매출 요약, 시안 .sumcells/.scell): 칸 틈 8px, 칸마다 안쪽 여백(올린 바탕이 글에 붙지 않게),
// 둘째 칸부터 칸 틈 가운데 세로 선(둥근 올린 바탕이 선에 닿지 않게). 768px 미만은 세로 선이 없다(지금 칸처럼)
export const LINK_GAP = 'gap-x-2'
export const LINK_CELL = 'px-4 pt-2 pb-3'
export const LINK_LINE = 'before:absolute before:inset-y-2 before:-left-1.25 before:w-px before:bg-st-line max-md:before:hidden'

/** 칸·줄 전체를 덮는 단추(stats-tabs AC-9107.1·9107.3). 놓는 칸·줄은 GO_HOST를 가진다. name = 화면 읽기 이름 */
export function GoCover({ name, go, at = 'cell' }: { name: string; go: CellGo; at?: keyof typeof GO_TOP }) {
  return (
    <button type="button" aria-label={name} onClick={() => go.onGo()} className={COVER}>
      <span aria-hidden="true" className={`${GO_MARK} ${GO_TOP[at]}`}>
        <span className={GO_TEXT}>{go.text}</span>
        <span className="text-body leading-none">›</span>
      </span>
    </button>
  )
}

// 단추 이름 '{칸 이름} {값}{단위}, {갈 곳 글}'. 값 자리는 보이는 그대로다(값 없음 '–' · 확인 불가는 단위 없이 그 글)
const goName = (label: string, value: string | null, unit: string | null, tone: Props['tone'], text: string) =>
  `${label} ${value ?? '–'}${value !== null && unit !== null && tone !== 'na' ? unit : ''}, ${text}`

/** 환자 증감(Delta) → 증감 줄. 견줄 수 없으면 "비교할 자료가 없어요"다. 글은 formatDelta 규칙 그대로다 */
export function deltaLine(delta: Delta, unit: DeltaUnit, lead?: string): SummaryLine {
  const view = formatDelta(delta, unit)
  const line: SummaryLine = { dir: view.dir, text: delta.kind === 'unavailable' ? NO_COMPARE : view.text, tail: view.srText }
  return lead === undefined ? line : { ...line, lead }
}

function Line({ line, neutral }: { line: SummaryLine; neutral: boolean }) {
  const arrow = line.dir === 'up' || line.dir === 'down' ? ARROW[line.dir] : null
  const tone = neutral && arrow !== null ? 'text-st-ink-2' : DIR_TONE[line.dir]
  return (
    <p className={`mt-1 text-small font-semibold tabular-nums ${tone}`}>
      {line.lead && (
        <>
          <span className="font-normal text-st-muted">{line.lead}</span>{' '}
        </>
      )}
      {arrow && (
        <span aria-hidden="true" className="text-caption">
          {arrow}{' '}
        </span>
      )}
      {line.text}
      {line.tail && <span className="font-normal text-st-muted"> {line.tail}</span>}
    </p>
  )
}

export function SummaryCell({ label, hint = null, tag = false, partial = false, value, unit = null, size = 'base', tone = 'ink', lines = [], neutral = false, notes = [], className = '', go }: Props) {
  const color = tone === 'warn' ? 'text-st-warn-ink' : value === null ? 'text-st-muted' : 'text-st-ink'
  return (
    <div className={go ? `min-w-0 ${GO_HOST} ${className}` : `min-w-0 ${className}`}>
      <p className={go ? `${HEAD} ${HEAD_GO}` : HEAD}>
        <span className="font-semibold text-st-ink-2 max-md:block">{label}</span>
        {tag && <span className={TAG}>참고 포함</span>}
        {hint && <span className="text-st-muted max-md:block">{hint}</span>}
        {partial && <PartialChip className="" />}
      </p>
      {tone === 'na' ? (
        <p className="mt-1">
          <span className="text-st-22 leading-normal font-semibold text-st-warn-ink">{value}</span>
        </p>
      ) : (
        <p className="mt-1 flex items-baseline gap-0.5 whitespace-nowrap tabular-nums">
          <span className={`${NUMBER[size]} leading-tight font-semibold ${color}`}>{value ?? '–'}</span>
          {unit !== null && value !== null && <span className="ml-0.5 text-lead font-semibold text-st-ink-2">{unit}</span>}
        </p>
      )}
      {lines.map((line) => (
        <Line key={`${line.lead ?? ''}${line.text}`} line={line} neutral={neutral} />
      ))}
      {notes.map((note) => (
        <p key={note} className={`mt-1 text-small ${tone === 'na' ? 'text-st-ink-2' : 'text-st-muted'}`}>
          {note}
        </p>
      ))}
      {go && <GoCover name={goName(label, value, unit, tone, go.text)} go={go} />}
    </div>
  )
}
