import type { ErpCmd, ErpRelay, ErpRelayDeps } from '@/components/claim/phone/pc/erpRelay'
import type { UisDoor } from '@/lib/bridge/uisDoor'
import { uisErrorOf } from '@/lib/bridge/uisError'
import { sha256Hex } from '@/lib/phoneMemo/crypto'
import { readErpJob } from '@/lib/phoneMemo/messages'
import type { ErrorCode } from '@/types/errors'
import type { ErpEnd, ErpPull, ErpRun, PhoneAbout } from '@/types/phoneMemo'
import type { PhoneSealWhat } from '@/types/precheck'
import type { UisPhoneState } from '@/types/uisDoor'

// 폰이 시킨 의사랑 ERP 마감일지(specs/phone-erp-uis design.md 5절). 비트용(erpRelay.ts)과 같은 자리에 끼우지만 하는 일은 더 적다:
// 숫자를 세고 쪽지를 만들어 쥐고 있는 것은 의사랑 도우미이고, 여기서는 폰 글을 uis.phone.* 명령으로 바꾸고 받는 걸음 · 쪽지 · 채운 결과를 폰에 보낸다.
// 도우미에는 숫자를 주지 않는다(채우기는 쪽지의 해시와 폰 서명뿐, AC-20005.5). 다루는 것은 집계와 번호뿐이다(환자 이름 · 차트번호 없음).
// 도우미에게 묻고 맞추는 일은 모두 한 줄로 차례대로 한다: 늦게 온 앞 모습이 새 모습을 덮지 않는다

/** 일이 있을 때만 이만큼마다 묻는다 */
const WATCH_MS = 3000
/** 이만큼 답을 못 받으면 그만 기다린다 */
const LOST_MS = 60_000
/** 시켰는데 도우미의 모습에 아직 없어도 이만큼은 기다린다 */
const BEGIN_MS = 30_000
/** 보낸 쪽지를 기억하는 수(여러 기기) */
const KEEP_SHEETS = 6

const BUSY = 'E-PHONE-UIS-BUSY'
/** 도우미 번호 → 폰에 보일 번호. 폰 오류 글은 의사랑 PC · ERP 마감으로 말한다(AC-20004.7). 없는 것은 그대로 */
const SHOWN: Readonly<Record<string, ErrorCode>> = {
  'E-AUTO-BUSY': BUSY,
  'E-AUTO-LOCKED': 'E-PHONE-UIS-LOCKED',
  'E-AUTO-NOT-IDLE': 'E-PHONE-UIS-IDLE',
  'E-AUTO-NO-VALUES': 'E-PHONE-UIS-NONE',
  'E-AUTO-CANCELLED': 'E-PHONE-UIS-STOPPED',
  'E-AUTO-UIS-BACKUP': 'E-PHONE-UIS-BACKUP',
  'E-AUTO-UIS-WINDOW': 'E-PHONE-UIS-WINDOW',
  'E-AUTO-UIS-SLOW': 'E-PHONE-UIS-SLOW',
  'E-PHONE-SIGN': 'E-PHONE-ERP-SIGN',
  'E-BRIDGE-BUSY': BUSY,
  'E-ERP-BUSY': BUSY,
  'E-ERP-OPEN': 'E-PHONE-UIS-OPEN',
  'E-ERP-NO-BROWSER': 'E-PHONE-UIS-OPEN',
  'E-ERP-WINDOW': 'E-PHONE-UIS-OPEN',
  'E-ERP-JOB': 'E-PHONE-ERP-CHANGED',
}
/** 환자 엑셀이 그 PC에 남았을 수 있다(도우미의 MayRemain): 폰이 그만둔 받기여도 알린다(AC-20004.4) */
const LEFT: ReadonlySet<string> = new Set(['E-AUTO-UIS-LEFT', 'E-AUTO-UIS-SAVE-FILE'])
/** 도우미가 거절한 것이 아니라 답을 못 받은 것. 그 글은 비트 · 크롬 확장 이야기라 폰에는 '의사랑 PC가 답하지 않아요'로 보인다 */
const NO_ANSWER = /^E-(BRIDGE-(?!BUSY$)|HELPER-)/
function shownOf(code: string): ErrorCode {
  if (SHOWN[code]) return SHOWN[code]
  if (NO_ANSWER.test(code)) return 'E-PHONE-UIS-OLD'
  // 웹이 모르는 번호의 글(E-UIS-PULL)은 PC의 [자료 불러오기]를 누르라고 한다
  const known = uisErrorOf(code)
  return known === 'E-UIS-PULL' ? 'E-PHONE-UIS-PULL' : known
}
/** 번호만 남기고 원래 오류 글은 버린다 */
function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : 'E-BRIDGE-REJECTED'
}
const sameSpan = (a: { from: string; to: string }, b: { from: string; to: string }) => a.from === b.from && a.to === b.to

