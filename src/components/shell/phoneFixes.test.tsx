// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { look } from '@/components/contacts/parts/look'
import { Segment } from '@/components/staff/schedule/parts'
import { UNDER_HEADER } from './headerSize'

// 폰에서 글자가 겹치거나 밀리던 곳 (specs/phone-app REQ-19305, design.md 5절)

afterEach(() => cleanup())

const tokens = (classes: string) => classes.split(/\s+/)
const source = (path: string) => readFileSync(join(process.cwd(), 'src/components', path), 'utf8')

describe('AC-19305.1 주소록 찾기 칸', () => {
  it('AC-19305.1: 왼쪽은 돋보기 자리(36px), 오른쪽은 지우기 단추 자리(40px)를 비우고 좌우 여백 클래스가 겹치지 않는다', () => {
    const got = tokens(look.searchInput)
    expect(got).toEqual(expect.arrayContaining(['pl-9', 'pr-10']))
    expect(got.filter((cls) => /^px-/.test(cls))).toEqual([])
  })

  it('AC-19305.1: 단위 · [보기]가 든 칸도 오른쪽 자리를 비운다', () => {
    expect(tokens(look.suffixInput)).toContain('pr-8')
    expect(tokens(look.secretInput)).toContain('pr-16')
    for (const classes of [look.suffixInput, look.secretInput]) expect(tokens(classes).filter((cls) => /^px-/.test(cls))).toEqual([])
  })
})

describe('AC-19305.2 위에 붙는 띠', () => {
  it('AC-19305.2: 폰은 화면 맨 위(0), 보는 중 띠가 있으면 93px(45 + 48) 아래다. 768px 이상은 그대로다', () => {
    expect(tokens(UNDER_HEADER)).toEqual(['top-29.25', 'group-has-[[data-view-band]]/app:top-40.5', 'max-md:top-0', 'max-md:group-has-[[data-view-band]]/app:top-23.25'])
  })

  it('AC-19305.2: 옛 폰 값(101px)이 붙는 띠에 남아 있지 않고, 그 띠 아래 줄 · 건너뛰는 자리도 함께 올라간다', () => {
    expect(source('stats/tabs/StatsTabBar.tsx')).not.toContain('max-md:top-25.25')
    expect(source('admin/compare/stats/StatsTable.tsx')).toContain('sticky top-42.5 max-md:top-13.25 ')
    expect(source('stats/sections/parts.tsx')).toContain('scroll-mt-44.75 max-md:scroll-mt-16.5 ')
    // 통계 작은 탭 줄은 1024px 미만에서 두 줄(88px)이라 그만큼 더 내려 멈춘다(phone-text AC-21704.12)
    for (const file of ['stats/board/GroupBlock.tsx', 'stats/board/GroupEditCard.tsx']) expect(source(file), file).toContain('scroll-mt-48.75 not-print:max-lg:scroll-mt-55 not-print:max-md:scroll-mt-26 ')
  })
})

describe('AC-19305.3 · AC-19305.4 직원 화면', () => {
  it('AC-19305.3: 단추 묶음은 폰에서도 글자 양옆 여백이 PC와 같다(묶음이 줄지 않는다)', () => {
    render(<Segment label="보기" options={[['week', '주'], ['month', '달']] as const} value="week" onChange={vi.fn()} />)
    expect(Array.from(screen.getByRole('group', { name: '보기' }).classList)).toContain('shrink-0')
    for (const button of screen.getAllByRole('button')) {
      const got = Array.from(button.classList)
      expect(got).toEqual(expect.arrayContaining(['px-3.25', 'max-md:h-11']))
      expect(got.filter((cls) => /^max-md:px-/.test(cls))).toEqual([])
    }
  })

  it('AC-19305.4: 직원 상세는 폰에서 한 열이고 PC 두 칸과 인쇄는 그대로다', () => {
    expect(source('staff/roster/MemberCard.tsx')).toContain('grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start gap-3 not-print:max-md:grid-cols-1')
  })
})
