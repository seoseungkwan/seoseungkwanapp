// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, configure, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyBitSettings, emptyUisSettings } from '@/lib/erp/settings'
import type { UisCodeRow } from '@/lib/erp/uisDay'
import { ErpStorageError } from '@/lib/storage/erpSettings'
import { EXCLUDE_KEYS, GROUP_KEYS, GROUP_NAMES } from '@/types/closing'
import { UIS_COUNT_KEYS, UIS_SALES_KEYS, type BitErpSettings, type UisErpSettings } from '@/types/erp'
import { SettingsPanel } from './SettingsPanel'
import type { BitCatalog, BitCatalogList } from './useBitCatalog'

// 코드 설정 화면(비트 · 의사랑). 글은 승인 시안 그대로인지 시안 파일과 맞춰 본다. 코드 · 이름 · 수는 모두 지어낸 값이다

// 여러 시험이 나란히 돌아 PC가 바쁠 때도 시간으로 떨어지지 않게 한다
vi.setConfig({ testTimeout: 60_000 })
configure({ asyncUtilTimeout: 20_000 })

afterEach(cleanup)

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/erp-tab/index.html'), 'utf8')

const READY: BitCatalogList = {
  phase: 'ready',
  codes: [
    { code: 'CA101', name: '씨암 유도 신경차단술', visits: 2314 },
    { code: 'CA102', name: '씨암 유도 경막외 주사', visits: 1102 },
    { code: 'CR101', name: '냉동 치료', visits: 265 },
  ],
  kinds: [
    { kind: '1', name: '주사' },
    { kind: '2', name: '경과' },
    { kind: '14', name: null },
  ],
}
const catalogOf = (list: BitCatalogList, over: Partial<BitCatalog> = {}): BitCatalog => ({
  list,
  find: null,
  nameOf: (code) => (list.phase === 'ready' ? (list.codes.find((row) => row.code === code)?.name ?? null) : null),
  retry: () => {},
  ...over,
})
const UIS_ROWS: UisCodeRow[] = [
  { code: 'CA101', name: '씨암 유도 신경차단술', qty: 2314, amount: 94_874_000 },
  { code: 'MT101', name: '도수치료 30분', qty: 12.5, amount: 500_000 },
]

type HostProps = {
  start: BitErpSettings
  list?: BitCatalogList
  catalog?: BitCatalog
  save?: (next: BitErpSettings) => Promise<void>
  onDirty?: (dirty: boolean) => void
}
/** 묶는 화면(TASK-12)처럼: 저장이 되면 saved를 새 값으로 바꾼다 */
function BitHost({ start, list = READY, catalog, save, onDirty = () => {} }: HostProps) {
  const [saved, setSaved] = useState(start)
  const [first, setFirst] = useState(true)
  return (
    <SettingsPanel
      emr="bit"
      saved={saved}
      firstTime={first}
      catalog={catalog ?? catalogOf(list)}
      onDirty={onDirty}
      onSave={async (next) => {
        await save?.(next)
        setSaved(next)
        setFirst(false)
      }}
    />
  )
}
const bit = (start: Partial<BitErpSettings> = {}, over: Omit<HostProps, 'start'> = {}) => {
  const user = userEvent.setup()
  const view = render(<BitHost start={{ ...emptyBitSettings(), ...start }} {...over} />)
  return { user, ...view }
}
const uis = (start: Partial<UisErpSettings> = {}, rows: readonly UisCodeRow[] = UIS_ROWS) => {
  const user = userEvent.setup()
  const onSave = vi.fn((next: UisErpSettings) => Promise.resolve(void next))
  const view = render(<SettingsPanel emr="uisarang" saved={{ ...emptyUisSettings(), ...start }} firstTime catalog={rows} onSave={onSave} onDirty={() => {}} />)
  return { user, onSave, ...view }
}
const saver = () => vi.fn((next: BitErpSettings) => Promise.resolve(void next))
const group = (name: string) => within(screen.getByRole('group', { name }))
const saveButton = () => screen.getByRole('button', { name: '저장' }) as HTMLButtonElement
const titles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
const DIRTY = '저장하지 않은 바뀜이 있어요.'
const ETC_NAMES = { etc1: '', etc2: '', etc3: '', etc4: '' }

