import type { ReactNode } from 'react'
import { AnnounceLive } from '@/components/announce/live/AnnounceLive'
import { AutoUpload } from '@/components/autoUpload/AutoUpload'
import { ClaimMorning } from '@/components/claim/morning/ClaimMorning'
import { LogoMark } from '@/components/common/LogoMark'
import { GcalSync } from '@/components/gcal/GcalSync'
import { GoogleSheetAuto } from '@/components/gsheet/auto/GoogleSheetAuto'
import { KakaoAuto } from '@/components/kakao/auto/KakaoAuto'
import { RevisitAuto } from '@/components/revisit/auto/RevisitAuto'
import { PointerGlow } from '@/components/ui/PointerGlow'
import { UisPullProvider } from '@/components/uispull/UisPullProvider'
import { AccountMenu } from './AccountMenu'
import { BackCloses } from './BackCloses'
import { DeskGate } from './DeskGate'
import { HospitalBrand } from './HospitalBrand'
import { KstClock } from './KstClock'
import type { MenuPath } from './menu'
import { OpenTabsAnswer } from './OtherTabsLine'
import { HiddenTabsProvider, RoleProvider } from './role'
import { ShellRoot } from './ShellRoot'
import { TabBar } from './TabBar'
import { TabGate } from './TabGate'
import { ViewBand, ViewCookieSync } from './ViewBand'
import { ViewGate } from './ViewGate'
import { ViewPicker } from './ViewPicker'
import { ViewStage } from './ViewStage'
import { VIEW_HIDDEN_TABS } from './viewPaths'
import type { Viewing } from './viewing'

// 건너뛰기 링크 모양(ui-90 AC-403.1, UI_GUIDE '앱 틀' 건너뛰기 링크): 44px·surface·1px line·rounded-float·shadow-float·body 600·2px accent 초점 고리
const SKIP_LINK =
  'sr-only rounded-float border-line bg-surface text-body font-semibold text-ink no-underline shadow-float focus-visible:not-sr-only focus-visible:absolute focus-visible:top-1.5 focus-visible:left-2 focus-visible:z-12 focus-visible:inline-flex focus-visible:h-11 focus-visible:items-center focus-visible:border focus-visible:px-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent print:hidden'

// 본문(main) 모양. 바탕은 어두운 canvas(ui-glow AC-17107.1 — 카드 · 패널이 surface). 띠가 보이면(보는 중, 관리자 화면 밖) 건너뛰기 자리만 띠 45px(44 + 아래 선 1)만큼 더 내린다
const MAIN_CLASS = 'flex-1 scroll-mt-29.25 bg-canvas focus:outline-none max-md:scroll-mt-25.25'
// 안쪽 너비(ui-mockb AC-17202.1, 시안 .wrap): 위쪽 띠 · 탭 줄 · 본문이 모든 탭에서 같은 min(89%, 1540px) 가운데. 좌우 여백은 이 폭이 준다(옛 1280 · 좌우 24px 없음)
const INNER = 'mx-auto w-[min(89%,1540px)]'

