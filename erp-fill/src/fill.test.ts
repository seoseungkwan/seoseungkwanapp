// @vitest-environment jsdom
// TASK-6 (spec erp-tab design.md 6-3): 시험용 ERP 화면(__tests__/erpPage.ts, React 18 통제 칸 흉내)에서 칸 찾기 · 값 넣기 · 채우기.
// 넣을 칸은 쪽지(__tests__/job.ts 칸 131개)에서 값이 있는 것만 온다
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Where } from '../../src/lib/erp/fillJob'
import { allKeys, mountErpPage, type ErpPageOptions } from './__tests__/erpPage'
import { CELLS, ETC_NAMES, EXPECTED, sales as tot, without } from './__tests__/job'
import { fillAll, findInput, locate, putValue, shortPlace, W1_WAIT_MS, type FillResult, type Todo } from './fill'

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

const open = (o: ErpPageOptions = {}) => mountErpPage(document, { etcNames: ETC_NAMES, ...o })

/** 그날 값 가운데 null이 아닌 칸만(main이 쪽지에서 만드는 것과 같다) */
const planOf = (values: (string | null)[]): Todo[] =>
  CELLS.flatMap((c, i) => {
    const value = values[i]
    return value === null ? [] : [{ where: c.where, value }]
  })
const fullPlan = () => planOf(without())

const ALL_FILLED: FillResult = { filled: 131, skipped: [] }
/** 건너뛴 칸을 '까닭 짧은 줄 이름'으로 */
const skips = (r: FillResult) => r.skipped.map((s) => `${s.skip} ${shortPlace(s.where)}`)

const W1_CODES = Object.keys(EXPECTED).slice(0, 32)

/** 모든 칸에 이미 적힌 값(덮어쓰기·안 건드림 확인용). 상태는 '확정' */
const TEXT_KEYS = new Set(['offDuty', 'manager', 'teamLead', 'director', 'REMARKS', 'EVT:0:name'])
const PRE: Record<string, string> = Object.fromEntries(
  allKeys().map((k) => [k, k === 'STATUS' ? 'confirmed' : TEXT_KEYS.has(k) ? '직접 쓴 글' : '9999']),
)

const money = (raw: string) => raw.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

