import { useCallback, useEffect, useRef, useState } from 'react'
import { useDemo } from '@/components/demo/useDemo'
import { useHiddenTabs } from '@/components/shell/role'
import { todayInKorea } from '@/lib/analytics/dates'
import { listViewHospitals } from '@/lib/auth/adminView'
import { ZERO_DIVIDE } from '@/lib/mediai/chat/calc'
import { priceItem } from '@/lib/mediai/chat/follow'
import { planRoute, planTurn, whenOff, type HereRead, type Plan, type TurnKnown } from '@/lib/mediai/chat/turn'
import { ASK_WHAT } from '@/lib/mediai/chat/understand'
import type { Frame, Turn } from '@/lib/mediai/chat/types'
import { asksPrice } from '@/lib/mediai/item'
import { tellNumbers } from '@/lib/mediai/numbers/tell'
import type { AskHospital } from '@/lib/mediai/numbers/types'
import { isPlainAsk, priceAnswer, priceFallback } from '@/lib/mediai/price'
import { findByWords } from '@/lib/mediai/rank'
import { ask as askQuestion, dropQuestion, listSections, readMine } from '@/lib/storage/mediai'
import { loadNumbers } from '@/lib/storage/mediaiNumbers'
import type { Cite, Section } from '@/types/mediai'
import type { DxBook } from './dx/answer'
import { readDx } from './dx/read'
import { papersOf, type PaperState } from './Paper'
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
  /** 대화에서 이 차례를 가리키는 번호 */
  key: number
  /** 친 글(자주 묻는 것이면 그 제목) */
  question: string
  /** 누른 자주 묻는 것의 꼭지 id */
  top: string | null
  /** dropped = 답을 기다리다 새로 물어 거둠(specs/mediai-chat AC-13910.2) */
  step: 'wait' | 'answer' | 'check' | 'none' | 'ask' | 'off' | 'failed' | 'dropped'
  /** answer의 답 · none의 글(비면 정해 둔 글) · ask의 되묻는 글 · failed의 까닭 */
  text: string
  ahead: number
  /** 남기기에 쓸 질문 번호(none) */
  id: string | null
  paper: PaperState
  /** 메뉴얼이 아닌 찾은 곳(병원 숫자 · 통계 · 처방별 상병 답) */
  found: string | null
  /** 친 글과 다르게 알아들은 질문(이어 묻기 · 초성 · AI 컴퓨터가 바꾼 질문). 없으면 null */
  heard: string | null
  /** 되묻는 글 아래 단추(언제 되묻기만) */
  choices: readonly string[]
  /** 계산 답(식 = 값 줄을 굵게) */
  calc: boolean
  /** 원문 칸에 보일 근거 꼭지 */
  cites: readonly Cite[]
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

/** AI 컴퓨터로 보낸 질문의 뼈대: 가격 질문이면 그 항목, 아니면 메뉴얼 */
function frameOf(question: string): Frame {
  const item = priceItem(question)
  return item === null ? { kind: 'manual', text: question } : { kind: 'price', item, text: question }
}
/** 계산 답(엔진이 만든 세 줄: 식 = 값 · 메뉴얼 문장 · 안내)인가 */
function isCalc(answer: string): boolean {
  const lines = answer.split('\n')
  return lines.length === 3 && lines[1]!.startsWith(ASK.calcLine) && lines[2] === ASK.calcNote
}
/** 숫자 · 통계 답 끝의 오타를 고친 줄(‘신한’을 ‘신환’으로 보고 답했어요.)을 뺀다 */
const withoutTypo = (text: string) => text.replace(/\n‘[^\n]*보고 답했어요\.$/, '')

type Who = { isAdmin: boolean; /** 원장의 자기 병원 */ hospitalName: string | null }

