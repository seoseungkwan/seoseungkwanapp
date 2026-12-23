import { PhoneSkeleton } from '@/components/dashboard/phone/PhoneSkeleton'
import { METRIC_ROW, METRIC_ROW_SALES } from '@/components/dashboard/summary/DailySection'
import { useHiddenTabs } from '@/components/shell/role'
import { ds } from '@/components/ui/classes'

// 저장 숫자를 읽는 동안의 뼈대 (dashboard-ux REQ-2701 AC-2701.1, design.md §2, 시안 docs/mockups/dashboard-ux/index.html skeleton()).
// 연결 전 화면을 그리지 않는다(읽는 중일 뿐 연결 전이 아니다). 꾸밈은 모두 aria-hidden이고 글자가 없어 숫자를 지어내지 않는다. 화면 읽기는 role=status 글 하나만 읽는다.
// 시안 B(ui-mockb AC-17204.4, design.md §5, 시안 docs/mockups/ui-glow/b .skeleton): 새 배치의 카드 자리 모양 그대로 —
// 머리 줄(머리말 · 오른쪽 세로 칸) · 숫자 카드 일곱(매출까지, 실제 줄과 같은 격자 METRIC_ROW_SALES — dash-money AC-18704.1. 통계 탭이 숨겨진 계정은 매출이 없어 여섯) · 두 칸(왼쪽 보고 문장 · 환자 수 추이 / 오른쪽 재고 · 무상 수리 · 고시·공지) · AI · 그래프.
// 토막마다 반짝임(data-glint — globals.css, 움직임 줄이기면 멈춘 바탕만). 색·모서리는 토큰만 쓴다. 숨긴 탭(맥락)만 읽어 서버 그림과 같다.
// 768px 미만은 폰 짜임의 뼈대(PhoneSkeleton, specs/phone-app AC-19309.4)를 대신 보인다

/** 뼈대 한 토막(반짝임) */
const BAR = 'block rounded-control bg-line'
const Bone = ({ className }: { className: string }) => <span data-glint="" className={`${BAR} ${className}`} />
const NUMBER_CELLS = [0, 1, 2, 3, 4, 5, 6] as const
const SIDE_CARDS = [0, 1, 2] as const
const MORE_CHARTS = [0, 1] as const
// 카드 자리(시안 .panel): 패널 모양 · 안 22px 24px
const CARD = `${ds.panel} px-6 py-5.5`

export function DashboardSkeleton() {
  const sales = !useHiddenTabs().includes('/stats')
  return (
    // 본문 여백은 DashboardHome과 같다(그려지면 자리가 밀리지 않게). data-skeleton: 200ms 늦게 나타난다(motion-smooth AC-17404.1 — 숫자가 빨리 오면 번쩍이지 않게)
    <div data-skeleton="" className="pt-2 pb-4 max-md:pt-1 max-md:pb-0">
      <p role="status" className="sr-only">
        대시보드 숫자를 불러오고 있어요
      </p>
      <div aria-hidden="true">
        <PhoneSkeleton sales={sales} bone={(className) => <Bone className={className} />} />
      </div>
      <div aria-hidden="true" className="max-md:hidden">
        {/* 머리 줄: 왼쪽 eyebrow · 머리말, 오른쪽 세로 칸(출처 · 시각 → 다시 읽기 단추) */}
        <div data-part="header" className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 max-md:flex-col max-md:items-stretch">
          <div className="flex flex-col gap-3">
            <Bone className="h-4 w-20" />
            <Bone className="h-12 w-100 max-w-full" />
          </div>
          <div className="flex flex-col items-end gap-3 max-md:items-start">
            <Bone className="h-6 w-70 max-w-full" />
            <Bone className="h-9 w-40" />
          </div>
        </div>
        {/* 오늘 하루: 제목 줄 · 숫자 카드 일곱(매출이 없으면 여섯) */}
        <div className="mt-6 flex items-center justify-between gap-4">
          <Bone className="h-6 w-35" />
          <Bone className="h-8 w-80 max-w-full" />
        </div>
        <div data-part="numbers" className={`mt-4.25 ${sales ? METRIC_ROW_SALES : METRIC_ROW}`}>
          {NUMBER_CELLS.slice(sales ? 0 : 1).map((cell) => (
            <div key={cell} className={`${ds.metric.card} ${ds.metric.plain} flex flex-col gap-3`}>
              <Bone className="h-4 w-3/5" />
              <Bone className="h-10 w-2/5" />
              <Bone className="h-3.5 w-1/2" />
            </div>
          ))}
        </div>
        {/* 두 칸: 왼쪽(1.67) 보고 문장 · 환자 수 추이 / 오른쪽(1) 재고 · 무상 수리 · 고시·공지 */}
        <div data-part="board" className="mt-5.25 flex items-start gap-4.25 max-md:flex-col max-md:items-stretch">
          <div data-part="main" className="flex min-w-0 flex-[1.67] flex-col gap-4.25">
            <div className={CARD}>
              <Bone className="h-6 w-45" />
              <Bone className="mt-4 h-5 w-full" />
              <Bone className="mt-2 h-5 w-4/5" />
            </div>
            <div className={CARD}>
              <Bone className="h-6 w-40" />
              <Bone className="mt-4 h-60 w-full" />
            </div>
          </div>
          <div data-part="side" className="flex min-w-0 flex-1 flex-col gap-4.25">
            {SIDE_CARDS.map((card) => (
              <div key={card} className={CARD}>
                <Bone className="h-6 w-25" />
                <Bone className="mt-4 h-16 w-full" />
              </div>
            ))}
          </div>
        </div>
        {/* AI 경영 리포트 자리(온 너비) */}
        <div data-part="ai" className={`mt-4.25 ${CARD}`}>
          <Bone className="h-6 w-65 max-w-full" />
          <Bone className="mt-4 h-5 w-2/3" />
          <Bone className="mt-4 h-20 w-full" />
        </div>
        {/* 나머지 그래프 카드 자리(두 칸 격자) */}
        <div data-part="charts" className="mt-4.25 grid grid-cols-2 gap-4.25 max-md:grid-cols-1">
          {MORE_CHARTS.map((chart) => (
            <div key={chart} className={CARD}>
              <Bone className="h-6 w-30" />
              <Bone className="mt-4 h-40 w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
