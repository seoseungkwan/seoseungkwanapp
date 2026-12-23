import { describe, expect, it } from 'vitest'
import { buildBitList } from '@/lib/erp/bitList'
import { bitAll, sampleDay, zeroDay } from '@/lib/erp/erp.test.data'
import { readFillJob } from '@/lib/erp/fillJob'
import { jobOf } from '@/lib/erp/job'
import type { ErpWhy } from '@/types/erp'
import { dayName, endOf } from './texts'
import { filledCells, fillDays, numbersOf } from './numbers'
import { sayOf } from './phone.test.data'

// 폰이 받은 쪽지 글 → 화면 숫자(specs/phone-erp AC-19402.1 ~ .4)와 끝 화면 글(AC-19405.3 · .4). 숫자는 모두 지어낸 값이다

const DAY = '2026-12-23'

describe('쪽지 → 하루 숫자', () => {
  it('AC-19402.1: 네 칸은 환자 합계 · 신환 · 외래 총매출 · 진료수납액이고 쉼표를 붙인다', () => {
    const [day] = numbersOf(sayOf([sampleDay(DAY)]))!.days
    expect(day.tiles).toEqual([
      { name: '환자 합계', value: '84', unit: '명' },
      { name: '신환', value: '7', unit: '명' },
      { name: '외래 총매출', value: '11,668,530', unit: '' },
      { name: '진료수납액', value: '5,571,630', unit: '' },
    ])
  })

  it('AC-19402.1: 묶음은 환자현황 · 진료 · 치료현황 · 외래 수입 · 입원수입 · 업무일지 2 차례이고, 업무일지 2 안에 작은 묶음 다섯이 있다', () => {
    const [day] = numbersOf(sayOf([sampleDay(DAY)]))!.days
    expect(day.sections.map(({ name }) => name)).toEqual(['환자현황', '진료 · 치료현황', '외래 수입', '입원수입', '업무일지 2'])
    expect(day.sections[0]).toMatchObject({ count: '6칸', subs: [] })
    expect(day.sections[0].rows.map(({ name, text }) => [name, text])).toEqual([
      ['신환', '7'], ['90일초진', '10'], ['재진', '52'], ['물리치료내원', '11'], ['진찰료 산정안함', '4'], ['합계', '84'],
    ])
    const journal = day.sections[4]
    expect(journal.rows).toEqual([])
    expect(journal.subs.map(({ name }) => name)).toEqual(['예약', '치료별 건수', '연령별', '운영 지표', '치료별 매출'])
    // 열이 있는 표는 줄 이름 뒤에 열을 붙이고, 열이 하나뿐인 줄은 붙이지 않는다
    expect(journal.subs[0].rows.some(({ name }) => name.endsWith(' · 총갯수'))).toBe(true)
    expect(journal.subs[0].rows.at(-1)!.name).toBe('실예약환자수')
    expect(journal.subs[4].rows[0].name).toBe('씨암')
  })

  it('AC-19402.1: 빈칸이 있으면 n칸 · 빈칸 m이고, 그 줄은 ERP 마감 표와 같은 까닭 글이다', () => {
    const picks = { ...bitAll().picks, lipus: [], nail: [], ct: [], surgery: [] }
    const [day] = numbersOf(sayOf([sampleDay(DAY)], bitAll({ picks })))!.days
    const care = day.sections[1]
    expect(care.count).toBe('6칸 · 빈칸 4')
    expect(care.rows.find(({ name }) => name === '리푸스')).toEqual({ name: '리푸스', text: '코드 안 고름', blank: true })
    expect(care.rows.find(({ name }) => name === '씨암')!.blank).toBe(false)
  })

  it('AC-19402.4: 쪽지의 칸은 하나도 빠짐없이 화면 줄에 있고, 채울 칸 수는 값이 있는 칸 수다(본 것 = 서명한 것)', () => {
    const say = sayOf([sampleDay(DAY)], bitAll({ picks: { ...bitAll().picks, ct: [] } }))
    const job = readFillJob(JSON.parse(say.job))!
    const nums = numbersOf(say)!
    const rows = nums.days[0].sections.flatMap(({ rows, subs }) => [...rows, ...subs.flatMap((sub) => sub.rows)])
    expect(rows).toHaveLength(job.cells.length)
    const filled = job.days[0].values.filter((value) => value !== null)
    expect(rows.filter(({ blank }) => !blank).map(({ text }) => text.replaceAll(',', '')).sort()).toEqual([...filled].sort())
    expect(nums.days[0].filled).toBe(filled.length)
    expect(filledCells(nums)).toBe(filled.length)
    expect(nums.job).toBe(say.job)
    expect(nums.hospital).toBe('샘플정형외과의원')
  })

  it('AC-19402.4: 모르는 구역의 칸도 숨기지 않고 제 이름의 묶음으로 보인다. 까닭 없는 빈칸은 비워 둠이다', () => {
    const say = sayOf([sampleDay(DAY)])
    const job = readFillJob(JSON.parse(say.job))!
    job.cells.push({ j: 1, box: '새 구역', row: '새 줄' }, { j: 2, card: '새 표', row: '새 줄', col: '새 열' })
    job.days[0].values.push('3', null)
    const nums = numbersOf({ ...say, job: JSON.stringify(job), whys: [[...say.whys[0], null, null]] })!
    expect(nums.days[0].sections.find(({ name }) => name === '새 구역')!.rows).toEqual([{ name: '새 줄', text: '3', blank: false }])
    expect(nums.days[0].sections.at(-1)!.subs.at(-1)).toEqual({ name: '새 표', count: '0칸 · 빈칸 1', rows: [{ name: '새 줄 · 새 열', text: '비워 둠', blank: true }] })
  })

  it('AC-19402.2 · AC-19402.3: 여러 날은 날짜 차례이고 진료 0건인 날은 채울 날에서 뺀다', () => {
    const nums = numbersOf(sayOf([sampleDay('2026-12-18'), zeroDay('2026-12-20'), sampleDay('2026-12-22')]))!
    expect(nums.days.map(({ date, zero }) => [date, zero])).toEqual([['2026-12-18', false], ['2026-12-20', true], ['2026-12-22', false]])
    expect(fillDays(nums).map(({ date }) => date)).toEqual(['2026-12-18', '2026-12-22'])
    // 진료 0건 날의 칸은 채우지 않으므로 셈에 넣지 않는다
    expect(filledCells(nums)).toBe(nums.days[0].filled + nums.days[2].filled)
    expect(fillDays(numbersOf(sayOf([zeroDay(DAY)]))!)).toEqual([])
  })

  it('AC-19402.1: 확인할 것은 그날 것만 붙는다. 쪽지가 아니면 null', () => {
    const unpaid = { ...sampleDay('2026-12-22'), warnings: { ...sampleDay().warnings, unpaidVisits: 2 } }
    const nums = numbersOf(sayOf([sampleDay('2026-12-21'), unpaid]))!
    expect(nums.days.map(({ warns }) => warns)).toEqual([[], ['수납이 끝나지 않은 진료 2건이 있어요.']])
    expect(numbersOf({ k: 'erpNums', from: DAY, to: DAY, job: '{}', whys: [], warns: [], notes: [] })).toBeNull()
  })

  it('AC-19402.4: ERP 마감 탭의 [ERP에 채우기]와 같은 목록 · 같은 쪽지에서 나온다', () => {
    const list = buildBitList([sampleDay(DAY)], bitAll())
    const say = sayOf([sampleDay(DAY)])
    const mine = JSON.parse(say.job) as { cells: unknown; days: unknown }
    const theirs = jobOf(list, '샘플정형외과의원', 1, 'x')
    expect({ cells: mine.cells, days: mine.days }).toEqual({ cells: theirs.cells, days: theirs.days })
    expect(say.whys[0].every((why: ErpWhy | null, i: number) => why === null || theirs.days[0].values[i] === null)).toBe(true)
  })
})

