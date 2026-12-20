// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { parse } from 'postcss'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GcalConnect } from '@/components/gcalSettings/connect/Connect'
import { GcalSettingsScreen } from '@/components/gcalSettings/GcalSettingsScreen'
import { AllDayBar, MonthItem, TimeBlock } from '@/components/schedule/items'
import { EventDetail } from '@/components/schedule/EventDetail'
import { GcalOffResult } from '@/components/staff/leave/GcalOffResult'
import { fakeGcal } from '@/components/staff/leave/testData'
import { ev, occOf } from '@/lib/schedule/schedule.test.data'
import { DEFAULT_CAL_SETTINGS, type CalAppt } from '@/types/calendar'
import { DEFAULT_GCAL_LOOK, DEFAULT_GCAL_RULES, GCAL_DEFAULT_HEX, type GcalView } from '@/types/gcal'
import { CalendarScreen } from './CalendarScreen'
import { Swatch } from './CalendarToolbar'
import { ApptBlock } from './rows/ApptBlock'
import { PhoneWeekList } from './rows/PhoneWeekList'

// 화면 뿌리까지 실제로 그리되 워커와 저장 층은 지어낸 값만 돌려준다.
const DAY = '2026-11-23'
const HEX = '#dc7830'
const view: GcalView = {
  scriptUrl: 'https://script.google.com/macros/s/FAKE-calendar-123/exec',
  hasSecret: true, calendarId: 'sample', calendarName: '가상 달력', linkedOn: null,
  defaultHex: HEX, look: DEFAULT_GCAL_LOOK, rules: DEFAULT_GCAL_RULES,
}
const staff = { id: 'staff', name: '가상 직원', mark: '가', color: 'basil' } as const
const settings = { ...DEFAULT_CAL_SETTINGS, staff: [staff] }

vi.mock('./useCalendarWorker', () => ({ useCalendarWorkerObject: () => null }))
vi.mock('./gcal/useGcal', () => ({ useGcal: () => ({ view }) }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({ rpc: async () => ({ data: '11111111-1111-4111-8111-111111111111', error: null }) }),
}))
vi.mock('@/lib/storage/calendar', async (original) => ({
  ...(await original<typeof import('@/lib/storage/calendar')>()),
  loadCalendarSettings: async () => settings,
}))
vi.mock('@/lib/storage/clinicProfile', async (original) => ({
  ...(await original<typeof import('@/lib/storage/clinicProfile')>()),
  loadClinicProfile: async () => null,
}))
vi.mock('@/lib/storage/gcal', async (original) => ({
  ...(await original<typeof import('@/lib/storage/gcal')>()),
  loadGcalView: async () => view,
  loadGcalState: async () => ({ lastOkAt: null }),
}))

afterEach(cleanup)

const appt: CalAppt = {
  id: 'sample', day: DAY, start: 540, len: 30, name: '예시○', chart: null,
  staffId: staff.id, staffName: staff.name, staffMark: staff.mark, kindId: 'dosu', kindName: '도수',
  memo: '', status: 'auto', auto: null, origDay: null, origStart: null,
  gEventId: 'sample-event', gUpdated: null, gTitle: null, gColor: 'tangerine', colorFrom: 'google',
  gKeepTitle: false, gMoved: false, gGone: false, gWait: null, gWaitAt: null, gNote: null,
  gFrom: null, gHow: null, createdAt: '2026-11-20T00:00:00Z',
}
const place = { col: 0, cols: 1, span: 1 }

function expectTint(cell: HTMLElement, color: string) {
  const classes = [...cell.classList]
  expect.soft(classes, cell.textContent ?? '').toEqual(expect.arrayContaining([
    `bg-cal-${color}-soft`, `text-cal-${color}-on`, 'border-l-3', `border-cal-${color}`,
  ]))
  expect.soft(classes).not.toContain(`bg-cal-${color}`)
}

