'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { useDemo } from '@/components/demo/useDemo'
import { useHandheld } from '@/components/shell/handheld'
import { ConfirmDialog } from '@/components/staff/roster/ConfirmDialog'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { HelperChip } from '@/components/uispull/HelperChip'
import { HelperDialog } from '@/components/uispull/HelperDialog'
import { useUisLink, type UisLink } from '@/components/uispull/UisDoorContext'
import { uisCodes } from '@/lib/erp/uisDay'
import { chromeRuntime } from '@/lib/helperLink/connect'
import type { ErpList } from '@/types/erp'
import { BitListPanel } from './bit/BitListPanel'
import { useBitList } from './bit/useBitList'
import { FillDialog } from './fill/FillDialog'
import { HelperGate, type HelperLink } from './HelperGate'
import { INFO_LINE, InfoCard } from './list/parts'
import { PhoneErp } from './phone/PhoneErp'
import { SettingsPanel } from './settings/SettingsPanel'
import { useBitCatalog } from './settings/useBitCatalog'
import { UisFill } from './uis/UisFill'
import { UisListPanel } from './uis/UisListPanel'
import { useUisCodes } from './uis/useUisCodes'
import { useUisFiles } from './uis/useUisFiles'
import { useUisFill } from './uis/useUisFill'
import { useErpSettings, type ErpSettings } from './useErpSettings'

// ERP 마감 탭 /erp(specs/erp-tab REQ-11420, design.md 7절, 승인 시안 docs/mockups/erp-tab/index.html).
// 머리 · 안 메뉴 · 의원 프로그램 갈래 · 코드 설정 읽기를 쥐고 부품을 잇는다. 만든 목록 · 읽은 엑셀은 여기 훅에 있어 안 메뉴를 오가도 남는다.
// 비트 도우미는 HelperGate가 연다: 비트 의원은 탭을 열 때, 의사랑 의원은 [엑셀 직접 넣기]의 [ERP에 채우기]를 누를 때. 숫자는 서버에 저장하지 않는다.
// 의사랑 의원은 [마감하기](의사랑 도우미가 받고 · 세고 · 채움, spec uis-helper REQ-18114)가 먼저 열린다. 의사랑 도우미 통로는 앱 틀이 준다(useUisLink)
// 비트 · 의사랑 의원을 폰 · 태블릿에서 열면 폰 화면(phone/PhoneErp). 체험판은 PC 화면을 쓴다

type View = 'fill' | 'list' | 'settings'
type Views = readonly { view: View; name: string }[]
const BIT_VIEWS: Views = [
  { view: 'list', name: '입력 목록' },
  { view: 'settings', name: '코드 설정' },
]
const UIS_VIEWS: Views = [
  { view: 'fill', name: '마감하기' },
  { view: 'settings', name: '코드 설정' },
  { view: 'list', name: '엑셀 직접 넣기' },
]
const SOURCE = {
  bit: { chip: '비트', text: '숫자는 이 PC의 도우미가 비트에서 세요. 환자 이름 · 차트번호는 이 PC 밖으로 나가지 않아요.' },
  uisarang: { chip: '의사랑', text: '넣은 의사랑 통계 엑셀을 이 PC 브라우저 안에서 읽어요. 엑셀은 서버로 보내지 않아요.' },
} as const

export function ErpScreen() {
  const clinic = useClinicProfile()
  const handheld = useHandheld()
  const demo = useDemo()
  // 의원 프로그램을 모르면 어느 쪽 화면도 열지 않는다(못 읽은 값은 '비트'로 보인다)
  if (clinic.state === 'loading') {
    return (
      <Page>
        <Loading />
      </Page>
    )
  }
  if (clinic.state === 'failed') {
    return (
      <Page>
        <Failed card={<ErrorCard code="E-CLINIC-READ-FAILED" />} label="다시 불러오기" onRetry={clinic.reload} />
      </Page>
    )
  }
  switch (clinic.profile.emr) {
    case 'bit':
      // 폰 · 태블릿에는 도우미가 없다: 짝지은 비트 PC에 시킨다(specs/phone-erp AC-19401.1). 체험판에는 폰 짝이 없다
      if (handheld && !demo) return <PhoneErp />
      // 청구 확장이 깔린 크롬 = 비트 PC. 거기서만 크롬이 이 PC와 잇기를 물어도 된다
      return <HelperGate allowPrompt={chromeRuntime() !== undefined}>{(link) => <BitErp link={link} hospital={clinic.name} />}</HelperGate>
    case 'uisarang':
      if (handheld && !demo) return <PhoneErp emr="uisarang" />
      return <UisErp hospital={clinic.name} />
    default:
      return (
        <Page>
          <InfoCard icon="info" title="지금은 비트와 의사랑만 돼요">
            <p className={INFO_LINE}>비트나 의사랑을 쓰고 있다면 설정 → 병원 정보에서 쓰는 EMR을 바꿔 주세요.</p>
          </InfoCard>
        </Page>
      )
  }
}

