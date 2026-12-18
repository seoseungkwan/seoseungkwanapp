import { describe, expect, it } from 'vitest'
import { checkExamples, learnFromExamples, readRx, rxShown, same, type Example } from './examples'
import { neutralPhrases } from './phrases'
import type { Phrases } from './types'

// 예시로 청구메모 설정 만들기(specs/memo-examples TASK-1). 글은 모두 지어낸 값이다
const TODAY = '2026-12-18'
const start = (): Phrases => neutralPhrases()
const SNRB: Example = { chart: 'LBP c Rad pain\nL-SNRB both 3, S1', rx: 'LA354 4', memo: '* 요추부 압통과 하지 방사통으로 C-arm guide하 L-SNRB both 3, S1 시행함' }
const SNRB_NECK: Example = { chart: 'neck pain\nC-SNRB Rt C5,6', rx: 'LA354 2', memo: '* 경추부 통증으로 C-arm guide하 C-SNRB Rt C5,6 시행함' }
const SHOULDER: Example = { chart: 'Lt shoulder pain\nLt shoulder SSNB 시행\nSNB 시행', rx: 'LA247 1\nLA272 1', memo: 'sono 가이드하에 Lt shoulder SSNB, SNB 시행함' }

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
})
