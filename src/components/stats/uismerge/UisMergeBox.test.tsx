// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import type { UisRowStatus } from '@/lib/analytics/uisCaps'
import type { FileKey, UisCoverage, UisMergeFileResult } from '@/types/uisMerge'
import { withoutFolds } from '@/components/ui/folds.test.data'
import type { UisMergeFile, UisMergeResult } from './rows'
import { UisMergeBox, type UisMergeBoxProps, type UisMergeView } from './UisMergeBox'

// 통계 탭 '의사랑 엑셀 올리기' 칸 그림(spec uis-merge requirements '화면 글자' 올리기 칸 · 결과 · 합본 단추, design.md §6-1 · §6-2,
// 시안 docs/mockups/uis-merge ?s=upload · partial · full · download · hapbon). 상태는 시험이 만든 값이다(흐름은 TASK-16 useUisMerge).
// 글자는 requirements '화면 글자' 그대로 옮겼다(글자 목록 자체는 texts.test.ts가 시안과 견준다)

const TITLE = '의사랑 엑셀 올리기'
const HELP = '의사랑에서 저장한 엑셀과 지난번에 받은 의사랑 합본을 모두 여기에 끌어다 놓거나 [파일 고르기]를 눌러요. 한꺼번에 넣으면 이 PC 안에서 하나로 합쳐요.'
const ERP = 'ERP 마감 탭에는 같은 엑셀을 다시 놓으면 돼요.'
const DROP = '파일을 여기에 끌어다 놓으세요'
const DROPPING = '놓으면 이 PC 안에서 합쳐요'
const PICK = '파일 고르기'
const PRIVACY = '환자 개인정보는 의원 PC 밖으로 나가지 않아요. 서버에는 숫자만 저장해요.'
const FOLDED = '엑셀이나 의사랑 합본을 끌어다 놓거나 [파일 고르기]를 눌러요.'
const HELP_OPEN = '넣을 파일 보기'
const HELP_CLOSE = '넣을 파일 접기'
const HAP_BUTTON = '의사랑 합본 받기'
const HAP_LINE = '합친 엑셀 하나를 이 PC에만 저장하고, 다음에는 이 파일 하나만 넣으면 돼요.'
const HAP_NONE = '엑셀을 넣어 합치면 눌려요.'
const MEMORY = '합친 자료는 이 창을 닫으면 사라져요. 다음에는 [의사랑 합본 받기]로 받은 파일 하나만 넣으면 돼요.'
const MISS_HEAD = '아직 없는 파일'
const MISS_DESC = '이번에 넣은 날 가운데 아래 파일이 아직 없어요. 같은 날 엑셀을 더 넣으면 채워져요.'
const COPY = '처방 코드 복사'
const PERIOD = '11월 한 달'
const TODAY = '2026-12-10'
const NOV = { from: '2026-11-01', to: '2026-11-30' }
// jsdom에서는 URL이 바뀌어 import.meta.url로 폴더를 못 찾는다 — 지금 대시보드 칸 시험처럼 작업 폴더에서 찾는다
const DIR = join(process.cwd(), 'src/components/stats/uismerge')

const FILE_ROWS: Array<[name: string, uis: string, where: string, tag: string | null]> = [
  ['처방 기록', '특정처방병명 기록', '진료실 › Ctrl+F', null],
  ['환자별 수납', '일일수입통계 아래쪽 표', '통계 › 수입통계 › 일일수입통계', null],
  ['환자 목록', '내원일별환자현황 아래쪽 표', '통계 › 인원통계 › 내원일별환자현황', null],
  ['처방 목록', '기초자료 처방', '기초자료 › 출력 › 처방', '처음 한 번'],
  ['날 합계', '내원일별환자현황 위쪽 표', '통계 › 인원통계 › 내원일별환자현황', null],
  ['처방량', '기간별처방통계', '통계 › 진료통계 › 기간별처방통계', null],
  ['매출 합계', '일일수입통계 위쪽 표', '통계 › 수입통계 › 일일수입통계', '없어도 돼요'],
]
const LATER_ROWS: Array<[name: string, use: string, where: string]> = [
  ['예약 목록', '예약 문자 명단 · 리비짓 · 다음 예약 잡고 간 신환', '통계 › 인원통계 › 예약환자통계 (아래쪽 표)'],
  ['접수 목록', '시간대별 접수 · 머문 시간 · 수납일지', '외래접수 › 접수 화면 (의사랑 PC에서 확인)'],
  ['청구 명세서', '청구 사전점검', '보험청구 (의사랑 PC에서 확인)'],
]