// ── 비트 · 의사랑 ─────────────────────────────────────

function BitErp({ link, hospital }: { link: HelperLink; hospital: string }) {
  const { gate, helloError, call, retry } = link
  const settings = useErpSettings()
  const menu = useMenu(BIT_VIEWS)
  const bit = useBitList({ call, ready: gate === 'ready', settings: settings.bit })
  const catalog = useBitCatalog({ call, gate, open: menu.view === 'settings' })
  const [filling, setFilling] = useState<ErpList | null>(null)

  return (
    <Page emr="bit" menu={menu}>
      <SettingsTrouble settings={settings} />
      {menu.view === 'list' ? (
        <BitListPanel bit={bit} gate={gate} gateCode={helloError} onRecheck={retry} firstTime={settings.bitFirst} onOpenSettings={() => menu.go('settings')} onFill={setFilling} />
      ) : (
        settings.bit !== null && <SettingsPanel emr="bit" saved={settings.bit} firstTime={settings.bitFirst} catalog={catalog} onSave={settings.saveBit} onDirty={menu.setDirty} />
      )}
      {filling !== null && <FillDialog list={filling} hospital={hospital} gate={gate} helloError={helloError} call={call} onRetry={retry} onClose={() => setFilling(null)} />}
    </Page>
  )
}

/** 도우미가 있는데 지금 이어져 있지 않은 때(코드 설정 안내 첫 마디) */
const NOT_NOW: Partial<Record<UisLink['state'], string>> = {
  busy: '다른 창이 의사랑 도우미를 쓰는 중이라',
  disconnected: '의사랑 도우미와 잠시 끊겨 있어서',
  'old-helper': '의사랑 도우미가 새 판으로 바뀌는 중이라',
  'other-clinic': '이 PC의 의사랑 도우미는 다른 의원 것이라',
}

function UisErp({ hospital }: { hospital: string }) {
  const settings = useErpSettings()
  const mine = useUisCodes(settings)
  const link = useUisLink()
  const fill = useUisFill()
  const menu = useMenu(UIS_VIEWS)
  const files = useUisFiles()
  const codes = useMemo(() => uisCodes(files.reads), [files.reads])
  const [filling, setFilling] = useState<ErpList | null>(null)
  const [helper, setHelper] = useState(false)

  return (
    <Page emr={menu.view === 'list' ? 'uisarang' : undefined} menu={menu} headline={fill.headline} chip={<HelperChip link={link} onOpen={() => setHelper(true)} />}>
      {menu.view === 'fill' && <UisFill fill={fill} />}
      {menu.view !== 'fill' && (
        <>
          <SettingsTrouble settings={settings} />
          {settings.code === null && mine.code !== null && <Failed card={<ErrorCard code={mine.code} />} label="다시 시도" onRetry={mine.reload} />}
          {settings.state === 'ready' && mine.loading && <Loading />}
        </>
      )}
      {menu.view === 'list' && <UisListPanel files={files} settings={mine.uis} firstTime={mine.first} onOpenSettings={() => menu.go('settings')} onFill={setFilling} />}
      {menu.view === 'settings' && mine.uis !== null && (
        <>
          {mine.where === 'web' && (
            <p className={ds.insight}>{`${NOT_NOW[link.state] ?? '이 PC에는 의사랑 도우미가 없어서'}, 여기서 바꾼 코드는 [엑셀 직접 넣기]에만 쓰여요. [마감하기]에 쓰는 코드는 의사랑 PC에서 바꿔 주세요.`}</p>
          )}
          <SettingsPanel emr="uisarang" saved={mine.uis} firstTime={mine.first} catalog={codes} onSave={mine.save} onDirty={menu.setDirty} />
        </>
      )}
      {filling !== null && (
        <HelperGate allowPrompt>
          {({ gate, helloError, call, retry }) => <FillDialog list={filling} hospital={hospital} gate={gate} helloError={helloError} call={call} onRetry={retry} onClose={() => setFilling(null)} />}
        </HelperGate>
      )}
      {helper && <HelperDialog linked={link.state === 'ready'} onConnect={link.connect} onClose={() => setHelper(false)} />}
    </Page>
  )
}

