import { beforeAll, describe, expect, it } from 'vitest'
import { addDays, diffDays, monthOf } from '@/lib/analytics/dates'
import { createMemoEngine, validatePhrases, type Phrases } from '@/lib/precheck/memo'
import { noteHoles, visitExtra } from '@/lib/precheck/extras'
import { valueAt } from '@/lib/precheck/memo/autoFields'
import { firstDone } from '@/lib/precheck/memo/autoState'
import { bitMemoOf, compareMemo, readBitMemos } from '@/lib/precheck/memoCompare'
import { checkSam } from '@/lib/precheck/sam/check'
import { readFolder, readPicked } from '@/lib/precheck/sam/folder'
import { parseSam } from '@/lib/precheck/sam/parse'
import { shapeClaimMonth } from '@/lib/precheck/shape'
import { readDayCounts } from '@/lib/storage/claimCounts'
import { closeDays, readClosedDays, reopenDays } from '@/lib/storage/claimDayCloses'
import { readClaimNoteCodes, saveClaimNoteCodes } from '@/lib/storage/claimNoteCodes'
import { readHospitalSettings, readInputMode, readRuleSettings, saveInputMode, writeHospitalSettings, writeRuleSettings } from '@/lib/storage/claimSettings'
import { readMemoAuto, revertMemoAuto } from '@/lib/storage/memoAuto'
import { readMemoBook } from '@/lib/storage/memoBook'
import { readSamSettings, saveSamSettings } from '@/lib/storage/samSettings'
import type { CheckView, ClaimMonth } from '@/types/precheck'
import type { SamFile } from '@/types/sam'
import { checkMonth } from '@/workers/precheck/jobs'
import { loadTables } from '@/workers/precheck/tables'
import { openTestDemo, TEST_TODAY as TODAY, type TestDemo } from '../../helper/kit.test.data'
import type { DemoWorld } from '../../types'
import { makeWorld, visitsIn } from '../../world'
import { pack } from './index'

// 청구 · SAM점검 묶음(specs/demo TASK-6). 진짜 청구 계산(lib/precheck)과 진짜 저장 함수(lib/storage)가 묶음의 답을 읽는다

const PERIOD = { from: addDays(TODAY, -3), to: TODAY }
const open = () => openTestDemo({ world: w, packs: [pack] })

let w: DemoWorld
let demo: TestDemo
let tables: Extract<Awaited<ReturnType<typeof loadTables>>, { ok: true }>['value']
let month: ClaimMonth
let phrases: Phrases
let view: CheckView
/** 진짜 청구 Worker의 점검(규칙 + 메모) */
const check = async (what: ClaimMonth) => checkMonth(what, tables, await readRuleSettings(demo.client), { phrases })
beforeAll(async () => {
  w = makeWorld(TODAY)
  demo = open()
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
  month = shapeClaimMonth(await demo.ask('claim.month', PERIOD))
  phrases = (await readHospitalSettings(demo.client))!.phrases as Phrases
  view = await check(month)
}, 60_000)