describe('AC-11413.1 비트 코드 설정', () => {
  it('AC-11413.1: 묶음 다섯 · 씨암 · SONO 고르기 · 저장 줄이 시안 차례와 글 그대로다', () => {
    const { container } = bit()
    expect(titles()).toEqual(['치료별 건수 · 매출', '진료 · 치료현황만', '운영 지표', '환자현황', '예약', '씨암 · SONO를 같이 받은 진료'])
    const rows = screen.getAllByRole('group').map((row) => row.getAttribute('aria-label'))
    const reservations = ['주사', '경과', '도수', '충격파', '진료예약', '기타(수액,드레싱등)'].map((name) => `예약 ${name}`)
    expect(rows.filter((name) => !/ (매출로 셀 코드|매출 앞글자|읽지 않을 처방)$/.test(name!))).toEqual([...GROUP_KEYS.map((key) => GROUP_NAMES[key]), ...reservations])
    // 묶음 설명 · 줄 아래 쓰는 칸 글은 시안 파일에 글자 그대로 있다(예약 줄은 시안이 이름을 끼워 만든다)
    const words = [...container.querySelectorAll('[data-text="about"], [data-text="where"]')].map((el) => el.textContent!)
    expect(words).toHaveLength(6 + 19 + 6)
    for (const text of words) expect(MOCKUP.includes(text) || /^업무일지 2 예약 .+ 줄$/.test(text), text).toBe(true)
    expect(screen.getByText('ERP 줄마다 셀 비트 처방 코드를 고르세요. 여러 개를 고를 수 있어요. 코드를 고르지 않은 줄은 목록에서 비워 두고 까닭을 붙여요.')).toBeTruthy()
    expect(screen.getByText('코드 찾기는 이 PC 도우미가 읽은 지난 1년 처방 코드(3개)에서 찾아요. 예약 메모는 비트 예약 메모 목록에서 골라요.')).toBeTruthy()
    expect(screen.getByText('고른 코드는 병원 설정으로 저장돼요. 어느 PC에서 열어도 같아요.')).toBeTruthy()
    expect((screen.getByRole('radio', { name: '둘 다에 넣기' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getAllByRole('radio').map((radio) => radio.closest('label')!.textContent)).toEqual(['둘 다에 넣기', '씨암에만', 'SONO에만'])
  })

  it('AC-11413.1: 저장한 적이 없으면 처음 한 번 띠가 있고, 처음 값은 모두 비어 있다', () => {
    bit()
    expect(screen.getByText('처음 한 번 코드를 골라 주세요')).toBeTruthy()
    expect(screen.getByText('처방 코드는 병원마다 달라서 처음에는 비어 있어요. 고르지 않으면 치료별 줄이 비어 나와요.')).toBeTruthy()
    // 코드 19줄 · 예약 6줄 · 씨암과 SONO의 매출 두 줄씩
    expect(screen.getAllByText('고르지 않았어요')).toHaveLength(19 + 6 + 4)
    expect(screen.getAllByPlaceholderText('예: 크라이오').map((input) => (input as HTMLInputElement).value)).toEqual(['', '', '', ''])
  })

  it('AC-11413.1: 찾기는 지난 1년 목록에서 하고 지난 1년 n회를 보인다', async () => {
    const { user } = bit()
    const row = group('씨암')
    await user.click(row.getByRole('button', { name: '씨암 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'ca')
    expect(row.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'CA101씨암 유도 신경차단술지난 1년 2,314회넣기',
      'CA102씨암 유도 경막외 주사지난 1년 1,102회넣기',
    ])
    await user.click(row.getByRole('button', { name: 'CA101 넣기' }))
    expect(row.getByRole('button', { name: 'CA101 빼기' }).parentElement!.textContent).toBe('CA101씨암 유도 신경차단술')
    // 다른 줄을 열면 앞 줄 찾기는 닫힌다
    await user.click(screen.getByRole('button', { name: 'SONO 코드 넣기' }))
    expect(screen.getAllByRole('searchbox')).toHaveLength(1)
    expect(group('SONO').getByRole('searchbox')).toBeTruthy()
  })

  it('AC-11413.1: 예약 줄은 비트 예약 메모 목록에서 번호나 이름으로 고른다', async () => {
    const save = saver()
    const { user } = bit({}, { save })
    const row = group('예약 도수')
    await user.click(row.getByRole('button', { name: '예약 도수 메모 넣기' }))
    const field = row.getByRole('searchbox') as HTMLInputElement
    expect(field.placeholder).toBe('메모 번호나 이름으로 찾기')
    expect(row.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['메모 1주사넣기', '메모 2경과넣기', '메모 14넣기'])
    await user.type(field, '경과')
    await user.click(row.getByRole('button', { name: '메모 2 넣기' }))
    expect(row.getByRole('button', { name: '메모 2 빼기' }).parentElement!.textContent).toBe('메모 2경과')
    await user.clear(field)
    await user.type(field, '없음')
    expect(row.getByText('맞는 예약 메모가 없어요.')).toBeTruthy()
    await user.click(saveButton())
    expect(save.mock.calls[0]![0]).toEqual({ ...emptyBitSettings(), reservations: { manual: ['2'] } })
  })

  it('AC-11413.1: 도우미가 없으면 고른 코드는 보이고, 찾기 자리에 비트 PC에서 고른다는 글과 직접 적는 칸이 있다', async () => {
    const save = saver()
    const { user } = bit({ picks: { carm: ['CA101'] } }, { list: { phase: 'off', old: false }, save })
    expect(screen.getByText('코드 찾기는 도우미와 이어진 비트 PC에서 할 수 있어요. 여기서는 코드를 직접 적어 넣을 수 있어요.')).toBeTruthy()
    const row = group('씨암')
    expect(row.getByRole('button', { name: 'CA101 빼기' })).toBeTruthy()
    await user.click(row.getByRole('button', { name: '씨암 코드 넣기' }))
    expect(row.getByText('비트 PC에서는 코드나 이름으로 찾아 고를 수 있어요.')).toBeTruthy()
    await user.type(row.getByRole('textbox', { name: '씨암 코드 적어 넣기' }), 'ca102{Enter}')
    await user.click(saveButton())
    expect(save.mock.calls[0]![0].picks).toEqual({ carm: ['CA101', 'CA102'] })
  })

  it.each<[BitCatalogList, RegExp]>([
    [{ phase: 'finding', asking: false }, /^도우미를 찾는 중이에요\.$/],
    [{ phase: 'finding', asking: true }, /^크롬이 물으면 \[허용\]을 눌러 주세요\.$/],
    [{ phase: 'loading' }, /^코드 목록을 받는 중이에요\(30초쯤\)\.$/],
    [{ phase: 'off', old: true }, /새 도우미가 비트에서 ERP 마감 숫자를 세어 와요\. 비트 PC 연결 화면에서 업데이트할 수 있어요\./],
    [{ phase: 'failed', code: 'E-BIT-DB-FAILED' }, /비트 자료\(DB\)에 연결하지 못했어요 .*오류 번호 E-BIT-DB-FAILED/],
    [{ phase: 'failed', code: 'E-NEW-ONE' }, /오류 번호 E-NEW-ONE/],
  ])('AC-11413.1: 코드 목록이 %o면 그 글을 보인다', (list, text) => {
    bit({}, { list })
    expect(screen.getByText(text)).toBeTruthy()
  })

  it('AC-11413.1: 옛 판이면 비트 PC 연결로 가는 길이 있고, 실패면 [다시 불러오기]가 있다', async () => {
    const retry = vi.fn()
    const first = bit({}, { list: { phase: 'off', old: true } })
    expect(screen.getByText('도우미를 업데이트하면 보여요')).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
    first.unmount()
    const { user } = bit({}, { catalog: catalogOf({ phase: 'failed', code: 'E-BIT-READ-FAILED' }, { retry }) })
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })
})

describe('AC-11413.2 의사랑 코드 설정', () => {
  it('AC-11413.2: 묶음 넷이고, 줄마다 건수 · 매출 코드가 따로다. 예약 · 주사 · 같이 받은 진료 · 자세한 규칙은 없다', () => {
    const { container } = uis()
    expect(titles()).toEqual(['치료별 건수 · 매출', '진료 · 치료현황만', '운영 지표', '환자현황'])
    const lines = [...container.querySelectorAll('[data-line]')].map((el) => el.getAttribute('data-line')!)
    expect(lines.filter((line) => line.endsWith(':count'))).toEqual(UIS_COUNT_KEYS.map((key) => `${key}:count`))
    expect(lines.filter((line) => line.endsWith(':sales'))).toEqual(UIS_SALES_KEYS.map((key) => `${key}:sales`))
    const captions = (name: string) => group(name).getAllByText(/로 셀 코드$/).map((el) => el.textContent)
    expect(captions('씨암')).toEqual(['건수로 셀 코드', '매출로 셀 코드'])
    expect(captions('물리치료')).toEqual(['매출로 셀 코드'])
    expect(captions('CT')).toEqual(['건수로 셀 코드'])
    expect(screen.queryByRole('group', { name: '주사' })).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('button', { name: '자세한 규칙 열기' })).toBeNull()
    const words = [...container.querySelectorAll('[data-text="about"], [data-text="where"]')].map((el) => el.textContent!)
    for (const text of words) expect(MOCKUP.includes(text), text).toBe(true)
    expect(screen.getByText('ERP 줄마다 셀 의사랑 처방 코드를 고르세요. 여러 개를 고를 수 있어요. 코드를 고르지 않은 줄은 목록에서 비워 두고 까닭을 붙여요.')).toBeTruthy()
    expect(screen.getByText('코드 찾기는 넣은 기간별처방통계 엑셀의 처방 코드(2개)에서 찾아요. 새 코드가 생기면 그 엑셀을 [입력 목록]에 다시 넣어 주세요.')).toBeTruthy()
  })

  it('AC-11413.2·AC-11413.3: 건수는 총투여량, 매출은 총액을 보이고 따로 저장한다', async () => {
    const { user, onSave } = uis()
    const row = group('도수')
    await user.click(row.getByRole('button', { name: '도수 건수로 셀 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'mt')
    expect(row.getByRole('listitem').textContent).toBe('MT101도수치료 30분총투여량 12.5넣기')
    await user.click(row.getByRole('button', { name: 'MT101 넣기' }))
    await user.click(row.getByRole('button', { name: '도수 매출로 셀 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), '씨암')
    expect(row.getByRole('listitem').textContent).toBe('CA101씨암 유도 신경차단술총액 94,874,000원넣기')
    await user.click(row.getByRole('button', { name: 'CA101 넣기' }))
    await user.click(saveButton())
    expect(onSave).toHaveBeenCalledWith({ ...emptyUisSettings(), counts: { manual: ['MT101'] }, sales: { manual: ['CA101'] } })
  })

  it('AC-11413.2: 넣은 기간별처방통계가 없으면 그 글과 직접 적는 칸이 있다', async () => {
    const { user } = uis({}, [])
    expect(screen.getByText('코드 찾기는 넣은 기간별처방통계 엑셀에서 해요. [입력 목록]에 그 엑셀을 먼저 넣거나, 코드를 직접 적어 넣어 주세요.')).toBeTruthy()
    const row = group('CT')
    await user.click(row.getByRole('button', { name: 'CT 건수로 셀 코드 넣기' }))
    await user.type(row.getByRole('textbox'), 'ct101{Enter}')
    expect(row.getByRole('button', { name: 'CT101 빼기' })).toBeTruthy()
  })

  it('AC-11404.3·AC-11413.2: 기타 줄 이름 검사는 매출 코드로 본다', async () => {
    const { user, onSave } = uis({ sales: { etc2: ['CR101'] } })
    await user.type(screen.getAllByPlaceholderText('예: 크라이오')[0]!, '크라이오')
    await user.click(saveButton())
    expect(onSave).not.toHaveBeenCalled()
    expect(group('기타2').getByText('기타2에 코드를 골랐는데 ERP 줄 이름이 비어 있어요. 업무일지 2 줄 이름과 똑같이 넣어 주세요.')).toBeTruthy()
  })
})

describe('AC-11413.3 저장', () => {
  it('AC-11413.3: 바꾼 것이 없으면 막혀 있고, 바꾸면 열려 저장한 뒤 저장했어요를 보이고 다시 막힌다', async () => {
    const save = saver()
    const onDirty = vi.fn()
    const { user } = bit({ picks: { etc1: ['CR101'] }, etcNames: { ...ETC_NAMES, etc1: '크라이오' } }, { save, onDirty })
    expect(saveButton().disabled).toBe(true)
    expect(screen.queryByText(DIRTY)).toBeNull()
    expect(onDirty.mock.calls).toEqual([[false]])
    const name = screen.getByDisplayValue('크라이오')
    await user.clear(name)
    await user.type(name, ' 냉동  치료 ')
    await user.click(screen.getByRole('radio', { name: 'SONO에만' }))
    expect(screen.getByText(DIRTY)).toBeTruthy()
    expect(onDirty).toHaveBeenLastCalledWith(true)
    await user.click(saveButton())
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]![0]).toEqual({ ...emptyBitSettings(), picks: { etc1: ['CR101'] }, etcNames: { ...ETC_NAMES, etc1: '냉동 치료' }, overlap: 'sono' })
    expect(screen.getByRole('status').textContent).toBe('저장했어요 · 어느 PC에서 열어도 이 코드로 세요')
    expect(screen.queryByText(DIRTY)).toBeNull()
    expect(saveButton().disabled).toBe(true)
    expect(onDirty).toHaveBeenLastCalledWith(false)
    expect(screen.queryByText('처음 한 번 코드를 골라 주세요')).toBeNull()
    expect((name as HTMLInputElement).value).toBe('냉동 치료')
  })

  it('AC-11413.3: 넣었다가 도로 빼면 바뀜이 아니다', async () => {
    const onDirty = vi.fn()
    const { user } = bit({}, { onDirty })
    const row = group('씨암')
    await user.click(row.getByRole('button', { name: '씨암 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'CA101')
    await user.click(row.getByRole('button', { name: 'CA101 넣기' }))
    expect(saveButton().disabled).toBe(false)
    await user.click(row.getByRole('button', { name: 'CA101 빼기' }))
    expect(saveButton().disabled).toBe(true)
    expect(onDirty.mock.calls).toEqual([[false], [true], [false]])
  })

  it('AC-11404.3·AC-11413.3: 기타 이름이 빈 줄은 그 줄 옆에 글을 보이고 저장하지 않는다. 고치면 글이 없어지고 저장된다', async () => {
    const save = saver()
    const { user } = bit({}, { save })
    const row = group('기타1')
    await user.click(row.getByRole('button', { name: '기타1 코드 넣기' }))
    await user.type(row.getByRole('searchbox'), 'CR')
    await user.click(row.getByRole('button', { name: 'CR101 넣기' }))
    await user.click(saveButton())
    expect(save).not.toHaveBeenCalled()
    const text = '기타1에 코드를 골랐는데 ERP 줄 이름이 비어 있어요. 업무일지 2 줄 이름과 똑같이 넣어 주세요.'
    expect(row.getByText(text)).toBeTruthy()
    expect(screen.getByText('저장하지 않았어요.')).toBeTruthy()
    const name = row.getByRole('textbox', { name: 'ERP 줄 이름' })
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(name)
    await user.type(name, '크라이오')
    expect(row.queryByText(text)).toBeNull()
    expect(screen.queryByText('저장하지 않았어요.')).toBeNull()
    await user.click(saveButton())
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('AC-11404.3·AC-11413.3: 한 예약 메모가 두 줄에 있으면 처방 줄(도수 · 충격파)이 아니라 예약 줄 옆에 글이 보인다', async () => {
    const save = saver()
    const { user } = bit({ reservations: { manual: ['2'], eswt: ['2'] } }, { save })
    await user.click(screen.getByRole('radio', { name: '씨암에만' }))
    await user.click(saveButton())
    expect(save).not.toHaveBeenCalled()
    const text = '예약 메모 2번이 도수 · 충격파 줄에 함께 있어요. 한 줄에만 두세요.'
    expect(group('예약 도수').getByText(text)).toBeTruthy()
    expect(group('예약 충격파').getByText(text)).toBeTruthy()
    expect(group('도수').queryByText(text)).toBeNull()
    expect(group('충격파').queryByText(text)).toBeNull()
    expect(document.activeElement!.textContent).toBe(text)
  })

  it('AC-11413.3: 저장에 실패하면 그 번호의 글을 보이고 바뀜은 남아 다시 누를 수 있다', async () => {
    const save = saver().mockRejectedValueOnce(new ErpStorageError('E-ERP-SETTINGS-SAVE'))
    const { user } = bit({}, { save })
    await user.click(screen.getByRole('radio', { name: '씨암에만' }))
    await user.click(saveButton())
    expect(screen.getByRole('alert').textContent).toBe('ERP 코드 설정을 저장하지 못했어요 · 인터넷 연결을 확인하고 [저장]을 다시 눌러 주세요. · 오류 번호 E-ERP-SETTINGS-SAVE')
    expect(screen.getByText(DIRTY)).toBeTruthy()
    expect(screen.queryByRole('status')?.textContent ?? '').toBe('')
    await user.click(saveButton())
    expect(save).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(saveButton().disabled).toBe(true)
  })

  it('AC-11413.3: 저장하는 동안 또 누르면 한 번만 보내고, 그사이 바꾼 것은 저장하지 않은 바뀜으로 남는다', async () => {
    let done = () => {}
    const save = vi.fn((next: BitErpSettings) => new Promise<void>((resolve) => void (done = () => resolve(void next))))
    const { user } = bit({}, { save })
    await user.click(screen.getByRole('radio', { name: '씨암에만' }))
    await user.click(saveButton())
    expect(saveButton().getAttribute('aria-busy')).toBe('true')
    await user.click(saveButton())
    await user.click(screen.getByRole('radio', { name: 'SONO에만' }))
    await act(async () => done())
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]![0].overlap).toBe('carm')
    expect((screen.getByRole('radio', { name: 'SONO에만' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByText(DIRTY)).toBeTruthy()
    expect(saveButton().disabled).toBe(false)
  })

  it('AC-11413.3·AC-11413.5: 코드를 빼면 그 코드의 읽지 않을 처방 규칙도 저장에서 빠진다', async () => {
    const save = saver()
    const { user } = bit({ picks: { carm: ['CA101', 'CA102'] }, excludes: { carm: [{ code: 'CA101', with: ['CR101'], all: false }] } }, { save })
    await user.click(group('씨암').getByRole('button', { name: 'CA101 빼기' }))
    await user.click(saveButton())
    expect(save.mock.calls[0]![0]).toEqual({ ...emptyBitSettings(), picks: { carm: ['CA102'] } })
  })

  it('AC-11413.3: 바꾸지 않은 동안 저장된 값이 새로 오면 그 값을 보인다', () => {
    const props = { emr: 'bit' as const, firstTime: false, catalog: catalogOf(READY), onSave: saver(), onDirty: () => {} }
    const { rerender } = render(<SettingsPanel {...props} saved={emptyBitSettings()} />)
    rerender(<SettingsPanel {...props} saved={{ ...emptyBitSettings(), picks: { carm: ['CA101'] } }} />)
    expect(group('씨암').getByRole('button', { name: 'CA101 빼기' })).toBeTruthy()
    expect(saveButton().disabled).toBe(true)
  })

  it('AC-11413.3: 쪽지는 1.8초 뒤 사라진다', async () => {
    const { user } = bit()
    await user.click(screen.getByRole('radio', { name: '씨암에만' }))
    await user.click(saveButton())
    expect(screen.queryByRole('status')?.textContent ?? '').not.toBe('')
    await waitFor(() => expect(screen.queryByRole('status')?.textContent ?? '').toBe(''))
  })
})

describe('AC-11413.5 코드 줄 바로 밑에 늘 보이는 규칙', () => {
  it('AC-11413.5: 누르지 않아도 건수를 세는 17줄(주사 · 물리치료내원 빼고)에 읽지 않을 처방이, 씨암 · SONO에는 그 위에 매출 두 줄이 있다', () => {
    bit({ picks: { carm: ['CA101'] } })
    expect(screen.queryByRole('button', { name: /자세한 규칙/ })).toBeNull()
    const inside = (name: string) => group(name).queryAllByRole('group').map((row) => row.getAttribute('aria-label'))
    for (const key of GROUP_KEYS) {
      const name = GROUP_NAMES[key]
      const amounts = key === 'carm' || key === 'sono' ? [`${name} 매출로 셀 코드`, `${name} 매출 앞글자`] : []
      expect(inside(name), name).toEqual([...amounts, ...(EXCLUDE_KEYS.includes(key) ? [`${name} 읽지 않을 처방`] : [])])
    }
    expect(EXCLUDE_KEYS).toHaveLength(17)
    expect(screen.getByText(/^줄마다 '읽지 않을 처방'을 넣을 수 있어요\./)).toBeTruthy()
    expect(group('씨암').getByRole('button', { name: '씨암 규칙 넣기' })).toBeTruthy()
  })

  it('AC-11413.3·AC-11413.5: 찾기는 closing.findCodes 답으로 하고, 앞글자에 드는 1년 코드로 만든 규칙까지 저장된다', async () => {
    const find = vi.fn(async (text: string) => ({ codes: [{ code: 'LA358', name: '지어낸 시술' }].filter(({ code }) => code.startsWith(text)) }))
    const save = saver()
    const start = { picks: { carm: ['CA101'] }, amounts: { carm: { prefixes: ['CR'], codes: [] }, sono: { prefixes: [], codes: [] } } }
    const { user } = bit(start, { catalog: catalogOf(READY, { find }), save })
    const row = group('씨암 읽지 않을 처방')
    await user.click(row.getByRole('button', { name: '씨암 규칙 넣기' }))
    await user.selectOptions(row.getByRole('combobox', { name: '이 처방' }), 'CR101')
    await user.type(row.getByRole('searchbox'), 'LA')
    await user.click(await row.findByRole('button', { name: 'LA358 넣기' }))
    expect(find).toHaveBeenCalledWith('LA')
    await user.click(saveButton())
    expect(save.mock.calls[0]![0].excludes).toEqual({ carm: [{ code: 'CR101', with: ['LA358'], all: false }] })
  })

  it('AC-11413.2: 의사랑은 하루 합계 엑셀이라 같은 진료를 알 수 없어 읽지 않을 처방이 없다', () => {
    uis()
    expect(screen.queryByText(/읽지 않을 처방/)).toBeNull()
  })
})
