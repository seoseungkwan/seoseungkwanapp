import type { BoardNote, ItemId } from '@/types/statsBoard'
import type { UisCaps } from '@/types/uisMerge'

// 합친 의사랑 자료 덮개 표(specs/uis-merge design.md §5-2 · REQ-11110, 시안 docs/mockups/uis-merge notes.md §4 · §12 '카드').
// 카드 모델 묶음(models/index.ts)이 notes.uisCaps가 있을 때 모델 · 흐리게보다 먼저 본다. 표에 있고 조건이 맞으면 그 글, 아니면 null(모델 그대로).
// 의사랑 엑셀에 없는 칸은 늘 '셀 수 없어요'(회색 · 지금 까닭 한 줄 모양), 예약은 '다음 단계', 모자란 엑셀은 노란 글 상자(tone need).
// 받는 HTML도 이 파일을 담으므로 타입 말고는 아무것도 불러오지 않는다

const NA = '의사랑 엑셀로는 셀 수 없어요'
const na = (text: string): BoardNote => ({ title: NA, text })
const TIME = na('접수 시각이 의사랑 엑셀에 없어요.')
const STAY = na('접수·수납 시각이 의사랑 엑셀에 없어요.')
const DX = na('상병(아픈 곳)이 의사랑 엑셀에 없어요.')
const DOSE = na("환자마다 투여량이 의사랑 엑셀에 없어요. 처방량 합은 환자 탭 맨 위 '묶음별 처방량'에서 봐요.")
const RECEIVABLE = na('미수금으로 받은 돈이 의사랑 엑셀에 따로 없어요.')
const NEXT_RSV: BoardNote = { title: '다음 단계에서 보여요', text: '다음 예약은 의사랑 예약 현황 엑셀을 넣는 다음 단계에서 셀 수 있어요.' }

/** never = 늘 그 글 · pay = 환자별 수납이 셀 날을 다 덮지 않으면 · rx = 처방량이 보는 범위를 다 덮지 않으면 */
type Cover = { when: 'never'; note: BoardNote } | { when: 'pay' } | { when: 'rx' }
const never = (note: BoardNote): Cover => ({ when: 'never', note })
const PAY: Cover = { when: 'pay' }
const RX: Cover = { when: 'rx' }

const COVERS: Readonly<Partial<Record<ItemId, Cover>>> = {
  // 셀 수 없음 11개(AC-11110.1)
  c74: never(TIME),
  c25: never(TIME),
  c57: never(TIME),
  c70: never(TIME),
  c75: never(TIME),
  c76: never(TIME),
  c102: never(STAY),
  c48: never(DX),
  c49: never(DX),
  c53d: never(DOSE),
  c11: never(RECEIVABLE),
  // 다음 단계 1개(AC-11110.2)
  c23: never(NEXT_RSV),
  // 환자별 수납이 모자라면 14개(AC-11110.3)
  c92: PAY,
  c14: PAY,
  c7: PAY,
  c13: PAY,
  c6: PAY,
  c80: PAY,
  c81: PAY,
  c82: PAY,
  c84: PAY,
  c56: PAY,
  c59: PAY,
  c50: PAY,
  c60: PAY,
  c98: PAY,
  // 처방량이 모자라면 4개(AC-11110.4)
  c4: RX,
  c9: RX,
  c16: RX,
  cRX: RX,
}

// 처방 금액 글: {달} = 처방량이 비는 달 `{M}월`을 `·`로. 달을 모르면(빈 날이 셀 날 밖뿐) 달 문장 없이 앞 문장만
function rxNote(caps: UisCaps): BoardNote {
  const lead = '처방마다 금액은 기간별처방통계에만 있어요.'
  const text = caps.rxMonths.length === 0 ? lead : `${lead} ${caps.rxMonths.join('·')} 치가 없어요.`
  return { tone: 'need', title: '처방량 엑셀을 넣으면 보여요', text }
}

/** 합친 의사랑 자료에서 이 카드를 덮을 글(design.md §5-2 표). null이면 덮지 않는다(모델 그대로) */
export function uisCover(id: ItemId, caps: UisCaps): BoardNote | null {
  const cover = COVERS[id]
  if (cover === undefined) return null
  if (cover.when === 'never') return cover.note
  if (cover.when === 'pay') return caps.pay ? null : { tone: 'need', title: '환자별 수납 엑셀을 넣으면 보여요', text: caps.payNote }
  return caps.rxAmount ? null : rxNote(caps)
}
