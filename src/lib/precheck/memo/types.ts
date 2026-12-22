import type { LineHint, Tables, Visit } from '@/types/precheck'

// 청구메모 모양(precheck TASK-14). 원본(양지바른 사전점검 seoseungkwan/shared@2a1069b)의 설정 모양 + 시술별 약(design.md 19-3)

/** 원본 TPL 칸. 칸의 뜻과 허용 값은 phrases.ts의 validate(원본 claim_hospital_settings)가 정한다 */
export type PhraseTemplates = {
  sideRuleVersion?: number
  main?: string
  mainCentral?: string
  mainPeripheral?: string
  mainCentralCodes?: string
  mainPeripheralCodes?: string
  cpb?: string
  snb?: string
  sentence?: string
  ara?: string
  klg?: string
  iaAra?: string
  iaEtc?: string
  ts?: string
  /** 건초내주사로 알아볼 차트 말(쉼표로, 500자까지). 비면 지금 말(TS_WORDS_FALLBACK)이다(claim-learn REQ-9308) */
  tsWords?: string
  itv?: string
  ia2?: string
  twoSiteRules?: string
  intervalCodes?: string
  lidoCodes?: string
  intervalDays?: number
  reasonPriority?: string
  sideAuto?: string
  sideQuantity?: string
  sideOmit?: string
  sideByCode?: Record<string, string>
  procedureTypes?: Record<string, string>
  sideKeep?: string
  rename?: string
  icnb?: string
  byRegion?: Record<string, string>
  byProc?: Record<string, string>
  splitEach?: boolean
  /** 같은 틀 시술은 한 문장으로(memo-periph REQ-16302). 없으면 거짓(시술마다 문장) */
  joinSameFrame?: boolean
  /** {시술}에 넣을 것(memo-code-text REQ-16406): 없거나 auto는 좌우 · 레벨 칸이 함께 있을 때만 메모 이름, name은 늘 메모 이름, line은 늘 차트 줄 그대로 */
  procToken?: 'auto' | 'name' | 'line'
  /** 화면의 자동 채움 단추 가운데 숨긴 것(REQ-16407). 메모 글에는 쓰지 않는다 */
  hiddenTokens?: string[]
  mark?: string
  fixedPhrases?: { token: string; text: string; on?: boolean }[]
  siteNames?: Record<string, string>
  sideStyle?: string
  drugWrap?: string
  drugQty?: boolean
  drugUnit?: string
  drugLocal?: boolean
  kneeSetSkipIa?: boolean
  splitCpb?: boolean
  splitSnb?: boolean
  sideMode?: string
  sideSpread?: string
  cartilageSideLang?: string
  drugNames?: Record<string, string>
  drugUnlistedOther?: boolean
  lineJoin?: string
  /** 빈 줄 모양(lineGap.ts LINE_GAPS, memo-blank-choice). 없으면 region */
  lineGap?: string
  guides?: string
  levelSep?: string
  /** 레벨 글자를 숫자에 붙여 쓴다(`MBB L 4,5` → `MBB L4,5`, claim-memo-tune REQ-9402). 원본에 없는 칸이고 없으면 끔이다 */
  levelTight?: boolean
  /** 부위로 알아볼 차트 말(claim-memo-tune REQ-9420). 원본에 없는 칸이고 없거나 빈 목록이면 지금 그대로다 */
  siteWords?: SiteWord[]
  /** 건초내주사 부위가 둘 이상이면 부위마다 한 줄(claim-memo-tune REQ-9420). 원본에 없는 칸이고 없으면 끔이다 */
  tsEach?: boolean
  __labels?: Record<string, string>
  __catalog?: unknown
  __codeHistory?: unknown
}

/** 부위로 알아볼 차트 말 한 줄(claim-memo-tune REQ-9420, design.md 14-2). 원본에 없는 칸이고 병원 설정 글뿐이다(환자 자료 없음) */
export type SiteWord = {
  /** 이 줄을 쓰는 처방코드(1개 이상. 화면은 대문자로 둔다, 엔진은 대소문자 없이 견준다) */
  codes: string[]
  /** 차트 말(1~30자). chart.ts wordRe 규칙으로 찾는다 */
  word: string
  /** 부위 열쇠(REGION 12개) */
  site: string
  /** 메모에 쓸 글(1~30자, `{`·`}` 없음). 없으면 부위 영어 이름(RG_EN) */
  text?: string
}

