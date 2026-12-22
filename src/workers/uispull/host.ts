import type { UisPullAsk, UisPullMessage } from '@/types/uisPull'
import { createDoor, type Door, type DoorPort } from './door'
import { orNull, runPull } from './run'
import type { PullControl } from './session'
import { loadIndex } from './store'

// 불러오기 Worker의 몸(specs/uis-helper TASK-6) [환자 자료 구역]. Worker 껍데기는 uispull.worker.ts, 시험은 이 파일을 바로 부른다.
// 화면으로 나가는 말은 UisPullMessage(날짜 · 숫자 · 번호 · 처방 이름)뿐이다

export type UisPullRequest = UisPullAsk | { type: 'stop' } | { type: 'index' }

const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'
const loadOwn = (door: Door) => orNull(() => loadIndex(door)).catch(() => null)
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function createPullHost(post: (message: UisPullMessage) => void, { wait = sleep }: { wait?: (ms: number) => Promise<void> } = {}) {
  let door: Door | null = null
  let running: { control: PullControl; finished: Promise<void> } | null = null

  function fail(ask: UisPullAsk) {
    post({ type: 'end', result: { end: 'failed', code: DISCONNECTED, days: [], files: 0, left: ask.span, gaps: { rx: [], sheets: [] }, rsv: false } })
  }

  return {
    /** 통로가 준 포트(lib/bridge/uisClient attach) */
    port(port: DoorPort) {
      door = createDoor(port)
    },

    /** 화면의 말. 'pull'은 끝 말을 보낸 뒤 끝난다. 도는 중에 또 온 'pull'은 도는 것을 기다린다(겹쳐 받지 않음) */
    async request(message: UisPullRequest): Promise<void> {
      switch (message.type) {
        case 'pull': {
          if (running !== null) return running.finished
          if (door === null) return fail(message)
          const control: PullControl = { stopped: false, pull: null }
          const finished = runPull(message, { door, post, wait, control }).finally(() => {
            running = null
          })
          running = { control, finished }
          return finished
        }
        case 'stop': {
          if (running === null) return
          const { control } = running
          control.stopped = true
          // 도는 부탁을 도우미가 바로 버리게 한다. 못 전해도 다음 부탁 앞에서 멈춘다
          if (door !== null && control.pull !== null) await door.ask('uis.pull.stop', { pull: control.pull }).catch(() => {})
          return
        }
        case 'index': {
          // 못 읽으면(끊김 · 깨짐) 빈 목록이다. 불러오기를 누르면 파일을 직접 보고 다시 센다
          const index = door === null ? null : await loadOwn(door)
          post({ type: 'index', index: index ?? { v: 1, at: '', months: {} } })
          return
        }
      }
    },
  }
}
