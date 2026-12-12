import { useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ds } from '@/components/ui/classes'
import { linkPc } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoSettings } from '@/types/kakao'
import type { KakaoHelper } from '../../useKakaoHelper'
import { cardCode, isSender } from './model'
import { Card, HINT } from './ui'

// 설정 '솔라피 연결'(spec kakao-alimtalk REQ-11308, 시안 ?s=set 셋째 칸, design.md 9절 2).
// 열쇠는 이 PC 도우미 창(link)에서만 넣는다 — 여기에는 적는 칸이 없고, 서버에는 도우미가 준 꼬리표(pcTag)만 간다.
// 보내는 PC가 다른 PC면 번호 · [연결 시험] · [열쇠 바꾸기]가 없다. 비트 PC라면 [열쇠 넣기]로 이 PC를 보내는 PC로 바꿀 수 있다(DB kakao_link)

type Done = { code: ErrorCode } | 'ok' | null

export function SolapiCard({ settings, helper, onSettings }: { settings: KakaoSettings; helper: KakaoHelper; onSettings(next: KakaoSettings): void }) {
  const { bit, link } = helper
  const linked = settings.pcTag !== null
  const mine = isSender(settings, helper)
  const [doing, setDoing] = useState<'link' | 'ping' | null>(null)
  const [done, setDone] = useState<Done>(null)
  const busy = useRef(false)
  /** 도우미에는 저장됐는데 서버에 못 적은 꼬리표. 다시 누르면 창 없이 이것만 다시 적는다 */
  const unsaved = useRef<string | null>(null)

  const run = async (what: 'link' | 'ping', work: () => Promise<Done>) => {
    if (busy.current) return
    busy.current = true
    setDoing(what)
    setDone(null)
    setDone(await work())
    setDoing(null)
    busy.current = false
  }
  const putKey = () =>
    run('link', async () => {
      if (unsaved.current === null) {
        // 창에서 사람이 [저장] · [취소]할 때까지 기다린다(도우미가 10분 뒤 닫음)
        const answer = await helper.ask({ do: 'link' })
        if (!answer.ok) return { code: cardCode(answer.code) }
        if (!answer.reply.saved || answer.reply.pcTag === null) return null
        unsaved.current = answer.reply.pcTag
      }
      try {
        onSettings(await linkPc(unsaved.current))
      } catch {
        return { code: 'E-KAKAO-SAVE' }
      }
      unsaved.current = null
      return null
    })
  const ping = () =>
    run('ping', async () => {
      const answer = await helper.ask({ do: 'ping' })
      if (!answer.ok) return { code: cardCode(answer.code) }
      return answer.reply.ok ? 'ok' : { code: cardCode(answer.reply.code) }
    })
  const keyButton = (label: string) => (
    <button type="button" aria-busy={doing === 'link' || undefined} className={ds.button.secondarySmall} onClick={() => void putKey()}>
      {label}
    </button>
  )

  return (
    <Card title="솔라피 연결">
      <p className="text-small text-ink-2">솔라피는 병원 대신 카톡과 문자를 보내 주는 회사예요. 기록만 남길 때는 연결하지 않아도 돼요.</p>
      <div className={`flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 rounded-control border px-4 py-3 text-small text-ink-2 ${linked ? 'border-positive/30 bg-positive-soft' : 'border-line bg-canvas'}`}>
        <span>
          <span aria-hidden="true" className={`mr-1.5 inline-block size-2 rounded-full ${linked ? 'bg-positive' : 'bg-faint'}`} />
          <b className="font-semibold text-ink">{linked ? '연결됨' : '아직 연결하지 않았어요'}</b>
        </span>
        {linked && (!bit || link !== null) && (
          <span>
            보내는 PC <b className="font-semibold text-ink">{mine ? '이 PC' : '다른 PC'}</b>
          </span>
        )}
        {mine && (
          <span>
            보내는 번호 <b className="font-semibold text-ink">{link?.sender}</b>
          </span>
        )}
        <span aria-hidden="true" className="flex-1" />
        {mine ? (
          <>
            <button type="button" aria-busy={doing === 'ping' || undefined} className={ds.button.secondarySmall} onClick={() => void ping()}>
              연결 시험
            </button>
            {keyButton('열쇠 바꾸기')}
          </>
        ) : (
          bit && (!linked || link !== null) && keyButton('열쇠 넣기')
        )}
      </div>
      {!bit && <p className="text-small text-ink-2">비트 PC에서 도우미 0.21.0 이상이면 쓸 수 있어요</p>}
      {doing === 'link' && (
        <p role="status" className="text-small font-medium text-accent-strong">
          비트 PC 화면에 도우미 창을 띄웠어요. 창에서 열쇠를 넣고 [저장]을 눌러 주세요.
        </p>
      )}
      {done === 'ok' && (
        <p role="status" className="text-small font-medium text-positive">
          솔라피와 잘 이어져 있어요
        </p>
      )}
      {done !== null && done !== 'ok' && <ErrorCard code={done.code} />}
      <p className={HINT}>열쇠는 이 PC의 도우미 창에서만 넣고 이 PC에만 있어요. 웹앱 서버에는 올라가지 않아요.</p>
    </Card>
  )
}
