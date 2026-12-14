import { describe, expect, it, vi } from 'vitest'
import { addDays, eachDay } from '@/lib/analytics/dates'
import { isClosingCodes, isClosingDay, isErpOpened, isFoundCodes } from '@/lib/bridge/closingResult'
import { bitProblems, readBitSettings, toGroups } from '@/lib/erp/settings'
import { readStatus } from '@/lib/gsheet/reply'
import { readCatalog } from '@/lib/gsheet/settingsReply'
import { loadErpSettings, saveBitErpSettings } from '@/lib/storage/erpSettings'
import { listGsheetMonths, listGsheetRuns, loadGsheetSettings, saveGsheetSettings } from '@/lib/storage/gsheet'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { addSpend, closeSunapDay, deleteSpend, listSpends, listSunapDays, loadSunapDay, loadSunapSettings, reopenSunapDay, saveSunapSettings, updateSpend } from '@/lib/storage/sunap'
import { listSunapShare, saveSunapCells } from '@/lib/storage/sunapShare'
import { loadWorklogDay, saveWorklogDay } from '@/lib/storage/worklogDays'
import { loadCashFloatSetting, saveCashFloatSetting } from '@/lib/storage/worklogSettings'
import { readKinds } from '@/lib/sunap/kinds'
import { classifyMemo } from '@/lib/sunap/memo'
import { shareValue } from '@/lib/sunap/share'
import { cashVerdict, expectedWon } from '@/lib/worklog/cashFloat'
import { blockedCellKeys } from '@/lib/worklog/notes'
import type { ClosingCodes, ClosingDay, GroupKey } from '@/types/closing'
import { DEFAULT_GSHEET_SETTINGS } from '@/types/gsheet'
import type { SunapLocalMonth } from '@/types/sunap'
import { readLocalDay, readReply } from '@/workers/sunap/read'
import { openTestDemo, TEST_TODAY } from '../../helper/kit.test.data'
import type { BitAnswer, DemoDb, DemoVisit } from '../../types'
import { DEMO_CODES, makeWorld, sumVisits, visitsIn } from '../../world'
import { pack } from '.'
import { BLOCK_GROUP, PT_GROUP, RSV_KINDS } from './groups'
import { peers } from './peers.test.data'
import { sunapTargets } from './sunapTargets'

// 수납일지 · 업무일지 · ERP 마감 묶음(specs/demo TASK-7). 세계는 한 번 만들어 나눠 쓴다.
// 24달치 장부를 모두 견주는 시험이 있어 PC가 바쁘면 기본 한도(5초)를 넘는다
vi.setConfig({ testTimeout: 60_000 })

const w = makeWorld(TEST_TODAY)
const demo = openTestDemo({ world: w, packs: [pack, peers] })
const { client } = demo

const noDb = {} as DemoDb
const textOf = (answer: BitAnswer): string => {
  if (!('text' in answer)) throw new Error(`글 답이 아니다: ${JSON.stringify(answer)}`)
  return answer.text
}
const replyOn = (day: string) => readReply(JSON.parse(textOf(sunapTargets({ kind: 'sunap', from: day, to: day }, noDb, w))), day)
const openDays = (from: string, to: string) => eachDay({ from, to }).filter((day) => w.isOpen(day))
const add = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0)
const peopleWith = (visits: readonly DemoVisit[], codes: readonly string[]) =>
  visits.filter((v) => v.orders.some((item) => codes.includes(item.code))).length

const LAST_OPEN = openDays(addDays(TEST_TODAY, -10), addDays(TEST_TODAY, -1)).at(-1)!

class Memory implements Storage {
  private readonly box = new Map<string, string>()
  get length() {
    return this.box.size
  }
  clear() {
    this.box.clear()
  }
  getItem(key: string) {
    return this.box.get(key) ?? null
  }
  key(i: number) {
    return [...this.box.keys()][i] ?? null
  }
  removeItem(key: string) {
    this.box.delete(key)
  }
  setItem(key: string, value: string) {
    this.box.set(key, value)
  }
}

