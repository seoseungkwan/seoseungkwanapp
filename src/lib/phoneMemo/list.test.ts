import { describe, expect, it } from 'vitest'
import { maskName as kakaoMask } from '@/lib/kakao/view'
import { pairOf } from './crypto'
import { readPcSay } from './messages'
import { maskName, phoneItems, type PhoneSource } from './list'

const ROW: PhoneSource = {
  visitKey: '12345|2026-12-22|1',
  name: '김민수',
  date: '2026-12-22',
  rxNames: ['충격파', '물리치료', '충격파'],
  send: { only: false, memo: 'Lt L4,5 MBB 시행함\n요통 지속', notes: [{ code: 'MM421', text: 'Rt shoulder' }], dx: ['M7531', 'M5456'] },
  warns: [],
  extra: { medicaid: false, notes: [{ code: 'MM421', name: '체외충격파', text: 'Rt shoulder' }], picks: [{ code: 'M7531', name: '석회성 건염', n: 41, on: true }, { code: 'M5456', name: '요통', n: 3, on: true }] },
  today: false,
  manual: false,
  chart: [{ kind: 'subj', text: '허리 아픔' }],
}

describe('AC-19107.6 폰 목록 한 사람', () => {
  it('AC-19107.6 id는 내원 열쇠 해시, c는 넣을 내용 해시이고 차트번호 · 내원 열쇠 · 실명이 없다', async () => {
    const [item] = await phoneItems([ROW])
    const [id, c] = (await pairOf({ visitKey: ROW.visitKey, ...ROW.send })).split(':')
    expect(item.id).toBe(id)
    expect(item.c).toBe(c)
    const text = JSON.stringify(item)
    expect(text).not.toContain('12345')
    expect(text).not.toContain('김민수')
    expect(item.name).toBe('김○수')
  })

  it('AC-19107.2 처방 이름은 겹치지 않게 " · "로 잇고 메모 · 날짜 · 차트 줄을 싣는다', async () => {
    const [item] = await phoneItems([ROW])
    expect(item).toMatchObject({ rx: '충격파 · 물리치료', memo: ROW.send.memo, date: '2026-12-22', chart: ROW.chart, only: false, today: false, manual: false })
    expect(item.extra).toEqual(ROW.extra)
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

  it('AC-19107.2 이름 가리기는 카톡 미리 보기와 같은 꼴이다', () => {
    for (const name of ['김민수', '이영', '남궁민수', '', '박']) expect(maskName(name)).toBe(kakaoMask(name))
  })
})

// 한 사람 글이 길어도 그날 목록 전체가 E-PHONE-BAD가 되지 않게, 보이기만 하는 칸은 폰 글 모양 한도 안으로 자른다(fix-round1 K2)
describe('AC-19107.2 긴 글 자르기', () => {
  it('AC-19107.2 차트 200줄 · 처방 2000자 · 경고 50개 · 이름 칸을 넘는 사람도 한도 안으로 잘라 폰이 읽는다. 넣을 내용(c · 메모)은 그대로다', async () => {
    const long: PhoneSource = {
      ...ROW,
      name: '가'.repeat(60),
      rxNames: Array.from({ length: 400 }, (_, i) => `처방${i}`),
      warns: Array.from({ length: 60 }, (_, i) => `경고${i} ${'x'.repeat(600)}`),
      chart: Array.from({ length: 250 }, (_, i) => ({ kind: 'subj' as const, text: `줄${i} ${'y'.repeat(5000)}` })),
      extra: { medicaid: false, notes: [{ code: 'MM421', name: 'n'.repeat(300), text: 'Rt shoulder', inBit: 'z'.repeat(5000), made: 'w'.repeat(5000) }], picks: [{ code: 'M7531', name: 'p'.repeat(300), n: 41, on: true }] },
    }
    const [item] = await phoneItems([long])
    expect(readPcSay({ k: 'list', day: '2026-12-22', items: [item], counts: { go: 1, check: 0, done: 0 } })).not.toBeNull()
    expect(item.chart).toHaveLength(200)
    expect(item.chart[0].text.length).toBeLessThanOrEqual(4000)
    expect(item.rx.length).toBeLessThanOrEqual(2000)
    expect(item.warns).toHaveLength(50)
    expect(item.warns.every((warn) => warn.length <= 500)).toBe(true)
    expect(item.name.length).toBeLessThanOrEqual(40)
    expect(item.name[0]).toBe('가')
    expect(item.memo).toBe(ROW.send.memo)
    expect(`${item.id}:${item.c}`).toBe(await pairOf({ visitKey: ROW.visitKey, ...ROW.send }))
  })
})
