import Link from 'next/link'

// 청구 탭 안쪽 메뉴(specs/sam-check AC-13005.1 · specs/audit-ready AC-15301.1): 청구메모(비트 PC에서 점검 · 메모 입력) · SAM점검(청구 파일 점검, 도우미 없이 됨) ·
// 실사 대비(여러 달을 비트에서 읽어 위험한 곳 찾기, 서류 · 통보 · 사례는 도우미 없이 됨).
// 모양은 관리자 · 설정 화면 안쪽 메뉴(AdminNav · SettingsPage)와 같다. 페이지 이동 링크라 aria-current. 폰 전용 모양은 없다(사용자 규칙 2026-11-21)
export type ClaimPath = '/claim' | '/claim/sam' | '/claim/audit'

const LINKS: readonly { href: ClaimPath; label: string }[] = [
  { href: '/claim', label: '청구메모' },
  { href: '/claim/sam', label: 'SAM점검' },
  { href: '/claim/audit', label: '실사 대비' },
]

const base =
  'relative inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control px-3 text-body no-underline first:-ml-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const idle = `${base} font-medium text-ink-2 hover:text-ink`
const current = `${base} font-semibold text-accent after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-accent`

export function ClaimNav({ current: here }: { current: ClaimPath }) {
  return (
    <nav aria-label="청구 안 메뉴" className="flex border-b border-line">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={link.href === here ? 'page' : undefined} className={link.href === here ? current : idle}>
          {link.label}
        </Link>
      ))}
    </nav>
  )
}