describe('끝 화면 글', () => {
  const report = { s: 'done', days: 1, cells: 111, skipped: 0, failed: 0, missed: 0, why: 'none' } as const
  const end = { id: 'job-1', at: 1, from: DAY, to: DAY, days: 1, blank: 20, report }
  const week = { ...end, from: '2026-12-18', to: '2026-12-22', days: 4 }

  it('AC-19405.3: 다 저장하면 저장했어요와 채운 칸 · 비워 둔 칸만 있다', () => {
    expect(dayName(DAY)).toBe('12월 23일 (수)')
    expect(endOf(end)).toEqual({
      tone: 'ok',
      title: '12월 23일 마감일지를 저장했어요',
      rows: [['채운 칸', '111칸'], ['비워 둔 칸', '20칸']],
      notes: [
        '비워 둔 칸은 코드 설정에서 고르지 않은 줄이에요. 담당자 · 지출 · 특이사항처럼 직접 적는 칸은 건드리지 않았어요.',
        '확정은 하지 않았어요. ERP에서 보고 직접 해 주세요.',
      ],
    })
    expect(endOf({ ...week, report: { ...report, days: 4, cells: 1444 } })).toMatchObject({ tone: 'ok', title: '4일 마감일지를 저장했어요', rows: [['채운 칸', '1,444칸'], ['비워 둔 칸', '20칸']] })
    expect(endOf({ ...end, report: { ...report, missed: 2 } }).rows).toContainEqual(['못 넣은 칸', '2칸'])
  })

  it.each([
    ['일부만 저장', { ...report, days: 3, failed: 1, why: 'w2' }, '4일 중 3일을 저장했어요', [['저장한 날', '3일'], ['저장 못 한 날', '1일']], 'ERP가 업무일지 2를 저장하지 못했어요(업무일지 1은 저장됨).'],
    ['멈춤', { ...report, s: 'stopped', days: 2 }, '4일 중 2일을 저장했어요', [['저장한 날', '2일']], '[멈추기]를 눌러 멈췄어요. 남은 날은 다시 채워 주세요.'],
    ['바로 멈춤', { ...report, s: 'stopped', days: 0, cells: 0 }, '채우지 않고 멈췄어요', [['저장한 날', '0일']], '[멈추기]를 눌러 멈췄어요. 남은 날은 다시 채워 주세요.'],
    ['모두 확정', { ...report, days: 0, cells: 0, skipped: 4 }, '이미 확정한 날이라 채우지 않았어요', [['저장한 날', '0일'], ['건너뛴 날', '4일']], '건너뛴 날은 ERP에서 확정했거나 저장하지 않은 입력이 남은 날이에요.'],
    ['막힘', { ...report, s: 'blocked', days: 0, cells: 0, why: 'dialog' }, '채우지 못하고 멈췄어요', [['저장한 날', '0일']], 'ERP 화면에 안내 창이 떠서 멈췄어요. 병원 PC에서 그 안내 창을 닫은 뒤 다시 해 주세요.'],
    ['모두 저장 못 함', { ...report, s: 'failed', days: 0, cells: 0, failed: 4, why: 'load' }, '저장하지 못했어요', [['저장한 날', '0일'], ['저장 못 한 날', '4일']], 'ERP가 그날을 불러오지 못했어요.'],
    ['화면이 바뀜', { ...report, s: 'elsewhere', days: 0, cells: 0 }, '채우지 못하고 멈췄어요', [['저장한 날', '0일']], 'ERP 창이 다른 화면으로 바뀌어 멈췄어요. 채우는 동안에는 그 창을 그대로 두어 주세요.'],
  ] as const)('AC-19405.4: %s이면 다 저장했다고 말하지 않는다', (_, part, title, rows, note) => {
    const view = endOf({ ...week, report: part })
    expect(view.tone).toBe('part')
    expect(view.title).toBe(title)
    expect(view.rows).toEqual(expect.arrayContaining(rows.map((row) => [...row])))
    expect(view.notes).toContain(note)
    expect(JSON.stringify(view)).not.toMatch(/마감일지를 저장했어요/)
  })
})
