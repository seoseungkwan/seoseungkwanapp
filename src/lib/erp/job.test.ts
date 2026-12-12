import { describe, expect, it } from 'vitest'
import type { BitErpSettings, ErpList } from '@/types/erp'
import { buildBitList } from './bitList'
import { bitAll, rowsOf, sampleDay, zeroDay } from './erp.test.data'
import { readFillJob, whereKey, type FillJob } from './fillJob'
import { fillableDays, jobOf } from './job'
import { emptyBitSettings, readBitSettings, readUisSettings } from './settings'
import { allPicked, dayOf, nonePicked, whereText } from './uis.test.data'
import { buildUisList } from './uisList'

// 채울 숫자 쪽지 만들기(specs/erp-tab AC-11415.1, design.md 5-1). 만든 쪽지는 늘 readFillJob을 지나야 한다

const HOSPITAL = '샘플정형외과의원'
const NOW = 1_765_500_000_000
const D1 = '2026-11-01'
const D2 = '2026-11-02'
const D3 = '2026-11-03'
const make = (list: ErpList, hospital = HOSPITAL): FillJob => {
  const job = jobOf(list, hospital, NOW, 'job-1')
  expect(readFillJob(job)).toEqual(job)
  return job
}
const bit = (over: Partial<BitErpSettings> = {}, days = [sampleDay(D2)]) => buildBitList(days, bitAll(over))
/** 그날 그 자리에 넣을 값들(자리는 하나뿐이어야 한다) */
const valueAt = (job: FillJob, where: string, day = 0) => {
  const at = job.cells.flatMap((cell, i) => (whereText(cell) === where ? [i] : []))
  expect(at, where).toHaveLength(1)
  return job.days[day].values[at[0]]
}
const sales = (row: string) => `2|치료별 매출|${row}|금액(원)`

describe('AC-11415.1 jobOf — 쪽지 모양', () => {
  it('AC-11415.1: 칸 자리 목록 하나와 날마다 값 목록. 빈 칸은 null, 진료 0건 날은 zero', () => {
    const other = sampleDay(D3)
    other.money.receivableIn = null
    const list = bit({}, [zeroDay(D1), sampleDay(D2), other])
    const job = make(list)
    expect(job).toMatchObject({ v: 1, id: 'job-1', hospital: HOSPITAL, source: 'bit', madeAt: NOW })
    expect(job.cells).toEqual(rowsOf(list).map((row) => row.where))
    expect(job.cells).toHaveLength(131)
    expect(job.days.map((d) => [d.date, d.zero])).toEqual([[D1, true], [D2, false], [D3, false]])
    job.days.forEach((day, i) => {
      expect(day.values).toEqual(rowsOf(list).map(({ cells }) => ('value' in cells[i] ? cells[i].value : null)))
    })
    expect([1, 2].map((day) => valueAt(job, '1|외래 수입|미수입금(+)', day))).toEqual(['35000', null])
  })

  it('AC-11415.1: 의사랑 목록의 직접 입력 18줄은 자리에 없다', () => {
    const job = make(buildUisList([dayOf()], allPicked()))
    expect([job.source, job.cells.length]).toEqual(['uisarang', 131])
    expect(job.cells.map(whereText).filter((where) => /MOU|지출|신환경로|상담-전환률/.test(where))).toEqual([])
    expect(valueAt(job, '2|예약|실예약환자수|총갯수')).toBe('41')
    expect(valueAt(job, '1|외래 수입|감액')).toBeNull()
  })

  it('AC-11415.1: 병원 이름은 쪽지가 받는 꼴(1~60자, 줄 바꿈 없음)로 다듬는다', () => {
    expect(make(bit(), '  샘플\n 정형외과\t의원 ').hospital).toBe('샘플 정형외과 의원')
    expect(make(bit(), '가'.repeat(80)).hospital).toBe('가'.repeat(60))
    expect(make(bit(), '  ').hospital).toBe('우리 병원')
  })

  it('AC-11415.1: 366일 목록까지 만들고, 넘거나 채울 것이 없으면 만들지 않는다', () => {
    const iso = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)
    const long = (n: number) => bit({}, Array.from({ length: n }, (_, i) => sampleDay(iso(i))))
    expect(make(long(366)).days).toHaveLength(366)
    expect(() => jobOf(long(367), HOSPITAL, NOW, 'job-1')).toThrow()
    expect(() => jobOf(bit({}, []), HOSPITAL, NOW, 'job-1')).toThrow()
  })
})

