import { diffDays, isMonth, isYmd, monthOf, monthRange, todayInKorea } from '@/lib/analytics/dates'
import { BridgeError, isErrorCode, isRecord } from '@/lib/bridge/protocol'
import { expectMonth, laterSeen, peopleMonths, planMarkFrom } from '@/lib/patients/expect'
import { CHART_WORDS_DEFAULT, readInjections, rulesOf, wordsOf, type ChartWords } from '@/lib/patients/injections'
import { LAPSED_BUCKETS, lapsedRange, readLapsed } from '@/lib/patients/lapsed'
import { RECALL_DEFAULTS, type RecallRule } from '@/lib/patients/recall'
import { readReservations, reservationRange } from '@/lib/patients/reservations'
import { revisitExcelName } from '@/lib/patients/revisit'
import { buildGcalView, gcalFuCharts, gcalPhoneBook, readGcalAppts } from '@/lib/patients/revisitGcal'
import { PatientsSourceError } from '@/lib/patients/sourceError'
import type {
  BitListTool,
  ContactStoreData,
  FollowupFilters,
  FollowupView,
  LapsedData,
  LapsedGroup,
  LapsedListFilters,
  LapsedRxPick,
  MonthExpect,
  PatientsRange,
  PatientsWorkerMessage,
  RecallFilters,
  RecallHistory,
  RecallView,
  ReservationData,
  ReservationFilters,
  RevisitGcalAppt,
  ViewCodes,
  PlanPerson,
  ViewReasons,
} from '@/types/patients'
import { createKakaoAnswer } from '../kakao/answer'
import { createAssembler, type AssembleResult } from './assemble'
import {
  REVISIT_PREFIX,
  buildFollowup,
  buildRecall,
  contactCounts,
  doctorsIn,
  dropPend,
  filterFollowup,
  filterRecall,
  fitStore,
  followupExcel,
  followupPhones,
  followupView,
  joinPhones,
  joinVisits,
  lapsedExcel,
  lapsedListView,
  listExcelSheet,
  mergeRecall,
  notePend,
  planPeople,
  pruneMarks,
  readRevisitRows,
  readStoreReply,
  readTargets,
  readVisits,
  recallExcel,
  reservationsExcel,
  reservationsHead,
  reservationsListView,
  sameMarks,
  setMark,
  storePayload,
  takeMarks,
  withMarks,
  withPeopleMarks,
  withRecallMarks,
  type ContactVisits,
  type ListExcelPick,
  type TargetsTables,
} from './jobs'
import { canExpect, expectPieces, followupPlan, isPastPiece, MAX_PIECE_DAYS, PAST_FOLLOWUP, pastPiece, recallPlan } from './plan'
import { createContactShare, type MarkTake } from './share'

// 환자 탭 Worker 메시지(design.md 'Worker 메시지 약속') [환자 자료 구역]. patients.worker.ts가 잇기만 하고 시험은 이 함수를 바로 부른다.
// 화면으로 가는 것은 보기 모양·복사 글·건수·오류 번호뿐이다. 조각 글자와 store.save 글자는 포트로만 오간다(AC-604.4).
// 오류 글은 싣지 않는다(번호만). 어떤 답이 틀려도 그 종류만 실패하고 Worker는 산다.
// 비트 명단(예약 문자 명단 · 장기 미방문 명단, spec patients-bit-lists)은 도구를 처음 열 때 list로 따로 읽는다: F/U 읽기(plan·build·reload)를
// 기다리지도 기다리게 하지도 않는다(AC-2802.2). 보냄·연락함 표시는 F/U와 같은 저장 줄·같은 contact.marks에 s|·l| 열쇠로 둔다(AC-2803.8·2804.5).
// 엑셀(spec patients-excel·revisit-day): [엑셀로 받기]·[리비짓 양식으로 받기]의 xlsx 바이트는 여기서만 만든다(누를 때 lib/patients/excel·revisitExcel을 불러옴).
// '리비짓에 넣음' 표시는 같은 저장 줄·같은 contact.marks에 v|줄 열쇠로 둔다(AC-9606.3). store.save 몸통 모양은 그대로다(AC-9608.3)
// 구글 예약 명단(spec revisit-gcal): 화면이 보낸 하루 예약(gcal-list)을 이 Worker가 이미 가진 비트 자료(F/U 전화표·예약·장기 미방문·정기 주사 기록)로
// 한 분 한 줄 + 전화번호로 만들어 gcal-view로 답한다. views·list-view·stored를 보낼 때마다 마지막 gcal-list로 다시 보낸다(AC-9007.5)
// 정기 주사 · 차트 낱말(spec plan-count): 병원이 정한 값은 plan에 실려 온다. 지난 조각(past)은 명단을 보인 뒤 따로 읽어, 둘이 다 오면 F/U를 92일로 다시 만든다.
// 예정 인원(expect)은 읽은 내원으로 날마다의 수만 세어 답한다(환자 값 없음)
// 카톡알림(spec kakao-alimtalk AC-11301.5): 환자 탭 안의 카톡알림 물음도 이 Worker가 받는다. 명단 · 저장 줄과 상관없이 표 번호마다 답이 하나다(workers/kakao/answer)

const BAD_REPLY = 'E-BRIDGE-BAD-REPLY'
const STORE_FAILED = 'E-STORE-FAILED'
const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'
const REJECTED = 'E-BRIDGE-REJECTED'
const EXCEL_FAILED = 'E-PATIENTS-EXCEL'
// revisit-mark · recall-mark 한 번에 받는 열쇠 수(리비짓 양식 파일 줄 수와 같다)
const MAX_REVISIT_KEYS = 1000
const RECALL_PREFIX = 'r|'
// 포트의 end는 화면이 piece를 보내기 전에 이미 떠났다. 이만큼 안 오면 오지 않는 것으로 치고 그 종류를 끝낸다
const TAKE_WAIT_MS = 60_000

// 병원이 정한 정기 주사(AC-14904.1·14904.2). code가 있으면 못 읽은 것: F/U는 기본 낱말로, 정기 주사는 그 번호로 멈춘다(기록을 합치지도 저장하지도 않는다)
type Injections = { rules: readonly RecallRule[]; words: ChartWords; code?: string }
const DEFAULT_INJECTIONS: Injections = { rules: RECALL_DEFAULTS, words: CHART_WORDS_DEFAULT }

function readPlanInjections(x: unknown): Injections {
  if (x === undefined) return DEFAULT_INJECTIONS
  const items = isRecord(x) && x.ok === true ? readInjections({ v: 1, items: x.items }) : null
  if (items) return { rules: rulesOf(items), words: wordsOf(items) }
  return { rules: [], words: CHART_WORDS_DEFAULT, code: isRecord(x) && x.ok === false && isErrorCode(x.code) ? x.code : REJECTED }
}

type Port = { postMessage(message: unknown): void }
type Piece = TargetsTables & { range: PatientsRange }
type ViewKind = 'followup' | 'recall'
// at: 누른 때(컴퓨터끼리 맞출 때만). marks: [보냄으로 표시 (N명)](mark-many)의 열쇠 여럿. 저장 한 번에 넣고 열쇠마다 marked로 답한다
type Job =
  | { kind: 'mark'; key: string; on: boolean; today: string; at?: number }
  | { kind: 'marks'; keys: string[]; on: boolean; today: string; at?: number }
  | { kind: 'history'; cycle: number }
  // 다른 컴퓨터에서 받은 표시(spec account-share). 화면이 누른 것이 아니라 marked로 답하지 않는다
  | { kind: 'merge'; takes: readonly MarkTake[]; done(ok: boolean): void }
