import type { CustomMap } from './index'

// 운영·예약 탭 특수 부품(spec stats-board design.md §1 Viz 'custom'): 열쇠 → 부품. 운영·예약 12개는 모두 공통 그림
// (heat · bars · lines · donut · spark · table)으로 그려 특수 부품이 없다(custom/ops.test.tsx가 모델이 custom을 내지 않음을 본다)
export const CUSTOM: CustomMap = {}
