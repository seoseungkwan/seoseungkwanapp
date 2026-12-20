// 불러오기 줄 (ui-90 AC-405.3 → 빛결 나이트 ui-glow AC-17107.4, UI_GUIDE '누른 탭 먼저 + 불러오기 줄' · '움직임 › 불러오기 줄', 시안 docs/mockups/ui-glow/b #progress).
// 그리는 자리는 지금처럼 TabBar 안이고(누른 탭 상태가 거기 있다), 창 맨 위(fixed inset-x-0 top-0)에 3px로 놓인다. 꾸밈이라 읽지 않는다(aria-hidden). 누름을 가로채지 않는다.
// 띠 색(강조색 → 꼬리색 그라데이션)과 빛은 globals.css의 [data-loadbar]가 준다(ADR-093 허용 장식) — 바탕 class는 두지 않는다.
// 위쪽 띠 묶음의 흐림은 그 묶음 자신이 아니라 ::before에 있어(design.md §3) 이 줄의 fixed 기준은 창 그대로다.
// 탭을 누른 뒤 경로가 아직 그대로인 동안(active) 왼쪽에서 80%까지 700ms 동안 감속하며 차오른다(scaleX).
// 0에서 차오르게 TabBar가 누를 때마다 key를 바꿔 새 줄을 그리고, 새 줄은 나타날 때 starting:scale-x-0에서 시작한다.
// 경로가 바뀌면(active false) 기본 transition 150ms에 흐려지며 끝까지 찬다(시안 .ldbar.done, delay 없음 — ui-90 design.md '시안과 다른 점' 3).
// 이 파일의 duration-700·ease-out 두 클래스만 규칙 시험의 예외다(ui/classes.test.ts). 모션 줄이기 기기에서는 전역 규칙으로 움직이지 않는다
const BAR = 'pointer-events-none fixed inset-x-0 top-0 z-50 h-0.75 origin-left transition'
const LOADING = `${BAR} scale-x-80 duration-700 ease-out starting:scale-x-0`
const IDLE = `${BAR} scale-x-100 opacity-0`

export function LoadBar({ active }: { active: boolean }) {
  return <span aria-hidden="true" data-loadbar="" className={active ? LOADING : IDLE} />
}
