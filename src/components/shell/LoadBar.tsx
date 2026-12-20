import type { CSSProperties } from 'react'

// 맨 위 3px 띠 (ui-90 AC-405.3 → 빛결 나이트 ui-glow AC-17107.4 → 시안 B ui-mockb REQ-17202 AC-17202.6, 시안 docs/mockups/ui-glow/b #progress).
// 그리는 자리는 지금처럼 TabBar이고(누른 탭 상태가 거기 있다) 탭 줄 nav 바로 뒤 형제다 — 첫 진입(data-enter)에 nav가 옆에서 들어오며 옮겨져도(transform)
// 이 띠의 fixed 기준이 nav가 되지 않는다. 창 맨 위(fixed inset-x-0 top-0)에 3px로 늘 보이고, 꾸밈이라 읽지 않는다(aria-hidden). 누름을 가로채지 않는다.
// 바탕 칸(raised — 시안 #progress 바탕 색) 안 채움(data-progress)의 폭 = --to(0~1) — (지금 탭 차례 + 1) / 칸 수(TabBar가 셈한다).
// 채움 색(강조색 → 꼬리색 그라데이션) · 빛 · 처음 0에서 차오름(690ms) · --to가 바뀌면 폭이 따라감(530ms)은 globals.css [data-progress]가 움직임을 켠 기기에서만 준다.
// 탭을 누른 뒤 경로가 아직 그대로인 동안(loading)은 data-loading — 끝에 흰 빛 꼬리가 지나간다(지금 불러오기 줄의 뜻 그대로).
// 바탕 칸은 처음 나타날 때 흐림에서 700ms 감속으로 보인다(starting:opacity-0). 이 파일의 duration-700·ease-out 두 클래스만 규칙 시험의 예외다(ui/classes.test.ts)
const TRACK = 'pointer-events-none fixed inset-x-0 top-0 z-50 h-0.75 bg-raised transition duration-700 ease-out starting:opacity-0 print:hidden'
const FILL = 'block h-full'

export function LoadBar({ fill, loading }: { fill: number; loading: boolean }) {
  return (
    <span aria-hidden="true" className={TRACK}>
      <span data-progress="" data-loading={loading ? '' : undefined} style={{ '--to': String(fill) } as CSSProperties} className={FILL} />
    </span>
  )
}