const days = (n: number, m: number): UisRowStatus => ({ kind: 'days', tone: m === 0 ? 'none' : m === n ? 'ok' : 'part', n, m })
const NONE_ROWS: Record<FileKey, UisRowStatus> = {
  rxlog: days(25, 0),
  paid: days(25, 0),
  dayppl: days(25, 0),
  codes: { kind: 'codes', tone: 'none', count: 0 },
  daysum: days(25, 0),
  rxqty: days(25, 0),
  paysum: days(25, 0),
}
const FULL_ROWS: Record<FileKey, UisRowStatus> = {
  rxlog: days(25, 25),
  paid: days(25, 25),
  dayppl: days(25, 25),
  codes: { kind: 'codes', tone: 'ok', count: 412 },
  daysum: days(25, 25),
  rxqty: days(25, 25),
  paysum: { kind: 'byPaid', tone: 'ok' },
}

const view = (over: Partial<UisMergeView> = {}): UisMergeView => ({
  merged: false,
  busy: false,
  reading: null,
  codes: [],
  result: null,
  error: null,
  hapbon: { saved: null, error: null },
  take: vi.fn(),
  retrySave: vi.fn(),
  getHapbon: vi.fn(),
  ...over,
})
function draw(over: Partial<UisMergeBoxProps> = {}) {
  const props: UisMergeBoxProps = {
    look: 'open',
    periodName: PERIOD,
    rows: NONE_ROWS,
    merge: view(),
    onCopy: vi.fn(async () => undefined),
    onNotice: vi.fn(),
    ...over,
  }
  const out = render(<UisMergeBox {...props} />)
  return { props, ...out }
}

const coverage = (over: Partial<UisCoverage> = {}): UisCoverage => ({
  kinds: { rxlog: [NOV], paid: [], daysum: [NOV], paysum: [NOV], dayppl: [NOV] },
  rxPeriods: [],
  codes: 412,
  worked: ['2026-11-03', '2026-11-04', '2026-11-05'],
  range: NOV,
  ...over,
})
const file = (name: string, result: UisMergeFileResult, failed = false): UisMergeFile => ({ name, result, failed })
const PARTIAL_FILES: UisMergeFile[] = [
  file('특정처방병명기록_11월.xls', { status: 'read', kind: 'rxlog', covered: NOV }),
  file('처방목록.xls', { status: 'read', kind: 'codes', count: 412 }),
  file('내원일별_아래_11월.xls', { status: 'read', kind: 'dayppl', covered: NOV }),
  file('내원일별_위_11월.xls', { status: 'read', kind: 'daysum', span: { ...NOV, unit: 'month' } }),
  ...['2026-11-03', '2026-11-04', '2026-11-05'].map((day) =>
    file(`일일수입통계_${day.slice(5, 7)}${day.slice(8)}.xls`, { status: 'read', kind: 'paysum', span: { from: day, to: day, unit: 'day' } }),
  ),
]
const result = (over: Partial<UisMergeResult> = {}): UisMergeResult => ({ files: PARTIAL_FILES, notices: [], coverage: coverage(), today: TODAY, ...over })

