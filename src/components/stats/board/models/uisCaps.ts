import type { BoardItem, BoardNote, ItemId } from '@/types/statsBoard'
import type { UisCaps } from '@/types/uisMerge'

// 합친 의사랑 자료 덮개 표(specs/uis-merge design.md §5-2 · REQ-11110, 시안 docs/mockups/uis-merge notes.md §4 · §12 '카드').
// 카드 모델 묶음(models/index.ts)이 notes.uisCaps가 있을 때 모델 · 흐리게보다 먼저 본다. 표에 있고 조건이 맞으면 그 글, 아니면 null(모델 그대로).
// 의사랑 엑셀에 없는 칸은 늘 '셀 수 없어요'(회색 · 지금 까닭 한 줄 모양), 예약은 '다음 단계', 모자란 엑셀은 노란 글 상자(tone need).
// 자료 불러오기로 받은 총투여량 · 예약 · 90일초진(specs/uis-helper REQ-18119)은 다 있으면 덮지 않고, 모자라면 며칠 치가 더 있어야 하는지 알린다.
// 받는 HTML도 이 파일을 담으므로 타입 말고는 아무것도 불러오지 않는다

const NA = '의사랑 엑셀로는 셀 수 없어요'
const na = (text: string): BoardNote => ({ title: NA, text })
const TIME = na('접수 시각이 의사랑 엑셀에 없어요.')
const STAY = na('접수·수납 시각이 의사랑 엑셀에 없어요.')
const DX = na('상병(아픈 곳)이 의사랑 엑셀에 없어요.')
const DOSE = na("환자마다 투여량이 의사랑 엑셀에 없어요. 처방량 합은 환자 탭 맨 위 '묶음별 처방량'에서 봐요.")
const RECEIVABLE = na('미수금으로 받은 돈이 의사랑 엑셀에 따로 없어요.')
const NEXT_RSV: BoardNote = { title: '다음 단계에서 보여요', text: '다음 예약은 의사랑 예약 현황 엑셀을 넣는 다음 단계에서 셀 수 있어요.' }

const PULL = '[자료 불러오기]로 그 날들을 불러오면 보여요.'
const need = (title: string, text: string): BoardNote => ({ tone: 'need', title, text })
const doseNote = ({ dose, doseGap }: UisCaps): BoardNote | null => {
  if (dose) return null
  return doseGap === undefined ? DOSE : need('총투여량이 더 있어야 보여요', `총투여량이 없는 날이 ${doseGap}일 있어요. ${PULL}`)
}
const dayName = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`
function nextNote({ nextRsv, nextFrom, rsvGap }: UisCaps): BoardNote | null {
  if (nextRsv) return null
  if (nextFrom !== undefined) return need(`${dayName(nextFrom)}에 온 신환부터 셀 수 있어요`, '그 앞에 온 신환은 그때 다음 예약이 있었는지 의사랑에 남아 있지 않아요.')
  return rsvGap === undefined ? NEXT_RSV : need('앞날 예약을 불러오면 보여요', '[자료 불러오기]를 누르면 앞으로 60일 예약을 함께 불러와요.')
}
// 의사랑 예약으로 셀 때만(rsvGap이 있음) 덮는다. 의사랑 예약이 없는 의원은 웹앱 예약 탭으로 센다
const rsvNote = ({ rsvGap = 0 }: UisCaps): BoardNote | null => (rsvGap === 0 ? null : need('예약이 더 있어야 보여요', `의사랑 예약을 모르는 날이 ${rsvGap}일 있어요. ${PULL}`))
const noColumn = (text: string) => ({ rsvGap }: UisCaps): BoardNote | null => (rsvGap === undefined ? null : { title: '의사랑에 없어요', text })
const first90Note = ({ f90Gap = 0 }: UisCaps): BoardNote | null =>
  f90Gap === 0 ? null : need('90일초진은 앞 90일 자료가 있어야 보여요', `${f90Gap}일 치가 더 있어야 해요. ${PULL}`)

/** never = 늘 그 글 · pay = 환자별 수납이 셀 날을 다 덮지 않으면 · rx = 처방량이 보는 범위를 다 덮지 않으면 · note = 모자란 것마다(차례대로 첫 글) */
type Cover = { when: 'never'; note: BoardNote } | { when: 'pay' } | { when: 'rx' } | { when: 'note'; pay?: true; of: (caps: UisCaps) => BoardNote | null }
const never = (note: BoardNote): Cover => ({ when: 'never', note })
const PAY: Cover = { when: 'pay' }
const RX: Cover = { when: 'rx' }
const lacks = (of: (caps: UisCaps) => BoardNote | null, pay?: true): Cover => ({ when: 'note', of, ...(pay === undefined ? {} : { pay }) })

const COVERS: Readonly<Partial<Record<ItemId, Cover>>> = {
  // 셀 수 없음 11개(AC-11110.1). 총투여량(c53d)은 자료 불러오기로 받으면 센다(AC-18119.4)
  c74: never(TIME),
  c25: never(TIME),
  c57: never(TIME),
  c70: never(TIME),
  c75: never(TIME),
  c76: never(TIME),
  c102: never(STAY),
  c48: never(DX),
  c49: never(DX),
  c53d: lacks(doseNote),
  c11: never(RECEIVABLE),
  // 다음 단계 1개(AC-11110.2). 앞날 예약을 불러왔으면 센다(AC-18119.3)
  c23: lacks(nextNote),
  // 의사랑 예약으로 셀 때(AC-18119.2): 모르는 날이 있으면 며칠인지, 종류 · 언제 잡았나는 의사랑에 없음
  c39: lacks(rsvNote),
  c40: lacks(rsvNote),
  c97: lacks(rsvNote),
  c94: lacks(noColumn('의사랑 예약에는 예약 종류와 취소 칸이 없어요.')),
  c96: lacks(noColumn('예약을 언제 잡았는지가 의사랑 예약에 없어요.')),
  // 90일초진은 앞 90일까지 있어야 센다(AC-18119.5)
  c20: lacks(first90Note),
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
  c98: lacks(rsvNote, true),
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
  if ((cover.when === 'pay' || (cover.when === 'note' && cover.pay === true)) && !caps.pay) return { tone: 'need', title: '환자별 수납 엑셀을 넣으면 보여요', text: caps.payNote }
  if (cover.when === 'pay') return null
  if (cover.when === 'note') return cover.of(caps)
  return caps.rxAmount ? null : rxNote(caps)
}

/** 이름을 다 적는 카드 수. 더 많으면 앞 둘과 개수 */
const NAMES_MAX = 3

/** 아직 채울 수 없는 카드 모아 보기(승인 시안 docs/mockups/uis-pull noDataBox): 까닭이 같은 카드끼리 한 줄, count = 실제로 센 수 */
export function uisLacks(items: readonly Pick<BoardItem, 'id' | 'title'>[], caps: UisCaps): { count: number; rows: { names: string; why: string }[] } {
  const byWhy = new Map<string, string[]>()
  for (const { id, title } of items) {
    const cover = uisCover(id, caps)
    if (cover === null) continue
    const why = cover.tone === 'need' ? cover.title : cover.text
    byWhy.set(why, [...(byWhy.get(why) ?? []), title])
  }
  const lines = [...byWhy]
  return {
    count: lines.reduce((sum, [, names]) => sum + names.length, 0),
    rows: lines.map(([why, names]) => ({ names: names.length > NAMES_MAX ? `${names.slice(0, 2).join(' · ')} 등 ${names.length}개` : names.join(' · '), why })),
  }
}
