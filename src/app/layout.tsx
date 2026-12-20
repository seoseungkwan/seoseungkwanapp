import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './globals.css'

// 글꼴은 Pretendard 하나 (ADR-019, specs/b2b-redesign REQ-203). pretendard@1.3.9 정적 subset 세 굵기를 고치지 않고 우리 쪽에서 낸다(src/app/fonts/, OFL.txt)
// 변수 이름은 --font-pretendard. Tailwind 테마 변수 --font-sans와 겹치지 않게 하고, globals.css가 --font-sans로 잇는다
const pretendard = localFont({
  src: [
    { path: './fonts/Pretendard-Regular.subset.woff2', weight: '400', style: 'normal' },
    { path: './fonts/Pretendard-Medium.subset.woff2', weight: '500', style: 'normal' },
    { path: './fonts/Pretendard-SemiBold.subset.woff2', weight: '600', style: 'normal' },
  ],
  display: 'swap',
  variable: '--font-pretendard',
})

// 브라우저 탭 이름 (ui-90 REQ-402): 화면마다 "<화면 이름> · 병원 업무 도구". 앱 화면은 (app)/layout이 뒤를 의원 이름으로 바꾼다
export const metadata: Metadata = {
  title: { template: '%s · 병원 업무 도구', default: '병원 업무 도구' },
}

// 막 들어옴 덮개 (motion-smooth AC-17401.2, design.md §1): 로그인 가림막이 덮은 채 새 페이지로 오면, 그리기 전에 <html data-arriving>을 달아
// [data-arrival]이 첫 그림부터 이어 덮게 한다. 앱 틀(ShellRoot)이 떼면 걷히고, 남으면 2초 뒤 스스로 뗀다.
// 앱 틀이 없는 화면(첫 화면 · 로그인 · 가입 · 승인 기다림)은 덮지 않고 남은 표시를 지운다(구글 로그인 실패로 돌아온 뒤 첫 화면이 덮이지 않게).
// 앱 주소에서는 표시를 지우지 않는다(앱 틀이 지운다). 고정 글이라 사용자 자료를 담지 않는다. 저장소를 못 쓰면 아무것도 하지 않는다
const ARRIVING =
  "try{var d=document.documentElement,k='nmedi-enter';if(sessionStorage.getItem(k)==='1'){if(/^\\/(?:$|(?:login|pending|signup)(?:\\/|$))/.test(location.pathname)){sessionStorage.removeItem(k)}else{d.setAttribute('data-arriving','');setTimeout(function(){d.removeAttribute('data-arriving')},2000)}}}catch(e){}"

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="ko" className={pretendard.variable}>
      <head>
        <script>{ARRIVING}</script>
      </head>
      <body>
        <div data-arrival="" aria-hidden="true" className="fixed inset-0 z-[60]" />
        {children}
      </body>
    </html>
  )
}
