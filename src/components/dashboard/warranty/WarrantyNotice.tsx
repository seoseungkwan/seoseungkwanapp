import Link from 'next/link'
import { TodoRow } from '@/components/dashboard/phone/Todo'
import { RISE, riseAt } from '@/components/dashboard/summary/rise'
import { ds } from '@/components/ui/classes'
import { warrantyState } from '@/lib/contacts/warranty'
import type { WarrantyItem } from '@/types/contacts'

// 대시보드 무상 수리 알림 줄 (contacts REQ-6507, design.md '대시보드 알림', requirements.md '화면 글자' 대시보드 알림,
// 시안 docs/mockups/contacts/index.html dashHtml()의 .wnote·.wn). 받은 줄만 그린다(읽기는 useWarrantySoon, 자리는 DashboardHome).
// 남은 날은 받은 오늘로 다시 센다(warrantyState): 끝나는 날이 지났거나(다음 날부터 빠짐) 30일보다 많이 남은 줄은 뺀다.
// 적게 남은 것부터(같으면 장비 이름 가나다) 셋까지, 넷 이상이면 넷째 줄이 나머지 수다. [닫기]는 없다(시안 결정).
// 모양은 '이 PC에서 비트를 읽을 수 없어요' 안내(UnreadableNote)와 같은 주의 테두리 카드이고(빨강 아님, ui-mockb 시안 B 카드), 남은 날 글자만 주황이다

const SHOWN = 3

type Line = { item: WarrantyItem; days: number }

function soonLines(items: readonly WarrantyItem[], today: string): Line[] {
  return items
    .flatMap((item) => {
      const state = warrantyState(item.warrantyUntil, today)
      return state.kind === 'soon' ? [{ item, days: state.days }] : []
    })
    .sort((a, b) => a.days - b.days || a.item.name.localeCompare(b.item.name, 'ko'))
}

// 줄 하나 = 링크 하나: 아이콘 16 · 글(남는 폭) · '주소록에서 보기'. 줄 사이 1px 선(시안 .wn + .wn)
// 밑줄 없음(no-underline)은 링크마다 붙인다(주소록 시안 맞춤 시험이 링크의 className 글자를 본다)
const ROW = `group grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-2 rounded-control px-4 py-3 text-body text-ink-2 ${ds.focusRing}`
const DIVIDED = 'border-t border-line'
// 숫자가 없는 화면의 알림 묶음(line): UnreadableNote · 입지 알림과 같은 주의 테두리 카드(ui-mockb 시안 B .panel + 주의 테두리)
const LINE_BOX = `mt-4 rounded-card border ${ds.edge.attention} bg-surface`

// 렌치(시안 ICON.wrench). 꾸밈이고 색은 주황. 시안 위 3px(.wn > svg)는 앱 간격 단계 밖이라
// 본문 한 줄 높이(22px) 칸 가운데에 16px 그림을 둔다 — (22 - 16) / 2 = 3px로 같은 자리다
function WrenchMark({ size }: { size: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M10.6 2.3a3.3 3.3 0 0 0-4 4.3l-4.2 4.2a1.4 1.4 0 0 0 2 2l4.2-4.2a3.3 3.3 0 0 0 4.3-4l-2 2-1.8-.5-.5-1.8z" />
    </svg>
  )
}

function Wrench() {
  return (
    <span aria-hidden="true" className="flex h-5.5 items-center text-warning">
      <WrenchMark size={16} />
    </span>
  )
}

// 줄 오른쪽 '주소록에서 보기' + 오른쪽 화살표(시안 .go · ICON.right)
function Go() {
  return (
    <span className="inline-flex items-center gap-0.5 text-small leading-5.5 font-medium whitespace-nowrap text-accent">
      <span>주소록에서 보기</span>
      <svg aria-hidden="true" width={14} height={14} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="M6 3.5 10.5 8 6 12.5" />
      </svg>
    </span>
  )
}

/**
 * 알림 모양(look): 'line' = 머리 줄 밑 주의 테두리 카드(숫자가 없는 화면, 자리 그대로), 'card' = 숫자가 있는 대시보드 오른쪽 칸 카드(ui-mockb AC-17204.1, design.md §5 6,
 * 시안 .panel 무상 수리): 패널 · 제목 줄(공구 아이콘 · "무상 수리") 아래 같은 줄들(글 · 주소 그대로, 위아래 선으로 나눔). 740ms에 떠오른다(AC-17204.5)
 * 'todo' = 폰 대시보드 '챙길 것'의 줄(specs/phone-app AC-19307.1) — 같은 줄 수 · 같은 주소
 */
export type WarrantyLook = 'line' | 'card' | 'todo'

const hrefOf = (item: WarrantyItem) => `/contacts?c=${encodeURIComponent(item.companyId)}`
const leftText = (days: number) => (days === 0 ? '오늘 끝나요' : `${days}일 남음`)

export function WarrantyNotice({ items, today, look = 'line' }: { items: readonly WarrantyItem[]; today: string; look?: WarrantyLook }) {
  const lines = soonLines(items, today)
  if (lines.length === 0) return null
  if (look === 'todo') {
    const rest = lines.length - SHOWN
    return (
      <>
        {lines.slice(0, SHOWN).map(({ item, days }) => (
          <TodoRow key={item.equipmentId} href={hrefOf(item)} icon={<WrenchMark size={16} />} title={`${item.name} 무상 수리`} desc={`${leftText(days)} · ${item.companyName}`} />
        ))}
        {rest > 0 && <TodoRow href="/contacts" icon={<WrenchMark size={16} />} title="무상 수리" desc={`곧 끝나는 장비가 ${rest}개 더 있어요`} />}
      </>
    )
  }
  if (look === 'card') {
    return (
      <section aria-label="무상 수리" {...riseAt(RISE.warranty)} className={`${ds.panel} px-6 pt-5.5 pb-2`}>
        <h2 className={`flex min-h-7.5 items-center gap-2 ${ds.panelTitle}`}>
          <span aria-hidden="true" className="flex text-warning">
            <WrenchMark size={21} />
          </span>
          무상 수리
        </h2>
        <Lines lines={lines} row={CARD_ROW} className="mt-2" />
      </section>
    )
  }
  return <Lines lines={lines} row={ROW} className={LINE_BOX} />
}

// 카드 안 줄: 둘레 여백 없이 줄 사이 선만(시안 .list-line)
const CARD_ROW = `group grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-2 rounded-control py-2.5 text-body text-ink-2 ${ds.focusRing}`

function Lines({ lines, row, className }: { lines: Line[]; row: string; className: string }) {
  const rest = lines.length - SHOWN
  return (
    <div role="status" aria-label="무상 수리 알림" className={className}>
      {lines.slice(0, SHOWN).map(({ item, days }, i) => (
        <Link key={item.equipmentId} href={hrefOf(item)} className={i === 0 ? `${row} no-underline` : `${row} ${DIVIDED} no-underline`}>
          <Wrench />
          <span className="min-w-0 text-ink underline-offset-3 group-hover:underline">
            {item.name} 무상 수리 <b className="font-semibold text-warning">{leftText(days)}</b> · {item.companyName}
          </span>
          <Go />
        </Link>
      ))}
      {rest > 0 && (
        <Link href="/contacts" className={`${row} ${DIVIDED} no-underline`}>
          <Wrench />
          <span className="min-w-0 text-ink underline-offset-3 group-hover:underline">무상 수리가 곧 끝나는 장비가 {rest}개 더 있어요</span>
          <Go />
        </Link>
      )}
    </div>
  )
}