describe('AC-11417.3 findInput: 구역·묶음 제목 + 줄 이름 + 열 머리 / label 글자로 칸을 찾는다', () => {
  it("AC-11417.3: 업무일지 1 = h4.closing-panel-title + 줄 첫 칸 글자 + 그 줄 input('자동' 표시·앞뒤 빈칸 떼고 견줌)", () => {
    const page = open({ badges: true, spaced: true })
    expect(findInput(document, { j: 1, box: '환자현황', row: '신환' })).toBe(page.inputs('NEW_PATIENT')[0])
    expect(findInput(document, { j: 1, box: '환자현황', row: '재진' })).toBe(page.inputs('RETURN_PATIENT')[0])
    expect(findInput(document, { j: 1, box: '외래 수입', row: '외래 총매출' })).toBe(page.inputs('TOTAL_FEE')[0])
    expect(findInput(document, { j: 1, box: '진료 · 치료현황', row: '씨암' })).toBe(page.inputs('CARM_CNT')[0])
    // 같은 줄 이름 '비급여'는 구역으로 가른다
    expect(findInput(document, { j: 1, box: '외래 수입', row: '비급여' })).toBe(page.inputs('NONINSURED')[0])
    expect(findInput(document, { j: 1, box: '입원수입', row: '비급여' })).toBe(page.inputs('INPAT_NONINSURED')[0])
  })

  it('AC-11417.3: 업무일지 2 표 = h3.cdf-section-title + td.rowlabel + thead th 차례의 열', () => {
    const page = open({ badges: true, spaced: true })
    expect(findInput(document, { j: 2, card: '예약', row: '주사', col: '총갯수' })).toBe(page.inputs('RSV:injection:reserved')[0])
    expect(findInput(document, { j: 2, card: '예약', row: '기타(수액,드레싱등)', col: '취소' })).toBe(
      page.inputs('RSV:etc:canceled')[0],
    )
    expect(findInput(document, { j: 2, card: '예약', row: '실예약환자수', col: '총갯수' })).toBe(page.inputs('RSV_PATIENTS')[0])
    // 제목 옆에 '자동' 표시가 붙은 묶음
    expect(findInput(document, { j: 2, card: '연령별 신환/90일초진/재진', row: '10대미만', col: '재진' })).toBe(
      page.inputs('AGE:10대미만:revisitCnt')[0],
    )
    expect(findInput(document, { j: 2, card: '연령별 신환/90일초진/재진', row: '90대', col: '신환' })).toBe(
      page.inputs('AGE:90대:newCnt')[0],
    )
    // 줄 이름 뒤에 '업로드 시 생략 가능'이 붙은 줄
    expect(findInput(document, { j: 2, card: '치료별 매출', row: '씨암', col: '금액(원)' })).toBe(page.inputs('CARM_AMT')[0])
    const manualRow = findInput(document, { j: 2, card: '치료별 매출', row: '도수', col: '금액(원)' })
    expect(manualRow?.closest('table')).not.toBeNull()
    expect(page.inputs('THR_MANUAL_AMT')).toContain(manualRow)
    // 병원이 이름을 바꾼 기타 줄
    expect(findInput(document, { j: 2, card: '치료별 신환/90일초진/재진 건수', row: '크라이오', col: '90일초진' })).toBe(
      page.inputs('ETC1_F90')[0],
    )
  })

  it('AC-11417.3: 업무일지 2 낱칸 = div.cdf-field > label 글자(표시 떼고 똑같을 때만)', () => {
    const page = open({ spaced: true })
    const field = findInput(document, { j: 2, field: '도수 총금액' })
    expect(field?.closest('.cdf-field')).not.toBeNull()
    expect(page.inputs('THR_MANUAL_AMT')).toContain(field)
    expect(findInput(document, { j: 2, field: 'ESWT Standard' })).toBe(page.inputs('ESWT_STD_CNT')[0])
    expect(findInput(document, { j: 2, field: '주사1회환자' })).toBe(page.inputs('INJECTION_ONCE_PATIENT')[0])
    // 글자 일부만 같은 칸(도수 총금액·도수 기본단가)으로 새지 않는다
    expect(findInput(document, { j: 2, field: '도수' })).toBeNull()
  })

  it("AC-11417.3: 못 찾으면 null — 입력칸 없는 '치료사별 입력' 줄·계산 줄·다른 이름 줄·없는 열·없는 구역", () => {
    open({ therapistRows: true, etcNames: ['기타1', '기타2', '기타3', '기타4'] })
    expect(findInput(document, { j: 1, box: '진료 · 치료현황', row: '도수치료' })).toBeNull()
    expect(findInput(document, { j: 1, box: '진료 · 치료현황', row: '충격파(체충)' })).toBeNull()
    expect(findInput(document, { j: 1, box: '외래 수입', row: '총매출' })).toBeNull()
    expect(findInput(document, { j: 1, box: '없는 구역', row: '신환' })).toBeNull()
    expect(findInput(document, { j: 2, card: '치료별 매출', row: '크라이오', col: '금액(원)' })).toBeNull()
    expect(findInput(document, { j: 2, card: '예약', row: '주사', col: '합계' })).toBeNull()
    expect(findInput(document, { j: 2, card: '없는 묶음', row: '주사', col: '총갯수' })).toBeNull()
    expect(findInput(document, { j: 2, field: '없는 칸' })).toBeNull()
  })

  it('AC-11417.3: 2 탭일 때는 업무일지 1 칸이 화면에 없어 null이다', () => {
    open({ tab: 'w2' })
    expect(findInput(document, { j: 1, box: '환자현황', row: '신환' })).toBeNull()
    expect(findInput(document, { j: 2, card: '예약', row: '주사', col: '총갯수' })).not.toBeNull()
  })
})

