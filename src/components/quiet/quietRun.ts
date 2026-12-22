import { runUpload, type RunDeps, type RunEnd, type UploadAccess } from '@/components/autoUpload/runUpload'
import { snapModeOf } from '@/components/autoUpload/snapMode'
import { readBitDays } from '@/components/dashboard/live/readBitDays'
import { saveBitDays } from '@/components/dashboard/live/saveBitDays'
import { todayInKorea } from '@/lib/analytics/dates'
import { QUIET_HELPER } from '@/lib/bridge/versions'
import type { WorkerLike } from '@/lib/bridge/workerSink'
import { openHelper, type HelperLane } from '@/lib/helperLink/connect'
import type { DaySales } from '@/lib/revenue/daySales'
import { noteQuietHelper } from '@/lib/storage/helperSeen'
import { keyClient } from '@/lib/storage/keyClient'
import type { BridgeState } from '@/types/bridge'
import { createStatsWorker } from '@/workers/statsClient'
import { claimKey } from './claimKey'
import { keyAccess } from './keyAccess'

// 조용한 쪽이 하는 일 (specs/quiet-upload REQ-18205, design.md 4절). 도우미가 창 없는 전용 브라우저로 /quiet을 열면 한 번 돈다:
// 도우미에서 올리기 열쇠 받기(없으면 이 비트가 어느 병원인지 알아보고 새로 받기, REQ-18207) → 지금 저절로 올리기(runUpload)를 열쇠 길로 → 오늘까지의 날 줄 저장 → 끝(done) 알리기 → (부르는 쪽이 창을 닫음).
// - 사람이 보는 창이 아니라 숨김을 보지 않는다: runUpload에 늘 보이는 page를 준다. 5분 한도로 남으면 한 번만 더 한다
// - 끝은 정말 다 했을 때만 알린다. 알리지 않고 닫으면 도우미가 10분 뒤 다시 연다(AC-18205.8)
// - 통로가 끊기거나 자리를 못 받으면(도우미가 사람에게 비킴) 그 자리에서 멈춤(signal)을 알리고 새로 붙지 않는다. 묻는 것이 없는 동안
//   (Worker 계산 · 서버 저장 중)에도 통로 상태로 안다. runUpload는 오류 번호 없이 잡음만 놓는다(AC-18205.5)
// - 진료 시간에는 오늘 줄만 올리는 쪽(onlyToday, REQ-18208)을 자주 연다: 비트에서 오늘 하루만 읽고 통계 · 통계 매출 · 통째 저장은 하지 않는다
// - 열쇠가 정해지면 인사로 안 도우미 판을 그 병원 줄에 적는다(관리자의 '도우미' 칸, specs/helper-status AC-18402.1)
// 열쇠는 이 함수의 메모리에만 있다. 화면 · 주소 · 저장소 · console에 쓰지 않는다

const KEY_SHAPE = /^[0-9a-f]{64}$/
const LOST: ReadonlySet<BridgeState> = new Set(['disconnected', 'no-helper', 'busy'])
const ALWAYS_VISIBLE: RunDeps['page'] = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
/** 다시 읽어도 같은 결과라 끝까지 한 것으로 본다(진료 중에 같은 무거운 읽기를 되풀이하지 않게) */
const DATA_UNSURE = 'E-BIT-DATA-UNSURE'

/**
 * 조용한 연결 하나. 잃으면 lost를 멈춘다(우리가 닫은 것은 아니다). 전용 프로필은 크롬 허용이 '아직 안 물음'인데 도우미가 그 검사를 끄고
 * 켜므로 묻는 창 없이 붙는다(allowPrompt). 바쁨이면 사람이 쓰는 중이니 다시 붙어 보지 않는다
 */
function quietLane(lost: AbortController, worker?: WorkerLike): HelperLane {
  let closing = false
  const onState = (state: BridgeState) => {
    if (!closing && LOST.has(state)) lost.abort()
  }
  const lane = openHelper({ allowPrompt: true, route: 'direct', retryBusy: false, onState, ...(worker ? { worker } : {}) })
  return {
    hello: async () => {
      const hello = await lane.hello()
      onState(hello.state)
      return hello
    },
    call: lane.call,
    stream: lane.stream,
    close() {
      closing = true
      lane.close()
    },
  }
}

/** 열쇠 자리에 한 번 묻는다. 붙지 못하면 key null. version = 인사로 안 도우미 판 */
async function askKey(lost: AbortController, uploadKey: 'read' | 'done'): Promise<{ key: string | null; version?: string }> {
  const lane = quietLane(lost)
  try {
    const { state, helperVersion } = await lane.hello()
    if (state !== 'ready') return { key: null }
    return { key: (await lane.call('bit.check', { uploadKey })).uploadKey ?? null, version: helperVersion }
  } finally {
    lane.close()
  }
}

/** runUpload는 실패해도 'ended'로 끝난다. 부른 함수의 결과와 마지막 보고를 보고 다 했는지 안다(AC-18205.8) */
function watched(access: UploadAccess) {
  const seen = { failed: false, claimed: null as boolean | null, error: null as string | null }
  const noted =
    <A extends unknown[], R>(work: (...args: A) => Promise<R>, then?: (result: R, ...args: A) => void) =>
    async (...args: A): Promise<R> => {
      try {
        const result = await work(...args)
        then?.(result, ...args)
        return result
      } catch (error) {
        seen.failed = true
        throw error
      }
    }
  const all = Object.fromEntries(Object.entries(access).map(([name, work]) => [name, noted(work as (...args: unknown[]) => Promise<unknown>)])) as UploadAccess
  return {
    seen,
    access: {
      ...all,
      claim: noted(access.claim, (claimed) => void (seen.claimed = claimed)),
      report: noted(access.report, (_, _tab, { error }) => void (seen.error = error)),
    } satisfies UploadAccess,
  }
}

