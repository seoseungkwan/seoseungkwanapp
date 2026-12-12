import { BOARD_ITEMS } from '@/components/stats/board/registry'
import type { CardSpec } from '../types'
import { SPECS as OPS } from './ops'
import { PATIENT_SPECS } from './patients'
import { PEOPLE_SPECS } from './people'
import { RETENTION_SPECS } from './retention'
import { SPECS as REVENUE } from './revenue'
import { SPECS as RX } from './rx'
import { SPECS as SUMMARY } from './summary'

// 의원 비교 카드 89개(spec compare-all design.md §7). 차례는 통계 탭 목록이 정하고, 탭 · 묶음 · 이름 · [?] 글도 목록에서 읽는다(여기 적지 않음).
// 통계 탭에 카드가 새로 생기면 index.test.ts가 실패한다 — 그 탭 파일에 칸 정의를 하나 더하고 §7 표에 한 줄 적는다

const SPEC_OF = new Map([...SUMMARY, ...REVENUE, ...PATIENT_SPECS, ...RETENTION_SPECS, ...RX, ...PEOPLE_SPECS, ...OPS].map((spec) => [spec.id, spec]))

export const CARD_SPECS: readonly CardSpec[] = BOARD_ITEMS.flatMap((item) => SPEC_OF.get(item.id) ?? [])