/** 원본 CODEMAP 한 줄 */
export type MemoCode = {
  n: string
  k: string
  rg: string | null
  memo?: string
  add?: boolean
  cartilage?: boolean
  cartilageMemo?: string
  displayName?: string
  bitActive?: boolean
  bitName?: string
  bitKind?: string
  standardCode?: string
  steroid?: boolean
  localAnesthetic?: boolean
  carm?: boolean
  injectionDrug?: boolean
  pendingReview?: boolean
  templateKey?: string
}

/** 약을 넣는 자리: 시술 뒤(틀의 {약제} 자리, 없으면 {시술} 바로 뒤) · 끝맺음 뒤(그 줄 맨 끝) · 따로 한 줄 */
export type DrugPlace = 'afterProc' | 'afterEnding' | 'ownLine'
/** 한 시술에서 약 하나를 어떻게 할지. label은 메모에 쓰는 표기(없으면 약 이름). 빼기에는 자리가 없다 */
export type DrugChoice = { use: 'include' | 'exclude'; place?: DrugPlace; label?: string }
/** 시술(원본 procKeys, 대문자 코드) → 약 이름(CODEMAP의 n) → 넣기·빼기. 없는 칸은 아직 정하지 않은 것이다(design.md 19-4) */
export type ProcedureDrugs = Record<string, Record<string, DrugChoice>>

/** 원본에 없는 메모 규칙(memo-settings design.md §1). 칸이 없으면 괄호 안 값이다 */
export type MemoRules = {
  /** 시술 2개 이상인 날, 넣기인 시술이 하나뿐이면 그 시술 줄에 약을 넣는다(없으면 true, REQ-3002) */
  singleOwnerDrug?: boolean
  /** IA·건초내주사 줄의 {부위}에 차트 좌우를 쓴다(없으면 false, AC-3003.1) */
  iaSide?: boolean
  /** 무릎 세트 날에 IA 줄에 놓을 약이 있으면 IA 줄을 쓴다(없으면 false, AC-3003.2) */
  kneeSetIaWithDrug?: boolean
  /** 코드(대문자) → 줄 순서 1~999. 번호 있는 코드의 줄이 먼저 온다(없으면 차트 순서, REQ-3005) */
  order?: Record<string, number>
  /** 고친 메모를 저절로 학습한다(후보·승격, 없으면 true, claim-memo-tune REQ-9415). 끄면 새로 배우기만 멈추고 이미 있는 학습은 그대로 쓴다 */
  autoLearn?: boolean
}

/** 차트 줄임말 한 줄(clinic-profile REQ-6612): 차트에 term으로 적으면 target으로 읽는다. 앞뒤 빈칸 없는 1~40자 */
export type ChartWord = { term: string; target: string }

/** 학습 할 일(claim-learn design.md 2절): 줄 바꿈 · 줄 더함 · 줄 뺌 */
export type LearnKind = 'replace' | 'add' | 'remove'
/** 학습을 쓸 조건. 칸이 비면 그 조건은 꺼짐이고, 켠 조건이 모두 맞을 때만 쓴다(AC-9302.3) */
export type LearnWhen = {
  /** 처방 코드(대문자) */
  codes: string[]
  /** 부위 키(Region: lumbar·knee…) */
  regions: string[]
  /** 사람이 칸에 쓴 차트 말. 0~5개, 말마다 1~20자 */
  chartWords: string[]
  /** 함께 한 다른 처방 코드(대문자) */
  withCodes: string[]
  /** 진료의 코드 */
  doctors: string[]
  /** 처방 코드·부위를 그 줄의 줄 정보(LineFact)로 본다(claim-memo-tune REQ-9405). 칸이 없으면 진료 전체로 본다 */
  line?: true
}
/**
 * 학습 하나(claim-learn design.md 2절 '학습 모양'). 환자 이름·차트번호·진료 날짜·차트 원문은 없다.
 * from·after는 엔진 줄에서 그 진료 값을 {좌우}·{레벨}·{부위}로 바꾼 줄 틀이고, to는 새 문장 틀이다.
 * used·miss·off는 claim-memo-tune(design.md 2절)이 더한 칸이고 없으면 옛 뜻이다(마지막 쓴 날 = 만든 날, 잇달아 고침 0, 꺼진 까닭 없음)
 */
