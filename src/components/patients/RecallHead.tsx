'use client'

import { useCallback, useRef, useState, type ReactNode, type Ref } from 'react'
import { Icon } from '@/components/common/Icon'
import type { BitCatalogCall } from '@/components/erp/settings/useBitCatalog'
import { ds } from '@/components/ui/classes'
import type { HelperGate } from '@/types/erp'
import type { InjectionsPlan } from '@/types/patients'
import { InjectionPanel, type InjectionPanelHandle } from './InjectionPanel'
import type { ListSource } from './useBitList'
import type { InjectionSettingsHook } from './useInjectionSettings'

// 정기 주사 문자 명단의 머리(spec plan-count REQ-14908 · 14909, 승인 시안 docs/mockups/plan-count ?s=inj): 제목 · 설명 · 요약 자리 · [정기 주사 정하기]와 그 칸.
// 명단을 읽는 중 · 못 읽음 · 다 읽음 어디서나 같은 자리에 하나만 그린다: 저장하면 명단을 다시 읽는데, 그때마다 머리를 새로 만들면 칸이 닫히고 고치던 것을 잃는다.
// 그래서 요약(몇 명)은 명단 도구가 summaryRef 자리에 그려 넣는다(createPortal)

/** 켠 정기 주사 이름. 읽는 중이거나 못 읽었으면 없다 */
export const shotLabels = (plan: InjectionsPlan | null): string[] => (plan?.ok ? plan.items.filter((item) => item.enabled).map((item) => item.label) : [])

/** 정기 주사 문자 명단의 설명(AC-14909.1) */
export function recallDesc(labels: readonly string[]): string {
  const names = labels.join(' · ')
  const like = names ? `${names}${names.endsWith('주사') ? '' : ' 주사'}처럼 ` : ''
  return `${like}때마다 맞는 주사의 다음 날짜가 다가온 분이에요.`
}

export function RecallHead({
  source = 'bit',
  head,
  summaryRef,
  settings,
  call,
  gate,
}: {
  source?: ListSource
  /** 도구 머리. 오른쪽에 놓을 것을 받는다 */
  head(right: ReactNode): ReactNode
  /** 명단 도구가 요약을 그려 넣을 자리 */
  summaryRef: Ref<HTMLDivElement>
  settings: InjectionSettingsHook
  call: BitCatalogCall
  gate: HelperGate
}) {
  const [open, setOpen] = useState(false)
  const panel = useRef<InjectionPanelHandle>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => {
    setOpen(false)
    button.current?.focus()
  }, [])
  return (
    <>
      {head(
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div ref={summaryRef} />
          <button ref={button} type="button" aria-expanded={open} className={ds.button.secondarySmall} onClick={() => (open ? panel.current?.close() : setOpen(true))}>
            <Icon name="sliders" />
            정기 주사 정하기
          </button>
        </div>,
      )}
      {/* 저장한 값이 명단에 쓰이는 길은 usePatientsWorker 하나다(설정이 바뀌면 다시 읽는다). 여기서 또 읽지 않는다 */}
      {open && <InjectionPanel ref={panel} source={source} settings={settings} call={call} gate={gate} onClose={close} />}
    </>
  )
}