describe('AC-14005.1 비트 원본 답', () => {
  it('AC-14005.1: claim.dates가 진료한 날마다 진료 수를 주고 세계의 내원 수와 같다', async () => {
    const { days } = (await demo.ask('claim.dates', { from: addDays(TODAY, -30), to: TODAY })) as { days: { date: string; visits: number; memoInBit: number }[] }
    expect(days.length).toBeGreaterThan(20)
    for (const day of days) expect([day.date, day.visits]).toEqual([day.date, w.visitsOn(day.date).length])
    expect(days.at(-1)).toMatchObject({ date: TODAY, memoInBit: 0 })
    expect(days[0].memoInBit).toBeGreaterThan(5)
  })

  it('AC-14005.1: claim.month를 진짜 청구 Worker 검사가 빠짐없이 받는다', () => {
    const visits = visitsIn(w, PERIOD.from, PERIOD.to)
    expect(month.visits.length).toBe(visits.length)
    const lines = month.visits.flatMap((visit) => visit.hints)
    expect(new Set(lines)).toEqual(new Set(['subj', 'exam', 'dx', 'plan'])) // 머리말을 읽어 갈래가 나뉜다
    expect(month.visits.every((visit) => visit.dx.length > 0 && visit.rx.length > 0)).toBe(true)
    expect(month.history.size).toBeGreaterThan(100)
  })

  it('AC-14005.1: 점검 결과에 확인필요 · 알림 · 참고가 골고루 있고 한 종류가 다 채우지 않는다', () => {
    const byGrade = (grade: string) => view.groups.filter((group) => group.grade === grade)
    expect(byGrade('확인필요').length).toBeGreaterThanOrEqual(2)
    expect(byGrade('알림').length).toBeGreaterThanOrEqual(2)
    expect(byGrade('참고').length).toBeGreaterThanOrEqual(1)
    const all = view.groups.reduce((sum, group) => sum + group.visitKeys.length, 0)
    for (const group of view.groups) expect([group.title, group.visitKeys.length <= all / 2]).toEqual([group.title, true])
    expect(view.totals.hi + view.totals.mid + view.totals.lo).toBeLessThan(view.visits.length / 2)
  })

  it('AC-14005.1: 메모마다 [코드 확인]이 붙지 않고, 부위를 물어야 하는 메모가 하나쯤 있다', () => {
    const memos = view.visits.flatMap(({ memo }) => (memo?.hasMemo ? [memo.text] : []))
    expect(view.defaultPhrases).toBeUndefined()
    expect(memos.length).toBeGreaterThan(20)
    expect(memos.filter((text) => text.includes('코드 확인'))).toEqual([])
    const holes = memos.filter((text) => /\[[^\]]*확인\]/.test(text))
    expect(holes.length).toBeGreaterThanOrEqual(1)
    expect(holes.length).toBeLessThan(memos.length / 5)
  })

  it('AC-14005.1: claim.memos로 읽은 비트 메모가 우리 메모와 견줘져 같음 · 다름 · 비트에 없음이 섞인다', async () => {
    const wide = { from: addDays(TODAY, -24), to: TODAY }
    const wideMonth = shapeClaimMonth(await demo.ask('claim.month', wide))
    const read = readBitMemos(await demo.ask('claim.memos', wide))
    if (!read.ok) throw new Error(read.code)
    const found = new Map<string, number>()
    for (const { memo, ...visit } of (await check(wideMonth)).visits) {
      if (!memo?.hasMemo) continue
      const how = compareMemo(memo.text, bitMemoOf(read.value, visit))
      found.set(how, (found.get(how) ?? 0) + 1)
    }
    expect([...found.keys()].sort()).toEqual(['같음', '다름', '비트에 없음'])
    expect(found.get('같음')!).toBeGreaterThan(found.get('다름')! * 3)
  }, 30_000)

  it('AC-14005.1: 기간이 틀리면 도우미처럼 거절한다', async () => {
    await expect(demo.ask('claim.memos', { from: TODAY, to: addDays(TODAY, -1) })).rejects.toThrow()
  })
})

