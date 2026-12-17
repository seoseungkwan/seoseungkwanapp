'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { KakaoHelper } from '@/components/kakao/useKakaoHelper'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { addDays, isYmd } from '@/lib/analytics/dates'
import { maskPhone, wantOf, type KakaoWant } from '@/lib/patients/kakaoPick'
import { FARTHEST_DAYS } from '@/lib/patients/kakaoSend'
import type { KakaoPerson } from '@/types/kakao'

// [카톡 보내기] 표 위의 '받는 분 더하기' 칸(spec kakao-add-easy REQ-15401, 시안 docs/mockups/claim-kakao-easy 4번). 칸 하나에 이름 · 차트번호 · 휴대폰 번호 아무거나 친다.
// 여기서는 찾아서 넘기기만 한다(onAdd). 더해도 아무것도 나가지 않고, 이미 있는 분인지는 KakaoSendPanel이 본다.
// 친 글은 이 칸의 메모리와 도우미 물음(ask)에만 있다. 브라우저가 기억하거나 맞춤법 검사로 내보내지 않게 autoComplete · spellCheck를 끈다

/** 치기를 멈추고 이만큼 지나면 이름을 저절로 찾는다 */
const WAIT_MS = 400
/** 도우미가 이름 찾기에 주는 가장 많은 수 */
const FOUND_MAX = 20
const OLD = '이름과 휴대폰 번호로 더하려면 도우미 0.26.0 이상이 필요해요. 차트번호로는 더할 수 있어요.'
const NAME = /^[가-힣a-zA-Z· ]{1,20}$/
const DATE = `h-11 rounded-control border border-line-strong bg-surface px-2 text-small text-ink ${ds.focusRing} disabled:cursor-not-allowed disabled:opacity-40`

/** ok = 다 된 일이라 칸을 비운다. text = 칸 밑에 보일 글 */
export type AddAnswer = { ok: boolean; text: string }

