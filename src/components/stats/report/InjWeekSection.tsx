'use client'

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { Section } from '@/components/stats/sections/parts'
import { groupKey, rowKey } from '@/components/stats/treatmentView'
import { errorCodeOf } from '@/components/stats/useStatsWorker'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { InjWeekAskFn, InjWeekMonth, InjWeekPage, InjWeekSaved, InjWeekSavedView, InjWeekView } from '@/types/injWeek'
import type { SavedRevenueDay } from '@/types/revenue'
import type { StatsRxGroup } from '@/types/rxGroups'
import { injCohort } from './injCohort'
import { injDoctorNames } from './injDoctor'
import { InjComparePaper, InjRatePaper, InjWeekPaper, injSheetCount } from './InjWeekPaper'
import { injRates } from './injRate'
import { injSalesOf, injSalesSpan } from './injSales'
import { defaultInjGroup, injGroupChoice, savedAsk } from './injWeekSaved'
import { injPaper, savedClock, savedMonths, savedStamp, type InjPaperContext, type InjPaperView } from './injWeekText'

// 주차별 치료 현황 카드 (spec inj-week REQ-8402 · REQ-8404, design.md §6, 시안 docs/mockups/inj-week 3판 · 글자 '치료'는 treat-week REQ-1901, 시안 docs/mockups/treat-week 2판).
// 보고 카드 안 월간 보고서 다음 h3 칸. 고르기 줄(달 ◀▶ · 치료 묶음 · 인쇄할 달 · [인쇄] · 고를 수 있는 달) → 직접 덧붙일 말 → 종이(달마다 두 장, 원장님 셋 이상이면 더 — treat-print) → 종이 아래 글.
// 숫자는 통계 Worker가 이미 불러온 비트 자료로 센다(ask = useStatsWorker.injWeek). Worker로는 달 글자와 묶음 열쇠만 가고, 직접 쓴 말은 어디에도 보내거나 두지 않는다.
// 처음은 달 목록 없이 물어 Worker 기본 달을 받고 그 달을 고른 달로 둔다. 고른 달·묶음·[이 달만/최근 3달]·직접 쓴 말은 이 칸의 React 상태뿐이다.
// 새로 불러오면(loads가 바뀜) 같은 달·묶음으로 다시 묻고, 묻는 동안은 앞 종이를 그대로 둔다(AC-8402.7). 실패하면 종이 자리에 오류 카드다.
// Worker 답이 none·old-helper이면 칸을 그리지 않는다(AC-8402.1). 묶음이 하나도 없으면 묻지 않고 묶음 없음 상자다(AC-8402.5).
// [인쇄]는 <html data-print-mode="inj-week">를 둔 채 window.print()를 부르고 afterprint에서 지운다. 아래 인쇄 규칙은 그 표시가 있을 때만 종이(data-print-inj)만
// 이름 있는 쪽(@page inj-week, A4 가로)으로 종이마다 새 쪽에 낸다(AC-8404.1). 월간 보고서 인쇄 규칙은 그 표시가 있으면 비킨다(MonthlyReport, AC-8404.2).
// 규칙 글자에는 HTML로 바뀌는 글자(<·>·&)를 쓰지 않는다
// 저장본 카드(spec inj-save REQ-8205, design.md §4, 시안 docs/mockups/inj-save 시안 1): saved가 있으면 묻기 = savedAsk(고른 묶음 열쇠의 저장본 줄만)이고 Worker 묻기·loads·loadedOn은 쓰지 않는다.
// 달은 그 묶음이 저장된 달만, 고르기 줄 끝 안내 한 줄은 그 묶음 줄의 저장 시각 글, 종이 머리는 '… 저장'이다. 비트 묶음 없음·기간 밖 상자와 [묶음 고치기]는 없다
// 저장본 아무 묶음 고르기(spec treat-week REQ-1907, design.md §6, 시안 docs/mockups/treat-week 2판): '치료 묶음' 칸 = 처방이 든 묶음(묶음 차례), 처음 값 =
// injGroupChoice(목록, saved.chosen). 고르면 그 자리에서 그 묶음 줄만으로 다시 그리고 서버에는 아무것도 쓰지 않는다. 고른 달이 그 묶음에 없으면 그 묶음의 기본 달이다.
// 그리는 차례: 읽기 실패 → 오류 카드 · 저장본 0 → 저장 없음 상자(관리자만 칸 하나 고르기 줄) · 처방 든 묶음 0 → 묶음 없음 칸 + 상자 ·
// 고른 묶음 줄 0 → 칸 하나 + 아직 저장 안 된 묶음 상자 · 그 밖 → 고르기 줄 + 종이. 저장본 상태가 바뀌어도 고르기 칸은 같은 자리에 남는다(고르는 중 포커스 유지)
// 함께 볼 묶음 · 원장님별 치료율 장(spec treat-rate REQ-2565, design.md 'InjWeekSection.tsx', 시안 docs/mockups/treat-rate): 고르기 줄 '인쇄할 달' 뒤 누름 단추 무리
// (고른 묶음을 뺀 처방 든 묶음, 처음 = 앞 셋, 셋까지). 종이가 있으면 눌린 묶음마다 같은 달 목록으로 더 묻고(비트 = ask, 저장본 = 그 묶음 열쇠 줄의 savedAsk),
// 달마다 원장님 비교 다음에 원장님별 치료율 장. 그 묶음 답이 실패·준비 안 됨·그 달 없음이면 그 칸은 '–'. 고른 것은 이 칸의 React 상태뿐, 서버에 쓰지 않는다
// 신환 따라가기(spec treat-cohort REQ-2576, design.md §8): 원장님별 치료율 장에 그 장의 cohort 보기(injCohort(장, 그 장 ctx, who))를 넘긴다 —
// 원장님 다섯 이하면 같은 장 아래, 여섯 이상이면 따로 한 장(InjRatePaper). 장에 cohort가 없으면(이 기능 전 저장본) '아직 없어요' 상자. 서버에 쓰지 않는다
// 원장님 한 분만 보기(spec doctor-pick REQ-2721 · REQ-2724, design.md §2, 시안 docs/mockups/doctor-pick): ctx.only = X로 종이 · 원장님별 치료율 · 신환 따라가기를
// 그 원장님 것만 그린다(장 수도 한 분 기준). 고르는 칸은 아래 doctor-check 체크 칸이 맡는다
// 원장님 한 분 빼고 보기(spec doctor-skip REQ-2731 · REQ-2732, design.md §2, 시안 docs/mockups/doctor-pick/notes.md): ctx.skip으로 나머지 원장님 것을 그린다
// 원장님 체크 칸(spec doctor-check REQ-2741 · REQ-2742, design.md §2, 시안 docs/mockups/doctor-pick/notes.md): '원장님' 고르기 칸 대신 '치료 묶음' 칸 바로 뒤
// 이름표 '원장님' + 이름마다 체크 칸(이름 목록 차례, 이름 둘 이상일 때만, 처음 모두 체크). 체크를 푼 이름(dropped)만 상태로 두고 실제 뺀 이름 = dropped ∩ 이름 목록 —
// 그것이 이름 목록 모두면 모두 체크로 돌린다. 체크가 하나 남으면 그 칸은 누를 수 없다. 장마다 그 달 뺀 이름이 없으면 '전체', 그 달 체크한 분이 하나면 ctx.only,
// 둘 이상이면 ctx.skip = 그 달 뺀 이름들(이름 목록 차례), 없으면 종이 대신 상자(인쇄 안 됨 · 장 수 0). 체크는 이 칸의 React 상태뿐 — 서버 · 브라우저 저장소에 쓰지 않는다
// 통계 탭 원장님 체크 칸(spec stats-board REQ-10044 AC-10044.8, design.md §28): 통계 화면이 위 체크 줄의 뺀 목록을 skip prop으로 주면 자기 '원장님' 체크 줄을
// 그리지 않고 dropped 대신 그 목록을 쓴다(장마다 규칙은 위와 같다). 그때는 '모두 빠지면 모두 체크로 되돌림'을 하지 않는다 — 위 체크 칸이 한 분은 남기지만
// 그분이 이 종이에 없을 수 있어, 그 달 남은 이름이 없으면 상자다. skip prop이 없으면 지금 그대로다
// 1장 '맨 위 요약' 고르기(spec stats-board REQ-10055, design.md §35, 시안 docs/mockups/inj-kpi-hospital): 보이는 장에서 실제로 뺀 이름(off)이 있으면 '인쇄할 달' 칸 바로 뒤에
// 무리 '맨 위 요약' [병원 전체](처음 값) · [체크한 원장님만]. 병원 전체면 뺀 이름이 있는 달의 종이 ctx에 hospitalKpis: true. 고른 값은 이 브라우저 저장소
// 'ssk-stats-inj-kpi'('hospital' · 'picked')에 누를 때만 쓰고(쓰기 오류 무시) 처음 그릴 때 읽는다(없거나 다른 값 · 읽기 오류면 병원 전체)