describe('AC-18509.3 AC-18502.1 청구메모와 함께 넣을 특정내역 · 상병(specs/dx-input)', () => {
  const wide = { from: addDays(TODAY, -24), to: TODAY }

  it('AC-18504.1 AC-18509.3: claim.month에 의료급여 내원번호가 있고, 그 환자만 보호환자다', async () => {
    const { visits, medicaid } = shapeClaimMonth(await demo.ask('claim.month', wide))
    const poor = visitsIn(w, wide.from, wide.to).filter((visit) => /^의료급여/.test(w.patient(visit.chart)!.insurance)).map((visit) => visit.key)
    expect(poor.length).toBeGreaterThan(0)
    expect(poor.length).toBeLessThan(visits.length / 5)
    expect([...medicaid!].sort()).toEqual([...poor].sort())
  })

  it('AC-18502.1 AC-18502.3 AC-18509.3: 정한 처방 칸이 비트에 이미 있는 진료와 아직 적을 진료로 섞여 있다', async () => {
    const { visits, lineNotes, medicaid } = shapeClaimMonth(await demo.ask('claim.month', wide))
    const codes = await readClaimNoteCodes(demo.client)
    const notes = visits.flatMap((visit) => visitExtra({ visit, medicaid: medicaid!.has(visit.key), codes, picks: [], drafts: new Map(), done: new Map(), inBit: lineNotes!.get(visit.key), dxName: () => '' }).notes)
    expect(notes.filter((note) => note.inBit !== undefined).length).toBeGreaterThan(5)
    expect(notes.filter((note) => note.inBit === undefined).length).toBeGreaterThan(0)
    for (const visit of visits) if (visit.date === TODAY) expect(lineNotes!.has(visit.key)).toBe(false) // 오늘은 아직 넣기 앞이다
  })

  it('AC-18511.3 AC-18509.3: 도수치료에 문구가 있어, 아직 안 적은 진료에 차트대로 만든 글이 나온다', async () => {
    const { visits, lineNotes } = shapeClaimMonth(await demo.ask('claim.month', wide))
    const [row] = await readClaimNoteCodes(demo.client)
    const engine = createMemoEngine(phrases, {})
    const texts = visits.filter((visit) => visit.rx.some((line) => line.code === row.code) && !lineNotes!.has(visit.key)).map((visit) => engine.noteText(visit, { ...row, tpl: row.tpl! }))
    expect(texts.length).toBeGreaterThan(0)
    const whole = texts.filter((text) => noteHoles(text).length === 0)
    expect(whole.length).toBeGreaterThan(texts.length / 2)
    for (const text of whole) expect(text).toMatch(/^[가-힣]+부? ?.*통증과 관절 운동 범위 제한으로 도수치료 \d+회차 시행함\.$/)
  })

  it('AC-18511.2: 문구가 든 처방 100개도 받는다', async () => {
    const there = open()
    const many = Array.from({ length: 100 }, (_, i) => ({ code: `C${i}`, name: '가'.repeat(30), tpl: '가'.repeat(350) }))
    await saveClaimNoteCodes(there.client, () => many)
    expect(await readClaimNoteCodes(there.client)).toEqual(many)
  })

  it('AC-18501.4 AC-18509.3: 비트에 특정내역이 있는데 목록에 없는 처방이 하나 있다', async () => {
    const { lineNotes } = shapeClaimMonth(await demo.ask('claim.month', wide))
    const codes = (await readClaimNoteCodes(demo.client)).map(({ code }) => code)
    const known = new Set([...lineNotes!.values()].flatMap((mine) => [...mine.keys()]))
    expect([...known].filter((code) => !codes.includes(code))).toHaveLength(1)
  })

  it('AC-18501.1 AC-18509.3: 처방코드를 더하고 지우면 남고, SAM점검 짝은 그대로다', async () => {
    const there = open()
    const before = await readClaimNoteCodes(there.client)
    expect(before.map(({ code }) => code)).toEqual(['도수'])
    await saveClaimNoteCodes(there.client, (now) => [...now, { code: 'eb422', name: '가짜 처방' }])
    expect(await readClaimNoteCodes(there.client)).toEqual([...before, { code: 'eb422', name: '가짜 처방' }])
    expect((await readSamSettings(there.client)).pairs.length).toBeGreaterThan(0)
    await saveClaimNoteCodes(there.client, () => [])
    expect(await readClaimNoteCodes(there.client)).toEqual([])
  })
})

