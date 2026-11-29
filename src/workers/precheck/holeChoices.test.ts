import { describe, expect, it } from 'vitest'
import type { DxLine, History } from '@/types/precheck'
import { cartilageRound, levelHoleChoices, levelHoleHead, mainRegions, memoLineRegions, prevMemoOf, prevRoundOf, roundHoleChoices, siteHoleChoices } from './holeChoices'

// 빈칸 단추 재료(specs/claim-memo-tune design.md 6-3, TASK-5). 순수 함수만 본다. 시험 글·날짜·차트는 지어낸 값이다

const history = (days: Record<string, { codes: string[]; memo: string }>): History => new Map([['900001', new Map(Object.entries(days))]])
const dx = (n: string, m: DxLine['m']): DxLine => ({ c: 'M0000', n, m, s: '', d: 'OS', t: '2026-11-20' })
const SITE_NAMES: Record<string, string> = { knee: 'knee', shoulder: 'shoulder', wrist: 'wrist', hand: 'hand', ankle: 'ankle', lumbar: 'L' }
const siteName = (key: string) => SITE_NAMES[key] ?? key
const IA_ONLY = ['shoulder', 'knee', 'ankle', 'elbow', 'wrist', 'hip', 'hand', 'foot']

describe('AC-9411.1 prevMemoOf: 같은 환자 지난 메모', () => {
  const h = history({
    '2026-09-10': { codes: ['KK090'], memo: '◈IA injection of - Rt knee' },
    '2026-10-30': { codes: ['LA358'], memo: '◈Rt MBB L4,5' },
    '2026-11-05': { codes: ['KK090'], memo: '' },
    '2026-11-20': { codes: ['KK090'], memo: '◈같은 날 메모(가상)' },
  })

  it('AC-9411.1: 이번 날 앞·days일 안에서 메모가 있는 가장 가까운 날 하나를 준다(같은 날·빈 메모는 뺀다)', () => {
    expect(prevMemoOf(h, '900001', '2026-11-20', 60)).toEqual({ date: '2026-10-30', memo: '◈Rt MBB L4,5' })
  })

  it('AC-9411.1: 처방 코드를 주면 그 날 처방에 그 코드가 있는 날만 본다(대소문자 무시)', () => {
    expect(prevMemoOf(h, '900001', '2026-11-20', 80, 'kk090')).toEqual({ date: '2026-09-10', memo: '◈IA injection of - Rt knee' })
    expect(prevMemoOf(h, '900001', '2026-11-20', 60, 'KK090')).toBeNull()
  })

  it('AC-9411.1: 다른 환자·이력 없음·기간 밖이면 null이다', () => {
    expect(prevMemoOf(h, '900099', '2026-11-20', 60)).toBeNull()
    expect(prevMemoOf(new Map(), '900001', '2026-11-20', 60)).toBeNull()
    expect(prevMemoOf(h, '900001', '2027-01-25', 60)).toBeNull()
  })
})

describe('AC-9411.1 mainRegions·memoLineRegions: 주상병 부위와 지난 메모 그 시술 줄 부위', () => {
  it('AC-9411.1: 주상병(m 참) 이름의 부위 키만 나온 차례로 겹침 없이(부·배제 상병은 뺀다)', () => {
    expect(mainRegions([dx('손목의 통증', false), dx('무릎의 원발성 관절증', true), dx('어깨의 유착성 피막염', 'x'), dx('무릎 관절통', true)])).toEqual(['knee'])
    expect(mainRegions([dx('상세불명 통증', true)])).toEqual([])
  })

  it('AC-9411.1: 지난 메모에서 그 처방 이름이 든 줄의 부위만 본다', () => {
    const memo = '◈Rt SSNB\n◈IA injection of - Lt knee(triam)\n◈Rt 3rd finger 건초내주사 시행'
    expect(memoLineRegions(memo, ['IA'])).toEqual(['knee'])
    expect(memoLineRegions(memo, ['건초내주사'])).toEqual(['hand'])
    expect(memoLineRegions(memo, ['ICNB'])).toEqual([])
    // 영문 이름은 낱말로만 찾는다(MRI의 RI 같은 글자를 잡지 않게)
    expect(memoLineRegions('◈MIA knee 가상', ['IA'])).toEqual([])
  })
})