export function useAsk({ isAdmin, hospitalName }: Who, onPower: (on: boolean) => void) {
  const [box, setBoxText] = useState('')
  const [isPrivate, setPrivate] = useState(false)
  /** 쌓인 대화(화면 메모리에만, AC-13901.4) */
  const [talks, setTalks] = useState<Talk[]>([])
  /** 원문 칸이 보이는 차례(AC-13906.3) */
  const [selected, setSelected] = useState<number | null>(null)
  const turn = useRef(0)
  /** 다음 질문을 읽을 때 쓰는 앞 대화. 차례(key)마다 하나 */
  const memory = useRef<{ key: number; turn: Turn }[]>([])
  /** 지금 기다리는 질문 글과 서버의 번호(보내는 중이면 번호가 아직 없다) */
  const waiting = useRef<{ question: string; id: string | null } | null>(null)
  const book = useRef<{ at: number; list: Promise<Section[]> } | null>(null)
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

  /** 병원 목록. 못 읽었으면 한 번 더 읽고, 그래도 못 읽거나 멈췄으면 null */
  async function clinicList(): Promise<AskHospital[] | null> {
    let list = await within(clinics.current, STUCK_MS)
    if (list === null) list = await within(readClinics(), STUCK_MS)
    return list === LATE ? null : list
  }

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

  /** 그 차례의 근거 꼭지를 원문 칸에. 받아 둔 원문에 없으면(그사이 메뉴얼이 바뀜) 한 번 다시 받는다. 새로 물었어도 앞 차례의 원문은 채운다 */
  async function showPapers(key: number, cites: readonly Cite[]) {
    let paper: PaperState = 'failed'
    try {
      let list = await sections()
      if (cites.some(({ id }) => !list.some((section) => section.id === id))) list = await sections(0)
      paper = papersOf(list, cites)
    } catch {
      // 답은 그대로 두고 원문 칸이 알린다
    }
    setTalks((list) => list.map((one) => (one.key === key ? { ...one, paper } : one)))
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
   * 화면 코드가 읽은 것(인사 · 병원 숫자 · 처방별 상병 · 통계 · 정해 둔 글)의 답(specs/mediai-stats · specs/mediai-dx design.md 1절).
   * question = 읽은 글, list = 병원 목록(못 읽었으면 null), mine = 이 질문의 차례
   */
  async function answerRead(read: HereRead, question: string, list: AskHospital[] | null, today: string, mine: number): Promise<Here> {
    if (read.kind === 'hello') return { step: 'ask', text: ASK.hello(isAdmin) }
    // AI가 돌려준 글을 읽지 못함: 병원 숫자를 읽지 않으므로 숫자 탭 · 병원 목록과 상관없이 '무엇을' 되묻는다(AC-13904.3)
    if (read.kind === 'say' && read.text === ASK_WHAT) return { step: 'ask', text: read.text }
    if (read.kind === 'dx') return dxFor(read.word, mine)
    // 처방별 상병의 정해 둔 글은 병원 자료가 아니라 병원 목록 · 통계 탭이 없어도 답한다
    if (read.kind === 'say' && !dxHidden && readDx(question)?.kind === 'say') return { step: 'ask', text: read.text }
    if (numbersHidden) return { step: 'ask', text: ASK.numbersHidden }
    if (list === null) return NO_NUMBERS
    if (read.kind === 'say') return { step: 'ask', text: read.text, choices: read.why === 'when' ? ASK.when : [] }
    if (read.kind === 'stats') return statsFor(read.ask, today, mine)
    const rows = await within(
      loadNumbers(read.ask).catch(() => null),
      STUCK_MS,
    )
    if (rows === null || rows === LATE) return NO_NUMBERS
    return { step: 'answer', text: tellNumbers(read.ask, rows, today), found: ASK.numbersFrom }
  }

  /** 새 대화(AC-13901.3): 기다리던 질문을 거두고 대화를 비운다 */
  function reset() {
    turn.current += 1
    stopWaiting()
    memory.current = []
    setTalks([])
    setSelected(null)
  }

  async function ask(text: string, top: string | null) {
    const said = text.trim()
    if (!askable(said)) return
    const before = memory.current.map((one) => one.turn)
    const known: TurnKnown = { today: todayInKorea(), hospitals: [], isAdmin, dxHidden }
    // 개인정보 · 셈 · 인사는 병원 목록을 기다리지 않고 정한다. 자주 묻는 것은 관리자가 넣은 제목이라 병원 전화번호가 있어도 그대로 묻는다
    const quick = top === null ? planTurn(said, before, known) : null
    if (quick?.go === 'private') {
      setPrivate(true)
      return
    }
    if (waiting.current?.question === said) return
    setPrivate(false)
    stopWaiting()
    const mine = ++turn.current
    const key = mine
    const now = { question: said, id: null as string | null }
    waiting.current = now
    const base: Talk = { key, question: said, top, step: 'wait', text: '', ahead: 0, id: null, paper: 'blank', found: null, heard: null, choices: [], calc: false, cites: [] }
    // 답을 기다리던 앞 차례는 거둔 것으로 남는다(AC-13910.2)
    setTalks((list) => [...list.map((one): Talk => (one.step === 'wait' ? { ...one, step: 'dropped' } : one)), base])
    setSelected(key)
    const show = (next: Partial<Talk>) => setTalks((list) => list.map((one) => (one.key === key ? { ...one, ...next } : one)))
    const remember = (one: Turn) => {
      if (mine !== turn.current && !memory.current.some((kept) => kept.key === key)) return // 새 대화 뒤에 늦게 온 것
      memory.current = [...memory.current.filter((kept) => kept.key !== key), { key, turn: one }]
    }
    /** 답 없이 끝남. 비어 있는 입력칸에 질문을 되돌려 다시 누를 수 있게 한다 */
    const fail = (reason: string) => {
      waiting.current = null
      show({ step: 'failed', text: reason })
      if (top === null) setBoxText((typed) => (typed.trim() === '' ? said : typed))
    }
    const clearBox = () => setBoxText((typed) => (typed.trim() === said ? '' : typed))
    /** 화면 코드가 읽은 것을 답한다. 알아들은 말 줄이 있으면 오타를 고친 줄은 빼고 이 줄 하나만 보인다 */
    const tell = async (read: HereRead, heard: string | null, list: AskHospital[] | null) => {
      const told = await answerRead(read, heard ?? said, list, known.today, mine)
      if (mine !== turn.current) return
      if (told.step === 'failed') return fail(told.text)
      waiting.current = null
      clearBox()
      show({ ...told, heard, text: heard === null ? told.text : withoutTypo(told.text) })
    }

    let plan: Plan | null = quick
    let list: AskHospital[] | null = null
    if (quick !== null && !(quick.go === 'calc' || (quick.go === 'here' && quick.read.kind === 'hello'))) {
      list = await clinicList()
      if (mine !== turn.current) return
      plan = planTurn(said, before, { ...known, hospitals: list ?? [] })
    }

    if (plan?.go === 'calc') {
      remember({ said, heard: null, frame: null })
      waiting.current = null
      clearBox()
      return show({ step: 'answer', text: plan.text, calc: plan.text !== ZERO_DIVIDE })
    }
    if (plan?.go === 'here') {
      remember({ said, heard: plan.heard, frame: plan.frame })
      return tell(plan.read, plan.heard, list)
    }

    // AI 컴퓨터로. 코드가 이은 글(heard)은 그 글로 묻고, 앞 대화는 메뉴얼 · 가격 차례의 알아들은 질문뿐이다(AC-13904.1)
    const question = plan?.go === 'server' ? plan.text : said
    const codeHeard = plan?.go === 'server' ? plan.heard : null
    remember({ said, heard: codeHeard, frame: plan?.go === 'server' ? plan.frame : frameOf(said) })
    const sending = askQuestion(question, top !== null, plan?.go === 'server' ? plan.context : [])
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
          // 숫자 질문으로 알아들음: 바꾼 질문을 화면 코드가 읽어 답한다(AC-13904.3)
          if (kind === 'route') {
            list ??= await clinicList()
            if (mine !== turn.current) return
            const routed = planRoute(answer, { ...known, hospitals: list ?? [] })
            if (routed.go !== 'here') return
            remember({ said, heard: routed.heard, frame: routed.frame })
            return tell(routed.read, routed.heard, list)
          }
          const heard = codeHeard ?? (seen.verdict.heard ? seen.verdict.heard : null)
          if (heard !== codeHeard) remember({ said, heard, frame: frameOf(heard ?? said) })
          if (kind === 'none') return show({ step: 'none', text: answer, id, paper: [], heard })
          if (kind === 'ask') return show({ step: 'ask', text: answer, heard })
          show({ step: kind, text: answer, heard, cites, calc: kind === 'answer' && isCalc(answer) })
          return showPapers(key, cites)
        }
        if (!seen.on) break
        show({ ahead: seen.ahead })
      }
      await rest(Math.max(0, Math.min(LOOK_EVERY, until - Date.now())))
      if (mine !== turn.current) return
    }

    // AI가 답할 수 없음: 거두고 글자로 찾는다. 코드가 이은 글이 있으면 그 글로, 잇지 못한 이어 묻기면 다시 적어 달라고 한다(AC-13904.7)
    stopWaiting()
    const off = plan === null ? { text: said } : whenOff(said, plan, before)
    if ('lost' in off) return show({ step: 'ask', text: ASK.lost })
    let found: Section[]
    try {
      found = await sections(STALE_MS)
    } catch {
      if (mine === turn.current) fail(errorLine(null, 'E-MEDIAI-ASK'))
      return
    }
    if (mine !== turn.current) return
    const looked = off.text
    // 짧은 가격 질문은 AI 없이도 코드가 읽고, 사정이 섞인 질문은 금액 없이 이름만 보인다. 글자로 찾은 원문에는 다른 항목의 금액이 섞여 있을 수 있다
    if (asksPrice(looked)) {
      const priced = found.map((section) => ({ ...section, vec: null }))
      const { kind, answer, cites } = (isPlainAsk(looked, priced) ? priceAnswer(looked, priced) : null) ?? priceFallback(looked, priced)
      return show({ step: kind === 'route' ? 'ask' : kind, text: answer, heard: codeHeard, paper: kind === 'ask' || kind === 'route' ? 'blank' : papersOf(found, cites) })
    }
    const near = findByWords(looked, found).map((section) => ({ id: section.id, quotes: [] }))
    show({ step: 'off', heard: codeHeard, paper: papersOf(found, near) })
  }

  /** 그 차례의 원문을 다시 불러온다(원문 칸의 [다시 불러오기]) */
  function readPapers(key: number) {
    const talk = talks.find((one) => one.key === key)
    if (talk) void showPapers(key, talk.cites)
  }

  return { box, setBox, isPrivate, talks, selected, select: setSelected, ask, reset, readPapers }
}