/** 이 PC에 맡긴 열쇠가 없다는 도우미의 답. 사람이 직접 연 쪽에는 빈 글자가 온다 */
const NO_KEY = 'none'

/** 병원을 알아보고 새 열쇠를 받는다. null = 끝내 모르는 병원 */
async function newKey(lost: AbortController, today: string): Promise<string | null> {
  const lane = quietLane(lost)
  try {
    if ((await lane.hello()).state !== 'ready') throw new Error('도우미에 붙지 못함')
    return await claimKey({ lane, today, signal: lost.signal })
  } finally {
    lane.close()
  }
}

/** 한 번 돈다. 무엇이 실패해도 던지지 않는다(끝을 알리지 않아 도우미가 다시 연다) */
export async function runQuiet({ onlyToday = false }: { onlyToday?: boolean } = {}): Promise<void> {
  try {
    const lost = new AbortController()
    const { signal } = lost
    // 도우미가 켠 때가 아니면 빈 글자가 온다(사람이 직접 연 쪽)
    const held = await askKey(lost, 'read')
    let { key } = held
    const today = todayInKorea()
    if (key === NO_KEY && !onlyToday) {
      key = await newKey(lost, today)
      // 모르는 병원은 다시 물어도 같다. 다음 때까지 쉬게 끝을 알린다(처음 한 번 로그인해 열면 풀린다)
      if (key === null && !signal.aborted) await askKey(lost, 'done')
    }
    if (key === null || !KEY_SHAPE.test(key)) return
    const client = keyClient(key)
    // 끝을 알리면 도우미가 창을 닫으므로 적기도 여기서 기다린다(던지지 않는다)
    const [{ access, readGroups }] = await Promise.all([keyAccess(client), held.version ? noteQuietHelper(client, held.version) : undefined])
    const { todayFresh, todayNew } = await client.flags()

    /** 오늘까지의 날 줄 저장. 묶음을 읽지 못하면 저장하지 않는다(묶음 없는 날 줄로 덮지 않게 — 대시보드와 같은 규칙) */
    const saveDays = async (): Promise<boolean> => {
      const { rx } = await readGroups()
      let saving: Promise<boolean> | undefined
      let bitCode: string | null = null
      let onSales: (sales: DaySales | null) => void = () => {}
      const selling = new Promise<DaySales | null>((resolve) => {
        onSales = resolve
      })
      const read = await readBitDays({
        runtime: undefined,
        open: (worker) => quietLane(lost, worker),
        createWorker: createStatsWorker,
        today,
        onlyToday,
        signal,
        groups: rx,
        onDays: (days, institutionCode) => {
          bitCode = institutionCode
          saving = saveBitDays({ today, days, institutionCode, client })
        },
        onSales,
      })
      const saved = (await saving) === true
      if (read.kind === 'days') {
        // 오늘 매출은 날 줄 뒤에 온다(spec dash-money REQ-18702). 곁일이라 못 읽거나 못 저장해도 날 줄의 결과는 그대로다
        const sales = await selling
        const row = read.days.filter(({ day }) => day === today)
        if (saved && sales !== null && row.length > 0) await saveBitDays({ today, days: row, institutionCode: bitCode, client, sales })
      }
      return saved || (read.kind === 'failed' && read.code === DATA_UNSURE)
    }

    if (onlyToday) {
      if ((todayNew || (await saveDays())) && !signal.aborted) await askKey(lost, 'done')
      return
    }

    const upload = async (): Promise<{ end: RunEnd; ok: boolean } | null> => {
      const plan = await access.readPlan()
      if (plan === null) return null
      const { seen, access: noted } = watched(access)
      let opened = false
      let groupsRead = true
      const end = await runUpload({
        access: noted,
        plan,
        readGroups: () =>
          readGroups().catch((error: unknown) => {
            groupsRead = false
            throw error
          }),
        open: () => {
          opened = true
          const worker = createStatsWorker()
          return { worker, bridge: quietLane(lost, worker) }
        },
        lane: { enterBackground: () => () => {} },
        subtle: globalThis.crypto?.subtle,
        now: Date.now,
        today,
        tab: crypto.randomUUID(),
        page: ALWAYS_VISIBLE,
        signal,
        again: true,
        minHelper: QUIET_HELPER,
        snapMode: snapModeOf('quiet'),
      })
      // 잡지 못했거나(다른 PC) 열고도 잡기까지 못 갔으면(비트에 못 붙음) 다 한 것이 아니다. 할 일이 없으면 열지도 잡지도 않는다
      const ok = end === 'ended' && groupsRead && !seen.failed && (seen.claimed ?? !opened) && (seen.error === null || seen.error === DATA_UNSURE)
      return { end, ok }
    }
    let result = await upload()
    if (result?.end === 'more' && !signal.aborted) result = await upload()
    if (result === null || signal.aborted) return

    const daysOk = todayFresh || (await saveDays())
    if (result.ok && daysOk && !signal.aborted) await askKey(lost, 'done')
  } catch {
    // 조용히 둔다
  }
}
