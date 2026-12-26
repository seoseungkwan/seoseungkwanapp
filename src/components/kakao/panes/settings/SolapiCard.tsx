import Link from 'next/link'
import { useRef, useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { linkPc } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoSettings, KakaoTemplate } from '@/types/kakao'
import type { KakaoHelper } from '../../useKakaoHelper'
import type { Solapi } from '../../useSolapi'
import { cardCode, isSender } from './model'
import { Card, HINT, NO_WORD_NOTE, SELECT, TALK_HELPER_NOTE } from './ui'

// 설정 '솔라피 연결'(spec kakao-alimtalk REQ-11308 · REQ-11323, 시안 ?s=ka0|ka 맨 위 칸): 열쇠 → 카톡 채널 → 통과한 문구 세 줄. 된 줄은 초록 표시, 아니면 1 · 2 · 3.
// 열쇠는 이 PC 도우미 창(link)에서만 넣는다 — 여기에는 적는 칸이 없고, 서버에는 도우미가 준 꼬리표(pcTag)만 간다.
// 보내는 PC가 다른 PC면 번호 · [연결 시험] · [열쇠 바꾸기]가 없다. 비트 PC라면 [열쇠 넣기]로 이 PC를 보내는 PC로 바꿀 수 있다(DB kakao_link).
// 채널 · 문구는 useSolapi가 보내는 PC에서 읽어 준다(채널이 하나뿐이면 저절로 고른다). 다른 기기에서는 고른 채널 이름만 보인다

type Done = { code: ErrorCode } | 'ok' | null
type Props = {
  settings: KakaoSettings
  helper: KakaoHelper
  solapi: Solapi
  templates: readonly KakaoTemplate[]
  /** [문구 고르기]가 가는 곳 */
  tmplHref: string
  onSettings(next: KakaoSettings): void
}

export function SolapiCard({ settings, helper, solapi, templates, tmplHref, onSettings }: Props) {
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
      // 바꾼 열쇠의 채널 · 문구를 다시 읽는다(처음 넣은 열쇠면 이 PC가 보내는 PC가 되면서 useSolapi가 읽는다)
      solapi.reload()
      return null
    })
  const ping = () =>
    run('ping', async () => {
      const answer = await helper.ask({ do: 'ping' })
      if (!answer.ok) return { code: cardCode(answer.code) }
      return answer.reply.ok ? 'ok' : { code: cardCode(answer.reply.code) }
    })

  const channelOn =
    solapi.status === 'ready' ? solapi.channels.some(({ id }) => id === settings.channelId) : solapi.status !== 'failed' && settings.channelId !== null
  const words = templates.filter(({ talk }) => talk !== null).length
  const waiting = solapi.status === 'ready' ? solapi.templates.filter(({ state }) => state === 'wait').length : null

  return (
    <Card title="솔라피 연결">
      <p className="text-small text-ink-2">솔라피는 병원 대신 카톡과 문자를 보내 주는 회사예요. 세 가지를 차례로 이으면 이 웹앱에서 카톡이 나가요.</p>
      <ol className="rounded-control border border-line">
        <Step
          number={1}
          name="열쇠"
          on={linked}
          action={
            mine ? (
              <>
                <button type="button" aria-busy={doing === 'ping' || undefined} className={ds.button.secondarySmall} onClick={() => void ping()}>
                  연결 시험
                </button>
                <button type="button" aria-busy={doing === 'link' || undefined} className={ds.button.secondarySmall} onClick={() => void putKey()}>
                  열쇠 바꾸기
                </button>
              </>
            ) : (
              bit &&
              (!linked || link !== null) && (
                <button type="button" aria-busy={doing === 'link' || undefined} className={linked ? ds.button.secondarySmall : ds.button.primarySmall} onClick={() => void putKey()}>
                  열쇠 넣기
                </button>
              )
            )
          }
        >
          {!linked ? (
            '솔라피에서 만든 열쇠 두 개를 이 PC 도우미 창에 넣어요'
          ) : bit && link === null ? (
            '연결됨' // 이 PC 열쇠 상태를 아직 모른다
          ) : (
            <>
              <b className={STRONG}>{mine ? '이 PC' : '다른 PC'}</b>에서 보내요
              {mine && (
                <>
                  {' '}
                  <span className={HINT}>{link?.sender ? <>보내는 번호 {link.sender}</> : '카톡만 보내는 열쇠'}</span>
                </>
              )}
            </>
          )}
        </Step>
        <Step number={2} name="카톡 채널" on={channelOn}>
          <Channel settings={settings} solapi={solapi} />
        </Step>
        <Step
          number={3}
          name="통과한 문구"
          on={words > 0}
          action={
            (words > 0 || channelOn) && (
              <Link href={tmplHref} className={`${ds.button.secondarySmall} no-underline`}>
                문구 고르기
              </Link>
            )
          }
        >
          {words === 0 ? (
            NO_WORD_NOTE
          ) : (
            <>
              <b className={STRONG}>{`${words}개`}</b> 쓰는 중
            </>
          )}
          {waiting !== null && (
            <>
              {' '}
              <span className={HINT}>{`심사 중 ${waiting}개`}</span>
            </>
          )}
        </Step>
      </ol>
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

const STRONG = 'font-semibold text-ink'
const MARK = 'inline-grid size-5.5 shrink-0 place-items-center rounded-full border text-caption font-semibold'

/** 한 줄(시안 .kstep): 표시 · 이름 · 글 · 단추 */
function Step({ number, name, on, action, children }: { number: number; name: string; on: boolean; action?: ReactNode; children: ReactNode }) {
  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-line px-4 py-2 text-small text-ink-2 not-first:border-t">
      {on ? (
        <span role="img" aria-label="됨" className={`${MARK} border-transparent bg-positive-soft text-positive`}>
          <Icon name="check" size={14} />
        </span>
      ) : (
        <span className={`${MARK} border-line bg-canvas text-ink-2`}>{number}</span>
      )}
      <b className={`w-23 whitespace-nowrap ${STRONG}`}>{name}</b>
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </li>
  )
}