// 앱 화면 틀 (REQ-008, b2b-redesign AC-218.1, UI_GUIDE '앱 화면' 앱 틀·폰). 앱 초기화 범위(.app-ui).
// 바탕 A(ui-90 AC-404.1 → 빛결 나이트 ui-glow AC-17107.1): 뿌리와 본문 모두 어두운 바탕(canvas) 한 장이고, 어느 페이지에서나 같다.
// 첫 조작 요소는 건너뛰기 링크(ui-90 AC-403.1) → 본문 main#main.
// 위에 붙는 묶음 하나(sticky·top 0·z 10)에 위쪽 띠와 탭 줄이 함께 있다. 그 아래 본문.
// 묶음의 data-app-header 표시(ui-glow AC-17107.1, design.md §3): 흐린 바탕은 globals.css의 [data-app-header]::before가 칠하고 띠 · 탭 줄 자신은 바탕이 없다.
// 흐림이 묶음 자신이 아니라 ::before에 있어 탭 줄 안 불러오기 줄(fixed)의 기준은 창 그대로다
// 위쪽 띠(64px, 폰 48px, 아래 선 없음 — 가로 선은 탭 줄 아래 하나): 병원 로고(없으면 31px 기본 그림·병원 이름, HospitalBrand, 사이 11px) | 한국 시각·계정 단추(사이 20px).
// [서비스 이름]과 세로 구분선은 두지 않는다(사용자 결정 2026-10-30).
// 안쪽 감싸개 셋(띠·탭 줄·본문)은 같은 min(89%, 1540px) 가운데(ui-mockb AC-17202.1, 시안 .wrap). 폰은 서랍 없음.
// 시안 B 움직임(ui-mockb AC-17202.8 · AC-17202.9): 뿌리는 ShellRoot(로그인에서 막 들어오면 data-enter 한 번), 본문 안쪽은 ViewStage(탭을 옮기면 data-arrive).
// 마우스 빛(PointerGlow — data-track 카드의 --mx · --my)은 앱 틀에 하나만 둔다
// 넓힘(claim-memo-fit REQ-4801): 뿌리는 이름 붙은 묶음 group/app(이름 없는 group은 안쪽 group-hover를 앱 전체에 걸어 쓰지 않는다).
// 1024px 이상에서 앱 안에 [data-wide-page](메모 칸 등 넓게 쓰는 화면)가 있으면 본문 안쪽만 폭 제한을 풀어 창 폭 · 좌우 24px이 된다. 위쪽 띠·보는 의원 띠·탭 줄은 늘 같은 폭 가운데라 화면마다 옮겨 다니지 않는다(tab-steady AC-17001.1·AC-17001.3).
// 관리자 여부는 계정 메뉴([가입 승인])와 탭 줄에 넘긴다. 탭 줄은 탭 띠 맨 끝의 컨설팅(specs/consulting AC-13201.1)과 [더보기] 판의 입지 분석·컨설팅에만 쓴다(tab-frame REQ-303·304, specs/location AC-7901.1)
// 데스크 계정(desk 참, desk-feedback REQ-6306): 탭 셋·계정 칩 '데스크', 본문은 RoleProvider desk(useDesk 참) + DeskGate(주소마다 본문·막힌 화면·수납일지로 바꾸기).
// desk가 없거나 거짓이면 지금 그대로다(감싸개 없음)
// 관리자만 보는 탭(hiddenTabs, multi-admin AC-7706.3·AC-7706.4): 레이아웃이 관리자가 아닌 원장·데스크에게 넘긴다. 탭 띠·[더보기]에서 빼고(TabBar),
// 숨긴 탭이 있을 때만 TabGate가 본문을 감싸 숨긴 탭 주소를 /dashboard로 보낸다. 데스크 첫 화면은 DeskGate가 숨기지 않은 첫 데스크 탭으로 정한다.
// 없거나 비면 지금 그대로다(TabGate 없음). 본문도 이 목록을 안다(HiddenTabsProvider → useHiddenTabs, kakao-alimtalk AC-11301.1: 환자 탭 도구 줄의 카톡알림)
// 다른 의원 보기(viewing, admin-view REQ-8006, design.md '앱 틀'): 레이아웃이 관리자가 이 브라우저에서 보는 의원을 넘긴다. 있으면
// ① 붙는 묶음 맨 위 띠(ViewBand — 관리자 화면 /admin·/admin/compare·/consulting에서는 그리지 않는다) ② 머리 이름 = 보는 의원(계정 메뉴는 내 메일·내 의원 그대로)
// ③ 탭 띠·[더보기]에서 예약·환자·청구를 뺀다(VIEW_HIDDEN_TABS, [더보기] 안 다른 탭은 그대로) ④ 본문은 ViewGate(그 세 주소는 /dashboard로,
// 그 밖은 ViewingProvider — 관리자 화면은 viewing={null}). 띠가 보이는 동안 본문 건너뛰기 자리는 띠 45px만큼 더 내린다(117 → 162px, 높이 한 곳은 headerSize.ts).
// 없으면(undefined·null) 지금 그대로이고, 보기 쿠키가 남아 있으면 ViewCookieSync가 지우고 한 번 새로 연다(아무것도 그리지 않는다).
// 폰(768px 미만, specs/phone-app): 위쪽 탭 줄 대신 화면 아래 고정 메뉴(TabBar → PhoneBar)이고, 위쪽 띠는 붙지 않고 함께 올라간다(globals.css). 본문은 아래 메뉴 높이(--phone-bar)만큼 더 비운다.
// 폰의 뒤로 가기는 열린 창부터 닫는다(BackCloses — 아무것도 그리지 않는다)
// 관리자(데스크 아님)는 머리 시계 왼쪽에 '보는 의원' 단추(ViewPicker)가 있다
// 저절로 올리기(admin-view REQ-8021): AutoUpload를 늘 그린다(아무것도 그리지 않고, 보는 중·보기 쿠키면 아무 일도 하지 않는다)
// 구글 잇기(spec google-link AC-8540.1): 그 옆에 수납 저절로 넣기(GoogleSheetAuto)·예약 맞춤(GcalSync)도 늘 그린다 — 둘 다 아무것도 그리지 않고 보는 중이면 쉰다
// 리비짓 저절로 넣기(spec revisit-sync AC-9710.1): 그 다음에 RevisitAuto도 늘 그린다 — 아무것도 그리지 않고 보는 중이면 쉰다(원장·데스크 둘 다 돈다)
// 카톡알림 저절로 보내기(spec kakao-alimtalk AC-11312.5): 그 다음에 KakaoAuto도 늘 그린다 — 아무것도 그리지 않고 보는 중이면 쉰다(원장·데스크 둘 다 돈다). 안 켠 의원은 30분에 한 번 설정만 읽는다
// 열린 창 이름(claim-learn AC-9313.5): OpenTabsAnswer도 늘 그린다 — 아무것도 그리지 않고, 다른 창이 물으면 지금 화면의 메뉴 이름만 답한다(비트 연결이 다른 창에 있다는 안내가 어느 창인지 보인다)
// 저절로 청구 점검(spec claim-morning AC-20701.3·AC-20701.5): 내 의원 원장이고 청구 탭이 보이면 ClaimMorning도 그린다 — 아무것도 보이지 않고, 하루 한 번 어제까지 덜 끝난 날을 점검해 둔다
// 공지 확인(spec announce AC-2758.1·AC-2758.7): 데스크가 아니면 그 다음에 AnnounceLive를 그린다 — 켤 때·60초마다 안 읽은 공지를 묻고 탭 숫자를 맞추며
// 안 읽은 공지를 가운데 창으로 띄운다(띄울 글이 없으면 아무것도 그리지 않는다). 보는 중이면 숫자만 맞추고 창은 없다. 데스크는 묻지도 띄우지도 않는다
// 의사랑 자료 불러오기(spec uis-helper 7절): 내 의원 화면이면(데스크 · 보는 중 · 체험판 아님) UisPullProvider가 본문을 싸 탭을 옮겨도 이어진다.
// 그리는 것은 없고, 의사랑 병원이 아니면 아무 일도 하지 않는다. 의원 번호(hospitalId)는 원장일 때만 온다
export function AppShell({
  hospitalId = null,
  hospitalName,
  email,
  isAdmin,
  desk = false,
  hiddenTabs = [],
  viewing = null,
  children,
}: {
  /** 내 의원 번호. 데스크 · 체험판은 없다 */
  hospitalId?: string | null
  hospitalName: string
  email: string
  isAdmin: boolean
  /** 데스크 계정(desk-feedback). 없으면 거짓 */
  desk?: boolean
  /** 관리자만 보는 탭(숨긴 탭, multi-admin). 없으면 빈 목록 */
  hiddenTabs?: readonly MenuPath[]
  /** 관리자가 이 브라우저에서 보는 의원(admin-view). 없으면 null */
  viewing?: Viewing | null
  children: ReactNode
}) {
  const page = desk ? (
    <RoleProvider desk>
      <DeskGate hidden={hiddenTabs}>{children}</DeskGate>
    </RoleProvider>
  ) : (
    children
  )
  const gated = hiddenTabs.length > 0 ? <TabGate hidden={hiddenTabs}>{page}</TabGate> : page
  const body = viewing ? <ViewGate viewing={viewing}>{gated}</ViewGate> : gated
  const own = !desk && !viewing ? hospitalId : null
  const pulled = own === null ? body : <UisPullProvider hospitalId={own}>{body}</UisPullProvider>
  const hidden = viewing ? [...hiddenTabs, ...VIEW_HIDDEN_TABS.filter((path) => !hiddenTabs.includes(path))] : hiddenTabs
  return (
    <ShellRoot className="group/app app-ui flex min-h-dvh flex-col bg-canvas text-ink">
      {/* 평소에는 화면 읽기에만. 키보드 초점이면 왼쪽 위 띠 위에 뜬다(시안 .skip: 위 6px·왼쪽 8px·붙는 묶음 z 10 위).
          not-sr-only가 0으로 돌리는 테두리 두께·안쪽 여백·크기는 초점일 때 다시 준다(같은 변형에서 뒤에 온다) */}
      <a href="#main" className={SKIP_LINK}>
        본문으로 건너뛰기
      </a>
      {!viewing && <ViewCookieSync />}
      <AutoUpload />
      <GoogleSheetAuto />
      <GcalSync />
      <RevisitAuto />
      <KakaoAuto />
      <OpenTabsAnswer />
      {!desk && !viewing && !hidden.includes('/claim') && <ClaimMorning />}
      {!desk && <AnnounceLive viewing={viewing !== null} />}
      <PointerGlow />
      <BackCloses />
      <div data-app-header="" className="sticky top-0 z-10 print:hidden">
        {viewing && <ViewBand viewing={viewing} />}
        <header>
          <div className={`${INNER} flex h-16 items-center justify-between gap-4 max-md:h-12 max-md:gap-2`}>
            <div className="flex min-w-0 items-center gap-2.75 max-md:gap-2">
              {/* 병원 정보에 올린 로고가 있으면 로고, 없거나 다른 의원을 보는 중이면 기본 그림 + 이름(spec header-logo) */}
              <HospitalBrand name={viewing?.name ?? hospitalName} logo={!viewing}>
                {/* 기본 그림은 랜딩·인증 화면과 같은 LogoMark. LogoMark가 정한 고정 두 색(로고 C③)으로 그리고 읽지 않는다 */}
                <LogoMark size={31} className="shrink-0" />
              </HospitalBrand>
            </div>
            <div className="flex shrink-0 items-center gap-5">
              {isAdmin && !desk && <ViewPicker viewing={viewing} />}
              <KstClock />
              <AccountMenu email={email} hospitalName={hospitalName} isAdmin={isAdmin} desk={desk} />
            </div>
          </div>
        </header>
        <TabBar desk={desk} isAdmin={isAdmin} hidden={hidden} />
      </div>
      {/* 건너뛰기 링크가 가리키는 본문. 초점을 받을 수 있게 tabIndex -1(Tab 차례에는 들지 않는다).
          옮겨도 첫 줄이 붙는 묶음에 가리지 않게 scroll-margin = 묶음 높이: 띠 64 + 탭 줄 53(52 + 아래 선 1) = 117px,
          768px 미만은 띠 48 + 53 = 101px. 코드로 옮긴 초점이라 본문 둘레 초점 고리는 그리지 않는다(건너뛰기 링크 자신의 고리는 그대로) */}
      <main
        id="main"
        tabIndex={-1}
        className={viewing ? `${MAIN_CLASS} group-has-[[data-view-band]]/app:scroll-mt-40.5` : MAIN_CLASS}
      >
        <ViewStage
          desk={desk}
          isAdmin={isAdmin}
          hidden={hidden}
          className={`${INNER} pt-6 lg:group-has-[[data-wide-page]]/app:w-full lg:group-has-[[data-wide-page]]/app:px-6 pb-12 max-md:pt-4 max-md:pb-8 print:w-full print:p-0`}
        >
          <HiddenTabsProvider hidden={hiddenTabs}>{pulled}</HiddenTabsProvider>
        </ViewStage>
      </main>
    </ShellRoot>
  )
}