describe('AC-9411.1~AC-9411.3 siteHoleChoices: [부위 확인] 후보 차례와 꼬리표', () => {
  it('AC-9411.1·AC-9411.2: 주상병과 맞는 후보 → 지난 메모 부위와 맞는 후보 → 나머지 차례이고 꼬리표가 붙는다', () => {
    const result = siteHoleChoices({ choices: ['shoulder', 'knee', 'wrist'], main: ['wrist'], prev: { date: '2026-09-20', regions: ['knee'] }, siteName, only: IA_ONLY })
    expect(result).toEqual({ choices: ['wrist', 'knee', 'shoulder'], hints: ['주상병', '지난 메모(09-20)', null] })
  })

  it('AC-9411.2: 주상병이고 지난 메모 부위이기도 하면 꼬리표가 둘이다. 묶음 안은 지금 차례다', () => {
    const result = siteHoleChoices({ choices: ['Rt shoulder', 'Lt knee', 'Rt knee'], main: ['knee'], prev: { date: '2026-11-02', regions: ['knee'] }, siteName, only: IA_ONLY })
    expect(result).toEqual({ choices: ['Lt knee', 'Rt knee', 'Rt shoulder'], hints: ['주상병 · 지난 메모(11-02)', '주상병 · 지난 메모(11-02)', null] })
  })

  it('AC-9411.1: 주상병·지난 메모가 없으면 지금 차례 그대로이고 꼬리표가 없다', () => {
    expect(siteHoleChoices({ choices: ['shoulder', 'knee'], main: [], prev: null, siteName, only: IA_ONLY })).toEqual({ choices: ['shoulder', 'knee'], hints: [null, null] })
  })

  it('AC-9411.3: 후보가 없던 빈칸은 그 처방이 받는 주상병 부위 하나(병원 부위 표기, 꼬리표 주상병)를 준다', () => {
    expect(siteHoleChoices({ choices: [], main: ['knee'], prev: null, siteName, only: IA_ONLY })).toEqual({ choices: ['knee'], hints: ['주상병'] })
    expect(siteHoleChoices({ choices: [], main: ['lumbar', 'ankle'], prev: null, siteName, only: IA_ONLY })).toEqual({ choices: ['ankle'], hints: ['주상병'] })
  })

  it('AC-9411.3: 주상병 부위가 그 처방이 받는 부위가 아니거나 주상병이 없으면 후보가 없다(직접 쓰기뿐)', () => {
    expect(siteHoleChoices({ choices: [], main: ['lumbar'], prev: null, siteName, only: IA_ONLY })).toEqual({ choices: [], hints: [] })
    expect(siteHoleChoices({ choices: [], main: [], prev: { date: '2026-11-02', regions: ['knee'] }, siteName, only: IA_ONLY })).toEqual({ choices: [], hints: [] })
    // 받는 부위를 정하지 않은 처방은 주상병 부위를 그대로 준다
    expect(siteHoleChoices({ choices: [], main: ['lumbar'], prev: null, siteName, only: null })).toEqual({ choices: ['L'], hints: ['주상병'] })
  })
})

