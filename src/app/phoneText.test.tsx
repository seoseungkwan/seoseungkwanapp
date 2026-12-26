// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TableScroll } from '@/components/staff/TableScroll'
import { renderValue } from '@/components/stats/board/renderCard'
import { Seg } from '@/components/stats/deep/parts'
import { ds } from '@/components/ui/classes'
import { withoutFolds } from '@/components/ui/folds.test.data'

// 폰 · 태블릿에서 글자가 눌리거나 화면 밖으로 나가지 않게 하는 규칙(spec phone-text REQ-21704). 겹침 자체는 체험판을 진짜 브라우저로 재고,
// 여기서는 새 화면을 더할 때 접는 규칙을 빠뜨리는 것을 글로 막는다. 컨설팅 화면은 더 엄한 규칙이 consulting/phone.test.tsx에 있다

const ROOT = 'src/components'
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')
const files = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && !f.startsWith('consulting/'))
const tokens = (text: string) => text.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)
/** 한 줄 안의 따옴표 글(클래스 묶음)마다 하나 */
const literals = files.flatMap((name) =>
  read(name)
    .split('\n')
    .flatMap((line) => [...line.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)].map((m) => ({ name, text: m[1] ?? m[2] ?? m[3] ?? '' }))),
)

/** 폰에서 그대로 두면 눌리는 나눔인가: 셋 이상 같은 칸, 또는 한쪽이 140px 넘게 굳은 칸 · 굳은 칸 합이 170px 이상 · 남는 폭을 나누는 칸이 둘 이상 */
function tight(token: string): boolean {
  const cols = /^grid-cols-(?:(\d+)|\[(.+)\])$/.exec(token)
  if (!cols) return false
  if (cols[1]) return Number(cols[1]) >= 3
  const value = cols[2]!
  if (value.includes('auto-fi')) return false
  const fixed = [...value.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)(px|rem)/g)].map((m) => Number(m[1]) * (m[2] === 'rem' ? 16 : 1))
  return Math.max(0, ...fixed) >= 140 || fixed.reduce((sum, n) => sum + n, 0) >= 170 || (value.match(/fr/g) ?? []).length >= 2
}
// 접는 규칙(폰 · 태블릿에서 다시 나눔) · 좁으면 안 보임 · 스스로 옆으로 밀림(굳은 최소 폭 100칸 이상) · 컨테이너 폭 규칙
const FOLDS = /^(?:not-print:)?(?:max-md|max-lg|md|lg|@[\w-]+|@max-\[[^\]]+\]):(?:grid-cols-\S+|flex|block|hidden)$/
const SLIDES = /^min-w-(?:1\d\d|[2-9]\d\d)$/

/** 접지 않는 곳: 파일마다 몇 군데인지와 까닭 */
const KEEP: Readonly<Record<string, readonly [number, string]>> = {
  'calendar/gcal/FixPanel.tsx': [1, '시작 ~ 끝 시각 두 칸'],
  'schedule/EventForm.tsx': [1, '시작 ~ 끝 시각 두 칸'],
  'ai-report/AiReportScreen.tsx': [1, '안의 두 칸이 좁으면 온 폭(col-span-full)'],
  'auth/numbers/Slides.tsx': [1, '1024px부터만 보이는 로그인 옆 그림'],
  'claim/rows/PhoneDesk.tsx': [1, '넓은 태블릿에서만 쓰는 화면'],
  'claim/audit/ReportDialog.tsx': [1, '종이(자진신고서)'],
  'location/report/OnePageReport.tsx': [1, '종이(한 장 보고서)'],
  'stats/report/InjWeekPaper.tsx': [4, '종이(주차별 치료 현황)'],
  'patients/PlanPicker.tsx': [1, '짧은 달 단추'],
  'stats/board/SpanPicker.tsx': [1, '짧은 달 단추'],
  'stats/PeriodPicker.tsx': [1, '짧은 기간 단추'],
  'shell/PhoneBar.tsx': [1, '폰 전용 메뉴'],
  'stats/sections/RxPickAgain.tsx': [2, '9일 본보기(하루 이름 한두 글자)'],
  'stats/board/GroupBlock.tsx': [2, '접는 규칙을 쓰는 자리에서 붙인다'],
  'claim/audit/RiskTab.tsx': [1, '달마다 걸린 수(한 줄 12달, 숫자 한두 글자)'],
  'staff/roster/MemberCard.tsx': [1, '연차 숫자 셋(한두 글자)'],
  'stats/board/custom/patients.tsx': [2, '이름 · 막대 · 비율 한 줄(바깥 칸을 접어 온 폭을 쓴다)'],
  'stats/deep/course/CourseFacts.tsx': [2, '이름 · 막대 · 몇 명 한 줄(바깥 칸을 접어 온 폭을 쓴다)'],
  'stats/sections/DoctorBars.tsx': [3, '지금 화면에 안 나오는 옛 통계 칸'],
  'stats/sections/DoctorsSection.tsx': [1, '지금 화면에 안 나오는 옛 통계 칸'],
  'stats/sections/PatientMixSection.tsx': [2, '지금 화면에 안 나오는 옛 통계 칸'],
  'stats/sections/RxMonthOnceSection.tsx': [1, '지금 화면에 안 나오는 옛 통계 칸'],
}

