'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { SignOutButton } from '@/components/auth/SignOutButton'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { ADMIN_LINK } from './menu'
import { ShellLink } from './MoreMenu'
import { DIALOG_GRID, DIALOG_ITEM, ShellDialog } from './ShellDialog'

// 위쪽 띠 오른쪽 계정 단추와 메뉴 (AC-008.3·008.7, b2b-redesign AC-218.3, UI_GUIDE '앱 화면' 앱 틀·폰).
// 단추에는 로그인한 구글 이메일(plan.md §6-4, design.md '계정 단추에는 이메일'). 폰은 44×44 아이콘만, 이메일은 aria-label.
// 메뉴: 머리(이메일·병원 이름·관리자면 "관리자 계정" 칩) + 항목([가입 승인]은 관리자만, tab-frame REQ-304, 숫자·칩 없음 ui-90 AC-417.2 → [로그아웃], 꾸밈 Icon logout ui-90 AC-416.7).
// 열면 첫 항목에 초점, ↓·↑로 항목 사이를 돈다.
// 시안 B(ui-mockb REQ-17202 AC-17202.4 · AC-17202.7, 시안 .account · .avatar · account 창): 단추는 테두리 없는 29px 동그라미(병원 이름 첫 글자, 강조 글자 · accent-soft 바탕 600)
// + 메일(13px ink-2) + ▾, 사이 8px(시안 9px에 가장 가까운 간격 단계). 누르면 흐린 가림막 위 화면 가운데 창(ShellDialog) — 제목은 병원 이름, 머리 줄 = 동그라미 + 메일 + 꼬리표('관리자 계정' · '데스크'),
// 그 아래 메뉴(role menu '계정')의 항목이 두 칸 격자 46px 단추다. Esc · 가림막 누르기 · [닫기]로 닫히고(초점은 단추로), Tab은 창 안에서만 돈다(옛 판: Tab으로 닫힘)
// 데스크 계정(desk 참, desk-feedback AC-6306.2): 단추 안 메일 앞(폰에서도)과 메뉴 머리에 warning 칩 '데스크'. [가입 승인]·'관리자 계정'은 없다.
// 데스크 메뉴 항목은 [비트 PC 연결](/claim/setup, 꾸밈 Icon monitor, desk-setup AC-7003.1) → [로그아웃]
// 링크 둘은 셸 링크(ShellLink)다: 지금 /location(그 아래)이면 평범한 <a>(새 문서 — 그 화면의 넓은 CSP가 남지 않게, specs/location AC-7901.1), 아니면 Next <Link>

// 단추: 테두리 없음 · 사이 8px · 13px ink-2 · 올림 강조 글자, 초점 고리 2px accent. 폰은 44px 높이(메일은 숨김 — 이름은 aria-label에 전체)
const buttonClass =
  'inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-control border-0 bg-transparent px-0.5 text-small font-medium text-ink-2 transition hover:text-accent aria-expanded:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-md:h-11'
// 동그라미(시안 .avatar): 29px · 강조 글자 · accent-soft 바탕 · 600 · 가운데. 모서리 토큰에 동그라미가 없어(classes.test 모서리 규칙) 둥글기는 인라인 50%다
const AVATAR = 'grid size-7.25 shrink-0 place-items-center bg-accent-soft text-small font-semibold text-accent'
const ROUND = { borderRadius: '50%' } as const
const DESK_CHIP = '데스크'

/** 병원 이름 첫 글자(빈 이름이면 메일 첫 글자) */
const initialOf = (hospitalName: string, email: string) => Array.from(hospitalName.trim() || email)[0] ?? ''