describe('수납일지 원본 답(kind sunap)', () => {
  it('AC-14005.1: 진짜 Worker 검사를 지나고 도우미처럼 첫 접수 차례다', () => {
    for (const day of openDays(addDays(TEST_TODAY, -62), TEST_TODAY)) {
      const reply = replyOn(day)
      if (reply.v !== 3) throw new Error('도우미 새 판 답이 아니다')
      expect(reply.rows).toHaveLength(new Set(w.visitsOn(day).map((v) => v.chart)).size)
      const order = reply.rows.map((row) => `${row[2]} ${row[0]}`)
      expect(order).toEqual([...order].sort())
      for (const row of reply.rows) {
        expect(w.patient(row[0])?.name).toBe(row[1])
        expect(row[8]).toEqual([...new Set(row[8])].sort())
        // 다음 예약은 늘 그 날 뒤다
        if (row[9] !== null) expect(row[9][0].slice(0, 8) > day.replaceAll('-', '')).toBe(true)
      }
      expect(reply.doctors.map(([, name]) => name)).toEqual(w.doctors.filter(({ id }) => reply.rows.some((row) => row[10] === id)).map(({ name }) => name))
    }
    expect(replyOn('2026-12-13')).toMatchObject({ rows: [], paid: [], doctors: [] }) // 일요일
  })

  it('AC-14005.1: 하루가 아니거나 62일보다 앞이거나 내일이면 도우미처럼 거절한다', () => {
    const ask = (from: string, to = from) => sunapTargets({ kind: 'sunap', from, to }, noDb, w)
    const no = { error: 'E-HELPER-BAD-MESSAGE' }
    expect(ask('2026-12-11', '2026-12-12')).toEqual(no)
    expect(ask(addDays(TEST_TODAY, 1))).toEqual(no)
    expect(ask(addDays(TEST_TODAY, -63))).toEqual(no)
    expect(ask('어제')).toEqual(no)
    expect(ask(addDays(TEST_TODAY, -62))).toHaveProperty('text')
  })

  it('AC-14005.1: 예약 메모의 말로 종류를 알아보고, 모르는 메모는 아주 조금만 있다', () => {
    const kindOf = { 주사: 'inj', 진료: 'visit', 도수: 'kmanual', 체외충격파: 'keswt01' } as const
    let known = 0
    let unknown = 0
    for (const day of openDays(addDays(TEST_TODAY, -62), TEST_TODAY)) {
      const next = new Map(w.visitsOn(day).map((v) => [v.chart, v.next]))
      for (const row of replyOn(day).rows) {
        const plan = next.get(row[0]) ?? null
        expect(row[9] === null).toBe(plan === null)
        if (row[9] === null || plan === null) continue
        const kind = classifyMemo(row[9][1], RSV_KINDS)
        if (kind === 'unknown') unknown++
        else {
          known++
          expect(kind).toBe(kindOf[plan.kind])
        }
      }
    }
    expect(unknown).toBeGreaterThan(0)
    expect(unknown / (known + unknown)).toBeLessThan(0.05)
  })

  it('AC-14005.1: 다른 묶음이 맡은 명령과 표는 등록하지 않는다', () => {
    const mine = Object.keys(pack.bit ?? {})
    for (const cmd of ['contact.targets', 'revenue.days', 'store.load', 'store.save']) expect(mine).not.toContain(cmd)
    for (const table of ['stats_rx_groups', 'clinic_profiles', 'hospitals']) expect(Object.keys(pack.tables?.(w) ?? {})).not.toContain(table)
  })
})

