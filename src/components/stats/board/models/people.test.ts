import { describe, expect, it } from 'vitest'
import { injRates } from '@/components/stats/report/injRate'
import { rateSummary } from '@/lib/calendar/counts'
import type { CalCountRow } from '@/types/calendar'
import type { BoardCtx, CardModel, RxPick, Viz } from '@/types/statsBoard'
import { blankSources, collectAll, type BoardData, type BoardSources } from '../collect'
import { itemsOf } from '../registry'
import { PEOPLE_KEYS, PEOPLE_PERIODS, peopleSources } from '../fixtures/people'
import { cardModel, NOT_READY } from './index'
import { MODELS } from './people'

// 원장님·치료사 탭 카드 모델 22개(spec stats-board REQ-10015 · REQ-10004). 숫자 · 이름은 모두 fixtures/people.ts의 지어낸 값이다

const LAST = PEOPLE_PERIODS.last
const ITEMS = itemsOf('people')
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const ctxOf = (rx: RxPick): BoardCtx => ({ doc: null, rx, cmp: 'prev' })
const GROUP = ctxOf({ kind: 'group', key: PEOPLE_KEYS.도수 })
const CODE = ctxOf({ kind: 'code', code: 'DS060' })
const NOT_LOADED = { title: '이 기간은 아직 불러오지 않았어요', text: '[이 기간 불러오기]를 누르면 보여요.' }
const SINGLE = '원장님이 한 분이라 나누어 볼 것이 없어요.'

const dataOf = (src: BoardSources = peopleSources(LAST)): BoardData => collectAll(src)
const model = (id: string, data: BoardData = dataOf(), ctx: BoardCtx = ALL): CardModel => MODELS[id]!(data, ctx)
function ok(m: CardModel) {
  if (m.kind !== 'ok') throw new Error(`ok가 아니다: ${JSON.stringify(m)}`)
  return m
}
function vizOf<K extends Viz['kind']>(viz: Viz | null, kind: K): Extract<Viz, { kind: K }> {
  if (viz === null || viz.kind !== kind) throw new Error(`${kind} 그림이 아니다: ${JSON.stringify(viz)}`)
  return viz as Extract<Viz, { kind: K }>
}

/** 어느 값에도 NaN · Infinity · undefined가 없고, 글에도 그 글자가 없다 */
function bad(value: unknown, path = '$'): string | null {
  if (value === undefined) return path
  if (typeof value === 'number') return Number.isFinite(value) ? null : path
  if (typeof value === 'string') return /NaN|undefined|Infinity/.test(value) ? `${path}: ${value}` : null
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) {
      const found = bad(item, `${path}[${i}]`)
      if (found) return found
    }
    return null
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      const found = bad(item, `${path}.${key}`)
      if (found) return found
    }
  }
  return null
}

describe('AC-10015.1 원장님·치료사 탭 22개 모두 모델이 있다', () => {
  it('AC-10015.1: 항목 목록의 people 22개 = 이 파일 MODELS 열쇠', () => {
    expect(ITEMS).toHaveLength(22)
    expect(Object.keys(MODELS).sort()).toEqual(ITEMS.map((item) => item.id).sort())
  })
})

// 표 칸 · 그림 글 · 한 줄 글에서 소수 없는 비율 글('50%')을 찾는다. 비교 한 줄(compare)은 보지 않는다
const WHOLE_PCT = /(^|[^\d.,])[\d,]+%/
function wholePcts(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return WHOLE_PCT.test(value) ? [`${path}=${value}`] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => wholePcts(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => wholePcts(item, `${path}.${key}`))
  return []
}

describe('AC-10015.1 비율 글은 늘 소수 첫째 자리까지다', () => {
  it('AC-10015.1: 22개 × 기간 셋에서 표 칸 · 그림 글 · 한 줄 글에 소수 없는 비율("50%")이 없다(62 다시 예약 시행자 줄도 "50.0%")', () => {
    const found = Object.values(PEOPLE_PERIODS).flatMap((period) => {
      const data = dataOf(peopleSources(period))
      return ITEMS.flatMap((item) => {
        const m = cardModel(item, data, ALL)
        return m.kind === 'ok' ? wholePcts({ phrase: m.phrase, table: m.table, viz: m.viz, alt: m.alt }, `${item.id} ${period.key}`) : []
      })
    })
    expect(found).toEqual([])
  })
})