describe('AC-14005.1 어디까지 했나', () => {
  it('AC-14005.1: 날짜 목록에 끝난 날 · 하던 날 · 사람이 완료로 바꾼 날이 섞여 있고 오늘은 아직이다', async () => {
    const counts = await readDayCounts(demo.client, addDays(TODAY, -60), TODAY)
    const closes = await readClosedDays(demo.client)
    const left = counts.filter((day) => day.entered < day.need_memo)
    expect(counts.length - left.length).toBeGreaterThan(30)
    expect(closes.length).toBe(2)
    for (const { visit_date } of closes) expect(left.map((day) => day.visit_date)).toContain(visit_date)
    const doing = left.filter((day) => !closes.some((close) => close.visit_date === day.visit_date))
    expect(doing.length).toBeGreaterThanOrEqual(2)
    for (const day of doing) {
      expect(diffDays(day.visit_date, TODAY)).toBeLessThanOrEqual(3)
      expect(day.entered).toBeGreaterThan(0)
    }
    expect(counts.some((day) => day.visit_date === TODAY)).toBe(false)
  })

  it('AC-14005.1: 메모가 필요한 수는 진짜 메모 계산과 같다', async () => {
    const counts = new Map((await readDayCounts(demo.client, addDays(TODAY, -10), TODAY)).map((day) => [day.visit_date, day.need_memo]))
    const need = new Map<string, number>()
    for (const { date, memo } of view.visits) need.set(date, (need.get(date) ?? 0) + (memo?.hasMemo ? 1 : 0))
    for (const [date, count] of need) if (date !== TODAY) expect([date, counts.get(date)]).toEqual([date, count])
  })

  it('AC-14005.1: 그 PC에 두던 완료 표시와 고치던 메모가 이 기간에 섞여 있다', async () => {
    const saved = (await demo.ask('store.load', { months: [monthOf(TODAY)] })) as { months: Record<string, { drafts: Record<string, string>; done: Record<string, string | boolean> }> }
    const { drafts, done } = saved.months[monthOf(TODAY)]
    const here = new Set(month.visits.map((visit) => visit.key))
    expect(Object.keys(done).filter((key) => here.has(key)).length).toBeGreaterThan(0)
    expect(Object.keys(drafts).filter((key) => here.has(key))).toHaveLength(1)
    for (const text of Object.values(drafts)) expect(text).toMatch(/^◈/)
  })

  it('AC-14005.1: 날짜를 완료로 바꾸고 되돌리면 남는다', async () => {
    const mine = open()
    const day = addDays(TODAY, -1)
    await closeDays(mine.client, [TODAY, day])
    expect((await readClosedDays(mine.client)).map((row) => row.visit_date)).toEqual(expect.arrayContaining([TODAY, day]))
    await reopenDays(mine.client, [TODAY])
    expect((await readClosedDays(mine.client)).map((row) => row.visit_date)).not.toContain(TODAY)
  })
})

