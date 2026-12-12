// @vitest-environment jsdom
// TASK-6 (spec erp-tab design.md 6-3 · 6-4): 안내 몸통(rangeView.ts). 글은 승인된 시안 docs/mockups/erp-tab/(fill-erp confirm · run · end)과
// design.md 6-4 표 그대로이고, 예시 숫자도 시안의 2026년 11월(1일~30일 중 25일 · 새로 17 · 이미 8(작성중 5 · 확정 3) · 건너뛸 5)이다.
// 숫자·날짜는 지어낸 것이고 환자 정보는 없다
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Block, FailWhy, RangeAction, RangeView, RunSummary, ScanSummary } from './rangeTypes'
import { dayList, periodLabel, RANGE_TEXT, renderRange } from './rangeView'

/** 시안의 ERP 안내(PN)만, 꼬리표(<…>)를 떼고 빈칸을 하나로 */
const MOCKUP = (() => {
  const html = readFileSync(path.resolve('docs/mockups/erp-tab/index.html'), 'utf8')
  const from = html.indexOf('const PN = {')
  const to = html.indexOf('function erpHtml()')
  if (from < 0 || to < from) throw new Error('시안에서 ERP 안내를 찾지 못했다')
  return html.slice(from, to).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')
})()
/** design.md 6-4 표 · 글 */
const DESIGN = (() => {
  const all = readFileSync(path.resolve('specs/erp-tab/design.md'), 'utf8')
  return all.slice(all.indexOf('### 6-4.'), all.indexOf('## 7. '))
})()

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

const HOSPITAL = '샘플정형외과의원'
const NOV = (d: number) => `2026-11-${String(d).padStart(2, '0')}`
const ALL = Array.from({ length: 30 }, (_, i) => NOV(i + 1))
const ZERO = [1, 8, 15, 22, 29].map(NOV)
const CONFIRMED = [2, 3, 4].map(NOV)
const DRAFT = [5, 6, 7, 9, 10].map(NOV)
const WRITTEN = [...CONFIRMED, ...DRAFT]
const FILL = ALL.filter((d) => !ZERO.includes(d))
const FRESH = FILL.filter((d) => !WRITTEN.includes(d))
const ZERO_SKIPS = ZERO.map((date) => ({ date, why: 'zero' as const }))

const WRITTEN_LIST = '11/2 확정 · 11/3 확정 · 11/4 확정 · 11/5 · 11/6 · 11/7 · 11/9 · 11/10'
const ZERO_LIST = '11/1 · 11/8 · 11/15 · 11/22 · 11/29'
const SAME_HOSPITAL = `${HOSPITAL} 숫자예요. 이 ERP 화면이 같은 병원인지 확인해 주세요.`
const SAVES = "날마다 ERP의 '전체 저장'과 '일일 상세 저장'을 도우미가 눌러요. 상태(작성중 · 확정)는 그대로 둬요."
const STAY = '도는 동안 이 창을 닫거나 다른 화면으로 옮기지 마세요.'
const AGAIN = '웹앱에서 그날만 골라 다시 채워 주세요.'
const DRAFT_HOW = '이 창에서 그날을 열어 [되살린 입력 버리기]를 누른 뒤, 웹앱에서 그날만 골라 다시 채워 주세요.'
const DRAFT_HINT = '다시 채울 때 그날에 되살린 입력이 보이면 먼저 [되살린 입력 버리기]를 눌러 주세요.'
const UNTOUCHED_END = '직접 넣는 칸(담당자 · 지출 · 특이사항 등)은 건드리지 않았어요.'

function scan(o: Partial<ScanSummary> = {}): ScanSummary {
  return {
    from: NOV(1),
    to: NOV(30),
    fill: FILL,
    fresh: FRESH,
    written: WRITTEN.map((date) => ({ date, status: CONFIRMED.includes(date) ? 'confirmed' : 'draft' })),
    zero: ZERO,
    empty: [],
    unloaded: [],
    ...o,
  }
}
const confirmView = (o: Partial<ScanSummary> = {}): RangeView => ({ kind: 'confirm', hospital: HOSPITAL, scan: scan(o) })
function run(o: Partial<RunSummary> = {}): RunSummary {
  return { from: NOV(1), to: NOV(30), total: 25, saved: [], skipped: [], failed: [], kept: [], remaining: [], ...o }
}