describe('AC-11417.3 putValue: 기본 value 설정 함수 + bubbles input 이벤트(React 기억에 들어감)', () => {
  it('AC-11417.3: 숫자칸은 기본 설정 함수로 넣고 bubbles input 이벤트를 쏜다 → React 기억에 들어간다', () => {
    const page = open({ values: { NEW_PATIENT: '3' } })
    const seen: boolean[] = []
    document.addEventListener('input', (e) => seen.push(e.bubbles))
    const el = page.inputs('NEW_PATIENT')[0] as HTMLInputElement
    putValue(el, '12')
    expect(page.state.NEW_PATIENT).toBe('12')
    expect(el.value).toBe('12')
    expect(seen).toEqual([true])
  })

  it('AC-11417.3: (본보기 확인) 그냥 el.value = x 만 하면 화면엔 보여도 React 기억에 안 들어간다', () => {
    const page = open({ values: { NEW_PATIENT: '3' } })
    const el = page.inputs('NEW_PATIENT')[0] as HTMLInputElement
    el.value = '5'
    el.dispatchEvent(new Event('input', { bubbles: true }))
    expect(el.value).toBe('5')
    expect(page.state.NEW_PATIENT).toBe('3')
  })

  it("AC-11417.3: 금액칸(input.money-input)은 '' → input → 쉼표 없는 숫자 → input → blur 차례다", () => {
    const page = open({ values: { TOTAL_FEE: '1000' } })
    const el = page.inputs('TOTAL_FEE')[0] as HTMLInputElement
    expect(el.value).toBe('1,000')
    putValue(el, '11668530')
    expect(page.log.filter((x) => x.key === 'TOTAL_FEE')).toEqual([
      { key: 'TOTAL_FEE', ev: 'input', dom: '' },
      { key: 'TOTAL_FEE', ev: 'input', dom: '11668530' },
      { key: 'TOTAL_FEE', ev: 'blur', dom: '11,668,530' },
    ])
    expect(page.state.TOTAL_FEE).toBe('11668530')
    expect(el.value).toBe('11,668,530')
    expect(document.activeElement).not.toBe(el)
  })

  it('AC-11417.3: 업무일지 2 칸의 input 이벤트가 업무일지 2 영역까지 올라가 고침 있음이 켜진다', () => {
    const page = open()
    expect(page.w2Dirty).toBe(false)
    putValue(page.inputs('RSV_PATIENTS')[0] as HTMLInputElement, '77')
    expect(page.state.RSV_PATIENTS).toBe('77')
    expect(page.w2Dirty).toBe(true)
  })
})

describe('AC-11417.3 fillAll: 칸 표 그대로 채운다', () => {
  it('AC-11417.3: 1 탭 화면에서 131칸(1: 32, 2: 99)을 덮어쓰고 React 기억이 칸 표 그대로다', async () => {
    const page = open({ values: PRE })
    const result = await fillAll(document, fullPlan())
    expect(result).toEqual(ALL_FILLED)
    for (const [code, value] of Object.entries(EXPECTED)) expect(page.state[code], code).toBe(value)
    // 금액칸은 쉼표와 함께 보인다. 도수·충격파 총금액은 치료별 매출 도수·충격파와 같은 값 하나에 칸이 둘
    expect(page.dom('TOTAL_FEE')).toEqual([money('11668530')])
    expect(page.dom('THR_MANUAL_AMT')).toEqual([money(tot(3)), money(tot(3))])
    expect(page.dom('NEW_PATIENT')).toEqual(['7'])
  })

  it('AC-11417.3 AC-11417.4: 넣지 못한 칸은 그 칸만 건너뛰고 까닭과 함께 적는다(치료사별 입력 줄·다른 기타 이름·없어진 낱칸)', async () => {
    const page = open({ therapistRows: true, etcNames: ['크라이오', '기타2', '기타3', '기타4'] })
    document.querySelectorAll('.cdf-field').forEach((f) => {
      if (f.querySelector('label')?.textContent === 'ESWT Radial') f.remove()
    })
    const result = await fillAll(document, fullPlan())
    expect(skips(result).slice(0, 2)).toEqual(['therapist 치료현황 도수치료', 'therapist 치료현황 충격파(체충)'])
    expect(result.skipped).toContainEqual({ where: { j: 2, card: '치료별 신환/90일초진/재진 건수', row: '체외충격파B', col: '신환' }, skip: 'notFound' })
    expect(skips(result)).toContain('notFound 치료별 매출 테이핑')
    expect(skips(result)).toContain('notFound ESWT Radial')
    expect(result.skipped.filter((s) => s.skip === 'notFound')).toHaveLength(9 + 3 + 1)
    expect(result.skipped).toHaveLength(2 + 9 + 3 + 1)
    expect(result.filled).toBe(131 - result.skipped.length)
    // 나머지는 멈추지 않고 채운다
    expect(page.state.CARM_CNT).toBe('400')
    expect(page.state.ETC1_AMT).toBe(tot(6))
    expect(page.state.ETC2_AMT).toBe('')
    expect(page.state.MANUAL_CNT).toBe('')
  })
})

