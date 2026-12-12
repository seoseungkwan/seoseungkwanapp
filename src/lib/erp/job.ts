import type { ErpCell, ErpList } from '@/types/erp'
import { readFillJob, whereKey, type FillJob, type Where } from './fillJob'
import { oneLine } from './text'

// 목록 → 도우미에 보낼 채울 숫자 쪽지(specs/erp-tab design.md 5-1 · 6절, AC-11415.1). 칸 자리와 집계 숫자만 담는다. 순수 함수

/** fillJob.ts의 병원 이름 길이 · 값 꼴과 같다 */
const MAX_HOSPITAL = 60
const VALUE = /^-?[0-9]{1,15}$/
const NO_HOSPITAL = '우리 병원'

type Slot = { where: Where; values: (string | null)[] }

const valueOf = (cell: ErpCell): string | null => ('value' in cell && VALUE.test(cell.value) ? cell.value : null)

/**
 * ERP 칸 자리마다 하나씩(직접 입력 줄은 자리가 없다). 이미 저장된 설정의 기타 이름이 다른 줄 이름과 같으면 두 줄이 한 자리를 가리킨다:
 * 값이 있는 줄이 하나면 그 줄을 쓰고, 둘 이상이면 어느 쪽이 맞는지 알 수 없으므로 그 자리는 모든 날 비운다(ERP에 적힌 것을 그대로 둔다)
 */
function slotsOf(list: ErpList): Slot[] {
  const slots = new Map<string, Slot[]>()
  for (const line of list.lines) {
    if (line.kind !== 'row' || line.where === null) continue
    const key = whereKey(line.where)
    slots.set(key, [...(slots.get(key) ?? []), { where: line.where, values: line.cells.map(valueOf) }])
  }
  return [...slots.values()].map((same) => {
    const filled = same.filter(({ values }) => values.some((value) => value !== null))
    if (filled.length === 1) return filled[0]
    return { where: same[0].where, values: list.days.map(() => null) }
  })
}

const hasValue = (slots: readonly Slot[], day: number) => slots.some(({ values }) => values[day] !== null)

/** 실제로 채울 날: 진료 0건인 날과 넣을 값이 하나도 없는 날은 뺀다 */
export function fillableDays(list: ErpList): string[] {
  const slots = slotsOf(list)
  return list.days.flatMap(({ date, zero }, i) => (!zero && hasValue(slots, i) ? [date] : []))
}

/**
 * 채울 쪽지. 진료 0건인 날은 zero로 남기고(도우미가 건너뛴다), 넣을 값이 하나도 없는 날은 뺀다 — 아무것도 안 바꾼 채 ERP에서 [저장]을 누르지 않게.
 * 만든 쪽지는 readFillJob으로 다시 본다. 통과하지 못하면(채울 날 없음 · 366일 넘음 등, 화면이 먼저 막는 것) 던진다
 */
export function jobOf(list: ErpList, hospital: string, nowMs: number, id: string): FillJob {
  const slots = slotsOf(list)
  const job = readFillJob({
    v: 1,
    id,
    hospital: oneLine(hospital, MAX_HOSPITAL) || NO_HOSPITAL,
    source: list.source,
    madeAt: nowMs,
    cells: slots.map(({ where }) => where),
    days: list.days.flatMap(({ date, zero }, i) => (zero || hasValue(slots, i) ? [{ date, zero, values: slots.map(({ values }) => values[i]) }] : [])),
  })
  if (job === null) throw new Error('ERP 채울 쪽지를 만들 수 없는 목록입니다')
  return job
}
