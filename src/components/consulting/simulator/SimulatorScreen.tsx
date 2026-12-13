'use client'

// 컨설팅 › 경영 시뮬레이터 (specs/consulting). 지금은 자리만 있다 — 자료와 카드는 이 화면의 TASK가 채운다.
// 제목(h1)과 왼쪽 메뉴는 ConsultingFrame이 그린다 → 여기서 또 그리지 않는다

export function SimulatorScreen({ today }: { /** 오늘(한국 날짜 YYYY-MM-DD) */ today: string }) {
  return (
    <p aria-busy="true" data-today={today} className="text-body text-muted">
      불러오는 중이에요
    </p>
  )
}
