// 앱 틀 붙는 묶음(위쪽 띠 + 탭 줄, AppShell [data-app-header])의 높이 (ui-mockb AC-17202.1).
// 위쪽 띠 64px + 탭 줄 53px(52 + 아래 선 1) = 117px. 다른 의원 보는 중 띠(ViewBand, 관리자 화면 밖)가 있으면 45px(44 + 아래 선 1) 더해 162px.
// 머리 묶음 아래 붙는 띠 · 건너뛰기 자리 · 화면 높이 셈은 모두 이 값에서 나온다(옛 머리 57 + 45 = 102px · 띠 있으면 147px 값을 쓰지 않는다).
// Tailwind는 소스 글자에서 class 이름을 찾으므로 붙는 자리는 셈하지 않고 class 글로 적는다 — headerSize.test가 이 숫자와 class 글 · 쓰는 곳의 값이 맞는지 본다
export const APP_HEADER_PX = 117
export const VIEW_BAND_PX = 45

/** 머리 묶음 바로 아래 붙는 자리(sticky top): 117px, 보는 중 띠가 있으면 162px.
 *  폰(768px 미만)은 위쪽 띠가 붙지 않아 화면 맨 위(0)이고, 보는 중 띠가 있을 때만 띠 45 + 위쪽 띠 48 = 93px이다(specs/phone-app AC-19305.2) */
export const UNDER_HEADER = 'top-29.25 group-has-[[data-view-band]]/app:top-40.5 max-md:top-0 max-md:group-has-[[data-view-band]]/app:top-23.25'
