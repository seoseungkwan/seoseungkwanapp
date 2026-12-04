// 신환 따라가기 한 번 채우기 표시(spec treat-cohort REQ-2573 AC-2573.3, design.md §5 '한 번 채우기 표시').
// 이 기능 전에 이미 저장된 최근 3달 장에 신환 따라가기 숫자를 넣으려고, 저절로 올리기가 사용자마다 한 번 세 달 × 묶음을 다시 저장한다.
// 표시는 브라우저 저장소 칸 하나(값 '1', 환자 자료 없음)와 이 쪽 메모리다. 저장소가 막힌 브라우저는 쪽을 새로 연 날마다
// 그날 처음 열기 run에서 한 번 다시 채운다(같은 쪽의 이어 하기는 메모리로 막힌다). 저장소 읽기·쓰기는 어떤 실패도 던지지 않는다

/** 브라우저 저장소 칸 열쇠 앞부분(cohort-repeat AC-2593.1: v3 — 첫날 묶음 신환 칸 셋을 채우려 한 번 더). 칸 = `${COHORT_FILL_KEY}:${사용자 id}`, 값 '1' */
export const COHORT_FILL_KEY = 'ssk-inj-cohort-fill-v3'

type FillStorage = Pick<Storage, 'getItem' | 'setItem'>

/** 이 쪽에서 한 번 채우기를 마친 사용자 id(저장소에 쓰지 못했어도 이 쪽이 열려 있는 동안은 다시 하지 않는다) */
const doneInPage = new Set<string>()

// globalThis.localStorage는 꺼내는 것부터 던질 수 있다(막힌 브라우저) — 그때는 저장소 없음
function pageStorage(): FillStorage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

/** 그 사용자의 한 번 채우기 표시(AC-2573.3). storage 기본 = globalThis.localStorage. 읽기·쓰기 실패는 던지지 않는다 */
export function cohortFillOf(userId: string | null, storage?: FillStorage | null): { due: boolean; done(): void } {
  if (userId === null) return { due: false, done() {} }
  const store = storage === undefined ? pageStorage() : storage
  const key = `${COHORT_FILL_KEY}:${userId}`
  let saved = false
  try {
    saved = store?.getItem(key) === '1'
  } catch {
    // 읽기 실패 = 칸 없음
  }
  return {
    due: !doneInPage.has(userId) && !saved,
    done() {
      doneInPage.add(userId)
      try {
        store?.setItem(key, '1')
      } catch {
        // 쓰기 실패 = 메모리만
      }
    },
  }
}
