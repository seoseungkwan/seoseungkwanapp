import { beforeAll, describe, expect, it } from 'vitest'
import { fakeSam, type FakeClaim } from '../../../../fixtures/precheck/make-fake-sam'
import { NO_SETTINGS } from '@/lib/precheck/rules/engine'
import { loadTables } from '@/workers/precheck/tables'
import type { RuleSettings, Tables } from '@/types/precheck'
import type { SamResult, SamSettings } from '@/types/sam'
import { checkSam } from './check'
import { EXAMS } from './exams'
import { parseSam } from './parse'
import { SITE_PAIRS } from './sites'

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error('표를 못 불렀다')
  tables = loaded.value
})
const NONE: SamSettings = { pairs: [], cuts: [] }
const read = (claims: FakeClaim[], form: 'H010' | 'H011' | 'C010' = 'H010', billNo?: string) => parseSam(fakeSam(claims, form, { billNo }))!
const check = (claims: FakeClaim[], sam: SamSettings = NONE, form: 'H010' | 'C010' = 'H010', settings: RuleSettings = NO_SETTINGS) => checkSam([read(claims, form)], tables, settings, sam)
const group = (result: SamResult, id: string) => result.groups.find((item) => item.id === id)
let count = 0
const person = (over: Partial<FakeClaim>): FakeClaim => {
  count++
  return { name: `가상환자${String(count).padStart(2, '0')}`, rrn: `900101${1000000 + count}`, date: '20261207', dx: [['M170', '1']], items: [{ code: 'AA254', price: 13000 }], ...over }
}
const KNEE = { items: [{ code: 'KK090', price: 12000 }, { code: 'LA274', price: 30000 }] }

