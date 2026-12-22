import Link from 'next/link'
import type { ReactNode } from 'react'
import { ds } from '@/components/ui/classes'

// 청구 탭 안쪽 메뉴(specs/sam-check AC-13005.1 · specs/audit-ready AC-15301.1): 청구메모(비트 PC에서 점검 · 메모 입력) · SAM점검(청구 파일 점검, 도우미 없이 됨) ·
// 실사 대비(여러 달을 비트에서 읽어 위험한 곳 찾기, 서류 · 통보 · 사례는 도우미 없이 됨).
// 시안 B(ui-mockb AC-17207.1, 시안 .seg): 밑줄 탭이 아니라 나눔 단추(홈 · 알약)이고, 오른쪽 칸(aside)에 청구메모의 날짜 고르기 단추가 온다.
// 청구메모의 단계 줄(steps)은 그 사이에 한 줄로 서고, 셋이 안 들어가면 단계 줄만 다음 줄로 내려간다(specs/dx-input AC-18510.3).
// 페이지 이동 링크라 aria-current. 폰 전용 모양은 없다(사용자 규칙 2026-11-21)
export type ClaimPath = '/claim' | '/claim/sam' | '/claim/audit'

const LINKS: readonly { href: ClaimPath; label: string }[] = [
  { href: '/claim', label: '청구메모' },
  { href: '/claim/sam', label: 'SAM점검' },
  { href: '/claim/audit', label: '실사 대비' },
]

/** 청구 세 화면의 맨 위 묶음(작은 제목 · 나눔 단추): 위 여백과 줄 사이를 줄인다(AC-18510.3) */
export const claimHead = '-mt-3 flex flex-col gap-2.5'

const item = `${ds.seg.item} inline-flex shrink-0 items-center whitespace-nowrap no-underline`

export function ClaimNav({ current: here, steps, aside }: { current: ClaimPath; steps?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="@container">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
        <nav aria-label="청구 안 메뉴" className={ds.seg.track}>
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} aria-current={link.href === here ? 'page' : undefined} className={`${item} ${link.href === here ? ds.seg.on : ds.seg.off}`}>
              {link.label}
            </Link>
          ))}
        </nav>
        {steps && <div className="order-last min-w-0 basis-full @min-[72rem]:order-none @min-[72rem]:flex-1 @min-[72rem]:basis-0">{steps}</div>}
        {aside}
      </div>
    </div>
  )
}
