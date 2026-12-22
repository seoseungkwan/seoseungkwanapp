'use client'

import { useState } from 'react'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { claimHead, ClaimNav } from '../ClaimNav'
import { SamFiles } from './SamFiles'
import { SamNotice } from './SamNotice'
import { SamPairs } from './SamPairs'
import { useSam } from './useSam'

// SAM점검(specs/sam-check REQ-13005): 심평원에 보내기 전 청구 파일을 이 브라우저 안에서 점검한다.
// 도우미가 있으면 이 컴퓨터의 청구 파일을 찾아 주고(REQ-13007), 없으면 파일을 올린다.
// 상태는 useSam이 쥐어 안쪽 단추를 오가도 결과가 남는다(AC-13005.7). PC 화면만(폰 전용 모양 없음)

type View = 'files' | 'notice' | 'pairs'
const VIEWS: readonly { view: View; name: string }[] = [
  { view: 'files', name: '청구 파일' },
  { view: 'notice', name: '통보서' },
  { view: 'pairs', name: '처방별 상병' },
]

export function SamScreen() {
  const sam = useSam()
  const [view, setView] = useState<View>('files')
  return (
    <div className="flex flex-col gap-4">
      <div className={claimHead}>
        <PageHeadline size="compact">청구</PageHeadline>
        <ClaimNav current="/claim/sam" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-body text-ink-2">심평원에 보내기 전에 청구 파일(SAM)에서 깎일 만한 곳을 찾아요. 파일은 이 컴퓨터 안에서만 읽어요.</p>
        <div role="group" aria-label="SAM점검 안 메뉴" className={ds.segment.group}>
          {VIEWS.map((item) => (
            <button key={item.view} type="button" aria-pressed={view === item.view} onClick={() => setView(item.view)} className={`${ds.segment.button} ${view === item.view ? ds.segment.on : ds.segment.off}`}>
              {item.name}
            </button>
          ))}
        </div>
      </div>
      {view === 'files' && <SamFiles sam={sam} />}
      {view === 'notice' && <SamNotice sam={sam} />}
      {view === 'pairs' && <SamPairs sam={sam} />}
    </div>
  )
}