const box = () => screen.getByRole('region', { name: TITLE })
const textOf = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const expectOrder = (...els: Element[]) => {
  for (let i = 1; i < els.length; i += 1) {
    expect(els[i - 1]!.compareDocumentPosition(els[i]!) & Node.DOCUMENT_POSITION_FOLLOWING, `${i - 1}번 → ${i}번`).toBeTruthy()
  }
}
const table = () => within(box()).getByRole('table', { name: `넣을 파일 · ${PERIOD}에 있는지` }) as HTMLTableElement
const bodies = () => [...table().tBodies]
const fileRow = (name: string) => {
  const head = within(bodies()[0]!).getAllByRole('rowheader').find((th) => th.querySelector('b')?.textContent === name)
  if (head === undefined) throw new Error(`${name} 줄이 없다`)
  return head.closest('tr')!
}
const guideButton = (name: string) => within(fileRow(name)).getByRole('button', { name: /뽑는 법/ })
const hapButton = () => within(box()).getByRole('button', { name: HAP_BUTTON })
const pick = () => within(box()).getByRole('button', { name: PICK })
const files = (...names: string[]) => names.map((name) => new File(['가짜'], name))
function openPicker(): HTMLInputElement {
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined)
  fireEvent.click(pick())
  expect(click).toHaveBeenCalledTimes(1)
  const opened = click.mock.contexts[0] as HTMLInputElement
  click.mockRestore()
  expect(opened).toBeInstanceOf(HTMLInputElement)
  return opened
}
function choose(field: HTMLInputElement, chosen: File[]) {
  Object.defineProperty(field, 'files', { value: chosen, configurable: true })
  field.dispatchEvent(new Event('change'))
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AC-11101.1 펼친 모양 차례 · 넣을 파일 표', () => {
  it('AC-11101.1: 제목 → 안내 → 표 → ERP 줄 → [끌어 놓기 칸 | 합본 상자] → 개인정보 줄 차례', () => {
    draw()
    const title = within(box()).getByRole('heading', { level: 2, name: TITLE })
    const help = within(box()).getByText(HELP)
    const erp = within(box()).getByText(ERP)
    const drop = within(box()).getByText(DROP)
    const privacy = within(box()).getByText(PRIVACY)
    expectOrder(title, help, table(), erp, drop, hapButton(), privacy)
    // 끌어 놓기 칸과 합본 상자는 한 줄 두 칸(시안 .ubottom: 1fr | 340px)
    const bottom = drop.closest('div')!.parentElement!
    expect(bottom.contains(hapButton())).toBe(true)
    expect(bottom.className).toContain('grid-cols-[minmax(0,1fr)_340px]')
    expect(within(drop.closest('div')!).getByRole('button', { name: PICK }).className).toBe(ds.button.primary)
  })

  it('AC-11101.1: 표 제목 `넣을 파일 · {기간}에 있는지` · 머리 셋(파일 · 의사랑에서 뽑는 곳 · {기간}) + 빈 넷째 칸', () => {
    draw()
    expect(textOf(table().querySelector('caption'))).toBe(`넣을 파일 · ${PERIOD}에 있는지`)
    expect(within(table()).getAllByRole('columnheader').map(textOf)).toEqual(['파일', '의사랑에서 뽑는 곳', PERIOD])
    const head = table().tHead!.rows[0]!
    expect(head.cells).toHaveLength(4)
    expect(textOf(head.cells[3]!)).toBe('')
  })

  it('AC-11101.1: 첫 몸통은 합본 줄 다음 파일 일곱 줄(시안 차례 · 이름 · 아래 글 · 뽑는 곳 · 꼬리표)', () => {
    draw({ merge: view({ merged: true }) }) // 뽑는 법이 펼쳐지지 않은 모양으로 줄만 센다
    expect(bodies()).toHaveLength(2)
    const rows = [...bodies()[0]!.rows]
    expect(rows).toHaveLength(8)
    const hap = rows[0]!
    expect(textOf(hap.cells[0]!)).toBe('의사랑 합본 지난번에 받은 합본')
    expect(textOf(hap.cells[1]!)).toBe('이 웹앱 [의사랑 합본 받기]')
    FILE_ROWS.forEach(([name, uis, where, tag], i) => {
      const row = rows[i + 1]!
      const head = row.cells[0]!
      expect(head.querySelector('b')?.textContent, name).toBe(name)
      expect(textOf(head), name).toBe([name, tag, uis].filter((part) => part !== null).join(' '))
      if (tag !== null) expect(within(head).getByText(tag).className).toBe(ds.chip.neutral)
      expect(textOf(row.cells[1]!), name).toBe(where)
      expect(within(row).getByRole('button', { name: '뽑는 법' })).toBeTruthy()
    })
  })

  it('AC-11101.1: 둘째 몸통은 `다음 단계에 쓸 파일 · 지금은 넣지 않아도 돼요` 줄 다음 다음 단계 셋(꼬리표 `다음 단계` · 상태 `–` · 단추 없음)', () => {
    draw()
    const [caption, ...rows] = [...bodies()[1]!.rows]
    expect(caption!.cells).toHaveLength(1)
    expect(caption!.cells[0]!.colSpan).toBe(4)
    expect(textOf(caption!)).toBe('다음 단계에 쓸 파일 · 지금은 넣지 않아도 돼요')
    expect(rows).toHaveLength(3)
    LATER_ROWS.forEach(([name, use, where], i) => {
      const row = rows[i]!
      expect(textOf(row.cells[0]!), name).toBe(`${name} 다음 단계 ${use}`)
      expect(within(row.cells[0]!).getByText('다음 단계').className).toBe(ds.chip.neutral)
      expect(textOf(row.cells[1]!), name).toBe(where)
      expect(textOf(row.cells[2]!), name).toBe('–')
    })
    expect(within(bodies()[1]!).queryAllByRole('button')).toEqual([])
  })
})