describe('AC-10004.7 22개 × 기간 셋 × 거르기 셋에 NaN · undefined · Infinity가 없다', () => {
  const periods = Object.entries(PEOPLE_PERIODS)
  const filters: [string, BoardCtx][] = [
    ['전체', ALL],
    ['묶음', GROUP],
    ['코드', CODE],
  ]
  it.each(periods)('AC-10004.7: %s 기간', (_key, period) => {
    const data = dataOf(peopleSources(period))
    for (const [name, ctx] of filters) {
      for (const item of ITEMS) {
        const m = cardModel(item, data, ctx)
        expect(m, `${item.id} ${name}`).not.toEqual(NOT_READY)
        expect(bad(m), `${item.id} ${name}`).toBeNull()
      }
    }
  })

  it('AC-10004.7: 자료가 없거나 옛 도우미 · 의사랑이어도 빈 자리 글만 나오고 NaN이 없다', () => {
    const sources: BoardSources[] = [
      blankSources(LAST),
      { ...peopleSources(LAST), helper: { version: '0.17.0', board: false } },
      { ...peopleSources(LAST), clinic: { name: '시험 의원', emr: 'uisarang', hours: null } },
    ]
    for (const src of sources) {
      const data = dataOf(src)
      for (const [, ctx] of [
        ['', ALL],
        ['', GROUP],
        ['', CODE],
      ] as const) {
        for (const item of ITEMS) {
          const m = cardModel(item, data, ctx)
          expect(m, item.id).not.toEqual(NOT_READY)
          expect(bad(m), item.id).toBeNull()
        }
      }
    }
  })
})