describe('AC-17110.2: 예약 칸과 글자 없는 점', () => {
  it('AC-17110.2: 시간표 예약 칸은 옅은 바탕·on 글자·왼쪽 3px 색 테두리다', () => {
    render(<ApptBlock appt={appt} place={place} top={0} height={60} mode="week" color="tangerine" onOpen={vi.fn()} />)
    expectTint(screen.getByRole('button', { name: /예시○/ }), 'tangerine')
  })

  it('AC-17110.2: 휴대폰 주 목록에서 예약과 종일 메모·휴무는 각각 구글 색·기본 색·휴무 색을 쓴다', () => {
    const memo = { id: 'note', day: DAY, type: 'memo' as const, memo: '회의', staffId: null, staffName: null }
    render(
      <PhoneWeekList
        today={DAY} days={[DAY]} settings={settings} appts={[appt]}
        google={{ ctx: { ...settings, look: { ...DEFAULT_GCAL_LOOK, offColor: 'grape' } }, waiting: new Set<string>(), fixes: [] }}
        allday={[
          memo,
          { ...memo, id: 'colored', memo: '점검', gColor: 'sage' },
          { id: 'off', day: DAY, type: 'off', staffId: staff.id, staffName: staff.name, memo: null },
        ]}
        onAppt={vi.fn()} onGhost={vi.fn()} onAllDay={vi.fn()}
      />
    )
    expectTint(screen.getByRole('button', { name: /예시○/ }), 'tangerine')
    expectTint(screen.getByRole('button', { name: '회의' }), 'default')
    expectTint(screen.getByRole('button', { name: '점검' }), 'sage')
    expectTint(screen.getByRole('button', { name: '가상 직원 off' }), 'grape')
  })

  it('AC-17110.2: 구글에 잇지 않은 종일 휴무는 시행자 색을 옅게 쓴다', () => {
    render(
      <PhoneWeekList
        today={DAY} days={[DAY]} settings={settings} appts={[]}
        allday={[{ id: 'off', day: DAY, type: 'off', staffId: staff.id, staffName: staff.name, memo: null }]}
        onAppt={vi.fn()} onGhost={vi.fn()} onAllDay={vi.fn()}
      />
    )
    expectTint(screen.getByRole('button', { name: /가상 직원 휴무/ }), 'basil')
  })

  it('AC-17110.2: 시행자·종류 점은 글자가 없고 진한 색이다', () => {
    const { container } = render(
      <>
        <Swatch color="basil" />
        <Swatch color="sage" />
      </>,
    )
    for (const color of ['basil', 'sage']) {
      const dot = container.querySelector(`[data-swatch="${color}"]`)!
      expect(dot.textContent).toBe('')
      expect([...dot.classList]).toContain(`bg-cal-${color}`)
    }
  })
})

describe('AC-17110.3·AC-17110.4: 내 일정 칸과 표시', () => {
  const timed = occOf(ev('a', '점검', DAY, null, '09:00', '09:30', 'none', 'sage', ''))
  const allDay = occOf(ev('b', '교육', DAY, null, null, null, 'none', 'banana', ''))

  it('AC-17110.3·AC-17110.4: 종일·시간 칸에서 진한 색은 왼쪽 테두리에만 쓴다', () => {
    render(
      <>
        <AllDayBar occ={allDay} size="row" onOpen={vi.fn()} />
        <TimeBlock occ={timed} place={place} mode="day" onOpen={vi.fn()} />
      </>,
    )
    for (const [name, color] of [['교육', 'banana'], ['점검', 'sage']] as const) {
      const cell = screen.getByRole('button', { name: new RegExp(name) })
      expect.soft(cell.style.background).toBe(`var(--cal-${color}-soft)`)
      expect.soft(cell.style.color).toBe(`var(--cal-${color}-on)`)
      expect.soft(cell.style.borderLeftColor).toBe(`var(--cal-${color})`)
      expect.soft([...cell.classList]).toContain('border-l-3')
    }
  })

  it('AC-17110.4: 글자가 없는 월 목록 네모와 상세 막대·색 점은 진한 색을 유지한다', () => {
    const { container } = render(
      <>
        <MonthItem occ={timed} size="cell" onOpen={vi.fn()} />
        <EventDetail occ={timed} onEdit={vi.fn()} onDelete={vi.fn()} />
      </>,
    )
    const marks = container.querySelectorAll<HTMLElement>('[data-square], [data-bar], dd [aria-hidden="true"]')
    expect(marks).toHaveLength(3)
    for (const mark of marks) {
      expect(mark.textContent).toBe('')
      expect(mark.style.background || mark.style.backgroundColor).toBe('var(--cal-sage)')
    }
  })
})

it('AC-17110.4: 구글이 준 캘린더 색은 실제 RGB로 보이고 모르는 색만 기본 토큰을 쓴다', async () => {
  const calendar = { id: 'test', name: '가상 달력', access: 'owner' as const, past: 0, future: 0 }
  render(
    <GcalConnect
      view={{ ...view, calendarId: null, calendarName: null }}
      ping={async () => ({
        ok: true as const, version: '1',
        calendars: [
          { ...calendar, hex: '#4b739d' },
          { ...calendar, id: 'other', name: '기타', hex: '' },
        ],
      })}
      saveConnection={vi.fn()} saveCalendar={vi.fn()} onNext={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: '연결 시험' }))
  const group = await screen.findByRole('radiogroup')
  const dots = group.querySelectorAll<HTMLElement>('label [aria-hidden="true"]')
  expect([...dots].map((dot) => dot.style.backgroundColor)).toEqual(['rgb(75, 115, 157)', 'var(--cal-default)'])
})