// base: 글자를 만들 때의 메모리 기록. 답을 기다리는 사이 build가 기록을 합쳤으면 그 답으로 되돌리지 않는다
type Flight = { ticket: number; batch: Job[]; store: ContactStoreData; base: RecallHistory; trimmed: number; epoch: number }
// 읽은 비트 명단과 그 기간을 정한 오늘(화면이 list에 실어 보낸 날)
type Listed<D> = { data: D; day: string }

const rangeKey = (from: string, to: string) => `${from}|${to}`
const isDay = (x: unknown): x is string => typeof x === 'string' && isYmd(x)
const noop = () => {}
const jobKeys = (job: Job): string[] => (job.kind === 'mark' ? [job.key] : job.kind === 'marks' ? job.keys : [])

const BIT_LIST_TOOLS: readonly BitListTool[] = ['reservations', 'lapsed']
const LIST_EXCEL_TOOLS: readonly ListExcelPick['tool'][] = ['followup', 'recall', 'reservations', 'lapsed']
const isListExcelTool = (x: unknown): x is ListExcelPick['tool'] => LIST_EXCEL_TOOLS.some((tool) => tool === x)
// 화면이 답을 짝짓는 번호
const isAsk = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x)
// 예약 보냄 s|차트번호|예약 시각, 장기 미방문 연락함 l|차트번호|마지막 내원일
const LIST_PREFIX: Record<BitListTool, string> = { reservations: 's|', lapsed: 'l|' }
const isListKey = (key: string) => BIT_LIST_TOOLS.some((tool) => key.startsWith(LIST_PREFIX[tool]))
// [리비짓 양식으로 받기]의 도구 → 답 도구(spec revisit-day · revisit-gcal AC-9007.2)
const REVISIT_REPLY_TOOL = { followup: 'revisit-followup', recall: 'revisit-recall', gcal: 'revisit-gcal' } as const
const isRevisitTool = (x: unknown): x is keyof typeof REVISIT_REPLY_TOOL => x === 'followup' || x === 'recall' || x === 'gcal'

// 번호가 있는 오류는 그 번호, 나머지는 글(환자 값이 섞일 수 있다)을 버리고 기본 번호
function codeOf(error: unknown, fallback = BAD_REPLY): string {
  if (error instanceof PatientsSourceError || error instanceof BridgeError) return error.code
  return fallback
}

function followupFilters(x: unknown): FollowupFilters {
  const f = isRecord(x) ? x : {}
  return {
    kind: f.kind === '주사' || f.kind === 'F/U' ? f.kind : '',
    from: typeof f.from === 'string' ? f.from : undefined,
    to: typeof f.to === 'string' ? f.to : undefined,
    includeCond: f.includeCond === true,
    includePast: f.includePast === true,
    ...(typeof f.doctor === 'string' ? { doctor: f.doctor } : {}),
  }
}

function recallFilters(x: unknown): RecallFilters {
  const f = isRecord(x) ? x : {}
  return {
    from: typeof f.from === 'string' ? f.from : null,
    to: typeof f.to === 'string' ? f.to : null,
    overdue: f.overdue === true,
  }
}

// 비트 명단 고르기. 켜고 끄는 칸은 화면 처음 값(켜짐)이 기본이다(AC-2803.2·2803.5)
const flag = (x: unknown) => (typeof x === 'boolean' ? x : true)

function reservationFilters(x: unknown): ReservationFilters {
  const f = isRecord(x) ? x : {}
  return {
    day: isDay(f.day) ? f.day : null,
    withDate: flag(f.withDate),
    unsentOnly: flag(f.unsentOnly),
    missedDays: f.missedDays === 30 ? 30 : 7,
    notYetOnly: flag(f.notYetOnly),
  }
}

function rxPick(x: unknown): LapsedRxPick {
  if (isRecord(x) && x.kind === 'none') return { kind: 'none' }
  if (isRecord(x) && x.kind === 'group' && typeof x.name === 'string') return { kind: 'group', name: x.name }
  return { kind: 'all' }
}

// 처방 추세 묶음(화면이 읽어 실어 보낸 이름·코드)은 글자 칸만 옮긴다. 배열이 아니면 못 읽은 것(null)
function rxGroups(x: unknown): LapsedGroup[] | null {
  if (!Array.isArray(x)) return null
  return x.flatMap((group: unknown): LapsedGroup[] => {
    if (!isRecord(group) || typeof group.name !== 'string' || !Array.isArray(group.codes)) return []
    const codes: unknown[] = group.codes
    return codes.every((code): code is string => typeof code === 'string') ? [{ name: group.name, codes: [...codes] }] : []
  })
}

function lapsedFilters(x: unknown): LapsedListFilters {
  const f = isRecord(x) ? x : {}
  return { bucket: LAPSED_BUCKETS.find((b) => b.id === f.bucket)?.id ?? LAPSED_BUCKETS[0].id, rx: rxPick(f.rx), groups: rxGroups(f.groups) }
}