export type LearnRule = {
  /** 'l' + 소문자 16진수 8자 */
  id: string
  /** 1~40자 */
  name: string
  kind: LearnKind
  /** replace·remove: 줄 틀(1~300자). add: '' */
  from: string
  /** replace·add: 새 문장 틀(1~300자). remove: '' */
  to: string
  /** add만: 앞 줄 틀(0~300자). 그 밖은 '' */
  after: string
  when: LearnWhen
  on: boolean
  /** 남은 확인 0~3 */
  left: number
  /** 만든 날 YYYY-MM-DD(한국 날짜) */
  made: string
  /** 마지막 쓴 날 YYYY-MM-DD(한국 날짜, 저장한 날이지 진료 날이 아니다. REQ-9406) */
  used?: string
  /** 잇달아 고침 1(0은 칸 없음). 2가 되면 꺼지고 칸을 지운다(REQ-9406) */
  miss?: 1
  /**
   * 꺼진 까닭(on: false와 함께): 'edited' = 잇달아 고침으로 꺼짐(REQ-9406) · 'reverted' = 원래 글로 되돌려 꺼짐(REQ-9416).
   * 90일 쉼은 셈으로만 정하고 칸에 두지 않는다
   */
  off?: 'edited' | 'reverted'
}
/**
 * 후보 하나(claim-memo-tune design.md 2절): 한 번 본 고침. 학습과 같은 모양에 처음 본 날만 있고 메모에 쓰지 않는다.
 * 환자 이름·차트번호·내원번호·진료 날짜·차트 원문·메모 글은 없다
 */
export type LearnWait = {
  /** 'w' + 소문자 16진수 8자 */
  id: string
  /** 1~40자 */
  name: string
  kind: LearnKind
  /** 칸 규칙은 학습(LearnRule)과 같다 */
  from: string
  to: string
  after: string
  when: LearnWhen
  /** 처음 본 날 YYYY-MM-DD(한국 날짜, 저장한 날) */
  made: string
}

/**
 * 병원 문구 값(claim_hospital_settings.phrases): 원본 설정 모양 + 시술별 약 + 메모 규칙 + 차트 줄임말(100줄까지, 없으면 빈 표)
 * + 학습(300개까지)과 처음 학습에서 확인한 종류 열쇠(2000개까지, 열쇠마다 120자까지, claim-learn design.md 2절)
 * + 후보(100개까지, claim-memo-tune design.md 2절)
 */
export type Phrases = {
  TPL: PhraseTemplates
  CODEMAP: Record<string, MemoCode>
  CODEMAP_DEL: string[]
  procedureDrugs: ProcedureDrugs
  memoRules?: MemoRules
  chartWords?: ChartWord[]
  learned?: LearnRule[]
  learnKinds?: string[]
  learnWait?: LearnWait[]
}

export type PhraseError = { path: string; message: string }
export type PhraseCheck = { ok: true; value: Phrases } | { ok: false; errors: PhraseError[] }
/** 원본 diff 한 줄 */
export type PhraseDiffRow = { path: string; label: string; before: string; after: string }
export type PhraseDiff = PhraseDiffRow[]

/** 문구 사전(원본 NEW_MEDICORE_DICTIONARY에서 메모가 읽는 칸): 줄임말과 생략 규칙. 원본은 병원 PC에 둔다 */
export type MemoDictionary = {
  aliases: { id?: string; kind: string; term: string; target: string }[]
  omissions: { dropRootEpi: boolean; dropShoulderAnbWithCervicalMbb: boolean }
}

