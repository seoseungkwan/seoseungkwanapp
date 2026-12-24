import { describe, expect, it } from 'vitest'
import { checkExamples, exampleRegions, learnFromExamples, memoFor, readRx, rxShown, same, type Example } from './examples'
import { neutralPhrases } from './phrases'
import type { Phrases } from './types'

// 예시로 청구메모 설정 만들기(specs/memo-examples TASK-1). 글은 모두 지어낸 값이다
const TODAY = '2026-12-18'
const start = (): Phrases => neutralPhrases()
const SNRB: Example = { chart: 'LBP c Rad pain\nL-SNRB both 3, S1', rx: 'LA354 4', memo: '* 요추부 압통과 하지 방사통으로 C-arm guide하 L-SNRB both 3, S1 시행함' }
const SNRB_NECK: Example = { chart: 'neck pain\nC-SNRB Rt C5,6', rx: 'LA354 2', memo: '* 경추부 통증으로 C-arm guide하 C-SNRB Rt C5,6 시행함' }
const SHOULDER: Example = { chart: 'Lt shoulder pain\nLt shoulder SSNB 시행\nSNB 시행', rx: 'LA247 1\nLA272 1', memo: 'sono 가이드하에 Lt shoulder SSNB, SNB 시행함' }
const LUMBAR: Example = { chart: 'LBP\nMBB L4,5 both 시행\nSNB 시행', rx: 'LA358 2\nLA272 1', memo: '◈MBB L4/5 양측\n◈SNB' }
const STEN_FRAME = '요추 협착 방사통으로 인해 c-arm 가이드하에 {부위} {시술} {레벨} {좌우} 시행함'

describe('예시 읽기(REQ-16501)', () => {
  it('AC-16501.1: 통째로 붙인 처방 목록에서 코드와 옆 수량만 읽는다(없으면 1, 이름 · 금액 · 빈 줄은 건너뜀)', () => {
    const rows = readRx('LA247\t초음파유도하신경차단술\t1\t1\t35,000\n\nLA272 SNB 1 12,000\nLA358 x2\nKK090', [])
    expect(rows).toEqual([
      { code: 'LA247', qty: 1 },
      { code: 'LA272', qty: 1 },
      { code: 'LA358', qty: 2 },
      { code: 'KK090', qty: 1 },
    ])
    expect(rxShown(rows.slice(0, 2))).toBe('LA247 ×1, LA272 ×1')
  })

  it('AC-16501.1: 사전에 있는 코드는 소문자로 붙여도 사전 글자로, 코드가 없으면 빈 목록', () => {
    expect(readRx('la272 1', ['LA272'])).toEqual([{ code: 'LA272', qty: 1 }])
    expect(readRx('초음파유도하신경차단술 35,000\n주사 1', [])).toEqual([])
  })

  it('AC-16501.2: 줄 앞 표시(◈ · * · -)와 줄 앞뒤 빈칸 · 빈 줄은 보지 않고 견준다', () => {
    expect(same('◈MBB L4,5 both\n◈SNB', 'MBB L4,5 both\nSNB')).toBe(true)
    expect(same('*  MBB L4,5 both  \n\n- SNB', '◈MBB L4,5 both\n◈SNB')).toBe(true)
    expect(same('◈MBB L4,5 both', '◈MBB L4/5 both')).toBe(false)
  })
})

