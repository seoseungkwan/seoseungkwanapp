import { openUisDoor, type UisDoor, type UisDoorState } from '@/lib/bridge/uisDoor'
import { todayInKorea } from '@/lib/analytics/dates'
import { noteQuietUis } from '@/lib/storage/helperSeen'
import { uisKeyClient, type UisKeyClient } from '@/lib/storage/uisKeyClient'
import type { UisPullEnd } from '@/types/uisPull'
import { createUisPullClient } from '@/workers/uisPullClient'
import { missesOf, nowHm } from '../pick'
import { publishUis } from '../publish'
import { keyPublishDeps, readPullCodes } from '../pullInputs'
import { quietMonths, quietSpan } from './plan'

// 의사랑 조용한 쪽이 하는 일(spec uis-helper AC-18118.2, design.md 8-1절). 도우미가 창 없는 전용 브라우저로 /uis-pull을 열면 한 번 돈다:
// 도우미에서 올리기 열쇠 받기 → 그 열쇠의 설정과 병원 짝 값 → 짝짓기 → 도우미 판 적기(uis-helper-status AC-20504.3) → 지난 31일부터 오늘까지 불러오기 → 이번 달 · 지난달 합계 올리기 → 끝 알리기.
// 열쇠가 없거나 병원이 다르거나 도중에 끊기면 묻지 않고 끝난다. 열쇠는 이 함수의 메모리에만 있다. 화면 · 주소 · 저장소 · console에 쓰지 않는다

const WAITING: ReadonlySet<UisDoorState> = new Set(['connecting', 'asking'])

/** 이어질 때까지. 못 이어지면 거짓 */
function readyOf(door: UisDoor): Promise<boolean> {
  return new Promise((resolve) => {
    const see = (state: UisDoorState) => {
      if (!WAITING.has(state)) resolve(state === 'ready')
    }
    door.onState(see)
    see(door.state())
  })
}

/** 한 번 돈다. 무엇이 실패해도 던지지 않는다(다음 때에 도우미가 다시 연다) */
export async function runQuietPull(): Promise<void> {
  let client: UisKeyClient | null = null
  // 전용 프로필은 크롬 허용이 '아직 안 물음'이다. 도우미가 그 검사를 끄고 켜므로 묻는 창 없이 붙는다
  const door = openUisDoor({
    clinic: async (key) => {
      client = uisKeyClient(key)
      return (await client.settings()).pair
    },
    direct: 'prompt',
    allowPrompt: true,
  })
  let heard: (result: UisPullEnd | null) => void = () => {}
  const pull = createUisPullClient({
    onMessage: (message) => {
      if (message.type === 'end') heard(message.result)
    },
    onLost: () => heard(null),
  })
  let noting: Promise<void> | undefined
  try {
    if (!(await readyOf(door)) || client === null) return
    const mine: UisKeyClient = client
    // 판 적기는 곁일이라 답을 기다리지 않고 불러온다. 불러오기가 도중에 끊겨도 남도록 먼저 시작한다
    const version = door.version()
    if (version !== null) noting = noteQuietUis(mine, version)
    const codes = await readPullCodes({ client: mine, stockCodes: (await mine.settings()).stockCodes })
    const today = todayInKorea()
    const span = quietSpan(today)
    const ended = new Promise<UisPullEnd | null>((resolve) => {
      heard = resolve
      // 도우미가 끊으면(사람이 옴 · 새 판) 다시 붙기를 기다리지 않는다
      door.onState((state) => {
        if (state !== 'ready') resolve(null)
      })
    })
    if (door.state() !== 'ready') return
    door.attach(pull.worker())
    pull.start({ type: 'pull', span, again: false, today, nowHm: nowHm(), codes, quiet: true })
    const result = await ended
    if (result === null) return
    let ok = result.end === 'done'
    if (ok || result.days.length > 0) {
      const { failed } = await publishUis(
        { span, today, nowHm: nowHm(), months: quietMonths(span), misses: missesOf(result.gaps), parts: ['days', 'quick'] },
        keyPublishDeps(mine, (worker) => {
          door.attach(worker)
          return true
        }),
      )
      ok &&= failed.length === 0
    }
    await door.call('uis.quiet.done', { ok })
  } catch {
    // 조용히 둔다
  } finally {
    pull.close()
    door.close()
    // 이 함수가 끝나면 창이 닫힌다. 아직 가는 중인 판 적기가 끊기지 않게 기다린다(던지지 않고 정한 시간까지만)
    await noting
  }
}
