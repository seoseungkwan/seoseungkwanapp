'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useReadOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { loadRevisitSettings, saveRevisitEnabled } from '@/lib/storage/revisitSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'

// 설정 탭 '리비짓 캘린더' 칸 (specs/patients-excel REQ-9603 AC-9603.3·AC-9603.4, design.md 3-5·8절,
// 시안 docs/mockups/revisit-sync ?s=off의 위쪽 '리비짓 사용' 줄만 — 아래 '리비짓 넣기'는 뒤 명세 revisit-sync 몫).
// 의원 하나에 한 줄인 revisit_settings의 enabled(리비짓 사용)만 읽고 쓴다(revisitSettings.ts, RLS). 처음 넣는 값(defaults)은 건드리지 않는다.
// 읽기는 효과에서만 한다. 줄이 없으면 꺼짐이고, 읽기 실패는 꺼짐으로 바꾸지 않고 E-PATIENTS-SETTINGS-READ 카드 + [다시 불러오기]다.
// 상자를 바꾸면 바로 저장한다: 저장하는 동안 상자는 aria-disabled(초점은 그대로), 되면 '저장했어요', 못 하면 앞 값으로 되돌리고 E-PATIENTS-SETTINGS-SAVE 카드.
// 보는 중(admin-view AC-8011.3, 관리자가 다른 의원을 읽기만)에는 상자가 막혀(disabled) 값만 보인다

type Load = 'loading' | 'failed' | 'ready'

const DESCRIPTION = '켜면 환자 탭 F/U 명단 · 정기 주사 문자 명단에 [리비짓 캘린더용 엑셀]이 생겨요. 이 병원 모든 PC가 같이 써요.'

export function RevisitSetting() {
  const readOnly = useReadOnly()
  const [load, setLoad] = useState<Load>('loading')
  const [enabled, setEnabled] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  // 같은 틀 안에서 두 번 눌러도 저장은 한 번(상태는 다음 그리기에야 바뀐다)
  const busy = useRef(false)

  const read = useCallback(async () => {
    setLoad('loading')
    try {
      const row = await loadRevisitSettings(supabaseBrowser())
      setEnabled(row.enabled)
      setSaved(false)
      setSaveFailed(false)
      setLoad('ready')
    } catch {
      setLoad('failed')
    }
  }, [])

  useEffect(() => {
    void read()
  }, [read])

  async function change(next: boolean) {
    if (readOnly || busy.current) return
    busy.current = true
    const before = enabled
    setEnabled(next)
    setSaving(true)
    setSaved(false)
    setSaveFailed(false)
    try {
      await saveRevisitEnabled(supabaseBrowser(), next)
      setSaved(true)
    } catch {
      setEnabled(before)
      setSaveFailed(true)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby="revisit-setting-title" className={`${ds.panel} flex flex-col gap-3 p-5`}>
      <h2 id="revisit-setting-title" className={ds.panelTitle}>
        리비짓 캘린더
      </h2>
      {load === 'ready' && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className={`inline-flex items-center gap-2 text-small text-ink ${readOnly || saving ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
            <span className={ds.checkboxWrap}>
              <input
                type="checkbox"
                className={ds.checkbox}
                checked={enabled}
                disabled={readOnly}
                aria-disabled={saving || undefined}
                onChange={(event) => void change(event.target.checked)}
              />
              <Icon name="check" className={ds.checkboxMark} />
            </span>
            리비짓 사용
          </label>
          <span role="status" className="text-small font-medium text-positive">
            {saved ? '저장했어요' : ''}
          </span>
        </div>
      )}
      <p className="text-small text-ink-2">{DESCRIPTION}</p>
      {load === 'failed' && (
        <div className="flex flex-col items-start gap-2">
          <ErrorCard code="E-PATIENTS-SETTINGS-READ" />
          <button type="button" className={ds.button.secondarySmall} onClick={() => void read()}>
            다시 불러오기
          </button>
        </div>
      )}
      {load === 'ready' && saveFailed && <ErrorCard code="E-PATIENTS-SETTINGS-SAVE" />}
    </section>
  )
}