export function AccountMenu({
  email,
  hospitalName,
  isAdmin,
  desk = false,
}: {
  email: string
  hospitalName: string
  isAdmin: boolean
  desk?: boolean
}) {
  // 데스크는 관리자 메뉴를 보이지 않는다(데스크의 관리자 값은 늘 거짓이지만, 받은 값과 상관없이)
  const admin = isAdmin && !desk
  const pathname = usePathname()
  // 창을 연 경로. 경로가 바뀌면(폰 아래 메뉴는 창이 열려 있어도 눌린다) 닫힌다 — [더보기]와 같다(phone-app AC-19302.2)
  const [openAt, setOpenAt] = useState<string | null>(null)
  if (openAt !== null && openAt !== pathname) setOpenAt(null)
  const open = openAt === pathname
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const dialogId = useId()
  const headId = useId()
  const initial = initialOf(hospitalName, email)

  useEffect(() => {
    if (!open) return
    // [로그아웃]은 SignOutButton(<button>)을 그대로 쓴다 → 메뉴 안 항목 역할을 준다([가입 승인] 링크는 처음부터 menuitem)
    menuRef.current?.querySelector('button')?.setAttribute('role', 'menuitem')
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    // 열 때 첫 항목에 초점(메뉴 패턴)
    items()[0]?.focus()

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      // ↓·↑: 다음·이전 항목으로, 끝에서 처음(처음에서 끝)으로 돈다
      e.preventDefault()
      const list = items()
      if (list.length === 0) return
      const at = list.indexOf(document.activeElement as HTMLElement)
      const step = e.key === 'ArrowDown' ? 1 : -1
      const next = at === -1 ? (step === 1 ? 0 : list.length - 1) : (at + step + list.length) % list.length
      list[next]?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  const close = () => {
    setOpenAt(null)
    buttonRef.current?.focus()
  }

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={desk ? `${email} 데스크 계정 메뉴` : `${email} 계정 메뉴`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={() => setOpenAt(open ? null : pathname)}
        className={buttonClass}
      >
        <span data-avatar="" aria-hidden="true" className={AVATAR} style={ROUND}>
          {initial}
        </span>
        {desk && <span className={ds.chip.warning}>{DESK_CHIP}</span>}
        {/* 768px 이상은 최대 240px이고 그보다 길 때만 말줄임이다(ui-90 AC-416.6, 이름은 aria-label에 전체). 768px 미만은 동그라미만 */}
        <span className="max-w-32 truncate max-md:hidden md:max-w-60">{email}</span>
        <Icon name="chev" className="shrink-0 max-md:hidden" />
      </button>

      {open && (
        <ShellDialog id={dialogId} title={hospitalName} onClose={close}>
          <div id={headId} className="flex min-w-0 flex-wrap items-center gap-2 text-small text-ink-2">
            <span aria-hidden="true" className={AVATAR} style={ROUND}>
              {initial}
            </span>
            <span className="min-w-0 truncate font-medium text-ink">{email}</span>
            {admin && <span className={ds.chip.neutral}>관리자 계정</span>}
            {desk && <span className={ds.chip.warning}>{DESK_CHIP}</span>}
          </div>
          <div ref={menuRef} role="menu" aria-label="계정" aria-describedby={headId} className={DIALOG_GRID}>
            {admin && (
              // 관리자만: 가입 승인 화면(/admin). 누르면 창을 닫고 링크로 간다
              <ShellLink from={pathname} href={ADMIN_LINK.href} role="menuitem" className={DIALOG_ITEM} onClick={() => setOpenAt(null)}>
                <Icon name="userCheck" className="shrink-0 text-ink-2" />
                {ADMIN_LINK.label}
              </ShellLink>
            )}
            {desk && (
              // 데스크만: 비트 PC 연결 화면(/claim/setup, desk-setup AC-7003.1 — 탭에는 없다). 누르면 창을 닫고 링크로 간다
              <ShellLink from={pathname} href="/claim/setup" role="menuitem" className={DIALOG_ITEM} onClick={() => setOpenAt(null)}>
                <Icon name="monitor" className="shrink-0 text-ink-2" />
                비트 PC 연결
              </ShellLink>
            )}
            <SignOutButton className={DIALOG_ITEM}>
              <Icon name="logout" className="shrink-0 text-ink-2" />
              로그아웃
            </SignOutButton>
          </div>
        </ShellDialog>
      )}
    </div>
  )
}
