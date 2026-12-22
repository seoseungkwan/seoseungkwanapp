'use client'

import { useEffect, useRef, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import { dueLabel, nextDue } from '@/lib/kakao/when'
import { recallSend } from '@/lib/patients/recallSend'
import { addLate, type KakaoAdded } from '@/lib/storage/kakao'
import type { RecallRow } from '@/types/patients'
import { TalkIcon } from './ExcelButton'
import { addedText, errorText, KakaoSection, type KakaoSetup } from './KakaoPanel'
import { ErrorLine } from './rows/FollowupRows'
import { KakaoPickPreview } from './rows/KakaoPickRows'

// 정기 주사 문자 명단에서 고른 분께 [카톡 보내기] 칸(spec kakao-alimtalk AC-11321.4 · 11321.5, design.md 3-7, 시안 ?s=picksend).
// 서버로 가는 것은 보낼 때 · 차트번호 · 예정일 · 문구 id뿐이다(addLate). 이름은 rows/KakaoPickRows의 미리 보기 제목 · 글에만 그린다.
// 보내기는 명단의 보냄 표시를 적지 않는다: 시험판은 환자에게 안 나가고, 표시는 사람이 [완료]로 한다

type When = 'now' | 'pre' | 'day'

const LINE = 'text-small text-ink-2'
const BOLD = 'font-semibold text-ink'
// 켜 둔 사이 보낼 때 · 자정이 지나면 글이 따라 바뀌게 다시 본다
const CLOCK_MS = 30_000
const RECORDED = '시험으로 기록했어요 · 환자에게는 안 나갔어요'

const resultText = (when: When, added: KakaoAdded) => addedText(added, when === 'now' && added.made > 0 ? RECORDED : undefined)

export function RecallKakao({ rows, kakao }: { /** 명단에서 고른 줄 */ rows: readonly RecallRow[]; kakao: KakaoSetup }) {
  const { settings, templates, clinic, saveBody } = kakao
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), CLOCK_MS)
    return () => clearInterval(timer)
  }, [])
  const [when, setWhen] = useState<When>('now')
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  // 결과는 보낸 그 분들의 것이다: 고른 분이 바뀌면 보이지 않는다
  const [result, setResult] = useState<{ people: string; text: string | null } | null>(null)

  const { late, soon, noPhone, noChart, old, items } = recallSend(rows, todayInKorea(now))
  const people = items.map(({ chart, day }) => `${chart} ${day}`).join()
  const labelOf = (one: When, at: Date) => (one === 'now' ? '지금' : dueLabel(nextDue(one, settings, at).at, at))
  const shown = result?.people === people ? result : null
  const blocked = items.length === 0

  async function send() {
    if (blocked || sending.current) return
    const at = new Date()
    setNow(at)
    // 켜 둔 사이 그 때나 자정이 지났다: 보내지 않고 바뀐 글을 보고 다시 누르게 한다
    if (labelOf(when, at) !== labelOf(when, now) || todayInKorea(at) !== todayInKorea(now)) return
    sending.current = true
    setBusy(true)
    setResult(null)
    let text: string | null = null
    try {
      text = resultText(when, await addLate(when === 'now' ? { when } : { when, day: nextDue(when, settings, at).day }, items))
    } catch {
      // 종류만 있는 오류다. 화면 글은 E-KAKAO-SAVE 하나
    }
    setResult({ people, text })
    sending.current = false
    setBusy(false)
  }

  const preview = (list: typeof late, id: 'late' | 'inj') => {
    const first = list[0]
    if (first === undefined) return null
    const own = templates.find((one) => one.id === id)
    return (
      <KakaoPickPreview
        name={first.name}
        count={list.length}
        day={first.due}
        template={own ?? DEFAULT_TEMPLATES.find((one) => one.id === id)!}
        clinic={clinic}
        saveBody={own && saveBody}
      />
    )
  }

  return (
    <KakaoSection mode={settings.mode}>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_300px_300px] items-start gap-6 max-md:grid-cols-1">
        <div className="grid min-w-0 content-start gap-3.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-small font-semibold text-ink">보낼 때</span>
            <div role="group" aria-label="보낼 때" className={ds.segment.group}>
              {(['now', 'pre', 'day'] as const).map((one) => (
                <button
                  key={one}
                  type="button"
                  aria-pressed={one === when}
                  className={`${ds.segment.button} ${one === when ? ds.segment.on : ds.segment.off}`}
                  onClick={() => {
                    setWhen(one)
                    setResult(null)
                  }}
                >
                  {labelOf(one, now)}
                </button>
              ))}
            </div>
          </div>
          <div className={LINE}>
            {!blocked && (
              <p>
                {late.length > 0 && (
                  <>
                    예정일이 지난 분 <b className={BOLD}>{late.length}명</b>
                  </>
                )}
                {late.length > 0 && soon.length > 0 && ' · '}
                {soon.length > 0 && (
                  <>
                    앞으로 오실 분 <b className={BOLD}>{soon.length}명</b>
                  </>
                )}
              </p>
            )}
            <Left who="휴대폰이 아닌" count={noPhone} />
            <Left who="차트번호가 숫자가 아닌" count={noChart} />
            <Left who="예정일이 2년 넘게 지난" count={old} />
          </div>
          <p className={LINE}>
            <b className={BOLD}>시험 중이라 환자에게는 아무것도 나가지 않아요.</b>
            <br />
            리비짓이나 문자로 보내신 뒤 [완료]를 눌러 주세요.
          </p>
          <div>
            <button type="button" aria-disabled={blocked || undefined} aria-busy={busy || undefined} className={ds.button.primary} onClick={() => void send()}>
              <TalkIcon />
              {when === 'now' ? `${items.length}명 지금 보내기` : `${items.length}명 ${labelOf(when, now)}에 보내기`}
            </button>
          </div>
          {shown &&
            (shown.text === null ? (
              <ErrorLine text={errorText('E-KAKAO-SAVE')} code="E-KAKAO-SAVE" />
            ) : (
              <p role="status" className={LINE}>
                {shown.text}
              </p>
            ))}
        </div>
        {preview(late, 'late')}
        {preview(soon, 'inj')}
      </div>
    </KakaoSection>
  )
}

/** 빠지는 분 한 줄 */
function Left({ who, count }: { who: string; count: number }) {
  return count > 0 ? (
    <p>
      {who} <b className={BOLD}>{count}명</b>은 빠져요
    </p>
  ) : null
}
