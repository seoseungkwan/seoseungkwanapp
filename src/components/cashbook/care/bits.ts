import { ds } from '@/components/ui/classes'
import type { CashSay, SaveResult } from '@/types/cashbook'

// 치료별 재료비 화면과 재료 적는 창이 같이 쓰는 모양과 쪽지 글(specs/cashbook design.md §6, 시안 docs/mockups/cashbook).
// 표는 상자 없이 쪽 폭에 맞춰 놓인다. 머리 칸은 시안 B 칠한 머리(field 바탕 · ink-2, ui-mockb AC-17208.1)라 칸마다 좌우 12px을 둔다(ds.table.th · td는 패널 안쪽 24px을 준다)

export const TH = 'h-10 border-b border-line bg-field px-3 text-left font-medium whitespace-nowrap text-ink-2'
export const TH_NUM = 'h-10 border-b border-line bg-field px-3 text-right font-medium whitespace-nowrap text-ink-2'
export const TD = 'h-11 border-b border-line px-3 py-1 text-ink'
export const TD_NUM = `${TD} text-right whitespace-nowrap tabular-nums`
/** 표 안 글자 단추(시안 .tbtn) */
export const TEXT_BUTTON = `inline-flex h-7 cursor-pointer items-center rounded-control px-1 text-small font-medium whitespace-nowrap text-accent underline-offset-3 transition hover:underline disabled:cursor-not-allowed disabled:opacity-40 ${ds.focusRing}`
/** 글 칸(시안 .inp, WonInput과 같은 모양). 높이 · 폭 · 정렬은 놓는 자리가 준다 */
export const FIELD =
  'min-w-0 rounded-control border border-line-strong bg-surface text-body text-ink placeholder:text-muted not-disabled:hover:border-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-40'

/** 재료값은 아는데 받은 돈이 0원인 줄(lib/cashbook/care noPay) */
export const NO_PAY = '처방 금액이 0원이라 비율을 몰라요.'

/** 저장 결과를 쪽지로 */
export function tellSaved(say: CashSay, result: SaveResult) {
  if (result === 'ok') say('저장했어요')
  else say(result === 'blocked' ? '전화번호나 주민번호처럼 보이는 글은 저장하지 않아요' : '저장하지 못했어요. 다시 눌러 주세요', 'bad')
}