export type InjWeekAsk = InjWeekAskFn

const PRINT_MODE = 'inj-week'
const MODE = `html[data-print-mode="${PRINT_MODE}"]`
const PRINT_CSS = [
  '@media print {',
  '@page inj-week { size: A4 landscape; margin: 8mm; }',
  `${MODE} body *:not([data-print-inj], [data-print-inj] *, :has([data-print-inj])) { display: none !important; }`,
  `${MODE} :has([data-print-inj]) { margin: 0; padding: 0; border: 0; box-shadow: none; background: none; gap: 0; max-width: none; display: block; width: auto; min-width: 0; overflow: visible; }`,
  `${MODE} [data-print-inj] { page: inj-week; break-after: page; zoom: var(--inj-zoom, 0.94); min-height: 0; aspect-ratio: auto; height: auto; overflow: visible; box-shadow: none; border: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }`,
  '}',
].join(' ')

const TITLE = '주차별 치료 현황'
const LEAD = '원장님별로 주마다 신환·재진 치료율과 진료비를 봐요. '
const DESC = `${LEAD}비트로 불러온 기간 안의 달만 고를 수 있어요.`
// 저장본 카드 글(inj-save AC-8205.2·8205.4·8205.6): 보는 중(관리자) · 그 병원
type Who = InjWeekSavedView['who']
const SAVED_DESC: Readonly<Record<Who, string>> = {
  admin: `${LEAD}그 병원 비트 PC가 저장한 달만 고를 수 있어요.`,
  clinic: `${LEAD}비트 PC가 저장한 달만 고를 수 있어요.`,
}
const GROUP_LABEL = '치료 묶음'
// '원장님' 체크 칸 이름표(doctor-check AC-2741.1)와 그 달에 체크한 원장님이 없을 때 상자(AC-2742.5): 체크한 분이 하나면 그 이름, 둘 이상이면 '고른 원장님'
const DOCTOR_LABEL = '원장님'
const NO_DOCTOR_TITLE = (month: string, name: string) => `${monthNo(month)}월에는 ${name} 진료가 없어요`
const NO_PICKED_TITLE = (month: string) => `${monthNo(month)}월에는 고른 원장님 진료가 없어요`
const NO_DOCTOR_TEXT = '다른 달을 고르거나 원장님을 더 체크하면 보여요.'
const EMPTY_TITLE = '아직 저장된 치료 현황이 없어요'
const EMPTY_TEXT: Readonly<Record<Who, string>> = {
  admin: '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.',
  clinic: '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.',
}
const savedNote = (who: Who, clock: string, months: string) =>
  who === 'admin' ? `그 병원 비트 PC에서 ${clock}에 저장한 숫자예요 · 저장된 달: ${months}` : `비트 PC에서 ${clock}에 저장한 숫자예요 · 이 PC에서 비트를 불러오면 새 숫자로 바뀌어요`
// 고른 묶음 열쇠의 저장본 줄이 없을 때(treat-week AC-1907.3)
const UNSAVED_TITLE = (name: string) => `'${name}' 묶음은 아직 저장되지 않았어요`
const UNSAVED_TEXT: Readonly<Record<Who, string>> = {
  admin: '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 이 묶음도 최근 3달이 저절로 저장돼요.',
  clinic: '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 이 묶음도 최근 3달이 저절로 저장돼요.',
}
const NO_GROUPS = '묶음 없음'
const MEMO = '총평에 직접 덧붙일 말'
const MEMO_PLACEHOLDER = '예: 재진 상담 문구 다시 정하기'
const MEMO_HINT = '이 칸은 저장되지 않아요. 인쇄할 때 총평 아래에 들어가요.'
const NO_GROUP_TITLE = '처방 묶음이 없어요'
const NO_GROUP_TEXT = "치료율을 셀 처방 묶음이 있어야 해요. [진료·처방] 탭 '처방 묶음'의 [묶음 고치기]에서 묶음을 만들고 다시 불러오면 보여요."
// 저장본은 있는데 처방이 든 묶음이 없을 때(treat-week AC-1907.5): [묶음 고치기] 없음
const SAVED_NO_GROUP_TEXT = "치료율을 셀 처방 묶음이 있어야 해요. [진료·처방] 탭 '처방 묶음'에서 묶음을 만들면 다음 저장부터 보여요."
const EDIT_GROUPS = '묶음 고치기'
// 종이 아래 글(AC-8402.3, treat-print AC-2554.2·2554.3, treat-rate AC-2565.3, treat-cohort AC-2576.2): 달 수와 장 수(달마다 injSheetCount의 합 —
// 원장님 셋 이상인 달은 장이 늘고, 여섯 이상이면 신환 따라가기가 따로 한 장). 한 달 글은 함께 담기와 상관없이 같다
const printCaption = (months: number, sheets: number) =>
  months <= 1
    ? `[인쇄]를 누르면 이 종이 ${sheets}장(주차별 현황 · 원장님 비교 · 원장님별 치료율 · 신환 따라가기)이 A4 가로로 나와요.`
    : `최근 3달을 고르면 모두 ${sheets}장이 인쇄돼요.`