/** 보고 있는 일 하나. links = 알릴 짝, from = 보기 시작한 때, seen = 도우미의 모습에서 본 적이 있나, said = 마지막으로 알린 걸음 */
type Watch<T> = { it: T; links: Set<string>; from: number; seen: boolean; said: string }
/** 폰에 보낸 쪽지: 채우기를 시작할 때 이름표와 기간을 안다 */
type Sheet = Pick<ErpRun, 'id' | 'from' | 'to' | 'days'> & { hash: string }

export function createUisErpRelay(deps: ErpRelayDeps): ErpRelay {
  const now = deps.now ?? Date.now
  // 이 쪽의 통로는 의사랑 창구다. 이어 주기(createPhoneRelay)는 비트 명령의 꼴로 받아 그대로 건넨다
  const call = deps.call as unknown as UisDoor['call']
  /** 이 쪽을 연 차례: 떠난 뒤 늦게 온 답은 버린다 */
  let life = 0
  let queue: Promise<unknown> = Promise.resolve()
  let pulling: Watch<ErpPull> | null = null
  let filling: Watch<ErpRun> | null = null
  /** 채우기 답을 기다리는 중 */
  let starting = false
  /** 폰이 멈춘 받기: 도우미가 아직 접는 중이어도 받는 중으로 보지 않는다 */
  let stopped: string | null = null
  /** 그 받기를 도우미가 다 접을 때까지 본다 */
  let folding: Watch<string> | null = null
  let sheets: Sheet[] = []
  /** 이 쪽이 본 마지막 결과: 도우미가 다시 켜져 모를 때만 쓴다 */
  let kept: ErpEnd | null = null
  let ticking = false
  /** 시계가 시킨 물음이 아직 안 끝났다 */
  let asking = false
  let heardAt = 0

  const say = (link: string, what: PhoneSealWhat, about: PhoneAbout) => void deps.say(link, what, about).catch(() => undefined)
  const refuse = (link: string, code: string, about: PhoneAbout) => say(link, { k: 'error', code: shownOf(code), about }, about)

  /** 한 줄로: 앞일이 끝난 뒤 한다. 실패는 부른 쪽이 다룬다 */
  function inLine<T>(job: () => Promise<T>): Promise<T> {
    const mine = queue.then(job)
    queue = mine.catch(() => undefined)
    return mine
  }

  function begin<T>(it: T, link?: string): Watch<T> {
    heardAt = now()
    if (!ticking) deps.ticks.start(WATCH_MS, tick)
    ticking = true
    return { it, links: new Set(link === undefined ? [] : [link]), from: now(), seen: false, said: '' }
  }
  /** 볼 것이 없으면 도우미에 더 묻지 않는다 */
  function rest() {
    if (pulling || filling || folding || !ticking) return
    ticking = false
    deps.ticks.stop()
  }
  /** 보던 것이 도우미의 모습에 없다: 막 시킨 것이면 아직 없을 수 있다 */
  const waits = (watch: Watch<unknown>) => !watch.seen && now() - watch.from < BEGIN_MS

  const unknown = ({ id, from, to, days }: Omit<Sheet, 'hash'>): ErpEnd => ({ id, at: now(), from, to, days, blank: 0, report: null })
  function finish(mine: Watch<ErpRun>, end: ErpEnd) {
    kept = end
    filling = null
    deps.onRun(null)
    for (const link of mine.links) say(link, { k: 'erpEnd', end }, 'erpFill')
  }

  /** 받아 둔 쪽지를 그 폰들에 보낸다(도우미가 만든 글 그대로) */
  async function give(links: Iterable<string>, id: string, mine: number) {
    try {
      const { from, to, at, job, whys, warns } = await call('uis.phone.sheet', { id })
      const [hash, read] = [await sha256Hex(job), readErpJob(job)]
      if (mine !== life) return
      if (read) sheets = [{ hash, id: read.id, from, to, days: read.days.filter(({ zero }) => !zero).length }, ...sheets.filter((sheet) => sheet.hash !== hash)].slice(0, KEEP_SHEETS)
      for (const link of links) say(link, { k: 'erpNums', from, to, job, whys, warns, notes: [], uis: { id, at } }, 'erpNums')
    } catch (error) {
      if (mine === life) for (const link of links) refuse(link, codeOf(error), 'erpNums')
    }
  }

  /** 도우미의 지금을 읽어 보던 것과 맞춘다: 바뀐 걸음과 끝난 것만 보던 폰에 보낸다. 이 쪽을 떠났으면 null */
  async function look(mine: number): Promise<UisPhoneState | null> {
    const state = await call('uis.phone.state', {})
    if (mine !== life) return null
    heardAt = now()
    const { fill } = state
    const run = fill.state === 'run' ? fill.run : null
    if (filling && filling.it.id !== run?.id) {
      const end = fill.state === 'end' && fill.end.id === filling.it.id ? fill.end : null
      if (end || !waits(filling)) finish(filling, end ?? unknown(filling.it))
    }
    if (run && (!filling || filling.it.id === run.id)) {
      if (!filling) deps.onRun({ from: run.from, to: run.to })
      filling = step(filling ?? begin(run), run, (link) => say(link, { k: 'erpRun', run }, 'erpFill'))
    }
    if (folding && state.pull?.id !== folding.it) {
      for (const link of folding.links) left(link, state)
      folding = null
    }
    const pull = state.pull?.id === stopped ? null : state.pull
    const before = pulling
    if (before && before.it.id !== pull?.id) {
      const { id } = before.it
      const over = state.sheet?.id === id || state.fail?.id === id
      if (over || !waits(before)) {
        pulling = null
        if (state.sheet?.id === id) await give(before.links, id, mine)
        // 실패도 쪽지도 없이 사라졌다: 도우미가 다시 켜졌다
        else for (const link of before.links) refuse(link, state.fail?.id === id ? state.fail.code : 'E-PHONE-UIS-OLD', 'erpNums')
        if (mine !== life) return null
      }
    }
    if (pull && (!pulling || pulling.it.id === pull.id)) pulling = step(pulling ?? begin(pull), pull, (link) => say(link, { k: 'erpPull', pull }, 'erpNums'))
    rest()
    return state
  }
  /** 마지막 받기가 엑셀을 남겼을 수 있으면 알린다 */
  function left(link: string, { fail }: UisPhoneState) {
    if (fail && LEFT.has(fail.code)) refuse(link, fail.code, 'erpNums')
  }
  /** 걸음이 바뀌었을 때만 알린다: 한 짝에 1시간 300글까지다 */
  function step<T>(watch: Watch<T>, it: T, tell: (link: string) => void): Watch<T> {
    const said = JSON.stringify(it)
    if (said !== watch.said) for (const link of watch.links) tell(link)
    return Object.assign(watch, { it, seen: true, said })
  }

  function tick() {
    if (deps.memoBusy()) return void (heardAt = now()) // 도우미가 짝 창을 띄운 동안에는 답하지 못한다
    if (!asking) {
      asking = true
      const mine = life
      void inLine(() => look(mine))
        .catch(() => undefined)
        .finally(() => {
          asking = false
          lose()
        })
    } else lose()
  }
  /** 너무 오래 답이 없으면 그만 기다린다 */
  function lose() {
    if (now() - heardAt <= LOST_MS) return
    const [pull, fill] = [pulling, filling]
    pulling = folding = null
    if (pull) for (const link of pull.links) refuse(link, 'E-PHONE-UIS-OLD', 'erpNums')
    if (fill) finish(fill, unknown(fill.it))
    rest()
  }

  /** 지금 상태를 알리고, 받는 중 · 채우는 중이면 그 폰도 따라 보게 한다 */
  async function tell(link: string, mine: number) {
    const { hospital } = await deps.read()
    const state = await look(mine)
    if (!state) return
    pulling?.links.add(link)
    filling?.links.add(link)
    const { fill, sheet } = state
    const run = fill.state === 'run' ? fill.run : null
    const end = fill.state === 'end' && (!kept || fill.end.id === kept.id || fill.end.at >= kept.at) ? fill.end : kept
    const code = !state.setup ? 'E-PHONE-ERP-SETUP' : hospital === '' ? 'E-PHONE-ERP-NAME' : null
    // 끝난 채우기보다 먼저 받아 둔 다른 숫자가 그 결과를 가리지 않게
    const ready = sheet && (!end || sheet.id === end.id || sheet.at > end.at) ? { id: sheet.id, from: sheet.from, to: sheet.to } : null
    say(link, { k: 'erpState', institution: state.institution, hospital, code, run, end: run ? null : end, uis: { pull: pulling?.it ?? null, ready } }, 'erp')
    left(link, state)
  }

  async function nums(link: string, { from, to, kept: again }: Extract<ErpCmd, { k: 'erpNums' }>, mine: number) {
    const state = await look(mine)
    if (!state) return
    if (again) {
      if (state.sheet && sameSpan(state.sheet, { from, to })) return give([link], state.sheet.id, mine)
      return refuse(link, 'E-PHONE-ERP-CHANGED', 'erpNums')
    }
    if (!state.setup) return refuse(link, 'E-PHONE-ERP-SETUP', 'erpNums')
    // 확인 판의 이름으로 어느 ERP인지 보고 누른다: 이름을 모르면 받지 않는다(AC-20005.3)
    const { hospital } = await deps.read()
    if (mine !== life) return
    if (hospital === '') return refuse(link, 'E-PHONE-ERP-NAME', 'erpNums')
    const { id } = await call('uis.phone.nums', { from, to, hospital })
    if (mine !== life) return
    pulling = begin<ErpPull>({ id, from, to, i: 1, of: 1, day: from, step: 'wait' }, link)
    // 첫 걸음을 바로 알린다. 못 물었으면 시계가 다시 묻는다
    await look(mine).catch(() => undefined)
  }

  /** 폰 [채우고 저장](AC-20005.5): 쪽지도 서명도 도우미가 본다. 여기서 보내는 것은 해시와 서명뿐이다 */
  async function fill(link: string, { h, at, nonce, sig }: Extract<ErpCmd, { k: 'erpFill' }>, mine: number) {
    /** 이 쪽을 다시 열었으면 모른다: 그래도 도우미가 쥔 쪽지면 채운다 */
    const sheet = sheets.find(({ hash }) => hash === h)
    /** 이 채우기를 보게 한다. 막 이어 본 것이면 지금 걸음을 바로 알린다 */
    const follow = () => {
      if (!filling || (filling.seen && filling.links.has(link))) return
      filling.links.add(link)
      say(link, { k: 'erpRun', run: filling.it }, 'erpFill')
    }
    // 앞 채우기가 막 끝났을 수 있다: 그 결과를 먼저 그 기기에 준다
    if (filling) await look(mine)
    if (mine !== life) return
    starting = true
    if (sheet) deps.onRun({ from: sheet.from, to: sheet.to })
    const from = now()
    try {
      await call('uis.phone.fill', { h, link, at, nonce, sig })
      if (mine !== life) return
      if (sheet) filling = begin<ErpRun>({ id: sheet.id, from: sheet.from, to: sheet.to, days: sheet.days, i: 0, of: 0, day: null, step: 'open' }, link)
      const state = await look(mine).catch(() => null)
      if (mine !== life) return
      follow()
      // 어느 쪽지인지 모른 채 시켰는데 벌써 끝났다
      if (!sheet && state?.fill.state === 'end' && state.fill.end.at >= from) say(link, { k: 'erpEnd', end: state.fill.end }, 'erpFill')
    } catch (error) {
      if (mine !== life) return
      const code = codeOf(error)
      if (!NO_ANSWER.test(code)) return refuse(link, code, 'erpFill')
      // 답만 못 받았을 수 있다: 도우미가 이 쪽지를 채우고 있거나 끝냈는지 다시 묻는다
      const state = await look(mine).catch(() => null)
      if (mine !== life) return
      const end = state?.fill.state === 'end' ? state.fill.end : null
      if (sheet && filling?.it.id === sheet.id) follow()
      else if (sheet && end?.id === sheet.id) say(link, { k: 'erpEnd', end }, 'erpFill')
      else if (state || !sheet) refuse(link, code, 'erpFill')
      else say(link, { k: 'erpEnd', end: (kept = unknown(sheet)) }, 'erpFill')
    } finally {
      starting = false
      if (mine === life && !filling) deps.onRun(null)
    }
  }

  /** 화면에 보이던 바로 그 받기 · 채우기만 멈춘다. 채우기는 지금 날의 저장까지 하므로 끝까지 본다(AC-20006.4) */
  async function stop(link: string, id: string, mine: number) {
    await call('uis.phone.stop', { id })
    if (mine !== life) return
    if (filling?.it.id === id) return void filling.links.add(link)
    const links = new Set([link, ...(pulling?.it.id === id ? pulling.links : [])])
    if (pulling?.it.id === id) pulling = null
    stopped = id
    // 그사이 다 받아졌으면 치운다: 그만둔 숫자가 다시 뜨지 않게
    const state = await look(mine)
    if (state?.pull?.id === id) folding = Object.assign(begin(id), { links })
    if (state?.sheet?.id === id) await call('uis.phone.drop', { id })
    for (const to of links) if (mine === life) await tell(to, mine)
  }

  async function work(link: string, cmd: ErpCmd, mine: number): Promise<void> {
    if (mine !== life) return
    // 치우기는 답이 없는 글이다
    if (cmd.k === 'erpDrop') return void (await call('uis.phone.drop', { id: cmd.id }).catch(() => undefined))
    if (cmd.k !== 'erpStop' && deps.memoBusy()) return refuse(link, BUSY, cmd.k)
    try {
      if (cmd.k === 'erp') await tell(link, mine)
      else if (cmd.k === 'erpNums') await nums(link, cmd, mine)
      else if (cmd.k === 'erpFill') await fill(link, cmd, mine)
      else await stop(link, cmd.id, mine)
    } catch (error) {
      if (mine === life) refuse(link, codeOf(error), cmd.k)
    }
  }

  const busy = () => starting || pulling !== null || filling !== null || folding !== null
  return {
    handle(link: string, cmd: ErpCmd) {
      const mine = life
      void inLine(() => work(link, cmd, mine))
    },
    /** 다시 연 쪽: 앞서 시킨 받기 · 채우기가 돌고 있으면 이어 본다 */
    resume() {
      const mine = life
      if (!deps.memoBusy()) void inLine(() => look(mine)).catch(() => undefined)
    },
    busy,
    holds: () => starting || filling !== null || (pulling !== null && pulling.it.step !== 'wait'),
    filling: async () => busy(),
    /** 짝이 끊겼다. 하던 일은 끝까지 한다 */
    forget(link: string) {
      pulling?.links.delete(link)
      filling?.links.delete(link)
      folding?.links.delete(link)
    },
    dispose() {
      life++
      pulling = filling = folding = null
      starting = ticking = false
      sheets = []
      deps.ticks.stop()
    },
  }
}
