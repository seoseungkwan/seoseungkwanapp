import { ds } from '@/components/ui/classes'
import type { StopError } from '@/components/revisit/run/runRevisit'
import { atText, hmText } from '@/lib/revisit/text'
import type { RevisitPlan } from '@/types/revisit'
import { ActButton } from './bits'
import type { Side } from './model'

// 넣기 화면 맨 위 띠(spec revisit-sync AC-9703.1 · AC-9704.1~9704.4 · AC-9704.7 · 9절, 시안 band()).
// 초록 띠 = 연결됨, 빨간 띠 = 열쇠 아직 · 멈춤 오류 · 옛 판. 넣는 PC 칸은 이 PC를 다 물은 뒤에만 그린다

const BAND = 'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control border px-3.5 py-3 text-small text-ink-2'
const OK = `${BAND} border-positive/30 bg-positive-soft`
const BAD = `${BAND} border-negative/30 bg-negative-soft`
const B = 'font-semibold text-ink'
const DOT = 'mr-1.5 inline-block size-2 rounded-full align-[1px]'

/** 띠에 쓰는 멈춤 까닭(9절 — 기록 표 까닭보다 짧다) */
const STOP_SHORT: Record<StopError, string> = {
  'E-REVISIT-KEY': '열쇠를 받지 않음',
  'E-REVISIT-IP': '인터넷 주소가 막힘',
  'E-REVISIT-HOSPITAL': '병원 번호가 맞지 않음',
}

const Spacer = () => <span aria-hidden="true" className="flex-1" />

/** 열쇠 아직(AC-9703.1) */
export function NoKeyBand() {
  return (
    <div data-band className={BAD}>
      <span>
        <span aria-hidden="true" className={`${DOT} bg-negative`} />
        <b className={B}>아직 이어지지 않았어요</b> · 리비짓 열쇠를 넣어야 해요
      </span>
      <Spacer />
      <span className="text-caption text-ink-2">처음 한 번만 해요 · 원장 계정으로 비트 PC에서</span>
    </div>
  )
}

/** 이 PC 도우미 · 확장이 옛 판(AC-9704.4) */
export function OldBand({ helperVersion }: { helperVersion: string | null }) {
  return (
    <div data-band className={BAD}>
      <span>
        <span aria-hidden="true" className={`${DOT} bg-negative`} />
        <b className={B}>안 됨</b> · 도우미 업데이트 필요
      </span>
      <Spacer />
      <span>
        넣는 PC: <b className={B}>이 PC</b> (비트 도우미 {helperVersion ?? '—'})
      </span>
    </div>
  )
}

/** 넣는 PC가 있을 때(AC-9704.1 · 9704.2 · 9704.3 · 9704.7). 멈춤 오류면 단추는 오류 상자에 있다 */
export function StatusBand(props: {
  plan: RevisitPlan
  side: Side | null
  firstRunning: boolean
  actionsOn: boolean
  onPing: () => void
  onLink: () => void
}) {
  const { plan, side } = props
  const stop = plan.stopError
  return (
    <div data-band className={stop ? BAD : OK}>
      <span>
        <span aria-hidden="true" className={`${DOT} ${stop ? 'bg-negative' : 'bg-positive'}`} />
        {stop ? (
          <>
            <b className={B}>안 됨</b>
            {` · ${STOP_SHORT[stop]}${plan.stopAt ? ` · ${hmText(plan.stopAt)}` : ''}`}
          </>
        ) : (
          <>
            <b className={B}>연결됨</b>
            {props.firstRunning ? ' · 처음 1년 넣는 중' : ''}
          </>
        )}
      </span>
      {plan.revisitHospital !== null && (
        <span>
          리비짓 병원 번호 <b className={B}>{plan.revisitHospital}</b>
        </span>
      )}
      {!stop && plan.testedAt && <span>마지막 연결 시험 {atText(plan.testedAt)}</span>}
      <Spacer />
      {side === 'this' && (
        <span>
          넣는 PC: <b className={B}>이 PC</b> · 열쇠는 이 PC에만 있어요
        </span>
      )}
      {side === 'other' && (
        <span>
          넣는 PC: <b className={B}>다른 PC</b>
        </span>
      )}
      {!stop && (
        <>
          <ActButton on={props.actionsOn} onPress={props.onPing} className={ds.button.secondarySmall} label="연결 시험" />
          <ActButton on={props.actionsOn} onPress={props.onLink} className={ds.button.secondarySmall} icon="key" label="열쇠 바꾸기" />
        </>
      )}
    </div>
  )
}