// 함께 볼 묶음(treat-rate AC-2565.1): 셋까지. 셋이 눌렸으면 안 눌린 단추는 누를 수 없다
const EXTRA_LABEL = '함께 볼 묶음'
const EXTRA_MAX = 3
const EXTRA_LOCKED = 'aria-disabled:cursor-default aria-disabled:text-st-muted aria-disabled:hover:bg-surface'
// 1장 '맨 위 요약'(stats-board AC-10055.3 · AC-10055.4): 병원 전체(처음 값) · 체크한 원장님만, 이 브라우저 저장소 열쇠
type KpiMode = 'hospital' | 'picked'
const KPI_LABEL = '맨 위 요약'
const KPI_CHOICES: readonly (readonly [KpiMode, string])[] = [
  ['hospital', '병원 전체'],
  ['picked', '체크한 원장님만'],
]
const KPI_KEY = 'ssk-stats-inj-kpi'
// 처음 그릴 때 고른 값: 저장소가 'picked'면 체크한 원장님만, 없거나 다른 값 · 읽기 오류면 병원 전체
function readKpiMode(): KpiMode {
  try {
    return localStorage.getItem(KPI_KEY) === 'picked' ? 'picked' : 'hospital'
  } catch {
    return 'hospital'
  }
}

// 고르기 줄(시안 .tools): 넘치면 다음 줄
const TOOLS = 'mt-3 flex flex-wrap items-center gap-x-4 gap-y-2'
const TOOL = 'inline-flex items-center gap-2 text-small whitespace-nowrap text-st-ink-2 not-print:max-md:flex-wrap'
// 달 ◀ YYYY년 M월 ▶(시안 .month)
const MONTH = 'inline-flex items-center overflow-clip rounded-control border border-line-strong bg-surface'
const MONTH_BUTTON = `h-8 w-8 cursor-pointer text-st-ink-2 hover:bg-canvas aria-disabled:cursor-default aria-disabled:text-st-muted aria-disabled:hover:bg-surface ${ds.focusRing}`
const MONTH_NAME = 'border-x border-line-strong px-3 leading-8 font-semibold text-st-ink'
const SELECT = `h-8 min-w-32 cursor-pointer rounded-control border border-line-strong bg-surface px-1.5 text-small text-ink transition hover:border-muted disabled:cursor-default disabled:text-st-muted ${ds.focusRing}`
const RANGE = 'text-caption text-st-muted'
// '원장님' 체크 칸 줄(doctor-check AC-2741.1): 고르기 줄 칸 모양 안에서 한 줄, 넘치면 다음 줄. 체크 칸 하나 = 체크 상자 + 이름
const DOCTOR_CHECKS = 'inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-st-ink-2'
const DOCTOR_CHECK = 'inline-flex cursor-pointer items-center gap-1.5 has-disabled:cursor-not-allowed'
// 상자 둘(시안 .box): 테두리 + 옅은 바탕. 안에 상자가 없다
const BOX = 'mt-4 rounded-control border border-line-strong bg-st-canvas px-5 py-4'
const BOX_TITLE = 'text-st-15 leading-6 font-semibold text-st-ink'
const BOX_TEXT = 'mt-1 text-small text-st-ink-2'
// 직접 덧붙일 말(시안 .memo)
const MEMO_WRAP = 'mt-4 grid gap-1.5'
const MEMO_LABEL = 'text-small font-semibold text-st-ink-2'
const MEMO_FIELD = `min-h-14 w-full resize-y rounded-control border border-line-strong bg-surface px-3 py-2 text-small text-ink placeholder:text-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden`
// 종이들(시안 .papers): 종이는 A4 가로 폭 그대로이고 칸이 좁으면 종이 줄만 옆으로 밀린다(PC 화면만)
const PAPERS = 'mt-4 overflow-x-auto'
const PAPERS_LIST = 'grid w-max min-w-full justify-items-center gap-4'

// 인쇄 한 쪽 안쪽 폭·높이(96dpi). A4 가로 297×210mm에서 여백 8mm면 1062×733px이지만, 인쇄 창 여백이 '기본'(약 10mm)이어도
// 한 쪽에 들게 여유를 둔다(실제 PDF로 11월(덜 불러온 달) 1장이 724px에서 넘친 것을 보고 정함)
const PAGE_W = 1040
const PAGE_H = 700
const MIN_ZOOM = 0.75
// [인쇄] 직전: 종이마다 화면 폭(1120px) 그대로의 내용 높이를 재어 한 쪽에 들게 줄일 비율(--inj-zoom)을 둔다.
// 너무 작아지지 않게 0.75 아래로는 줄이지 않는다(그보다 길면 브라우저가 쪽을 나눈다 — 원장님이 아주 많을 때)
function fitPapers(box: HTMLElement | null): void {
  if (!box) return
  for (const paper of box.querySelectorAll<HTMLElement>('[data-print-inj]')) {
    paper.style.minHeight = '0'
    const w = paper.offsetWidth
    const h = paper.offsetHeight
    paper.style.minHeight = ''
    const zoom = Math.max(MIN_ZOOM, Math.min(1, w > 0 ? PAGE_W / w : 1, h > 0 ? PAGE_H / h : 1))
    paper.style.setProperty('--inj-zoom', zoom.toFixed(3))
  }
}
const CAPTION = 'text-caption text-st-muted'

