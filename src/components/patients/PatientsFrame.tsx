'use client'

import { useState, type ReactNode } from 'react'
import { todayInKorea } from '@/lib/analytics/dates'
import { MessagesTool } from './MessagesTool'
import { ToolSlot } from './PatientsScreen'
import { ToolRow } from './ToolRow'
import { PATIENTS_TOOLS, toolHref, type PatientsTool } from './tools'

// 환자 탭의 제목 아래 틀: 도구 단추 줄 · 도구 자리 · 문자 문구. 비트 병원(PatientsEntry)과 의사랑 병원(UisPatients)이 같이 쓴다.
// 문자 문구는 환자 정보가 없어 어느 상태에서나 자기 자리다(AC-613.5): 처음 열 때 만들고 그 뒤로는 숨기기만 해 고치던 글을 잃지 않는다

export const TOOL_ITEMS = PATIENTS_TOOLS.map(({ id, label, icon }) => ({ id, label, icon, href: toolHref(id) }))

export function PatientsFrame({ items, tool, children }: { items: typeof TOOL_ITEMS; tool: PatientsTool; children: ReactNode }) {
  const [messagesOpened, setMessagesOpened] = useState(tool === 'messages')
  if (tool === 'messages' && !messagesOpened) setMessagesOpened(true)
  return (
    <>
      <div className="mt-3">
        <ToolRow label="환자 도구" items={items} current={tool} />
      </div>
      <div className="mt-6 max-md:mt-4">
        {children}
        {messagesOpened && (
          <ToolSlot tool="messages" hidden={tool !== 'messages'}>
            <MessagesTool today={todayInKorea()} active={tool === 'messages'} />
          </ToolSlot>
        )}
      </div>
    </>
  )
}