describe('AC-14005.1 청구 설정', () => {
  it('AC-14005.1: 병원 문구가 앱 검사를 지나고 이 의원 처방을 모두 안다', () => {
    const check = validatePhrases(phrases)
    expect(check).toMatchObject({ ok: true })
    const codes = new Set(month.visits.flatMap((visit) => visit.rx.map((rx) => rx.code)))
    expect([...codes].filter((code) => phrases.CODEMAP[code] === undefined)).toEqual([])
  })

  it('AC-14005.1: 규칙 · 상병 연결표 · 병원 문구 · 입력 방식을 고치면 남는다', async () => {
    const mine = open()
    const rules = await readRuleSettings(mine.client)
    await writeRuleSettings(mine.client, rules, { ...rules, off: [...rules.off, 'PH-18'] })
    expect((await readRuleSettings(mine.client)).off).toContain('PH-18')
    const hospital = (await readHospitalSettings(mine.client))!
    expect(hospital.dxLinks.length).toBeGreaterThan(3)
    const changed = structuredClone(hospital.phrases) as Phrases
    changed.CODEMAP.MM410.memo = '어깨 수압팽창술 시행.'
    await writeHospitalSettings(mine.client, { phrases: changed, dxLinks: hospital.dxLinks.slice(1) })
    const read = (await readHospitalSettings(mine.client))!
    expect((read.phrases as Phrases).CODEMAP.MM410.memo).toBe('어깨 수압팽창술 시행.')
    expect(read.dxLinks).toHaveLength(hospital.dxLinks.length - 1)
    const { hospitalId, mode } = (await readInputMode(mine.client))!
    expect(mode).toBe('date')
    await saveInputMode(mine.client, hospitalId, 'code')
    expect((await readInputMode(mine.client))!.mode).toBe('code')
  })

  it('AC-14005.1: 저절로 맞춘 기록이 앱 검사를 지나고, 되돌리면 그 문구가 앞 글로 돌아간다', async () => {
    const mine = open()
    const state = await readMemoAuto(mine.client)
    if (state === null || state === 'broken') throw new Error(`기록이 ${state}`)
    expect(firstDone(state, TODAY)).toBe(true) // 처음 만들기를 다시 하지 않는다
    expect(state.changes.length).toBeGreaterThanOrEqual(2)
    for (const change of state.changes) expect(valueAt(phrases, change.edits[0].path)).toEqual(change.after)
    const change = state.changes.find((item) => item.kind === 'line')!
    const undone = await revertMemoAuto(mine.client, change.id)
    expect(typeof undone).toBe('object')
    expect(valueAt((await readHospitalSettings(mine.client))!.phrases as Phrases, change.edits[0].path)).toBe(change.before)
  })

  it('AC-14005.1: 지난 메모 한 장이 앱 검사를 지나고 글이 여럿 있다', async () => {
    const saved = (await readMemoBook(demo.client))!
    expect(saved.book.memoVisits).toBeGreaterThan(300)
    expect(saved.book.groups.length).toBeGreaterThan(5)
    for (const { memos } of saved.book.groups) for (const { t } of memos) expect(t).not.toMatch(/○|20\d\d-\d\d-\d\d/)
  })
})

describe('AC-14005.1 SAM점검', () => {
  const list = async () => readFolder(await demo.ask('sam.latest'))!
  const file = async (id: string): Promise<SamFile> => {
    const picked = await demo.ask('sam.latest', { pick: id })
    return parseSam(readPicked(picked)!)!
  }

  it('AC-14005.1: 청구 파일 목록에 아직 안 보낸 지난달 셋과 보낸 파일이 있다', async () => {
    const folder = await list()
    expect(folder.found).toBe(true)
    const fresh = folder.files.filter((item) => item.place === 'new')
    expect(fresh.map((item) => item.kind)).toEqual(['건강보험', '의료급여', '자동차보험'])
    expect(new Set(fresh.map((item) => item.month))).toEqual(new Set(['202611']))
    expect(folder.files.filter((item) => item.place === 'sent').length).toBeGreaterThanOrEqual(3)
    for (const item of folder.files) expect(item.at.slice(0, 10) < TODAY).toBe(true)
  })

  it('AC-14005.1: 고른 파일의 바이트를 진짜 점검이 읽어 등급이 섞인 결과가 나온다', async () => {
    const fresh = (await list()).files.filter((item) => item.place === 'new')
    const files = await Promise.all(fresh.map((item) => file(item.id)))
    files.forEach((read, i) => {
      expect(read.claims.length).toBe(fresh[i].claims)
      expect(read.claims.length).toBeGreaterThan(50)
      for (const claim of read.claims) expect(claim.name).toMatch(/^[가-힣]○[가-힣]$/)
    })
    const result = checkSam(files, tables, { off: [], on: [], grade: [] }, await readSamSettings(demo.client))
    expect(new Set(result.groups.map((group) => group.grade))).toEqual(new Set(['확인필요', '알림', '참고']))
    expect(result.groups.length).toBeGreaterThan(6)
    // 걸린 명세서가 몇백 건씩 한 줄로 몰리지 않는다
    for (const group of result.groups) expect([group.title, group.hits.length < 120]).toEqual([group.title, true])
  }, 30_000)

  it('AC-14006.1: 주민번호 자리는 있을 수 없는 값이다', async () => {
    const { data } = (await demo.ask('sam.latest', { pick: (await list()).files[0].id })) as { data: string }
    const numbers = atob(data).match(/999999\d{7}/g) ?? []
    expect(numbers.length).toBeGreaterThan(1000)
    for (const number of numbers) expect(number[6]).toBe('0') // 성별 자리 0은 쓰지 않는 값이고 99월 99일도 없다
  })

  it('AC-14005.1: 폴더에 없는 번호는 E-SAM-GONE이다', async () => {
    await expect(demo.ask('sam.latest', { pick: 'ffffffffffffffff' })).rejects.toThrow(/E-SAM-GONE/)
  })

  it('AC-14005.1: 우리 의원 짝을 더하면 남는다', async () => {
    const mine = open()
    await saveSamSettings(mine.client, (now) => ({ ...now, pairs: [...now.pairs, { code: 'MM410', dx: ['M750'], mode: 'ok' }] }))
    expect((await readSamSettings(mine.client)).pairs.some((pair) => pair.code === 'MM410')).toBe(true)
  })
})

