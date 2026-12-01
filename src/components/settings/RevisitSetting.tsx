'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { RevisitSync } from '@/components/revisit/settings/RevisitSync'
import { RevisitTags } from '@/components/revisit/settings/tags/RevisitTags'
import { useReadOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { loadRevisitSettings, saveRevisitEnabled } from '@/lib/storage/revisitSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'

// 설정 탭 '리비짓' 칸 (specs/patients-excel REQ-9603 AC-9603.3·AC-9603.4 + specs/revisit-sync REQ-9701 AC-9701.1~9701.3, revisit-sync design.md 3-8 · 9절,
// 시안 docs/mockups/revisit-sync ?s=off · ?s=on). 제목 '리비짓' · 설명 끝 문장은 revisit-sync가 patients-excel AC-9603.3 글을 바꾼 것이다.
// 의원 하나에 한 줄인 revisit_settings의 enabled(리비짓 사용)만 읽고 쓴다(revisitSettings.ts, RLS). 처음 넣는 값(defaults)은 건드리지 않는다.
// 읽기는 효과에서만 한다. 줄이 없으면 꺼짐이고, 읽기 실패는 꺼짐으로 바꾸지 않고 E-PATIENTS-SETTINGS-READ 카드 + [다시 불러오기]다.
// 상자를 바꾸면 바로 저장한다: 저장하는 동안 상자는 aria-disabled(초점은 그대로), 되면 '저장했어요', 못 하면 앞 값으로 되돌리고 E-PATIENTS-SETTINGS-SAVE 카드.
// 읽은 뒤 꺼짐이면 설명 아래 흐린 상자(RevisitOffBox, AC-9701.2), 켜짐이면 그 자리에 '리비짓 넣기'(RevisitSync, 꼬리표 자리는 RevisitTags, AC-9701.3)다.
// 꼬리표 자리에는 받은 ctx를 그대로 넘긴다 — onEditorClose(편집기가 닫히면 미리 세기 통로를 닫음, AC-9702.3) 포함, counts가 null이면 빈 표.
// 상자를 누르면 저장을 기다리지 않고 바로 바뀌고, 저장이 실패해 되돌아가면 함께 되돌아간다. 읽는 중 · 읽기 실패면 둘 다 없다.
// 보는 중(admin-view AC-8011.3, 관리자가 다른 의원을 읽기만)에는 상자가 막혀(disabled) 값만 보이고, 같은 보기 값(useReadOnly)으로 '리비짓 넣기' · 꼬리표도 읽기만이다

type Load = 'loading' | 'failed' | 'ready'

const DESCRIPTION = '켜면 환자 탭 F/U 명단 · 정기 주사 문자 명단에 [리비짓 캘린더용 엑셀]이 생겨요. 이 병원 모든 PC가 같이 써요. 켜면 아래 ‘리비짓 넣기’도 열려요.'
const OFF_LEAD = '켜면 아래에 ‘리비짓 넣기’도 생겨요'
const OFF_LINES = [
  '1. 처음 한 번 — 지난 1년 동안 온 분을 리비짓 환자 목록에 넣어요(500명씩 나눠서, 20분쯤).',
  '2. 날마다 — 그날 온 분과 꼬리표가 바뀐 분만 넣어요. 비트 PC에서 웹앱이 열려 있으면 저절로 해요.',
  '3. 꼬리표 — F/U · 정기주사 · 장기미방문 꼬리표를 붙여요. 리비짓에서 꼬리표로 카톡 보낼 분을 고를 수 있어요.',
  '준비물 — 리비짓 원장 계정에서 만든 열쇠(Client ID · Client Secret)와, 그 열쇠에 이 의원 인터넷 주소(IP)를 등록하는 일.',
] as const
/** 마지막 끝난 넣기가 없어 붙은 분 수가 아직 없을 때 꼬리표 화면에 주는 빈 표(줄마다 '—', design.md 9절) */
const NO_COUNTS: Readonly<Record<string, number>> = {}

/** '리비짓 사용' 꺼짐 안내 — 흐린 상자 다섯 줄(AC-9701.2, 시안 ?s=off .mutebox) */
function RevisitOffBox() {
  return (
    <div className="grid gap-1 rounded-control bg-canvas px-4 py-3.5 text-small text-ink-2">
      <p>
        <b className="font-semibold text-ink">{OFF_LEAD}</b>
      </p>
      {OFF_LINES.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  )
}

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
        리비짓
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
      {load === 'ready' &&
        (enabled ? <RevisitSync tags={(ctx) => <RevisitTags {...ctx} counts={ctx.counts ?? NO_COUNTS} />} /> : <RevisitOffBox />)}
    </section>
  )
}