/** 카톡 채널 줄의 글(AC-11323.3 · AC-11323.5) */
function Channel({ settings, solapi }: { settings: KakaoSettings; solapi: Solapi }) {
  const { who, status, channels, picking } = solapi
  const again = (
    <button type="button" className={ds.button.secondarySmall} onClick={() => solapi.reload()}>
      다시 찾기
    </button>
  )
  if (who === 'other') {
    if (settings.channelName !== null) return settings.channelName
    return settings.pcTag === null ? '열쇠를 넣으면 솔라피에 이어 둔 채널을 저절로 찾아와요' : '보내는 PC에서 이 화면을 열면 저절로 찾아와요'
  }
  if (who === 'old') {
    return (
      <>
        {settings.channelName !== null && `${settings.channelName} `}
        <span className={HINT}>{TALK_HELPER_NOTE}</span>
      </>
    )
  }
  if (status === 'failed') {
    return (
      <div className="grid justify-items-start gap-2">
        <ErrorCard code={solapi.code ?? 'E-KAKAO-FAILED'} />
        {again}
      </div>
    )
  }
  if (status !== 'ready') return <span role="status">솔라피에서 채널을 찾는 중이에요</span>
  if (channels.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        솔라피에 이어 둔 채널이 없어요
        {again}
      </div>
    )
  }
  // 전에 고른 채널이 목록에 없으면(열쇠를 바꿈) 다시 고르게 한다
  const value = channels.some(({ id }) => id === settings.channelId) ? settings.channelId! : ''
  return (
    <div className="grid gap-2">
      <span className="w-65 not-print:max-md:w-full">
        <select aria-label="카톡 채널" className={SELECT} disabled={picking} value={value} onChange={(event) => void solapi.pick(event.target.value)}>
          {value === '' && <option value="">고르세요</option>}
          {channels.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </span>
      {solapi.pickFailed && <ErrorCard code="E-KAKAO-SAVE" />}
    </div>
  )
}