type Span = 'one' | 'three'
// 마지막 답에서 그리는 것. hidden = none·old-helper(칸 없음). rows = 그 답을 낸 저장본 줄(그 묶음만, 비트 불러옴은 null).
// version · key = 그 답을 낸 묻기의 판 · 묶음 열쇠(함께 볼 묶음은 지금 판의 답이 왔을 때만 더 묻는다)
type Shown =
  | { kind: 'hidden' }
  | { kind: 'no-group' }
  | { kind: 'failed'; code: ErrorCode }
  | { kind: 'ready'; pages: InjWeekPage[]; groupName: string; rows: readonly InjWeekSaved[] | null; version: string; key: string }
// 함께 볼 묶음 답 한 칸(묶음 열쇠 · 달마다): 그 달 장(실패·준비 안 됨·그 달 없음이면 null)과 그 답을 낸 판
type ExtraMonth = { version: string; month: InjWeekMonth | null }
// 눌린 묶음 하나의 묻기: 묶음 열쇠 · 판 · 묻기(저장 줄이 없으면 null)
type ExtraAsk = { group: StatsRxGroup; key: string; version: string; ask: InjWeekAsk | null }
const extraSlot = (key: string, month: string) => `${key}|${month}`
// 달마다 그릴 것: 종이 보기 하나, 또는 체크한 원장님이 그 달에 없으면 상자 제목(doctor-check AC-2742.5)
type Sheet = { month: string; page: InjWeekPage; ctx: InjPaperContext; view: InjPaperView } | { month: string; missing: string }

const monthName = (month: string) => `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`
const monthNo = (month: string) => Number(month.slice(5, 7))
const dotted = (ymd: string) => ymd.replaceAll('-', '.')
// version = 불러온 횟수(Worker) 또는 저장본 달·시각 목록(저장본) — 바뀌면 같은 달도 다시 묻는다
const requestKey = (version: string, group: string, months: readonly string[]) => `${version}|${group}|${months.join(',')}`

// 묻는 달(AC-8402.3): 이 달만 = 고른 달, 최근 3달 = 그 앞 두 달 가운데 available에 있는 달(오래된 차례) + 고른 달.
// 고른 달은 늘 묻는다 — available에서 빠졌으면 Worker가 장 없이 새 available을 답하고 화면은 기간 밖 상자다(AC-8402.6)
function askedMonths(month: string, span: Span, available: readonly string[] | null): string[] {
  if (span === 'one') return [month]
  const before = [addMonths(month, -2), addMonths(month, -1)].filter((m) => available === null || available.includes(m))
  return [...before, month]
}

type Props = {
  ask: InjWeekAsk
  loads: number // 비트에서 불러온 횟수(새로 불러오면 는다)
  loadedOn: string // 마지막 비트 불러오기가 끝난 한국 날짜(종이 머리 'YYYY-MM-DD 불러옴')
  hospitalName: string
  groups: readonly StatsRxGroup[] // 처방별 추세 묶음
  onEditGroups(): void // [묶음 고치기]: 진료·처방 탭 '처방 묶음' 카드로(stats-board AC-10045.5)
  saved?: InjWeekSavedView // 있으면 저장본 카드(inj-save REQ-8205 · treat-week REQ-1907)
  skip?: readonly string[] // 있으면 통계 탭 원장님 체크 칸의 뺀 목록(stats-board AC-10044.8): 자기 체크 줄 없이 이것을 쓴다
  onDoctors?: (names: string[]) => void // 보이는 장의 원장님 이름이 정해지거나 바뀌면 · 내려가면 [](stats-board AC-10054.2): 보고 탭 체크 줄에 더한다
  loadSales?: (span: DateRange) => Promise<readonly SavedRevenueDay[]> // 매출 탭과 같은 매출 날 줄 읽기(stats-board AC-10056.4): 1장 맨 위 돈 세 칸
  salesRevision?: number // 바뀌면 매출 날 줄을 다시 읽는다(비트 매출 읽기가 끝난 횟수, AC-10056.4 · AC-10056.5)
}

// 원장님 이름 목록을 글 하나로 견줄 때의 사이 글자(이름에 없는 글자)
const NAME_SEP = '\u0000'

