import type { UisPullMessage, UisPullStep } from '@/types/uisPull'

// 진행 세기(specs/uis-helper AC-18109.5): 단계마다 받은 엑셀 / 받을 엑셀(어림)과 모두 합친 수. 숫자뿐이다.
// 받을 수는 받으면서 바로잡힌다(진료한 날 · 처방 수는 받아 봐야 안다). 받은 수는 줄지 않고 받을 수를 넘지 않는다

export type PullStage = Exclude<UisPullStep, 'book' | 'publish'>
type Counts = Record<PullStage, number>

export type Meter = ReturnType<typeof createMeter>

export function createMeter(post: (message: UisPullMessage) => void) {
  const zero = (): Counts => ({ visits: 0, income: 0, rx: 0, rsv: 0 })
  const done = zero()
  /** 지금 달에 남은 것 */
  const left = zero()
  /** 다음 달들 · 예약에 남은 것 */
  let later = zero()
  let step: PullStage = 'visits'
  let files = 0

  const totalOf = (stage: PullStage) => done[stage] + left[stage] + later[stage]
  function tell() {
    const rest = (Object.keys(done) as PullStage[]).reduce((sum, stage) => sum + left[stage] + later[stage], 0)
    post({ type: 'progress', progress: { step, done: done[step], total: totalOf(step), files, filesTotal: files + rest } })
  }

  return {
    files: () => files,
    /** 엑셀 하나가 왔다 */
    file() {
      files += 1
    },
    /** 다음 달로: 이 달 어림과 그 뒤 어림 */
    chunk(now: Counts, rest: Counts) {
      Object.assign(left, now)
      later = { ...rest }
    },
    /** 이 단계에 남은 표 수를 안다 */
    left(stage: PullStage, count: number) {
      left[stage] = count
    },
    /** 이 단계의 표 하나를 마쳤다(됐든 못 받았든) */
    tick(stage: PullStage) {
      step = stage
      done[stage] += 1
      left[stage] = Math.max(0, left[stage] - 1)
      tell()
    },
    /** 이 단계를 시작한다 */
    enter(stage: PullStage) {
      step = stage
      tell()
    },
  }
}
