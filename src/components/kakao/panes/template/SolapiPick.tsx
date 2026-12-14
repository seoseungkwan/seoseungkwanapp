import { useId } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { TALK_HELPER } from '@/lib/bridge/versions'
import { solapiHint } from '@/lib/kakao/talk'
import type { KakaoSettings, SolapiTemplate } from '@/types/kakao'
import type { Solapi } from '../../useSolapi'
import { HINT, KEY, SELECT } from '../settings/ui'

// 문구 탭의 `솔라피 문구` 고르기(spec kakao-alimtalk AC-11324.1, 시안 ?s=kat). 통과한 글만 고를 수 있다.
// 솔라피는 보내는 PC에서만 읽는다. 못 읽는 동안에는 잠그고 까닭을 보인다 — 이어 둔 번호가 목록에 없어도 제 줄을 만들어 빈 값으로 바뀌지 않게 한다

const STATE: Record<SolapiTemplate['state'], string> = { ok: '통과', wait: '심사 중', reject: '반려', off: '쓸 수 없음' }
/** 고르는 칸. 잠기면(disabled) 읽기 칸처럼 보인다 */
export const PICK = `${SELECT} disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-2`

type Props = {
  solapi: Solapi
  settings: Pick<KakaoSettings, 'pcTag' | 'channelId'>
  /** 고른(이어 둔) 솔라피 문구 번호 */
  picked: string | null
  /** null = 잇지 않음 */
  onPick(next: SolapiTemplate | null): void
}

export function SolapiPick({ solapi, settings, picked, onPick }: Props) {
  const titleId = useId()
  const { who, status, code, templates, reload } = solapi
  const ready = status === 'ready'
  const reading = status === 'reading'
  const why = whyNot(solapi, settings)

  const pick = (id: string) => {
    if (id === '') return onPick(null)
    const found = templates.find((one) => one.id === id)
    if (found?.state === 'ok') onPick(found)
  }

  return (
    <div className="grid gap-1.5">
      <span className={KEY}>
        <span id={titleId}>솔라피 문구</span> <small className={`${HINT} font-normal`}>솔라피에 올린 글을 저절로 찾아와요</small>
      </span>
      <div className="flex gap-3">
        <select aria-labelledby={titleId} className={PICK} value={picked ?? ''} disabled={!ready} onChange={(event) => pick(event.target.value)}>
          {picked !== null && !templates.some(({ id }) => id === picked) && <option value={picked}>{ready ? '이어 둔 솔라피 문구 — 목록에 없음' : '이어 둔 솔라피 문구'}</option>}
          {templates.map((one) => (
            <option key={one.id} value={one.id} disabled={one.state !== 'ok'}>
              {[`${one.name} — ${STATE[one.state]}`, solapiHint(one, templates)].filter(Boolean).join(' · ')}
            </option>
          ))}
          <option value="">잇지 않음</option>
        </select>
        {who === 'me' && (
          <button type="button" aria-busy={reading || undefined} className={ds.button.secondary} onClick={() => !reading && reload()}>
            다시 찾기
          </button>
        )}
      </div>
      {why !== null && (
        <p role={reading ? 'status' : undefined} className={HINT}>
          {why}
        </p>
      )}
      {status === 'failed' && <ErrorCard code={code ?? 'E-KAKAO-FAILED'} />}
    </div>
  )
}

/** 고를 수 없거나 고를 것이 없는 까닭. 읽기 실패는 오류 카드가 말한다 */
function whyNot({ who, status, channels, templates }: Solapi, { pcTag, channelId }: Props['settings']): string | null {
  if (who === 'old') return `도우미 ${TALK_HELPER} 이상이면 쓸 수 있어요`
  if (who === 'other') return pcTag === null ? '설정에서 솔라피를 연결하면 고를 수 있어요' : '보내는 PC에서 고를 수 있어요'
  if (status === 'reading') return '솔라피 문구를 찾는 중이에요'
  if (status !== 'ready' || templates.length > 0) return null
  if (channels.length === 0) return '솔라피에 이어 둔 채널이 없어요'
  return channels.some(({ id }) => id === channelId) ? '이 채널에 올린 솔라피 문구가 아직 없어요' : '설정에서 카톡 채널을 먼저 골라 주세요'
}