export function InjWeekSection({ ask, loads, loadedOn, hospitalName, groups, onEditGroups, saved, skip, onDoctors, loadSales, salesRevision }: Props) {
  const ids = { month: useId(), span: useId(), memo: useId(), doctor: useId() }
  const [month, setMonth] = useState<string | null>(null)
  const [span, setSpan] = useState<Span>('one')
  const [picked, setPicked] = useState<string | null>(null)
  const [note, setNote] = useState('')
  // '원장님' 체크 칸에서 체크를 푼 이름(doctor-check AC-2741.2 · 2741.3). [] = 모두 체크
  const [dropped, setDropped] = useState<readonly string[]>([])
  // '맨 위 요약' 고른 값(stats-board AC-10055.4): 저장소에는 누를 때만 쓴다
  const [kpiMode, setKpiMode] = useState<KpiMode>(readKpiMode)
  const [info, setInfo] = useState<{ range: DateRange; available: string[] } | null>(null)
  const [shown, setShown] = useState<Shown | null>(null)
  // 매출 탭 매출 날 줄(stats-board AC-10056.4): 읽은 열쇠(span · salesRevision)와 줄. rows = null이면 읽기 실패 · 배열 아닌 답
  const [sales, setSales] = useState<{ key: string; rows: readonly SavedRevenueDay[] | null } | null>(null)
  // 마지막으로 답을 받은 묻기(불러오기 수 · 묶음 열쇠 · 달). 같은 묻기를 되풀이하지 않는다
  const answered = useRef<string | null>(null)
  const papersBox = useRef<HTMLDivElement>(null)
  // 함께 볼 묶음: 눌린 묶음 rowKey(null = 처음 규칙), 답(묶음 열쇠 · 달마다), 이미 부른 묻기, 묶음마다 마지막으로 부른 판(늦게 온 옛 판 답은 버린다)
  const [extra, setExtra] = useState<string[] | null>(null)
  const [extraMonths, setExtraMonths] = useState<Readonly<Record<string, ExtraMonth>>>({})
  const extraAsked = useRef(new Set<string>())
  const extraLatest = useRef(new Map<string, string>())

  const state = saved?.state
  const rows = state?.kind === 'ready' ? state.rows : null

  // 묶음 목록 = 처방이 든 묶음(묶음 차례). 처음 묶음: 비트 불러옴은 defaultInjGroup(AC-8402.2 — 이름에 '주사'가 든 첫 묶음, 없으면 첫 묶음),
  // 저장본은 injGroupChoice(목록, saved.chosen)(treat-week AC-1907.1 — 관리자가 전에 고른 묶음, 없으면 같은 기본 규칙)
  const choices = groups.filter((group) => group.codes.length > 0)
  const preset = defaultInjGroup(choices)
  const fallback =
    saved !== undefined
      ? (injGroupChoice(choices, saved.chosen ?? null) ?? undefined)
      : preset === null
        ? undefined
        : choices.find((group) => group.name === preset.name && groupKey(group.codes, group) === preset.key)
  const chosen = choices.find((group) => rowKey(group) === picked) ?? fallback
  const key = chosen === undefined ? null : groupKey(chosen.codes, chosen)
  const groupName = chosen?.name ?? ''
  // 저장본은 고른 묶음 열쇠의 줄만 본다 — 같은 달에 다른 묶음 줄이 있다(AC-1907.2). 묻기는 그 줄이 바뀔 때만 새로 만든다
  const groupRows = useMemo(() => (rows === null ? null : rows.filter((row) => row.grp === key)), [rows, key])
  const fromSaved = useMemo(() => (groupRows === null ? null : savedAsk(groupRows)), [groupRows])
  const asking = fromSaved ?? ask
  const version = groupRows === null ? String(loads) : groupRows.map((row) => `${row.month}@${row.savedAt}`).join(',')
  // 묻는 열쇠: 저장본은 고른 묶음 줄이 있을 때만 묻는다(읽기 실패·저장본 없음·처방 든 묶음 없음·아직 저장 안 된 묶음이면 묻지 않음)
  const askKey = saved === undefined || (groupRows !== null && groupRows.length > 0) ? key : null
  const months = month === null ? [] : askedMonths(month, span, info?.available ?? null)
  const monthsKey = months.join(',')

  useEffect(() => {
    if (askKey === null) return
    const asked = monthsKey === '' ? [] : monthsKey.split(',')
    if (answered.current === requestKey(version, askKey, asked)) return
    let current = true
    asking({ months: asked, group: askKey }).then(
      (view) => {
        if (!current) return
        if (view.kind !== 'ready') {
          answered.current = requestKey(version, askKey, asked)
          setShown(view.kind === 'no-group' ? { kind: 'no-group' } : { kind: 'hidden' })
          return
        }
        // 달 목록 없이 물었으면 Worker 기본 달(받은 장의 달, available이 비면 불러온 범위 첫 날의 달)을 고른 달로 둔다
        const first = view.pages[0]?.month.month ?? monthOf(view.range.from)
        answered.current = requestKey(version, askKey, asked.length > 0 ? asked : [first])
        if (asked.length === 0) setMonth((m) => m ?? first)
        setInfo({ range: view.range, available: view.available })
        setShown({ kind: 'ready', pages: view.pages, groupName, rows: groupRows, version, key: askKey })
      },
      (error: unknown) => {
        if (!current) return
        answered.current = requestKey(version, askKey, asked)
        setShown({ kind: 'failed', code: errorCodeOf(error) })
      },
    )
    return () => {
      current = false
    }
  }, [asking, version, askKey, monthsKey, groupName, groupRows])

  // 함께 볼 묶음(treat-rate AC-2565.1): 고른 묶음을 뺀 처방 든 묶음(묶음 차례). 눌린 것은 그 차례대로, 처음(null)은 앞 셋
  const chosenId = chosen === undefined ? null : rowKey(chosen)
  const others = choices.filter((group) => rowKey(group) !== chosenId)
  const pressedIds = extra ?? others.slice(0, EXTRA_MAX).map(rowKey)
  const pressed = others.filter((group) => pressedIds.includes(rowKey(group)))
  // 눌린 묶음마다 묻기(AC-2565.2): 비트 불러옴 = ask(판 = 불러오기 수), 저장본 = 그 묶음 열쇠 줄의 savedAsk(판 = 그 줄 달·시각), 줄이 없으면 묻지 않는다(칸 '–')
  const extraAsks = pressed.map((group): ExtraAsk => {
    const key = groupKey(group.codes, group)
    if (saved === undefined) return { group, key, version: String(loads), ask }
    const own = rows?.filter((row) => row.grp === key) ?? []
    return { group, key, version: own.map((row) => `${row.month}@${row.savedAt}`).join(','), ask: own.length > 0 ? savedAsk(own) : null }
  })
  // 더 물을 달 = 지금 판·묶음의 답이 그린 장의 달(앞 판 장을 그대로 두고 다시 묻는 동안은 묻지 않는다)
  const current = shown?.kind === 'ready' && shown.key === askKey && shown.version === version ? shown : null
  const shownMonthsKey = current === null ? '' : current.pages.map((page) => page.month.month).join(',')

  // 그릴 때마다 본다: 눌린 묶음마다 그 달들 답이 지금 판에 없고 아직 부르지 않은 묻기면 한 번 부른다(같은 판 · 열쇠 · 달은 다시 묻지 않음)
  useEffect(() => {
    if (shownMonthsKey === '') return
    const asked = shownMonthsKey.split(',')
    for (const item of extraAsks) {
      const extraAsk = item.ask
      if (extraAsk === null || asked.every((m) => extraMonths[extraSlot(item.key, m)]?.version === item.version)) continue
      const request = requestKey(item.version, item.key, asked)
      if (extraAsked.current.has(request)) continue
      extraAsked.current.add(request)
      extraLatest.current.set(item.key, item.version)
      const keep = (view: InjWeekView | null) => {
        if (extraLatest.current.get(item.key) !== item.version) return
        setExtraMonths((before) => {
          const next = { ...before }
          for (const m of asked) {
            const month = view?.kind === 'ready' ? (view.pages.find((page) => page.month.month === m)?.month ?? null) : null
            next[extraSlot(item.key, m)] = { version: item.version, month }
          }
          return next
        })
      }
      extraAsk({ months: asked, group: item.key }).then(keep, () => keep(null))
    }
  })

  // 함께 볼 묶음 단추: 눌린 것은 끄고, 셋보다 적으면 켠다(셋이면 바뀌지 않음)
  const toggleExtra = (id: string) => {
    const now = pressed.map(rowKey)
    if (now.includes(id)) setExtra(now.filter((k) => k !== id))
    else if (now.length < EXTRA_MAX) setExtra([...now, id])
  }

  // 묶음 고르기: 저장본은 고른 달이 새 묶음 줄에 없으면 달을 비워 그 묶음의 기본 달을 묻는다(AC-1907.2). 비트 불러옴은 달 그대로.
  // 함께 볼 묶음은 다시 처음 규칙(treat-rate AC-2565.1)
  const pickGroup = (id: string) => {
    setPicked(id)
    setExtra(null)
    if (rows === null || month === null) return
    const next = choices.find((group) => rowKey(group) === id)
    const nextKey = next === undefined ? null : groupKey(next.codes, next)
    if (!rows.some((row) => row.grp === nextKey && row.month === month)) setMonth(null)
  }
  const desc = saved === undefined ? DESC : SAVED_DESC[saved.who]
  // 치료 묶음 칸: 처방이 든 묶음이 없으면 누를 수 없는 '묶음 없음' 하나
  const groupField = (
    <label className={TOOL}>
      {GROUP_LABEL}
      {chosen === undefined ? (
        <select disabled className={SELECT}>
          <option>{NO_GROUPS}</option>
        </select>
      ) : (
        <select value={rowKey(chosen)} onChange={(e) => pickGroup(e.target.value)} className={SELECT}>
          {choices.map((group) => (
            <option key={rowKey(group)} value={rowKey(group)}>
              {group.name}
            </option>
          ))}
        </select>
      )}
    </label>
  )

  // 저장본 상자(treat-week AC-1907.5 · 1907.3): 처방이 든 묶음이 없음 · 고른 묶음 줄이 없음. 이때 고르기 줄은 '치료 묶음' 칸 하나다
  const savedBox = groupRows === null ? null : chosen === undefined ? 'no-group' : groupRows.length === 0 ? 'unsaved' : null
  const full = savedBox === null
  // 저장본 모드에는 비트 묶음 없음·기간 밖 상자가 없다(AC-8205.3)
  const noGroup = saved === undefined && (key === null || shown?.kind === 'no-group')
  const failed = full && !noGroup && shown?.kind === 'failed' ? shown.code : null
  const outside = saved === undefined && !noGroup && failed === null && month !== null && info !== null && !info.available.includes(month)
  const pages = full && !noGroup && failed === null && !outside && shown?.kind === 'ready' ? shown.pages : []

  // 종이 원장님 알리기(stats-board REQ-10054 AC-10054.2, design.md §34): 보이는 장의 원장님 이름 글이 정해지거나 바뀌면 onDoctors(그 목록), 내려가면 onDoctors([]).
  // 그리기 전에 알린다(useLayoutEffect — 위 체크 줄 · 자기 체크 줄이 한 번 보였다 사라지는 깜빡임이 없게). onDoctors는 ref로 쥐어 새 함수를 받아도 다시 부르지 않는다
  const onDoctorsRef = useRef(onDoctors)
  useLayoutEffect(() => {
    onDoctorsRef.current = onDoctors
  })
  const docKey = saved !== undefined && state?.kind === 'failed' ? '' : injDoctorNames(pages).join(NAME_SEP)
  useLayoutEffect(() => {
    onDoctorsRef.current?.(docKey === '' ? [] : docKey.split(NAME_SEP))
  }, [docKey])
  useLayoutEffect(() => () => onDoctorsRef.current?.([]), [])

  // 1장 맨 위 돈 세 칸 = 매출 탭(stats-board REQ-10056 AC-10056.4, design.md §36): 보이는 장들의 앞 달 첫 날 ~ 끝 날 매출 날 줄을 읽는다.
  // span이나 salesRevision이 바뀌면 다시 읽고, 내려가거나 열쇠가 바뀐 뒤 늦게 온 답은 버린다. 던짐 · 거부 · 배열 아닌 답은 rows = null(지금 숫자 그대로)
  const salesSpan = injSalesSpan(pages)
  const salesKey = loadSales === undefined || salesSpan === null ? null : `${salesSpan.from}|${salesSpan.to}|${salesRevision ?? 0}`
  useEffect(() => {
    if (salesKey === null || loadSales === undefined) return
    const [from, to] = salesKey.split('|')
    let live = true
    Promise.resolve()
      .then(() => loadSales({ from: from!, to: to! }))
      .then(
        (rows) => {
          if (live) setSales({ key: salesKey, rows: Array.isArray(rows) ? rows : null })
        },
        () => {
          if (live) setSales({ key: salesKey, rows: null })
        },
      )
    return () => {
      live = false
    }
  }, [salesKey, loadSales])
  const salesRows = sales !== null && sales.key === salesKey ? sales.rows : null

  // 저장본 읽기 실패(AC-8205.7): 고르기 줄 없이 오류 카드. 다시 읽기(retry — 처방 묶음 읽기 실패)가 오면 그 아래 [다시 읽기] 하나(treat-week AC-1907.7)
  if (saved !== undefined && state?.kind === 'failed') {
    const retry = saved.retry
    return (
      <Section title={TITLE}>
        <p className="mt-1 text-small text-st-muted">{desc}</p>
        <div className="mt-4">
          <ErrorCard code={state.code} />
        </div>
        {retry !== undefined && (
          <div className="mt-2">
            <button type="button" onClick={() => retry()} className={ds.button.secondarySmall}>
              다시 읽기
            </button>
          </div>
        )}
      </Section>
    )
  }
  // 저장본 없음(AC-8205.6 · treat-week AC-1907.4): 상자. 관리자는 그 위에 '치료 묶음' 칸 하나뿐인 고르기 줄, 그 병원은 고르기 줄 없음
  if (saved !== undefined && rows !== null && rows.length === 0) {
    return (
      <Section title={TITLE}>
        <p className="mt-1 text-small text-st-muted">{desc}</p>
        {saved.who === 'admin' && <div className={TOOLS}>{groupField}</div>}
        <div className={BOX}>
          <h4 className={BOX_TITLE}>{EMPTY_TITLE}</h4>
          <p className={BOX_TEXT}>{EMPTY_TEXT[saved.who]}</p>
        </div>
      </Section>
    )
  }

  // 비트 불러옴: 첫 답을 기다리는 동안과 none·old-helper는 칸이 없다(묶음이 없으면 묻지 않고 상자).
  // 저장본은 답을 기다리는 동안에도 고르기 줄을 그린다(묶음을 바꿔도 칸이 그대로 남게)
  if (askKey !== null && (shown?.kind === 'hidden' || (shown === null && saved === undefined))) return null

  const printable = pages.length > 0
  const prev = month === null || info === null ? null : ([...info.available].reverse().find((m) => m < month) ?? null)
  const next = month === null || info === null ? null : (info.available.find((m) => m > month) ?? null)
  const ctx: InjPaperContext = { hospitalName, groupName: shown?.kind === 'ready' ? shown.groupName : groupName, loadedOn, note }
  // 장마다 그 장을 답한 저장본 줄(그 묶음 · 그 달)의 묶음 이름·저장 시각(AC-8205.5 · AC-1907.2)
  // 그 장의 매출 탭 셈(AC-10056.4): 그 달 첫 날 ~ 끝 날 줄이 다 있을 때만(아니면 null — 지금 숫자), 앞 달은 모르면 null
  const salesOf = (page: InjWeekPage): NonNullable<InjPaperContext['hospitalSales']> | null => {
    if (salesRows === null) return null
    const now = injSalesOf(salesRows, { from: page.month.from, to: page.month.to })
    if (now === null) return null
    return { now, before: page.previous === null ? null : injSalesOf(salesRows, { from: page.previous.from, to: page.previous.to }) }
  }
  const ctxOf = (page: InjWeekPage): InjPaperContext => {
    const row = shown?.kind === 'ready' ? shown.rows?.find((r) => r.month === page.month.month) : undefined
    const base = row === undefined ? ctx : { ...ctx, groupName: row.group, savedAt: savedStamp(row.savedAt) }
    const hospitalSales = salesOf(page)
    return hospitalSales === null ? base : { ...base, hospitalSales }
  }
  // '원장님' 체크 칸(doctor-check AC-2741.1): 이름 목록 = 보이는 장들의 이름, 둘 이상일 때만 칸.
  // 실제 뺀 이름 = dropped ∩ 이름 목록(이름 목록 차례). 그것이 이름 목록 모두면 모두 체크로 돌린다(AC-2741.3 — 이름 목록이 비면 그대로 둔다)
  // 위 체크 칸이 뺀 목록을 주면(AC-10044.8) dropped 대신 그것을 쓰고, 자기 칸 · 모두 체크로 되돌리기는 없다
  const outer = skip !== undefined
  const doctorNames = injDoctorNames(pages)
  const doctorPick = !outer && doctorNames.length > 1
  const cut = doctorNames.filter((name) => (skip ?? dropped).includes(name))
  const allCut = !outer && doctorNames.length > 0 && cut.length === doctorNames.length
  if (allCut && dropped.length > 0) setDropped([])
  const off = allCut ? [] : cut
  // 체크한 이름(이름 목록 차례). 하나 남으면 그 칸은 누를 수 없다(AC-2741.2). single = 체크한 이름이 하나일 때 그 이름(상자 제목, AC-2742.5)
  const kept = doctorNames.filter((name) => !off.includes(name))
  const single = kept.length === 1 ? kept[0] : undefined
  const toggleDoctor = (name: string) => {
    if (off.includes(name)) setDropped(dropped.filter((other) => other !== name))
    else if (kept.length > 1) setDropped([...dropped, name])
  }
  // '맨 위 요약' 단추(AC-10055.4): 화면은 고른 값으로 바뀌고, 저장소 쓰기 오류는 무시한다
  const pickKpi = (value: KpiMode) => {
    setKpiMode(value)
    try {
      localStorage.setItem(KPI_KEY, value)
    } catch {
      // 저장소를 못 써도 화면은 고른 값 그대로
    }
  }
  // 병원 전체면 뺀 이름이 있는 달의 종이 ctx에 더한다(AC-10055.3)
  const hospital = kpiMode === 'hospital' ? { hospitalKpis: true } : {}
  // 달마다 종이 보기 하나(그리기와 종이 아래 장 수에 같이 쓴다, AC-2742.6). 그 달 뺀 이름이 없으면 '전체'(AC-2742.1 · 2742.2),
  // 그 달 체크한 분이 하나면 ctx.only(AC-2742.3), 둘 이상이면 ctx.skip = 그 달 뺀 이름들(이름 목록 차례, AC-2742.4), 없으면 상자(AC-2742.5)
  const views = pages.map((page): Sheet => {
    const month = page.month.month
    const base = ctxOf(page)
    const here = page.month.doctors.map((doc) => doc.name)
    const out = off.filter((name) => here.includes(name))
    if (out.length === 0) return { month, page, ctx: base, view: injPaper(page, base) }
    const stay = [...new Set(here.filter((name) => !off.includes(name)))]
    const [one] = stay
    if (one === undefined) return { month, missing: single === undefined ? NO_PICKED_TITLE(month) : NO_DOCTOR_TITLE(month, single) }
    const pageCtx: InjPaperContext = stay.length === 1 ? { ...base, only: one, ...hospital } : { ...base, skip: out, ...hospital }
    return { month, page, ctx: pageCtx, view: injPaper(page, pageCtx) }
  })
  // 원장님별 치료율 보기(AC-2565.2): 고른 묶음(그 장) + 눌린 묶음마다 그 달 답(없으면 null → '–')
  const rateOf = (page: InjWeekPage, pageCtx: InjPaperContext) =>
    injRates(
      page,
      [
        { name: pageCtx.groupName, month: page.month },
        ...extraAsks.map((item) => ({ name: item.group.name, month: item.ask === null ? null : (extraMonths[extraSlot(item.key, page.month.month)]?.month ?? null) })),
      ],
      pageCtx,
    )
  // 신환 따라가기 '아직 없어요' 상자 글의 주인(treat-cohort AC-2576.1): 저장본 카드 = saved.who, 비트 불러옴 = 그 병원
  const who: Who = saved?.who ?? 'clinic'
  // 고른 달 저장본(안내 한 줄): 고른 묶음 줄에서만 찾는다
  const pickedRow = groupRows?.find((row) => row.month === month) ?? null

  const print = () => {
    if (!printable) return
    fitPapers(papersBox.current)
    const root = document.documentElement
    root.dataset.printMode = PRINT_MODE
    window.addEventListener('afterprint', () => delete root.dataset.printMode, { once: true })
    window.print()
  }

  return (
    <Section title={TITLE}>
      <style>{PRINT_CSS}</style>
      <p className="mt-1 text-small text-st-muted">{desc}</p>
      <div className={TOOLS}>
        {full && month !== null && (
          <span className={TOOL}>
            <span id={ids.month}>달</span>
            <span role="group" aria-labelledby={ids.month} className={MONTH}>
              <button type="button" aria-label="앞 달" aria-disabled={prev === null || undefined} onClick={prev === null ? undefined : () => setMonth(prev)} className={MONTH_BUTTON}>
                ◀
              </button>
              <b className={MONTH_NAME}>{monthName(month)}</b>
              <button type="button" aria-label="다음 달" aria-disabled={next === null || undefined} onClick={next === null ? undefined : () => setMonth(next)} className={MONTH_BUTTON}>
                ▶
              </button>
            </span>
          </span>
        )}
        {groupField}
        {doctorPick && (
          <fieldset aria-labelledby={ids.doctor} className={DOCTOR_CHECKS}>
            <span id={ids.doctor}>{DOCTOR_LABEL}</span>
            {doctorNames.map((name) => {
              const on = !off.includes(name)
              return (
                <label key={name} className={DOCTOR_CHECK}>
                  <span className={ds.checkboxWrap}>
                    <input type="checkbox" checked={on} disabled={on && single !== undefined} onChange={() => toggleDoctor(name)} className={ds.checkbox} />
                    <Icon name="check" className={ds.checkboxMark} />
                  </span>
                  {name}
                </label>
              )
            })}
          </fieldset>
        )}
        {full && (
          <span className={TOOL}>
            <span id={ids.span}>인쇄할 달</span>
            <span role="group" aria-labelledby={ids.span} className={ds.segment.group}>
              {(
                [
                  ['one', '이 달만'],
                  ['three', '최근 3달'],
                ] as const
              ).map(([value, name]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={span === value}
                  onClick={() => {
                    setSpan(value)
                  }}
                  className={`${ds.segment.button} ${span === value ? ds.segment.on : ds.segment.off}`}
                >
                  {name}
                </button>
              ))}
            </span>
          </span>
        )}
        {full && off.length > 0 && (
          <div role="group" aria-label={KPI_LABEL} className={TOOL}>
            <span aria-hidden="true">{KPI_LABEL}</span>
            <span className={ds.segment.group}>
              {KPI_CHOICES.map(([value, name]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={kpiMode === value}
                  onClick={() => pickKpi(value)}
                  className={`${ds.segment.button} ${kpiMode === value ? ds.segment.on : ds.segment.off}`}
                >
                  {name}
                </button>
              ))}
            </span>
          </div>
        )}
        {full && others.length > 0 && (
          <div role="group" aria-label={EXTRA_LABEL} className={TOOL}>
            <span aria-hidden="true">{EXTRA_LABEL}</span>
            <span className={ds.segment.group}>
              {others.map((group) => {
                const id = rowKey(group)
                const on = pressed.includes(group)
                const locked = !on && pressed.length >= EXTRA_MAX
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    aria-disabled={locked || undefined}
                    onClick={locked ? undefined : () => toggleExtra(id)}
                    className={`${ds.segment.button} ${on ? ds.segment.on : `${ds.segment.off} ${EXTRA_LOCKED}`}`}
                  >
                    {group.name}
                  </button>
                )
              })}
            </span>
          </div>
        )}
        {full && (
          <button type="button" aria-disabled={!printable || undefined} onClick={print} className={ds.button.primarySmall}>
            인쇄
          </button>
        )}
        {saved !== undefined
          ? groupRows !== null &&
            pickedRow !== null && <span className={RANGE}>{savedNote(saved.who, savedClock(pickedRow.savedAt), savedMonths(groupRows.map((row) => row.month)))}</span>
          : info !== null && <span className={RANGE}>{`고를 수 있는 달: 비트로 불러온 기간(${dotted(info.range.from)} ~ ${dotted(info.range.to)}) 안`}</span>}
      </div>
      {savedBox === 'no-group' ? (
        <div className={BOX}>
          <h4 className={BOX_TITLE}>{NO_GROUP_TITLE}</h4>
          <p className={BOX_TEXT}>{SAVED_NO_GROUP_TEXT}</p>
        </div>
      ) : savedBox === 'unsaved' && saved !== undefined ? (
        <div className={BOX}>
          <h4 className={BOX_TITLE}>{UNSAVED_TITLE(groupName)}</h4>
          <p className={BOX_TEXT}>{UNSAVED_TEXT[saved.who]}</p>
        </div>
      ) : noGroup ? (
        <div className={BOX}>
          <h4 className={BOX_TITLE}>{NO_GROUP_TITLE}</h4>
          <p className={BOX_TEXT}>{NO_GROUP_TEXT}</p>
          <button type="button" onClick={() => onEditGroups()} className={`mt-3 ${ds.button.accentOutlineSmall}`}>
            {EDIT_GROUPS}
          </button>
        </div>
      ) : failed !== null ? (
        <div className="mt-4">
          <ErrorCard code={failed} />
        </div>
      ) : outside && month !== null && info !== null ? (
        <div className={BOX}>
          <h4 className={BOX_TITLE}>{`${monthNo(month)}월은 불러온 기간 밖이에요`}</h4>
          <p className={BOX_TEXT}>
            {`지금 불러온 기간은 ${dotted(info.range.from)} ~ ${dotted(info.range.to)}예요. 위 기간 카드에서 ${monthNo(month)}월이 들어가게 고른 뒤 [이 기간 불러오기]를 누르면 보여요. 전월 대비를 보려면 그 앞 달(${monthNo(addMonths(month, -1))}월)도 함께 불러와 주세요.`}
          </p>
        </div>
      ) : (
        printable && (
          <>
            <div className={MEMO_WRAP}>
              <label htmlFor={ids.memo} className={MEMO_LABEL}>
                {MEMO}
              </label>
              <textarea id={ids.memo} value={note} placeholder={MEMO_PLACEHOLDER} onChange={(e) => setNote(e.target.value)} className={MEMO_FIELD} />
              <p className={CAPTION}>{MEMO_HINT}</p>
            </div>
            <div data-paper="" className={PAPERS} ref={papersBox}>
              <div className={PAPERS_LIST}>
                {views.map((sheet) =>
                  'missing' in sheet ? (
                    <div key={sheet.month} className={BOX}>
                      <h4 className={BOX_TITLE}>{sheet.missing}</h4>
                      <p className={BOX_TEXT}>{NO_DOCTOR_TEXT}</p>
                    </div>
                  ) : (
                    <Fragment key={sheet.month}>
                      <InjWeekPaper view={sheet.view} />
                      <InjComparePaper view={sheet.view} />
                      <InjRatePaper view={sheet.view} rate={rateOf(sheet.page, sheet.ctx)} cohort={injCohort(sheet.page, sheet.ctx, who)} />
                    </Fragment>
                  ),
                )}
                <p className={CAPTION}>{printCaption(views.length, views.reduce((sum, sheet) => sum + ('missing' in sheet ? 0 : injSheetCount(sheet.view)), 0))}</p>
              </div>
            </div>
          </>
        )
      )}
    </Section>
  )
}
