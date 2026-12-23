'use client'

import { useEffect, useState } from 'react'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { isOn } from '@/lib/storage/mediai'
import { AskView } from './AskView'
import { BookView } from './BookView'

// MediAi 화면 틀(specs/mediai AC-13005.1 · AC-13006.1, design.md 7절, 시안 docs/mockups/mediai/index.html).
// 머리 줄(제목 · 관리자만 안 메뉴 · AI 컴퓨터 켜짐 글) + 물어보기 | 메뉴얼 관리. 켜짐은 열 때와 20초마다 보고, 모르면 쓰지 않는다

const POWER_EVERY = 20_000

// 앱 틀 본문의 안쪽 여백을 지워 화면 끝까지 쓴다(폭은 1,280px까지). 물어보기는 앱 틀 머리 묶음 117px(위쪽 띠 64 + 탭 줄 53, shell/headerSize)을 뺀 화면 높이를 채운다(MediAi는 다른 의원 보는 중에 없어 띠는 셈하지 않는다)
const frame = '-mt-6 not-print:max-md:-mt-4 -mb-12 mx-[max(-24px,calc(50%-50vw))] flex flex-col'
// 머리 줄 아래 선은 본문 폭을 넘어 화면 양 끝까지 잇는다(옆으로 밀리지 않게 그림자로 긋고 위아래만 자른다)
const fullLine = 'h-px flex-none bg-line shadow-[0_0_0_100vmax_var(--line)] [clip-path:inset(0_-100vmax)]'

// 휴대폰 높이(44px)는 뺀다: MediAi는 폰 전용 모양을 두지 않는다(AC-13006.1)
const MENU = `${ds.tabs.pill.item
  .split(' ')
  .filter((name) => !name.startsWith('max-'))
  .join(' ')} shrink-0 whitespace-nowrap`
const MENU_ON = `${MENU.replace(' text-ink-2', '').replace(' hover:bg-field', '')} ${ds.tabs.pill.on}`

const VIEWS = [
  { view: 'ask', name: '물어보기' },
  { view: 'book', name: '메뉴얼 관리' },
] as const

export function MediaiScreen({ isAdmin, hospitalName }: { isAdmin: boolean; hospitalName: string | null }) {
  const [view, setView] = useState<'ask' | 'book'>('ask')
  const [on, setOn] = useState<boolean | null>(null)

  useEffect(() => {
    let turn = 0
    const look = () => {
      const mine = ++turn
      isOn().then(
        (next) => {
          if (mine === turn) setOn(next)
        },
        () => {
          if (mine === turn) setOn(null)
        },
      )
    }
    look()
    const timer = setInterval(look, POWER_EVERY)
    return () => {
      turn = -1
      clearInterval(timer)
    }
  }, [])

  return (
    <div className={view === 'ask' ? `${frame} h-[calc(100dvh-117px)] min-h-120 not-print:max-md:h-[calc(100dvh-48px-var(--phone-bar))]` : frame}>
      <div className="flex h-14 flex-none items-center gap-8 px-6">
        {/* 대화 창 높이가 머리말 높이에 맞춰져 있어 작은 크기 그대로(ui-mockb TASK-8) */}
        <PageHeadline size="page">MediAi</PageHeadline>
        {isAdmin && (
          // 안 메뉴 = 시안 B 작은 탭 알약(ui-mockb AC-17208.1). 줄 아래 선은 머리 줄 아래 화면 끝까지 잇는 선(fullLine)이 맡는다
          <nav aria-label="MediAi 안 메뉴" className="flex items-center gap-1.5">
            {VIEWS.map(({ view: to, name }) => (
              <button
                key={to}
                type="button"
                aria-current={view === to ? 'page' : undefined}
                onClick={() => setView(to)}
                className={view === to ? MENU_ON : MENU}
              >
                {name}
              </button>
            ))}
          </nav>
        )}
        <p className="ml-auto text-small text-muted">{on === null ? '' : on ? 'AI 컴퓨터가 켜져 있어요' : 'AI 컴퓨터가 꺼져 있어요'}</p>
      </div>
      <div className={fullLine} />
      {isAdmin && view === 'book' ? <BookView /> : <AskView isAdmin={isAdmin} hospitalName={hospitalName} onPower={setOn} />}
    </div>
  )
}
