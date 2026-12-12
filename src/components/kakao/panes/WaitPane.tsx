'use client'

import Link from 'next/link'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { isErrorCode } from '@/lib/errors'
import { fillTemplate, templateValues } from '@/lib/kakao/template'
import { maskName, waitGroups, waitTiles, whoView, type KakaoTile } from '@/lib/kakao/view'
import { resume, skip } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoMsg, KakaoSettings, KakaoTemplate } from '@/types/kakao'
import { WaitRows } from '../rows/WaitRows'
import { TalkBubble } from '../TalkBubble'
import type { KakaoHelper } from '../useKakaoHelper'

// 안 탭 '보낼 카톡'(spec kakao-alimtalk REQ-11302 · AC-11303.2 · AC-11303.3, 시안 ?s=wait|pcoff|limit). 제목 · 안 탭 · 시험 중 띠는 KakaoScreen이 그린다.
// 환자 줄은 ../rows/WaitRows(울타리 안)가 그리고, 저장(보내지 않기 · 이어서 보내기)은 여기서 lib/storage/kakao를 부른 뒤 다시 읽는다.
// 신환 번호는 이 PC 도우미(keep)에만 간다 — 서버 · 상태 · 주소에 두지 않는다. 넣을 수 있는 곳은 보내는 PC뿐이다(design.md 9절 7)
export type WaitPaneProps = {
  desk: boolean
  settings: KakaoSettings
  templates: KakaoTemplate[]
  /** 대기 · 보내는 중 · 보내지 않기 줄. lib/kakao/view의 waitGroups · waitTiles에 그대로 넘긴다 */
  due: KakaoMsg[]
  /** 오늘 기록한 수 */
  done: number
  /** '평소에는 하루 {n}건쯤이에요'의 수. 오늘 한도로 멈췄을 때만 있다 */
  usual: number | null
  now: Date
  /** 미리 보기 {병원명} · {병원전화}. 병원 정보에 전화가 없으면 tel은 null */
  clinic: { name: string; tel: string | null }
  /** 휴대폰 칸은 helper.phones, [번호 넣기]는 helper.ask({do:'keep'}). due의 가린 번호 찾기(look)는 KakaoScreen이 이미 부른다 */
  helper: KakaoHelper
  /** 저장한 뒤 다시 읽는다(실패해도 던지지 않음) */
  refresh(): Promise<void>
  /** [오늘 목록 보기]가 가는 곳 — 보낸 기록을 오늘로 연다 */
  todayLogHref: string
}

const EMPTY = '보낼 카톡이 없어요. 예약 탭에 예약을 넣으면 여기에 생겨요.'
const FIRST_ROWS = 4
const HOUR_MS = 3_600_000
const MORE = `${ds.textButton.replace('text-body', 'text-small')} mt-2 justify-self-start px-5`