export function createHandler(deps: { post(message: unknown): void }) {
  const post = (message: PatientsWorkerMessage) => deps.post(message)
  const assembler = createAssembler()
  let port: Port | null = null
  let today: string | null = null

  // 읽기 한 번(plan·reload에서 새로 시작한다). 그 전에 시작한 조각의 결과는 쓰지 않는다
  let cycle = 0
  let planned: { followup: PatientsRange[] | null; recall: PatientsRange[] | null } = { followup: null, recall: null }
  let pieces: Record<ViewKind, Map<string, Piece>> = { followup: new Map(), recall: new Map() }
  let injections = DEFAULT_INJECTIONS
  // F/U 조각에서 읽은 내원: 최근 30일 몫과 뒤에서 더 읽은 조각(기간 → 내원). 이번 읽기에서만 쓴다
  let recent: ContactVisits | null = null
  let past = new Map<string, ContactVisits>()
  // 이번 읽기에서 센 달. 화면은 조각을 읽을 때마다 다시 묻는데, 자료가 다 있는 달은 정기 주사 명단(due)이 바뀌어야만 달라진다
  let counted = new Map<string, { due: string; value: MonthExpect }>()
  // 마지막에 물은 이름 명단(spec fu-missed). counted와 같은 때 버린다
  let people: { span: string; rows: PlanPerson[] } | null = null
  // 이번 읽기에서 실패한 조각의 번호(새 읽기까지 남는다). 보기 모양의 번호(codes)는 build마다 여기서 시작한다
  let pieceCodes: Pick<ViewCodes, ViewKind> = {}
  let codes: ViewCodes = {}
  // E-PATIENTS-SOURCE로 멈춘 종류의 이유 낱말(codes와 함께 비운다). 정해 둔 낱말뿐이라 환자 값이 없다
  let reasons: ViewReasons = {}
  // 이 store에 fitStore가 뺀 기록 수(저장을 다시 읽거나 새 읽기면 0)
  let trimmed = 0
  // 이 store에 이미 합친 조각. 다시 build할 때 또 합치면 뺀 기록이 되살아나 다시 빠지면서 뺀 수가 두 번 세어진다
  let mergedPieces = new WeakSet<Piece>()

  // 저장 상태(AC-604.8). 'loaded'가 아니면 어떤 경우에도 store.save를 보내지 않는다
  let saveState: 'unknown' | 'loaded' | 'failed' = 'unknown'
  let storeCode: string | undefined
  let store: ContactStoreData | null = null
  // 저장을 다시 읽기 시작할 때마다(reload·stored) 늘린다. 그 전 stored의 결과는 믿지 않고, 그 전 저장의 답은 메모리에 넣지 않는다
  let epoch = 0
  // 메모리의 기록이 PC 저장과 다르다
  let historyDirty = false

  let views: { followup: FollowupView | null; recall: RecallView | null } = { followup: null, recall: null }
  let recallPhoneTable: Record<string, string> = Object.create(null)

  // 저장 줄(AC-604.4): 한 번에 하나만 보낸다
  let queue: Job[] = []
  let flight: Flight | null = null
  let tickets = 0

  // 비트 명단(AC-2802.2): 도구마다 마지막으로 읽은 명단. F/U 읽기(cycle·reload)와 따로라 F/U [다시 불러오기]로 지우지 않는다.
  // 읽기가 실패하면 그 도구의 앞 명단을 버린다(지난 명단의 줄을 표시하거나 l| 표시를 지우는 데 쓰지 않는다)
  const lists: { reservations: Listed<ReservationData> | null; lapsed: Listed<LapsedData> | null } = { reservations: null, lapsed: null }
  // 도구마다 읽기 차례. 앞 읽기의 늦은 답은 쓰지 않는다
  const listAsked: Record<BitListTool, number> = { reservations: 0, lapsed: 0 }
  // 도구마다 화면이 마지막으로 보낸 고르기. 표시가 바뀌면(저장·불러오기) 이것으로 다시 보낸다
  const listFilters: { reservations: ReservationFilters | null; lapsed: LapsedListFilters | null } = { reservations: null, lapsed: null }

  // 구글 예약 명단(AC-9007.1·9007.3·9007.5). followupPhoneTable: 마지막 build의 F/U 전화표(전화번호 찾기 ①).
  // lastGcal: 마지막으로 받은 gcal-list(새 gcal-list가 오면 버린다). gcalKeys: 이 Worker가 gcal-view로 만든 적 있는 줄 열쇠(v|g| 표시를 받는 조건)
  let followupPhoneTable: Record<string, string> = Object.create(null)
  let lastGcal: { ask: number; day: string; appts: RevisitGcalAppt[] } | null = null
  const gcalKeys = new Set<string>()
  // 예정 인원의 이름 명단으로 보낸 적 있는 줄 열쇠(연락함을 받는 조건, spec fu-missed AC-15503.2)
  const peopleKeys = new Set<string>()

  // 진행 중인 take. build는 이것들이 끝난 뒤에 만든다
  const working = new Set<Promise<unknown>>()
  const track = (job: Promise<unknown>) => {
    const tracked: Promise<unknown> = job.catch(noop).finally(() => working.delete(tracked))
    working.add(tracked)
  }

  function takeInTime(id: string): Promise<AssembleResult> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        // 모으던 글자를 지우고 늦은 조각·end를 받지 않는다. end 뒤 검사 중이면 abort가 듣지 않으니(검사가 끝나면 지워진다) 답은 여기서 바로 한다
        assembler.abort(id, BAD_REPLY)
        resolve({ ok: false, code: BAD_REPLY })
      }, TAKE_WAIT_MS)
      void assembler.take(id).then((result) => {
        clearTimeout(timer)
        resolve(result)
      })
    })
  }

  const answerKakao = createKakaoAnswer({ take: takeInTime, post })

  // 컴퓨터끼리 연락 표시 맞추기(spec account-share, ADR-113). 받은 것도 사람이 누른 것과 같은 저장 줄에 선다
  const share = createContactShare({
    post,
    take: takeInTime,
    store: () => (saveState === 'loaded' ? store : null),
    today: () => markDay() || todayInKorea(),
    merge: (takes) =>
      new Promise((resolve) => {
        queue.push({ kind: 'merge', takes, done: resolve })
        pump()
      }),
  })

  const counts = () =>
    saveState === 'loaded' && today && views.followup?.marksLoaded && views.recall ? contactCounts(views.followup, views.recall, today) : null

  // views 뒤에 마지막 gcal-list의 줄을 새 값으로 다시 보낸다(AC-9007.5)
  const postViews = () => {
    post({
      type: 'views',
      followup: views.followup,
      recall: views.recall,
      counts: counts(),
      codes: { ...codes },
      ...(Object.keys(reasons).length ? { reasons: { ...reasons } } : {}),
    })
    postGcal()
  }

  const replyMark = (key: string, ok: boolean, code?: string) => post({ type: 'marked', key, ok, ...(ok ? {} : { code }), counts: counts() })

  // ── 비트 명단 보기 모양 ───────────────────────────────

  // 저장을 못 불러왔으면 null(표시는 모두 꺼져 있고 막는다)
  const loadedMarks = () => (saveState === 'loaded' && store ? store.marks : null)

  // 그 도구의 마지막 고르기로 보기 모양을 보낸다. 읽은 명단이나 고르기가 없으면 보내지 않는다(지어낸 줄 없음).
  // 만들다 던지면 그 도구만 읽기 실패로 답한다(저장 줄은 멈추지 않는다)
  function postList(tool: BitListTool) {
    try {
      if (tool === 'reservations') {
        const f = listFilters.reservations
        const read = lists.reservations
        if (f && read) post({ type: 'filtered', tool, ...reservationsListView(read.data, read.day, f, loadedMarks()) })
      } else {
        const f = listFilters.lapsed
        const read = lists.lapsed
        if (f && read) post({ type: 'filtered', tool, ...lapsedListView(read.data, read.day, f, loadedMarks()) })
      }
    } catch {
      lists[tool] = null
      post({ type: 'list-view', tool, ok: false, code: BAD_REPLY })
    }
  }

  const postLists = () => BIT_LIST_TOOLS.forEach(postList)

  // ── 구글 예약 명단(spec revisit-gcal AC-9007.1·9007.5) ──

  // 마지막 gcal-list로 줄을 만들어 그 ask로 답한다. 전화번호는 메모리에 있는 비트 자료로만 찾는다
  // (① F/U 전화표 ② 예약 명단 ③ 장기 미방문 ④ 정기 주사 기록 — 저장 상태와 상관없이 메모리에 있는 것, AC-9004.1).
  // 표시는 저장을 불러왔을 때만 본다(AC-9004.4). 만든 줄 열쇠는 v|g| 표시를 받으려고 모은다(AC-9007.3). 만들다 던지면 번호만
  function postGcal() {
    if (!lastGcal) return
    const { ask, day, appts } = lastGcal
    try {
      const phoneOf = gcalPhoneBook({
        followup: followupPhoneTable,
        reservations: lists.reservations?.data.rows ?? [],
        lapsed: lists.lapsed?.data.rows ?? [],
        recall: store?.recall.records ?? [],
      })
      const view = buildGcalView({ day, appts, phoneOf, fu: gcalFuCharts(views.followup, day), marks: loadedMarks() })
      for (const row of view.rows) gcalKeys.add(row.key)
      post({ type: 'gcal-view', ask, ok: true, view })
    } catch {
      post({ type: 'gcal-view', ask, ok: false, code: BAD_REPLY })
    }
  }

  // 구글 예약 명단 줄 묻기(AC-9007.1). ask가 정수가 아니면 답하지 않는다. 새 gcal-list가 오면 앞 것은 버린다(거절돼도, AC-9007.5).
  // F/U build·저장 줄을 기다리지 않고 메모리 값으로 바로 만든다(늦게 바뀌면 다시 보내기가 고친다)
  function onGcalList(m: Record<string, unknown>) {
    const { ask, day } = m
    if (!isAsk(ask)) return
    lastGcal = null
    const appts = readGcalAppts(m.appts)
    if (!isDay(day) || !appts) return post({ type: 'gcal-view', ask, ok: false, code: REJECTED })
    lastGcal = { ask, day, appts }
    postGcal()
  }

  // 저장 줄에서 지울 표시를 가릴 오늘. F/U 읽기 전이면 비트 명단을 읽은 날
  const markDay = () => today ?? lists.reservations?.day ?? lists.lapsed?.day ?? ''

  // ── 저장 줄 ───────────────────────────────────────────

  function failQueued(code: string) {
    const jobs = queue
    queue = []
    for (const job of jobs) {
      if (job.kind === 'merge') job.done(false)
      else for (const key of jobKeys(job)) replyMark(key, false, code)
    }
  }

  function pump() {
    if (flight || !queue.length) return
    if (saveState !== 'loaded' || !store) return failQueued(storeCode ?? STORE_FAILED)
    const batch = queue
    queue = []
    const ticket = ++tickets
    // 글자를 못 만들거나 못 보내도 같은 길로 실패를 답해 줄이 멈추지 않는다
    flight = { ticket, batch, store, base: store.recall, trimmed: 0, epoch }
    try {
      let current = store
      for (const job of batch) {
        if (job.kind === 'merge') current = takeMarks(current, job.takes)
        if (job.kind !== 'mark' && job.kind !== 'marks') continue
        for (const key of jobKeys(job)) current = setMark(current, key, job.on, job.today)
        if (job.at !== undefined) current = notePend(current, jobKeys(job), { on: job.on ? job.today : null, at: job.at })
      }
      // 92일을 다 읽기 전의 F/U 명단에 없다고 표시를 지우지 않는다: 멀리 잡은 예정에 해 둔 표시일 수 있다(AC-14905.4)
      const shown = { followup: views.followup?.full ? views.followup : null, recall: views.recall, lapsed: lists.lapsed?.data ?? null }
      const marks = pruneMarks(current.marks, shown, markDay())
      // 받은 것뿐이고 이 PC에 둘 것이 달라지지 않으면 저장하지 않는다: 기록까지 든 큰 파일이다(spec account-share AC-20901.6)
      if (batch.every((job) => job.kind === 'merge') && !share.slow() && sameMarks(marks, pruneMarks(store.marks, shown, markDay()))) {
        flight = null
        for (const job of batch) if (job.kind === 'merge') job.done(true)
        return pump()
      }
      const fit = fitStore(dropPend({ ...current, marks, ...share.seen() }, share.landed))
      flight = { ...flight, store: fit.store, trimmed: fit.trimmed }
      if (!port) throw new BridgeError(DISCONNECTED)
      port.postMessage({ type: 'send', ticket, cmd: 'store.save', payload: storePayload(fit.store) })
    } catch {
      settle(false, DISCONNECTED)
    }
  }

  function refreshViews(extraTrimmed: number) {
    if (!store) return
    if (views.followup) views = { ...views, followup: withMarks(views.followup, store.marks) }
    if (!views.recall) return
    // 표시가 늘어 기록을 더 뺐으면 줄도 다시 만든다
    const recall = extraTrimmed > 0 && today ? buildRecall(store.recall, injections.rules, store.marks, recallPhoneTable, today, trimmed) : withRecallMarks(views.recall, store.marks)
    views = { ...views, recall }
  }

  // 지금 나간 저장의 답(sent) 처리
  function settle(ok: boolean, code: string) {
    const done = flight
    if (!done) return
    flight = null
    const current = done.epoch === epoch
    if (current && ok && store) {
      const sameHistory = store.recall === done.base
      store = { ...done.store, recall: sameHistory ? done.store.recall : store.recall }
      if (sameHistory) {
        historyDirty = false
        trimmed += done.trimmed
      }
      delete codes.store
      refreshViews(sameHistory ? done.trimmed : 0)
    }
    const keys = done.batch.flatMap(jobKeys)
    const history = done.batch.filter((job) => job.kind === 'history')
    if (current && !ok && history.length) codes.store = code
    for (const key of keys) replyMark(key, ok, code)
    const merged = done.batch.flatMap((job) => (job.kind === 'merge' ? job.takes.map((take) => take.key) : []))
    const changed = [...keys, ...merged]
    // F/U · 정기 주사를 만들기 전에 받은 것은 곧 올 build가 보인다. 비트 명단은 그 둘과 따로 읽어 이미 보일 수 있다
    const viewed = views.followup || views.recall ? changed : keys
    const owedBuild = current && history.some((job) => job.cycle === cycle)
    // 비트 명단 표시(s|·l|)만 바뀌었으면 F/U·정기 주사 보기 모양은 그대로라 views를 다시 보내지 않는다(AC-2806.1)
    if (owedBuild || (current && ok && viewed.some((key) => !isListKey(key)))) postViews()
    if (current && ok) for (const tool of BIT_LIST_TOOLS) if (changed.some((key) => key.startsWith(LIST_PREFIX[tool]))) postList(tool)
    for (const job of done.batch) if (job.kind === 'merge') job.done(current && ok)
    if (current && ok) share.saved(keys)
    pump()
  }

  // ── 저장 불러오기 ─────────────────────────────────────

  // 다시 읽는 동안은 저장을 막고, 줄에서 기다리던 표시는 나가지 않게 실패로 답한다
  function beginLoad() {
    epoch++
    saveState = 'unknown'
    storeCode = undefined
    store = null
    historyDirty = false
    trimmed = 0
    mergedPieces = new WeakSet()
    planned = { ...planned, recall: null }
    failQueued(STORE_FAILED)
  }

  // 저장을 불러오거나 못 불러오면 비트 명단의 표시(보냄·연락함·막힘)가 바뀌므로 마지막 고르기로 다시 보낸다.
  // 구글 예약 명단의 리비짓에 넣음 표시·marksLoaded도 바뀌므로 함께 다시 보낸다(AC-9007.5)
  function failLoad(code: string) {
    saveState = 'failed'
    storeCode = code
    post({ type: 'stored', ok: false, code, recall: [] })
    postLists()
    postGcal()
  }

  function onStored(m: Record<string, unknown>) {
    beginLoad()
    if (typeof m.id !== 'string') return failLoad(isErrorCode(m.code) ? m.code : STORE_FAILED)
    const asked = epoch
    track(
      takeInTime(m.id).then((result) => {
        if (asked !== epoch) return // reload·새 stored가 앞섰다. 그쪽 답이 온다
        if (!result.ok) return failLoad(result.code)
        try {
          const loaded = readStoreReply(result.json)
          planned = { ...planned, recall: today ? recallPlan(loaded.recall, injections.rules, today) : null }
          store = loaded
          saveState = 'loaded'
          // 옛 저장으로 만든 보기 모양으로 새 저장의 표시를 지우지 않는다(build가 새로 만들 때까지 없는 것으로 친다)
          views = { followup: null, recall: null }
          post({ type: 'stored', ok: true, recall: planned.recall ?? [] })
          postLists()
          postGcal()
        } catch (error) {
          failLoad(codeOf(error))
        }
      }),
    )
  }

  // ── 읽기 ──────────────────────────────────────────────

  function startCycle() {
    cycle++
    pieces = { followup: new Map(), recall: new Map() }
    recent = null
    past = new Map()
    counted = new Map()
    people = null
    pieceCodes = {}
    codes = {}
    reasons = {}
    trimmed = 0
  }

  function onPlan(m: Record<string, unknown>) {
    const day = m.today
    try {
      if (!isDay(day)) throw new BridgeError(BAD_REPLY)
      const asked = readPlanInjections(m.injections)
      const followup = followupPlan(day)
      const recall = saveState === 'loaded' && store ? recallPlan(store.recall, asked.rules, day) : null
      startCycle()
      today = day
      injections = asked
      planned = { followup, recall }
      post({ type: 'plan', followup, recall, past: pastRanges(day) })
    } catch (error) {
      post({ type: 'plan', followup: [], recall: null, code: codeOf(error) })
    }
  }

  function onPiece(m: Record<string, unknown>) {
    const { id, kind, from, to } = m
    const replyId = typeof id === 'string' ? id : null
    const viewKind: ViewKind | null = kind === 'followup' ? 'followup' : kind === 'injection' ? 'recall' : null
    if (!viewKind || typeof from !== 'string' || typeof to !== 'string') {
      post({ type: 'piece', id: replyId, ok: false, code: REJECTED })
      return
    }
    const asked = cycle
    const fail = (code: string) => {
      if (asked === cycle) pieceCodes[viewKind] ??= code
      post({ type: 'piece', id: replyId, ok: false, code })
    }
    // 스트림이 거절되면 화면은 id 없이 받은 번호를 알린다(번호 모양일 때만 믿는다)
    if (replyId === null || m.code !== undefined) return fail(isErrorCode(m.code) ? m.code : BAD_REPLY)
    track(
      takeInTime(replyId).then((result) => {
        if (!result.ok) return fail(result.code)
        if (asked !== cycle) return fail(BAD_REPLY)
        try {
          const tables = readTargets(result.json, { kind: kind as 'followup' | 'injection', from, to })
          pieces[viewKind].set(rangeKey(from, to), { range: { from, to }, ...tables })
          if (viewKind === 'followup') {
            // 다시 받은 조각이면 앞에 푼 내원과 센 수는 옛것이다
            recent = null
            counted = new Map()
            people = null
          }
          post({ type: 'piece', id: replyId, ok: true })
        } catch (error) {
          fail(codeOf(error))
        }
      }),
    )
  }

  // 그 종류의 조각을 계획 차례로. 하나라도 없으면 null(반쪽 자료를 쓰지 않는다)
  function piecesOf(kind: ViewKind): Piece[] | null {
    const ranges = planned[kind]
    if (!ranges) return null
    const found = ranges.map((r) => pieces[kind].get(rangeKey(r.from, r.to)))
    return found.every((piece): piece is Piece => piece !== undefined) ? found : null
  }

  function makeFollowup(day: string): { view: FollowupView | null; phones: Record<string, string> } {
    const none = { view: null, phones: Object.create(null) as Record<string, string> }
    if (codes.followup) return none
    const list = piecesOf('followup')
    if (!list) {
      codes.followup = BAD_REPLY
      return none
    }
    try {
      const loaded = saveState === 'loaded' && store
      const view = buildFollowup(list, loaded ? store!.marks : Object.create(null), day, injections.words)
      return { view: { ...view, marksLoaded: !!loaded }, phones: followupPhones(list) }
    } catch (error) {
      codes.followup = codeOf(error)
      if (error instanceof PatientsSourceError) reasons.followup = error.reason
      return none
    }
  }

  function makeRecall(day: string, phones: Record<string, string>): RecallView | null {
    if (saveState !== 'loaded' || !store) {
      codes.recall = storeCode ?? STORE_FAILED
      return null
    }
    if (injections.code) {
      codes.recall = injections.code
      return null
    }
    if (codes.recall) return null
    const list = piecesOf('recall')
    if (!list) {
      codes.recall = BAD_REPLY
      return null
    }
    try {
      const fresh = list.filter((piece) => !mergedPieces.has(piece))
      const merged = mergeRecall(store.recall, fresh, injections.rules, day)
      const fit = fitStore({ ...store, recall: merged })
      const view = buildRecall(fit.store.recall, injections.rules, fit.store.marks, phones, day, trimmed + fit.trimmed)
      if (JSON.stringify(fit.store.recall) !== JSON.stringify(store.recall)) historyDirty = true
      store = fit.store
      trimmed += fit.trimmed
      for (const piece of fresh) mergedPieces.add(piece)
      recallPhoneTable = phones
      return view
    } catch (error) {
      codes.recall = codeOf(error)
      if (error instanceof PatientsSourceError) reasons.recall = error.reason
      return null
    }
  }

  function runBuild(day: string) {
    today = day
    codes = { ...pieceCodes }
    reasons = {}
    const followup = makeFollowup(day)
    followupPhoneTable = followup.phones
    views = { followup: followup.view, recall: makeRecall(day, followup.phones) }
    try {
      widen() // 지난 조각이 명단보다 먼저 다 와 있으면 처음부터 92일 명단이다
    } catch {
      // 최근 30일 명단은 그대로 보낸다
    }
    if (saveState === 'loaded' && historyDirty) {
      // 줄에 넣고, 그 저장의 답이 온 뒤 views를 보낸다
      queue.push({ kind: 'history', cycle })
      pump()
      return
    }
    postViews()
  }

  function onBuild(m: Record<string, unknown>) {
    const day = m.today
    if (!isDay(day)) {
      post({ type: 'views', followup: null, recall: null, counts: null, codes: { followup: BAD_REPLY, recall: BAD_REPLY } })
      return
    }
    const asked = cycle
    void Promise.all([...working])
      .then(() => {
        if (asked === cycle) runBuild(day) // 그 사이 새 읽기가 시작됐으면 그쪽 build가 답한다
      })
      .catch(noop)
  }

  // ── 지난 조각 · 예정 인원(spec plan-count) ─────────────

  // 이번 읽기의 오늘(plan에 실려 온 날). 조각의 자리는 이날로 정했다
  const plannedDay = () => planned.followup?.at(-1)?.to ?? null
  // 92일 명단에 쓸 지난 조각의 기간, 최근 것부터
  const pastRanges = (day: string) => Array.from({ length: PAST_FOLLOWUP }, (_, i) => pastPiece(day, i + 1))

  // 92일 명단에 쓸 지난 조각, 오래된 것부터. 하나라도 없으면 null(반쪽으로 다시 만들지 않는다)
  function pastParts(): ContactVisits[] | null {
    const day = plannedDay()
    const parts = day ? pastRanges(day).map((range) => past.get(rangeKey(range.from, range.to))) : []
    return parts.length && parts.every((part): part is ContactVisits => part !== undefined) ? parts.reverse() : null
  }

  // 최근 30일의 읽은 내원(F/U 조각을 한 번만 푼다). 조각이 없거나 읽을 수 없으면 null
  function recentVisits(): ContactVisits | null {
    const list = recent ? null : piecesOf('followup')
    if (!list) return recent
    try {
      recent = readVisits(list)
    } catch {
      // 없는 것으로 친다. 까닭은 F/U 보기 모양의 번호(codes)로 이미 갔고, 다시 읽으면 past의 번호로도 간다
    }
    return recent
  }

  // 명단이 이미 나와 있고 지난 조각이 다 모였으면 92일로 다시 만든다(AC-14905.2). 다시 만들었으면 true
  function widen(): boolean {
    if (!views.followup || views.followup.full || !today) return false
    const older = pastParts()
    const near = older && recentVisits()
    if (!older || !near) return false
    const marks = loadedMarks()
    const view = followupView(near, marks ?? Object.create(null), today, injections.words, older)
    views = { ...views, followup: { ...view, marksLoaded: marks !== null } }
    followupPhoneTable = joinPhones(near, older)
    return true
  }

  // 화면이 명단 뒤에 읽은 조각 하나. build는 이것을 기다리지 않는다(AC-14905.1). 틀린 답이어도 명단은 그대로이고 번호로만 답한다
  function onPast(m: Record<string, unknown>) {
    const { id, from, to } = m
    if (typeof from !== 'string' || typeof to !== 'string') return
    const replyId = typeof id === 'string' ? id : null
    const fail = (code: string) => post({ type: 'past', id: replyId, from, to, ok: false, code })
    const day = plannedDay()
    if (!day || !isPastPiece({ from, to }, day)) return fail(REJECTED)
    // 스트림이 거절되면 화면은 id 없이 받은 번호를 알린다(번호 모양일 때만 믿는다)
    if (replyId === null || m.code !== undefined) return fail(isErrorCode(m.code) ? m.code : BAD_REPLY)
    const asked = cycle
    void takeInTime(replyId).then((result) => {
      if (!result.ok) return fail(result.code)
      if (asked !== cycle) return fail(BAD_REPLY)
      let rebuilt: boolean
      try {
        past.set(rangeKey(from, to), readVisits([readTargets(result.json, { kind: 'followup', from, to })]))
        rebuilt = widen()
      } catch (error) {
        past.delete(rangeKey(from, to))
        return fail(codeOf(error))
      }
      post({ type: 'past', id: replyId, from, to, ok: true })
      // build의 기록 저장을 기다리는 중이면 그 답(settle)이 새 명단으로 보낸다
      const isOwed = [...queue, ...(flight?.batch ?? [])].some((job) => job.kind === 'history' && job.cycle === cycle)
      if (rebuilt && !isOwed) postViews()
    })
  }

  // 그 기간의 읽은 내원. 최근 30일은 F/U 조각을 다시 쓴다(그것을 못 읽었으면 past로 다시 받은 것). 아직 없으면 null
  function visitsIn(range: PatientsRange): ContactVisits | null {
    return (range.to === plannedDay() ? recentVisits() : null) ?? past.get(rangeKey(range.from, range.to)) ?? null
  }

  // 그 달 예정에 늦게 왔는지까지 세는 데 읽을 조각: 그 달과 그 뒤 석 달(오늘까지)의 조각(spec fu-late)
  function laterPieces(month: string, day: string): PatientsRange[] {
    const { from, to } = monthRange(month)
    return expectPieces(peopleMonths(from, to, day), day)
  }

  // 그 뒤 조각까지 다 읽었으면 늦게 오신 분(late)도 센다. 캐시는 그 여부까지 본다
  function countMonth(month: string, day: string): MonthExpect {
    const dues = (views.recall?.rows ?? []).filter((row) => row.due.startsWith(month))
    const later = laterPieces(month, day)
    const full = later.every((range) => visitsIn(range))
    const due = `${dues.map((row) => `${row.chart}|${row.due}`).join()}${full ? '|late' : ''}`
    const before = counted.get(month)
    if (before?.due === due) return before.value
    const visits = joinVisits((full ? later : expectPieces([month], day)).flatMap((range) => visitsIn(range) ?? []))
    const value = expectMonth({ visits, dues, month, today: day, words: injections.words, ...(full ? { seen: laterSeen(month, day) } : {}) })
    counted.set(month, { due, value })
    return value
  }

  // 모자란 조각(오래된 것부터): 그 달 조각이 모자라면 그 달 것만(숫자가 먼저 나오게), 셌으면 늦게 왔는지 볼 그 뒤 조각
  function needOf(months: readonly string[], day: string): PatientsRange[] {
    const need = new Map<string, PatientsRange>()
    for (const month of months) {
      const own = expectPieces([month], day)
      for (const range of own.every((one) => visitsIn(one)) ? laterPieces(month, day) : own) if (!visitsIn(range)) need.set(rangeKey(range.from, range.to), range)
    }
    return [...need.values()].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  }

  // 예정 인원 묻기(AC-14906.1~14906.6). 자료가 다 있는 달만 세고, 모자란 조각은 need로 알린다. ask가 정수가 아니면 답하지 않는다
  function onExpect(m: Record<string, unknown>) {
    const { ask, months } = m
    if (!isAsk(ask)) return
    const day = plannedDay()
    const asked: unknown[] | null = Array.isArray(months) ? months : null
    if (!day || !asked || !asked.every((month): month is string => typeof month === 'string' && isMonth(month) && canExpect(month, day))) {
      return post({ type: 'expected', ask, ok: false, code: REJECTED })
    }
    try {
      const wanted = [...new Set(asked)]
      const need = needOf(wanted, day)
      const ready = wanted.filter((month) => expectPieces([month], day).every((range) => visitsIn(range)))
      const near = recentVisits()
      const doctors = doctorsIn([...past.values(), ...(near ? [near] : [])])
      post({ type: 'expected', ask, ok: true, today: day, months: ready.map((month) => countMonth(month, day)), need, ...(doctors ? { doctors } : {}) })
    } catch {
      post({ type: 'expected', ask, ok: false, code: BAD_REPLY })
    }
  }

  // 예정 인원의 이름 명단(spec fu-missed REQ-15502). 세는 코드가 같아 수와 늘 맞는다. 조각이 모자라면 rows가 null이다
  function onPeople(m: Record<string, unknown>) {
    const { ask, from, to } = m
    if (!isAsk(ask)) return
    const day = plannedDay()
    if (!day || !isDay(from) || !isDay(to) || from > to || diffDays(from, to) >= MAX_PIECE_DAYS || !canExpect(monthOf(from), day) || !canExpect(monthOf(to), day)) {
      return post({ type: 'people', ask, ok: false, code: REJECTED })
    }
    try {
      const parts = expectPieces(peopleMonths(from, to, day), day).map(visitsIn)
      if (!parts.every((part): part is ContactVisits => part !== null)) return post({ type: 'people', ask, ok: true, rows: null })
      // 연락함을 누를 때마다 다시 묻는다. 같은 기간이면 다시 만들지 않고 표시만 새로 맞춘다
      const span = rangeKey(from, to)
      if (people?.span !== span) people = { span, rows: planPeople(parts, { from, to }, day, injections.words) }
      for (const row of people.rows) if (row.day >= planMarkFrom(day)) peopleKeys.add(row.key)
      post({ type: 'people', ask, ok: true, rows: withPeopleMarks(people.rows, loadedMarks() ?? Object.create(null)) })
    } catch {
      post({ type: 'people', ask, ok: false, code: BAD_REPLY })
    }
  }

  // ── 비트 명단 읽기(AC-2802.2·2802.6) ──────────────────

  // 화면이 그 도구의 contact.targets 스트림을 연 뒤 보낸다. 기간은 오늘(today)로 정한 것이어야 한다(reservationRange·lapsedRange).
  // working에 넣지 않는다: F/U build가 이 읽기를 기다리지 않는다. 틀린 답은 그 도구만 실패한다
  function onList(m: Record<string, unknown>) {
    const tool = m.tool === 'reservations' || m.tool === 'lapsed' ? m.tool : null
    if (!tool) return
    const asked = ++listAsked[tool]
    // 읽은 명단(전화번호 찾기 ②·③)이 바뀌었으니 list-view 뒤에 구글 예약 명단 줄을 다시 보낸다(AC-9007.5)
    const fail = (code: string) => {
      if (asked !== listAsked[tool]) return
      lists[tool] = null
      post({ type: 'list-view', tool, ok: false, code })
      postGcal()
    }
    const { id, today: day } = m
    // 스트림이 거절되면 화면은 id 없이 받은 번호를 알린다(번호 모양일 때만 믿는다)
    if (typeof id !== 'string' || m.code !== undefined) return fail(isErrorCode(m.code) ? m.code : BAD_REPLY)
    void takeInTime(id).then((result) => {
      if (asked !== listAsked[tool]) return // 그 사이 같은 도구를 다시 읽기 시작했다. 그쪽이 답한다
      if (!result.ok) return fail(result.code)
      if (!isDay(day)) return fail(BAD_REPLY)
      try {
        if (tool === 'reservations') {
          const data = readReservations(result.json, reservationRange(day))
          lists.reservations = { data, day }
          post({ type: 'list-view', tool, ok: true, readAt: Date.now(), total: data.rows.length, ...reservationsHead(data, day) })
        } else {
          const data = readLapsed(result.json, lapsedRange(day))
          lists.lapsed = { data, day }
          post({ type: 'list-view', tool, ok: true, readAt: Date.now(), total: data.rows.length })
        }
      } catch (error) {
        return fail(codeOf(error))
      }
      postGcal()
    })
  }

  // ── 고르기·표시 ───────────────────────────────────────

  function onFilter(m: Record<string, unknown>) {
    if (m.tool === 'followup') {
      const out = views.followup ? filterFollowup(views.followup, followupFilters(m.filters)) : { rows: [], undecided: [], copy: { list: '', listWithDate: '' } }
      post({ type: 'filtered', tool: 'followup', ...out })
    } else if (m.tool === 'recall') {
      const out = views.recall && today ? filterRecall(views.recall, recallFilters(m.filters), today) : { rows: [], copy: { list: '', phones: '', missingPhones: 0 } }
      post({ type: 'filtered', tool: 'recall', ...out })
    } else if (m.tool === 'reservations') {
      listFilters.reservations = reservationFilters(m.filters)
      postList('reservations')
    } else if (m.tool === 'lapsed') {
      listFilters.lapsed = lapsedFilters(m.filters)
      postList('lapsed')
    }
  }

  // 지금 보기 모양에 있는 줄만 표시할 수 있다. 그 종류의 보기 모양이 없으면 표시는 그대로 두는 규칙이라 받는다.
  // 비트 명단은 읽은 명단에 있는 줄만 받는다(못 읽었으면 거절).
  // 리비짓에 넣음(v|)은 안쪽 열쇠가 지금 F/U 줄·날짜 미정 줄·정기 주사 줄에 있을 때만 받는다(보기 모양이 없으면 거절, AC-9606.4)
  function knownKey(key: string): boolean {
    if (key.startsWith(REVISIT_PREFIX)) {
      const inner = key.slice(REVISIT_PREFIX.length)
      const followup = views.followup
      if (inner.startsWith('f|')) return !!followup && (followup.rows.some((row) => row.key === inner) || followup.undecided.some((row) => row.key === inner))
      if (inner.startsWith('r|')) return !!views.recall?.rows.some((row) => row.key === inner)
      // 구글 예약 명단 줄(AC-9007.3): 이 Worker가 gcal-view로 만든 적 있는 열쇠만(넣을 날짜를 바꾼 뒤 앞 날 열쇠도)
      if (inner.startsWith('g|')) return gcalKeys.has(inner)
      return false
    }
    if (key.startsWith('s|')) return !!lists.reservations?.data.rows.some((row) => row.key === key)
    if (key.startsWith('l|')) return !!lists.lapsed?.data.rows.some((row) => row.key === key)
    if (peopleKeys.has(key)) return true
    const view = key.startsWith('f|') ? views.followup : key.startsWith('r|') ? views.recall : undefined
    if (view === undefined) return false
    return view === null || view.rows.some((row) => row.key === key)
  }

  function onMark(m: Record<string, unknown>) {
    const { key, on, today: day } = m
    const replyKey = typeof key === 'string' ? key : ''
    if (saveState !== 'loaded') return replyMark(replyKey, false, storeCode ?? STORE_FAILED)
    if (typeof key !== 'string' || typeof on !== 'boolean' || !isDay(day) || !knownKey(key)) return replyMark(replyKey, false, REJECTED)
    queue.push({ kind: 'mark', key, on, today: day, at: share.stamp([key]) })
    pump()
  }

  // [보냄으로 표시 (N명)](AC-2803.8): 비트 명단 줄 열쇠 여럿을 저장 한 번에 켠다. 하나라도 받을 수 없으면 모두 거절하고 열쇠마다 답한다
  function onMarkMany(m: Record<string, unknown>) {
    const { keys, on, today: day } = m
    if (!Array.isArray(keys)) return
    const asked: unknown[] = keys
    if (!asked.every((key): key is string => typeof key === 'string')) return
    const unique = [...new Set(asked)]
    const failAll = (code: string) => {
      for (const key of unique) replyMark(key, false, code)
    }
    if (saveState !== 'loaded') return failAll(storeCode ?? STORE_FAILED)
    if (!unique.length || on !== true || !isDay(day) || !unique.every((key) => isListKey(key) && knownKey(key))) return failAll(REJECTED)
    queue.push({ kind: 'marks', keys: unique, on: true, today: day, at: share.stamp(unique) })
    pump()
  }

  // '리비짓에 넣음'(AC-9606.3·9606.4·9606.6): v|줄 열쇠 여럿을 저장 한 번에 켜거나 끈다(on 참·거짓 같은 길). 하나라도 받을 수 없으면
  // 모두 거절하고 열쇠마다 답한다. mark-many(on: true·s|·l|만, AC-2803.8)는 그대로 두고 새 메시지로 둔다.
  // 저장이 되면 settle이 v|(비트 명단 열쇠 아님)를 보고 views를 다시 보낸다 → 보기 모양의 revisit이 바뀐다(AC-9606.5)
  const onRevisitMark = (m: Record<string, unknown>) => markKeys(m, REVISIT_PREFIX)

  // 정기 주사 [완료] · [되돌리기](spec kakao-alimtalk AC-11321.3): r|줄 열쇠 여럿을 같은 길로 켜거나 끈다. 저장되면 views가 다시 가서 표시한 날(contactedOn)이 바뀐다
  const onRecallMark = (m: Record<string, unknown>) => markKeys(m, RECALL_PREFIX)

  function markKeys(m: Record<string, unknown>, prefix: string) {
    const { keys, on, today: day } = m
    if (!Array.isArray(keys)) return
    const asked: unknown[] = keys
    if (!asked.every((key): key is string => typeof key === 'string')) return
    const unique = [...new Set(asked)]
    const failAll = (code: string) => {
      for (const key of unique) replyMark(key, false, code)
    }
    if (saveState !== 'loaded') return failAll(storeCode ?? STORE_FAILED)
    if (!unique.length || unique.length > MAX_REVISIT_KEYS || typeof on !== 'boolean' || !isDay(day)) return failAll(REJECTED)
    if (!unique.every((key) => key.startsWith(prefix) && knownKey(key))) return failAll(REJECTED)
    queue.push({ kind: 'marks', keys: unique, on, today: day, at: share.stamp(unique) })
    pump()
  }

  // ── 엑셀(spec patients-excel) ─────────────────────────

  // 받은 때의 보기 모양·읽은 명단과 실어 온 고르기로 줄을 고른다(filtered와 같은 함수). 없으면 null
  function excelPick(tool: ListExcelPick['tool'], filters: unknown): ListExcelPick | null {
    if (tool === 'followup') return views.followup ? followupExcel(views.followup, followupFilters(filters)) : null
    if (tool === 'recall') return views.recall && today ? recallExcel(views.recall, recallFilters(filters), today) : null
    if (tool === 'reservations') {
      const read = lists.reservations
      return read ? reservationsExcel(read.data, read.day, reservationFilters(filters), loadedMarks()) : null
    }
    const read = lists.lapsed
    return read ? lapsedExcel(read.data, read.day, lapsedFilters(filters), loadedMarks()) : null
  }

  // [엑셀로 받기](AC-9601.3·9601.4·9602.1): 줄은 받은 때 바로 고르고, xlsx는 그다음 불러 바이트를 만든다.
  // F/U build·저장 줄을 기다리지 않는다. 보기 모양·명단이 없거나 만들다 던지면 E-PATIENTS-EXCEL(번호만)
  function onExcel(m: Record<string, unknown>) {
    const { ask, tool } = m
    if (!isAsk(ask) || !isListExcelTool(tool)) return
    const fail = () => post({ type: 'excel', ask, tool, ok: false, code: EXCEL_FAILED })
    let pick: ListExcelPick | null
    try {
      pick = excelPick(tool, m.filters)
    } catch {
      return fail()
    }
    if (!pick) return fail()
    const chosen = pick
    void import('@/lib/patients/excel')
      .then((lib) => {
        const bytes = lib.buildListExcel(chosen.tool, listExcelSheet(chosen, lib))
        // F/U는 한 분이 예정 날짜마다 한 줄이라 사람 수로 알린다(spec patients-keep-next AC-14803.4)
        const count = chosen.tool === 'followup' ? new Set(chosen.rows.map((row) => row.chart)).size : chosen.rows.length
        post({ type: 'excel', ask, tool, ok: true, bytes, fileName: lib.listExcelName(chosen.tool, chosen.span), count })
      })
      .catch(fail)
  }

  // [리비짓 양식으로 받기](spec revisit-day AC-8605.1·8605.2): 화면이 고친 7칸 글로 넣을 날짜 하루치 리비짓 양식 파일을 만든다.
  // 줄 수·칸 수·칸 길이가 틀리거나 day가 날짜가 아니거나 만들기가 던지면(예약시간 틀림 등) E-PATIENTS-EXCEL(번호만).
  // 구글 예약 명단(tool 'gcal')은 답 tool 'revisit-gcal' · 리비짓_예약_{day}.xlsx(spec revisit-gcal AC-9007.2)
  function onRevisitExcel(m: Record<string, unknown>) {
    const { ask, tool, day } = m
    if (!isAsk(ask) || !isRevisitTool(tool)) return
    const replyTool = REVISIT_REPLY_TOOL[tool]
    const fail = () => post({ type: 'excel', ask, tool: replyTool, ok: false, code: EXCEL_FAILED })
    const rows = readRevisitRows(m.rows)
    if (!rows || !isDay(day)) return fail()
    void import('@/lib/patients/revisitExcel')
      .then((lib) => {
        const bytes = lib.buildRevisitExcel(rows)
        post({ type: 'excel', ask, tool: replyTool, ok: true, bytes, fileName: revisitExcelName(tool, day), count: rows.length })
      })
      .catch(fail)
  }

  function route(message: unknown) {
    if (!isRecord(message)) return
    switch (message.type) {
      case 'plan':
        return onPlan(message)
      case 'piece':
        return onPiece(message)
      case 'past':
        return onPast(message)
      case 'expect':
        return onExpect(message)
      case 'people':
        return onPeople(message)
      case 'stored':
        return onStored(message)
      case 'reload':
        beginLoad()
        startCycle()
        // 그 전 흐름의 답은 더 쓰지 않는다. 화면이 알려 오지 않으면 다 푼 자료가 메모리에 그대로 남는다
        assembler.discardUntaken()
        return
      case 'build':
        return onBuild(message)
      case 'filter':
        return onFilter(message)
      case 'mark':
        return onMark(message)
      case 'list':
        return onList(message)
      case 'mark-many':
        return onMarkMany(message)
      case 'revisit-mark':
        return onRevisitMark(message)
      case 'recall-mark':
        return onRecallMark(message)
      case 'excel':
        return onExcel(message)
      case 'revisit-excel':
        return onRevisitExcel(message)
      case 'gcal-list':
        return onGcalList(message)
      case 'kakao':
        return answerKakao(message)
      // 컴퓨터끼리 맞추기. 읽지 못한 답은 화면이 시간으로 끝낸다
      case 'share-on':
        return share.start()
      case 'share-key':
        return void share.readKey(message as Parameters<typeof share.readKey>[0]).catch(noop)
      case 'share-pull':
        return void share.pull(message as Parameters<typeof share.pull>[0]).catch(noop)
      case 'share-pushed':
        return share.pushed(message as Parameters<typeof share.pushed>[0])
    }
  }

  function routePort(message: unknown) {
    if (!isRecord(message)) return
    const { type, id } = message
    if (type === 'sent') {
      if (flight && message.ticket === flight.ticket) settle(message.ok === true, isErrorCode(message.code) ? message.code : STORE_FAILED)
      return
    }
    if (typeof id !== 'string') return
    if (type === 'chunk') {
      if (typeof message.seq === 'number' && typeof message.data === 'string') assembler.chunk(id, message.seq, message.data)
      else assembler.abort(id, BAD_REPLY)
    } else if (type === 'end') {
      if (typeof message.count === 'number' && typeof message.bytes === 'number' && typeof message.sha256 === 'string') {
        assembler.end(id, message.count, message.bytes, message.sha256)
      } else assembler.abort(id, BAD_REPLY)
    } else if (type === 'abort') {
      assembler.abort(id, isErrorCode(message.code) ? message.code : BAD_REPLY)
    }
  }

  return {
    onScreen(message: unknown): void {
      try {
        route(message)
      } catch {
        // 메시지 하나로 Worker가 멈추지 않는다. 오류 글에는 환자 값이 섞일 수 있어 어디에도 싣지 않는다
      }
    },

    onPort(message: unknown): void {
      try {
        routePort(message)
      } catch {
        // onScreen과 같다
      }
    },

    // 새 포트를 받으면 옛 포트의 답은 오지 않는다(통로를 닫으면 답이 사라진다). 줄이 멈추지 않게 실패로 친다
    setPort(next: Port): void {
      port = next
      if (flight) settle(false, DISCONNECTED)
    },
  }
}