describe('AC-9412.1 cartilageRound·prevRoundOf·roundHoleChoices: [회차 확인] 단추', () => {
  it('AC-9412.1: 지난 메모의 연골주사 줄(회차 + 연골주사 말 또는 병원 연골주사 약 이름)에서 회차를 읽는다', () => {
    expect(cartilageRound('◈Rt SSNB\n◈우측 슬관절 강내 연골주사 2회차')).toBe(2)
    expect(cartilageRound('◈가상히알 knee 4 회차', ['가상히알'])).toBe(4)
    expect(cartilageRound('◈체외충격파 3회차')).toBeNull()
    expect(cartilageRound('◈우측 슬관절 강내 연골주사')).toBeNull()
  })

  it('AC-9412.1: 60일 안에서 연골주사 회차를 읽을 수 있는 가장 가까운 앞 날 하나', () => {
    const h = history({
      '2026-09-01': { codes: ['KK090'], memo: '◈우측 슬관절 강내 연골주사 1회차' },
      '2026-10-02': { codes: ['KK090'], memo: '◈우측 슬관절 강내 연골주사 2회차' },
      '2026-11-10': { codes: ['MM001'], memo: '◈물리치료(가상)' },
    })
    expect(prevRoundOf(h, '900001', '2026-11-20', 60)).toEqual({ date: '2026-10-02', round: 2 })
    expect(prevRoundOf(h, '900001', '2026-12-30', 60)).toBeNull()
  })

  it('AC-9412.1: 맨 앞은 지난 메모 다음 회차(꼬리표), 그 뒤 1~5회차(겹치면 한 번). 틀이 {회차}회차면 글에 회차를 붙인다', () => {
    expect(roundHoleChoices({ date: '2026-10-02', round: 2 }, true)).toEqual({ choices: ['3회차', '1회차', '2회차', '4회차', '5회차'], hints: ['지난 메모(10-02) 다음', null, null, null, null] })
    expect(roundHoleChoices({ date: '2026-10-02', round: 6 }, false)).toEqual({ choices: ['7', '1', '2', '3', '4', '5'], hints: ['지난 메모(10-02) 다음', null, null, null, null, null] })
    expect(roundHoleChoices(null, true)).toEqual({ choices: ['1회차', '2회차', '3회차', '4회차', '5회차'], hints: [null, null, null, null, null] })
  })
})

describe('AC-9412.2 levelHoleChoices: [레벨 확인] 단추', () => {
  const chart = ['LBP', 'MRI: L4-5 HIVD, L5-S1 bulging', 'SNRB L4,5Lt', 'VAS 7/10', 'MRI: L4-5 HIVD']

  it('AC-9412.2: 차트 줄의 레벨(척추 글자 붙은 것)을 나온 차례로 겹침 없이 빈칸 자리 모양 그대로 준다', () => {
    expect(levelHoleChoices(chart, null)).toEqual(['L4-5', 'L5-S1', 'L4,5'])
    // 빈칸 바로 앞에 척추 글자가 있으면(L[레벨 확인]) 숫자 쪽만, 그 척추 글자의 레벨만
    expect(levelHoleChoices(chart, 'L')).toEqual(['4-5', '5-S1', '4,5'])
    expect(levelHoleChoices(['MRI: C5-6 HIVD', 'L4 , 5 Rt'], 'C')).toEqual(['5-6'])
  })

  it('AC-9412.2: 5개까지이고 읽은 레벨이 없으면 빈 목록이다(직접 쓰기뿐)', () => {
    expect(levelHoleChoices(['L1', 'L2', 'L3', 'L4', 'L5', 'S1'], null)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5'])
    expect(levelHoleChoices(['LBP', 'VAS 7/10', 'C-arm guide', 'Lt knee 3회'], null)).toEqual([])
  })

  it('AC-9412.2: 틀이 척추 글자와 빈칸 사이를 띄워도(L [레벨 확인]) 그 글자를 틀이 쓴 것으로 보아 숫자 쪽만 준다(L L4,5가 되지 않는다)', () => {
    expect(levelHoleHead('◈MBB L')).toBe('L')
    expect(levelHoleHead('◈MBB L ')).toBe('L')
    expect(levelHoleHead('◈MBB C \t ')).toBe('C')
    expect(levelHoleChoices(chart, levelHoleHead('◈MBB L '))).toEqual(['4-5', '5-S1', '4,5'])
    // 척추 글자가 없거나 낱말의 끝 글자(Lt·MBB)면 빈칸이 척추 글자까지 맡는다
    expect(levelHoleHead('◈MBB ')).toBeNull()
    expect(levelHoleHead('◈SNB Lt ')).toBeNull()
    expect(levelHoleHead('')).toBeNull()
    expect(levelHoleChoices(chart, levelHoleHead('◈MBB '))).toEqual(['L4-5', 'L5-S1', 'L4,5'])
  })
})