afterEach(cleanup)

describe('다른 탭: 칸 접기', () => {
  const wrong = literals.filter(({ name, text }) => {
    const all = tokens(text)
    return !name.includes('/phone/') && all.some((t) => tight(t) && t !== 'grid-cols-7') && !all.some((t) => FOLDS.test(t) || SLIDES.test(t))
  })

  it('AC-21704.1: 폰에서 눌리는 나눔에는 접는 규칙이 같은 글에 있다', () => {
    expect(wrong.filter(({ name }) => !(name in KEEP)).map(({ name, text }) => `${name}: ${text.slice(0, 110)}`)).toEqual([])
  })
  it('AC-21704.1: 빼는 목록에는 정말 접지 않는 곳만 있다', () => {
    const counts = Object.fromEntries(Object.keys(KEEP).map((file) => [file, wrong.filter(({ name }) => name === file).length]))
    expect(counts).toEqual(Object.fromEntries(Object.entries(KEEP).map(([file, [count]]) => [file, count])))
  })
  it('AC-21704.1: 숫자 카드 줄 · 두 칸 틀은 폰에서 옆으로 밀지 않고 폭 안에 접는다(중요한 숫자 · 단추가 화면 밖에 숨지 않게)', () => {
    for (const [name, picks] of [
      ['cashbook/parts/Kpis.tsx', 'min-w-220'],
      ['cashbook/home/HomeView.tsx', 'min-w-220'],
      ['cashbook/home/StartView.tsx', 'min-w-220'],
      ['patients/PlanCountTool.tsx', 'min-w-220'],
      ['inventory/AlertBar.tsx', 'min-w-200'],
      ['inventory/ItemsTool.tsx', 'min-w-180'],
    ] as const) {
      const rows = read(name).split('\n').filter((line) => line.includes(picks) && !line.includes('ds.table.table'))
      expect(rows.length, name).toBeGreaterThan(0)
      for (const line of rows) expect(line, name).toMatch(/not-print:max-(?:md|lg):min-w-0/)
    }
  })
  it('AC-21704.8: 새로 더한 접는 규칙은 화면에만 걸린다 — 보고 미리 보기는 종이에서 두 칸 그대로', () => {
    const row = literals.find(({ name, text }) => name === 'stats/board/report/Preview.tsx' && tokens(text).includes('grid-cols-2'))!
    expect(tokens(row.text)).toContain('not-print:max-lg:grid-cols-1')
    expect(tokens(row.text).filter((t) => /^max-(?:md|lg):/.test(t))).toEqual([])
  })
})

describe('PC 모양만 두던 화면의 시험', () => {
  it('AC-21704.9: 접는 규칙만 빠지고, 그 밖의 화면 폭 앞말은 남아서 걸린다', () => {
    expect(withoutFolds('grid grid-cols-3 not-print:max-md:grid-cols-1').trim()).toBe('grid grid-cols-3')
    expect(withoutFolds("'flex not-print:max-lg:*:not-first:border-t'")).toBe("'flex '")
    for (const other of ['max-md:hidden', 'md:flex', 'max-sm:block', 'min-[1200px]:grid-cols-2', 'not-print:md:flex']) expect(withoutFolds(other)).toBe(other)
  })
})

