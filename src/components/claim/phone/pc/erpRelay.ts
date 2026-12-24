import type { ErpPlace } from '@/components/erp/phone/erpPc'
import { numsSay } from '@/components/erp/phone/say'
import { eachDay } from '@/lib/analytics/dates'
import { isClosingDay } from '@/lib/bridge/closingResult'
import { BridgeError } from '@/lib/bridge/protocol'
import { toGroups } from '@/lib/erp/settings'
import { isErrorCode } from '@/lib/errors'
import { sha256Hex } from '@/lib/phoneMemo/crypto'
import { readErpEnd, readErpRun } from '@/lib/phoneMemo/messages'
import type { ClosingDay } from '@/types/closing'
import type { ErrorCode } from '@/types/errors'
import type { ErpEnd, ErpRun, PcSay, PhoneAbout, PhoneAsk } from '@/types/phoneMemo'
import type { PhoneSealWhat } from '@/types/precheck'
import type { TickSource } from '@/workers/tickClient'
import type { UseBridge } from '../../useBridge'

export type { ErpPlace }

// 폰이 시킨 ERP 마감일지(specs/phone-erp design.md 6절): 숫자를 세어 쪽지로 보내고, 폰이 서명한 쪽지를 도우미에 넘기고, 진행 · 끝을 돌려준다.
// 다루는 것은 집계 숫자와 번호뿐이다(환자 이름 · 차트번호 없음). 글을 잠가 보내는 것은 usePhoneRelay(say)가 한다.
// 채우는 일은 ERP 창을 맡은 도우미가 따로 하므로 이 탭을 새로 고쳐도 끊기지 않고, 다시 물으면 이어 본다(AC-19405.2)

/** erpDrop은 의사랑 병원만 보낸다(specs/phone-erp-uis): 비트에는 도우미가 쥔 쪽지가 없어 할 일이 없다 */
export type ErpCmd = Extract<PhoneAsk, { k: 'erp' | 'erpNums' | 'erpFill' | 'erpStop' | 'erpDrop' }>
/** 폰에 보내는 글: 의사랑 이어 주기는 받는 걸음도 보낸다 */
export type RelaySay = PhoneSealWhat | Extract<PcSay, { k: 'erpPull' }>
/** PC 폰 카드에 보일 것: 채우는 중인 기간 */
export type ErpShown = { from: string; to: string }

export type ErpRelayDeps<Say = PhoneSealWhat> = {
  call: UseBridge['call']
  ticks: TickSource
  read(): Promise<ErpPlace>
  /** 도우미가 새 명령을 아는 판(PHONE_ERP_HELPER)인가 */
  ready(): boolean
  /** 비트에 넣는 중(폰이든 PC든)이거나 도우미 짝 창이 떠 있다 */
  memoBusy(): boolean
  /** PC 청구 탭이 비트 자료를 읽는 중이다. 여러 달이면 몇 분 걸리고 그동안 도우미는 다른 명령에 답하지 못한다 */
  reading(): boolean
  /** 그 짝에 잠가 보낸다. 끊긴 짝이면 버린다 */
  say(link: string, what: Say, about: PhoneAbout): Promise<void>
  onRun(run: ErpShown | null): void
  now?: () => number
}

/** 진행을 묻는 사이 */
const WATCH_MS = 3000
/** 이만큼 답을 못 받으면 결과 모름 */
const LOST_MS = 60_000
/** 짝마다 지니는 쪽지 수와 동안(AC-19403.3) */
const KEEP_SHEETS = 3
const SHEET_MS = 30 * 60_000

/** 도우미 번호 → 폰에 보일 번호. 없는 것은 그대로 */
const SHOWN: Readonly<Record<string, ErrorCode>> = {
  'E-ERP-BUSY': 'E-PHONE-ERP-BUSY',
  'E-ERP-OPEN': 'E-PHONE-ERP-OPEN',
  'E-ERP-NO-BROWSER': 'E-PHONE-ERP-OPEN',
  'E-ERP-WINDOW': 'E-PHONE-ERP-OPEN',
  'E-ERP-JOB': 'E-PHONE-ERP-CHANGED',
  'E-PHONE-SIGN': 'E-PHONE-ERP-SIGN',
  'E-BRIDGE-BUSY': 'E-PHONE-BUSY',
}
/** 도우미가 채우기를 시작하지 않은 것이 분명한 번호. 그 밖(통로가 끊김 · 창이 답하지 않음)은 도우미에 물어도 모르면 결과 모름이다 */
const REFUSED = /^E-(PHONE-|BRIDGE-BUSY$|ERP-(?!OPEN$))/