describe('AC-11417.3 fillAll: 값이 없는 칸·직접 입력 칸·select·textarea·기본단가·단추는 건드리지 않는다', () => {
  it('AC-11417.3: 직접 입력 칸·특이사항·상태·기본단가는 그대로이고, 단추는 하나도 누르지 않는다', async () => {
    const page = open({ values: PRE })
    const keys = allKeys()
    const before = Object.fromEntries(keys.map((k) => [k, page.dom(k)]))
    const status = document.querySelector('select') as HTMLSelectElement
    expect(status.value).toBe('confirmed')
    await fillAll(document, fullPlan())
    const untouched = keys.filter((k) => !(k in EXPECTED))
    expect(untouched).toEqual(
      expect.arrayContaining(['offDuty', 'ROUTE_REFERRAL', 'MOU_DEDUCTION', 'EXP:cash', 'BASE:manual', 'BASE:eswt', 'REMARKS']),
    )
    for (const k of untouched) {
      expect(page.state[k], k).toBe(PRE[k])
      expect(page.dom(k), k).toEqual(before[k])
    }
    // 그 칸들에는 이벤트도 쏘지 않았다
    expect(page.log.filter((x) => !(x.key in EXPECTED))).toEqual([])
    expect(status.value).toBe('confirmed')
    expect(page.changes).toEqual([])
    expect(page.clicks).toEqual([])
  })

  it('AC-11417.3: 값이 null인 칸은 쪽지에 있어도 이미 적힌 값 그대로 두고 이벤트도 쏘지 않는다', async () => {
    const page = open({ values: PRE })
    const none = ['REFUND', 'LIPUS_CNT', 'RSV:injection:reserved', 'ETC2_AMT', 'ETC4_RET', 'ESWT_STD_CNT', 'INJECTION_ONCE_PATIENT']
    const result = await fillAll(document, planOf(without(...none)))
    expect(result).toEqual({ filled: 131 - none.length, skipped: [] })
    for (const k of none) {
      expect(page.state[k], k).toBe('9999')
      expect(page.log.some((x) => x.key === k), k).toBe(false)
    }
    expect(page.state.CARM_CNT).toBe('400')
    expect(page.state.ETC1_AMT).toBe(tot(6))
    expect(page.state['RSV:manual:reserved']).toBe('93')
  })

  it('AC-11417.3: 음수 금액도 그대로 들어간다(감액이 더 큰 날 등)', async () => {
    const page = open()
    await fillAll(document, [{ where: { j: 1, box: '외래 수입', row: '감액' }, value: '-33000' }])
    expect(page.state.DEDUCTION).toBe('-33000')
    expect(page.dom('DEDUCTION')).toEqual(['-33,000'])
  })
})