describe('예시로 설정 만들기(REQ-16502)', () => {
  it('AC-16502.1: SNRB 예시 하나로 기호 · Central 시술 문구 · 메모 이름을 찾아 글자까지 같은 메모', () => {
    const out = learnFromExamples(start(), [SNRB], { today: TODAY })
    expect(out.results[0].same).toBe(true)
    expect(out.results[0].got).toBe(SNRB.memo)
    expect(out.phrases.TPL.mark).toBe('* ')
    expect(out.phrases.TPL.mainCentral).toBe('요추부 압통과 하지 방사통으로 C-arm guide하 {시술} 시행함')
    expect(out.phrases.CODEMAP.LA354.n).toBe('SNRB')
    expect(out.changed.map((row) => row.path)).toEqual(expect.arrayContaining(['TPL.mark', 'TPL.mainCentral', 'CODEMAP.LA354.n']))
  })

  it('AC-16502.1: 어깨 예시는 Peripheral 시술 문구와 같은 틀 시술 한 문장으로 켬을 찾고, 기호 없이 적은 메모는 기호 없음을 배운다', () => {
    const out = learnFromExamples(start(), [SHOULDER], { today: TODAY })
    expect(out.results[0].same).toBe(true)
    expect(out.results[0].got).toBe('sono 가이드하에 Lt shoulder SSNB, SNB 시행함')
    expect(out.phrases.TPL.mainPeripheral).toBe('sono 가이드하에 {시술} 시행함')
    expect(out.phrases.TPL.joinSameFrame).toBe(true)
    expect(out.phrases.TPL.mark).toBe('')
  })

  it('AC-16502.1: 차트 줄과 다른 모양의 시술 글은 칸으로 엮은 틀로 맞추고, 차트 줄을 따로 옮기거나 [확인] 구멍을 남기지 않는다', () => {
    const chart = '허리 통증\n다리 저림\n\nSpinal stenosis\n\nMBB L 3,4,5 both'
    const wanted = '요추부 압통과 하지 방사통으로 C-arm guide하에 L-MBB both 3,4,5 시행함'
    const frame = '요추부 압통과 하지 방사통으로 C-arm guide하에 {부위}-{처방명} {영문방향} {레벨} 시행함'
    const neutral = learnFromExamples(start(), [{ chart, rx: 'LA358', memo: wanted }], { today: TODAY })
    expect(neutral.results[0].got).toBe(wanted)
    expect(neutral.phrases.TPL.mainCentral).toBe(frame)
    // 손으로 넣은 틀린 틀에서 시작해도 맞춘다
    const bad = start()
    bad.TPL = { ...bad.TPL, mainCentral: '{C-arm}{시술}{좌우}{레벨}{시행함}', mark: '' }
    const fixed = learnFromExamples(bad, [{ chart, rx: 'LA358', memo: wanted }], { today: TODAY })
    expect(fixed.results[0].got).toBe(wanted)
    expect(fixed.phrases.TPL.mainCentral).toBe(frame)
    // 예시에 없는 코드(LA354)는 그대로, 처방에 남은 다른 코드도 다른 시술 이름(MBB = LA358)으로 바꾸지 않는다
    expect(neutral.phrases.CODEMAP.LA354).toEqual(start().CODEMAP.LA354)
    const wrongRx = learnFromExamples(start(), [{ chart, rx: 'LA354', memo: wanted }], { today: TODAY })
    expect(wrongRx.phrases.CODEMAP.LA354.n).toBe(start().CODEMAP.LA354.n)
  })

  it('AC-16502.1: 두 시술을 한 문장으로 바라면 칸으로 엮은 틀에 같은 틀 한 문장으로를 켜고, 차트 낱말과 다른 이름도 같은 걸음에 고친다', () => {
    const wanted = '요추부 압통과 하지 방사통으로 C-arm guide하에 L-MBB both 3,4,5, L-SNRB Rt 5 시행함'
    const out = learnFromExamples(start(), [{ chart: '허리 통증\n\nMBB L 3,4,5 both\nSNRB L5 Rt', rx: 'LA358\nLA354', memo: wanted }], { today: TODAY })
    expect(out.results[0].got).toBe(wanted)
    expect(out.phrases.TPL.joinSameFrame).toBe(true)
    expect(out.phrases.CODEMAP.LA354.n).toBe('SNRB')
    expect(out.phrases.CODEMAP.LA358).toEqual(start().CODEMAP.LA358)
  })

  it('AC-16502.2: 같은 칸을 다르게 바라는 뒤 예시는 덮어쓰지 않고 알린다', () => {
    const out = learnFromExamples(start(), [SNRB, SNRB_NECK], { today: TODAY })
    expect(out.results[0].same).toBe(true)
    expect(out.results[1].same).toBe(false)
    expect(out.results[1].conflicts).toEqual([0])
    expect(out.results[1].notes).toContain('예시 1과 같은 칸(Central 시술 문구)을 다르게 바라요')
    expect(out.phrases.TPL.mainCentral).toBe('요추부 압통과 하지 방사통으로 C-arm guide하 {시술} 시행함')
  })

  it('AC-16502.2: 이미 같은 예시는 다시 만들어도 깨지 않는다', () => {
    const first = learnFromExamples(start(), [SHOULDER], { today: TODAY })
    const lumbar: Example = { chart: 'LBP\nMBB L4,5 both 시행\nSNB 시행', rx: 'LA358 2\nLA272 1', memo: '◈MBB L4/5 양측\n◈SNB' }
    const again = learnFromExamples(first.phrases, [SHOULDER, lumbar], { today: TODAY })
    expect(again.results[0].same).toBe(true)
    expect(again.phrases.TPL.mainPeripheral).toBe('sono 가이드하에 {시술} 시행함')
    expect(again.phrases.TPL.joinSameFrame).toBe(true)
  })

  it('AC-16502.3: 처음 보는 코드는 시술 이름이 하나로 정해지면 시술로 더하고 알린다', () => {
    const out = learnFromExamples(start(), [{ chart: 'Rt knee pain\nGNB Rt knee 시행', rx: 'LA999 1', memo: '◈GNB' }], { today: TODAY })
    expect(out.phrases.CODEMAP.LA999).toEqual({ n: 'GNB', k: 'proc', rg: 'knee' })
    expect(out.added).toEqual([{ code: 'LA999', n: 'GNB', rg: 'knee' }])
    expect(out.results[0].notes).toContain('새 코드 LA999 → GNB 시술로 더함')
    expect(out.results[0].same).toBe(true)
  })

  it('AC-16502.3: 이름이 하나로 안 정해지면 더하지 않고 처음 보는 코드로 알린다', () => {
    const out = learnFromExamples(start(), [{ chart: 'Rt knee pain\nPRP 시행\nTPI 시행', rx: 'LA998 1', memo: '◈PRP\n◈TPI' }], { today: TODAY })
    expect(out.phrases.CODEMAP.LA998).toBeUndefined()
    expect(out.results[0].unknown).toEqual(['LA998'])
    expect(out.results[0].notes).toContain('처음 보는 코드 LA998 — 메모에 쓸 이름을 적어 주세요')
  })

  it('AC-16502.3: 지운 코드는 되살리지 않고 알린다', () => {
    const base = start()
    const rest = Object.fromEntries(Object.entries(base.CODEMAP).filter(([code]) => code !== 'LA272'))
    const gone: Phrases = { ...base, CODEMAP: rest, CODEMAP_DEL: [...base.CODEMAP_DEL, 'LA272'] }
    const out = learnFromExamples(gone, [{ chart: 'LBP\nMBB L4,5 both 시행\nSNB 시행', rx: 'LA358 2\nla272 1', memo: '◈MBB L4,5 both' }], { today: TODAY })
    expect(out.phrases.CODEMAP.LA272).toBeUndefined()
    expect(out.phrases.CODEMAP_DEL).toContain('LA272')
    expect(out.results[0].deleted).toEqual(['LA272'])
    expect(out.results[0].notes).toContain('LA272는 지운 코드라 메모에 안 넣어요')
    expect(checkExamples(out.phrases, [{ chart: 'x', rx: 'LA272 1', memo: '' }])?.[0].deleted).toEqual(['LA272'])
  })

  it('AC-16502.4: 전화 · 주민번호 · 메일 모양이 든 고침은 넣지 않는다', () => {
    const mail: Example = { ...SHOULDER, memo: 'sono 가이드하에 Lt shoulder SSNB, SNB 시행함 doctor@example.com' }
    const out = learnFromExamples(start(), [mail], { today: TODAY })
    expect(JSON.stringify(out.phrases)).not.toContain('@example.com')
    expect(out.results[0].same).toBe(false)
  })

  it('AC-16502.5: 진단 · 검사 · 점수 말(LBP 등)은 처음 보는 코드 이름으로 더하지 않고 묻는다', () => {
    const out = learnFromExamples(start(), [{ chart: '요통 LBP\n주사 시행', rx: 'LA999 1', memo: '◈요통(LBP) 주사 시행함' }], { today: TODAY })
    expect(out.phrases.CODEMAP.LA999).toBeUndefined()
    expect(out.added).toEqual([])
    expect(out.results[0].unknown).toEqual(['LA999'])
    expect(out.results[0].notes).toContain('처음 보는 코드 LA999 — 메모에 쓸 이름을 적어 주세요')
    for (const word of ['HNP', 'HIVD', 'OA', 'MRI', 'CT', 'NRS', 'VAS']) {
      const one = learnFromExamples(start(), [{ chart: `pain ${word}\n주사 시행`, rx: 'LA999 1', memo: `◈${word} 주사 시행함` }], { today: TODAY })
      expect(one.phrases.CODEMAP.LA999, word).toBeUndefined()
    }
  })

  it('AC-16502.5: 그 이름으로 더해도 예시 점수가 나아지지 않으면(확인 구멍이 생김) 더하지 않는다', () => {
    const base = start()
    base.TPL = { ...base.TPL, mainPeripheral: '{시술} {레벨} 시행함', main: '{시술} {레벨} 시행함' }
    const out = learnFromExamples(base, [{ chart: 'pain\nGNB 시행', rx: 'LA999 1', memo: '◈GNB 시행함' }], { today: TODAY })
    expect(out.phrases.CODEMAP.LA999).toBeUndefined()
    expect(out.results[0].unknown).toEqual(['LA999'])
  })

  it("AC-16502.6: 이 문장 고정 'region'은 예시마다 그 시술 부위의 부위별 문구에 넣고 공통 칸은 그대로 둔다", () => {
    const out = learnFromExamples(start(), [{ ...SNRB, pin: 'region' }, { ...SNRB_NECK, pin: 'region' }], { today: TODAY })
    expect(out.results.map((row) => row.same)).toEqual([true, true])
    expect(out.phrases.TPL.byRegion?.lumbar).toBe('요추부 압통과 하지 방사통으로 C-arm guide하 {시술} 시행함')
    expect(out.phrases.TPL.byRegion?.cervical).toMatch(/^경추부 통증으로 C-arm guide하 .*\{레벨\} 시행함$/)
    expect(out.phrases.TPL.mainCentral).toBe(start().TPL.mainCentral)
  })

  it("AC-16502.6: 이 문장 고정 'code'는 그 예시 처방의 시술 코드 모두의 코드별 메모 문구에 같은 틀을 넣는다", () => {
    const wanted = '요추 협착 방사통으로 인해 c-arm 가이드하에 L MBB 3,4,5 Both, L SNRB 5 Rt 시행함'
    const out = learnFromExamples(start(), [{ chart: '허리 통증\n\nMBB L 3,4,5 Both\nSNRB L5 Rt', rx: 'LA358\nLA354', memo: wanted, pin: 'code' }], { today: TODAY })
    expect(out.results[0].got).toBe(wanted)
    expect(out.phrases.CODEMAP.LA358.memo).toBe(STEN_FRAME)
    expect(out.phrases.CODEMAP.LA354.memo).toBe(STEN_FRAME)
    expect(out.phrases.TPL.mainCentral).toBe(start().TPL.mainCentral)
  })

  it('AC-16502.6: 부위를 못 읽으면 고정 없이 맞추고, exampleRegions는 예시 시술 부위 키를 준다(사전 이름이 차트와 달라도)', () => {
    const out = learnFromExamples(start(), [{ chart: 'MBB 3,4,5 both', rx: 'LA358', memo: 'C-arm하 MBB 3,4,5 both 시행함', pin: 'region' }], { today: TODAY })
    expect(out.results[0].same).toBe(true)
    expect(out.phrases.TPL.byRegion ?? {}).toEqual({})
    expect(out.phrases.TPL.mainCentral).toContain('C-arm하 ')
    expect(exampleRegions(start(), SNRB)).toEqual(['lumbar'])
    expect(exampleRegions(start(), SNRB_NECK)).toEqual(['cervical'])
    expect(exampleRegions(start(), { chart: 'MBB 시행', rx: 'LA358', memo: '' })).toEqual([])
  })

  it("AC-16502.7: 붙임표 없는 '{부위} {이름}'과 차트 좌우 글자 그대로('Both')도 칸으로 엮은 틀로 맞춘다", () => {
    const wanted = '요추 협착 방사통으로 인해 c-arm 가이드하에 L MBB 3,4,5 Both 시행함'
    const out = learnFromExamples(start(), [{ chart: '허리 통증\n\nMBB L 3,4,5 Both', rx: 'LA358', memo: wanted }], { today: TODAY })
    expect(out.results[0].got).toBe(wanted)
    expect(out.phrases.TPL.mainCentral).toBe(STEN_FRAME)
  })

  it('AC-16502.8: 예시 30개(서로 어긋나는 예시 섞임)도 혼자 15초 · 함께 돌 때 CPU 30초 안에 끝난다', () => {
    const pool = [SNRB, SNRB_NECK, SHOULDER, LUMBAR]
    const level = (text: string, i: number) => text.replace(/\d/, String((i % 5) + 1))
    const thirty = Array.from({ length: 30 }, (_, i): Example => {
      const one = pool[i % pool.length]
      return { ...one, chart: level(one.chart, i), memo: level(one.memo, i) }
    })
    // 혼자 돌면 이 PC에서 9초 안팎. 시험 파일 여럿이 함께 돌면 CPU를 나눠 써 느려지므로(약 22초) 이 셈이 쓴 CPU 시간을 30초 안으로 잰다
    const began = process.cpuUsage()
    const out = learnFromExamples(start(), thirty, { today: TODAY })
    const spent = process.cpuUsage(began)
    expect((spent.user + spent.system) / 1000).toBeLessThan(30_000)
    expect(out.results).toHaveLength(30)
    expect(out.results.filter((row) => row.same).length).toBeGreaterThanOrEqual(15)
  }, 120_000)
})

