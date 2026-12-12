'use client'

import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { CopyNotice } from './CopyButton'
import { saveFile } from './saveFile'
import type { ToolReply, ToolRequest } from './usePatientsWorker'

// [엑셀로 받기] 한 부품(spec patients-excel AC-9601.1~9601.4, design.md 3-5)과 [리비짓 캘린더용 엑셀] 펼침 단추(AC-9603.2),
// [카톡 보내기] 펼침 단추(spec kakao-alimtalk AC-11317.1).
// 화면은 줄을 들고 있다가 보내지 않는다: 지금 고르기만 실어 Worker에 파일을 달라고 하고(excel), Worker가 같은 거르기로 표 줄을 다시 만들어
// 차트번호를 더한 xlsx 바이트로 답한다. 같은 tool·ask 답만 받아 그 PC에 내려받는다(saveFile). 결과는 onResult로 넘겨 도구의 알림 줄이 그린다.
// 서버·브라우저 저장소로 가는 것은 없다. 새 단추라 휴대폰 전용 모양을 따로 두지 않는다(도구의 단추 묶음 모양을 그대로 따른다)

type ExcelRequest = Extract<ToolRequest, { type: 'excel' }>
type WithoutAsk<T> = T extends unknown ? Omit<T, 'type' | 'ask'> : never
/** 도구 하나와 그 도구의 고르기 모양 */
export type ExcelAsk = WithoutAsk<ExcelRequest>

export type ExcelButtonProps = ExcelAsk & {
  /** 표에 줄이 없음·고르기 답을 기다림([명단 복사]가 막히는 때와 같다, AC-9601.2) */
  disabled: boolean
  post(message: ToolRequest): void
  listen(listener: (message: ToolReply) => void): () => void
  /** 결과 한 줄(엑셀로 받았어요 · N명 / 못 만든 까닭과 번호) */
  onResult(notice: CopyNotice): void
}

const EXCEL_CODE = 'E-PATIENTS-EXCEL'
const failedText = (code: string) => `엑셀 파일을 만들지 못했어요. 다시 눌러 주세요. 오류 번호 ${code}`

// 요청 번호는 화면 전체에서 하나씩 늘린다: [다시 불러오기]로 도구를 새로 만들어도 옛 답이 새 요청과 같은 번호가 되지 않는다
let lastAsk = 0

function requestOf(props: ExcelButtonProps, ask: number): ExcelRequest {
  switch (props.tool) {
    case 'followup':
      return { type: 'excel', ask, tool: 'followup', filters: props.filters }
    case 'recall':
      return { type: 'excel', ask, tool: 'recall', filters: props.filters }
    case 'reservations':
      return { type: 'excel', ask, tool: 'reservations', filters: props.filters }
    case 'lapsed':
      return { type: 'excel', ask, tool: 'lapsed', filters: props.filters }
  }
}

export function ExcelButton(props: ExcelButtonProps) {
  const { disabled, post, listen, onResult } = props
  // 답을 기다리는 요청(번호·도구). 기다리는 동안 단추는 aria-disabled다
  const pending = useRef<{ ask: number; tool: ExcelRequest['tool'] } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(
    () =>
      listen((message) => {
        if (message.type !== 'excel') return
        const sent = pending.current
        if (!sent || message.ask !== sent.ask || message.tool !== sent.tool) return
        pending.current = null
        setBusy(false)
        if (!message.ok) {
          onResult({ ok: false, text: failedText(message.code || EXCEL_CODE) })
          return
        }
        saveFile(message.bytes, message.fileName)
        onResult({ ok: true, text: `엑셀로 받았어요 · ${message.count}명` })
      }),
    [listen, onResult],
  )

  function ask() {
    if (disabled || pending.current) return
    lastAsk += 1
    const request = requestOf(props, lastAsk)
    pending.current = { ask: request.ask, tool: request.tool }
    setBusy(true)
    post(request)
  }

  return (
    <button type="button" aria-disabled={disabled || busy ? true : undefined} aria-busy={busy ? true : undefined} className={ds.button.secondarySmall} onClick={ask}>
      <Icon name="download" />
      엑셀로 받기
    </button>
  )
}

/** [리비짓 캘린더용 엑셀]: 리비짓 칸을 펼치고 접는다(AC-9603.2·9604.1). '리비짓 사용'이 켜진 의원만 도구가 그린다 */
export function RevisitButton({ open, onToggle }: { open: boolean; onToggle(): void }) {
  return (
    <button type="button" aria-expanded={open} className={ds.button.secondarySmall} onClick={() => onToggle()}>
      <Icon name="cal" />
      리비짓 캘린더용 엑셀
    </button>
  )
}

/** 말풍선 그림(Icon의 talk). [카톡 보내기]와 그 칸의 보내는 단추가 쓴다. 늘 꾸밈이다 */
export function TalkIcon() {
  return <Icon name="talk" />
}

/** [카톡 보내기]: 카톡 칸을 펼치고 접는다(spec kakao-alimtalk AC-11317.1 · 11318.1). 카톡알림을 켠 의원만 도구가 그린다 */
export function KakaoButton({ open, disabled = false, onToggle }: { open: boolean; /** 정기 주사: 고른 분이 없음(AC-11321.2) */ disabled?: boolean; onToggle(): void }) {
  return (
    <button type="button" aria-expanded={open} aria-disabled={disabled || undefined} className={ds.button.primarySmall} onClick={() => !disabled && onToggle()}>
      <TalkIcon />
      카톡 보내기
    </button>
  )
}