describe('AC-11101.2 · AC-11101.6 · AC-11101.7 표 상태 칸', () => {
  it('AC-11101.2: 합친 자료가 없으면 일곱 줄 모두 `없어요`(빈 점) · 합본 줄 `넣으면 그 기간 파일이 모두 채워져요` · 처방 기록 뽑는 법만 펼침', () => {
    draw()
    for (const [name] of FILE_ROWS) {
      const cell = fileRow(name).cells[2]!
      expect(textOf(cell), name).toBe('없어요')
      expect(cell.querySelector('i')?.className, name).toContain('bg-faint')
    }
    expect(textOf(bodies()[0]!.rows[0]!.cells[2]!)).toBe('넣으면 그 기간 파일이 모두 채워져요')
    expect(bodies()[0]!.rows[0]!.cells[2]!.querySelector('i')).toBeNull()
    const opened = FILE_ROWS.map(([name]) => guideButton(name)).filter((button) => button.getAttribute('aria-expanded') === 'true')
    expect(opened).toEqual([guideButton('처방 기록')])
    expect(textOf(guideButton('처방 기록'))).toBe('뽑는 법 접기')
    expect(textOf(guideButton('환자별 수납'))).toBe('뽑는 법')
  })

  it('AC-11101.2: 합친 자료가 있는 창에서 처음 그리면 뽑는 법은 모두 접혀 있다', () => {
    draw({ merge: view({ merged: true }) })
    for (const [name] of FILE_ROWS) expect(guideButton(name).getAttribute('aria-expanded'), name).toBe('false')
  })

  it('AC-11101.6 · AC-11101.7: 모두 있어요(초록) · {n}일 가운데 {m}일 있어요(노랑) · 있어요 · 처방 {n}개 · 환자별 수납 합으로 채워요', () => {
    draw({ rows: { ...FULL_ROWS, paid: days(25, 21), rxqty: days(25, 0) } })
    const status = (name: string) => fileRow(name).cells[2]!
    expect(textOf(status('처방 기록'))).toBe('모두 있어요')
    expect(status('처방 기록').querySelector('i')?.className).toContain('bg-positive')
    expect(textOf(status('환자별 수납'))).toBe('25일 가운데 21일 있어요')
    expect(status('환자별 수납').querySelector('i')?.className).toContain('bg-warning')
    expect(textOf(status('처방 목록'))).toBe('있어요 · 처방 412개')
    expect(textOf(status('처방량'))).toBe('없어요')
    expect(textOf(status('매출 합계'))).toBe('환자별 수납 합으로 채워요')
    expect(status('매출 합계').querySelector('i')?.className).toContain('bg-positive')
  })
})