describe('AC-11417.3 fillAll: 탭·숨은 칸·읽기 전용', () => {
  it('AC-11417.3: 1 칸 기다림은 2초까지다', () => {
    expect(W1_WAIT_MS).toBe(2000)
  })

  it('AC-11417.3: 2 탭이면 #closing-tab-w1을 눌러 칸이 생기면 채우고 처음 탭(2)으로 돌아온다', async () => {
    const page = open({ tab: 'w2', values: PRE })
    const result = await fillAll(document, fullPlan())
    expect(result).toEqual(ALL_FILLED)
    expect(page.clicks).toEqual(['closing-tab-w1', 'closing-tab-w2'])
    expect(page.tab()).toBe('w2')
    for (const [code, value] of Object.entries(EXPECTED)) expect(page.state[code], code).toBe(value)
  })

  it('AC-11417.3: 1 칸이 늦게(1.5초) 생겨도 기다렸다 채운다', async () => {
    vi.useFakeTimers()
    const page = open({ tab: 'w2', w1Delay: 1500 })
    const pending = fillAll(document, fullPlan())
    await vi.advanceTimersByTimeAsync(1600)
    const result = await pending
    expect(result.filled).toBe(131)
    expect(page.state.NEW_PATIENT).toBe('7')
    expect(page.tab()).toBe('w2')
  })

  it('AC-11417.3: 2초 안에 1 칸이 안 생기면 1 칸은 못 찾은 칸, 2 칸은 채우고 2 탭으로 돌아온다', async () => {
    vi.useFakeTimers()
    const page = open({ tab: 'w2', w1Delay: 'never' })
    let done = false
    const pending = fillAll(document, fullPlan()).then((r) => {
      done = true
      return r
    })
    await vi.advanceTimersByTimeAsync(W1_WAIT_MS - 100)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    const result = await pending
    expect(result.skipped).toHaveLength(32)
    expect(result.skipped.every((x) => x.skip === 'notFound')).toBe(true)
    expect(skips(result)[0]).toBe('notFound 환자현황 신환')
    expect(result.filled).toBe(99)
    expect(page.tab()).toBe('w2')
    expect(page.clicks).toEqual(['closing-tab-w1', 'closing-tab-w2'])
    expect(page.state.RSV_PATIENTS).toBe('77')
    expect(W1_CODES.every((c) => page.state[c] === '')).toBe(true)
  })

  it('AC-11417.3: 1 탭이면 숨은 업무일지 2 칸(#closing-panel-w2[hidden])도 채우고 탭 단추를 누르지 않는다', async () => {
    const page = open()
    const panel = document.querySelector('#closing-panel-w2') as HTMLElement
    expect(panel.hidden).toBe(true)
    const result = await fillAll(document, fullPlan())
    expect(result.filled).toBe(131)
    expect(page.state.RSV_PATIENTS).toBe('77')
    expect(page.state.ARTHRO_AMT).toBe(tot(2))
    expect(page.w2Dirty).toBe(true)
    expect(panel.hidden).toBe(true)
    expect(page.clicks).toEqual([])
  })

  it('AC-11417.3: 업무일지 1에 채울 값이 없으면 2 탭에서 탭 단추를 누르지 않는다', async () => {
    const page = open({ tab: 'w2' })
    const result = await fillAll(
      document,
      fullPlan().filter((p) => p.where.j === 2),
    )
    expect(result.filled).toBe(99)
    expect(page.clicks).toEqual([])
  })

  it('AC-11417.3: fieldset[disabled] 안 칸뿐이면(본사 열람) 아무것도 바꾸지 않는다', async () => {
    const page = open({ readOnly: true, values: PRE })
    const keys = allKeys()
    const state = { ...page.state }
    const dom = Object.fromEntries(keys.map((k) => [k, page.dom(k)]))
    const result = await fillAll(document, fullPlan())
    expect(result.filled).toBe(0)
    expect(result.skipped).toHaveLength(131)
    expect(result.skipped.every((x) => x.skip === 'locked')).toBe(true)
    expect(page.state).toEqual(state)
    for (const k of keys) expect(page.dom(k), k).toEqual(dom[k])
    expect(page.log).toEqual([])
    expect(page.clicks).toEqual([])
  })
})

