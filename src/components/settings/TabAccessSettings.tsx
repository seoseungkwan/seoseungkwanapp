'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { DEMO_TAB_MENU, hiddenDemoTabs } from '@/components/shell/demoTabs'
import { TAB_ACCESS_MENU, accessPath, adminOnlyTabs, type MenuItem, type MenuPath } from '@/components/shell/menu'
import { useReadOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { readDemoTabs, readTabAccess, readTabOwner, saveDemoTabs, saveTabAccess } from '@/lib/storage/tabAccess'

// 설정 맨 아래 '관리자만 보는 탭' 칸 (multi-admin REQ-7707 AC-7707.2~5, design.md '설정 칸'·기본값 24·25, 시안 docs/mockups/multi-admin/settings.html, ADR-042).
// 주 관리자(admins 내 줄의 is_owner)에게만 보인다. 확인이 거짓이거나 실패하면 칸도 오류 카드도 그리지 않는다(새로 고치면 된다).
// 칸은 확인·목록 읽기가 둘 다 끝난 뒤 나타난다(읽는 중 글 없음). 체크 = '관리자만'(줄 없는 탭도 체크 — 새로 생긴 탭은 처음엔 관리자만).
// 저장·알림·실패는 상병 연결표(DxLinks)와 같은 방식이고 번호는 설정 칸 공통 E-SETTINGS-FAILED다. 저장은 목록(TAB_ACCESS_MENU 16개)을 한꺼번에 함수 한 번으로 보낸다.
// 카톡알림은 환자 탭 안에 있어 줄이 없고, 저장할 때 환자와 같은 값으로 보낸다(accessPath, kakao-alimtalk AC-11301.1).
// 그 아래 '체험판에 보이는 탭' 칸(demo REQ-14009 AC-14009.3 · AC-14009.4, 시안 docs/mockups/demo-tabs)도 같은 부품 TabChecks를 쓴다. 다른 것은 글 · 목록 · 읽기 · 저장뿐이고 체크 = '체험판에 보임'이다.
// 틀·머리는 병원 정보 칸, 목록 틀은 병원 정보 '진료시간' 목록과 같은 클래스다. 몸 안 새 요소에는 폰 전용 모양(max-md 접두사)을 두지 않는다 — 칸 틀의 p-4 하나는 모든 설정 칸이 같이 쓰는 값이다

type Load = 'checking' | 'none' | 'failed' | 'ready'

/** 칸 하나: 글 · 줄 목록 · 켜진 탭 읽기 · 저장 */
type TabChecksProps = {
  title: string
  intro: string
  items: readonly MenuItem[]
  read: () => Promise<readonly MenuPath[]>
  write: (checked: ReadonlySet<MenuPath>) => Promise<void>
}

const ACCESS: TabChecksProps = {
  title: '관리자만 보는 탭',
  intro:
    '켜 둔 탭은 관리자 계정에만 보여요. 다른 원장 계정과 데스크 계정에서는 메뉴에서 사라지고, 주소로 들어와도 대시보드로 돌아가요. 새로 생긴 탭은 처음에 켜져 있어요.',
  items: TAB_ACCESS_MENU.filter((item) => accessPath(item.path) === item.path),
  read: async () => adminOnlyTabs(await readTabAccess()),
  write: (checked) => {
    const paths = TAB_ACCESS_MENU.map((item) => item.path)
    return saveTabAccess(
      paths.filter((path) => checked.has(accessPath(path))),
      paths.filter((path) => !checked.has(accessPath(path))),
    )
  },
}

const DEMO_PATHS = DEMO_TAB_MENU.map((item) => item.path)
const DEMO: TabChecksProps = {
  title: '체험판에 보이는 탭',
  intro:
    '켜 둔 탭만 로그인 화면의 [로그인 없이 체험해 보기]에 보여요. 꺼 둔 탭은 메뉴에서 사라지고, 주소로 들어와도 대시보드로 돌아가요. 대시보드는 늘 보여요. 새로 생긴 탭은 처음에 꺼져 있어요.',
  items: DEMO_TAB_MENU,
  read: async () => {
    const hidden = hiddenDemoTabs(await readDemoTabs())
    return DEMO_PATHS.filter((path) => !hidden.includes(path))
  },
  write: (checked) =>
    saveDemoTabs(
      DEMO_PATHS.filter((path) => checked.has(path)),
      DEMO_PATHS.filter((path) => !checked.has(path)),
    ),
}

// 보는 중(admin-view AC-8011.3, 관리자가 다른 의원을 읽기만)에는 칸 전체를 그리지 않고 주 관리자 확인·목록 읽기도 하지 않는다(공용 표라 보는 의원과 상관없다)
export function TabAccessSettings() {
  if (useReadOnly()) return null
  return <TabChecks {...ACCESS} />
}

export function DemoTabsSettings() {
  if (useReadOnly()) return null
  return <TabChecks {...DEMO} />
}

function TabChecks({ title, intro, items, read, write }: TabChecksProps) {
  const titleId = useId()
  const [load, setLoad] = useState<Load>('checking')
  const [checked, setChecked] = useState<ReadonlySet<MenuPath>>(new Set())
  const [reloading, setReloading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [savedNote, setSavedNote] = useState(false)
  // 화면을 떠난 뒤 온 답은 버린다
  const live = useRef(true)
  const busy = useRef(false)

  const readList = useCallback(async () => {
    try {
      const on = await read()
      if (!live.current) return
      setChecked(new Set(on))
      setLoad('ready')
    } catch {
      if (live.current) setLoad('failed')
    }
  }, [read])

  useEffect(() => {
    live.current = true
    void (async () => {
      let owner = false
      try {
        owner = await readTabOwner()
      } catch {
        owner = false
      }
      if (!live.current) return
      if (!owner) {
        setLoad('none')
        return
      }
      await readList()
    })()
    return () => {
      live.current = false
    }
  }, [readList])

  if (load === 'checking' || load === 'none') return null

  async function reload() {
    if (reloading) return
    setReloading(true)
    await readList()
    if (live.current) setReloading(false)
  }

  function toggle(path: MenuPath, on: boolean) {
    setSavedNote(false)
    setChecked((now) => {
      const next = new Set(now)
      if (on) next.add(path)
      else next.delete(path)
      return next
    })
  }

  async function save() {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    try {
      await write(checked)
      if (!live.current) return
      setSaveFailed(false)
      setSavedNote(true)
    } catch {
      if (!live.current) return
      setSaveFailed(true)
      setSavedNote(false)
    } finally {
      busy.current = false
      if (live.current) setSaving(false)
    }
  }

  return (
    <section aria-labelledby={titleId} className={`${ds.panel} flex flex-col gap-4 p-5 max-md:p-4`}>
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className={ds.panelTitle}>
          {title}
        </h2>
        <p className="text-small text-ink-2">{intro}</p>
      </div>
      {load === 'failed' && (
        <div className="flex flex-col items-start gap-2">
          <ErrorCard code="E-SETTINGS-FAILED" />
          <button type="button" className={ds.button.secondarySmall} aria-busy={reloading || undefined} onClick={() => void reload()}>
            다시 불러오기
          </button>
        </div>
      )}
      {load === 'ready' && (
        <>
          <ul aria-labelledby={titleId} className="flex max-w-90 list-none flex-col rounded-control border border-line">
            {items.map((item) => (
              <li key={item.path} className="border-b border-line last:border-b-0">
                <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-body text-ink hover:bg-canvas">
                  <span className={ds.checkboxWrap}>
                    <input
                      type="checkbox"
                      className={ds.checkbox}
                      checked={checked.has(item.path)}
                      onChange={(event) => toggle(item.path, event.target.checked)}
                    />
                    <Icon name="check" className={ds.checkboxMark} />
                  </span>
                  {item.label}
                </label>
              </li>
            ))}
          </ul>
          {saveFailed && <ErrorCard code="E-SETTINGS-FAILED" />}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={ds.button.primary} aria-busy={saving || undefined} onClick={() => void save()}>
              {saveFailed ? '다시 저장' : '저장'}
            </button>
            {savedNote && (
              <span role="status" className="text-small text-ink-2">
                저장했어요.
              </span>
            )}
          </div>
        </>
      )}
    </section>
  )
}