/** 약 역할(clinic-profile design.md 10절, drugRoles.ts의 DrugRole + 'none'). 메모는 연골주사 역할만 읽는다 */
export type MemoDrugRole = 'steroid' | 'localAnesthetic' | 'cartilage' | 'none'

/**
 * 메모가 읽는 표: 점검 표(Worker의 Tables)를 그대로 받고, 그중 메모가 읽는 것은 문구 사전·약 역할·연골주사 약 이름뿐이다. 없으면 빈 사전(원본 defaults)이다.
 * roles: 대문자 처방코드 → 역할(처방코드 탭 깃발 → 보험코드 성분, design.md 10절). cartilageNames: 처방 목록에서 역할이 연골주사인 줄의 이름(design.md 11절)
 */
export type MemoTables = Partial<Tables> & { dictionary?: MemoDictionary; roles?: ReadonlyMap<string, MemoDrugRole>; cartilageNames?: string[] }

export type Region = 'shoulder' | 'cervical' | 'lumbar' | 'knee' | 'ankle' | 'elbow' | 'wrist' | 'hand' | 'hip' | 'chest' | 'foot' | 'upper'

/** 시술 줄을 나눈 분절(원본 segs·segAll) */
export type MemoSegment = { t: string; rg: string | null; sd: string | null; sourceText?: string }
/** 증상 한 줄을 분석한 것(원본 v.items) */
export type MemoItem = { t: string; raw: string; k: string; rg: string | null; sd: string | null; hint: LineHint | null; inherit?: boolean; segs?: MemoSegment[] }

/** 처방 수량 표(원본 v.rxQty): 시술 이름(대문자) → 수량. 코드별 줄은 __nmSideRows에 안 보이게 둔다 */
export type QuantityMap = Record<string, number | null> & { __nmSideRows?: { code: string; name: string; quantity: number | null }[] }

/** 부위 메모 조각(원본 buildMemo 결과. 화면 점검용 칸 checks·chips·tags·have는 옮기지 않았다) */
export type MemoParts = {
  rg: string
  ko: string
  side?: string | null
  headTxt?: string
  examTxt?: string[]
  procTxt: string
  procList?: string[]
  cpbTxt?: string
  snbSide?: string | null
  snbSeg?: string | null
  dropped: string[]
  klTxt: string
  araV?: boolean
  rxQty?: QuantityMap | null
  icnbSide?: string
  kl1?: string | null
  kl2?: string | null
  dxKo?: string | null
  dur?: string | null
  imgTxt?: string
  rxOnly?: boolean
  sub?: MemoParts[]
}

export type RxAddition = { name: string; rg: string | null; code: string; qty: number | null }
/** 내원 간격(원본 v.shortItv). prev는 YYYY-MM-DD */
export type ShortInterval = { nm: string; code: string; d: number; prev: string; src: string; lim: number; steroid: boolean; exact: boolean }

/** 메모 줄 하나의 줄 정보(claim-memo-tune design.md 3-3): 그 줄 글, 그 줄의 처방 코드(대문자), 부위 키(학습 부위 키만) */
export type LineFact = { line: string; codes: string[]; regions: string[] }
/** 같은 환자의 30일 안 가장 가까운 앞 비트 메모의 연골주사 줄에서 읽은 값(claim-memo-tune design.md 3-4). 읽지 못한 칸은 null */
export type PrevCartilage = { date: string; side: '우측' | '좌측' | '양측' | null; site: string | null; round: number | null }

/** 분석한 진료(원본 analyze·applyRx·computeIntervals 뒤의 v) */
export type MemoVisit = Visit & {
  items: MemoItem[]
  segAll: MemoSegment[]
  memos: MemoParts[]
  rxAdd: RxAddition[]
  rxNames: Set<string> | null
  rxQty: QuantityMap | null
  rxNone: boolean
  shortItv: ShortInterval | null
  /** 연골주사 지난 메모(claim-memo-tune REQ-9410). 이력이 없거나 찾지 못했으면 null 또는 칸 없음 */
  prevCartilage?: PrevCartilage | null
}

