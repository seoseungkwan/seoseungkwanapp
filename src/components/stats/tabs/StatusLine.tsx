import type { ReactNode } from 'react'

// 상태 한 줄 (stats-tabs REQ-9106, design.md §3, 시안 docs/mockups/stats-tabs/index.html .status·.st-item·IC.ok/part/no).
// 기간 카드 아래 · 탭 줄 위에 칸 `저장된 숫자`(+ 비트 의원이면 `비트 자료`)를 그린다. 칸마다 상태 그림 + 굵은 이름 + 글 + 흐린 뒷글이다.
// 글은 순수 규칙(statsTabs.ts savedItem·bitItem)이 정하고 이 부품은 받은 대로 그리기만 한다(rest는 앞의 ' · '까지 담아 온다, 없으면 '').
// 넓으면 한 줄, 좁으면 칸이 둘째 줄로 내려간다(flex-wrap). 칸이 없으면(읽는 중 · 읽기 실패) 아무것도 그리지 않는다.
// 파일 자료 안내 줄(AC-9106.5)은 화면이 글을 넘기면 칸 줄 아래에 그대로 쓴다

export type StatusLineItem = { tone: 'ok' | 'part' | 'none'; name: string; main: string; rest: string }

// 그림 셋: 시안 IC.ok(초록 ✓) · IC.part(주황 반달) · IC.no(회색 점선 동그라미) 그대로. 공용 Icon에 없는 모양이라 여기 둔다
const SHAPES: Record<StatusLineItem['tone'], ReactNode> = {
  ok: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <path d="m5.4 8.2 1.8 1.8 3.4-3.7" />
    </>
  ),
  part: (
    <>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 1.75v12.5a6.25 6.25 0 0 0 0-12.5z" fill="currentColor" stroke="none" />
    </>
  ),
  none: <circle cx="8" cy="8" r="6.25" strokeDasharray="2.6 2.2" />,
}
const TONE = { ok: 'text-positive', part: 'text-warning', none: 'text-st-muted' } as const

// 보는 의원 확인 필요 경고 카드(stats-snapshot AC-4204.5)도 이 그림(part)을 쓴다
export function ToneIcon({ tone }: { tone: StatusLineItem['tone'] }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`mt-0.5 shrink-0 ${TONE[tone]}`}
    >
      {SHAPES[tone]}
    </svg>
  )
}

export function StatusLine({ items, fileNote }: { items: readonly StatusLineItem[]; fileNote?: string | null }) {
  if (items.length === 0) return null
  return (
    <div className="mt-4 text-small text-st-ink-2">
      <div className="flex flex-wrap gap-x-8 gap-y-1.5">
        {items.map((item) => (
          <p key={item.name} className="flex min-w-0 items-start gap-1.5">
            <ToneIcon tone={item.tone} />
            <span>
              <b className="mr-1.5 font-semibold whitespace-nowrap text-st-ink">{item.name}</b>
              {item.main}
              {item.rest !== '' && <span className="text-st-muted">{item.rest}</span>}
            </span>
          </p>
        ))}
      </div>
      {fileNote && <p className="mt-1.5">{fileNote}</p>}
    </div>
  )
}
