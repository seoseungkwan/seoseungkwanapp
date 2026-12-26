// 앱 화면 공통 모양 — docs/UI_GUIDE.md '공통 모양'(단추·글자 단추·입력·칩·표·패널·떠 있는 층)을 Tailwind 클래스 묶음 ds로 (ADR-015·ADR-019, b2b-redesign REQ-204).
// 색·글자·모서리·그림자는 globals.css @theme 토큰만 쓴다(기본 색 팔레트는 지웠다. 기본 단추 글자는 text-on-action, 밝은 채움 위 글자는 text-surface).
// 빛결 나이트(ui-glow design.md §5, ADR-093): 앱은 어두운 화면이다. 올림 바탕은 raised, 초점 · 기본 단추 올림에는 빛(shadow-glow)이 붙는다.
// 시안 B(ui-mockb design.md §3, ADR-094): 단추 · 입력 바탕 field, 올림 hover, 꼬리표 tag, 나눔 단추 홈 well. 빛줄기 · 마우스 빛 같은 장식은 class가 아니라 data-* 표시(globals.css)다.
// 어두운 데서 뒤집히는 짝(bg-ink 바탕 · 밝은 채움 없는 text-surface 등)은 darkRules.ts가 잡는다
// Tailwind는 소스 글자에서 클래스 이름을 찾는다 → 이름은 늘 통째로 적는다(조각을 이어 붙여 만들지 않는다).
// 같은 속성의 클래스를 한 요소에 둘 겹치면 어느 쪽이 이길지 모른다 → 크기·종류가 다르면 묶음을 따로 둔다(button.primary / primarySmall)

// 초점(키보드): 2px accent 고리, 2px 띄움 + 빛(ui-glow AC-17106.2). 모든 조작 요소 공통
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:shadow-glow'

// 막힘(disabled·aria-disabled 준비 전): 40% 흐림 + not-allowed 커서. 올림 변화는 각 묶음이 not-disabled:not-aria-disabled:로만 준다
const disabled =
  'disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40'

// 짧은 반응(ui-90 REQ-406, UI_GUIDE '단추'·'움직임'): 색 150ms(transition 기본값). 단추는 막히지도 기다리지도 않을 때만 누름 96.8%(시안 B scale(.968))
const dsPress = 'transition not-disabled:not-aria-disabled:not-aria-busy:active:scale-[.968]'
// 기다림(누른 뒤 답을 기다리는 동안): disabled가 아니라 aria-busy="true" → 60% 흐림 + progress 커서(막힘 40%와 겹치지 않는다).
// 기다리는 동안 다시 누름을 무시하는 것은 화면의 누름 처리 함수가 맡는다
const dsBusy = 'aria-busy:cursor-progress aria-busy:opacity-60'

// ── 옛 모양 묶음 ui: 옛 빈 자리 한 파일(components/dashboard/DashboardEmpty.tsx, 지금 그리는 화면 없음)이 쓰는 세 키만 남긴다. 값은 한 글자도 바꾸지 않는다.
// 값이 globals.css @theme의 옛 별칭(모서리 card·글자 panel)을 쓴다 — 그 파일을 지우는 명세에서 별칭과 함께 지운다 (b2b-redesign design.md '대시보드 본문 빼기')
export const ui = {
  // 빈 안내 상자: 흰 바탕·1px 선, 안쪽 24px(폰 20px 16px)
  card: 'rounded-card border border-line bg-surface p-6 max-md:px-4 max-md:py-5',
  // 패널: 안쪽 18px(아래 16px)
  panel: 'flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface px-4.5 pt-4.5 pb-4',
  panelTitle: 'text-panel font-semibold text-ink',
} as const

