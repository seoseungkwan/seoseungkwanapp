import { runUpload, type RunDeps, type RunEnd, type UploadBridge } from '@/components/autoUpload/runUpload'
import { snapModeOf } from '@/components/autoUpload/snapMode'
import { readBitDays } from '@/components/dashboard/live/readBitDays'
import { saveBitDays } from '@/components/dashboard/live/saveBitDays'
import { todayInKorea } from '@/lib/analytics/dates'
import { openHelper, type HelperLane } from '@/lib/helperLink/connect'
import { keyClient } from '@/lib/storage/keyClient'
import { createStatsWorker } from '@/workers/statsClient'
import { keyAccess } from './keyAccess'

// 조용한 쪽이 하는 일 (specs/quiet-upload REQ-18205, design.md 4절). 도우미가 창 없는 전용 브라우저로 /quiet을 열면 한 번 돈다:
// 도우미에서 올리기 열쇠 받기 → 지금 저절로 올리기(runUpload)를 열쇠 길로 → 오늘까지의 날 줄 저장 → (부르는 쪽이 창을 닫음).
// - 사람이 보는 창이 아니라 숨김을 보지 않는다: runUpload에 늘 보이는 page를 준다. 5분 한도로 남으면 이어 하기로 한 번만 더 한다
// - 전용 프로필은 크롬 허용이 '아직 안 물음'이다. 도우미가 그 검사를 끄고 켜므로 묻는 창 없이 붙는다(allowPrompt)
// - 도우미가 사람에게 비켜 연결을 끊으면(통로 오류) 그 오류를 전하기 전에 멈춤(signal)을 알린다 — runUpload가 오류 번호 없이 잡음만 놓는다.
//   그 뒤로는 새로 붙지 않는다
// 열쇠는 이 함수의 메모리에만 있다. 화면 · 주소 · 저장소 · console에 쓰지 않는다

const KEY_SHAPE = /^[0-9a-f]{64}$/
/** 통로가 끊겼거나 다른 창이 쥐었다는 번호. 비트 읽기 실패 같은 답은 들지 않는다 */
const LOST_CODES = new Set(['E-HELPER-MISSING', 'E-BRIDGE-DISCONNECTED', 'E-BRIDGE-BUSY'])
const ALWAYS_VISIBLE: RunDeps['page'] = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }

const open = (worker?: ReturnType<typeof createStatsWorker>) => openHelper({ allowPrompt: true, route: 'direct', ...(worker ? { worker } : {}) })

/** 도우미가 켠 때가 아니면 빈 글자가 온다(사람이 직접 연 쪽) */
async function readKey(): Promise<string | null> {
  const lane = open()
  try {
    if ((await lane.hello()).state !== 'ready') return null
    const { uploadKey } = await lane.call('bit.check', { uploadKey: 'read' })
    return uploadKey !== undefined && KEY_SHAPE.test(uploadKey) ? uploadKey : null
  } finally {
    lane.close()
  }
}

/** 통로를 감싸 끊김을 먼저 알린다. 답과 오류는 그대로 넘긴다 */
function watched(lane: HelperLane, lost: () => void): UploadBridge {
  const watch = <T,>(work: Promise<T>): Promise<T> =>
    work.catch((error: unknown) => {
      const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
      if (typeof code === 'string' && LOST_CODES.has(code)) lost()
      throw error
    })
  return {
    hello: () =>
      watch(lane.hello()).then((hello) => {
        if (hello.state === 'busy' || hello.state === 'disconnected' || hello.state === 'no-helper') lost()
        return hello
      }),
    call: ((cmd, args) => watch(lane.call(cmd, args))) as UploadBridge['call'],
    stream: ((cmd, args) => watch(lane.stream(cmd, args))) as UploadBridge['stream'],
    close: () => lane.close(),
  }
}

/** 한 번 돈다. 무엇이 실패해도 던지지 않는다(다음 때에 도우미가 다시 연다) */
export async function runQuiet(): Promise<void> {
  try {
    const key = await readKey()
    if (key === null) return
    const client = keyClient(key)
    const { access, readGroups } = await keyAccess(client)
    const { todayFresh } = await client.flags()
    const today = todayInKorea()
    const lost = new AbortController()
    const { signal } = lost

    const upload = async (again: boolean): Promise<RunEnd | null> => {
      const plan = await access.readPlan()
      if (plan === null) return null
      return runUpload({
        access,
        plan,
        readGroups,
        open: () => {
          const worker = createStatsWorker()
          return { worker, bridge: watched(open(worker), () => lost.abort()) }
        },
        lane: { enterBackground: () => () => {} },
        subtle: globalThis.crypto?.subtle,
        now: Date.now,
        today,
        tab: crypto.randomUUID(),
        page: ALWAYS_VISIBLE,
        signal,
        again,
        snapMode: snapModeOf('quiet'),
      })
    }
    let end = await upload(false)
    if (end === 'more' && !signal.aborted) end = await upload(true)
    if (end === null || signal.aborted || todayFresh) return

    // 묶음을 읽지 못하면 저장하지 않는다(묶음 없는 날 줄로 덮지 않게 — 대시보드와 같은 규칙)
    const { rx } = await readGroups()
    let saving: Promise<void> | undefined
    await readBitDays({
      runtime: undefined,
      allowPrompt: true,
      createWorker: createStatsWorker,
      today,
      groups: rx,
      onDays: (days, institutionCode) => {
        saving = saveBitDays({ today, days, institutionCode, client })
      },
    })
    await saving
  } catch {
    // 조용히 둔다
  }
}
