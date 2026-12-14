import { CARD_SPECS } from '@/components/admin/compare/stats/cells'
import { WHY_LONG } from '@/components/admin/compare/stats/reasons'
import { modelOf, noneOf } from '@/components/admin/compare/stats/rows'
import { itemById } from '@/components/stats/board/registry'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { AskHospital, Heard } from '@/lib/mediai/numbers/types'
import { NUMBERS_FAILED } from '../texts'
import { createLoader, type LoadMore, type LoadReads } from './load'
import { lookOf, strangerOf } from './match'
import { dimText, tellEnd, tellPart } from './tell'
import type { Look, Say, StatsAsk, StatsWhen, Told } from './types'
import { topic, whenOf } from './when'

// MediAi 통계 묻기 — 읽은 질문(StatsAsk) → 답 글(spec mediai-stats REQ-13503 · REQ-13504, design.md 6 · 7절).
// 기간 → 불러오기 → 남은 말 맞추기 → 카드 → 글을 잇는 한 자리다. 무거워서(카드 89개의 셈) 화면이 import()로 부른다.
// 질문 · 답 글은 어디에도 남기지 않는다(기록 · 저장소 없음). 숫자가 아닌 것은 늘 정해 둔 글이다

const AT_ONCE = 3
const STUCK_MS = 30_000
const MANY = 4
const FEW_ROWS = 3
const ON_DATES = '하루나 한 주처럼 고른 날짜로는 원장님 한 분이나 처방 하나만 따로 셀 수 없어요. 지난달이나 최근 30일처럼 다시 물어봐 주세요.'
const WHOLE: Look = { rows: [], doc: null, rx: null, heard: [] }

type Load = ReturnType<typeof createLoader>
/** 병원 하나의 답: 카드 글 · 정해 둔 글(병원 이름 없음) · 못 불러옴(null) */
type Part = { kind: 'card'; text: string; heard: Heard[] } | Say | null
type Plan = { ask: StatsAsk; item: NonNullable<ReturnType<typeof itemById>>; spec: (typeof CARD_SPECS)[number]; when: Exclude<StatsWhen, Say>; today: string }

const say = (text: string): Say => ({ kind: 'say', text })

const KINDS = ['신환', '초진', '재진']
/** 질문 읽기가 환자 종류로 고쳐 읽어 줄 이름으로 남긴 말(신화 환자가 머문 시간 → 신환 줄)은 적은 글자로 되돌린다. 병원 이름일 수 있어 자기 병원 숫자로 답하지 않는다 */
function unguessed(ask: StatsAsk): StatsAsk {
  const guessed = ask.heard.filter(({ from, to }) => from !== '' && KINDS.includes(to) && ask.words.includes(to))
  if (guessed.length === 0) return ask
  return { ...ask, words: ask.words.map((word) => guessed.find(({ to }) => to === word)?.from ?? word), heard: ask.heard.filter((one) => !guessed.includes(one)) }
}

/** 병원 하나: 남은 말을 다 맞출 때까지만 더 읽는다(자르지 않은 저장본 → 처방 이름표) */
async function partOf(load: Load, hospital: AskHospital, { ask, item, spec, when, today }: Plan): Promise<Part> {
  const { span } = when
  const more: LoadMore = { yoy: ask.cmp === 'yoy', peers: item.id === 'c92' }
  const read = (add: LoadMore) => load(hospital, item.tab, span, today, { ...more, ...add })
  let state = await read({})
  let model = modelOf(item.id, state, { doc: null, rx: { kind: 'all' }, cmp: ask.cmp })
  let look: Look | Say | null = WHOLE
  let codes = false

  if (ask.words.length > 0 && noneOf(item.id, state, { span, today }) === null) {
    look = lookOf(ask.words, model, item, state.data, false)
    // 고른 날짜에는 저장본이 없어 이름만 지난달 것에서 찾는다
    const named = (add: LoadMore) => (span.kind === 'range' ? load(hospital, item.tab, { kind: 'month', month: addMonths(monthOf(today), -1) }, today, add) : read(add))
    if (look === null) look = lookOf(ask.words, model, item, (await named({ full: true })).data, false)
    if (look === null) {
      codes = true
      const names = await named({ full: true, codes })
      const own = ask.hospitals.length === 1 && hospital.mine
      look = lookOf(ask.words, model, item, names.data, names.saved !== 'none', own) ?? say(WHY_LONG['저장 안 됨']) // 이름을 찾을 저장본이 없다
    }
    if ('kind' in look) return look
  }

  const doc = item.doc ? look.doc : null // 원장님이 한 분인 병원의 원장님별 카드는 거르지 않아도 그 원장님 것이다
  if (doc !== null || look.rx !== null) {
    if (span.kind !== 'range') state = await read({ full: true, codes, year: item.id === 'c88' || item.id === 'c89' })
    model = modelOf(item.id, state, { doc: doc?.code ?? null, rx: look.rx?.pick ?? { kind: 'all' }, cmp: ask.cmp })
    if (span.kind === 'range' && model.kind !== 'dim') return say(ON_DATES)
  }
  const limit = ask.hospitals.length >= MANY ? FEW_ROWS : undefined
  const text = tellPart({ hospital, item, spec, when, look, model, state, today, cmp: ask.cmp, daily: ask.daily, limit })
  // 나눌 수 없다는 글이면 답한 숫자가 없으니 병원 · 기간 없이 그 글만
  const dim = [dimText(item, 'doc'), dimText(item, 'rx')].find((one) => text.split('\n')[1] === one)
  return dim === undefined ? { kind: 'card', text, heard: look.heard } : say(dim)
}

