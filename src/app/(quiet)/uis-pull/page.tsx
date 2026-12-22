import type { Metadata } from 'next'
import { UisQuiet } from '@/components/uispull/quiet/UisQuiet'

// 의사랑 조용한 쪽 (spec uis-helper REQ-18118, ADR-100). 의사랑 도우미가 창 없는 브라우저로 여는 고정 주소 하나이고, 사람이 쓰는 화면이 아니다.
// 로그인 없이 열리지만 아무것도 보여 주지 않고, 도우미가 주는 올리기 열쇠가 없으면 아무 일도 하지 않는다
export const metadata: Metadata = { title: '숫자 올리기', robots: { index: false } }

export default function UisPullPage() {
  return <UisQuiet />
}
