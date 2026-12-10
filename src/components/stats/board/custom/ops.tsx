import type { CustomMap } from './index'
import { StayCard } from './stay'

// 운영·예약 탭 특수 부품(spec stats-board design.md §1 Viz 'custom'): 열쇠 → 부품. 102 환자가 머문 시간(new-stay)만 특수 부품이고
// (코드 띠 · 종류 네 칸 · 1시간 넘게 · 그림 둘, custom/stay.tsx) 나머지는 모두 공통 그림(heat · bars · lines · donut · spark · table)이다
// (custom/ops.test.tsx가 c102 말고는 모델이 custom을 내지 않음을 본다)
export const CUSTOM: CustomMap = {
  c102: (props) => <StayCard {...props} />,
}
