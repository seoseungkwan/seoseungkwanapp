'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { ErrorCard } from '@/components/common/ErrorCard'
import { ReadSpin } from '@/components/dashboard/live/ReadStatus'
import { ConfirmDialog } from '@/components/staff/roster/ConfirmDialog'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { uisCodes } from '@/lib/erp/uisDay'
import { chromeRuntime } from '@/lib/helperLink/connect'
import type { ErpList } from '@/types/erp'
import { BitListPanel } from './bit/BitListPanel'
import { useBitList } from './bit/useBitList'
import { FillDialog } from './fill/FillDialog'
import { HelperGate, type HelperLink } from './HelperGate'
import { INFO_LINE, InfoCard } from './list/parts'
import { SettingsPanel } from './settings/SettingsPanel'
import { useBitCatalog } from './settings/useBitCatalog'
import { UisListPanel } from './uis/UisListPanel'
import { useUisFiles } from './uis/useUisFiles'
import { useErpSettings, type ErpSettings } from './useErpSettings'

// ERP 마감 탭 /erp(specs/erp-tab REQ-11420, design.md 7절, 승인 시안 docs/mockups/erp-tab/index.html).
// 머리 · 안 메뉴 · 의원 프로그램 갈래 · 코드 설정 읽기를 쥐고 부품을 잇는다. 만든 목록 · 읽은 엑셀은 여기 훅에 있어 안 메뉴를 오가도 남는다.
// 도우미는 HelperGate가 연다: 비트 의원은 탭을 열 때, 의사랑 의원은 [ERP에 채우기]를 누를 때. 숫자는 서버에 저장하지 않는다.
// PC 화면만(폰 전용 모양 없음), 넓은 화면은 일정 탭처럼 data-wide-page

type View = 'list' | 'settings'
const VIEWS: readonly { view: View; name: string }[] = [
  { view: 'list', name: '입력 목록' },
  { view: 'settings', name: '코드 설정' },
]
const SOURCE = {
  bit: { chip: '비트', text: '숫자는 이 PC의 도우미가 비트에서 세요. 환자 이름 · 차트번호는 이 PC 밖으로 나가지 않아요.' },
  uisarang: { chip: '의사랑', text: '넣은 의사랑 통계 엑셀을 이 PC 브라우저 안에서 읽어요. 엑셀은 서버로 보내지 않아요.' },
} as const

export function ErpScreen() {
  const clinic = useClinicProfile()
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
      // 청구 확장이 깔린 크롬 = 비트 PC. 거기서만 크롬이 이 PC와 잇기를 물어도 된다
      return <HelperGate allowPrompt={chromeRuntime() !== undefined}>{(link) => <BitErp link={link} hospital={clinic.name} />}</HelperGate>
    case 'uisarang':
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
  const menu = useMenu()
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

function UisErp({ hospital }: { hospital: string }) {
  const settings = useErpSettings()
  const menu = useMenu()
  const files = useUisFiles()
  const codes = useMemo(() => uisCodes(files.reads), [files.reads])
  const [filling, setFilling] = useState<ErpList | null>(null)

  return (
    <Page emr="uisarang" menu={menu}>
      <SettingsTrouble settings={settings} />
      {menu.view === 'list' ? (
        <UisListPanel files={files} settings={settings.uis} firstTime={settings.uisFirst} onOpenSettings={() => menu.go('settings')} onFill={setFilling} />
      ) : (
        settings.uis !== null && <SettingsPanel emr="uisarang" saved={settings.uis} firstTime={settings.uisFirst} catalog={codes} onSave={settings.saveUis} onDirty={menu.setDirty} />
      )}
      {filling !== null && (
        <HelperGate allowPrompt>
          {({ gate, helloError, call, retry }) => <FillDialog list={filling} hospital={hospital} gate={gate} helloError={helloError} call={call} onRetry={retry} onClose={() => setFilling(null)} />}
        </HelperGate>
      )}
    </Page>
  )
}

/** 코드 설정을 읽는 중 · 못 읽음(AC-11420.3). 못 읽으면 목록도 저장도 막힌다 */
function SettingsTrouble({ settings }: { settings: ErpSettings }) {
  if (settings.code !== null) return <Failed card={<ErrorCard code={settings.code} />} label="다시 시도" onRetry={settings.reload} />
  return settings.state === 'loading' ? <Loading /> : null
}

// ── 안 메뉴 ───────────────────────────────────────────

type Menu = { view: View; go(view: View): void; setDirty(dirty: boolean): void; dialog: ReactNode }

/** 지금 안 메뉴와, 저장하지 않은 바뀜이 있을 때 한 번 묻기(AC-11413.4) */
function useMenu(): Menu {
  const [view, setView] = useState<View>('list')
  const [dirty, setDirty] = useState(false)
  const [asking, setAsking] = useState(false)
  const go = (next: View) => {
    if (next === view) return
    if (dirty) setAsking(true)
    else setView(next)
  }
  const discard = () => {
    setAsking(false)
    setDirty(false)
    setView('list')
  }
  const dialog = asking ? (
    <ConfirmDialog
      title="저장하지 않은 바뀜을 버릴까요?"
      body="코드 설정에서 바꾼 것을 아직 저장하지 않았어요. [버리기]를 누르면 마지막에 저장한 설정으로 돌아가요."
      confirmLabel="버리기"
      busy={false}
      onConfirm={discard}
      onCancel={() => setAsking(false)}
    />
  ) : null
  return { view, go, setDirty, dialog }
}

// ── 틀 ────────────────────────────────────────────────

// 안 메뉴(시안 .segg): 30px · 좌우 12px · small, 켜진 칸 accent-soft · accent-strong 600
const SEG = 'h-7.5 cursor-pointer border-l border-line-strong px-3 text-small first:border-l-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const SEG_ON = `${SEG} bg-accent-soft font-semibold text-accent-strong`
const SEG_OFF = `${SEG} font-medium text-ink-2 hover:bg-canvas`

/** 머리(제목 · 설명 · 안 메뉴 · 숫자가 어디서 오나) + 몸. emr · menu는 쓸 수 있는 의원일 때만 */
function Page({ emr, menu, children }: { emr?: keyof typeof SOURCE; menu?: Menu; children: ReactNode }) {
  return (
    <div data-wide-page="" className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <PageHeadline>ERP 마감</PageHeadline>
          <p className="mt-0.5 text-body text-ink-2">ERP 마감일지에 넣을 숫자를 날짜별 표로 만들어요. 한 번에 ERP에 채우거나, 숫자 칸을 눌러 복사해요.</p>
        </div>
        {menu !== undefined && (
          <nav aria-label="ERP 마감 안 메뉴" className="inline-flex shrink-0 overflow-clip rounded-control border border-line-strong bg-surface">
            {VIEWS.map(({ view, name }) => (
              <button key={view} type="button" aria-current={menu.view === view ? 'page' : undefined} onClick={() => menu.go(view)} className={menu.view === view ? SEG_ON : SEG_OFF}>
                {name}
              </button>
            ))}
          </nav>
        )}
      </div>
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