describe('AC-11101.3 · AC-11101.4 · AC-11101.5 뽑는 법 · 처방 코드 복사', () => {
  it('AC-11101.3: [뽑는 법]을 누르면 그 줄 바로 아래 표 넓이 한 줄에 제목과 ①② 단계가 펼쳐지고, 다시 누르면 접힌다', () => {
    draw({ merge: view({ merged: true }) })
    const row = fileRow('환자별 수납')
    fireEvent.click(guideButton('환자별 수납'))
    expect(textOf(guideButton('환자별 수납'))).toBe('뽑는 법 접기')
    const guide = row.nextElementSibling as HTMLTableRowElement
    expect(guide.cells).toHaveLength(1)
    expect(guide.cells[0]!.colSpan).toBe(4)
    expect(within(guide).getByRole('heading', { name: '의사랑에서 이렇게 뽑아요 · 일일수입통계 아래쪽 표' })).toBeTruthy()
    // 줄마다 [번호, 단계 글](시안 li > span · span)
    expect(within(guide).getAllByRole('listitem').map((li) => [...li.children].map(textOf))).toEqual([
      ['①', "통계 › 수입통계 › 일일수입통계를 열고 단위를 '일'로, 기간을 그 달 1일~말일로 골라 조회해요."],
      ['②', '아래쪽 표 위에서 마우스 오른쪽 단추를 누르고 엑셀출력으로 저장해요. 사유를 묻는 창이 뜨면 적고 [확인]을 눌러요.'],
    ])
    expect([...guide.querySelectorAll('em')].map((em) => em.textContent)).toEqual(['엑셀출력'])
    expect(within(guide).queryByRole('button', { name: COPY })).toBeNull()
    fireEvent.click(guideButton('환자별 수납'))
    expect(textOf(guideButton('환자별 수납'))).toBe('뽑는 법')
    expect(row.nextElementSibling).toBe(fileRow('환자 목록'))
  })

  it('AC-11101.3: 여러 줄을 함께 펼칠 수 있다 · 처방 기록 단계 넷과 Ctrl+F · 엑셀출력 강조', () => {
    draw()
    fireEvent.click(guideButton('처방 목록'))
    expect(guideButton('처방 기록').getAttribute('aria-expanded')).toBe('true')
    expect(guideButton('처방 목록').getAttribute('aria-expanded')).toBe('true')
    const guide = fileRow('처방 기록').nextElementSibling as HTMLTableRowElement
    expect(within(guide).getAllByRole('listitem').map((li) => textOf(li).slice(0, 1))).toEqual(['①', '②', '③', '④'])
    expect([...guide.querySelectorAll('em')].map((em) => em.textContent)).toEqual(['Ctrl+F', '엑셀출력'])
  })

  it('AC-11101.4: 처방 목록이 없으면 [처방 코드 복사]가 눌리지 않고 옆 글 `처방 목록을 먼저 넣으면 눌려요.`', () => {
    draw()
    const guide = fileRow('처방 기록').nextElementSibling as HTMLTableRowElement
    const copy = within(guide).getByRole('button', { name: COPY }) as HTMLButtonElement
    expect(copy.disabled).toBe(true)
    expect(within(guide).getByText('처방 목록을 먼저 넣으면 눌려요.')).toBeTruthy()
  })

  it('AC-11101.4: 처방 목록 n개가 있으면 눌리고 옆 글 `처방 코드 {n}개를 복사할 수 있어요.`', () => {
    draw({ merge: view({ codes: ['A01', 'B02', 'C03'] }) })
    const guide = fileRow('처방 기록').nextElementSibling as HTMLTableRowElement
    expect((within(guide).getByRole('button', { name: COPY }) as HTMLButtonElement).disabled).toBe(false)
    expect(within(guide).getByText('처방 코드 3개를 복사할 수 있어요.')).toBeTruthy()
  })

  it('AC-11101.5: 누르면 코드를 처방 목록 차례로 `,`로 이어 onCopy에 주고 `처방 코드 {n}개를 복사했어요.` 알림', async () => {
    const { props } = draw({ merge: view({ codes: ['A01', 'B02', 'C03'] }) })
    fireEvent.click(within(box()).getByRole('button', { name: COPY }))
    expect(props.onCopy).toHaveBeenCalledWith('A01,B02,C03')
    await waitFor(() => expect(props.onNotice).toHaveBeenCalledWith('처방 코드 3개를 복사했어요.'))
    expect(props.onNotice).toHaveBeenCalledTimes(1)
  })

  it('AC-11101.5: 클립보드 쓰기가 실패하면(거절 · 바로 던짐) `복사하지 못했어요. 다시 눌러 주세요.` 알림', async () => {
    const failed = '복사하지 못했어요. 다시 눌러 주세요.'
    const rejected = draw({ merge: view({ codes: ['A01'] }), onCopy: vi.fn(() => Promise.reject(new Error('막힘'))) })
    fireEvent.click(within(box()).getByRole('button', { name: COPY }))
    await waitFor(() => expect(rejected.props.onNotice).toHaveBeenCalledWith(failed))
    cleanup()
    const thrown = draw({
      merge: view({ codes: ['A01'] }),
      onCopy: vi.fn(() => {
        throw new TypeError('clipboard 없음')
      }),
    })
    fireEvent.click(within(box()).getByRole('button', { name: COPY }))
    await waitFor(() => expect(thrown.props.onNotice).toHaveBeenCalledWith(failed))
  })
})

describe('AC-11101.9 표 접근성 · PC 화면만', () => {
  it('AC-11101.9: 머리 칸은 th scope=col, 줄 머리는 th scope=row, 캡션이 있다', () => {
    draw()
    expect(table().querySelector('caption')).not.toBeNull()
    for (const th of within(table()).getAllByRole('columnheader')) expect(th.getAttribute('scope')).toBe('col')
    const heads = within(table()).getAllByRole('rowheader')
    expect(heads).toHaveLength(1 + FILE_ROWS.length + LATER_ROWS.length)
    for (const th of heads) expect(th.getAttribute('scope')).toBe('row')
  })

  it('AC-11101.9: [뽑는 법]의 aria-controls는 펼친 줄의 id를 가리킨다', () => {
    draw()
    fireEvent.click(guideButton('처방량'))
    for (const name of ['처방 기록', '처방량']) {
      const button = guideButton(name)
      const id = button.getAttribute('aria-controls')
      expect(id, name).toBeTruthy()
      expect(document.getElementById(id!), name).toBe(fileRow(name).nextElementSibling)
    }
    const closed = guideButton('환자 목록').getAttribute('aria-controls')
    expect(closed).toBeTruthy()
    expect(closed).not.toBe(guideButton('처방량').getAttribute('aria-controls'))
  })

  it('AC-11101.9: uismerge 화면 코드에 max-md: 클래스가 없다', () => {
    const dir = DIR
    const sources = readdirSync(dir).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    expect(sources).toEqual(expect.arrayContaining(['UisMergeBox.tsx', 'FileTable.tsx', 'GuideRow.tsx', 'HapbonBox.tsx', 'MergeResult.tsx', 'texts.ts', 'rows.ts']))
    for (const name of sources) expect(withoutFolds(readFileSync(join(dir, name), 'utf8')), name).not.toMatch(/max-(sm|md|lg|xl):/)
  })
})