describe('같은 날 숫자가 서로 맞는다', () => {
  it('AC-14006.3: 장부의 수납 합은 그날 세계의 수납 합과 같다', () => {
    for (const day of openDays(addDays(TEST_TODAY, -62), TEST_TODAY)) {
      const sum = sumVisits(w.visitsOn(day))
      const { rows } = replyOn(day)
      expect([4, 5, 6, 7].map((i) => add(rows.map((row) => row[i as 4])))).toEqual([sum.cash, sum.card, sum.transfer, sum.unpaid])
      expect(['new', 'd90', 're'].map((kind) => rows.filter((row) => row[3] === kind).length)).toEqual([sum.new, sum.first90, sum.return])
    }
  })

  it('AC-14006.3: 지난 문 연 날은 모두 마감돼 있고 그 숫자가 세계와 같다. 오늘은 마감 전이다', async () => {
    const days = await listSunapDays(client, w.from, w.today)
    expect(days.map(({ day }) => day)).toEqual(openDays(w.from, addDays(TEST_TODAY, -1)))
    for (const { day, totals } of days) {
      const visits = w.visitsOn(day)
      const sum = sumVisits(visits)
      expect(totals).toMatchObject({
        visits: sum.visits,
        first_n: sum.new,
        d90_n: sum.first90,
        ret_n: sum.return,
        cash_won: sum.cash,
        card_won: sum.card,
        transfer_won: sum.transfer,
        unpaid_won: sum.unpaid,
        block_n: peopleWith(visits, BLOCK_GROUP.codes),
        pt_n: peopleWith(visits, PT_GROUP.codes),
      })
    }
    expect(await loadSunapDay(client, TEST_TODAY)).toBeNull()
  })

  it('AC-14006.3: 업무일지의 비트 칸은 그날 합과 같고, 지출은 수납일지 지출과 같다', async () => {
    const days = openDays(addDays(TEST_TODAY, -62), addDays(TEST_TODAY, -1))
    let short = 0
    for (const date of days) {
      const saved = await loadWorklogDay(client, date)
      if (saved === null) throw new Error(`업무일지가 비었다: ${date}`)
      const { day, bitFields, cash } = saved
      const sum = sumVisits(w.visitsOn(date))
      expect(day).toMatchObject({
        newPatients: String(sum.new),
        returnPatients: String(sum.visits - sum.new),
        totalFee: String(sum.total),
        claimAmount: String(sum.claim),
        cashIn: String(sum.cash),
        cardIn: String(sum.card),
        transferIn: String(sum.transfer),
      })
      expect(bitFields).toHaveLength(8)
      expect(day.memo).not.toBe('')
      // 업무사항 칸(네 줄)을 넘지 않는다: 넘으면 '글이 칸보다 길어서' 경고가 뜬다
      expect(day.memo.split('\n').length).toBeLessThanOrEqual(3)
      for (const line of day.memo.split('\n')) expect(line.length).toBeLessThanOrEqual(16)
      expect(blockedCellKeys(day)).toEqual([])
      const spends = await listSpends(client, date)
      const paid = (kinds: readonly string[]) => add(spends.filter(({ kind }) => kinds.includes(kind)).map(({ amount }) => amount))
      expect(Number(day.spendCash)).toBe(paid(['cash', 'parking']))
      expect(Number(day.spendCard)).toBe(paid(['card']))
      const verdict = cashVerdict(cash!, expectedWon(day, cash!, cash!.floatWon))
      if (verdict.kind !== 'match') {
        short++
        expect(verdict).toMatchObject({ kind: 'short' })
        expect(cash!.reason).not.toBe('')
      }
    }
    // 차이 난 날은 드물게 있다
    expect(short).toBeGreaterThan(0)
    expect(short).toBeLessThan(days.length / 10)
  })

  it('AC-14006.3 · AC-14005.1: ERP 마감 하루 답이 세계와 같고 통로의 검사를 지난다', async () => {
    const settings = readBitSettings((await loadErpSettings(client)).bit)
    const groups = toGroups(settings)
    for (const date of openDays(addDays(TEST_TODAY, -13), TEST_TODAY)) {
      const day = (await demo.ask('closing.day', { date, groups })) as ClosingDay
      expect(isClosingDay(day, date)).toBe(true)
      const visits = w.visitsOn(date)
      const sum = sumVisits(visits)
      const { patients, money } = day
      expect([patients.new, patients.first90, patients.total]).toEqual([sum.new, sum.first90, sum.visits])
      expect(patients.return + patients.ptVisit! + patients.noExamFee).toBe(sum.return)
      expect(patients.ptVisit).toBeGreaterThan(0)
      expect(money).toMatchObject({ total: sum.total, insurer: sum.claim, noncovered: sum.noncovered, cash: sum.cash, card: sum.card, transfer: sum.transfer, unpaidNew: sum.unpaid })
      expect(money.received).toBe(sum.cash + sum.card + sum.transfer)
      expect(add(day.ages.flatMap((age) => [age.new, age.first90, age.return]))).toBe(sum.visits)
      expect(day.groups.map(({ key }) => key)).toEqual(groups.map(({ key }) => key))
      const group = (key: GroupKey) => day.groups.find((item) => item.key === key)!
      expect(group('manual')).toMatchObject({
        patients: peopleWith(visits, ['도수']),
        total: add(visits.flatMap((v) => v.orders.filter((item) => item.code === '도수').map((item) => item.amount))),
        unpaidVisits: 0,
      })
      for (const item of day.groups) expect(item.new + item.first90 + item.return).toBe(item.patients)
      const appts = w.apptsOn(date)
      expect(add(day.reservations.kinds.map((item) => item.total))).toBe(appts.length)
      expect(add(day.reservations.kinds.map((item) => item.visited))).toBe(appts.filter((item) => item.state === 'came').length)
    }
  })
})