// jsdom은 사용자 지정 속성의 color-mix를 RGB까지 풀지 않는다.
// 실제 CSS 선언에서 참조와 비율을 읽고, 같은 요소의 인라인 값이 우선하도록 계산한다.
const css = parse(readFileSync('src/app/globals.css', 'utf8'))
function tokens(selector: string) {
  const vars: Record<string, string> = {}
  for (const rule of css.nodes) {
    if (rule.type !== 'rule' || rule.selector !== selector) continue
    for (const decl of rule.nodes) {
      if (decl.type === 'decl') vars[decl.prop] = decl.value
    }
  }
  return vars
}

function hospitalTint(root: HTMLElement) {
  const base = tokens(':root')
  const local = tokens('[data-cal-root]')
  expect(root.matches('[data-cal-root]'), '--cal-default를 덮은 요소에 data-cal-root가 있어야 한다').toBe(true)
  const value = (key: string) => root.style.getPropertyValue(key) || local[key] || base[key]
  const soft = root.style.getPropertyValue('--cal-default-soft') || local['--cal-default-soft']
  const mix = /^color-mix\(in srgb,\s*var\((--[\w-]+)\)\s+(\d+)%,\s*var\((--[\w-]+)\)\)$/.exec(soft)
  expect(mix, '뿌리에서 --cal-default-soft를 다시 셈한다').not.toBeNull()
  const [, color, percent, surface] = mix!
  const share = Number(percent) / 100
  const channel = (name: string, i: number) => parseInt(value(name).slice(i, i + 2), 16)
  return [1, 3, 5].map((i) => Math.round(channel(color, i) * share + channel(surface, i) * (1 - share)))
}

function expectHospitalTint(root: HTMLElement) {
  expect(HEX).not.toBe(GCAL_DEFAULT_HEX)
  expect(root.style.getPropertyValue('--cal-default')).toBe(HEX)
  expect(hospitalTint(root)).toEqual([68, 44, 29]) // #dc7830 24% + #141417 76%
}

describe('AC-17110.5: 병원 기본 색으로 --cal-default-soft를 다시 셈하는 뿌리 넷', () => {
  it('AC-17110.5: 같은 CSS에서 병원 기본 색이 바뀌면 옅은 색 RGB도 달라진다', () => {
    const root = document.createElement('div')
    root.setAttribute('data-cal-root', '')
    root.style.setProperty('--cal-default', HEX)
    expectHospitalTint(root)
    root.style.setProperty('--cal-default', '#14dc7b')
    expect(hospitalTint(root)).toEqual([20, 68, 47])
  })

  it('AC-17110.5: CalendarScreen 예약 화면', () => {
    const { container } = render(<CalendarScreen initialToday={DAY} />)
    expectHospitalTint(container.querySelector<HTMLElement>('[data-wide-page]')!)
  })

  it.each(['GcalSettingsScreen', 'StaffKinds'])('AC-17110.5: %s의 인라인 기본 색과 data-cal-root가 같은 요소에 있다', async (name) => {
    const { container } = render(<GcalSettingsScreen initialTab="colors" />)
    await waitFor(() => expect(container.querySelector('[data-gcal-colors]')).not.toBeNull())
    const root = name === 'StaffKinds'
      ? container.querySelector<HTMLElement>('[data-gcal-colors]')!
      : (container.firstElementChild as HTMLElement)
    expectHospitalTint(root)
  })

  it('AC-17110.5: GcalOffResult 휴가 미리 보기', () => {
    const { info } = fakeGcal({ defaultHex: HEX })
    render(<GcalOffResult info={info} days={[DAY]} views={null} today={DAY} saved={false} sentAt={null} />)
    expectHospitalTint(screen.getByRole('region', { name: '저장하면 이렇게 바뀌어요' }))
  })
})

// JSX 속성, 별도 style 객체와 색 함수의 반환값을 본다. 자료의 color 필드(종류 이름 등)는 색 선언이 아니다.
const scope = [
  'src/components/calendar', 'src/components/schedule', 'src/components/gcalSettings', 'src/components/staff/leave',
  'src/components/staff/labels.ts', 'src/components/settings/ClinicProfileCard.tsx', 'src/components/forms/ColorChips.tsx',
  'src/lib/schedule/text.ts',
]