export function KakaoAddBox({
  ask,
  direct,
  today,
  pickDay,
  locked,
  onAdd,
}: {
  ask: KakaoHelper['ask']
  /** 도우미가 이름 찾기 · 번호로 보내기를 안다(0.26.0 이상) */
  direct: boolean
  today: string
  /** 저마다 날이 다른 명단(정기 주사): 더할 분의 날을 여기서 고른다 */
  pickDay: boolean
  locked: boolean
  /** digits = 직접 적은 번호(이때 person.chart는 도우미가 만든 식별값) */
  onAdd(person: KakaoPerson, day: string | null, digits?: string): AddAnswer
}) {
  const boxId = useId()
  const box = useRef<HTMLInputElement>(null)
  const nameBox = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  const [people, setPeople] = useState<readonly KakaoPerson[]>([])
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [picked, setPicked] = useState(today)
  const [dayText, setDayText] = useState<string | null>(null)
  // 켜 둔 사이 자정이 지나면 오늘로 따라간다
  const ownDay = picked < today ? today : picked
  const lastDay = addDays(today, FARTHEST_DAYS)
  const want = wantOf(text)
  const typed = want.kind === 'phone' && direct

  // 물음마다 새 번호. 글 · 이름을 고치거나 새로 찾으면 앞 번호의 늦은 답은 버린다
  const turn = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // 답을 기다리는 사이 확인 창이 열리거나 날이 바뀔 수 있어, 답이 온 뒤의 값으로 더한다
  const latest = useRef({ ask, direct, locked, onAdd, day: pickDay ? ownDay : null })
  useEffect(() => {
    latest.current = { ask, direct, locked, onAdd, day: pickDay ? ownDay : null }
  })
  const drop = () => {
    turn.current += 1
    clearTimeout(timer.current)
  }
  useEffect(() => drop, [])

  function write(next: string) {
    drop()
    setText(next)
    setPeople([])
    setMessage('')
    setPending(false)
    const wanted = wantOf(next)
    if (wanted.kind === 'name') timer.current = setTimeout(() => void find(wanted), WAIT_MS)
  }

  async function find(wanted: Extract<KakaoWant, { kind: 'chart' | 'name' }>) {
    drop()
    const mine = turn.current
    const { ask, direct, locked } = latest.current
    if (locked) return
    if (wanted.kind === 'name' && !direct) return setMessage(OLD)
    setPending(true)
    const answer = wanted.kind === 'chart' ? await ask({ do: 'people', charts: [wanted.chart], appts: [] }) : await ask({ do: 'lookup', q: wanted.name })
    if (turn.current !== mine) return
    setPending(false)
    // 비트에 없는 차트번호는 이름이 빈 줄로 온다
    const found = answer.ok ? answer.reply.people.filter((one) => one.name.trim() !== '') : []
    setPeople(found)
    if (!answer.ok) setMessage(`비트에서 찾지 못했어요. 도우미 연결을 확인해 주세요. 오류 번호 ${answer.code}`)
    else if (found.length === 0) setMessage('비트에서 그런 분을 찾지 못했어요.')
    else setMessage(found.length >= FOUND_MAX ? `${FOUND_MAX}명까지만 보여요. 이름을 더 적어 주세요.` : '')
  }

  async function addPhone(digits: string) {
    if (!direct) return setMessage(OLD)
    const own = name.trim()
    if (!NAME.test(own)) {
      setMessage('받는 분 이름을 적어 주세요. 한글 · 영문 20자까지예요.')
      nameBox.current?.focus()
      return
    }
    drop()
    const mine = turn.current
    setPending(true)
    const answer = await ask({ do: 'token', phone: digits })
    if (turn.current !== mine) return
    setPending(false)
    if (!answer.ok) return setMessage(`번호를 확인하지 못했어요. 보내는 PC의 도우미를 확인해 주세요. 오류 번호 ${answer.code}`)
    add({ name: own, chart: `n:@${answer.reply.token}`, kind: 'm', mask: maskPhone(digits) }, digits)
  }

  function add(person: KakaoPerson, digits?: string) {
    const { locked, onAdd, day } = latest.current
    if (locked) return
    const { ok, text: told } = onAdd(person, day, digits)
    if (ok) {
      write('')
      setName('')
      box.current?.focus()
    }
    setMessage(told)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (locked || (pending && typed)) return
    if (want.kind === 'none') return setMessage(want.why)
    void (want.kind === 'phone' ? addPhone(want.digits) : find(want))
  }

  return (
    <form autoComplete="off" className="mb-3 text-small text-ink" onSubmit={submit}>
      <fieldset disabled={locked} className="grid min-w-0 gap-1.5">
        <div className="flex items-center gap-2">
          <label htmlFor={boxId} className="shrink-0 font-semibold">
            받는 분 더하기
          </label>
          <span className="min-w-0 flex-1">
            <input ref={box} id={boxId} type="text" className={look.input} placeholder="이름 · 차트번호 · 휴대폰 번호" autoComplete="off" spellCheck={false} maxLength={20} value={text} onChange={(event) => write(event.target.value)} />
          </span>
          {typed && (
            <span className="w-40 shrink-0">
              <input
                ref={nameBox}
                type="text"
                aria-label="받는 분 이름"
                className={look.input}
                placeholder="받는 분 이름"
                autoComplete="off"
                spellCheck={false}
                maxLength={20}
                value={name}
                onChange={(event) => {
                  drop()
                  setPending(false)
                  setName(event.target.value)
                }}
              />
            </span>
          )}
          {pickDay && (
            <>
              <span aria-hidden="true" className="shrink-0 text-ink-2">
                예정일
              </span>
              <input
                type="date"
                aria-label="더할 분의 예정일"
                className={DATE}
                min={today}
                max={lastDay}
                value={dayText ?? ownDay}
                onChange={(event) => {
                  // 지난 날과, 크롬이 연도를 치는 동안 내는 0002-… 값은 쓰지 않는다
                  const next = event.target.value
                  setDayText(next)
                  if (isYmd(next) && next >= today && next <= lastDay) setPicked(next)
                }}
                onBlur={() => setDayText(null)}
              />
            </>
          )}
          <button type="submit" aria-busy={pending || undefined} className={look.button}>
            {typed ? '더하기' : '찾기'}
          </button>
        </div>
        <p role="status" aria-label="더하기 알림" className="text-ink-2 empty:hidden">
          {message}
        </p>
        {people.length > 0 && (
          <ul className="max-h-60 overflow-y-auto rounded-control border border-line-strong bg-surface shadow-float">
            {people.map((person) => {
              const { chart, name: own, mask, kind } = person
              const last = kind === 'm' ? '더하기' : '휴대폰 없음'
              return (
                <li key={chart} className="border-b border-line last:border-b-0">
                  <button
                    type="button"
                    aria-label={`${own} 차트 ${chart} ${mask || '번호 없음'} ${last}`}
                    disabled={kind !== 'm'}
                    className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left not-disabled:hover:bg-accent-soft disabled:cursor-not-allowed disabled:text-muted ${ds.focusRing}`}
                    onClick={() => add(person)}
                  >
                    <b className="font-semibold">{own}</b>
                    <span className="text-caption text-muted">
                      차트 {chart} · {mask || '번호 없음'}
                    </span>
                    <span className={`ml-auto font-medium ${kind === 'm' ? 'text-accent' : ''}`}>{last}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </fieldset>
    </form>
  )
}