describe('AC-10015.1 이미 있는 카드의 숫자는 지금 셈과 같다', () => {
  it('AC-10015.1: 50 원장님별 환자·매출 표 = 고친 doctorStats 줄(환자 명 · 내원 건 · 매출 만원) + 합계, 위 칸용 원장님 매출 stat4', () => {
    const src = peopleSources(LAST)
    const doctors = src.bit!.doctors
    if (doctors.kind !== 'table') throw new Error('표가 아니다')
    const m = ok(model('c50', dataOf(src)))
    expect(m.table.head).toEqual(['원장님', '환자', '신환', '내원', '매출', '건당 진료비', '매출 몫'])
    expect(m.table.rows.map((row) => row[0])).toEqual([...doctors.rows.map((row) => row.label), '합계'])
    const a = doctors.rows.find((row) => row.label === '원장 A')!
    expect(m.table.rows.find((row) => row[0] === '원장 A')).toEqual([
      '원장 A',
      `${a.patients.toLocaleString('en-US')}명`,
      `${a.newPatients}명`,
      `${a.visits.toLocaleString('en-US')}건`,
      `${Math.trunc(a.amount / 10000).toLocaleString('en-US')}만원`,
      `${a.perVisit!.toLocaleString('en-US')}원`,
      `${(Math.round(a.share! * 1000) / 10).toFixed(1)}%`,
    ])
    const stat = vizOf(m.alt, 'stat4')
    expect(stat.cells.map((cell) => cell.label)).toEqual(['원장 A', '원장 B'])
    expect(stat.cells[0]!.num).toEqual({ value: Math.trunc(a.amount / 10000), unit: '만원', digits: 0 })
  })

  it('AC-10015.1: 50 · 24는 처방 거르기를 따른다(그 묶음 받은 날의 원장님 합계)', () => {
    const src = peopleSources(LAST)
    const rx = src.totals!.people!.rx[PEOPLE_KEYS.도수]!
    const m50 = ok(model('c50', dataOf(src), GROUP))
    expect(m50.table.rows.slice(0, -1).map((row) => row[0])).toEqual(rx.map((row) => row.name))
    const m24 = ok(model('c24', dataOf(src), GROUP))
    expect(m24.num).toEqual({ value: rx.reduce((sum, row) => sum + row.newPatients, 0), unit: '명', digits: 0 })
    const all24 = ok(model('c24', dataOf(src)))
    const doctors = src.bit!.doctors
    if (doctors.kind !== 'table') throw new Error('표가 아니다')
    expect(all24.num).toEqual({ value: doctors.total.newPatients, unit: '명', digits: 0 })
  })

  it('AC-10015.1: 55 여러 묶음 치료율 = 지금 report/injRate 셈(묶음마다 신환 · 재진 치료율)', () => {
    const data = dataOf()
    const m = ok(model('c55', data))
    const inj = data.slices.people.inj!
    const picked = ['주사', '도수'].map((name) => inj.find((row) => row.name === name)!)
    const view = injRates(
      { month: picked[0]!.sum, previous: null, fates: [], fees: null },
      picked.map((row) => ({ name: row.name, month: row.sum })),
      { hospitalName: '', groupName: picked[0]!.name, loadedOn: '', note: '' },
    )
    expect(m.table.head.slice(0, 5)).toEqual(['원장님', '주사 신환', '주사 재진', '도수 신환', '도수 재진'])
    expect(m.table.rows.map((row) => row.slice(0, 5))).toEqual(view.rows.map((row) => [row.name, ...row.cells.slice(0, 4).map((cell) => cell.text)]))
  })

  it('AC-10015.1: 61 시행자별 예약 큰 숫자 = 그 기간 rateSummary 예약 수, 앞 기간과 견준다', () => {
    const src = peopleSources(LAST)
    const rows = src.calendar!.rows as readonly CalCountRow[]
    const cur = rateSummary(rows.filter((row) => row.day >= LAST.range.from && row.day <= LAST.range.to))
    const prev = rateSummary(rows.filter((row) => row.day >= LAST.prev!.from && row.day <= LAST.prev!.to))
    const m = ok(model('c61', dataOf(src)))
    expect(m.num).toEqual({ value: cur.total, unit: '건', digits: 0 })
    expect(m.delta).toMatchObject({ abs: cur.total - prev.total, unit: '건', rate: false, better: 'up' })
    expect(m.table.head).toEqual(['시행자', '예약', '취소', '변경', '안 옴', '안 옴률'])
    expect(m.table.rows.at(-1)![0]).toBe('합계')
  })

  it('AC-10015.1: 53c 원장님별 처방 비교는 줄 열쇠 group:<열쇠>를 내고, 묶음을 거르면 그 줄이 맨 위', () => {
    const all = ok(model('c53c'))
    expect(all.table.rowKeys).toContain(`group:${PEOPLE_KEYS.주사}`)
    const picked = ok(model('c53c', dataOf(), GROUP))
    expect(picked.table.rowKeys![0]).toBe(`group:${PEOPLE_KEYS.도수}`)
    const code = ok(model('c53c', dataOf(), CODE))
    expect(code.table.rowKeys![0]).toBe('code:DS060')
  })

  it('AC-10015.1: 53b · 53d는 원장님 줄 만들기 부품(custom)으로 감싸고 받는 HTML용 표를 같이 낸다', () => {
    const fresh = vizOf(ok(model('c53b')).viz, 'custom')
    expect(fresh.key).toBe('c53b:lines')
    expect(fresh.fallback.head[0]).toBe('기간')
    expect(fresh.fallback.rows.map((row) => row[0])).toEqual(['7일 안', '14일 안', '30일 안'])
    const dose = vizOf(ok(model('c53d')).viz, 'custom')
    expect(dose.key).toBe('c53d:lines')
  })

  it('AC-10015.1: 52 1회 신환은 줄면 좋은 카드라 꼬리 · 표가 달마다 원장님 몫', () => {
    const m = ok(model('c52'))
    expect(m.table.head).toEqual(['달', '원장 A', '원장 B'])
    expect(m.table.rows).toHaveLength(6)
  })
})

describe('AC-10015.2 원장님이 한 분이면 지금처럼 한 줄', () => {
  it('AC-10015.2: 원장님 카드는 큰 숫자 없이 `원장님 한 분` 한 줄', () => {
    const src = peopleSources(LAST)
    const data = dataOf({ ...src, bit: { ...src.bit!, doctors: { kind: 'single' } } })
    for (const id of ['c24', 'c50', 'c56', 'c53c']) {
      const m = ok(model(id, data))
      expect(m.num, id).toBeNull()
      expect(m.phrase, id).toBe('원장님 한 분')
      expect(m.compare, id).toBe(SINGLE)
      expect(m.viz, id).toBeNull()
    }
  })
})

