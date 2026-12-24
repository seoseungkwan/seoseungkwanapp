import { describe, expect, it } from 'vitest'
import { pairOf } from './crypto'
import { readPcSay } from './messages'
import { phoneItems, type PhoneSource } from './list'

const ROW: PhoneSource = {
  visitKey: '12345|2026-12-22|1',
  name: '김민수',
  date: '2026-12-22',
  rx: [{ kind: 'proc', code: 'SZ084', name: '체외충격파치료', short: '충격파', qty: 1, benefit: false }, { kind: 'proc', code: 'MM010', name: '표층열치료', short: '', qty: null, benefit: true }],
  dx: [{ c: 'M5456', n: '요통', m: true }, { c: 'M7531', n: '석회성 건염', m: false }],
  send: { only: false, memo: 'Lt L4,5 MBB 시행함\n요통 지속', notes: [{ code: 'MM421', text: 'Rt shoulder' }], dx: ['M7531', 'M5456'] },
  warns: [],
  extra: { medicaid: false, notes: [{ code: 'MM421', name: '체외충격파', text: 'Rt shoulder' }], picks: [{ code: 'M7531', name: '석회성 건염', n: 41, on: true }, { code: 'M5456', name: '요통', n: 3, on: true }] },
  today: false,
  manual: false,
  chart: [{ kind: 'subj', text: '허리 아픔' }],
}

describe('AC-19107.6 폰 목록 한 사람', () => {
  it('AC-19107.6 id는 내원 열쇠 해시, c는 넣을 내용 해시이고 차트번호 · 내원 열쇠가 없다. 이름은 가리지 않는다(AC-19107.2)', async () => {
    const [item] = await phoneItems([ROW])
    const [id, c] = (await pairOf({ visitKey: ROW.visitKey, ...ROW.send })).split(':')
    expect(item.id).toBe(id)
    expect(item.c).toBe(c)
    const text = JSON.stringify(item)
    expect(text).not.toContain('12345')
    expect(text).not.toContain('visitKey')
    expect(item.name).toBe('김민수')
  })

  it('AC-19107.2 AC-19121.8 처방내역은 코드 · 짧은 이름(없으면 이름) · 수량 · 급여로, 상병은 코드 · 이름 · 주부로, 메모 · 날짜 · 차트 줄과 함께 싣는다', async () => {
    const [item] = await phoneItems([ROW])
    expect(item).toMatchObject({ rx: [{ code: 'SZ084', name: '충격파', proc: true, qty: 1, benefit: false }, { code: 'MM010', name: '표층열치료', proc: true, qty: null, benefit: true }], dx: ROW.dx, memo: ROW.send.memo, date: '2026-12-22', chart: ROW.chart, only: false, today: false, manual: false })
    expect(item.extra).toEqual(ROW.extra)
  })

  it('AC-19121.8 시술이 아닌 처방에는 시술 칸이 없다', async () => {
    const [item] = await phoneItems([{ ...ROW, rx: [{ ...ROW.rx[0], kind: 'drug' }, { ...ROW.rx[1], kind: 'other' }] }])
    expect(item.rx.map((line) => 'proc' in line)).toEqual([false, false])
  })

  it('AC-19107.3 규칙 경고가 있으면 꺼진 채로, 없으면 켜진 채로 싣는다', async () => {
    const [plain, warned] = await phoneItems([ROW, { ...ROW, visitKey: '67890|2026-12-22|2', warns: ['충격파는 같은 부위 한 달에 3번째예요.'] }])
    expect(plain.on).toBe(true)
    expect(warned.on).toBe(false)
    expect(warned.warns).toEqual(['충격파는 같은 부위 한 달에 3번째예요.'])
  })

  it('AC-19107.4 특정내역 · 상병만 넣는 사람은 only이고 메모 글이 비어 있다', async () => {
    const [item] = await phoneItems([{ ...ROW, send: { only: true, memo: '', notes: [], dx: ['M5456'] } }])
    expect(item.only).toBe(true)
    expect(item.memo).toBe('')
  })

  it('AC-19107.7 비트에 있는 메모는 바꾸기 · 붙이기 글로 싣고 그 글이 c에 든다. 없으면 old 칸이 없다', async () => {
    const send = { ...ROW.send, replaces: '어깨 충격파' }
    const [plain, replaced, appended] = await phoneItems([ROW, { ...ROW, send }, { ...ROW, send: { ...ROW.send, appends: '어깨 충격파' } }])
    expect('old' in plain).toBe(false)
    expect(replaced.old).toEqual({ how: 'replace', text: '어깨 충격파' })
    expect(appended.old).toEqual({ how: 'append', text: '어깨 충격파' })
    expect(`${replaced.id}:${replaced.c}`).toBe(await pairOf({ visitKey: ROW.visitKey, ...send }))
    expect(new Set([plain.c, replaced.c, appended.c]).size).toBe(3)
  })
})

// 한 사람 글이 길어도 그날 목록 전체가 E-PHONE-BAD가 되지 않게, 보이기만 하는 칸은 폰 글 모양 한도 안으로 자른다(fix-round1 K2)
describe('AC-19107.2 긴 글 자르기', () => {
  it('AC-19107.2 차트 200줄 · 처방 200줄 · 상병 100줄 · 비트 메모 4000자 · 경고 50개 · 이름 칸을 넘는 사람도 한도 안으로 잘라 폰이 읽는다. 넣을 내용(c · 메모)은 그대로다', async () => {
    const long: PhoneSource = {
      ...ROW,
      name: '가'.repeat(60),
      rx: Array.from({ length: 400 }, () => ({ kind: 'proc' as const, code: 'C'.repeat(30), name: 'r'.repeat(300), short: '', qty: 1, benefit: true })),
      dx: Array.from({ length: 150 }, () => ({ c: 'M'.repeat(40), n: 'd'.repeat(300), m: false as const })),
      send: { ...ROW.send, replaces: 'q'.repeat(5000) },
      warns: Array.from({ length: 60 }, (_, i) => `경고${i} ${'x'.repeat(600)}`),
      chart: Array.from({ length: 250 }, (_, i) => ({ kind: 'subj' as const, text: `줄${i} ${'y'.repeat(5000)}` })),
      extra: { medicaid: false, notes: [{ code: 'MM421', name: 'n'.repeat(300), text: 'Rt shoulder', inBit: 'z'.repeat(5000), made: 'w'.repeat(5000) }], picks: [{ code: 'M7531', name: 'p'.repeat(300), n: 41, on: true }] },
    }
    const [item] = await phoneItems([long])
    expect(readPcSay({ k: 'list', day: '2026-12-22', items: [item], counts: { go: 1, check: 0, done: 0 } })).not.toBeNull()
    expect(item.chart).toHaveLength(200)
    expect(item.chart[0].text.length).toBeLessThanOrEqual(4000)
    expect(item.rx).toHaveLength(200)
    expect(item.rx[0].code!.length).toBeLessThanOrEqual(20)
    expect(item.dx).toHaveLength(100)
    expect(item.old!.text.length).toBeLessThanOrEqual(4000)
    expect(item.warns).toHaveLength(50)
    expect(item.warns.every((warn) => warn.length <= 500)).toBe(true)
    expect(item.name.length).toBeLessThanOrEqual(40)
    expect(item.name[0]).toBe('가')
    expect(item.memo).toBe(ROW.send.memo)
    expect(`${item.id}:${item.c}`).toBe(await pairOf({ visitKey: ROW.visitKey, ...long.send }))
  })
})