export function WaitPane({ settings, templates, due, done, usual, now, clinic, helper, refresh, todayLogHref }: WaitPaneProps) {
  const { phones, link, ask } = helper
  const today = todayInKorea(now)
  const groups = useMemo(() => waitGroups(due, phones, now), [due, phones, now])
  const tiles = useMemo(() => waitTiles({ msgs: due, phones, done, settings, now }), [due, phones, done, settings, now])
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const { busy, failed, setFailed, run } = useRowSave()

  const rows = groups.flatMap((group) => group.rows)
  const picked = rows.find(({ id }) => id === pickedId) ?? rows[0]
  const canKeep = settings.pcTag !== null && link?.pcTag === settings.pcTag

  const onSkip = (id: string, on: boolean) =>
    void run(id, async () => {
      await skip(id, on)
      await refresh()
    })
  // 적은 번호는 도우미에만 준다. 되면 그 예약의 가린 번호는 useKakaoHelper가 다시 찾는다
  const onKeep = async ({ id, apptId }: KakaoMsg, phone: string) => {
    if (apptId === null) return false
    const answer = await ask({ do: 'keep', appt: apptId, phone })
    const kept = answer.ok && answer.reply.ok
    setFailed(kept ? null : { id, code: !answer.ok && isErrorCode(answer.code) ? answer.code : 'E-KAKAO-SAVE' })
    return kept
  }

  return (
    <section aria-label="보낼 카톡" className="grid gap-4">
      <PcOff settings={settings} now={now} />
      {settings.pausedDay === today && settings.resumedDay !== today && <Paused limit={settings.dayLimit} usual={usual} todayLogHref={todayLogHref} refresh={refresh} />}
      <div className="grid grid-cols-4 gap-3">
        {tiles.map((tile) => (
          <Tile key={tile.sub} tile={tile} />
        ))}
      </div>
      {picked === undefined ? (
        <p className="text-body text-muted">{EMPTY}</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_18.75rem] items-start gap-6">
          <div className="grid min-w-0 gap-6">
            {groups.map(({ key, title, note, rows: all }) => {
              const shown = opened.has(key) ? all : all.slice(0, FIRST_ROWS)
              return (
                <div key={key} className="grid min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pb-1">
                    <h2 className="text-subtitle font-semibold text-ink">{title}</h2>
                    <span className={ds.help}>{note}</span>
                  </div>
                  <WaitRows
                    label={title}
                    rows={shown}
                    phones={phones}
                    today={today}
                    selected={picked.id}
                    canKeep={canKeep}
                    busy={busy}
                    failed={failed}
                    onPick={setPickedId}
                    onSkip={onSkip}
                    onKeep={onKeep}
                  />
                  {shown.length < all.length && (
                    <button type="button" className={MORE} onClick={() => setOpened((before) => new Set(before).add(key))}>
                      나머지 {(all.length - shown.length).toLocaleString('en-US')}건 더 보기
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <Preview msg={picked} helper={helper} templates={templates} clinic={clinic} />
        </div>
      )}
    </section>
  )
}

/** 줄마다 저장: 답을 기다리는 줄은 다시 부르지 않고, 안 되면 E-KAKAO-SAVE를 그 줄에 남긴다 */
function useRowSave() {
  const running = useRef(new Set<string>())
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const [failed, setFailed] = useState<{ id: string; code: ErrorCode } | null>(null)
  const run = async (id: string, work: () => Promise<void>) => {
    if (running.current.has(id)) return
    running.current.add(id)
    setBusy(new Set(running.current))
    setFailed(null)
    try {
      await work()
    } catch {
      setFailed({ id, code: 'E-KAKAO-SAVE' })
    }
    running.current.delete(id)
    setBusy(new Set(running.current))
  }
  return { busy, failed, setFailed, run }
}

/** 요약 한 칸(모양은 리비짓 넣기 네 칸과 같다) */
function Tile({ tile: { label, value, unit, sub, warn } }: { tile: KakaoTile }) {
  return (
    <div data-tile="" className={`rounded-float border px-4 py-3 ${warn ? 'border-warning/30 bg-warning-soft/40' : 'border-line'}`}>
      <p className="text-caption font-medium text-muted">{label}</p>
      <p className="mt-0.5 text-title font-semibold text-ink tabular-nums">
        {value}
        <small className="ml-0.5 text-small font-medium text-muted">{unit}</small>
      </p>
      <p className="mt-0.5 text-caption text-muted">{sub}</p>
    </div>
  )
}

/** 고른 줄의 카톡(AC-11302.4). 이름을 모르는 줄의 {환자명}은 도우미가 보낼 때처럼 ○○다 */
function Preview({ msg, helper, templates, clinic }: { msg: KakaoMsg; helper: KakaoHelper; templates: KakaoTemplate[]; clinic: WaitPaneProps['clinic'] }) {
  const template = templates.find(({ id }) => id === msg.template)
  if (template === undefined) return null
  const { name } = whoView(msg, helper.phones)
  const known = msg.name !== null || (msg.chart !== null && Boolean(helper.phones?.people.get(msg.chart)?.name))
  const { day, start, kinds } = msg
  const parts = fillTemplate(template.body, templateValues({ name: known ? name : maskName(''), hospital: clinic.name, tel: clinic.tel, day, start, kinds }))
  return <TalkBubble title={`${name}님께 갈 카톡`} clinic={clinic.name} parts={parts} />
}

const BOX = 'grid justify-items-start gap-2 rounded-control border px-4 py-3 text-small text-ink-2'

function BoxHead({ tone, children }: { tone: 'text-warning' | 'text-negative'; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-subtitle font-semibold text-ink">
      <Icon name="alert" className={tone} />
      {children}
    </p>
  )
}

/** 보내는 PC가 1시간 넘게 소식이 없음(AC-11303.3). 기록만 남길 때는 PC가 할 일이 없어 보이지 않는다 */
function PcOff({ settings: { mode, seenAt }, now }: { settings: KakaoSettings; now: Date }) {
  const away = seenAt === null ? 0 : now.getTime() - new Date(seenAt).getTime()
  if (mode !== 'me' || away <= HOUR_MS) return null
  return (
    <div className={`${BOX} border-warning/40 bg-warning-soft`}>
      <BoxHead tone="text-warning">{`보내는 PC가 ${Math.floor(away / HOUR_MS)}시간째 연결되지 않았어요`}</BoxHead>
      <p>접수 PC를 켜고 웹앱을 열면 바로 맞춰져요.</p>
    </div>
  )
}

/** 오늘 한도를 넘어 멈춤(AC-11303.2). 확인하면 오늘은 한도 없이 이어진다(원장 · 데스크) */
function Paused({ limit, usual, todayLogHref, refresh }: { limit: number; usual: number | null } & Pick<WaitPaneProps, 'todayLogHref' | 'refresh'>) {
  const { busy, failed, run } = useRowSave()
  const going = () =>
    void run('resume', async () => {
      await resume()
      await refresh()
    })
  return (
    <div className={`${BOX} border-negative/30 bg-negative-soft`}>
      <BoxHead tone="text-negative">{`오늘 ${limit.toLocaleString('en-US')}건을 넘어서 멈췄어요`}</BoxHead>
      <p>{`${usual === null ? '' : `평소에는 하루 ${usual.toLocaleString('en-US')}건쯤이에요. `}예약이 잘못 들어왔는지 먼저 확인해 주세요. 확인 전에는 더 보내지 않아요.`}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Link href={todayLogHref} className={`${ds.button.secondarySmall} no-underline`}>
          오늘 목록 보기
        </Link>
        <button type="button" className={ds.button.primarySmall} aria-busy={busy.size > 0 || undefined} onClick={going}>
          확인했어요, 이어서 보내기
        </button>
      </div>
      {failed && <ErrorCard code={failed.code} />}
    </div>
  )
}
