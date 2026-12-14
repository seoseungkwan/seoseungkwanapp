import { DEMO_CODES } from '../../world'
import type { DemoOrderKind } from '../../types'
import type { RsvKindDef } from '@/types/sunap'

// 수납일지 장부가 쓰는 처방 묶음 둘과 다음 예약 종류(specs/demo TASK-7).
// 묶음 줄 자체(표 stats_rx_groups)는 통계 묶음이 준다 → 그 표에 같은 id · 코드로 있어야 장부가 Block · 물리치료를 센다

const codesOf = (kind: DemoOrderKind) => DEMO_CODES.filter((item) => item.kind === kind).map((item) => item.code)

/** stats_rx_groups 줄 모양 그대로 */
export const BLOCK_GROUP = { id: '11111111-0000-4000-8000-000000000003', name: '신경차단술', codes: codesOf('block'), out_codes: [], cond: [], sort_order: 2 }
export const PT_GROUP = { id: '11111111-0000-4000-8000-000000000005', name: '물리치료', codes: codesOf('physio'), out_codes: [], cond: [], sort_order: 4 }

/** 설정의 다음 예약 종류: 늘 있는 셋 + 이 의원이 더한 둘. 앞에서부터 먼저 맞는 말로 정한다 */
export const RSV_KINDS: RsvKindDef[] = [
  { id: 'inj', label: '주사치료', counts: true, words: ['주사', '블록'] },
  { id: 'visit', label: '진료(경과)', counts: true, words: ['경과', '진료'] },
  { id: 'kmanual', label: '도수치료', counts: true, words: ['도수'] },
  { id: 'keswt01', label: '체외충격파', counts: true, words: ['충격파', 'ESWT'] },
  { id: 'etc', label: '기타', counts: false, words: ['기타'] },
]
