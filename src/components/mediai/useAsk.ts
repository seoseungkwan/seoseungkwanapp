import { useCallback, useEffect, useRef, useState } from 'react'
import { useDemo } from '@/components/demo/useDemo'
import { useHiddenTabs } from '@/components/shell/role'
import { todayInKorea } from '@/lib/analytics/dates'
import { listViewHospitals } from '@/lib/auth/adminView'
import { asksPrice } from '@/lib/mediai/item'
import { readNumbers } from '@/lib/mediai/numbers/read'
import { tellNumbers } from '@/lib/mediai/numbers/tell'
import type { AskHospital } from '@/lib/mediai/numbers/types'
import { isPlainAsk, priceAnswer, priceFallback } from '@/lib/mediai/price'
import { findByWords } from '@/lib/mediai/rank'
import { ask as askQuestion, dropQuestion, listSections, readMine } from '@/lib/storage/mediai'
import { loadNumbers } from '@/lib/storage/mediaiNumbers'
import { privacyProblem } from '@/lib/worklog/notes'
import type { Cite, Section } from '@/types/mediai'
import type { DxBook } from './dx/answer'
import { readDx } from './dx/read'
import { papersOf, type PaperState } from './Paper'
import { greets, readStats } from './stats/read'
import type { StatsAsk } from './stats/types'
import { ASK, DX_FAILED, errorLine, NUMBERS_FAILED } from './texts'

// 묻고 기다리고 보이기(specs/mediai REQ-13005, design.md 7절 useAsk).
// 물으면 1.5초마다 답을 보고, AI 컴퓨터가 꺼졌거나 정한 시간 안에 답이 없으면 질문을 거두고 글자로 찾은 원문을 보인다.
// 새로 묻거나 화면을 떠나면 차례(turn)가 늘어 늦게 온 것은 모두 버리고, 기다리던 질문은 서버에서도 거둔다.
// 병원 숫자를 물은 글은 보내지 않고 여기서 저장된 숫자를 읽어 답한다(specs/mediai-numbers REQ-13404). 통계 89개와 인사도 같다(specs/mediai-stats REQ-13505).
// 처방에 맞는 상병을 물은 글은 SAM점검의 표로 답한다(specs/mediai-dx REQ-13604).
// 질문 · 답 · 원문은 이 화면의 메모리에만 있다

const LOOK_EVERY = 1500
const WAIT_MS = 90_000
/** 물을 때 앞에 기다리는 사람이 있었으면 */
const WAIT_BEHIND_MS = 170_000
/** 보내기 · 원문 받기가 이만큼 멈춰 있으면 실패로 본다 */
const STUCK_MS = 30_000
/** 꺼졌을 때 찾기에 쓰는 원문이 이보다 오래됐으면 다시 받는다 */
const STALE_MS = 5 * 60_000

export type Talk = {
  question: string
  /** 누른 자주 묻는 것의 꼭지 id */
  top: string | null
  step: 'wait' | 'answer' | 'check' | 'none' | 'ask' | 'off' | 'failed'
  /** answer의 답 · none의 글(비면 정해 둔 글) · ask의 되묻는 글 · failed의 까닭 */
  text: string
  ahead: number
  /** 남기기에 쓸 질문 번호(none) */
  id: string | null
  paper: PaperState
  /** 메뉴얼이 아닌 찾은 곳(병원 숫자 · 통계 · 처방별 상병 답) */
  found: string | null
}

/** 화면에서 바로 낸 답 */
type Here = Pick<Talk, 'step' | 'text'> & Partial<Talk>
const NO_NUMBERS: Here = { step: 'failed', text: NUMBERS_FAILED }
const NO_DX: Here = { step: 'failed', text: DX_FAILED }

const LATE = Symbol('late')
/** ms 안에 오지 않으면 LATE. run은 실패하지 않는 약속이다 */
const within = <T>(run: Promise<T>, ms: number) =>
  new Promise<T | typeof LATE>((resolve) => {
    const timer = setTimeout(() => resolve(LATE), ms)
    void run.then((value) => {
      clearTimeout(timer)
      resolve(value)
    })
  })
const rest = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const quietDrop = (id: string) => void dropQuestion(id).catch(() => {})

