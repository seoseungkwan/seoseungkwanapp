import type { NextConfig } from 'next'
import { buildCsp } from './src/lib/csp'
import { DEMO_COOKIE } from './src/lib/demo/mode'

// CSP·보안 헤더는 파일럿 그대로(plan.md §6-1). 모든 경로에 붙이고, /location만 CSP·Referrer를 넓힌다(specs/location AC-7916.2).
// /sunap만 구글 시트 틀(frame-src https://docs.google.com)을 더한 CSP를 쓴다(specs/google-link AC-8504.2, ADR-054).
// AI 컴퓨터 창 /mediai/computer만 같은 컴퓨터의 로컬 AI 주소를 connect-src에 더한 CSP를 쓴다(specs/mediai AC-13004.5, ADR-079)
// 카메라 · 마이크 · 위치는 앱이 쓰지 않아 모든 주소에서 막고, 무엇으로 만들었는지 알려 주는 X-Powered-By는 보내지 않는다(specs/open-doors AC-22004.3, ADR-116)
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // 붙임 PDF 읽기(unpdf, app/api/ai/notices/attachText.ts만 씀)는 PDF.js 묶음을 스스로 동적 import하고 import.meta.resolve를 쓴다.
  // 서버 묶음(webpack)에 넣지 않고 node_modules에서 그대로 불러온다(specs/notices design 14절)
  serverExternalPackages: ['unpdf'],
  // 사이트를 만들 때 타입 검사는 시험 파일을 뺀 묶음으로 한다. 시험 파일까지 넣으면 메모리 4GB 한도를 넘어 만들기가 멈춘다(specs/erp-tab AC-11420.5).
  // 시험 파일 타입은 tsc --noEmit -p .(tsconfig.json)가 본다
  typescript: { tsconfigPath: 'tsconfig.build.json' },
  // 매출 탭은 통계 매출 칸으로 옮겼다 → 옛 주소 /revenue는 /stats로 넘긴다(stats-revenue AC-4110.2).
  // 같은 origin의 고정 경로라 열린 넘기기가 아니다. 쿼리는 Next가 그대로 붙여 넘긴다
  async redirects() {
    return [{ source: '/revenue', destination: '/stats', permanent: false }]
  },
  async headers() {
    const isDev = process.env.NODE_ENV === 'development'
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
    // 입지 분석(/location·/location/…)만 카카오 지도 origin을 더한 CSP와, 카카오가 사이트를 알아보게 사이트 이름만 보내는 Referrer(ADR-044).
    // 전체 줄 뒤에 둔다 — Next는 같은 이름 머리를 뒤 줄로 덮는다. nosniff·DENY는 전체 줄 그대로
    const location = [
      { key: 'Content-Security-Policy', value: buildCsp(isDev, supabaseUrl, { kakao: true }) },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ]
    // 수납일지(/sunap·/sunap/…)만 구글 시트 틀을 띄운다 — CSP 머리 하나만 덮고 Referrer는 전체 줄 no-referrer 그대로(틀도 referrerPolicy no-referrer)
    const sunap = [{ key: 'Content-Security-Policy', value: buildCsp(isDev, supabaseUrl, { sheetFrame: true }) }]
    // AI 컴퓨터 창(/mediai/computer 하나, 물어보기 탭 /mediai는 아님)만 로컬 AI http://127.0.0.1:11434를 부른다 — CSP 머리 하나만 덮는다
    const mediaiComputer = [{ key: 'Content-Security-Policy', value: buildCsp(isDev, supabaseUrl, { ollama: true }) }]
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: buildCsp(isDev, supabaseUrl) },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      { source: '/location', headers: location },
      { source: '/location/:path*', headers: location },
      { source: '/sunap', headers: sunap },
      { source: '/sunap/:path*', headers: sunap },
      { source: '/mediai/computer', headers: mediaiComputer },
      // 체험(쿠키 ssk_demo=1)이면 어느 주소든 바깥으로 나가는 길을 닫은 CSP(specs/demo AC-14003.1). 맨 뒤에 둔다 — 위 주소별 CSP를 덮는다.
      // 쿠키가 없거나 값이 다르면 이 줄은 없는 것과 같다
      {
        source: '/:path*',
        has: [{ type: 'cookie', key: DEMO_COOKIE, value: '1' }],
        headers: [{ key: 'Content-Security-Policy', value: buildCsp(isDev, supabaseUrl, { demo: true }) }],
      },
    ]
  },
}

export default nextConfig