// 한 환자의 좌우 · 레벨이 다른 환자에게(memo-learn-batch, memo-learn-value AC-19001.6을 바꿈)
describe('예시 하나의 좌우 · 레벨을 배우지 않는다(REQ-19801)', () => {
  const make = (example: Example) => learnFromExamples(start(), [example], { today: TODAY })
  const KNEE = { chart: 'Rt knee pain\nRt knee IA', rx: 'KK090 1' }
  const SSNB = { chart: 'Rt shoulder pain\nRt shoulder SSNB', rx: 'LA247 1' }

  it.each<[string, Example, string, string]>([
    ['오른쪽', { ...KNEE, memo: '◈오른쪽 무릎 관절강내 주사 시행함' }, 'Lt knee pain\nLt knee IA', 'KK090 1'],
    ['양쪽', { ...LUMBAR, memo: '◈MBB L4,5 양쪽 시행\n◈SNB' }, 'LBP\nMBB L4,5 Rt 시행\nSNB 시행', 'LA358 1\nLA272 1'],
    ['(우)', { ...SSNB, memo: '◈SSNB(우) 시행함' }, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1'],
    ['오른쪽', { ...SSNB, memo: 'sono 가이드하에 오른쪽 어깨 SSNB 시행함' }, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1'],
    ['오른쪽', { ...SSNB, memo: '◈오른쪽 어깨 통증으로 Rt shoulder SSNB 시행함' }, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1'],
    ['우견', { ...SSNB, memo: '◈우견 SSNB 시행함' }, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1'],
    ['우견부', { ...SSNB, memo: '◈우견부 SSNB 시행함' }, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1'],
    ['SSNB R', { chart: 'Rt knee pain\nRt SNB', rx: 'LA272 1', memo: '◈SNB R 시행함' }, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1'],
    ['우슬', { chart: 'Rt knee pain\nRt SNB', rx: 'LA272 1', memo: '◈SNB 우슬 시행함' }, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1'],
    [' L 시행', { chart: 'Lt knee pain\nLt SNB', rx: 'LA272 1', memo: '◈SNB 1회 L 시행함' }, 'Rt shoulder pain\nRt shoulder SSNB', 'LA247 1'],
    ['5 L', { chart: 'LBP\nLt MBB L4,5', rx: 'LA358 1', memo: '◈MBB L4,5 L 시행함' }, 'LBP\nRt MBB L4,5', 'LA358 1'],
    ['우 SSNB', { ...SSNB, memo: '◈우 SSNB 시행함' }, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1'],
    ['(우)', { chart: 'Rt shoulder pain\nSSNB', rx: 'LA247 1', memo: '◈SSNB (우) 시행함' }, 'Lt knee pain\nLt knee IA', 'KK090 1'],
    ['RIGHT', { chart: 'RIGHT shoulder pain\nSSNB', rx: 'LA247 1', memo: '◈RIGHT SSNB 시행함' }, 'LEFT shoulder pain\nSSNB', 'LA247 1'],
    ['LEFT', { chart: 'LEFT knee pain\n신경차단', rx: 'LA274 1', memo: '◈LEFT 신경차단 시행함' }, 'Rt knee pain\nRt FNB', 'LA274 1'],
    ['R-GNB', { chart: 'Rt knee pain\nR-GNB', rx: 'ZZ999 1', memo: '◈R-GNB 시행함' }, 'Lt knee pain\nGNB', 'ZZ999 1'],
    ['MBBL4', { chart: 'LBP\nMBBL4', rx: 'LA358 1', memo: '◈MBBL4 시행함' }, 'LBP\nMBBL3', 'LA358 1'],
    ['왼쪽', { chart: 'LBP\nLt MBB L4,5', rx: 'LA358 1', memo: '◈왼쪽 MBB L4,5 시행함' }, 'LBP\nRt MBB L3,4', 'LA358 1'],
    ['L SSNB', { chart: 'LBP\nMBB L4,5 both\nLt shoulder pain\nLt shoulder SSNB', rx: 'LA358 1\nLA247 1', memo: '◈MBB L4,5 both 시행함\n◈L SSNB 시행함' }, 'Rt shoulder pain\nRt shoulder SSNB', 'LA247 1'],
  ])('AC-19801.1: %s — %o 는 배우지 않고 반대쪽 환자 메모에 나오지 않는다', (word, example, chart, rx) => {
    const out = make(example)
    expect(JSON.stringify(out.phrases)).not.toContain(word)
    expect(memoFor(out.phrases, chart, rx)).not.toContain(word)
    expect(out.results[0].same).toBe(false)
  })

  it('AC-19801.2: RT처럼 고를 수 있는 표기로 적으면 글자를 배우는 대신 좌우 표기를 골라 같아지고, 왼쪽 환자는 LT다', () => {
    const out = make({ ...SSNB, memo: '◈RT shoulder SSNB 시행함' })
    expect(out.results[0]).toMatchObject({ same: true, got: '◈RT shoulder SSNB 시행함' })
    expect(out.phrases.TPL.sideStyle).toBe('upper')
    expect(memoFor(out.phrases, 'Lt shoulder pain\nLt shoulder SSNB', 'LA247 1')).toBe('◈LT shoulder SSNB 시행함')
  })

  it("AC-19801.3: 시술 문구 틀 · 코드별 메모 문구에도 좌우가 남지 않고, 부위 조건이 붙는 학습 줄은 '무릎'을 그대로 배운다(어깨 환자는 그대로)", () => {
    const frame = make({ ...SSNB, memo: '◈오른쪽 sono guide하 SSNB 시행함' })
    expect(JSON.stringify([frame.phrases.TPL, frame.phrases.CODEMAP, frame.phrases.learned ?? []])).not.toContain('오른쪽')
    const site = make({ ...KNEE, memo: '◈무릎 관절강내 주사 시행함' })
    expect(site.results[0]).toMatchObject({ same: true, got: '◈무릎 관절강내 주사 시행함' })
    expect(memoFor(site.phrases, 'Lt knee pain\nLt knee IA', 'KK090 1')).toBe('◈무릎 관절강내 주사 시행함')
    expect(memoFor(site.phrases, 'Lt shoulder pain\nLt shoulder IA', 'KK090 1')).not.toContain('무릎')
  })

  it('AC-19801.1: 두 줄을 한 줄로 합친 예시에서 합친 줄을 배우지 않으면 줄 빼기도 배우지 않아 시술이 빠지지 않는다', () => {
    const both = { chart: 'Rt shoulder pain\nRt shoulder SSNB\nSNB', rx: 'LA247 1\nLA272 1' }
    const out = make({ ...both, memo: '◈오른쪽 어깨 SSNB 및 SNB' })
    expect((out.phrases.learned ?? []).filter((rule) => rule.kind === 'remove')).toEqual([])
    expect(memoFor(out.phrases, both.chart, both.rx)).toContain('SNB')
    expect(memoFor(out.phrases, both.chart, both.rx)?.match(/SNB/g)).toHaveLength(2)
  })

  it.each(['허리 통증', '요통'])("AC-19801.3: 차트가 '%s'이고 'MBB 4,5 both'여도 'L MBB'를 전처럼 맞춘다", (chart) => {
    const out = make({ chart: `${chart}\nMBB 4,5 both`, rx: 'LA358 2', memo: '◈C-arm guide하 L MBB 4,5 both 시행함' })
    expect(out.results[0]).toMatchObject({ same: true, got: '◈C-arm guide하 L MBB 4,5 both 시행함' })
  })

  it("AC-19801.4: '붓기가 오른'은 좌우가 아니라 전처럼 배우고 까닭도 없다", () => {
    const out = make({ ...SSNB, memo: '◈붓기가 오른 부위에 Rt shoulder SSNB 시행함' })
    expect(out.results[0]).toMatchObject({ same: true, notes: [] })
  })

  it("AC-19801.3: 허리 줄의 홀로 선 L('L MBB')은 좌우가 아니라 전처럼 맞춘다", () => {
    const out = make({ chart: 'LBP\nMBB L 3,4,5 both', rx: 'LA358 2', memo: '◈C-arm guide하 L MBB both 3,4,5 시행함' })
    expect(out.results[0]).toMatchObject({ same: true, got: '◈C-arm guide하 L MBB both 3,4,5 시행함' })
  })

  it('AC-19801.4: 설정에 없는 좌우 표기로 적어 달라진 예시는 까닭 한 줄을 알린다. 같거나 아는 표기면 없다', () => {
    const tail = '설정에 없는 좌우 표기예요. 그대로 배우면 다른 환자 메모에도 나와서 넣지 않았어요. Rt · RT · 우측 가운데 하나로 적어 주세요'
    const notes = (memo: string) => checkExamples(start(), [{ ...KNEE, memo }])![0].notes
    expect(notes('◈오른쪽 무릎 관절강내 주사 시행함')).toEqual([`‘오른쪽’은 ${tail}`])
    expect(notes('◈오른쪽 무릎 주사, 왼쪽 무릎 주사, 오른쪽 FNB')).toEqual([`‘오른쪽’ · ‘왼쪽’은 ${tail}`])
    expect(notes('◈우측 무릎 관절강내 주사 시행함')).toEqual([])
    expect(notes('◈RT knee, BOTH knee, Bil knee')).toEqual([])
    expect(notes('◈IA injection of - knee')).toEqual([])
    expect(make({ ...KNEE, memo: '◈오른쪽 무릎 관절강내 주사 시행함' }).results[0].notes).toEqual([`‘오른쪽’은 ${tail}`])
  })
})