describe('ERP 마감', () => {
  it('AC-14005.1: 코드 설정이 채워져 있고 고칠 것이 없다. 고른 코드는 모두 쓰는 처방이다', async () => {
    const saved = (await loadErpSettings(client)).bit
    const settings = readBitSettings(saved)
    expect(settings).toEqual(saved)
    expect(bitProblems(settings)).toEqual([])
    const codes = new Set(DEMO_CODES.map(({ code }) => code))
    for (const code of Object.values(settings.picks).flat()) expect(codes).toContain(code)
    expect(Object.keys(settings.picks).length).toBeGreaterThanOrEqual(8)
  })

  it('AC-14005.1: 씨암 · SONO 규칙과 읽지 않을 처방을 도우미처럼 센다', async () => {
    const date = LAST_OPEN
    const visits = w.visitsOn(date)
    const both = (codes: readonly string[]) => visits.filter((v) => codes.every((code) => v.orders.some((item) => item.code === code)))
    const day = (await demo.ask('closing.day', {
      date,
      groups: [
        { key: 'carm', codes: ['CARM1'], amountPrefixes: ['LA'], amountCodes: [] },
        { key: 'sono', codes: ['sono1'], amountPrefixes: [], amountCodes: ['kk090'] },
        // 같은 진료에 ICT가 있으면 심층열은 세지 않는다
        { key: 'pt', codes: ['MM020'], exclude: [{ code: 'MM020', with: ['MM080'], all: false }] },
      ],
    })) as ClosingDay
    const won = (list: readonly DemoVisit[], fits: (code: string) => boolean) => add(list.flatMap((v) => v.orders.filter((item) => fits(item.code)).map((item) => item.amount)))
    const carm = both(['carm1'])
    const sono = both(['sono1'])
    expect(day.groups[0]).toMatchObject({ patients: carm.length, total: won(carm, (code) => /^LA\d/.test(code)) })
    expect(day.groups[1]).toMatchObject({ patients: sono.length, total: won(sono, (code) => code === 'KK090') })
    expect(day.groups[2]!.patients).toBe(both(['MM020']).length - both(['MM020', 'MM080']).length)
    expect(day.overlap).toMatchObject({ visits: both(['carm1', 'sono1']).length, shared: 0 })
    expect(day.injection).toBeNull()
    expect(day.patients.ptVisit).toBeNull()
    await expect(demo.ask('closing.day', { date: addDays(TEST_TODAY, 1), groups: [] })).rejects.toThrow('E-CLOSING-FUTURE-DATE')
  })

  it('AC-14005.1: 처방 목록과 예약 메모 번호를 주고, 찾기도 된다', async () => {
    const list = (await demo.ask('closing.codes')) as ClosingCodes
    expect(isClosingCodes(list)).toBe(true)
    const year = visitsIn(w, addDays(TEST_TODAY, -365), addDays(TEST_TODAY, -1))
    for (const { code, visits } of list.codes) expect(visits).toBe(peopleWith(year, [code]))
    expect(list.codes.map(({ visits }) => visits)).toEqual(list.codes.map(({ visits }) => visits).sort((a, b) => b - a))
    expect(list.kinds.map(({ name }) => name)).toEqual(['주사치료', '진료(경과)', '도수치료', '체외충격파'])
    const found = await demo.ask('closing.findCodes', { text: '신경차단' })
    expect(isFoundCodes(found)).toBe(true)
    expect(found).toMatchObject({ codes: [{ code: 'LA247' }, { code: 'LA274' }] })
    expect(await demo.ask('closing.findCodes', { text: 'la35' })).toMatchObject({ codes: [{ code: 'LA354' }, { code: 'LA358' }] })
    expect(await demo.ask('closing.findCodes', { text: '없는처방' })).toEqual({ codes: [] })
  })

  it('AC-14005.3: [ERP 열기]는 창을 열지 않고 연 답만 준다', async () => {
    expect(isErpOpened(await demo.ask('erp.open', { job: {} }))).toBe(true)
  })

  it('AC-14004.1: 코드 설정을 고쳐 저장하면 다시 읽은 값이 그것이다', async () => {
    const one = openTestDemo({ world: w, packs: [pack, peers] })
    const before = readBitSettings((await loadErpSettings(one.client)).bit)
    const next = { ...before, picks: { ...before.picks, nail: ['MM101'] } }
    await saveBitErpSettings(one.client, next)
    expect((await loadErpSettings(one.client)).bit).toEqual(next)
  })
})