function draw(view: RangeView) {
  const act = vi.fn<(a: RangeAction) => void>()
  const el = renderRange(document, view, act)
  document.body.append(el)
  const $ = <T extends Element = HTMLElement>(sel: string) => el.querySelector<T>(sel)
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...el.querySelectorAll<T>(sel)]
  const kids = () => [...el.children]
  const classes = () => kids().map((c) => c.className)
  const acts = () => $$('.acts button').map(text)
  const button = (label: string) => {
    const found = $$<HTMLButtonElement>('button').find((b) => text(b) === label)
    if (!found) throw new Error(`[${label}] 단추가 없다: ${$$('button').map(text).join(', ')}`)
    return found
  }
  const check = () => $$('.check > *').map(text)
  const warns = () => $$('.warns > li').map(text)
  return { el, act, $, $$, kids, classes, acts, button, check, warns }
}

/** confirm처럼 오늘을 받지 않는 안내는 이 PC 시계로 올해를 안다 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T09:00:00+09:00'))
})

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('AC-11417.2 periodLabel·dayList 날짜 모양', () => {
  it.each<[string, string, string]>([
    ['2026-10-14', '2026-10-14', '10월 14일'],
    ['2026-10-01', '2026-10-31', '10월 1일~31일'],
    ['2026-09-28', '2026-10-03', '9월 28일~10월 3일'],
    ['2025-12-29', '2026-01-02', '2025년 12월 29일~2026년 1월 2일'],
  ])('AC-11417.2: periodLabel(%s, %s)는 %s', (from, to, want) => {
    expect(periodLabel(from, to)).toBe(want)
  })

  it.each<[string, string, string, string]>([
    ['2025-10-14', '2025-10-14', '2026-11-13', '2025년 10월 14일'],
    ['2025-10-01', '2025-10-31', '2026-11-13', '2025년 10월 1일~31일'],
    ['2025-09-28', '2025-10-03', '2026-11-13', '2025년 9월 28일~10월 3일'],
    ['2026-10-14', '2026-10-14', '2026-11-13', '10월 14일'],
    ['2025-12-29', '2026-01-02', '2026-11-13', '2025년 12월 29일~2026년 1월 2일'],
    ['2026-01-02', '2026-01-02', '2027-01-05', '2026년 1월 2일'],
  ])("AC-11417.2: periodLabel(%s, %s, 오늘 %s) — 그 해가 올해가 아니면 앞에 '{Y}년 '", (from, to, today, want) => {
    expect(periodLabel(from, to, today)).toBe(want)
  })

  it("AC-11417.2: dayList는 'M/D'를 ' · '로 잇고 확정한 날은 뒤에 ' 확정', 옛날부터다", () => {
    expect(dayList(WRITTEN, CONFIRMED)).toBe(WRITTEN_LIST)
    expect(dayList(ZERO)).toBe(ZERO_LIST)
    expect(dayList([NOV(9), NOV(4)])).toBe('11/4 · 11/9')
    expect(dayList([])).toBe('')
  })

  it("AC-11417.2: dayList는 10개까지 쓰고 넘으면 ' 외 {k}일'(숫자는 쉼표)이다", () => {
    expect(dayList(FILL.slice(0, 10))).toBe('11/2 · 11/3 · 11/4 · 11/5 · 11/6 · 11/7 · 11/9 · 11/10 · 11/11 · 11/12')
    expect(dayList(FILL.slice(0, 12), [NOV(2)])).toBe('11/2 확정 · 11/3 · 11/4 · 11/5 · 11/6 · 11/7 · 11/9 · 11/10 · 11/11 · 11/12 외 2일')
    const many = Array.from({ length: 1244 }, (_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10))
    expect(dayList(many).endsWith(' 외 1,234일')).toBe(true)
  })
})

describe('AC-11417.8 로그인 화면 · ERP의 다른 화면', () => {
  it("AC-11417.8: 로그인 화면은 '로그인하면 이어 가요.'와 병원 이름 줄뿐이고 단추가 없다", () => {
    const p = draw({ kind: 'login', hospital: HOSPITAL })
    expect(p.kids().map(text)).toEqual(['로그인하면 이어 가요.', `${HOSPITAL} 숫자예요. ERP도 같은 병원으로 로그인해 주세요.`])
    expect(p.$$('button, input')).toHaveLength(0)
  })

  it("AC-11417.8: 다른 화면은 '마감일지 화면을 열면 이어 가요.'와 [마감일지 열기]다", () => {
    const p = draw({ kind: 'elsewhere' })
    expect(p.kids().map(text)).toEqual(['마감일지 화면을 열면 이어 가요.', '마감일지 열기'])
    p.button('마감일지 열기').click()
    expect(p.act.mock.calls).toEqual([[{ kind: 'open' }]])
  })
})

describe('AC-11417.1 살펴보는 중(scanning)', () => {
  it("AC-11417.1: '기간 안 날을 살펴보는 중이에요.' · 진행 막대 · '{N}일 중 {k}일' · '아직 아무 칸도 바꾸지 않아요.' · [그만두기]", () => {
    const p = draw({ kind: 'scanning', total: 31, done: 11 })
    expect(p.kids().map(text)).toEqual(['기간 안 날을 살펴보는 중이에요.', '', '31일 중 11일', '아직 아무 칸도 바꾸지 않아요.', '그만두기'])
    expect(p.classes()).toEqual(['lead', 'prog', 'small', 'small', 'acts'])
    const bar = p.$('.prog') as HTMLElement
    expect(bar.getAttribute('role')).toBe('progressbar')
    expect(bar.getAttribute('aria-valuemax')).toBe('31')
    expect(bar.getAttribute('aria-valuenow')).toBe('11')
    expect((bar.querySelector('i') as HTMLElement).style.width).toBe('35.5%')
    p.button('그만두기').click()
    expect(p.act.mock.calls).toEqual([[{ kind: 'close' }]])
  })

  it('AC-11417.1: 0일이면 막대는 0%다', () => {
    const p = draw({ kind: 'scanning', total: 366, done: 0 })
    expect(text(p.$$('.small')[0])).toBe('366일 중 0일')
    expect((p.$('.prog i') as HTMLElement).style.width).toBe('0%')
  })
})

describe('AC-11417.2 한 번 승인(confirm, 시안 fill-erp&v=confirm)', () => {
  it('AC-11417.2: 시안 그대로 — 굵은 줄 · 병원 이름 · 묶음 셋 · 경고 둘 · 작은 줄 · [닫기]·[덮어쓰고 저장 시작]', () => {
    const p = draw(confirmView())
    expect(text(p.$('.lead'))).toBe('11월 1일~30일 중 25일을 웹앱 숫자로 덮어쓰고 저장해요.')
    expect(p.$$('.small').map(text)).toEqual([SAME_HOSPITAL, STAY])
    expect(p.check()).toEqual([
      '새로 채울 날 17일',
      `이미 적어 둔 날 8일 — 작성중 5일 · 확정 3일 (${WRITTEN_LIST})`,
      `진료 0건이라 건너뛸 날 5일 (${ZERO_LIST})`,
    ])
    expect(p.$$('.check b').map(text)).toEqual(['17일', '8일', '5일'])
    expect(p.warns()).toEqual(['이미 적어 둔 8일도 웹앱 숫자로 바뀌어요. 확정한 날도 바뀌어요.', SAVES])
    expect(p.acts()).toEqual(['닫기', '덮어쓰고 저장 시작'])
    expect(p.button('덮어쓰고 저장 시작').classList.contains('btn-1')).toBe(true)
    expect(p.classes()).toEqual(['lead', 'small', 'check', 'warns', 'small', 'acts'])
    for (const line of [text(p.$('.lead')), ...p.$$('.small').map(text), ...p.check(), ...p.warns(), ...p.acts()]) expect(MOCKUP).toContain(line)
  })

  it('AC-11417.2 AC-11417.3: [덮어쓰고 저장 시작]은 start, [닫기]는 close만 부른다', () => {
    const p = draw(confirmView())
    p.button('덮어쓰고 저장 시작').click()
    p.button('닫기').click()
    expect(p.act.mock.calls).toEqual([[{ kind: 'start' }], [{ kind: 'close' }]])
  })

  it("AC-11417.2: 확정한 날이 없으면 ' 확정한 날도 바뀌어요.'가 없고, 이미 적어 둔 날이 없으면 그 경고 줄과 묶음 줄이 없다", () => {
    const p = draw(confirmView({ written: DRAFT.map((date) => ({ date, status: 'draft' as const })) }))
    expect(p.warns()[0]).toBe('이미 적어 둔 5일도 웹앱 숫자로 바뀌어요.')
    expect(p.check()[1]).toBe('이미 적어 둔 날 5일 — 작성중 5일 · 확정 0일 (11/5 · 11/6 · 11/7 · 11/9 · 11/10)')
    document.body.replaceChildren()
    const none = draw(confirmView({ written: [], fresh: FILL }))
    expect(none.check()).toEqual(['새로 채울 날 25일', `진료 0건이라 건너뛸 날 5일 (${ZERO_LIST})`])
    expect(none.warns()).toEqual([SAVES])
  })

  it("AC-11417.2 AC-11417.5: 살펴볼 때 불러오지 못한 날은 '확인하지 못한 날 {u}일 — 채울 때 다시 불러와요 ({날짜})', 건너뛸 날이 0이면 그 줄이 없다", () => {
    const fresh = FRESH.filter((d) => d !== NOV(12) && d !== NOV(14))
    const p = draw(confirmView({ fresh, unloaded: [NOV(14), NOV(12)], zero: [] }))
    expect(p.check()).toEqual([
      '새로 채울 날 15일',
      `이미 적어 둔 날 8일 — 작성중 5일 · 확정 3일 (${WRITTEN_LIST})`,
      '확인하지 못한 날 2일 — 채울 때 다시 불러와요 (11/12 · 11/14)',
    ])
    expect(text(p.$('.lead'))).toBe('11월 1일~30일 중 25일을 웹앱 숫자로 덮어쓰고 저장해요.')
  })

  it("AC-11417.2 AC-11417.3: 넣을 숫자가 하나도 없는 날은 '넣을 숫자가 없어 건너뛸 날 {n}일 ({날짜})'이다", () => {
    const p = draw(confirmView({ fill: FILL.slice(1), empty: [NOV(2)] }))
    expect(p.check().at(-1)).toBe('넣을 숫자가 없어 건너뛸 날 1일 (11/2)')
  })

  it("AC-11417.2: 하루뿐이면 '{날}을 웹앱 숫자로 덮어쓰고 저장해요.'", () => {
    const p = draw(confirmView({ from: NOV(14), to: NOV(14), fill: [NOV(14)], fresh: [], written: [{ date: NOV(14), status: 'draft' }], zero: [] }))
    expect(text(p.$('.lead'))).toBe('11월 14일을 웹앱 숫자로 덮어쓰고 저장해요.')
    expect(p.check()).toEqual(['이미 적어 둔 날 1일 — 작성중 1일 · 확정 0일 (11/14)'])
  })

  it("AC-11417.2: 그 해가 올해(이 PC 시계)가 아니면 굵은 줄 앞에 '{Y}년 '이 붙는다", () => {
    vi.setSystemTime(new Date('2027-01-05T09:00:00+09:00'))
    expect(text(draw(confirmView()).$('.lead'))).toBe('2026년 11월 1일~30일 중 25일을 웹앱 숫자로 덮어쓰고 저장해요.')
  })

  it("AC-11417.2: 채울 날이 0이면 '{기간}에는 채울 날이 없어요.' · 건너뛸 날 묶음 · [닫기]뿐이다", () => {
    const p = draw(confirmView({ from: NOV(1), to: NOV(8), fill: [], fresh: [], written: [], zero: [NOV(1), NOV(8)] }))
    expect(p.kids().map(text)).toEqual(['11월 1일~8일에는 채울 날이 없어요.', '진료 0건이라 건너뛸 날 2일 (11/1 · 11/8)', '닫기'])
    expect(p.classes()).toEqual(['lead', 'check', 'acts'])
    p.button('닫기').click()
    expect(p.act.mock.calls).toEqual([[{ kind: 'close' }]])
  })
})

describe('AC-11417.3 AC-11417.6 채우는 중(running, 시안 fill-erp&v=run)', () => {
  const running = (o: Partial<Extract<RangeView, { kind: 'running' }>> = {}): RangeView => ({ kind: 'running', total: 25, saved: 11, current: NOV(14), ...o })

  it("AC-11417.3: '25일 중 11일 저장했어요.' · 진행 막대(11/25) · '지금: 11월 14일 채우는 중' · 멈추기 안내 · [멈추기]", () => {
    const p = draw(running())
    const lines = p.kids().map(text)
    expect(lines).toEqual([
      '25일 중 11일 저장했어요.',
      '',
      '지금: 11월 14일 채우는 중',
      '[멈추기]를 누르면 지금 날까지 저장하고 멈춰요. 멈춘 뒤 다시 시작하면 남은 날부터 이어 가요.',
      '멈추기',
    ])
    expect(p.classes()).toEqual(['lead', 'prog', 'small', 'small', 'acts'])
    const bar = p.$('.prog') as HTMLElement
    expect([bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax')]).toEqual(['11', '25'])
    expect((bar.querySelector('i') as HTMLElement).style.width).toBe('44%')
    for (const line of lines) expect(MOCKUP).toContain(line)
  })

  it("AC-11417.6: [멈추기]를 누르면 stop을 한 번 부르고, 단추는 막히고 글자가 '멈추는 중…'이다", () => {
    const p = draw(running())
    const stop = p.button('멈추기')
    stop.click()
    expect(p.act.mock.calls).toEqual([[{ kind: 'stop' }]])
    expect(stop.disabled).toBe(true)
    expect(text(stop)).toBe('멈추는 중…')
    stop.click()
    expect(p.act).toHaveBeenCalledTimes(1)
  })

  it("AC-11417.6: stopping이면 처음부터 '멈추는 중…'으로 막혀 있다", () => {
    const p = draw(running({ stopping: true }))
    const stop = p.button('멈추는 중…')
    expect(stop.disabled).toBe(true)
    stop.click()
    expect(p.act).not.toHaveBeenCalled()
  })
})

describe('AC-11417.5 AC-11417.9 결과 줄(멈춤 · 끝이 같이 씀)', () => {
  it.each<[FailWhy, string]>([
    ['load', 'ERP가 그날을 불러오지 못했어요.'],
    ['w1Error', 'ERP가 업무일지 1 저장 오류를 알렸어요.'],
    ['w1Timeout', 'ERP가 업무일지 1을 저장했다는 답을 주지 않았어요.'],
    ['w2Error', 'ERP가 업무일지 2 저장 오류를 알렸어요(업무일지 1은 저장됨).'],
    ['w2Timeout', 'ERP가 업무일지 2를 저장했다는 답을 주지 않았어요(업무일지 1은 저장됨).'],
    ['w1Missing', 'ERP 업무일지 1 저장 단추를 누르지 못했어요.'],
    ['w2Missing', 'ERP 업무일지 2 저장 단추를 누르지 못했어요(업무일지 1은 저장됨).'],
  ])("AC-11417.5 AC-11417.11: 저장 못 한 날이 하루면 '저장 못 한 날 1일 — {M/D}: {까닭 %s} 웹앱에서 그날만 골라 다시 채워 주세요.' 한 줄이다", (why, line) => {
    const p = draw({ kind: 'end', run: run({ saved: FILL.slice(1), failed: [{ date: NOV(2), why }] }) })
    expect(text(p.$('.check .bad'))).toBe('저장 못 한 날 1일')
    expect(p.check()).toEqual([`저장 못 한 날 1일 — 11/2: ${line} ${AGAIN} ${DRAFT_HINT}`])
    expect(p.$('.fails')).toBeNull()
  })

  it('AC-11417.5 AC-11417.9: 진료 0건 · 넣을 숫자 없음 · 저장하지 않은 입력이 남은 날(할 일) · 저장 못 한 날(날마다 까닭, 할 일은 한 번) 차례이고, 날짜는 옛날부터다', () => {
    const p = draw({
      kind: 'end',
      run: run({
        saved: [NOV(2)],
        skipped: [...ZERO_SKIPS, { date: NOV(12), why: 'draft' }, { date: NOV(30), why: 'empty' }, { date: NOV(9), why: 'draft' }],
        failed: [
          { date: NOV(20), why: 'w2Timeout' },
          { date: NOV(5), why: 'load' },
        ],
      }),
    })
    expect(p.$$('.check > *').map((c) => c.className)).toEqual(['', '', '', 'small', 'bad', 'fails', 'small'])
    expect(p.$$('.check > p').map(text)).toEqual([
      `건너뛴 날 5일 — 진료 0건 (${ZERO_LIST})`,
      '건너뛴 날 1일 — 넣을 숫자 없음 (11/30)',
      '건너뛴 날 2일 — 저장하지 않은 입력이 남은 날 (11/9 · 11/12)',
      DRAFT_HOW,
      '저장 못 한 날 2일',
      `${AGAIN} ${DRAFT_HINT}`,
    ])
    expect(p.$$('.fails li').map(text)).toEqual([
      '11/5: ERP가 그날을 불러오지 못했어요.',
      '11/20: ERP가 업무일지 2를 저장했다는 답을 주지 않았어요(업무일지 1은 저장됨).',
    ])
    expect(p.$$('.check b').map(text)).toEqual(['5일', '1일', '2일'])
    for (const line of [AGAIN, DRAFT_HOW, DRAFT_HINT, '저장하지 않은 입력이 남은 날']) expect(DESIGN + MOCKUP).toContain(line)
  })
})

describe('AC-11417.10 넣지 못한 칸(결과 줄 맨 끝)', () => {
  const ASK = '이 칸은 ERP에서 직접 확인해 주세요.'

  it('AC-11417.10: 칸 이름 · 까닭마다 한 줄에 날짜를 모으고(같은 칸은 하루에 한 번), 끝에 직접 확인하라는 글이 있다', () => {
    const p = draw({
      kind: 'end',
      run: run({
        saved: FILL,
        kept: [
          { date: NOV(3), place: '치료현황 도수치료', why: 'therapist' },
          { date: NOV(2), place: '치료현황 도수치료', why: 'therapist' },
          { date: NOV(2), place: '예약 경과', why: 'locked' },
          { date: NOV(2), place: '예약 경과', why: 'locked' },
          { date: NOV(4), place: 'ESWT Radial', why: 'notFound' },
        ],
      }),
    })
    expect(p.check()).toEqual([
      '넣지 못한 칸 — 치료현황 도수치료: 치료사별로 적는 줄이라 그대로 뒀어요 (11/2 · 11/3)',
      '넣지 못한 칸 — 예약 경과: 잠긴 칸이라 그대로 뒀어요 (11/2)',
      '넣지 못한 칸 — ESWT Radial: 화면에서 찾지 못했어요 (11/4)',
      ASK,
    ])
    expect(p.$$('.check > *').map((c) => c.className)).toEqual(['', '', '', 'small'])
    expect(p.$$('.check b')).toEqual([])
    for (const line of ['치료사별로 적는 줄이라 그대로 뒀어요', '잠긴 칸이라 그대로 뒀어요', '화면에서 찾지 못했어요', '넣지 못한 칸 — ', ASK]) {
      expect(DESIGN).toContain(line)
    }
  })

  it("AC-11417.10: 5줄까지 쓰고 넘으면 '넣지 못한 칸이 {n}가지 더 있어요.'이고, 저장 못 한 날 뒤에 온다", () => {
    const kept = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ date: NOV(2), place: `가 ${n}`, why: 'therapist' as const }))
    const p = draw({ kind: 'stopped', run: run({ saved: [NOV(2)], failed: [{ date: NOV(3), why: 'load' }], kept, remaining: [NOV(4)] }) })
    const lines = p.check()
    expect(lines).toHaveLength(1 + 5 + 1 + 1)
    expect(lines[0]).toMatch(/^저장 못 한 날 1일/)
    expect(lines[5]).toBe('넣지 못한 칸 — 가 5: 치료사별로 적는 줄이라 그대로 뒀어요 (11/2)')
    expect(lines.slice(6)).toEqual(['넣지 못한 칸이 2가지 더 있어요.', ASK])
  })

  it('AC-11417.10: 멈춘 안내에도 보이고, 칸 이름은 글자로만 그린다', () => {
    const kept = [{ date: NOV(2), place: '<b>칸</b>', why: 'locked' as const }]
    const p = draw({ kind: 'blocked', block: { kind: 'dialog' }, run: run({ saved: [NOV(2)], kept, remaining: [NOV(3)] }) })
    expect(p.check()).toEqual(['넣지 못한 칸 — <b>칸</b>: 잠긴 칸이라 그대로 뒀어요 (11/2)', ASK])
    expect(p.$('.check b')).toBeNull()
  })
})

describe('AC-11417.5 끝(end, 시안 fill-erp&v=end)', () => {
  it("AC-11417.5: 시안 그대로 — '24일을 웹앱 숫자로 저장했어요.' · 건너뛴 날 5일 · 저장 못 한 날 1일 · 작은 줄 · [닫기]", () => {
    const p = draw({ kind: 'end', run: run({ saved: FILL.filter((d) => d !== NOV(20)), skipped: ZERO_SKIPS, failed: [{ date: NOV(20), why: 'w1Timeout' }] }) })
    expect(text(p.$('.lead'))).toBe('24일을 웹앱 숫자로 저장했어요.')
    expect(text(p.$('.lead .ok'))).toBe('24일')
    const failed = `저장 못 한 날 1일 — 11/20: ERP가 업무일지 1을 저장했다는 답을 주지 않았어요. ${AGAIN}`
    expect(p.check()).toEqual([`건너뛴 날 5일 — 진료 0건 (${ZERO_LIST})`, `${failed} ${DRAFT_HINT}`])
    expect(text(p.$('.pb > .small'))).toBe(UNTOUCHED_END)
    expect(p.acts()).toEqual(['닫기'])
    expect(p.classes()).toEqual(['lead', 'check', 'small', 'acts'])
    for (const line of [text(p.$('.lead')), p.check()[0], failed, UNTOUCHED_END]) expect(MOCKUP).toContain(line)
    p.button('닫기').click()
    expect(p.act.mock.calls).toEqual([[{ kind: 'close' }]])
  })

  it("AC-11417.5: 0인 줄은 없고, 저장한 날이 0이면 '저장한 날이 없어요.'", () => {
    const all = draw({ kind: 'end', run: run({ saved: FILL }) })
    expect(text(all.$('.lead'))).toBe('25일을 웹앱 숫자로 저장했어요.')
    expect(all.$('.check')).toBeNull()
    document.body.replaceChildren()
    const none = draw({ kind: 'end', run: run({ skipped: [{ date: NOV(2), why: 'draft' }] }) })
    expect(text(none.$('.lead'))).toBe('저장한 날이 없어요.')
    expect(none.$('.lead .ok')).toBeNull()
    expect(none.check()).toEqual(['건너뛴 날 1일 — 저장하지 않은 입력이 남은 날 (11/2)', DRAFT_HOW])
  })
})

describe('AC-11417.6 멈춤(stopped)', () => {
  it("AC-11417.6: '멈췄어요. {K}일 저장했어요.' · '남은 날 {R}일 ({날짜})' · 결과 줄 · [닫기]·[이어서 하기]", () => {
    const p = draw({ kind: 'stopped', run: run({ saved: FILL.slice(0, 11), remaining: FILL.slice(11), skipped: ZERO_SKIPS }) })
    expect(text(p.$('.lead'))).toBe('멈췄어요. 11일 저장했어요.')
    expect(p.classes()).toEqual(['lead', '', 'check', 'acts'])
    expect(text(p.kids()[1])).toBe('남은 날 14일 (11/14 · 11/16 · 11/17 · 11/18 · 11/19 · 11/20 · 11/21 · 11/23 · 11/24 · 11/25 외 4일)')
    expect(p.check()).toEqual([`건너뛴 날 5일 — 진료 0건 (${ZERO_LIST})`])
    expect(p.acts()).toEqual(['닫기', '이어서 하기'])
    expect(p.button('이어서 하기').classList.contains('btn-1')).toBe(true)
    p.button('이어서 하기').click()
    expect(p.act.mock.calls).toEqual([[{ kind: 'resume' }]])
  })
})

describe('AC-11417.4 멈춘 까닭(blocked, design.md 6-4 표)', () => {
  const blocked = (block: Block): RangeView => ({ kind: 'blocked', block, run: run({ saved: [NOV(2)], remaining: FILL.slice(1) }) })

  it.each<[string, Block, string, string, boolean]>([
    ['dialog', { kind: 'dialog' }, 'ERP 화면에 안내 창이 떠서 멈췄어요.', '그 안내 창을 보고 닫은 뒤 [이어서 하기]를 눌러 주세요.', true],
    [
      'noSaveBar',
      { kind: 'noSaveBar' },
      '업무일지 2 저장 줄이 없어 멈췄어요.',
      'ERP에 진료실이 하나 이상 있어야 업무일지 2를 저장할 수 있어요. 확인한 뒤 [이어서 하기]를 눌러 주세요.',
      true,
    ],
    [
      'dateChanged',
      { kind: 'dateChanged' },
      '채우는 동안 ERP 마감 일자가 바뀌어 멈췄어요.',
      '그날은 저장하지 않았어요. 도는 동안에는 마감 일자를 바꾸지 말고 [이어서 하기]를 눌러 주세요.',
      true,
    ],
    [
      'dateChanged(업무일지 1 저장 뒤)',
      { kind: 'dateChanged', w1Saved: true },
      '채우는 동안 ERP 마감 일자가 바뀌어 멈췄어요.',
      '그날은 업무일지 1만 저장했어요. 도는 동안에는 마감 일자를 바꾸지 말고 [이어서 하기]를 눌러 주세요.',
      true,
    ],
    ['readOnly', { kind: 'readOnly' }, '이 화면은 읽기 전용이라 저장할 수 없어요(본사 열람 등).', '저장할 수 있는 계정으로 로그인해 주세요.', false],
    [
      'todayOnly',
      { kind: 'todayOnly' },
      '이 계정은 오늘 마감일지만 열 수 있어 채울 수 없어요.',
      '날짜를 고를 수 있는 계정으로 로그인해 주세요. 아무 칸도 바꾸지 않았어요.',
      false,
    ],
    [
      'cellsMissing',
      { kind: 'cellsMissing', places: ['치료현황 씨암', '예약 경과'] },
      'ERP 화면에서 찾지 못한 칸이 2개 있어 멈췄어요.',
      'ERP 화면이 바뀌었을 수 있어요. 그날은 아무 칸도 바꾸지 않았어요. 못 찾은 칸: 치료현황 씨암 · 예약 경과',
      false,
    ],
    [
      'noSaveButton',
      { kind: 'noSaveButton' },
      'ERP 저장 단추를 찾지 못해 멈췄어요.',
      "'전체 저장'과 '일일 상세 저장'이 하나씩 있어야 해요. ERP 화면이 바뀌었을 수 있어요. 그날은 아무 칸도 바꾸지 않았어요.",
      false,
    ],
    [
      'unexpected',
      { kind: 'unexpected' },
      '채우다가 뜻밖의 문제가 생겨 멈췄어요.',
      "이 창을 새로 고치면(F5) 처음부터 다시 살펴봐요. 저장한 날은 '이미 적어 둔 날'로 보여요.",
      false,
    ],
  ])('AC-11417.4 AC-11417.11: %s는 무엇 · 어떻게 · 저장한 날과 남은 날, [이어서 하기]는 그 자리에서 고칠 수 있을 때만', (_kind, block, what, how, resume) => {
    const p = draw(blocked(block))
    expect(p.kids().slice(0, 3).map(text)).toEqual([what, how, '1일 저장했어요. 남은 24일은 하지 않았어요.'])
    expect(p.classes()).toEqual(['lead', 'small', '', 'acts'])
    expect(p.acts()).toEqual(resume ? ['닫기', '이어서 하기'] : ['닫기'])
  })

  it('AC-11417.4: 멈춤 표의 새 글이 design.md 6-4절 그대로다', () => {
    const { blocked: b } = RANGE_TEXT
    for (const line of [b.dateChanged.howW1, b.dialog.how, b.readOnly.how, b.todayOnly.what, b.todayOnly.how, b.unexpected.what, b.unexpected.how]) expect(DESIGN).toContain(line)
  })

  it("AC-11417.4: 못 찾은 칸 이름은 같은 이름을 한 번만, 5개까지 쓰고 넘으면 ' 외 n개'다", () => {
    const places = ['가 1', '가 1', '가 2', '가 3', '가 4', '가 5', '가 6', '가 7']
    const p = draw(blocked({ kind: 'cellsMissing', places }))
    expect(text(p.$('.lead'))).toBe('ERP 화면에서 찾지 못한 칸이 8개 있어 멈췄어요.')
    expect(text(p.$('.small'))).toMatch(/못 찾은 칸: 가 1 · 가 2 · 가 3 · 가 4 · 가 5 외 2개$/)
  })

  it('AC-11417.9: 멈춤 안내에도 결과 줄(되살린 입력 · 저장 못 한 날)이 보인다', () => {
    const p = draw({ kind: 'blocked', block: { kind: 'dialog' }, run: run({ skipped: [{ date: NOV(3), why: 'draft' }], remaining: [NOV(4)] }) })
    expect(p.check()).toEqual(['건너뛴 날 1일 — 저장하지 않은 입력이 남은 날 (11/3)', DRAFT_HOW])
  })
})

describe('AC-11417.2 글', () => {
  it('AC-11417.2: 병원 이름 · 칸 이름은 글자로만 그린다(꼬리표로 읽지 않음)', () => {
    const p = draw({ kind: 'confirm', hospital: '<b id="x">병원</b>', scan: scan() })
    expect(p.$('#x')).toBeNull()
    expect(text(p.$('.small'))).toContain('<b id="x">병원</b> 숫자예요.')
    const q = draw({ kind: 'blocked', block: { kind: 'cellsMissing', places: ['<i id="y">칸</i>'] }, run: run() })
    expect(q.$('#y')).toBeNull()
  })

  it('AC-11417.2: 머리 작은 글은 시안의 세 머리와 같은 꼴이다', () => {
    expect(RANGE_TEXT.head).toEqual({
      login: '웹앱 숫자 채우기',
      elsewhere: '웹앱 숫자 채우기',
      scanning: '웹앱 숫자 채우기 · 살펴보는 중',
      confirm: '웹앱 숫자 채우기 · 확인',
      running: '웹앱 숫자 채우기 · 저장 중',
      stopped: '웹앱 숫자 채우기 · 멈춤',
      blocked: '웹앱 숫자 채우기 · 멈춤',
      end: '웹앱 숫자 채우기 · 끝',
    })
    for (const kind of ['confirm', 'running', 'end'] as const) expect(MOCKUP).toContain(RANGE_TEXT.head[kind])
  })
})