/** 글자나 숫자가 든 두 글자부터 물을 수 있다(DB도 같다) */
const askable = (text: string) => Array.from(text).length >= 2 && /[\p{L}\p{N}]/u.test(text)

type Who = { isAdmin: boolean; /** 원장의 자기 병원 */ hospitalName: string | null }

export function useAsk({ isAdmin, hospitalName }: Who, onPower: (on: boolean) => void) {
  const [box, setBoxText] = useState('')
  const [isPrivate, setPrivate] = useState(false)
  const [talk, setTalk] = useState<Talk | null>(null)
  const turn = useRef(0)
  /** 지금 기다리는 질문 글과 서버의 번호(보내는 중이면 번호가 아직 없다) */
  const waiting = useRef<{ question: string; id: string | null } | null>(null)
  const book = useRef<{ at: number; list: Promise<Section[]> } | null>(null)
  /** 보이는 답의 근거(원문을 다시 불러올 때 쓴다) */
  const cited = useRef<readonly Cite[]>([])
  // 체험판에서는 막지 않는다: 숨긴 탭은 '관리자만'이 아니라 주 관리자가 끈 탭이고 자료는 모두 지어낸 값이다(specs/demo AC-14009.5)
  const inDemo = useDemo()
  const hidden = useHiddenTabs()
  const numbersHidden = !inDemo && hidden.includes('/stats')
  const dxHidden = !inDemo && hidden.includes('/claim')
  /** 숫자를 물을 수 있는 병원들. 관리자는 승인된 병원 모두(못 읽었으면 null), 원장은 자기 병원 */
  const clinics = useRef<Promise<AskHospital[] | null>>(Promise.resolve(null))
  /** 통계 89개에 답하는 함수. 처음 물을 때 만들고, 읽은 병원 자료는 화면을 닫을 때까지 그 안에 있다 */
  const stats = useRef<ReturnType<(typeof import('./stats/answer'))['createAnswer']> | null>(null)
  /** SAM점검의 처방별 상병 표(점검 Worker). 처음 물을 때 만들고 화면을 떠날 때 닫는다 */
  const dxBook = useRef<DxBook | null>(null)

  const stopWaiting = useCallback(() => {
    if (waiting.current?.id) quietDrop(waiting.current.id)
    waiting.current = null
  }, [])
  useEffect(
    () => () => {
      turn.current += 1
      stopWaiting()
      dxBook.current?.close()
      dxBook.current = null
    },
    [stopWaiting],
  )

  const readClinics = useCallback(() => {
    clinics.current = isAdmin
      ? listViewHospitals().then(
          (rows) => rows.map(({ hospitalId, name, mine }) => ({ id: hospitalId, name, mine })),
          () => null,
        )
      : Promise.resolve(hospitalName === null ? [] : [{ id: null, name: hospitalName, mine: true }])
    return clinics.current
  }, [isAdmin, hospitalName])
  useEffect(() => void readClinics(), [readClinics])

  function setBox(text: string) {
    setBoxText(text)
    setPrivate(false)
  }

  /** 받아 둔 원문. maxAge보다 오래됐으면 다시 받고, 못 받은 것은 담아 두지 않는다 */
  async function sections(maxAge = Infinity): Promise<Section[]> {
    if (book.current === null || Date.now() - book.current.at >= maxAge) book.current = { at: Date.now(), list: listSections() }
    const mine = book.current
    const list = await within(
      mine.list.catch(() => null),
      STUCK_MS,
    )
    if (list !== null && list !== LATE) return list
    if (book.current === mine) book.current = null
    throw new Error('sections')
  }

  /** 근거 꼭지를 원문 칸에. 받아 둔 원문에 없으면(그사이 메뉴얼이 바뀜) 한 번 다시 받는다 */
  async function showPapers(mine: number, cites: readonly Cite[]) {
    cited.current = cites
    let paper: PaperState = 'failed'
    try {
      let list = await sections()
      if (cites.some(({ id }) => !list.some((section) => section.id === id))) list = await sections(0)
      paper = papersOf(list, cites)
    } catch {
      // 답은 그대로 두고 원문 칸이 알린다
    }
    if (mine === turn.current) setTalk((now) => now && { ...now, paper })
  }

  /** 통계 89개 가운데 하나의 답. 읽고 셈하는 코드는 무거워 처음 물을 때 받는다 */
  async function statsFor(read: StatsAsk, today: string, mine: number): Promise<Here> {
    try {
      if (stats.current === null) {
        const loaded = await within(
          import('./stats/answer').catch(() => null),
          STUCK_MS,
        )
        if (loaded === null || loaded === LATE) return NO_NUMBERS
        stats.current ??= loaded.createAnswer()
      }
      if (mine !== turn.current) return NO_NUMBERS // 그사이 새로 물었거나 떠났다. 버릴 답이라 읽지 않는다
      // 멈춘 읽기는 그 안에서 병원 셋마다 30초에 끊는다. 여기서 또 끊으면 병원이 많을 때 먼저 끊긴다
      const told = await stats.current(read, today)
      return told === null ? NO_NUMBERS : { step: 'answer', text: told.text, found: told.found }
    } catch {
      return NO_NUMBERS
    }
  }

  /** 처방에 있어야 할 상병. 멈춘 Worker는 find가 30초에 끊고 닫으며, 다음 물음이 새로 만든다 */
  async function dxFor(word: string, mine: number): Promise<Here> {
    try {
      if (dxBook.current === null) {
        const loaded = await within(
          import('./dx/answer').catch(() => null),
          STUCK_MS,
        )
        if (loaded === null || loaded === LATE || mine !== turn.current) return NO_DX // 떠난 뒤에는 만들지 않는다(닫을 사람이 없다)
        dxBook.current ??= loaded.createDxBook()
      }
      return { step: 'answer', text: await dxBook.current.find(word), found: ASK.dxFrom }
    } catch {
      return NO_DX
    }
  }

  /**
   * 화면에서 바로 답하는 글(인사 · 병원 숫자 · 처방별 상병 · 통계)이면 그 답, 아니면 null(AI 컴퓨터로).
   * 차례: 인사 → 다섯 숫자 → 처방별 상병 → 통계 → 숫자 묻기의 정해 둔 글(specs/mediai-stats · specs/mediai-dx design.md 1절). mine은 이 질문의 차례다
   */
  async function answerHere(question: string, mine: number): Promise<Here | null> {
    if (greets(question)) return { step: 'ask', text: ASK.hello(isAdmin) }
    let list = await within(clinics.current, STUCK_MS)
    if (list === null) list = await within(readClinics(), STUCK_MS)
    const known = { today: todayInKorea(), hospitals: list === LATE ? [] : (list ?? []) }
    const numbers = readNumbers(question, known)
    // 병원 자료가 아니라 병원 목록 · 통계 탭이 없어도 답한다. 청구 탭이 가려진 계정은 읽지 않고 지금 길로 간다
    const dx = numbers?.kind === 'ask' || dxHidden ? null : readDx(question)
    if (dx) return dx.kind === 'say' ? { step: 'ask', text: dx.text } : dxFor(dx.word, mine)
    const read = numbers?.kind === 'ask' ? numbers : (readStats(question, { ...known, isAdmin, why: numbers?.why ?? null }) ?? numbers)
    if (read === null) return null
    if (numbersHidden) return { step: 'ask', text: ASK.numbersHidden }
    if (list === null || list === LATE) return NO_NUMBERS
    if (read.kind === 'say') return { step: 'ask', text: read.text }
    if (read.kind === 'stats') return statsFor(read, known.today, mine)
    const rows = await within(
      loadNumbers(read).catch(() => null),
      STUCK_MS,
    )
    if (rows === null || rows === LATE) return NO_NUMBERS
    return { step: 'answer', text: tellNumbers(read, rows, known.today), found: ASK.numbersFrom }
  }

  async function ask(text: string, top: string | null) {
    const question = text.trim()
    if (!askable(question)) return
    // 자주 묻는 것은 관리자가 넣은 제목이라 병원 전화번호가 있어도 묻는다
    if (top === null && privacyProblem(question)) {
      setPrivate(true)
      return
    }
    if (waiting.current?.question === question) return
    setPrivate(false)
    stopWaiting()
    const mine = ++turn.current
    const now = { question, id: null as string | null }
    waiting.current = now
    const base: Talk = { question, top, step: 'wait', text: '', ahead: 0, id: null, paper: 'blank', found: null }
    const show = (next: Partial<Talk>) => setTalk({ ...base, ...next })
    /** 답 없이 끝남. 비어 있는 입력칸에 질문을 되돌려 다시 누를 수 있게 한다 */
    const fail = (reason: string) => {
      waiting.current = null
      show({ step: 'failed', text: reason })
      if (top === null) setBoxText((typed) => (typed.trim() === '' ? question : typed))
    }
    const clearBox = () => setBoxText((typed) => (typed.trim() === question ? '' : typed))
    show({})

    if (top === null) {
      const told = await answerHere(question, mine)
      if (mine !== turn.current) return
      if (told?.step === 'failed') return fail(told.text)
      if (told) {
        waiting.current = null
        clearBox()
        return show(told)
      }
    }

    const sending = askQuestion(question, top !== null)
    const sent = await within(
      sending.then(
        (value) => ({ value, error: null }),
        (error: unknown) => ({ value: null, error }),
      ),
      STUCK_MS,
    )
    if (mine !== turn.current || sent === LATE) {
      sending.then(({ id }) => quietDrop(id)).catch(() => {}) // 늦게 접수된 질문도 거둔다
      if (mine === turn.current) fail(errorLine(null, 'E-MEDIAI-ASK'))
      return
    }
    if (sent.value === null) return fail(errorLine(sent.error, 'E-MEDIAI-ASK'))

    const { id, ahead } = sent.value
    now.id = id
    if (ahead > 0) show({ ahead })
    clearBox()

    const until = Date.now() + (ahead > 0 ? WAIT_BEHIND_MS : WAIT_MS)
    while (Date.now() < until) {
      const seen = await within(
        readMine(id).catch(() => undefined), // 한두 번 못 읽어도 이어서 본다
        until - Date.now(),
      )
      if (mine !== turn.current) return
      if (seen === null) return fail(errorLine(null, 'E-MEDIAI-ASK'))
      if (seen === LATE) break
      if (seen !== undefined) {
        onPower(seen.on)
        if (seen.state === 'gone') return fail(ASK.stopped)
        if (seen.state === 'done' && seen.verdict) {
          waiting.current = null
          const { kind, answer, cites } = seen.verdict
          if (kind === 'none') return show({ step: 'none', text: answer, id, paper: [] })
          // route(숫자 질문으로 알아들음)는 TASK-8 전까지 되물음처럼 글만 보인다(specs/mediai-chat TASK-0)
          if (kind === 'ask' || kind === 'route') return show({ step: 'ask', text: answer })
          show({ step: kind, text: answer })
          return showPapers(mine, cites)
        }
        if (!seen.on) break
        show({ ahead: seen.ahead })
      }
      await rest(Math.max(0, Math.min(LOOK_EVERY, until - Date.now())))
      if (mine !== turn.current) return
    }

    // AI가 답할 수 없음: 거두고 글자로 찾는다
    stopWaiting()
    let list: Section[]
    try {
      list = await sections(STALE_MS)
    } catch {
      if (mine === turn.current) fail(errorLine(null, 'E-MEDIAI-ASK'))
      return
    }
    if (mine !== turn.current) return
    // 짧은 가격 질문은 AI 없이도 코드가 읽고, 사정이 섞인 질문은 금액 없이 이름만 보인다. 글자로 찾은 원문에는 다른 항목의 금액이 섞여 있을 수 있다
    if (asksPrice(question)) {
      const book = list.map((section) => ({ ...section, vec: null }))
      const { kind, answer, cites } = (isPlainAsk(question, book) ? priceAnswer(question, book) : null) ?? priceFallback(question, book)
      return show({ step: kind === 'route' ? 'ask' : kind, text: answer, paper: kind === 'ask' || kind === 'route' ? 'blank' : papersOf(list, cites) })
    }
    const found = findByWords(question, list).map((section) => ({ id: section.id, quotes: [] }))
    show({ step: 'off', paper: papersOf(list, found) })
  }

  return { box, setBox, isPrivate, talk, ask, readPapers: () => showPapers(turn.current, cited.current) }
}