describe('고치고 저장하기', () => {
  it('AC-14004.1: PC에 둔 마감과 서버의 마감 · 고친 칸이 서로 같다(화면을 열기만 해도 다시 저장되지 않게)', async () => {
    const months = ['2026-10', '2026-11', '2026-12']
    const store = (await demo.ask('store.load', { months })) as { months: Record<string, { sunap: SunapLocalMonth }> }
    const closed = new Map((await listSunapDays(client, w.from, w.today)).map((row) => [row.day, row]))
    let edited = 0
    let late = 0
    for (const day of openDays(addDays(TEST_TODAY, -62), TEST_TODAY)) {
      const local = readLocalDay(store.months[day.slice(0, 7)]!.sunap[day])
      const server = await listSunapShare(client, day)
      expect(local.closedAt ?? null).toBe(closed.get(day)?.closedAt ?? null)
      if (day === TEST_TODAY) expect(local.fixed).toBeUndefined()
      else {
        expect(server.fixed).toEqual({ late: local.late, fixed: local.fixed })
        expect(local.late).toBe(closed.get(day)!.late)
        if (local.late) late++
        // 마감은 그날 마지막 접수 뒤이고 지금보다 앞이다
        const last = w.visitsOn(day).at(-1)!
        expect(Date.parse(local.closedAt!)).toBeGreaterThan(Date.parse(`${day}T${last.time}:00+09:00`))
        expect(Date.parse(local.closedAt!)).toBeLessThan(Date.parse(`${TEST_TODAY}T00:00:00+09:00`))
      }
      const cells = Object.entries(local.edits ?? {}).flatMap(([chart, edit]) => Object.entries(edit).map(([field, value]) => ({ chart, field, value })))
      expect(server.cells).toHaveLength(cells.length)
      expect(server.cells).toEqual(expect.arrayContaining(cells))
      for (const { field, value } of server.cells) expect(shareValue(field, value)).toEqual({ value, held: false })
      expect(local.unsent).toBeUndefined()
      edited += cells.length
    }
    expect(edited).toBeGreaterThan(10)
    expect(late).toBe(1)
  })

  it('AC-14004.1: 마감 · 마감 풀기 · 고친 칸 · 지출 · 설정이 새로 고쳐도 남는다', async () => {
    const storage = new Memory()
    const open = () => openTestDemo({ world: w, packs: [pack, peers], storage }).client
    const first = open()
    const totals = (await loadSunapDay(first, LAST_OPEN))!.totals
    await closeSunapDay(first, TEST_TODAY, totals, false)
    await reopenSunapDay(first, LAST_OPEN)
    await saveSunapCells(first, TEST_TODAY, [{ chart: w.visitsOn(TEST_TODAY)[0]!.chart, field: 'cash', value: 12_000 }])
    const before = await listSpends(first, TEST_TODAY)
    expect(before.length).toBeGreaterThan(1)
    const made = await addSpend(first, TEST_TODAY, { kind: 'cash', memo: '복사 용지', amount: 24_000 })
    if (made === 'blocked') throw new Error('막힌 글')
    await updateSpend(first, made.id, { amount: 25_000 })
    await deleteSpend(first, before[0]!.id)
    const settings = await loadSunapSettings(first)
    await saveSunapSettings(first, { ...settings, ptGroup: null })

    const again = open()
    expect((await loadSunapDay(again, TEST_TODAY))?.totals).toEqual(totals)
    expect(await loadSunapDay(again, LAST_OPEN)).toBeNull()
    expect((await listSunapShare(again, TEST_TODAY)).cells).toContainEqual({ chart: w.visitsOn(TEST_TODAY)[0]!.chart, field: 'cash', value: 12_000 })
    const spends = await listSpends(again, TEST_TODAY)
    expect(spends.map(({ id }) => id)).toEqual([...before.slice(1).map(({ id }) => id), made.id])
    expect(spends.at(-1)).toMatchObject({ memo: '복사 용지', amount: 25_000 })
    expect((await loadSunapSettings(again)).ptGroup).toBeNull()
  })

  it('AC-14004.1: 업무일지를 쓰고 시재를 세면 새로 고쳐도 남는다', async () => {
    const storage = new Memory()
    const open = () => openTestDemo({ world: w, packs: [pack, peers], storage }).client
    const first = open()
    const today = (await loadWorklogDay(first, TEST_TODAY))!
    expect(today.day.memo).not.toBe('')
    expect(today.day.cashIn).toBe('') // 오늘 숫자는 화면이 비트에서 채운다
    await saveWorklogDay(first, TEST_TODAY, { memo: '오후에 소독기 점검', cashIn: '120000' }, ['newPatients'])
    await saveCashFloatSetting(first, 250_000)
    // 자료가 없는 옛날 날짜에도 새로 쓸 수 있다
    await saveWorklogDay(first, '2025-03-04', { memo: '지난 일지' })
    const again = open()
    expect(await loadWorklogDay(again, TEST_TODAY)).toMatchObject({ day: { memo: '오후에 소독기 점검', cashIn: '120000' }, bitFields: ['newPatients'] })
    expect((await loadWorklogDay(again, '2025-03-04'))?.day.memo).toBe('지난 일지')
    expect(await loadCashFloatSetting(again)).toBe(250_000)
  })

  it('AC-14004.1: 수납일지 설정이 채워져 있고 묶음을 찾을 수 있다', async () => {
    const settings = await loadSunapSettings(client)
    const groups = await listStatsRxGroups({ client })
    expect(readKinds(settings.kinds)).toEqual(RSV_KINDS)
    expect([settings.blockGroup, settings.ptGroup]).toEqual([BLOCK_GROUP.id, PT_GROUP.id])
    expect(groups.map(({ id }) => id)).toEqual([BLOCK_GROUP.id, PT_GROUP.id])
  })
})