function fixedColors(value: ts.Expression): string[] {
  if (ts.isStringLiteralLike(value)) return [value.text]
  if (ts.isTemplateExpression(value)) return [[value.head.text, ...value.templateSpans.map((s) => s.literal.text)].join('X')]
  if (ts.isConditionalExpression(value)) return [...fixedColors(value.whenTrue), ...fixedColors(value.whenFalse)]
  return [] // calendar.hex, defaultHex, 사용자 색 등
}

function inlineBreaks(file: string, source: string) {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const bad: string[] = []
  const solid = /^var\(--cal-\w+\)$/
  const on = /^var\(--cal-\w+-on\)$/
  const token = /^var\(--[\w-]+\)$/

  function check(obj: ts.ObjectLiteralExpression) {
    const props = obj.properties.filter(ts.isPropertyAssignment)
    const keyOf = (p: ts.PropertyAssignment) => p.name.getText().replace(/['"]/g, '')
    const values = (key: string) => props.filter((p) => keyOf(p) === key).flatMap((p) => fixedColors(p.initializer))
    const ink = values('color')
    const bg = [...values('background'), ...values('backgroundColor')]
    const line = tree.getLineAndCharacterOfPosition(obj.getStart()).line + 1
    const report = (why: string) => bad.push(`${file}:${line} ${why}`)
    if (bg.some((v) => solid.test(v)) && ink.some((v) => on.test(v))) report('진한 바탕 + on 글자')
    if (ink.some((v) => solid.test(v))) report('진한 예약 색 글자')
    for (const prop of props) {
      const key = keyOf(prop)
      for (const value of fixedColors(prop.initializer)) {
        if (/^(?:color|background|.*Color|fill|stroke|--cal-.*)$/.test(key)) {
          if (!token.test(value)) report(`${key} = ${value}`)
        } else if (/\btransparent\b|#[a-f\d]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color|color-mix)\(/i.test(value)) {
          report(`${key} = ${value}`)
        }
      }
    }
  }

  function visit(node: ts.Node, style = false) {
    const inStyle = style
      || (ts.isJsxAttribute(node) && node.name.getText() === 'style')
      || (ts.isVariableDeclaration(node) && (/style$/i.test(node.name.getText()) || node.type?.getText() === 'CSSProperties'))
      || (ts.isFunctionDeclaration(node) && (node.type?.getText() === 'CSSProperties' || node.name?.text === 'colorVars'))
    if (ts.isObjectLiteralExpression(node)) {
      const cssKey = node.properties.some((p) => p.name && /^(background|boxShadow|border.*Color)/.test(p.name.getText()))
      if (inStyle || cssKey) check(node)
    }
    ts.forEachChild(node, (child) => visit(child, inStyle))
  }
  visit(tree)
  return bad
}

describe('AC-17110.4: 인라인 색 글자', () => {
  it('AC-17110.4: 자료와 토큰은 통과하고 고정 색·진한 글자·같은 요소의 진한 바탕과 on 짝은 잡는다', () => {
    const scan = (style: string) => inlineBreaks('sample.tsx', `<span style={{ ${style} }} />`)
    expect(scan("background: calendar.hex, color: 'var(--ink)', '--cal-default': hospital.hex")).toEqual([])
    expect(scan("backgroundColor: hex, borderLeftColor: `var(--cal-${key})`")).toEqual([])
    for (const style of [
      "color: '#234567'", "backgroundColor: 'red'", "background: `rgb(${r}, 0, 0)`",
      "boxShadow: `0 0 1px color-mix(in srgb, ${tone} 24%, var(--surface))`",
      "color: `var(--cal-${key})`", "color: 'var(--cal-sage-on)', backgroundColor: 'var(--cal-sage)'",
    ]) expect(scan(style), style).not.toEqual([])
  })

  it('AC-17110.4: TASK-6 안의 색은 var 토큰뿐이고 진한 예약 색 글자와 진한 바탕 + on 짝이 없다', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--', ...scope], { encoding: 'utf8' })
      .split('\0')
      .filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.') && !file.endsWith('/testData.ts') && !file.includes('/.env'))
    expect(files).toContain('src/components/staff/leave/LeaveCalendar.tsx')
    expect(files.flatMap((file) => inlineBreaks(file, readFileSync(file, 'utf8')))).toEqual([])
  })
})
