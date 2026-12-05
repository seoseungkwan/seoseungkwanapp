'use client'

import { useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { fullText, type ReadClinic, type ReadInfo } from '@/lib/announce/announce'

// 읽은 의원 칸 (spec announce REQ-2757 AC-2757.2, design.md 6절, 승인 시안 ?s=admin-read의 readPanelHtml · .rp).
// 관리자 자기 로그인의 글 읽기에서만 그린다(부르는 쪽이 canWrite로 고른다). 날짜 줄 바로 아래, 처음부터 펼침, 머리(summary)를 누르면 접힘.
// 머리 '읽은 의원 {읽은 수} / {전체}' + (안 읽은 의원이 있으면 주황) '안 읽은 의원 {n}곳'. 몸은 두 묶음을 나란히:
// 왼쪽 안 읽은 의원(이름) · 오른쪽 읽은 의원(이름 · 글쓴이면 '올린 의원' 칩 · 읽은 때). 차례는 받은 readInfo 그대로(안 읽은 의원 가나다 · 읽은 의원 이른 것 먼저).
// 열림은 이 부품이 쥔다(summary 누름의 기본 동작을 막고 상태로 바꿈 — 브라우저마다 같은 동작). 접으면 몸·아래 줄을 그리지 않는다

const FOOT = '의원마다 원장님 한 분이라도 [확인]을 누르거나 글을 열면 읽은 의원이에요. [다음에 보기]는 세지 않아요. 글을 올린 뒤 가입한 의원과 데스크 계정은 세지 않아요.'
const ROW = 'flex min-h-8 items-center gap-1.5 text-small'
const NAME = 'min-w-0 font-medium wrap-anywhere text-ink'
const NONE = 'py-1.5 text-small text-muted'

export function ReadPanel({ info }: { info: ReadInfo }) {
  const [open, setOpen] = useState(true)
  const unread = info.unread.length
  return (
    <details open={open} className={`${ds.panel} mt-4`}>
      <summary
        onClick={(event) => {
          event.preventDefault()
          setOpen((prev) => !prev)
        }}
        className={`flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-control px-5 hover:bg-canvas [&::-webkit-details-marker]:hidden ${ds.focusRing}`}
      >
        <span className="text-body font-semibold text-ink">
          읽은 의원 <b className="ml-1 font-semibold">{`${info.read.length} / ${info.total}`}</b>
        </span>
        {unread > 0 && <span className="text-small font-medium text-warning">{`안 읽은 의원 ${unread}곳`}</span>}
        <Icon name="chev" size={14} className={`ml-auto text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </summary>
      {open && (
        <>
          <div className="grid grid-cols-2 border-t border-line">
            <Group title="안 읽은 의원" clinics={info.unread} none="모든 의원이 읽었어요." />
            <Group title="읽은 의원" clinics={info.read} none="아직 읽은 의원이 없어요." className="border-l border-line" read />
          </div>
          <p className="border-t border-line px-5 pt-2.5 pb-3 text-caption text-muted">{FOOT}</p>
        </>
      )}
    </details>
  )
}

type GroupProps = { title: string; clinics: readonly ReadClinic[]; none: string; className?: string; read?: boolean }

function Group({ title, clinics, none, className, read = false }: GroupProps) {
  return (
    <div className={`min-w-0 px-5 py-3 ${className ?? ''}`}>
      <h3 className="mb-1 text-small font-semibold text-ink-2">
        {`${title} `}
        <span className="ml-0.5 font-medium text-muted">{clinics.length}</span>
      </h3>
      {clinics.length === 0 ? (
        <p className={NONE}>{none}</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {clinics.map((clinic) => (
            <li key={clinic.hospitalId} className={ROW}>
              <span className={NAME}>{clinic.name}</span>
              {read && clinic.author && <span className={ds.chip.neutral}>올린 의원</span>}
              {read && clinic.readAt !== null && <span className="ml-auto whitespace-nowrap text-muted">{fullText(clinic.readAt)}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
