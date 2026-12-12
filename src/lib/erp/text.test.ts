import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ErpWhy } from '@/types/erp'
import { dayHead, isSunday, shortDay, shortSection, WHY_ORDER, WHY_TEXT } from './text'

// 목록 글(specs/erp-tab design.md 5절). 까닭 글 다섯은 승인 시안 WHY 글자 그대로

describe('AC-11405.4 까닭 글', () => {
  const mockup = fs.readFileSync(path.join(process.cwd(), 'docs/mockups/erp-tab/index.html'), 'utf8')

  it('AC-11405.4: 까닭 다섯의 꼬리표 · 칸 글 · 긴 글 · 색이 시안 그대로다', () => {
    const order: ErpWhy[] = ['unpicked', 'unknown', 'missing', 'none', 'direct']
    expect([...WHY_ORDER]).toEqual(order)
    expect(Object.keys(WHY_TEXT).sort()).toEqual([...order].sort())
    for (const why of order) {
      const { tag, cell, tone, help } = WHY_TEXT[why]
      expect(mockup, why).toContain(`${why}: { tag: '${tag}', cell: '${cell}', tone: '${tone}', help: '${help}' }`)
    }
  })
})

describe('AC-11405.4 날짜 글 · 짧은 묶음 이름', () => {
  it('AC-11405.4: M/D와 M/D (요일), 일요일', () => {
    expect([shortDay('2026-11-02'), shortDay('2026-12-25')]).toEqual(['11/2', '12/25'])
    const week = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07']
    expect(week.map(dayHead)).toEqual(['11/1 (일)', '11/2 (월)', '11/3 (화)', '11/4 (수)', '11/5 (목)', '11/6 (금)', '11/7 (토)'])
    expect(week.map(isSunday)).toEqual([true, false, false, false, false, false, false])
  })

  it('AC-11405.4: 긴 묶음 셋만 짧은 이름이 있다', () => {
    expect(['진료 · 치료현황', '치료별 신환/90일초진/재진 건수', '연령별 신환/90일초진/재진', '외래 수입', '운영 지표'].map(shortSection)).toEqual([
      '치료현황',
      '치료별 건수',
      '연령별',
      '외래 수입',
      '운영 지표',
    ])
  })
})