describe('통계: 넘치는 글', () => {
  it('AC-21704.2: 맨 위 카드의 긴 금액은 좁은 화면에서 한 단계 작다', () => {
    render(<>{renderValue({ num: { value: 100601065, digits: 0, unit: '원' }, phrase: null, delta: null }, 'summary')}</>)
    expect(tokens(screen.getByText('100,601,065').className)).toEqual(expect.arrayContaining(['text-heading', 'not-print:max-lg:text-title']))
    cleanup()
    render(<>{renderValue({ num: { value: 2222, digits: 0, unit: '명' }, phrase: null, delta: null }, 'summary')}</>)
    expect(screen.getByText('2,222').className).not.toContain('max-lg:')
  })
  it('AC-21704.2: 카드 큰 숫자도 아홉 글자부터 한 단계 작다', () => {
    expect(read('stats/board/BoardCard.tsx')).toMatch(/longNumber\(parts\.text\)[^\n]*text-heading[^\n]*text-metric/)
  })
  it('AC-21704.3: 단추 줄은 폰에서 카드 안에서 줄이 바뀌고 단추 글은 한 줄이다', () => {
    render(<Seg label="깊이 볼 것" items={[{ id: 'a', name: '하루 치료량' }]} value="a" onPick={() => {}} />)
    expect(tokens(screen.getByRole('group', { name: '깊이 볼 것' }).className)).toEqual(expect.arrayContaining(['not-print:max-md:shrink', 'not-print:max-md:flex-wrap']))
    expect(tokens(screen.getByRole('button', { name: '하루 치료량' }).className)).toContain('whitespace-nowrap')
  })
  it('AC-21704.4: [더 불러오기] 판은 폰에서 화면 폭에 맞춰 뜬다', () => {
    const panel = literals.find(({ name, text }) => name === 'stats/LoadControls.tsx' && tokens(text).includes('w-105'))!
    expect(tokens(panel.text)).toEqual(expect.arrayContaining(['not-print:max-md:inset-x-0', 'not-print:max-md:w-auto']))
    // 자리 기준은 단추가 아니라 줄 전체다(단추 오른쪽 끝에 맞추면 폰에서 왼쪽으로 나간다)
    const anchors = literals.filter(({ name, text }) => name === 'stats/LoadControls.tsx' && /not-print:max-md:(relative|static)/.test(text)).map(({ text }) => tokens(text))
    expect(anchors.some((t) => t.includes('not-print:max-md:relative'))).toBe(true)
    expect(anchors.some((t) => t.includes('relative') && t.includes('not-print:max-md:static'))).toBe(true)
  })
})