describe('AC-10015.3 오래 다니는 환자(58) · 시간대 부하(57)', () => {
  it('AC-10015.3: 58 큰 숫자 = 오래 다니는 환자 수(명), 원장님마다 막대', () => {
    const src = peopleSources(LAST)
    const long = src.totals!.people!.long!
    const m = ok(model('c58', dataOf(src)))
    expect(m.num).toEqual({ value: long.n, unit: '명', digits: 0 })
    expect(vizOf(m.viz, 'hbars').rows.map((row) => [row.label, row.value])).toEqual(long.docs.map((doc) => [doc.name, doc.n]))
  })

  it('AC-10015.3: 58 최근 6달을 다 불러오지 않았으면 빈 자리', () => {
    const m = model('c58', dataOf(peopleSources(LAST, { longShort: true })))
    expect(m).toEqual({ kind: 'empty', note: { title: '', text: '최근 6달을 불러오면 셀 수 있어요.' } })
  })

  it('AC-10015.3: 57 칸 = 원장님 그 시 접수 ÷ 그 원장님 진료한 날(소수 첫째 자리 버림)', () => {
    const src = peopleSources(LAST)
    const hours = src.totals!.people!.hours
    const m = ok(model('c57', dataOf(src)))
    const heat = vizOf(m.viz, 'heat')
    expect(heat.cols).toEqual(['9', '10', '11', '12', '13', '14', '15', '16', '17', '18'])
    expect(heat.unit).toBe('건')
    const a = hours.docs.find((row) => row.name === '원장 A')!
    expect(heat.cells[heat.rows.indexOf('원장 A')]).toEqual(a.cells.map((n) => Math.trunc((n / a.days) * 10 + 1e-9) / 10))
    const rx = ok(model('c57', dataOf(src), GROUP))
    const rxA = hours.rx[PEOPLE_KEYS.도수]!.find((row) => row.name === '원장 A')!
    const rxHeat = vizOf(rx.viz, 'heat')
    expect(rxHeat.cells[rxHeat.rows.indexOf('원장 A')]).toEqual(rxA.cells.map((n) => Math.trunc((n / a.days) * 10 + 1e-9) / 10))
  })
})

describe('AC-10015.4 원장님별 비급여 몫(59)', () => {
  it('AC-10015.4: 원장님마다 비급여 합 ÷ 매출(%, 소수 첫째 자리 버림)', () => {
    const src = peopleSources(LAST)
    const docs = src.totals!.people!.docs.filter((doc) => doc.name !== '진료의 미지정')
    const m = ok(model('c59', dataOf(src)))
    const bars = vizOf(m.viz, 'hbars')
    expect(bars.rows.map((row) => [row.label, row.value])).toEqual(
      docs.map((doc) => [doc.name, Math.trunc((doc.nonPay! / doc.amount!) * 1000 + 1e-9) / 10]),
    )
    expect(bars.rows[0]!.text).toMatch(/^\d+\.\d%$/)
  })

  it('AC-10015.4: 0.18.0 미만 도우미면 `도우미를 업데이트하면 보여요`', () => {
    const src = peopleSources(LAST)
    expect(model('c59', dataOf({ ...src, helper: { version: '0.17.2', board: false } }))).toEqual({
      kind: 'empty',
      note: { title: '', text: '도우미를 업데이트하면 보여요' },
    })
    expect(model('c59', dataOf(peopleSources(LAST, { noNonPay: true })))).toEqual({ kind: 'empty', note: { title: '', text: '도우미를 업데이트하면 보여요' } })
  })
})

