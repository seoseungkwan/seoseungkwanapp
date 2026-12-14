'use client'

// 수입지출 화면 (specs/cashbook design.md §6, 시안 docs/mockups/cashbook). 지금은 쪽 머리만 있다 — 달 고르기 · 안쪽 메뉴 · 네 화면은 다음 TASK가 채운다

export function CashbookScreen() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div>
        <h1 className="text-title font-semibold text-ink">수입지출</h1>
        <p className="mt-0.5 text-body text-ink-2">의원에 들어온 돈과 나간 돈, 남은 돈을 달마다 봐요.</p>
      </div>
    </div>
  )
}