describe('AC-14006.1 청구 묶음의 글', () => {
  it('AC-14006.1: 전화 · 주민번호 · 메일 · 병원 이름 모양이 없다', () => {
    const text = JSON.stringify(Object.entries(pack.tables!(w)).map(([name, rows]) => [name, rows]))
    expect(text.length).toBeGreaterThan(30_000)
    expect(text.match(/(?<!\d)\d{6}[-\s]?[1-8]\d{6}(?!\d)/g)).toBeNull()
    expect(text.match(/(?<!\d)0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g)).toBeNull()
    expect(text.match(/[\w.+-]+@[\w-]+\.\w+/g)).toBeNull()
    expect(text.match(/[가-힣]+(정형외과|통증의학과|의원|병원|한의원)/g)).toBeNull()
  })
})

describe('AC-14006.2 다른 날 열어도', () => {
  // 일요일 · 달의 첫날 · 해가 바뀐 뒤
  it.each(['2026-12-20', '2027-01-01', '2027-03-02'])('AC-14006.2: %s에도 할 일이 남은 날과 끝난 날이 섞이고, 저장된 줄이 앱 검사를 지난다', async (today) => {
    const there = openTestDemo({ today, packs: [pack] })
    const counts = await readDayCounts(there.client, addDays(today, -60), today)
    const closed = (await readClosedDays(there.client)).map((row) => row.visit_date)
    const left = counts.filter((day) => day.entered < day.need_memo && !closed.includes(day.visit_date))
    expect(left.length).toBeGreaterThanOrEqual(1)
    expect(counts.length - left.length).toBeGreaterThan(30)
    expect(closed).toHaveLength(2)
    expect((await readMemoBook(there.client))!.book.groups.length).toBeGreaterThan(5)
    expect(await readMemoAuto(there.client)).toMatchObject({ on: true })
    const { files } = readFolder(await there.ask('sam.latest'))!
    for (const { at, month: claimed } of files) expect([at.slice(0, 10) < today, claimed! < today.slice(0, 7).replace('-', '')]).toEqual([true, true])
  }, 30_000)
})

describe('AC-14005.1 속도', () => {
  it('AC-14005.1: 표 하나를 처음 만드는 데 오래 걸리지 않는다', () => {
    const fresh = makeWorld(TODAY)
    visitsIn(fresh, addDays(TODAY, -400), TODAY) // 한 해 내원을 펼치는 값은 세계의 것이다
    const given = pack.tables!(fresh)
    const slow = Object.keys(given).flatMap((name) => {
      const from = performance.now()
      void given[name]
      const took = performance.now() - from
      return took > 2_000 ? [`${name} ${Math.round(took)}ms`] : []
    })
    expect(slow).toEqual([])
  }, 30_000)
})
