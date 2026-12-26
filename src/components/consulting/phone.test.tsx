// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { FormattedMetricCard } from '@/components/preview/FormattedMetricCard'
import { Kpi, MetricRow } from './parts/cards'
import { DataTable, ScreenTable } from './parts/DataTable'

// 폰(768 미만) · 태블릿(1024 미만)에서 글자가 눌리지 않게 칸을 접는 규칙(spec phone-text). 겹침 자체는 진짜 브라우저로 재고,
// 여기서는 새 화면을 더할 때 접는 규칙을 빠뜨리는 것을 글로 막는다

const ROOT = 'src/components/consulting'
const files = readdirSync(ROOT, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx')).map((f) => ({ name: f.replaceAll('\\', '/'), text: readFileSync(join(ROOT, f), 'utf8') }))
/** 따옴표 안의 글(클래스 묶음)마다 하나 */
const literals = files.flatMap(({ name, text }) => [...text.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)].map((m) => ({ name, text: m[1] ?? m[2] ?? m[3] ?? '' })))
const classes = (text: string) => text.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)
const bare = (text: string, re: RegExp) => classes(text).some((c) => re.test(c))

afterEach(cleanup)

describe('폰 · 태블릿에서 칸 접기', () => {
  it('AC-21701.1: 나란한 칸(두 칸 이상)에는 폰에서 접는 규칙이 같은 글에 있다 — 달력 일곱 칸만 예외', () => {
    const wrong = literals.filter(({ text }) => bare(text, /^grid-cols-[2-9]$/) && !bare(text, /^not-print:max-(?:md|lg):grid-cols-[1-4]$/)).map(({ name, text }) => `${name}: ${text.slice(0, 90)}`)
    expect(wrong.filter((w) => !/^work\/CalendarView\.tsx: grid grid-cols-7/.test(w))).toEqual([])
    expect(wrong).toHaveLength(2)
  })
  it('AC-21701.1: 여러 칸을 차지하던 칸은 접으면 한 칸이 된다', () => {
    expect(literals.filter(({ text }) => bare(text, /^col-span-[2-9]$/) && !bare(text, /^not-print:max-(?:md|lg):col-span-1$/)).map(({ name, text }) => `${name}: ${text.slice(0, 90)}`)).toEqual([])
  })
  it('AC-21701.5: 접는 규칙은 모두 화면에만 걸린다(A4 종이도 768보다 좁다)', () => {
    expect(literals.flatMap(({ name, text }) => classes(text).filter((c) => /max-(?:md|lg):/.test(c) && !c.startsWith('not-print:')).map((c) => `${name}: ${c}`))).toEqual([])
  })
  it('AC-21701.2, AC-21701.3: 숫자 카드 줄은 폰에서 두 칸, 다섯 · 여섯 칸은 태블릿에서 세 칸이다', () => {
    for (const cols of [3, 4, 5, 6] as const) {
      const { container } = render(<MetricRow cols={cols}><Kpi label="재진" value="39,340명" /></MetricRow>)
      const row = container.firstElementChild!.className.split(' ')
      expect(row).toEqual(expect.arrayContaining([`grid-cols-${cols}`, 'not-print:max-md:grid-cols-2']))
      expect(row.includes('not-print:max-lg:grid-cols-3')).toBe(cols >= 5)
      cleanup()
    }
  })
  it('AC-21701.2, AC-21701.4: 아홉 글자 이상인 긴 금액은 한 단계 작고 억 뒤에서만 줄이 바뀌며 폰에서 두 칸을 쓴다', () => {
    render(<MetricRow cols={6}><Kpi label="최근 4주 매출" value="26억 4,632만 원" /><Kpi label="한 달 매출" value="7,494만 원" /></MetricRow>)
    const [long, short] = [...document.querySelectorAll('[data-track]')]
    expect(long!.className).toContain('not-print:max-md:col-span-2')
    expect(short!.className).not.toContain('col-span')
    const number = long!.querySelector('[data-number]')!
    expect(number.textContent).toContain('26억 4,632만 원')
    const size = number.querySelector('.tabular-nums')!
    expect(size.className.split(' ')).toEqual(expect.arrayContaining(['text-heading', 'whitespace-normal', 'not-print:max-md:text-title']))
    expect([...size.children].map((e) => [e.textContent, e.className])).toEqual([['26억', 'whitespace-nowrap'], ['4,632만 원', 'whitespace-nowrap']])
    expect(short!.querySelector('.tabular-nums')!.className.split(' ')).toEqual(expect.arrayContaining(['text-metric', 'not-print:max-md:text-title']))
  })
  it('AC-21701.4: 맞추는 스위치를 켜지 않은 다른 탭의 숫자 카드는 그대로다', () => {
    render(<FormattedMetricCard label="인건비" value="1억 2,345만 원" />)
    const size = document.querySelector('.tabular-nums')!
    expect(size.className.trim()).toBe('text-metric font-semibold tabular-nums')
    expect(size.children).toHaveLength(0)
  })
})

describe('표 · 달력 · 붙어 오는 칸', () => {
  it.each([['화면 표', ScreenTable], ['발표 표', DataTable]])('AC-21702.1: %s의 숨은 글은 표 칸 안에 갇힌다', (_name, Table) => {
    render(<Table caption="의원 표" head={['의원', { name: '단추', hidden: true }]} rows={[{ key: 'a', cells: ['가나', '열기'] }]} />)
    const wrap = screen.getByRole('table').parentElement!
    expect(wrap.className.split(' ')).toEqual(expect.arrayContaining(['relative', 'overflow-x-auto']))
  })
  it('AC-21702.2: 달력은 폰에서 달력 칸만 밀리고, 고른 날 칸은 폰 · 태블릿에서 아래에 온 폭으로 놓인다', () => {
    const text = files.find((f) => f.name === 'work/CalendarView.tsx')!.text
    expect(text).toContain('not-print:max-md:min-w-160')
    // PC에서는 밀리는 칸이 아니다(칸 밖 2px 초점 테두리가 잘리지 않게)
    expect(text).toContain('className="not-print:max-md:relative not-print:max-md:overflow-x-auto"')
    expect(text).toMatch(/flex items-start gap-4 not-print:max-lg:flex-col not-print:max-lg:items-stretch/)
    expect(text).toMatch(/w-80 shrink-0[^"]*not-print:max-lg:w-full/)
  })
  it('AC-21702.3: 시뮬레이터 결과 칸은 폰에서 화면에 붙어 따라오지 않는다', () => {
    const sticky = literals.filter(({ text }) => bare(text, /^sticky$/))
    expect(sticky.length).toBeGreaterThan(0)
    expect(sticky.filter(({ text }) => !bare(text, /^not-print:max-md:static$/))).toEqual([])
  })
})