describe('청구 파일 점검', () => {
  it('AC-13002.1 진찰료만 있는 깨끗한 명세서는 걸리지 않는다(차트 글이 없다고 걸지 않음)', () => {
    const result = check([person({})])
    expect(result.groups).toEqual([])
    expect(result.claims).toEqual({})
    expect(result.kinds).toEqual([{ kind: '건강보험', claims: 1, amt: 13000 }])
    expect(result.rules.used).toBeGreaterThan(100)
    expect(result.rules.skipped).toBeGreaterThan(10)
  })

  it("AC-13002.2 부위 글이 없으면 '알림'까지만이고 같은 부위인지 확인하라고 붙인다", () => {
    const hit = group(check([person(KNEE)]), 'LA-23')!
    expect(hit.grade).toBe('알림')
    expect(hit.hits[0].detail).toContain('같은 부위인지 확인하세요')
  })

  it('AC-13002.2 특정내역에 부위가 있으면 규칙표 등급 그대로다', () => {
    const hit = group(check([person({ ...KNEE, memos: ['우측 무릎 관절강내 주사, 우측 무릎 통증으로 차단'] })]), 'LA-23')!
    expect(hit.grade).toBe('확인필요')
    expect(hit.hits[0].detail).not.toContain('같은 부위인지')
  })

  it('AC-13005.3 걸린 글의 부위는 우리말이고 차트 대신 특정내역이라고 쓴다', () => {
    const hit = group(check([person({ items: [{ code: 'C8140010', price: 30000 }], memos: ['우측 무릎 aspiration'] })]), 'IJ-09')!
    expect(hit.hits[0].detail).toContain('특정내역 무릎')
    expect(hit.hits[0].detail).not.toMatch(/knee|차트/)
  })

  it('AC-13002.9 U항으로 옮기라는 규칙은 규칙표 등급 그대로이고, 이미 U항인 줄은 걸리지 않는다', () => {
    const both = [{ code: 'MM085', price: 5000 }, { code: 'MM080', price: 4000 }]
    const hit = group(check([person({ items: both })]), 'PH-07')!
    expect(hit.grade).toBe('확인필요')
    expect(JSON.stringify(hit)).not.toContain('U항 처리 확인')
    expect(hit.amt).toBe(9000)
    expect(group(check([person({ items: [both[0], { ...both[1], hang: 'U' }] })]), 'PH-07')).toBeUndefined()
  })

  it("AC-13002.3 단하지 부목에 어깨 상병뿐이면 '알림'으로 걸린다", () => {
    const result = check([person({ dx: [['M750', '1']], items: [{ code: 'T6154', price: 25000 }] }), person({ dx: [['S934', '1']], items: [{ code: 'T6154', price: 25000 }] })])
    const hit = group(result, 'site:splint-shank')!
    expect(hit).toMatchObject({ grade: '알림', amt: 25000 })
    expect(hit.hits).toHaveLength(1)
    expect(hit.hits[0]).toMatchObject({ codes: ['T6154'], amt: 25000 })
    expect(hit.hits[0].detail).toContain('단하지')
  })

  it("AC-13002.4 병원이 더한 짝: 상병이 없으면 '확인 필요', 있으면 안 걸린다", () => {
    const sam: SamSettings = { pairs: [{ code: 'MM301', dx: ['M50', 'M51'], mode: 'need' }], cuts: [] }
    const items = [{ code: 'MM301', price: 8000 }]
    const result = check([person({ items }), person({ items, dx: [['M512', '1']] })], sam)
    expect(group(result, 'NEED:MM301')).toMatchObject({ grade: '확인필요', amt: 8000 })
    expect(group(result, 'NEED:MM301')!.hits).toHaveLength(1)
    // 있어야 할 상병을 실어야 화면이 '실제로 있는 상병일 때만'을 함께 보인다. 넣으라고 권하지 않는다
    expect(group(result, 'NEED:MM301')!.need!.dx.map((item) => item.code)).toEqual(['M50', 'M51'])
    expect(group(result, 'NEED:MM301')!.need!.dx.every((item) => item.name)).toBe(true)
    expect(group(result, 'NEED:MM301')!.message).not.toMatch(/넣/)
  })

  it("AC-13002.4 병원이 더한 '이 상병이면 괜찮음': 그 처방의 상병 알림만 빠진다", () => {
    const claims = [person({ dx: [['M750', '1']], items: [{ code: 'T6154', price: 25000 }, { code: 'MM085', price: 5000 }, { code: 'MM080', price: 4000 }] })]
    const ok = check(claims, { pairs: [{ code: 'T6154', dx: ['M75'], mode: 'ok' }], cuts: [] })
    expect(group(ok, 'site:splint-shank')).toBeUndefined()
    expect(group(ok, 'PH-07')).toBeDefined()
    expect(group(check(claims, { pairs: [{ code: 'T6154', dx: ['M17'], mode: 'ok' }], cuts: [] }), 'site:splint-shank')).toBeDefined()
  })

  it('AC-13002.5 깎인 처방: 주상병까지 같으면 알림, 상병을 모르면 참고, 다르면 안 걸린다', () => {
    const items = [{ code: 'MM302', price: 11000 }]
    const cut = (dx3: string) => check([person({ items })], { pairs: [], cuts: [{ code: 'MM302', reason: '의학적 타당성', dx3, n: 3, amt: 33000, day: '2026-12-01' }] })
    expect(group(cut('M17'), 'CUT:MM302')).toMatchObject({ grade: '알림', amt: 11000 })
    expect(group(cut('M17'), 'CUT:MM302')!.hits[0].detail).toContain('의학적 타당성')
    expect(group(cut(''), 'CUT:MM302')).toMatchObject({ grade: '참고' })
    expect(group(cut('M54'), 'CUT:MM302')).toBeUndefined()
  })

  it('AC-13002.6 등급 차례, 같은 등급이면 금액이 큰 묶음 먼저. 묶음 안도 큰 금액 먼저', () => {
    const result = check(
      [
        person({ items: [{ code: 'MM085', price: 1000 }, { code: 'MM080', price: 1000 }] }),
        person({ items: [{ code: 'MM085', price: 2000 }, { code: 'MM080', price: 2000 }] }),
        person({ items: [{ code: 'MM301', price: 90000 }] }),
        person({ dx: [['M750', '1']], items: [{ code: 'T6154', price: 500000 }] }),
      ],
      { pairs: [{ code: 'MM301', dx: ['M50'], mode: 'need' }], cuts: [] },
    )
    expect(result.groups.map((item) => item.id)).toEqual(['NEED:MM301', 'PH-07', 'site:splint-shank'])
    expect(group(result, 'PH-07')!.hits.map((hit) => hit.amt)).toEqual([4000, 2000])
  })

  it('AC-13002.7 설정에서 끈 규칙은 안 돌고 바꾼 등급은 그대로 쓴다', () => {
    const claims = [person({ items: [{ code: 'MM085', price: 1000 }, { code: 'MM080', price: 1000 }] })]
    expect(group(check(claims, NONE, 'H010', { off: ['PH-07'], on: [], grade: {} }), 'PH-07')).toBeUndefined()
    expect(group(check(claims, NONE, 'H010', { off: [], on: [], grade: { 'PH-07': '참고' } }), 'PH-07')!.grade).toBe('참고')
    expect(group(check([person(KNEE)], NONE, 'H010', { off: [], on: [], grade: { 'LA-23': '확인필요' } }), 'LA-23')!.grade).toBe('확인필요')
  })

  it('AC-13002.8 자동차보험: U항 규칙은 안 돌고 같은 부위 주사 + 물리치료 규칙이 돈다', () => {
    const items = [{ code: 'KK090', price: 12000 }, { code: 'MM085', price: 5000 }, { code: 'MM080', price: 4000 }, { code: 'MM010', price: 900 }]
    const car = check([person({ items })], NONE, 'C010')
    expect(group(car, 'PH-07')).toBeUndefined()
    expect(group(car, 'PH-01')).toBeUndefined()
    expect(group(car, 'PH-02')).toMatchObject({ grade: '알림' })
    expect(car.claims[car.groups[0].hits[0].claim].kind).toBe('자동차보험')
  })

  it('AC-13002.8 자동차보험의 지난 기록은 건강보험 간격 규칙에 섞이지 않는다', () => {
    const injected = { items: [{ code: 'KK090', price: 12000 }, { code: '643300300', price: 900 }], memos: ['우측 무릎 트리암 주사'] }
    const steroid = [...Object.entries(tables.drugInfo.map)].find(([code, info]) => /triamcinolone/i.test(String(info[2])) && /BIJ$/.test(String(info[1])) && code)![0]
    injected.items[1].code = steroid
    const same = { ...person({}), ...injected }
    const before = { ...same, date: '20261201' }
    expect(group(checkSam([read([same]), read([before], 'H010', '2026110001')], tables, NO_SETTINGS, NONE), 'IJ-01')).toBeDefined()
    expect(group(checkSam([read([same]), read([before], 'C010')], tables, NO_SETTINGS, NONE), 'IJ-01')).toBeUndefined()
  })

  it("AC-13006.1 위장약에 위장 상병이 없으면 성분마다 한 묶음으로 '알림'이 걸리고 있어야 할 상병을 싣는다", () => {
    const rx = { code: '669502030', price: 0 }
    const result = check([person({ items: [rx] }), person({ items: [rx], dx: [['M170', '1'], ['K219', '2']] }), person({ items: [{ ...rx, hang: 'U' }] })])
    const hit = group(result, 'drug:rabeprazole')!
    expect(hit).toMatchObject({ grade: '알림', need: { from: '허가사항' } })
    expect(hit.hits).toHaveLength(1)
    expect(hit.need!.dx.map((item) => item.code)).toContain('K21')
    expect(hit.hits[0].detail).not.toContain('배제된')
  })

  it('AC-13006.1 맞는 상병이 배제된 상병으로만 들어 있으면 그 까닭을 함께 적는다', () => {
    const result = check([person({ items: [{ code: '669502030', price: 0 }], dx: [['M170', '1'], ['K219', '3']] })])
    expect(group(result, 'drug:rabeprazole')!.hits[0].detail).toContain('맞는 상병(K219)이 배제된 상병으로만 들어 있어요')
  })

  const drugCode = (pattern: RegExp) => Object.entries(tables.drugInfo.map).find(([, info]) => pattern.test(String(info[2])))![0]

  it('AC-13006.1 급여기준이 허가보다 좁은 약은 급여되는 쓰임만 보이고 전액 본인부담인지 묻는다', () => {
    const items = [{ code: drugCode(/^celecoxib 0\.2g$/i), price: 0 }]
    const hit = group(check([person({ items, dx: [['S134', '1']] })]), 'drug:celecoxib')!
    expect(hit.title).toContain('급여기준에 맞는 상병이 없음')
    expect(hit.message).toContain('전액 본인부담')
    expect(hit.message).not.toMatch(/수술|월경통/)
  })

  it('AC-13006.1 프레가발린 · 가바펜틴은 고시 목록의 상병만 맞는 것으로 본다. 신경뿌리병증 · 좌골신경통 · 상세불명 신경통은 걸린다', () => {
    const formCode = (name: RegExp, form: string) => Object.entries(tables.drugInfo.map).find(([, info]) => name.test(String(info[2])) && String(info[1]).endsWith(form))![0]
    const caught = (code: string, dx: string) => check([person({ out: [{ code }], dx: [[dx, '1']] })]).groups.map((item) => item.id).find((id) => /^drug:(pre)?gaba/.test(id)) ?? ''
    const capsule = formCode(/^pregabalin 75mg$/i, 'ACH')
    const slow = formCode(/^pregabalin 75mg$/i, 'ATR')
    const gaba = formCode(/^gabapentin 0\.3g$/i, 'ACH')
    for (const bad of ['M5416', 'M501', 'M511', 'M4726', 'M5436', 'M5446', 'M7929', 'G560', 'M5456', 'M4806']) {
      expect(caught(capsule, bad), bad).toBe('drug:pregabalin')
      expect(caught(slow, bad), bad).toBe('drug:pregabalin_cr')
      expect(caught(gaba, bad), bad).toBe('drug:gabapentin')
    }
    for (const ok of ['G530', 'G632', 'E1141', 'M961', 'G905', 'S341', 'T913', 'C509', 'G409']) expect([caught(capsule, ok), caught(gaba, ok)], ok).toEqual(['', ''])
    // 섬유근통은 일반 캡슐만 급여다
    expect([caught(capsule, 'M7979'), caught(slow, 'M7979'), caught(gaba, 'M7979')]).toEqual(['', 'drug:pregabalin_cr', 'drug:gabapentin'])
    // 서방정은 당뇨병성 · 대상포진 뒤 신경통 둘뿐이다
    expect(['G530', 'G632', 'M961', 'G905'].map((dx) => caught(slow, dx))).toEqual(['', '', 'drug:pregabalin_cr', 'drug:pregabalin_cr'])
  })

  it('AC-13006.1 리마프로스트는 허리 협착증만 맞는 것으로 본다. 목 · 등 협착증은 걸린다', () => {
    const caught = (dx: string) => group(check([person({ out: [{ code: drugCode(/^limaprost/i) }], dx: [[dx, '1']] })]), 'drug:limaprost') !== undefined
    expect(['M4806', 'M4807', 'M4805', 'M9933', 'M9953'].filter(caught)).toEqual([])
    const bad = ['M4802', 'M4804', 'M9931', 'M5456', 'M5116', 'M5446', 'I731']
    expect(bad.filter(caught)).toEqual(bad)
  })

  it('AC-13006.1 전액 본인부담으로 낸 원외처방은 걸지 않는다', () => {
    const code = drugCode(/^celecoxib 0\.2g$/i)
    const result = check([person({ out: [{ code, pay: 'U' }], dx: [['M5456', '1']] }), person({ out: [{ code }], dx: [['M5456', '1']] })])
    expect(group(result, 'drug:celecoxib')!.hits).toHaveLength(1)
  })

  it('AC-13006.1 자동차보험에서는 급여기준이 좁은 약을 보지 않고 급여 안내 글을 뺀다', () => {
    const items = [{ code: drugCode(/^celecoxib 0\.2g$/i), price: 0 }, { code: '669502030', price: 0 }]
    const car = check([person({ items, dx: [['S134', '1']] })], NONE, 'C010')
    expect(car.groups.filter((item) => item.id.startsWith('drug:celecoxib'))).toEqual([])
    const hit = car.groups.find((item) => item.id.startsWith('drug:rabeprazole'))!
    expect(hit.need!.tip).toBeUndefined()
    expect(group(check([person({ items, dx: [['S134', '1']] })]), 'drug:rabeprazole')!.need!.tip).toBeTruthy()
  })

  it('AC-13001.6 머리줄의 명세서 수보다 적게 읽혔으면 그 수를 함께 낸다', () => {
    const cut = parseSam(fakeSam([person({})], 'H010', { said: 1550 }))!
    expect(checkSam([cut], tables, NO_SETTINGS, NONE).files[0]).toMatchObject({ claims: 1, said: 1550 })
    expect(check([person({})]).files[0].said).toBeUndefined()
  })

  it("AC-13006.2 엑스레이: 다른 부위 상병뿐이면 '알림', 부위를 모르는 상병이 섞이면 '참고'", () => {
    const items = [{ code: 'G3304', price: 20000 }]
    const hit = group(check([person({ items, dx: [['M542', '1']] }), person({ items, dx: [['M542', '1'], ['M1990', '2']] }), person({ items, dx: [['M751', '1']] })]), 'site:xr-shoulder')!
    expect(hit.hits.map((item) => item.grade)).toEqual(['알림', '참고'])
    expect(hit.hits[1].detail).toContain('부위를 알 수 없는 상병')
    expect(hit.title).toContain('어깨')
  })

  it('AC-13006.4 점검 규칙이 이미 상병으로 건 처방은 상병표로 또 걸지 않는다', () => {
    const code = (name: string) => Object.keys(tables.drugInfo.map).find((key) => String(tables.drugInfo.map[key][2]).startsWith(name))!
    const result = check([person({ items: [{ code: code('esomeprazole'), price: 0 }, { code: '698500220', price: 0 }] })])
    expect(group(result, 'DR-14')).toBeDefined()
    expect(group(result, 'DR-14')!.need!.dx.map((item) => item.code)).toContain('K21')
    expect(group(result, 'drug:esomeprazole')).toBeUndefined()
  })

  it("AC-13006.4 병원의 '이 상병이면 괜찮음' 짝은 약에도 듣는다", () => {
    const claims = [person({ items: [{ code: '669502030', price: 0 }] })]
    expect(group(check(claims, { pairs: [{ code: '669502030', dx: ['M17'], mode: 'ok' }], cuts: [] }), 'drug:rabeprazole')).toBeUndefined()
  })

  it('AC-13006.7 파일에 나온 처방을 많이 나온 차례로 세고 있어야 할 상병을 붙인다. 진찰료는 뺀다', () => {
    const result = check([person({ items: [{ code: 'AA254', price: 1 }, { code: 'G7204', price: 1 }, { code: 'D0113004Z', price: 1 }] }), person({ items: [{ code: 'G7204', price: 1 }] })])
    expect(result.seen.map((item) => [item.code, item.n, item.needs.map((need) => need.id)])).toEqual([
      ['G7204', 2, ['site:xr-knee']],
      ['D0113004Z', 1, ['kind:lab-crp']],
    ])
  })

  it("AC-13006.8 고시가 쓰임을 정한 검사는 '알림', AC-13006.10 고시에 없는 검사는 '참고'로 걸리고 부위 글을 붙이지 않는다", () => {
    const result = check([person({ dx: [['K219', '1']], items: [{ code: 'D3065004Z', price: 6000 }, { code: 'D2310004Z', price: 1500 }, { code: 'D0002014Z', price: 1000 }] })])
    expect(result.groups.map((item) => [item.id, item.grade])).toEqual([
      ['kind:lab-a1c', '알림'],
      ['kind:lab-uric', '참고'],
    ])
    expect(group(result, 'kind:lab-a1c')).toMatchObject({ title: '당화혈색소(HbA1c) · 프락토자민 검사에 맞는 상병이 없음', amt: 6000, basis: [{ number: '보건복지부 고시 제2020-279호' }] })
    expect(JSON.stringify(result.groups)).not.toContain('부위를 알 수 없는')
  })

  it('AC-13006.12 관절 MRI는 점검 규칙으로 걸고 상병표로 또 걸지 않는다. 고시의 무릎 손상 · 암은 맞는 것으로 본다', () => {
    const mri = (code: string, dx: string) => check([person({ dx: [[dx, '1']], items: [{ code, price: 200000 }] })]).groups.map((item) => [item.id, item.grade])
    expect(mri('HE120006', 'M170')).toEqual([['MR-06', '확인필요']])
    expect(mri('HE115', 'M751')).toEqual([['MR-06', '확인필요']])
    for (const ok of ['S8352', 'S830', 'S833', 'M234', 'C402', 'C492', 'C795', 'M8696', 'A1800', 'M0116', 'M05969']) expect(mri('HE120006', ok), ok).toEqual([])
    // 결핵과 산정특례 희귀 · 중증난치질환은 고시가 따로 인정한다(대상인지는 확인하라고 적는다)
    for (const ok of ['M458', 'M4908', 'M8695']) expect(mri('HE119', ok), ok).toEqual([])
    expect(group(check([person({ items: [{ code: 'HE120', price: 200000 }] })]), 'MR-06')!.need!.tip).toContain('산정특례')
    // 무릎 상병으로 어깨를 찍었으면 부위가 다르다고 알린다
    expect(mri('HE115', 'S8352')).toEqual([['site:mr-shoulder', '알림']])
    expect(mri('HI111', 'M5126')).toEqual([])
    // 자동차보험은 건강보험 급여 얘기를 빼고 부위만 본다
    expect(check([person({ dx: [['S8352', '1']], items: [{ code: 'HE115', price: 200000 }] })], NONE, 'C010').groups.map((item) => item.id)).toEqual(['site:mr-shoulder'])
  })

  it('AC-13006.14 MRI 횟수는 같은 부위끼리만 센다', () => {
    const twice = (first: [string, string], second: [string, string]) => {
      const one = person({})
      const claims = [first, second].map(([code, dx], i) => ({ ...one, date: `202612${i ? '20' : '07'}`, dx: [[dx, '1']] as FakeClaim['dx'], items: [{ code, price: 200000 }] }))
      return check(claims).groups.map((item) => item.id)
    }
    expect(twice(['HI109', 'M501'], ['HI111', 'M511'])).toEqual([])
    expect(twice(['HI111', 'M511'], ['HI211', 'M511'])).toEqual(['MR-03'])
    expect(twice(['HE120', 'S830'], ['HE115', 'M8691'])).toEqual([])
    expect(twice(['HE120', 'S830'], ['HE120', 'S830'])).toEqual(['MR-07'])
  })

  it("AC-13006.14 검사 · 영상마다 보여 준 상병이 있으면 아무것도 걸리지 않는다(이름이 다른 규칙에 잘못 걸리지 않음)", () => {
    const rows = [...EXAMS.map((exam) => [exam.codes, exam.shown.length ? exam.shown : ['M170']] as const), ...SITE_PAIRS.filter((pair) => /^(?:H|EB)/.test(pair.codes[0])).map((pair) => [pair.codes, pair.dx] as const)]
    const claims = rows.flatMap(([codes, shown]) => codes.flatMap((code) => shown.map((dx) => person({ dx: [[dx, '1']], items: [{ code, price: 10000 }] }))))
    expect(claims.length).toBeGreaterThan(1000)
    const found = check(claims).groups.flatMap((item) => item.hits.map((hit) => `${item.id} ${hit.codes[0] ?? ''} ${item.grade}`))
    // 불완전코드(앞자리만 적은 상병) · 근골격 초음파 급여 확인(US-01) · 앞자리만 적어 부위를 모르는 '참고'는 이 시험과 상관없다
    expect([...new Set(found)].filter((row) => !/^DX-|^US-01 EB4[6-9]|^site:.* 참고$/.test(row))).toEqual([])
  }, 60_000)

  it("AC-13006.13 급여 고시가 따로 있는 초음파는 '근골격 초음파는 비급여'로 알리지 않는다", () => {
    const us = (code: string, dx: string) => check([person({ dx: [[dx, '1']], items: [{ code, price: 60000 }] })]).groups.map((item) => item.id)
    expect(us('EB422', 'S2231')).toEqual([])
    expect(us('EB441', 'K760')).toEqual([])
    expect(us('EB422', 'M170')).toEqual(['site:us-chest'])
    expect(us('EB466', 'M751')).toEqual(['US-01'])
    const both = group(check([person({ dx: [['S2231', '1'], ['M751', '2']], items: [{ code: 'EB422', price: 60000 }, { code: 'EB466', price: 50000 }] })]), 'US-01')!
    expect([both.hits[0].codes, both.amt]).toEqual([['EB466'], 50000])
    expect(both.hits[0].detail).not.toContain('EB422')
  })

  it('AC-13002.10 부목에 야간 · 공휴 가산 산정코드가 붙으면 걸린다', () => {
    const result = check([person({ dx: [['S934', '1']], items: [{ code: 'T6154010', price: 37000 }] }), person({ dx: [['S934', '1']], items: [{ code: 'T6154030', price: 30000 }] })])
    expect(group(result, 'CL-05')).toMatchObject({ grade: '확인필요', amt: 37000 })
    expect(group(check([person({ dx: [['S934', '1']], items: [{ code: 'T6154050' }] })], NONE, 'H010', { off: ['CL-05'], on: [], grade: {} }), 'CL-05')).toBeUndefined()
  })

  it('AC-13001.4 결과에 주민번호가 없다', () => {
    expect(JSON.stringify(check([person({ ...KNEE, rrn: '9001011234567' })]))).not.toContain('9001011234567')
  })

  it('AC-13001.5 같은 명세서는 한 번만 세고 그 수를 낸다', () => {
    const one = person(KNEE)
    const result = checkSam([read([one]), read([one], 'H010', '2026120077')], tables, NO_SETTINGS, NONE)
    expect(result.repeated).toBe(1)
    expect(result.kinds[0].claims).toBe(1)
    expect(result.files).toHaveLength(2)
  })
})