// ── 공통 모양 ds (b2b-redesign REQ-204, design.md '공통 모양 옮기기', docs/UI_GUIDE.md '공통 모양'). 옛 빈 자리 한 파일 밖의 앱 화면(대시보드 두 폴더 포함)·차트·미리보기는 ds만 쓴다.
// 토큰 클래스만 쓴다: 모서리 rounded-control(4px)·rounded-float(8px, 떠 있는 층), 그림자 shadow-float(층에만), 글자 11단계(글자색은 muted 이상, faint 글자 없음),
// 간격은 단계 0·0.5·1·1.5·2·3·4·5·6·8·12·16·24와 px뿐이다(classes.test.ts AC-204.6 규칙 시험). 넘침 자르기는 overflow-clip.
// 표의 tdNum·check는 아직 쓰는 화면이 없다 — 다음 대시보드 명세가 쓴다(차트 부품과 같다). button.ghost는 오류 화면 [로그아웃]이 쓴다(ui-90 TASK-8)

// 단추 공통: control 모서리, 1px 테두리(색은 종류마다), 가운데 정렬, 사이 8px, 줄바꿈 없음, 늘 붙은 그림자 없음(초점 · 올림 빛만), 짧은 반응·기다림 모양.
// 굵기·높이·좌우 여백은 크기·종류 묶음이 하나씩만 준다(같은 속성 클래스가 겹치지 않게). flex 크기는 놓는 자리가 정한다
const dsButtonBase = `inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control border ${focusRing} ${disabled} ${dsPress} ${dsBusy}`
// 시안 B(ui-mockb design.md §3): 기본 36px·좌우 14px·13px 600 / 작은 · compact 30px·좌우 10px / 큰 44px·좌우 20px·body 600 / 글자만 작은 30px·좌우 8px. 휴대폰은 모두 44px
const dsSize = 'h-9 px-3.5 text-small font-semibold max-md:h-11'
const dsSizeSmall = 'h-7.5 px-2.5 text-small font-semibold max-md:h-11'
const dsSizeSmallBold = 'h-7.5 px-2.5 text-small font-semibold max-md:h-11'
const dsSizeGhost = 'h-7.5 px-2 text-small font-semibold max-md:h-11'
const dsSizeLarge = 'h-11 px-5 text-body font-semibold max-md:h-11'
// 올림 색은 막히지 않았을 때만. 기본 단추는 action 바탕 + on-action 글자(4.5:1 이상) → 올림 action-hover + 빛 + 1px 위로(빛줄기는 화면이 다는 data-sheen),
// 보조 · 위험 · 구글은 field 바탕 · line-strong 테두리 → 올림 hover 바탕 · accent-rim 테두리 · 강조 글자(시안 B)
const dsPrimaryTone =
  'border-transparent bg-action text-on-action not-disabled:not-aria-disabled:hover:bg-action-hover not-disabled:not-aria-disabled:hover:shadow-glow not-disabled:not-aria-disabled:hover:-translate-y-px'
const dsDangerSolidTone =
  'border-transparent bg-negative text-surface not-disabled:not-aria-disabled:hover:shadow-glow not-disabled:not-aria-disabled:hover:-translate-y-px'
const dsSecondaryTone =
  'border-line-strong bg-field text-ink not-disabled:not-aria-disabled:hover:border-accent-rim not-disabled:not-aria-disabled:hover:bg-hover not-disabled:not-aria-disabled:hover:text-accent'
const dsAccentOutlineTone = 'border-accent bg-field text-accent not-disabled:not-aria-disabled:hover:bg-accent-soft'
const dsGhostTone = 'border-transparent text-ink-2 not-disabled:not-aria-disabled:hover:bg-hover not-disabled:not-aria-disabled:hover:text-accent'
const dsDangerTone = 'border-line-strong bg-field text-negative not-disabled:not-aria-disabled:hover:border-accent-rim not-disabled:not-aria-disabled:hover:bg-hover'

// 꼬리표(시안 B .tag): 테두리 없음·12px 500·4px 8px·모서리 5px·아이콘과 글자 사이 4px
const dsChipBase = 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-tag px-2 py-1 text-caption font-medium'