/** 코드 설정을 읽는 중 · 못 읽음(AC-11420.3). 못 읽으면 목록도 저장도 막힌다 */
function SettingsTrouble({ settings }: { settings: ErpSettings }) {
  if (settings.code !== null) return <Failed card={<ErrorCard code={settings.code} />} label="다시 시도" onRetry={settings.reload} />
  return settings.state === 'loading' ? <Loading /> : null
}

// ── 안 메뉴 ───────────────────────────────────────────

type Menu = { views: Views; view: View; go(view: View): void; setDirty(dirty: boolean): void; dialog: ReactNode }

/** 지금 안 메뉴와, 저장하지 않은 바뀜이 있을 때 한 번 묻기(AC-11413.4) */
function useMenu(views: Views): Menu {
  // 첫 칸이 먼저 열린다
  const [view, setView] = useState<View>(views[0]!.view)
  const [dirty, setDirty] = useState(false)
  /** 버릴지 묻는 동안, 가려던 칸 */
  const [asking, setAsking] = useState<View | null>(null)
  const go = (next: View) => {
    if (next === view) return
    if (dirty) setAsking(next)
    else setView(next)
  }
  const discard = () => {
    setAsking(null)
    setDirty(false)
    if (asking !== null) setView(asking)
  }
  const dialog = asking !== null ? (
    <ConfirmDialog
      title="저장하지 않은 바뀜을 버릴까요?"
      body="코드 설정에서 바꾼 것을 아직 저장하지 않았어요. [버리기]를 누르면 마지막에 저장한 설정으로 돌아가요."
      confirmLabel="버리기"
      busy={false}
      onConfirm={discard}
      onCancel={() => setAsking(null)}
    />
  ) : null
  return { views, view, go, setDirty, dialog }
}

// ── 틀 ────────────────────────────────────────────────

// 안 메뉴 = 시안 B 작은 탭(ui-mockb AC-17208.1, ds.tabs.pill). 고른 것은 알약 글자색 · 올림 바탕을 빼고 켜짐 색만
const SEG_OFF = `${ds.tabs.pill.item} shrink-0 whitespace-nowrap`
const SEG_ON = `${SEG_OFF.replace(' text-ink-2', '').replace(' hover:bg-field', '')} ${ds.tabs.pill.on}`

type PageProps = { emr?: keyof typeof SOURCE; menu?: Menu; headline?: string; chip?: ReactNode; children: ReactNode }

/** 머리(제목 · 설명 · 안 메뉴 · 숫자가 어디서 오나) + 몸. emr · menu는 쓸 수 있는 의원일 때만. headline · chip은 의사랑 머리(승인 시안 uis-pull erp) */
function Page({ emr, menu, headline, chip, children }: PageProps) {
  return (
    <div data-wide-page="" className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div>
        <PageHeadline eyebrow={headline === undefined ? undefined : 'ERP 마감'} size="hero" className="mb-0" aside={chip}>
          {headline ?? 'ERP 마감'}
        </PageHeadline>
        {headline === undefined && <p className="mt-0.5 text-body text-ink-2">ERP 마감일지에 넣을 숫자를 날짜별 표로 만들어요. 한 번에 ERP에 채우거나, 숫자 칸을 눌러 복사해요.</p>}
      </div>
      {menu !== undefined && (
        <nav aria-label="ERP 마감 안 메뉴" className={ds.tabs.pill.row}>
          {menu.views.map(({ view, name }) => (
            <button key={view} type="button" aria-current={menu.view === view ? 'page' : undefined} onClick={() => menu.go(view)} className={menu.view === view ? SEG_ON : SEG_OFF}>
              {name}
            </button>
          ))}
        </nav>
      )}
      {emr !== undefined && (
        <div className="flex flex-wrap items-center gap-2 text-small text-muted">
          <span className={ds.chip.neutral}>{SOURCE[emr].chip}</span>
          <p>{SOURCE[emr].text}</p>
        </div>
      )}
      {children}
      {menu?.dialog}
    </div>
  )
}

function Loading() {
  return (
    <p role="status" className="flex items-center gap-2 text-body text-ink-2">
      <ReadSpin />
      설정을 불러오는 중이에요
    </p>
  )
}

function Failed({ card, label, onRetry }: { card: ReactNode; label: string; onRetry(): void }) {
  return (
    <div className="grid justify-items-start gap-3">
      {card}
      <button type="button" className={ds.button.secondary} onClick={onRetry}>
        {label}
      </button>
    </div>
  )
}