describe('AC-10015.5 원장님별 목표(60)', () => {
  it('AC-10015.5: 그 달 목표 대비 채운 막대(내원 건 · 신환 명 · 매출 만원)', () => {
    const src = peopleSources(LAST)
    const doc = src.months['2026-11']!.people!.docs.find((row) => row.name === '원장 A')!
    const m = ok(model('c60', dataOf(src)))
    const progress = vizOf(m.viz, 'progress')
    expect(progress.rows.slice(0, 3)).toEqual([
      { label: '원장 A 내원', value: doc.visits, goal: 60, unit: '건' },
      { label: '원장 A 신환', value: doc.newPatients, goal: 8, unit: '명' },
      { label: '원장 A 매출', value: Math.trunc(doc.amount! / 10000), goal: 300, unit: '만원' },
    ])
  })

  it('AC-10015.5: 목표가 없으면 안내 한 줄만', () => {
    const src = peopleSources(LAST)
    expect(model('c60', dataOf({ ...src, server: { ...src.server, doctorGoals: [] } }))).toEqual({
      kind: 'empty',
      note: { title: '', text: '설정에서 원장님마다 달 목표를 적으면 채운 만큼 보여요.' },
    })
  })
})

describe('AC-10015.6 물리치료사 1시간당(67) · 담당 매출(65) · 인센티브 실적(66)', () => {
  it('AC-10015.6: 67 = 물리치료 건수 ÷ 물리치료사 근무 시간', () => {
    const data = dataOf()
    const { count, minutes } = data.slices.people.pt
    const m = ok(model('c67', data))
    expect(m.num).toEqual({ value: Math.trunc((count! / (minutes! / 60)) * 10 + 1e-9) / 10, unit: '건', digits: 1 })
    expect(m.compare).toBe(`물리치료 ${count}건 ÷ 근무 ${Math.trunc(minutes! / 60)}시간`)
  })

  it('AC-10015.6: 근무표가 없으면 빈 자리', () => {
    const src = peopleSources(LAST)
    expect(model('c67', dataOf({ ...src, schedule: null }))).toEqual({ kind: 'empty', note: { title: '', text: '근무표에 물리치료사 근무를 넣으면 보여요.' } })
  })

  it('AC-10015.6: 65 = 시행자마다 담당 매출 막대(만원), 합계 한 줄', () => {
    const data = dataOf()
    const staff = data.slices.people.staff!
    const m = ok(model('c65', data))
    const bars = vizOf(m.viz, 'hbars')
    expect(bars.rows.map((row) => [row.label, row.value])).toEqual(staff.map((row) => [row.name, row.amount]))
    const sum = staff.reduce((all, row) => all + row.amount!, 0)
    expect(m.phrase).toBe(`합계 ${Math.trunc(sum / 10000).toLocaleString('en-US')}만원`)
  })

  it('AC-10015.6: 66 = 시행자마다 도수 · 충격파 건수 + 담당 매출 + 지난달 표', () => {
    const data = dataOf()
    const staff = data.slices.people.staff!
    const m = ok(model('c66', data))
    expect(m.table.head).toEqual(['시행자', '도수 건수', '충격파 건수', '담당 매출', '지난달'])
    const s1 = staff.find((row) => row.id === 's1')!
    expect(m.table.rows.find((row) => row[0] === '치료사 1')).toEqual([
      '치료사 1',
      `${s1.groups[PEOPLE_KEYS.도수] ?? 0}건`,
      `${s1.groups[PEOPLE_KEYS.충격파] ?? 0}건`,
      `${Math.trunc(s1.amount! / 10000).toLocaleString('en-US')}만원`,
      `${Math.trunc(s1.prevAmount! / 10000).toLocaleString('en-US')}만원`,
    ])
  })
})

describe('AC-10004.6 자료가 없는 카드는 까닭 한 줄', () => {
  it('AC-10004.6: 의사랑 의원이면 비트 카드는 `의사랑 의원은 셀 수 없어요`', () => {
    const data = dataOf({ ...peopleSources(LAST), clinic: { name: '', emr: 'uisarang', hours: null } })
    for (const id of ['c24', 'c50', 'c56', 'c58', 'c59', 'c57', 'c65']) {
      expect(model(id, data), id).toEqual({ kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } })
    }
  })

  it('AC-10004.6: 비트 칸이 저장본에도 없으면 지금 BitEmpty 상자 글', () => {
    const data = dataOf(blankSources(LAST))
    for (const id of ['c24', 'c50', 'c56', 'c58', 'c57', 'c53a', 'c55']) {
      expect(model(id, data), id).toEqual({ kind: 'empty', note: NOT_LOADED })
    }
  })
})