describe('청구 · MediAi · 표', () => {
  const has = (file: string, mark: string, wants: readonly string[]) => {
    const found = literals.filter(({ name, text }) => name === file && tokens(text).includes(mark))
    expect(found.length, `${file} ${mark}`).toBeGreaterThan(0)
    for (const { text } of found) expect(tokens(text), `${file}: ${text}`).toEqual(expect.arrayContaining([...wants]))
  }
  it('AC-21704.5: 청구 단계 줄은 폰에서 줄이 바뀌고 잇는 선을 숨긴다', () => {
    has('claim/ClaimScreen.tsx', 'last:flex-none', ['max-md:flex-none'])
    has('claim/ClaimScreen.tsx', 'min-w-3', ['max-md:hidden'])
  })
  it('AC-21704.5: 메모 확인 · 실사 통보 · SAM점검 결과는 폰에서 위아래로 놓인다', () => {
    has('claim/rows/MemoDetail.tsx', 'lg:justify-start', ['max-md:flex-col'])
    has('claim/audit/NoticeTab.tsx', 'w-95', ['not-print:max-lg:w-full'])
    has('claim/sam/SamFiles.tsx', 'divide-x', ['not-print:max-md:grid-cols-2', 'not-print:max-md:divide-x-0'])
  })
  it('AC-21704.6: MediAi 물어보기는 1024px 미만에서 위아래로 놓인다', () => {
    has('mediai/AskView.tsx', 'min-w-300', ['not-print:max-lg:min-w-0', 'not-print:max-lg:grid-cols-1'])
  })
  it('AC-21704.5: 메모 확인의 단추 줄 · 손 간 정도 글은 폰에서 줄이 바뀐다', () => {
    expect(read('claim/rows/MemoDetail.tsx')).toMatch(/className="flex not-print:max-md:flex-wrap[^"]*gap-1\.5">\s*\{onWhy/)
    has('claim/memo/MemoPanel.tsx', 'self-center', [])
    expect(read('claim/memo/MemoPanel.tsx')).toContain('${ds.chip.accent} self-center not-print:max-md:shrink not-print:max-md:whitespace-normal')
  })
  it('AC-21704.11: 예정 인원 달력 · 수입지출 표는 폰에서 칸을 읽을 폭으로 두고 그 표만 밀린다', () => {
    const cal = read('patients/PlanCalendar.tsx')
    expect(cal).toContain('not-print:max-md:relative not-print:max-md:overflow-x-auto')
    has('patients/PlanCalendar.tsx', 'table-fixed', ['not-print:max-md:min-w-160'])
    expect(read('cashbook/book/BookTable.tsx').match(/not-print:max-md:min-w-\d+/g)).toHaveLength(2)
    // 360px에서 '나간 돈' 끝자리까지 보이게: 6,000이 6,00으로 잘리면 다른 금액으로 읽힌다
    expect(read('cashbook/book/BookTable.tsx').match(/px-3 not-print:max-md:px-1\.5/g)).toHaveLength(2)
    expect(read('cashbook/fixed/FixedView.tsx')).toContain('not-print:max-md:min-w-24')
  })
  it('AC-21704.12: 통계 묶음은 두 줄이 된 작은 탭 줄만큼 더 내려 멈춘다(1024px 미만 220px, 폰 104px)', () => {
    for (const file of ['stats/board/GroupBlock.tsx', 'stats/board/GroupEditCard.tsx']) expect(read(file), file).toContain('scroll-mt-48.75 not-print:max-lg:scroll-mt-55 not-print:max-md:scroll-mt-26 ')
  })
  it('AC-21704.13: 업무일지 종이의 벌린 글자 사이는 폰에서만 줄고, 인쇄는 그대로다', () => {
    const css = read('worklog/sheet.module.css')
    const phone = /@media \(max-width: 767px\) \{([\s\S]*?)\n\}/.exec(css)![1]!
    expect(phone).toMatch(/\.sheet \.gap \{\s*font-size: 4px;/)
    expect(phone).toMatch(/\.sheet \.tight \{\s*font-size: var\(--c10\);/)
    expect(css.slice(css.lastIndexOf('@media print'))).toMatch(/\.sheet \.gap,\s*\.sheet \.tight \{\s*font-size: inherit;/)
    // 벌린 글자는 모두 Gap으로 쓴다(글은 전과 같다)
    expect(read('worklog/WorklogSheet.tsx')).not.toContain('&nbsp;')
  })
  it('AC-21704.14: 설정의 긴 글 · 두 칸 묶음은 폰에서 줄을 바꾸고 한 칸으로 쌓인다', () => {
    expect(read('settings/RuleSettings.tsx')).toMatch(/const cellPhone = '[^']*max-md:whitespace-normal/)
    expect(read('gcalSettings/connect/Connect.tsx')).toContain('grid min-w-0 grid-cols-1 gap-2.5')
    expect(read('common/ErrorCard.tsx')).toContain('not-print:max-md:wrap-anywhere')
    for (const file of ['gcalSettings/colors/StaffKinds.tsx', 'gsheet/settings/sections.tsx', 'erp/uis/UisFill.tsx']) {
      const pairs = read(file).match(/grid grid-cols-2 [^"]*/g) ?? []
      expect(pairs.length, file).toBeGreaterThan(0)
      for (const classes of pairs) expect(classes, file).toContain('not-print:max-md:grid-cols-1')
    }
  })
  it('AC-21704.7: 표를 감싼 칸은 숨은 글의 자리 기준이다', () => {
    expect(tokens(ds.table.wrap)).toContain('relative')
    render(<TableScroll label="급여 표">표</TableScroll>)
    expect(tokens(screen.getByRole('region', { name: '급여 표' }).className)).toContain('relative')
    const slide = /const SCROLL = '([^']+)'/.exec(read('patients/PlanCountTool.tsx'))![1]!
    expect(tokens(slide)).toContain('relative')
  })
})