describe('AC-11415.1 fillableDays — 채울 날', () => {
  it('AC-11415.1: 진료 0건인 날과 값이 하나도 없는 날은 빼고, 값이 없는 날은 쪽지에도 넣지 않는다(빈 저장을 하지 않게)', () => {
    expect(fillableDays(bit({}, [zeroDay(D1), sampleDay(D2), sampleDay(D3)]))).toEqual([D2, D3])
    expect(fillableDays(bit({}, [zeroDay(D1)]))).toEqual([])
    const onlyRsv = dayOf({ income: null, rx: null, visits: null, visitPatients: null, rsvPatients: null }, D3)
    const list = buildUisList([dayOf({}, D2), onlyRsv], nonePicked())
    expect(list.days[1].zero).toBe(false)
    expect(fillableDays(list)).toEqual([D2])
    expect(make(list).days.map((d) => d.date)).toEqual([D2])
    expect(fillableDays(buildUisList([], nonePicked()))).toEqual([])
  })
})

describe('AC-11404.3 AC-11415.1 이미 저장된 설정에서 칸 자리가 겹쳐도', () => {
  it('AC-11415.1: 겹친 자리는 하나로 묶고, 값이 있는 줄이 둘이면 그 자리는 어느 날도 넣지 않는다', () => {
    const names = { etc1: '도수', etc2: '핫팩', etc3: '핫팩', etc4: '테이핑' }
    const list = bit({ etcNames: names }, [sampleDay(D2), sampleDay(D3)])
    const job = make(list)
    expect(rowsOf(list)).toHaveLength(131)
    // 도수 줄 건수 3 + 매출 1, 핫팩 줄 건수 3 + 매출 1이 겹친다
    expect(job.cells).toHaveLength(131 - 8)
    expect(new Set(job.cells.map(whereKey)).size).toBe(job.cells.length)
    for (const day of [0, 1]) {
      expect([valueAt(job, sales('도수'), day), valueAt(job, sales('핫팩'), day), valueAt(job, '2|치료별 신환/90일초진/재진 건수|도수|신환', day)]).toEqual([null, null, null])
      expect([valueAt(job, sales('테이핑'), day), valueAt(job, sales('씨암'), day), valueAt(job, '2|도수 총금액', day)]).toEqual(['10001234', '1001234', '4001234'])
    }
  })

  it('AC-11415.1: 어떤 날만 값이 있어도 두 줄이 다투는 자리면 넣지 않는다', () => {
    const other = sampleDay(D3)
    other.groups = other.groups.filter((g) => g.key !== 'manual')
    const job = make(bit({ etcNames: { etc1: '도수', etc2: '', etc3: '', etc4: '' } }, [sampleDay(D2), other]))
    expect([valueAt(job, sales('도수'), 0), valueAt(job, sales('도수'), 1)]).toEqual([null, null])
  })

  it('AC-11415.1: 값이 있는 줄이 하나뿐이면 그 값을 넣는다(코드를 고르지 않은 기타 줄은 막지 않음)', () => {
    const s = bitAll({ etcNames: { etc1: '도수', etc2: '기타3', etc3: '', etc4: '' } })
    delete s.picks.etc1
    const job = make(buildBitList([sampleDay(D2)], s))
    expect([valueAt(job, sales('도수')), valueAt(job, sales('기타3'))]).toEqual(['4001234', '8001234'])
  })

  it('AC-11415.1: 의사랑 목록도 같다', () => {
    const job = make(buildUisList([dayOf()], allPicked({ etcNames: { etc1: '도수', etc2: '', etc3: '수액', etc4: '수액' } })))
    expect([valueAt(job, sales('도수')), valueAt(job, sales('수액')), valueAt(job, sales('충격파'))]).toEqual([null, null, '640000'])
  })

  it('AC-11415.1: 서버에 어떤 이름이 저장돼 있어도 읽은 설정으로 만든 쪽지는 검사를 지난다', () => {
    const names = { etc1: '씨\u0000암', etc2: '\u0085\u0001', etc3: '가'.repeat(60), etc4: 'SONO(주사)' }
    const picks = { etc1: ['E1'], etc2: ['E2'], etc3: ['E3'], etc4: ['E4'] }
    make(buildBitList([sampleDay(D2)], readBitSettings({ v: 1, picks, etcNames: names })))
    make(buildUisList([dayOf()], readUisSettings({ v: 1, sales: picks, etcNames: names })))
    make(buildBitList([sampleDay(D2)], emptyBitSettings()))
  })
})