/** 병원마다의 답 → 글 하나. 모두 못 불러왔으면 null */
function joined(parts: readonly Part[], { ask, item, when }: Plan): Told | null {
  if (parts.every((part) => part === null)) return null
  const texts = new Set(parts.map((part) => (part?.kind === 'say' ? part.text : null)))
  const [only] = texts
  if (texts.size === 1 && typeof only === 'string') return { text: only, found: null } // 모든 병원에 같은 글이면 한 번만
  const cards = parts.flatMap((part) => (part?.kind === 'card' ? [part] : []))
  const heard = [...new Map([...ask.heard, ...cards.flatMap((card) => card.heard)].map((one) => [`${one.from}|${one.to}`, one])).values()]
  const end = cards.length === 0 ? [] : tellEnd(when, heard)
  const found = cards.length === 0 ? null : `통계 탭 ‘${item.title}’`
  if (parts.length === 1) return { text: [cards[0]!.text, ...end].join('\n'), found }
  const blocks = parts.map((part, i) => (part?.kind === 'card' ? part.text : `${ask.hospitals[i]!.name}\n${part === null ? NUMBERS_FAILED : part.text}`))
  return { text: [...blocks, ...(end.length === 0 ? [] : [end.join('\n')])].join('\n\n'), found }
}

/**
 * 답하는 함수를 만든다. 화면이 하나 만들어 들고 있으면 이미 읽은 것을 다시 읽지 않는다.
 * 돌려주는 약속은 실패하지 않는다: 글(Told) · 모두 못 불러왔으면 null(NUMBERS_FAILED를 보일 것).
 * 병원은 셋씩 읽고 한 묶음이 30초를 넘으면 그 병원들만 못 불러온 것으로 본다. 멈춘 읽기를 다시 기다리지 않게 그때 읽개를 새로 만든다
 */
export function createAnswer(reads?: LoadReads): (ask: StatsAsk, today: string) => Promise<Told | null> {
  let load = createLoader(reads)

  /** 병원 한 묶음(AT_ONCE까지) */
  async function batch(hospitals: readonly AskHospital[], plan: Plan): Promise<Part[]> {
    const used = load
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), STUCK_MS)
    })
    const parts = await Promise.all(
      hospitals.map(async (hospital): Promise<Part | 'late'> => {
        if (plan.item.id === 'c92' && !hospital.mine) return say(`${topic(plan.item.title)} 자기 병원만 볼 수 있어요.`)
        return Promise.race([partOf(used, hospital, plan).catch(() => null), late])
      }),
    )
    clearTimeout(timer)
    if (parts.includes('late') && load === used) load = createLoader(reads)
    return parts.map((part) => (part === 'late' ? null : part))
  }

  return async (ask, today) => {
    const item = itemById(ask.card)
    const spec = CARD_SPECS.find(({ id }) => id === ask.card)
    if (item === undefined || spec === undefined) return null
    const when = whenOf(ask, item, spec, today)
    if ('kind' in when) return { text: when.text, found: null }
    const sure = unguessed(ask)
    const stranger = strangerOf(sure.words) // 모르는 병원 이름이면 읽지도 않는다
    if (stranger !== null) return { text: stranger.text, found: null }
    const plan: Plan = { ask: sure, item, spec, when, today }
    const parts: Part[] = []
    for (let i = 0; i < ask.hospitals.length; i += AT_ONCE) parts.push(...(await batch(ask.hospitals.slice(i, i + AT_ONCE), plan)))
    return joined(parts, plan)
  }
}