/** 번호만 남기고 원래 오류 글은 버린다 */
function codeOf(error: unknown): ErrorCode {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && isErrorCode(code) ? code : 'E-BRIDGE-REJECTED'
}

/** 폰에 보낸 쪽지 하나 */
type Sheet = { hash: string; id: string; job: string; at: number; from: string; to: string; days: number }
type Seen = { run: ErpRun | null; end: ErpEnd | null }

export function createErpRelay(deps: ErpRelayDeps) {
  const now = deps.now ?? Date.now
  /** 청구 탭을 연 차례: 떠난 뒤 늦게 온 답은 버린다 */
  let life = 0
  let queue: Promise<void> = Promise.resolve()
  const sheets = new Map<string, Sheet[]>()
  let starting = false
  /** 보고 있는 채우기. links = 진행을 받을 짝, at = 마지막으로 답을 받은 때 */
  type Watch = { run: ErpRun; links: Set<string>; at: number; asking: boolean }
  let watch: Watch | null = null
  /** 이 탭이 본 마지막 결과: 창이 닫혀 도우미가 모를 때만 쓴다 */
  let kept: ErpEnd | null = null

  const refuse = (link: string, code: string, about: PhoneAbout) => deps.say(link, { k: 'error', code: SHOWN[code] ?? code, about }, about)

  /** 도우미가 지닌 진행 · 결과 */
  async function look(): Promise<Seen> {
    const answer = await deps.call('erp.fillState', {})
    if (answer.state === 'none') return { run: null, end: null }
    const run = answer.state === 'run' ? readErpRun(answer.run) : null
    const end = answer.state === 'end' ? readErpEnd(answer.end) : null
    if (!run && !end) throw new BridgeError('E-BRIDGE-BAD-REPLY')
    return { run, end }
  }

  /** 이 채우기를 본다. 보던 것이면 걸음이 바뀔 때만 폰에 보낸다 */
  function follow(run: ErpRun, link: string | null) {
    if (watch) {
      const changed = JSON.stringify(run) !== JSON.stringify(watch.run)
      watch.run = run
      watch.at = now()
      if (changed) for (const to of watch.links) void deps.say(to, { k: 'erpRun', run }, 'erpFill')
    } else {
      watch = { run, links: new Set(), at: now(), asking: false }
      deps.ticks.start(WATCH_MS, () => void tick())
      deps.onRun({ from: run.from, to: run.to })
    }
    if (link) watch.links.add(link)
  }
  function unfollow() {
    watch = null
    deps.ticks.stop()
    deps.onRun(null)
  }
  const unknown = ({ id, from, to, days }: Pick<ErpEnd, 'id' | 'from' | 'to' | 'days'>): ErpEnd => ({ id, at: now(), from, to, days, blank: 0, report: null })
  function finish(mine: Watch, end: ErpEnd) {
    kept = end
    unfollow()
    for (const link of mine.links) void deps.say(link, { k: 'erpEnd', end }, 'erpFill')
  }
  /**
   * 도우미에 물어 보고 있던 것과 쪽지 이름표로 맞춘다: 보던 것이 도우미에 없으면 그 결과(모르면 결과 모름)로 끝내고, 도는 것이 있으면 그것을 본다.
   * 앞 쪽지를 보던 기기에 다른 쪽지의 진행 · 성공이 가지 않게 한다. 탭을 떠났으면 null
   */
  async function sync(mine: number, link: string | null = null): Promise<Seen | null> {
    const before = watch
    const seen = await look()
    if (mine !== life) return null
    const { run, end } = seen
    if (before && before === watch && before.run.id !== run?.id) finish(before, end?.id === before.run.id ? end : unknown(before.run))
    if (run && (!watch || watch.run.id === run.id)) follow(run, link)
    return seen
  }
  /** 폰에 보일 마지막 결과. 창이 닫혀 도우미가 모르거나 앞 쪽지의 것만 지녔으면 이 탭이 본 것 */
  const last = (end: ErpEnd | null) => (end && (!kept || end.id === kept.id || end.at >= kept.at) ? end : kept)

  async function tick() {
    const mine = watch
    if (!mine) return
    if (deps.memoBusy() || deps.reading()) mine.at = now() // 도우미는 일을 하나씩 해서 비트에 넣거나 읽는 동안은 답하지 못한다
    if (!mine.asking) {
      mine.asking = true
      const heard = await sync(life).then(() => true, () => false)
      mine.asking = false
      if (heard || watch !== mine) return
    }
    if (now() - mine.at > LOST_MS) finish(mine, unknown(mine.run))
  }

  async function state(link: string, mine: number) {
    const check = await deps.call('bit.check', {})
    const { hospital, settings } = await deps.read()
    const seen = await sync(mine, link)
    if (!seen) return
    const institution = check.registered ? (check.institutionCode ?? '') : ''
    const code = institution === '' ? 'E-BIT-NOT-REGISTERED' : settings === null ? 'E-PHONE-ERP-SETUP' : hospital === '' ? 'E-PHONE-ERP-NAME' : null
    await deps.say(link, { k: 'erpState', institution, hospital, code, run: seen.run, end: seen.run ? null : last(seen.end) }, 'erp')
  }

  async function nums(link: string, { from, to }: Extract<ErpCmd, { k: 'erpNums' }>, mine: number) {
    const { hospital, settings } = await deps.read()
    if (settings === null) return refuse(link, 'E-PHONE-ERP-SETUP', 'erpNums')
    // 확인 판의 이름으로 어느 ERP인지 보고 누른다: 이름을 모르면 숫자를 보내지 않는다(AC-19403.1)
    if (hospital === '') return refuse(link, 'E-PHONE-ERP-NAME', 'erpNums')
    const groups = toGroups(settings)
    const days: ClosingDay[] = []
    for (const date of eachDay({ from, to })) {
      if (mine !== life) return
      if (deps.memoBusy()) return refuse(link, 'E-PHONE-BUSY', 'erpNums')
      const day: unknown = await deps.call('closing.day', { date, groups })
      if (!isClosingDay(day, date)) throw new BridgeError('E-BRIDGE-BAD-REPLY')
      days.push(day)
    }
    const id = crypto.randomUUID()
    const say = numsSay(days, settings, hospital, now(), id)
    const sheet: Sheet = { hash: await sha256Hex(say.job), id, job: say.job, at: now(), from, to, days: days.filter(({ patients }) => patients.total > 0).length }
    if (mine !== life) return
    sheets.set(link, [sheet, ...(sheets.get(link) ?? [])].slice(0, KEEP_SHEETS))
    await deps.say(link, say, 'erpNums')
  }

  /** 폰 [채우고 저장](AC-19403.3): 서명이 맞는지는 도우미가 본다 */
  async function fill(link: string, { h, at, nonce, sig }: Extract<ErpCmd, { k: 'erpFill' }>, mine: number) {
    const sheet = sheets.get(link)?.find(({ hash }) => hash === h)
    if (!sheet || now() - sheet.at > SHEET_MS) return refuse(link, 'E-PHONE-ERP-CHANGED', 'erpFill')
    if (watch) {
      // 앞 채우기가 막 끝났을 수 있다: 그 결과를 먼저 그 기기에 주고 나서 새로 시킨다
      await sync(mine)
      if (mine !== life) return
      if (watch) return refuse(link, 'E-ERP-BUSY', 'erpFill')
    }
    const { id, from, to, days } = sheet
    const begin = (run: ErpRun) => {
      follow(run, link)
      return deps.say(link, { k: 'erpRun', run }, 'erpFill')
    }
    const settle = (end: ErpEnd) => {
      kept = end
      return deps.say(link, { k: 'erpEnd', end }, 'erpFill')
    }
    starting = true // 창을 여는 동안에도 폰 청구메모를 막는다(AC-19403.6)
    deps.onRun({ from, to })
    try {
      await deps.call('erp.fill', { job: sheet.job, link, at, nonce, sig })
      if (mine === life) await begin({ id, from, to, days, i: 0, of: 0, day: null, step: 'open' })
    } catch (error) {
      if (mine !== life) return
      const code = codeOf(error)
      // 답만 못 받았을 수 있다: 도우미가 이 쪽지를 하고 있거나 끝냈는지 다시 묻는다(AC-19405.5)
      const seen = await look().catch(() => null)
      if (mine !== life) return
      if (seen?.run?.id === id) await begin(seen.run)
      else if (seen?.end?.id === id) await settle(seen.end)
      else if (seen || REFUSED.test(code)) await refuse(link, code, 'erpFill')
      else await settle(unknown({ id, from, to, days }))
    } finally {
      starting = false
      if (mine === life && !watch) deps.onRun(null)
    }
  }

  /** 폰 화면에 보이던 바로 그 채우기만 멈춘다. 이미 끝났거나 다른 쪽지가 도는 중이면 지금 상태로 답한다 */
  async function stop(link: string, id: string, mine: number) {
    const seen = await sync(mine, link)
    if (!seen) return
    if (seen.run?.id !== id) return state(link, mine)
    await deps.call('erp.fillStop', {})
  }

  async function work(link: string, cmd: Exclude<ErpCmd, { k: 'erpDrop' }>, mine: number): Promise<void> {
    if (mine !== life) return
    if (!deps.ready()) {
      // 옛 도우미는 새 명령을 모른다(AC-19406.1)
      if (cmd.k === 'erp') return deps.say(link, { k: 'erpState', institution: '', hospital: '', code: 'E-PHONE-ERP-HELPER', run: null, end: null }, 'erp')
      return refuse(link, 'E-PHONE-ERP-HELPER', cmd.k)
    }
    if (cmd.k !== 'erpStop' && deps.memoBusy()) return refuse(link, 'E-PHONE-BUSY', cmd.k)
    try {
      if (cmd.k === 'erp') await state(link, mine)
      else if (cmd.k === 'erpNums') await nums(link, cmd, mine)
      else if (cmd.k === 'erpFill') await fill(link, cmd, mine)
      else await stop(link, cmd.id, mine)
    } catch (error) {
      if (mine === life) await refuse(link, codeOf(error), cmd.k)
    }
  }

  return {
    /** 폰 글 하나. 온 차례대로 하나씩 한다: 채우기 뒤에 온 상태 묻기는 채우기를 마친 상태를 답해야 폰이 결과를 옳게 안다 */
    handle(link: string, cmd: ErpCmd) {
      if (cmd.k === 'erpDrop') return
      const mine = life
      // 멈추기는 다른 기기의 숫자 세기(31일이면 1분쯤)를 기다리지 않는다
      if (cmd.k === 'erpStop' && watch) return void work(link, cmd, mine)
      queue = queue.then(() => work(link, cmd, mine)).catch(() => undefined)
    },
    /** 청구 탭을 열 때: 앞서 시킨 채우기가 돌고 있으면 이어 본다(폰 청구메모를 막고 카드에 보인다) */
    resume() {
      const mine = life
      if (!deps.ready() || deps.memoBusy()) return
      queue = queue.then(async () => void (await sync(mine))).catch(() => undefined)
    },
    /** 이 탭이 아는 채우기가 도는 중: 폰 청구메모 [넣기]를 막는다 */
    busy: () => starting || watch !== null,
    /** 넣기 바로 앞에 도우미에도 묻는다: 다른 브라우저가 시켰거나 다시 연 뒤 아직 못 이어 본 채우기가 있을 수 있다. 못 물으면 도는 중으로 본다 */
    async filling(): Promise<boolean> {
      if (starting || watch) return true
      if (!deps.ready()) return false
      return sync(life).then(() => watch !== null, () => true)
    },
    /** 짝이 끊겼다. 채우던 것은 끝까지 채운다 */
    forget(link: string) {
      sheets.delete(link)
      watch?.links.delete(link)
    },
    dispose() {
      life++
      watch = null
      deps.ticks.stop()
      sheets.clear()
    },
  }
}
export type ErpRelay = ReturnType<typeof createErpRelay>
