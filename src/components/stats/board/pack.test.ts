import { describe, expect, it } from 'vitest'
import type { ItemSize } from '@/types/statsBoard'
import { pack } from './pack'
import { itemsOf } from './registry'

// 묶음 안 카드 줄 짓기(spec stats-board AC-10002.6, 시안 notes.md 결정 8 · index.html rowsHTML): 12칸 틀.
// 작은 카드는 3칸 띠(딱 4개일 때만 4칸 띠), 중간 카드는 둘씩(혼자 남으면 한 줄 전체), 큰 카드는 한 줄 전체. 차례는 바꾸지 않는다

const cards = (sizes: string) => [...sizes].map((size, i) => ({ id: `x${i + 1}`, size: size as ItemSize }))
const shape = (rows: ReturnType<typeof pack<{ id: string; size: ItemSize }>>) => rows.map((row) => `${row.kind}:${row.items.map((one) => one.id).join(',')}`)

describe('AC-10002.6 카드 줄 짓기', () => {
  it('AC-10002.6: 작은 카드는 3칸 띠로 놓고 셋씩 끊는다', () => {
    expect(shape(pack(cards('SSS')))).toEqual(['s3:x1,x2,x3'])
    expect(shape(pack(cards('SS')))).toEqual(['s3:x1,x2'])
    expect(shape(pack(cards('SSSSS')))).toEqual(['s3:x1,x2,x3', 's3:x4,x5'])
  })

  it('AC-10002.6: 작은 카드가 딱 4개일 때만 4칸 띠다', () => {
    expect(shape(pack(cards('SSSS')))).toEqual(['s4:x1,x2,x3,x4'])
  })

  it('AC-10002.6: 중간 카드는 둘씩, 혼자 남으면 한 줄 전체다', () => {
    expect(shape(pack(cards('MM')))).toEqual(['m2:x1,x2'])
    expect(shape(pack(cards('MMM')))).toEqual(['m2:x1,x2', 'full:x3'])
    expect(shape(pack(cards('M')))).toEqual(['full:x1'])
  })

  it('AC-10002.6: 큰 카드는 한 줄 전체이고 앞뒤 띠를 끊는다(차례 그대로)', () => {
    expect(shape(pack(cards('L')))).toEqual(['full:x1'])
    expect(shape(pack(cards('SSMMLSM')))).toEqual(['s3:x1,x2', 'm2:x3,x4', 'full:x5', 's3:x6', 'full:x7'])
    expect(shape(pack(cards('MLM')))).toEqual(['full:x1', 'full:x2', 'full:x3'])
    expect(pack([])).toEqual([])
  })

  it('AC-10002.6: 항목 목록 묶음에 쓰면 매출 · 요약 묶음이 시안 모양이다', () => {
    const revenue = itemsOf('revenue')
    expect(shape(pack(revenue.filter((one) => one.group === 'r1')))).toEqual(['s3:c1,c5,c15', 'full:c2'])
    expect(shape(pack(revenue.filter((one) => one.group === 'r2')))).toEqual(['m2:c3,c4', 'm2:c9,c14'])
    const summary = itemsOf('summary')
    expect(shape(pack(summary.filter((one) => one.group === 's1')))).toEqual(['full:c72', 'm2:c85,c91'])
    expect(shape(pack(summary.filter((one) => one.group === 's2')))).toEqual(['s3:c89,c90,c101', 'm2:c87,c88', 'full:c92'])
  })
})