// 표 몸 칸: 44px·아래 1px line·좌우 14px(첫 칸 왼쪽·끝 칸 오른쪽 24px = 카드 안쪽), 줄바꿈 없음
const dsCell = 'h-11 whitespace-nowrap border-b border-line px-3.5 first:pl-6 last:pr-6'

export const ds = {
  focusRing,

  button: {
    primary: `${dsButtonBase} ${dsSize} ${dsPrimaryTone}`,
    primarySmall: `${dsButtonBase} ${dsSizeSmall} ${dsPrimaryTone}`,
    primaryLarge: `${dsButtonBase} ${dsSizeLarge} ${dsPrimaryTone}`,
    secondary: `${dsButtonBase} ${dsSize} ${dsSecondaryTone}`,
    secondarySmall: `${dsButtonBase} ${dsSizeSmall} ${dsSecondaryTone}`,
    danger: `${dsButtonBase} ${dsSize} ${dsDangerTone}`, // 확인 창 [거절]
    accentOutlineSmall: `${dsButtonBase} ${dsSizeSmallBold} ${dsAccentOutlineTone}`, // 관리자 [승인]
    ghost: `${dsButtonBase} ${dsSize} ${dsGhostTone}`, // 글자만 기본 — 오류 화면 [로그아웃]
    ghostSmall: `${dsButtonBase} ${dsSizeGhost} ${dsGhostTone}`, // 승인 대기 위 줄 [로그아웃]
    googleLarge: `${dsButtonBase} ${dsSizeLarge} ${dsSecondaryTone}`, // [구글로 시작하기] — 안에 GoogleMark 18. 로그인 카드만 쓴다(dashboard-ux AC-2707.5)
    secondaryLarge: `${dsButtonBase} ${dsSizeLarge} ${dsSecondaryTone}`, // 보조 큰 단추(보조 색 × 큰 크기, dashboard-ux AC-2707.5): 연결 확인·로그인으로 같은 일반 용도
    // 지우기 확인(예약 [지우기], ui-glow AC-17106.1): primary 크기 · 글자 · 누름 · 기다림에 negative 채움 + 흰 글자(밝은 채움 위 --surface 9.49:1)
    dangerSolid: `${dsButtonBase} ${dsSize} ${dsDangerSolidTone}`,
    // 작은 보조 단추(시안 B .compact): 30px·좌우 10px
    compact: `${dsButtonBase} ${dsSizeSmall} ${dsSecondaryTone}`,
  },

  // 그림 단추(시안 B .icon-btn): 33×33·투명 → 올림 hover 바탕 · 강조 글자. 안에 그림 하나와 aria-label
  iconButton: `inline-flex size-8.25 shrink-0 cursor-pointer items-center justify-center rounded-control border border-transparent text-ink-2 not-disabled:not-aria-disabled:hover:bg-hover not-disabled:not-aria-disabled:hover:text-accent ${focusRing} ${disabled} ${dsPress} ${dsBusy} max-md:size-11`,

  // 글 링크(시안 B .link): 강조 13px 600·5px 3px → 올림 밑줄(4px 띄움)
  link: `inline-flex cursor-pointer items-center gap-1 rounded-control px-0.75 py-1.25 text-small font-semibold text-accent underline-offset-4 transition not-disabled:not-aria-disabled:hover:underline ${focusRing} ${disabled}`,

  // 글자 단추·링크: 바탕 없음·accent·body 500 → 올림 밑줄(아래 4px), 색 150ms(transition). 휴대폰은 44px 높이.
  // 글자 크기 · 굵기는 화면 여러 곳이 .replace로 바꿔 쓰므로 그대로 둔다(시안 B 글 링크 모양은 ds.link)
  textButton: `inline-flex cursor-pointer items-center gap-1 rounded-control text-body font-medium text-accent underline-offset-4 transition not-disabled:not-aria-disabled:hover:underline ${focusRing} ${disabled} max-md:min-h-11`,

  // 칸 하나: 이름 → 입력(사이 6px). 이름 줄은 이름(label) + 필수·선택(labelHint)
  field: 'flex flex-col gap-1.5',
  label: 'flex items-baseline gap-1.5 text-small font-semibold text-ink',
  labelHint: 'text-caption font-normal text-muted',
  // 입력란(시안 B): 최소 35px·7px 10px·field·1px line-strong·모서리 6px·body(휴대폰 44px · 16px `text-lead`, 아이폰 확대 방지) → 올림 muted 테두리,
  // 초점 2px 강조 테두리 3px 띄움, 오류 negative. 'max-md:h-11 '은 여러 줄 칸이 .replace('h-11 ', '')로 높이를 뗀다
  input: `min-h-[35px] w-full min-w-0 rounded-input border border-line-strong bg-field px-2.5 py-1.75 text-body text-ink placeholder:text-muted not-disabled:hover:border-muted focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-accent aria-invalid:border-negative ${disabled} max-md:h-11 max-md:text-lead`,
  // 읽기 전용 칸: 44px 이상·canvas·1px line·ink-2. 안에 아이콘 + 테두리 없는 칸(또는 글자)을 둔다
  readonly:
    'flex min-h-11 w-full min-w-0 items-center gap-2 rounded-control border border-line bg-canvas px-3 py-1.5 text-body text-ink-2 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent max-md:text-lead',
  help: 'text-caption text-muted',
  fieldError: 'text-caption font-medium text-negative',

  // 체크 상자: 16px·네모(rounded-none — 7px 모서리면 16px 칸이 동그라미처럼 보인다, ui-glow TASK-15)·1px line-strong → 체크하면 accent 바탕 + 흰 체크(checkboxMark).
  // <span class={checkboxWrap}><input class={checkbox} /><svg class={checkboxMark} /></span> — 체크 그림은 input 바로 뒤(peer)
  checkbox: `peer size-4 shrink-0 cursor-pointer appearance-none rounded-none border border-line-strong bg-surface checked:border-accent checked:bg-accent aria-invalid:border-negative ${focusRing} ${disabled}`,
  checkboxWrap: 'relative inline-flex size-4 shrink-0',
  checkboxMark: 'pointer-events-none absolute inset-0 hidden size-4 text-surface peer-checked:block',

  chip: {
    neutral: `${dsChipBase} bg-tag text-ink-2`, // 준비 중·추정·예시
    accent: `${dsChipBase} bg-accent-soft text-accent`, // 미리보기 "예시 숫자"
    positive: `${dsChipBase} bg-positive-soft text-positive`, // 승인됨·확정됨
    negative: `${dsChipBase} bg-negative-soft text-negative`, // 승인되지 않음
    warning: `${dsChipBase} bg-warning-soft text-warning`, // 승인 대기·살펴볼 것
  },

  // 패널: surface·1px line·카드 모서리(rounded-card, ui-glow AC-17106.3)·그림자 없음. 안쪽은 머리(panelHead)와 몸(panelBody)이 준다
  panel: 'min-w-0 rounded-card border border-line bg-surface',
  // 머리 줄(시안 B): 제목(panelTitle) 왼쪽 · 보조 글(count) 오른쪽. 최소 30px·좌우 24px·위 22px(휴대폰 16·12)
  panelHead: 'flex min-h-7.5 items-center justify-between gap-3 px-6 pt-5.5 max-md:px-4 max-md:pt-3',
  panelTitle: 'text-card-title font-semibold text-ink',
  count: 'whitespace-nowrap text-small text-muted',
  // 몸(시안 B): 좌우 24px·위 17px·아래 22px(휴대폰 16·8·16)
  panelBody: 'px-6 pt-4.25 pb-5.5 max-md:px-4 max-md:pt-2 max-md:pb-4',

  // 표(시안 B): 감싸개가 옆으로 밀린다. 머리 40px(field 바탕 · ink-2 13px 500 · 아래 선), 몸 44px(ink), 칸 좌우 14px(끝 칸 24px), 줄 올림 hover, 마지막 줄 아래 선 없음.
  // 줄무늬·모서리·바깥 테두리가 없다
  table: {
    wrap: 'relative min-w-0 overflow-x-auto',
    table: 'w-full border-collapse text-small',
    th: 'h-10 whitespace-nowrap border-b border-line bg-field px-3.5 text-left font-medium text-ink-2 first:pl-6 last:pr-6',
    row: 'hover:bg-hover last:*:border-b-0',
    td: `${dsCell} text-ink`,
    tdSub: `${dsCell} text-ink-2`, // 보조 칸(규격·시각)
    tdNum: `${dsCell} text-right tabular-nums text-ink`, // 숫자 칸
    check: 'h-11 w-10 whitespace-nowrap border-b border-line pr-1 pl-6', // 체크 칸(늘 첫 칸)
    // 빈 탭: 칸 전체를 잇는 한 줄(48px·muted·줄바꿈 허용). 늘 마지막 줄이라 아래 선이 없다
    emptyRow: 'h-12 px-6 text-muted',
  },

  // 떠 있는 층(계정 메뉴·확인 창): float 모서리(시안 B 14px)·line-strong 테두리. 그림자는 여기(와 툴팁 · tone.toast)에만.
  // 안쪽 여백은 놓는 자리가 준다(메뉴 · 툴팁 · 창마다 다르다)
  layer: 'rounded-float border border-line-strong bg-surface shadow-float',

  // 기간 단추 묶음(dashboard-ux AC-2703.2·AC-2707.4, 시안 .seg): 대시보드 추이 빠른 단추·통계 기간 고르기가 같이 쓴다. 값은 통계 기간 고르기 단추 그대로다.
  // 묶음 32px(테두리 포함)·4px·1px line-strong, 휴대폰은 전체 폭 칸 나눔(칸 수 max-md:grid-cols-N은 단추 수에 맞춰 놓는 자리가 준다)·단추마다 44px.
  // 눌린 것(aria-pressed) accent-soft · accent-strong 600. 올림 바탕만 짧게 바뀌고(transition), 눌린 단추에는 transition이 없어 눌린 표시가 바로 바뀐다
  // 시안 B(.seg): 홈(well · 1px line · 모서리 8px · 안 3px · 사이 2px) 안 알약(28px · 모서리 5px · 13px). 눌린 것 accent-soft · 강조 600, 안 눌린 것 muted → 올림 hover
  segment: {
    group: 'inline-flex shrink-0 gap-0.5 rounded-seg border border-line bg-well p-0.75 max-md:grid max-md:w-full',
    button:
      'h-7 cursor-pointer rounded-tag px-3.25 text-small focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-md:h-11 max-md:px-1',
    on: 'bg-accent-soft font-semibold text-accent',
    off: 'font-medium text-muted transition hover:bg-hover',
  },

  // 나눔 단추(시안 B .seg) 새 이름: 홈(track) · 알약(item) · 눌린 것(on) · 안 눌린 것(off). 값은 segment와 같은 모양
  seg: {
    track: 'inline-flex shrink-0 gap-0.5 rounded-seg border border-line bg-well p-0.75 not-print:max-md:shrink not-print:max-md:flex-wrap',
    item: 'h-7 cursor-pointer rounded-tag px-3.25 text-small whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-md:h-11',
    on: 'bg-accent-soft font-semibold text-accent',
    off: 'font-medium text-muted transition hover:bg-hover',
  },

  // 작은 탭(시안 B .subtabs): 줄 아래 line-strong 선, 탭 34px · 모서리 10px · 14px 600 · 이름 옆 작은 수(muted 12px 500), 눌린 것 accent-soft + 강조
  tabs: {
    pill: {
      row: 'flex flex-wrap items-center gap-1.5 border-b border-line-strong pb-2.75',
      item: 'inline-flex h-8.5 cursor-pointer items-center gap-1.75 rounded-tile px-3.25 text-body font-semibold text-ink-2 transition hover:bg-field focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-md:h-11',
      on: 'bg-accent-soft text-accent',
      count: 'text-caption font-medium text-muted',
    },
  },

  // 카드 테두리 뜻(시안 B --frame): 좋음 · 나쁨 · 주의. ds.panel · ds.metric의 border-line 자리에 둔다
  edge: {
    positive: 'border-positive-edge',
    negative: 'border-negative-edge',
    attention: 'border-warning-edge',
  },

  // 숫자 카드(시안 B .metric): 모서리 10px · 안 20px clamp(14px,1.4vw,25px) · 1px 테두리(plain line / featured accent-rim / edge.*). 바탕 빛은 data-featured, 마우스 빛은 data-track
  metric: {
    card: 'relative min-w-0 rounded-tile border bg-surface px-[clamp(14px,1.4vw,25px)] py-5',
    plain: 'border-line',
    featured: 'border-accent-rim',
    label: 'flex items-center gap-1.75 text-body font-medium text-ink-2',
    // 숫자 글자색은 numberPlain(ink) 또는 numberFeatured(강조) 하나만 붙인다 — 같은 속성 클래스를 겹치지 않게
    number: 'mt-2 mb-1.5 whitespace-nowrap text-metric font-semibold',
    numberPlain: 'text-ink',
    numberFeatured: 'text-accent',
    unit: 'ml-0.5 text-body font-medium',
    sub: 'text-small text-muted',
  },

  // 목록 줄(시안 B): 10px 0 · 아래 line 선 · 올리면 hover · 왼쪽 굵은 이름 · 오른쪽 muted 값
  listLine: {
    row: 'flex items-center justify-between gap-3 border-b border-line py-2.5 transition last:border-b-0 hover:bg-hover',
    name: 'min-w-0 font-semibold text-ink',
    value: 'shrink-0 text-muted',
  },

  // 생각 상자(시안 B .insight): q-bg 바탕 · q-edge 테두리 · 카드 모서리 · 11px 15px · 500
  insight: 'rounded-card border border-q-edge bg-q-bg px-3.75 py-2.75 font-medium text-q-ink',

  // 어두운 갈음 표(ui-glow design.md §5, AC-17106.5): 어두운 데서 옛 bg-ink 자리를 갈음하는 모양 여섯. 크기 · 자리 · fixed · z-* · 모서리는 놓는 자리가 그대로 준다.
  // 밝은 울타리(data-paper) 안의 bg-ink는 밝은 값이라 그대로 둔다
  tone: {
    scrim: 'bg-canvas/60', // 가림막(확인 창 · 판 뒤) — 옛 bg-ink/36. 흐림은 data-scrim(시안 B)
    scrimSoft: 'bg-canvas/56', // 옅은 가림막 — 옛 bg-ink/20 · bg-ink/18
    toast: 'border border-line-strong bg-raised text-ink shadow-float', // 떠 있는 작은 칸(알림 · 팁 · 짧은 알림) — 옛 bg-ink text-surface shadow-float
    on: 'border-accent-rim bg-accent-soft font-semibold text-accent-strong', // 켜짐(눌린 고르기 단추) — 옛 border-ink bg-ink text-surface
    badge: 'border border-line-strong bg-raised text-ink', // 글자 표지(번호 · 글자 동그라미) — 옛 bg-ink text-surface
    mark: 'bg-ink-2', // 표시 선(목표 선 · 기준 선) — 옛 bg-ink
  },

  // 막대 그래프를 감싸는 칸(dashboard-ux AC-2707.4): 칸이 날짜 글자보다 좁아도 글자가 오른쪽으로 넘쳐 휴대폰 쪽이 옆으로 밀리지 않게 한다(tab-frame AC-311.7).
  // 대시보드 추이와 통계 탭 그래프(stats/sections/parts.tsx CHART_NO_SIDE_SCROLL)가 같이 쓴다
  chartNoSideScroll: 'relative [&_.text-center]:flex [&_.text-center]:flex-col [&_.text-center]:items-center [&_table]:right-0',
} as const