describe('AC-11102.1 끌어 놓기 · 고르기 · 읽는 중', () => {
  it('AC-11102.1: 칸 위로 끌면 `놓으면 이 PC 안에서 합쳐요`, 놓으면 그 파일들을 넘긴다', () => {
    const { props } = draw()
    fireEvent.dragOver(box())
    expect(within(box()).getByText(DROPPING)).toBeTruthy()
    expect(within(box()).queryByText(DROP)).toBeNull()
    const dropped = files('a.xls', 'b.xlsx')
    fireEvent.drop(box(), { dataTransfer: { files: dropped } })
    expect(props.merge.take).toHaveBeenCalledWith(dropped)
    expect(within(box()).getByText(DROP)).toBeTruthy()
  })

  it('AC-11102.1: 끌다가 칸 밖으로 나가면 글이 돌아온다', () => {
    draw()
    fireEvent.dragOver(box())
    fireEvent.dragLeave(box(), { relatedTarget: document.body })
    expect(within(box()).getByText(DROP)).toBeTruthy()
  })

  it('AC-11102.1: [파일 고르기]로 고른 파일을 넘긴다(여러 개 · 엑셀만)', () => {
    const { props } = draw()
    const field = openPicker()
    expect(field.type).toBe('file')
    expect(field.multiple).toBe(true)
    expect(field.accept).toBe('.xls,.xlsx,.csv')
    const chosen = files('합본.xlsx', '처방기록.xls')
    choose(field, chosen)
    expect(props.merge.take).toHaveBeenCalledWith(chosen)
  })

  it('AC-11102.1: 읽는 중이면 `파일 {n}개를 이 PC 안에서 읽고 합치는 중이에요.` · 다시 넣기 · 합본 받기가 눌리지 않는다', () => {
    const { props } = draw({ merge: view({ merged: true, busy: true, reading: 3 }) })
    expect(within(box()).getByRole('status').textContent).toContain('파일 3개를 이 PC 안에서 읽고 합치는 중이에요.')
    expect((pick() as HTMLButtonElement).disabled).toBe(true)
    expect((hapButton() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.drop(box(), { dataTransfer: { files: files('a.xls') } })
    expect(props.merge.take).not.toHaveBeenCalled()
  })
})

describe('AC-11102.2~5 · AC-11102.8 · AC-11107.2 결과', () => {
  it('AC-11102.2: 결과 머리 `방금 넣은 파일 {n}개`(파일 수) 옆 셈 글, 줄마다 이름 · 종류 글 · 칩', () => {
    draw({ merge: view({ merged: true, result: result() }) })
    const head = within(box()).getByText('방금 넣은 파일 7개')
    expect(within(head.parentElement!).getByText('저장 7개')).toBeTruthy()
    const list = within(box()).getByRole('list', { name: '방금 넣은 파일 7개' })
    const items = within(list).getAllByRole('listitem')
    // 줄마다 [파일 이름, 종류 글, 칩]
    const parts = (li: Element) => [...li.querySelectorAll(':scope > div:first-child > p'), li.querySelector(':scope > span')].map(textOf)
    expect(items.map(parts)).toEqual([
      ['특정처방병명기록_11월.xls', '처방 기록 (특정처방병명 기록) · 11월 1일 ~ 11월 30일', '저장함'],
      ['처방목록.xls', '처방 목록 (기초자료 처방) · 412개', '저장함'],
      ['내원일별_아래_11월.xls', '환자 목록 (내원일별환자현황 아래쪽 표) · 11월 1일 ~ 11월 30일', '저장함'],
      ['내원일별_위_11월.xls', '날 합계 (내원일별환자현황 위쪽 표) · 11월 한 달', '저장함'],
      // AC-11102.3: 같은 달 하루 파일 셋은 한 줄
      ['일일수입통계_1103.xls 외 2개', '매출 합계 (일일수입통계 위쪽 표) · 11월 진료한 3일', '저장함'],
    ])
    expect(within(items[0]!).getByText('저장함').className).toContain(ds.chip.positive)
  })

  it('AC-11102.4 · AC-11102.5: 펼친 칸은 결과 아래 아직 없는 파일 · 그 아래 메모리 줄', () => {
    draw({ merge: view({ merged: true, result: result() }) })
    const missing = within(box()).getByRole('group', { name: MISS_HEAD })
    expect(within(missing).getByText(MISS_DESC)).toBeTruthy()
    expect(within(missing).getAllByRole('listitem').map(textOf)).toEqual([
      '환자별 수납 (일일수입통계 아래쪽 표) · 11월 3일~5일',
      '처방량 (기간별처방통계) · 11월 3일~5일',
    ])
    const memory = within(box()).getByText(MEMORY)
    expectOrder(within(box()).getByText('방금 넣은 파일 7개'), missing, memory, within(box()).getByText(PRIVACY))
  })

  it('AC-11102.5: 결과가 없으면 메모리 줄도 없다', () => {
    draw()
    expect(within(box()).queryByText(MEMORY)).toBeNull()
  })

  it('AC-11102.8: 받지 않은 파일은 줄 아래 ErrorCard(번호 · 빠진 칸), 저장 못 한 파일은 칩 `저장 못 함` + E-UIS-SAVE-FAILED + [다시 저장]', () => {
    const files = [
      file('수납.xls', { status: 'refused', code: 'E-UIS-COLUMN', kind: 'paid', span: null, columns: ['총진료비'] }),
      file('처방기록.xls', { status: 'read', kind: 'rxlog', covered: NOV }, true),
    ]
    const { props } = draw({ merge: view({ merged: true, result: result({ files }) }) })
    const [refused, failed] = within(within(box()).getByRole('list', { name: '방금 넣은 파일 2개' })).getAllByRole('listitem')
    expect(within(refused!).getByText('받지 않음')).toBeTruthy()
    expect(within(refused!).getByRole('alert').textContent).toContain('오류 번호 E-UIS-COLUMN (빠진 칸: 총진료비)')
    expect(within(failed!).getByText('저장 못 함').className).toContain(ds.chip.negative)
    expect(within(box()).getByText('받지 않음 1개')).toBeTruthy()
    const saveFailed = within(box())
      .getAllByRole('alert')
      .find((card) => card.textContent?.includes('E-UIS-SAVE-FAILED'))
    expect(saveFailed).toBeTruthy()
    fireEvent.click(within(box()).getByRole('button', { name: '다시 저장' }))
    expect(props.merge.retrySave).toHaveBeenCalledTimes(1)
  })

  it('AC-11107.2: 바뀐 날은 그 파일 줄 아래 E-UIS-REPLACED(덧붙임 `{쉬운 이름} · {날 글}`), 칩은 저장함', () => {
    draw({ merge: view({ merged: true, result: result({ notices: [{ file: 0, kind: 'rxlog', days: ['2026-11-03'] }] }) }) })
    const first = within(within(box()).getByRole('list', { name: '방금 넣은 파일 7개' })).getAllByRole('listitem')[0]!
    expect(within(first).getByText('저장함')).toBeTruthy()
    expect(within(first).getByRole('alert').textContent).toContain('오류 번호 E-UIS-REPLACED (처방 기록 · 11월 3일)')
  })

  it('AC-11108.10 · AC-11109.6: 번 전체 오류(E-UIS-MERGE-BIG 등)는 결과 칸에 오류 카드', () => {
    draw({ merge: view({ error: 'E-UIS-MERGE-BIG' }) })
    const card = within(box()).getByRole('alert')
    expect(card.textContent).toContain('오류 번호 E-UIS-MERGE-BIG')
    expectOrder(within(box()).getByText(DROP), card, within(box()).getByText(PRIVACY))
    expect(within(box()).queryByText(MEMORY)).toBeNull()
  })
})

describe('AC-11102.6 · AC-11102.7 접힌 모양', () => {
  const folded = (over: Partial<UisMergeView> = {}) =>
    draw({ look: 'folded', rows: FULL_ROWS, merge: view({ merged: true, codes: ['A01'], result: result({ coverage: coverage({ worked: [] }) }), ...over }) })

  it('AC-11102.6: 머리 줄(제목 · 접힌 글 · [파일 고르기] · [넣을 파일 보기]) → 확인 줄 → ERP 줄 → 합본 상자 한 줄 → 받은 줄 → 결과 → 메모리 줄, 아직 없는 파일 없음', () => {
    folded({ hapbon: { saved: '의사랑합본_20261101-20261130.xlsx', error: null }, result: result() })
    const title = within(box()).getByRole('heading', { level: 2, name: TITLE })
    const line = within(box()).getByText(FOLDED)
    const toggle = within(box()).getByRole('button', { name: HELP_OPEN })
    const ok = within(box()).getByText(`${PERIOD} · 넣을 파일이 모두 있어요`)
    const erp = within(box()).getByText(ERP)
    const saved = within(box()).getByText('의사랑 합본을 이 PC에 저장했어요 · 의사랑합본_20261101-20261130.xlsx')
    const head = within(box()).getByText('방금 넣은 파일 7개')
    const memory = within(box()).getByText(MEMORY)
    expectOrder(title, line, pick(), toggle, ok, erp, hapButton(), saved, head, memory)
    expect(pick().className).toBe(ds.button.secondarySmall)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(within(box()).queryByRole('group', { name: MISS_HEAD })).toBeNull()
    expect(within(box()).queryByRole('table')).toBeNull()
    expect(within(box()).queryByText(HELP)).toBeNull()
    expect(within(box()).queryByText(PRIVACY)).toBeNull()
    expect(within(box()).queryByText(DROP)).toBeNull()
  })

  it('AC-11102.7: [넣을 파일 보기]를 누르면 안내 · 표 · 개인정보 줄이 펼쳐지고 단추가 `넣을 파일 접기`', () => {
    folded()
    const toggle = within(box()).getByRole('button', { name: HELP_OPEN })
    fireEvent.click(toggle)
    expect(textOf(toggle)).toBe(HELP_CLOSE)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const area = document.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(within(area).getByText(HELP)).toBeTruthy()
    expect(within(area).getByRole('table')).toBeTruthy()
    expect(within(area).getByText(PRIVACY)).toBeTruthy()
    expectOrder(within(box()).getByText(ERP), area, hapButton())
    fireEvent.click(toggle)
    expect(within(box()).queryByRole('table')).toBeNull()
  })

  it('AC-11102.7: 접힌 모양은 칸 전체가 끌어 놓기 자리다', () => {
    const { props } = folded()
    fireEvent.dragOver(box())
    expect(within(box()).getByText(DROPPING)).toBeTruthy()
    const dropped = files('합본.xlsx')
    fireEvent.drop(box(), { dataTransfer: { files: dropped } })
    expect(props.merge.take).toHaveBeenCalledWith(dropped)
    expect(within(box()).getByText(FOLDED)).toBeTruthy()
  })
})

describe('AC-11113.1 · AC-11113.6 합본 받기', () => {
  it('AC-11113.1: 합친 자료가 없으면 [의사랑 합본 받기]가 눌리지 않고 `엑셀을 넣어 합치면 눌려요.`', () => {
    draw()
    expect((hapButton() as HTMLButtonElement).disabled).toBe(true)
    expect(hapButton().className).toBe(ds.button.secondary)
    expect(within(box()).getByText(HAP_NONE)).toBeTruthy()
  })

  it('AC-11113.1: 있으면 주 단추로 눌리고 한 문장이 보이며, 누르면 합본 받기를 부른다', () => {
    const { props } = draw({ merge: view({ merged: true }) })
    expect((hapButton() as HTMLButtonElement).disabled).toBe(false)
    expect(hapButton().className).toBe(ds.button.primary)
    expect(within(box()).getByText(HAP_LINE)).toBeTruthy()
    expect(within(box()).queryByText(HAP_NONE)).toBeNull()
    fireEvent.click(hapButton())
    expect(props.merge.getHapbon).toHaveBeenCalledTimes(1)
  })

  it('AC-11113.2: 받은 뒤 `의사랑 합본을 이 PC에 저장했어요 · {파일 이름}`(펼친 모양은 끌어 놓기 줄 아래)', () => {
    draw({ merge: view({ merged: true, hapbon: { saved: '의사랑합본_20261101-20261130.xlsx', error: null } }) })
    const saved = within(box()).getByText('의사랑 합본을 이 PC에 저장했어요 · 의사랑합본_20261101-20261130.xlsx')
    expectOrder(hapButton(), saved, within(box()).getByText(PRIVACY))
  })

  it('AC-11113.6: 받기 실패면 받은 줄 대신 오류 카드(그 번호)이고 다시 누를 수 있다', () => {
    const { props } = draw({ merge: view({ merged: true, hapbon: { saved: null, error: 'E-ANALYZE-FAILED' } }) })
    expect(within(box()).getByRole('alert').textContent).toContain('오류 번호 E-ANALYZE-FAILED')
    expect(within(box()).queryByText(/의사랑 합본을 이 PC에 저장했어요/)).toBeNull()
    fireEvent.click(hapButton())
    expect(props.merge.getHapbon).toHaveBeenCalledTimes(1)
  })
})

describe('AC-11115.3 화면 부품 울타리', () => {
  it('AC-11115.3: 화면 부품은 Supabase · 브라우저 저장소 · 네트워크 · console · Worker를 쓰지 않는다', () => {
    const dir = DIR
    for (const name of ['UisMergeBox.tsx', 'FileTable.tsx', 'GuideRow.tsx', 'HapbonBox.tsx', 'MergeResult.tsx', 'texts.ts', 'rows.ts']) {
      const code = readFileSync(join(dir, name), 'utf8')
      expect(code, name).not.toMatch(/from '[^']*(supabase|lib\/storage|workers\/)[^']*'/)
      expect(code, name).not.toMatch(/\b(localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|WebSocket|postMessage)\b/)
      expect(code, name).not.toMatch(/\bconsole\./)
      expect(code, name).not.toMatch(/navigator\.clipboard/) // 클립보드는 받은 onCopy가 부른다
    }
  })
})