describe('구글 시트는 잇지 않은 모양', () => {
  it('AC-14005.4: 설정 · 달 파일 · 넣은 기록이 비어 있고 도우미도 주소가 없다고 답한다', async () => {
    expect(await loadGsheetSettings(client)).toEqual({ settings: DEFAULT_GSHEET_SETTINGS, secretTag: null })
    expect(await listGsheetMonths(client)).toEqual([])
    expect(await listGsheetRuns(client, '2026-12-01T00:00:00.000Z')).toEqual([])
    expect(readStatus(await demo.ask('sheet.status'))).toMatchObject({ secretTag: null, bitsheet: false, verified: false, pinned: { url: null, shareWith: [] } })
  })

  it('AC-14005.4: 구글로 나가는 일은 모두 오류 번호로 거절한다(잇기 · 코드 복사 · 넣기)', async () => {
    const settings = { ...DEFAULT_GSHEET_SETTINGS }
    for (const [cmd, args] of [
      ['sheet.code', {}],
      ['sheet.import', {}],
      ['sheet.link', { url: 'https://script.google.com/macros/s/EXAMPLE/exec', shareWith: [] }],
      ['sheet.months', { settings, months: ['2026-12'] }],
      ['sheet.fill', { day: TEST_TODAY, mode: 'fillEmpty', auto: false, settings }],
    ] as const) {
      await expect(demo.ask(cmd, args), cmd).rejects.toThrow(/^E-GSHEET-/)
    }
    expect(await demo.ask('sheet.ping', { settings })).toEqual({ v: 1, ok: false, code: 'E-GSHEET-NOURL' })
  })

  it('AC-14005.4: 설정 화면이 고를 목록은 있고, 설정을 저장해도 이어진 것이 되지 않는다', async () => {
    const list = readCatalog(await demo.ask('sheet.catalog', {}))
    expect(list?.depts.length).toBeGreaterThan(0)
    expect(list?.rx.length).toBeGreaterThan(20)
    const one = openTestDemo({ world: w, packs: [pack, peers] })
    await saveGsheetSettings(one.client, { ...DEFAULT_GSHEET_SETTINGS })
    expect((await loadGsheetSettings(one.client)).secretTag).toBeNull()
  })
})