describe('AC-11417.3 AC-11417.4 locate: 칸 자리마다 입력칸 또는 넣지 못한 까닭', () => {
  it('AC-11417.3: 찾은 칸은 { input }이고 findInput과 같은 칸이다', () => {
    const page = open()
    const where: Where = { j: 1, box: '환자현황', row: '신환' }
    expect(locate(document, where)).toEqual({ input: page.inputs('NEW_PATIENT')[0] })
    expect(locate(document, { j: 2, field: 'ESWT Standard' })).toEqual({ input: page.inputs('ESWT_STD_CNT')[0] })
  })

  it("AC-11417.4: 줄은 있는데 입력칸 없이 '치료사별 입력'인 줄은 therapist다('치료사별 입력' 표시는 떼고 견줌)", () => {
    open({ therapistRows: true, spaced: true })
    expect(locate(document, { j: 1, box: '진료 · 치료현황', row: '도수치료' })).toEqual({ skip: 'therapist' })
    expect(locate(document, { j: 1, box: '진료 · 치료현황', row: '충격파(체충)' })).toEqual({ skip: 'therapist' })
    expect(findInput(document, { j: 1, box: '진료 · 치료현황', row: '도수치료' })).toBeNull()
  })

  it("AC-17013.10: 바뀐 이름 둘만 재진으로 보고, '진료과별 입력' 줄은 dept다", () => {
    const page = open({ uisFile: true, deptKeys: ['CARM_CNT'] })
    expect(locate(document, { j: 1, box: '환자현황', row: '재진' })).toEqual({ input: page.inputs('RETURN_PATIENT')[0] })
    expect(locate(document, { j: 2, card: '연령별 신환/90일초진/재진', row: '20대', col: '재진' })).toHaveProperty('input')
    expect(locate(document, { j: 1, box: '진료 · 치료현황', row: '씨암' })).toEqual({ skip: 'dept' })
    expect(locate(document, { j: 1, box: '진료 · 치료현황', row: '충격파' })).toEqual({ skip: 'notFound' })
  })

  it('AC-11417.4: 화면에 없는 칸·입력칸 없는 계산 줄·둘 이상 맞는 칸은 notFound다', () => {
    open()
    expect(locate(document, { j: 1, box: '외래 수입', row: '총매출' })).toEqual({ skip: 'notFound' })
    expect(locate(document, { j: 2, card: '치료별 매출', row: '없는 줄', col: '금액(원)' })).toEqual({ skip: 'notFound' })
    expect(locate(document, { j: 2, field: '없는 칸' })).toEqual({ skip: 'notFound' })
    const where: Where = { j: 2, card: '예약', row: '경과', col: '내원' }
    const tr = findInput(document, where)?.closest('tr') as HTMLTableRowElement
    tr.after(tr.cloneNode(true))
    expect(locate(document, where)).toEqual({ skip: 'notFound' })
  })

  it('AC-11417.4: disabled·readOnly·fieldset[disabled] 안 칸은 locked다', () => {
    const page = open({ lockedKeys: ['NEW_PATIENT'] })
    expect(locate(document, { j: 1, box: '환자현황', row: '신환' })).toEqual({ skip: 'locked' })
    ;(page.inputs('TOTAL_FEE')[0] as HTMLInputElement).disabled = true
    expect(locate(document, { j: 1, box: '외래 수입', row: '외래 총매출' })).toEqual({ skip: 'locked' })
    document.body.replaceChildren()
    open({ readOnly: true })
    expect(locate(document, { j: 2, card: '예약', row: '경과', col: '내원' })).toEqual({ skip: 'locked' })
    expect(locate(document, { j: 1, box: '환자현황', row: '신환' })).toEqual({ skip: 'locked' })
  })
})

describe('AC-11417.4 shortPlace: 짧은 줄 이름(못 찾은 칸 글에 쓴다)', () => {
  it.each<[Where, string]>([
    [{ j: 1, box: '환자현황', row: '신환' }, '환자현황 신환'],
    [{ j: 1, box: '진료 · 치료현황', row: '도수치료' }, '치료현황 도수치료'],
    [{ j: 1, box: '외래 수입', row: '감액' }, '외래 수입 감액'],
    [{ j: 1, box: '입원수입', row: '청구' }, '입원수입 청구'],
    [{ j: 2, card: '예약', row: '경과', col: '내원' }, '예약 경과'],
    [{ j: 2, card: '치료별 신환/90일초진/재진 건수', row: '크라이오', col: '90일초진' }, '치료별 건수 크라이오'],
    [{ j: 2, card: '연령별 신환/90일초진/재진', row: '20대', col: '재진' }, '연령별 20대'],
    [{ j: 2, card: '치료별 매출', row: '기타2', col: '금액(원)' }, '치료별 매출 기타2'],
    [{ j: 2, field: 'ESWT Standard' }, 'ESWT Standard'],
    [{ j: 2, field: '도수 총금액' }, '도수 총금액'],
  ])('AC-11417.4: %o → %s (열 이름은 쓰지 않는다)', (where, name) => {
    expect(shortPlace(where)).toBe(name)
  })
})

describe('AC-11417.3 fillAll: 일부만 잠긴 화면', () => {
  it('AC-11417.3: 일부 잠긴 칸은 locked로 건너뛰고 나머지는 채운다', async () => {
    const page = open({ values: PRE, lockedKeys: ['NEW_PATIENT', 'CARM_AMT'] })
    const result = await fillAll(document, fullPlan())
    expect(skips(result)).toEqual(['locked 환자현황 신환', 'locked 치료별 매출 씨암'])
    expect(page.state.NEW_PATIENT).toBe('9999')
    expect(page.state.CARM_AMT).toBe('9999')
    expect(result.filled).toBe(129)
  })
})
