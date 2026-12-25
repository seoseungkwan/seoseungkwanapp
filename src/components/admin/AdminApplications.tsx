'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { todayInKorea } from '@/lib/analytics/dates'
import { EMR_LABEL } from '@/lib/clinic/emrText'
import { listAdminHospitals, listApplications, setAdmin, setHospitalStatus, type AdminMark, type Application } from '@/lib/auth/admin'
import { deleteHospital, listHidden, removeHospitalFiles, setHidden } from '@/lib/auth/adminRemove'
import { listClinicHelpers, listHelperSeen, listUploadStatus, setUploadMonths, type UploadRow } from '@/lib/auth/adminSync'
import { listViewHospitals, setHospitalRegion, startAdminView, stopAdminView, type ViewHospital } from '@/lib/auth/adminView'
import { DEFAULT_FILL_MONTHS, fillChangedText } from '@/lib/autoUpload/range'
import { readMemoAutoList, type MemoAutoListItem } from '@/lib/storage/memoAuto'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { dropViewKey, readViewKey, setViewKey } from '@/lib/supabase/viewKey'
import { AdminNav } from './AdminNav'
import { DeleteClinicDialog } from './DeleteClinicDialog'
import { HelperNote, HelperState, type HelperLists } from './HelperCells'
import { MemoAutoTds, sortRows, type MemoSortDir } from './MemoAutoCells'
import { FillSelect, selectBox, UploadState } from './UploadCells'
import {
  adminBadgeOf,
  adminDoneMessage,
  adminRoleOf,
  amOwner,
  appliedOn,
  canRemove,
  countByTab,
  deletedMessage,
  doneMessage,
  EMPTY,
  hiddenDoneMessage,
  isMine,
  phoneText,
  REGION_CHOICES,
  regionDoneMessage,
  regionOfRow,
  rowsOf,
  TABS,
  viewTitle,
  withAdmin,
  withHidden,
  withRegion,
  withStatus,
  type Tab,
} from './applications'

// 관리자 · 가입 승인 (REQ-007, b2b-redesign REQ-220, ui-90 REQ-417, docs/UI_GUIDE.md '관리자'). 짜임은 목업 Admin.dc.html, 모양은 b2b-redesign 시안,
// 이름("가입 승인" = 계정 메뉴·탭 이름)·"관리자" 표시·말투(~요)는 ui-90 시안 docs/mockups/ui-90/app/gen.py admin_body.
// 목록은 브라우저가 읽는다(RLS: 관리자는 모든 병원). 상태는 DB 함수 set_hospital_status로만 바꾸고, 성공한 뒤에만 화면 줄을 옮긴다.
// '승인' 탭의 관리자 표시·정하기·빼기는 spec multi-admin(REQ-7703·REQ-7704, 시안 docs/mockups/multi-admin): 표시는 admin_hospitals(),
// 바꾸기는 DB 함수 set_admin으로만 하고 성공한 뒤에만 손에 든 표시를 고친다(목록을 다시 읽지 않는다).
// 안쪽 메뉴·'승인' 탭 이름 눌러 보기·지역 칸·본 기록 자리(bottom)·신청자 · 이메일 한 칸은 spec admin-view(REQ-8012·REQ-8022, design.md '관리자 화면',
// 시안 docs/mockups/admin-view ?s=admin-list). 관리자 화면은 다른 의원을 보는 중이어도 숨김이 없다(읽기만 바탕을 쓰지 않는다, AC-8012.4).
// '승인' 탭의 채울 기간·저절로 올림 칸·표 위 안내 줄·2차 칸 폭은 admin-view 2차(REQ-8022 AC-8022.2~8022.5, design.md '가입 승인 표 2차',
// 시안 ?s=admin-list 2차): 상태는 admin_auto_upload_list()로 함께 읽고, 채울 기간은 DB 함수 set_auto_upload_months로만 바꾼 뒤 손에 든 값만 고친다.
// '승인' 탭의 메모 설정 칸 셋 · 차례 · 안내 줄 · [보기]는 memo-auto(REQ-10714, design.md 11-5, 시안 docs/mockups/memo-auto ?s=admin): 숫자는
// admin_memo_auto_list()로 함께 읽고(못 읽으면 세 칸 '—' · 지금 차례, 화면 오류 없음), 줄은 이번 달 고친 메모 높은 차례가 기본이다.
// [보기]는 이름 단추와 같은 보기 시작 뒤 그 의원 설정 › 병원 문구 › 저절로 바뀐 것(/settings?ptab=auto)을 연다.
// [숨기기] · [다시 보이기] · [삭제]와 표 아래 '숨긴 의원' 단추는 clinic-remove(REQ-13601 · REQ-13604): 숨기기는 이 목록에서만, 삭제는 주 관리자만.
// 숨긴 목록만은 못 읽어도 화면을 멈추지 않고 모두 보인다. 시안 없이 지금 단추 · 확인 창 모양을 그대로 썼다(사용자 "바로 배포까지해")
// '승인' 탭 '저절로 올림' 오른쪽 '도우미' 칸(비트 · 의사랑 PC 도우미의 판과 마지막 연결 때)과 그 안내 줄은 helper-status(REQ-18404) · uis-helper-status(REQ-20503). 이 목록만은 못 읽어도 화면을 멈추지 않는다(칸 '—', 안내 줄 없음)
// 앱 틀(위쪽 띠·탭 띠·<main>)은 (app)/layout의 AppShell이 준다

// multi-admin requirements.md '화면 글자' INTRO 전체(지금 두 문장 끝에 한 문장을 더함) + admin-view 한 문장(시안 T.adminIntro)
const INTRO =
  '승인하면 그 계정은 바로 대시보드를 쓸 수 있어요. 거절한 신청은 거절 탭에서 되돌릴 수 있어요. 승인 탭에서 관리자를 정하거나 뺄 수 있어요. 의원 이름을 누르면 그 의원 화면을 읽기만 할 수 있어요. 숨기기는 이 목록에서만 안 보이게 해요. 삭제는 주 관리자만 할 수 있어요.'
// 지역 모름 고르기 상자의 마우스 글(admin-view design.md '화면 글자')
const REGION_UNKNOWN_TIP = '병원 정보에 주소가 없어 지역을 몰라요. 골라 주세요.'
// '승인' 탭 표 위 안내 줄(admin-view design.md '화면 글자' 2차). 글은 앱을 안 열어도 올리는 방식에 맞게 바꿈(helper-status AC-18404.5)
const AUTO_NOTE_TITLE = '저절로 올림'
const AUTO_NOTE =
  '의원 비트 PC가 켜져 있으면, 어제까지 아직 안 올라온 날의 매출·통계 숫자를 하루 네 번 사이트에 올려요. 앱을 열거나 로그인하지 않아도 돼요(도우미 0.30.0부터, 옛 판은 앱을 열 때 올려요). 채울 기간이 길면 최근 달부터 나눠 채워요. 의원 화면에는 아무것도 보이지 않아요.'
// '승인' 탭 메모 안내 줄(memo-auto AC-10714.4, 시안 ?s=admin .tnote). 두 이름은 굵게
const MEMO_PCT = '이번 달 고친 메모'
const MEMO_AUTO = '저절로 바뀐 것'
const MEMO_NOTE_A =
  ' · 이번 달 진료 가운데 비트에 들어간 메모가 우리 프로그램이 만든 메모와 다른 진료의 몫이에요. 그 의원이 청구 탭에서 자료를 불러올 때 숫자만 올라와요. 30%가 넘으면 주황으로 보여요. '
const MEMO_NOTE_B = '은 이번 달에 프로그램이 바꾼 메모 설정 수예요. [보기]를 누르면 그 의원 설정 › 병원 문구 › 저절로 바뀐 것을 읽기만 해요(되돌리기는 돼요).'
/** [보기]가 여는 곳(memo-auto AC-10714.5) */
const MEMO_VIEW_HREF = '/settings?ptab=auto'

// 확인 창 셋: 제목·본문·확인 단추 글자·확인 단추 모양만 다르다(multi-admin design.md 기본값 12).
// 거절 창 문구는 시안에 없어 말끝만 "~요"로 바꾼다(ui-90 design.md '시안과 다른 점' 11). 정하기·빼기는 multi-admin '화면 글자' 그대로
type ConfirmKind = 'reject' | 'add' | 'remove'
const CONFIRM: Record<ConfirmKind, { title: string; body: string; confirmLabel: string; confirmClass: string }> = {
  reject: {
    title: '이 신청을 거절할까요?',
    body: '거절하면 이 계정은 대시보드를 쓸 수 없어요. 거절 탭에서 언제든 되돌릴 수 있어요.',
    confirmLabel: '거절',
    confirmClass: ds.button.danger,
  },
  add: {
    title: '이 계정을 관리자로 정할까요?',
    body: '관리자는 가입 승인·거절, 설치 파일 올리기, 관리자 정하기·빼기를 할 수 있어요.',
    confirmLabel: '관리자로 정하기',
    confirmClass: ds.button.primary,
  },
  remove: {
    title: '관리자에서 뺄까요?',
    body: '빼도 이 계정은 지금처럼 대시보드를 써요. 가입 승인 화면만 열 수 없어요.',
    confirmLabel: '빼기',
    confirmClass: ds.button.danger,
  },
}

// 실패 카드 번호: 가입 상태 바꾸기(승인·거절·되돌리기)는 E-ADMIN-FAILED, 관리자 정하기·빼기는 E-ADMIN-ROLE(multi-admin 기본값 11),
// 다른 의원 보기 시작은 E-VIEW-START, 지역 고치기는 E-REGION-SAVE(admin-view AC-8012.1·AC-8012.2), 채울 기간 바꾸기는 E-AUTO-MONTHS(AC-8022.3).
// 숨기기 · 다시 보이기는 E-ADMIN-HIDE, 삭제는 E-ADMIN-DELETE(clinic-remove). 모두 같은 자리(탭 줄과 표 사이)
type FailCode = 'E-ADMIN-FAILED' | 'E-ADMIN-ROLE' | 'E-VIEW-START' | 'E-REGION-SAVE' | 'E-AUTO-MONTHS' | 'E-ADMIN-HIDE' | 'E-ADMIN-DELETE'

const tabIdle = ds.tabs.pill.item
const tabCurrent = tabIdle.replace('text-ink-2', ds.tabs.pill.on)

// 표는 패널 틀 없이 본문 위에 바로 둔다: surface 띠 + 위아래 1px line(모서리 없음). PC 몸 줄 56px·body 글자.
// 휴대폰(768px 미만): 표 머리를 숨기고 줄마다 네 줄 격자로 쌓는다. 띠는 본문 좌우 여백(16px)만큼 밖으로 나가 화면 끝까지 닿고,
// 줄 사이는 1px line(마지막 줄 없음), 줄 안쪽 12px 16px
const rowClass = `${ds.table.row} md:h-14 max-md:grid max-md:grid-cols-[fit-content(50%)_1fr_auto] max-md:items-center max-md:gap-y-0.5 max-md:border-b max-md:border-line max-md:px-4 max-md:py-3 max-md:last:border-b-0`
// 휴대폰 칸: 높이·칸 선·여백을 지운다(ds 칸의 첫 칸 왼쪽·끝 칸 오른쪽 20px도)
const cellPhone = 'max-md:h-auto max-md:border-b-0 max-md:p-0 max-md:first:pl-0 max-md:last:pr-0'
// DOM은 PC 칸 순서(신청일 먼저). 휴대폰 격자(칸 3개: 신청자 글자 폭(줄 폭의 반까지) · 남은 폭 · 글자 폭).
// 긴 이름(DB는 30자까지)은 첫 칸 안에서 줄바꿈한다 → 셋째 칸(신청일·단추)은 늘 화면 안에 남는다:
//   1줄 의원 이름(600, 말줄임) · 오른쪽 신청일(caption muted)
//   2줄 쓰는 EMR(small ink-2, emr-signup AC-7304.1)
//   3줄 신청자 · 이메일(small ink-2, 한 칸 안에 이름 / 메일 두 줄 — admin-view AC-8022.1, 격자는 그대로)
//   4줄 연락처(small muted) · 오른쪽 동작 단추(44px)
// 768~1023px(태블릿)은 글 칸(의원 이름·신청자·이메일)이 좁아 말줄임 대신 줄바꿈한다 — title은 마우스로만 보이니 터치·키보드로도
// 전체 값을 보고 [승인]을 누르게(1024px 이상은 말줄임 그대로, 휴대폰 의원 이름도 말줄임 그대로)
const wrapTablet = 'md:max-lg:whitespace-normal md:max-lg:break-all'
// 이메일은 낱말 중간(barun@exampl / e.com)에서 자르지 않는다(ui-90 TASK-19 채점): "@" 바로 뒤에만 줄을 바꿀 자리(<wbr>)를 두고,
// break-all 대신 overflow-wrap:anywhere — 도메인이 칸보다 길 때만 그 안에서 줄을 바꾼다. 1024px 이상은 말줄임 그대로
const wrapEmail = 'md:max-lg:whitespace-normal wrap-anywhere'
const cell = {
  date: `${ds.table.tdSub} ${cellPhone} md:text-body max-md:col-start-3 max-md:row-start-1 max-md:ml-3 max-md:justify-self-end max-md:text-caption`,
  clinic: `${ds.table.td} ${cellPhone} truncate ${wrapTablet} text-body font-semibold max-md:col-start-1 max-md:col-end-3 max-md:row-start-1`,
  emr: `${ds.table.tdSub} ${cellPhone} md:text-body max-md:col-start-1 max-md:col-end-4 max-md:row-start-2`,
  // 신청자 · 이메일 한 칸(admin-view AC-8022.1): 칸은 몸 칸, 안의 두 줄(whoName·whoEmail)이 말줄임·줄바꿈을 맡는다. 폰 격자 자리는 지금 셋째 줄 전체 폭
  who: `${ds.table.td} ${cellPhone} md:text-body max-md:col-start-1 max-md:col-end-4 max-md:row-start-3 max-md:self-start max-md:whitespace-normal max-md:text-ink-2`,
  // 지역 칸(admin-view AC-8012.2, '승인' 탭만): 고르기 상자 하나
  region: `${ds.table.td} ${cellPhone}`,
  // 채울 기간 칸(고르기 상자 하나)·저절로 올림 칸(두 줄, admin-view AC-8022.3·AC-8022.4, '승인' 탭만): 지역 칸과 같은 몸 칸(새 폰 모양 없음)
  fill: `${ds.table.td} ${cellPhone}`,
  upload: `${ds.table.td} ${cellPhone}`,
  // 도우미 칸(helper-status AC-18404.1)은 저절로 올림 칸과 같은 클래스를 쓴다
  // 메모 설정 칸 셋(memo-auto AC-10714.1, '승인' 탭만): 같은 몸 칸(새 폰 모양 없음). 숫자 칸 오른쪽 정렬 · 주황 바탕은 MemoAutoTds가 더한다
  memo: `${ds.table.td} ${cellPhone}`,
  phone: `${ds.table.tdSub} ${cellPhone} tabular-nums md:text-body max-md:col-start-1 max-md:col-end-3 max-md:row-start-4 max-md:mt-1.5 max-md:text-muted`,
  action: `${ds.table.td} ${cellPhone} max-md:col-start-3 max-md:row-start-4 max-md:mt-1.5 max-md:ml-3 max-md:justify-self-end`,
}
// 신청자 · 이메일 칸의 두 줄: 첫 줄 이름(몸 글자), 둘째 줄 메일(small ink-2). PC는 줄마다 말줄임 + title, 768~1023px은 줄바꿈(메일은 "@" 뒤에서만)
const whoName = `md:truncate ${wrapTablet} wrap-anywhere`
// 메일 줄은 시안 .who2 .e처럼 12px muted라 1440 폭에서 잘리지 않는다
const whoEmail = `text-caption text-muted md:truncate ${wrapEmail}`
// 승인 줄 의원 이름 단추(시안 .vlink): 눈 14 + accent-strong 600 글자, 올리면 밑줄. 이름만 말줄임
const viewLink = `inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-control font-semibold text-accent-strong underline-offset-3 not-disabled:hover:underline disabled:cursor-not-allowed disabled:opacity-40 ${ds.focusRing}`
// 지역 고르기 상자(시안 .sel, 설정 예약 칸 SELECT와 같은 32px 모양 — 채울 기간 고르기와 같은 selectBox). 지역 모름은 주황 글자 500(시안 .sel.unknown)
const regionSelect = selectBox
// 빈 탭 안내: 제목과 설명을 따로 줄로(목업 <p> 둘). 두 줄이라 위아래 여백을 둔다
const emptyClass = `${ds.table.emptyRow} py-3 max-md:block max-md:h-auto max-md:px-4`
// PC 칸 폭은 정해 둔다(table-fixed): 줄이 다른 탭으로 옮겨 가거나 탭이 비어도 칸 자리가 움직이지 않는다.
// 신청일 120px, EMR 112px('그 밖의 EMR'이 칸 여백 빼고도 들어간다), 연락처 150px, 동작 280px([승인] · [거절] · [숨기기] · [삭제], clinic-remove), 의원 이름·신청자 · 이메일은 남은 폭을 반씩.
// 글 칸(의원 이름·신청자 · 이메일의 두 줄)은 넘치면 말줄임 + title로 전체 값.
// 대기·거절 표의 최소 폭은 960px: 그보다 좁은 화면(768~1007px)에서는 표만 옆으로 밀린다(동작 칸 단추가 넷이 되어 의원 이름·이메일 칸이 눌리지 않게).
// 768~1023px에서는 정한 칸을 글자 폭에 맞춰 줄인다(신청일 116 · EMR 96 · 연락처 136). 동작 칸 머리는 오른쪽(ds.table.th의 왼쪽 정렬을 md:로 덮는다, 휴대폰은 머리가 없다)
const COLUMNS: readonly { label: string; width: string }[] = [
  { label: '신청일', width: 'w-30 max-lg:w-29' },
  { label: '의원 이름', width: '' },
  { label: 'EMR', width: 'w-28 max-lg:w-24' },
  { label: '신청자 · 이메일', width: '' },
  { label: '연락처', width: 'w-37.5 max-lg:w-34' },
  { label: '동작', width: 'w-70 md:text-right' },
]
const PLAIN_MIN = 'md:min-w-240'
// '승인' 탭(admin-view 2차 AC-8022.2, 시안 notes.md '2차 모양 결정'): 칸 차례 신청일 · 의원 이름 · 지역 · 채울 기간 · 저절로 올림 · EMR ·
// 신청자 · 이메일(한 칸) · 연락처 · 동작, 폭 112 · 184 · 108 · 88 · 248 · 60 · (남은 폭) · 132 · 144. 더 좁으면 표만 옆으로 밀린다(그래서 폭마다 다른 칸 폭이 없다).
// memo-auto AC-10714.1: 동작 앞에 메모 칸 셋 — 메모 설정 상태 192(가장 긴 '메모 적음 · 처음 질문 기다림'이 들어간다) · 이번 달 고친 메모 160(머리 글 +
// 차례 화살표, '진료 1,240번 중 312번'이 들어간다) · 저절로 바뀐 것 112. 동작은 [보기] + [관리자로 정하기] + [숨기기] + [삭제]가
// 들어가게 352(clinic-remove). '저절로 올림' 다음에 도우미 168(helper-status, 가장 긴 '0.18.2 손으로 설치'가 들어간다). 표 최소 폭 2072px
const APPROVED_COLUMNS: readonly { label: string; width: string; num?: true }[] = [
  { label: '신청일', width: 'w-28' },
  { label: '의원 이름', width: 'w-46' },
  { label: '지역', width: 'w-27' },
  { label: '채울 기간', width: 'w-22' },
  { label: '저절로 올림', width: 'w-62' },
  { label: '도우미', width: 'w-42' },
  { label: 'EMR', width: 'w-15' },
  { label: '신청자 · 이메일', width: '' },
  { label: '연락처', width: 'w-33' },
  { label: '메모 설정 상태', width: 'w-48' },
  { label: MEMO_PCT, width: 'w-40', num: true },
  { label: MEMO_AUTO, width: 'w-28', num: true },
  { label: '동작', width: 'w-88 md:text-right' },
]
const APPROVED_MIN = 'md:min-w-518'
// 숫자 칸 머리(시안 th.num): 몸 칸처럼 오른쪽 정렬(ds 머리의 왼쪽 정렬을 바꾼다)
const thNum = ds.table.th.replace('text-left', 'text-right')
// '이번 달 고친 메모' 머리 단추(시안 .sortb): 바탕 · 테두리 없는 ink 600 글자 + 아래 화살표 14(낮은 차례면 뒤집음)
const sortButton = `inline-flex cursor-pointer items-center gap-0.5 rounded-control font-semibold text-ink ${ds.focusRing} disabled:cursor-not-allowed disabled:opacity-40`

// 동작 칸 단추 줄. 휴대폰 폭에서는 단추가 넷이라 줄을 바꾼다
const actionRow = 'flex justify-end gap-2 max-md:flex-wrap'
// 줄의 [삭제]: 보조 작은 단추에 글자만 negative(확인 창 [삭제]와 같은 색)
const deleteSmall = ds.button.secondarySmall.replace('text-ink', 'text-negative')

// 그 병원의 채울 기간: 상태 목록의 months, 목록에 없는 줄(이 화면에서 막 승인한 줄)은 DB 기본값과 같은 2달
const uploadMonthsOf = (uploads: ReadonlyMap<string, UploadRow>, hospitalId: string) => uploads.get(hospitalId)?.months ?? DEFAULT_FILL_MONTHS
// 채울 기간을 바꾼 뒤 손에 든 상태: 그 줄 months만 바꾼 새 목록(다른 줄·받은 목록은 그대로). 목록에 없던 줄은 올라온 것 없는 줄로 더한다
function withUploadMonths(uploads: ReadonlyMap<string, UploadRow>, hospitalId: string, months: number): ReadonlyMap<string, UploadRow> {
  const next = new Map(uploads)
  const before = uploads.get(hospitalId)
  next.set(hospitalId, before === undefined ? { months, throughDay: null, filledFrom: null, lastOkAt: null, errorCode: null, errorAt: null } : { ...before, months })
  return next
}

// 이메일 글자: "@" 바로 뒤에 줄을 바꿀 자리(<wbr>). 글자(textContent)·복사한 글자는 그대로다.
// 크롬은 nowrap 안에서도 <wbr>에서 줄을 바꾼다 → 말줄임하는 1024px 이상에서는 <wbr>을 뺀다(lg:hidden)
function EmailText({ email }: { email: string }) {
  const at = email.indexOf('@')
  if (at < 0) return email
  return (
    <>
      {email.slice(0, at + 1)}
      <wbr className="lg:hidden" />
      {email.slice(at + 1)}
    </>
  )
}

function CheckIcon({ size }: { size: number }) {
  return (
    <svg aria-hidden="true" className="shrink-0" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  )
}

function RestoreIcon() {
  return (
    <svg aria-hidden="true" className="shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 5v5h5" />
      <path d="M4.5 10A8 8 0 1 1 6 16.5" />
    </svg>
  )
}

// 확인 창(거절·관리자로 정하기·관리자에서 빼기가 같이 쓴다): 처음 초점 [취소], Esc = 취소, Tab은 창 안 두 단추 사이만 돈다.
// 떠 있는 층(ds.layer, 8px·그림자)·폭 400px·안쪽 24px + 가림막 ink 36%. 클래스는 셋이 같고 확인 단추 모양(confirmClass)만 다르다
function ConfirmDialog({
  row,
  title,
  body,
  confirmLabel,
  confirmClass,
  onCancel,
  onConfirm,
}: {
  row: Application
  title: string
  body: string
  confirmLabel: string
  confirmClass: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const titleId = useId()
  const bodyId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancel()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  // 창 안 빈 곳을 누르면 초점은 창 자신(tabIndex=-1)에 남는다 → 거기서도 Tab은 [취소]·확인 단추 사이만 돈다
  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return
    const [first, last] = [cancelRef.current, confirmRef.current]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === e.currentTarget)) {
      e.preventDefault()
      last?.focus()
    } else if (!e.shiftKey && (active === last || active === e.currentTarget)) {
      e.preventDefault()
      first?.focus()
    }
  }

  return (
    <div className={`fixed inset-0 z-30 flex items-center justify-center ${ds.tone.scrim} p-4`}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        onKeyDown={trapTab}
        className={`${ds.layer} flex w-full max-w-100 flex-col gap-4 p-6 outline-hidden`}
      >
        <h2 id={titleId} className="text-lead font-semibold text-ink">
          {title}
        </h2>
        {/* 신청 내용: 창(상자) 안이라 테두리 없이 canvas 바탕만(상자 안 상자 금지) */}
        <div className="flex flex-col gap-0.5 rounded-control bg-canvas px-3 py-2">
          <span className="text-body font-semibold text-ink">{row.name}</span>
          <span className="break-all text-small text-ink-2">{`${row.applicantName} · ${row.email}`}</span>
        </div>
        <p id={bodyId} className="text-body text-ink-2">
          {body}
        </p>
        <div className="flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onCancel} className={`${ds.button.secondary} max-md:flex-1`}>
            취소
          </button>
          <button ref={confirmRef} type="button" onClick={onConfirm} className={`${confirmClass} max-md:flex-1`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// top: 제목 묶음 바로 아래·신청 탭 위에 그릴 칸(관리자 화면의 '설치 파일' 칸, helper-download AC-5104.3)
// bottom: 신청 표 아래에 그릴 칸(관리자 화면의 '본 기록' 칸, admin-view AC-8012.3)
export function AdminApplications({ top, bottom }: { top?: ReactNode; bottom?: ReactNode } = {}) {
  const router = useRouter()
  const [rows, setRows] = useState<Application[] | null>(null) // null = 읽는 중
  // 관리자 표시(admin_hospitals): 신청 목록과 같이 온다 — rows가 null이 아니면 이것도 읽힌 값이다
  const [marks, setMarks] = useState<AdminMark[]>([])
  // 보기 목록(admin_view_hospitals: 주소·정한 지역·내 의원): 이것도 같이 온다(admin-view AC-8012.5)
  const [views, setViews] = useState<ViewHospital[]>([])
  // 저절로 올림 상태(admin_auto_upload_list: 병원 id마다 채울 기간·올라온 날·오류): 이것도 같이 온다(admin-view AC-8022.5)
  const [uploads, setUploads] = useState<ReadonlyMap<string, UploadRow>>(new Map())
  // 병원별 도우미 현황(admin_helper_seen_list, helper-status · 의사랑과 지금 쓰는 프로그램은 admin_clinic_helpers, uis-helper-status): 이것도 같이 온다.
  // 못 읽은 쪽은 null(그 의원들 칸 '—', 안내 줄에서 빠짐, AC-18404.4 · AC-20503.5)
  const [helpers, setHelpers] = useState<HelperLists>({ bit: null, uisarang: null, emrs: null })
  // 메모 설정 저절로 맞추기 목록(admin_memo_auto_list, memo-auto AC-10714): 이것도 같이 온다. 못 읽으면 null(세 칸 '—', AC-10714.6)
  const [memoList, setMemoList] = useState<ReadonlyMap<string, MemoAutoListItem> | null>(null)
  const [memoSort, setMemoSort] = useState<MemoSortDir>('descending')
  // 숨긴 의원 번호(admin_hidden_hospitals, clinic-remove)와 지금 탭에서 숨긴 줄을 펴 두었는지
  const [hidden, setHiddenIds] = useState<ReadonlySet<string>>(new Set())
  const [showHidden, setShowHidden] = useState(false)
  // 계정은 지웠는데 파일이 남은 의원 번호. 탭을 바꿔도 남는다(다시 지울 곳이 여기뿐이다)
  const [leftFiles, setLeftFiles] = useState<readonly string[]>([])
  const [deleting, setDeleting] = useState<Application | null>(null)
  const [loadError, setLoadError] = useState<{ error: unknown } | null>(null)
  const [tab, setTab] = useState<Tab>('pending')
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState<FailCode | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<{ row: Application; kind: ConfirmKind } | null>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  // 바꾸기가 끝난 뒤 초점을 둘 곳: 성공 = 그때의 지금 탭('tab', 누른 단추의 줄은 다른 탭으로 옮겨지거나 단추가 바뀐다), 실패 = 처음 누른 단추.
  // 다시 그린 뒤에 옮기므로 effect가 맡는다(focusTick이 바뀔 때). 한 번 쓰면 비운다
  const focusAfterRef = useRef<'tab' | HTMLElement | null>(null)
  const [focusTick, setFocusTick] = useState(0)
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const baseId = useId()
  const tabId = (key: Tab) => `${baseId}-tab-${key}`
  const panelId = `${baseId}-panel`

  useEffect(() => {
    let alive = true // 떠난 뒤 온 결과는 버린다
    // 신청 목록·관리자 표시·보기 목록·저절로 올림 상태·메모 설정 목록을 한 번씩 읽고, 다 온 뒤에 탭·표를 그린다(틀린 단추·지역·채울 기간을 잠깐이라도 보이지 않게).
    // 메모 설정 목록만은 못 읽어도 화면을 멈추지 않는다(세 칸 '—', AC-10714.6)
    const memo = readMemoAutoList(supabaseBrowser()).catch(() => null)
    // 못 읽어도 화면을 멈추지 않는다(AC-18404.4 · AC-20503.5)
    const helperLists = Promise.all([listHelperSeen().catch(() => null), listClinicHelpers().catch(() => null)])
    const hiddenIds = listHidden().catch((): ReadonlySet<string> => new Set()) // 못 읽으면 모두 보인다(AC-13601.5)
    Promise.all([listApplications(), listAdminHospitals(), listViewHospitals(), listUploadStatus(), memo, hiddenIds, helperLists]).then(
      ([list, adminMarks, viewList, uploadList, memoRows, hiddenList, [bit, clinics]]) => {
        if (!alive) return
        setMarks(adminMarks)
        setViews(viewList)
        setUploads(uploadList)
        setMemoList(memoRows)
        setHelpers({ bit, uisarang: clinics?.uisarang ?? null, emrs: clinics?.emrs ?? null })
        setHiddenIds(hiddenList)
        setRows(list)
      },
      (error: unknown) => {
        if (alive) setLoadError({ error })
      },
    )
    return () => {
      alive = false
    }
  }, [])

  // 넷 중 하나라도 읽지 못하면 그리기를 멈춘다 → 화면 오류(app/error.tsx: E-PAGE-FAILED + [다시 시도]·[로그아웃])가 안내한다
  if (loadError !== null) throw loadError.error

  const select = (key: Tab) => {
    setTab(key)
    setMessage('') // 탭을 바꾸면 완료 줄·오류 카드는 지운다(목업)
    setFailed(null)
    setShowHidden(false)
  }

  // 화면 안 탭 키보드: ←·→(끝에서 돌아감)·Home·End로 옮기며 바로 연다. 지금 탭만 Tab 순서에 든다
  const onTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((t) => t.key === tab)
    const last = TABS.length - 1
    const moves: Record<string, number> = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }
    if (!(e.key in moves)) return
    e.preventDefault()
    const key = TABS[moves[e.key]].key
    select(key)
    tabRefs.current[key]?.focus()
  }

  useEffect(() => {
    const target = focusAfterRef.current
    if (focusTick === 0 || target === null) return
    focusAfterRef.current = null
    ;(target === 'tab' ? tabRefs.current[tab] : target)?.focus()
  }, [focusTick, tab])

  // 함수가 성공한 뒤에만 손에 든 자료를 고친다(목록을 다시 읽지 않는다). 실패하면 그대로 두고 그 번호의 카드(저절로 다시 보내지 않는다).
  // 보내는 동안 표의 동작 단추·이름 단추·지역 상자는 모두 막힌다(busy). 성공 뒤 초점: 줄이 옮겨 가는 바꾸기는 지금 탭('tab'),
  // 그 자리에 남는 지역 고치기는 그 상자('origin')
  const send = async (
    call: () => Promise<void>,
    apply: () => void,
    done: string,
    failCode: FailCode,
    origin: HTMLElement | null,
    after: 'tab' | 'origin' = 'tab',
  ): Promise<boolean> => {
    setBusy(true)
    try {
      await call()
      apply()
      setFailed(null)
      setMessage(done)
      focusAfterRef.current = after === 'tab' ? 'tab' : origin
      return true
    } catch {
      setMessage('')
      setFailed(failCode)
      focusAfterRef.current = origin
      return false
    } finally {
      setBusy(false)
      setFocusTick((n) => n + 1)
    }
  }

  // 가입 상태 바꾸기(승인·거절·되돌리기): 성공하면 줄을 다른 탭으로 옮긴다. 실패는 E-ADMIN-FAILED
  const change = (row: Application, status: Tab, origin: HTMLElement | null) =>
    send(
      () => setHospitalStatus(row.id, status),
      () => setRows((prev) => (prev === null ? prev : withStatus(prev, row.id, status))),
      doneMessage(row.name, status),
      'E-ADMIN-FAILED',
      origin,
    )

  // 관리자 정하기(true)·빼기(false): 성공하면 그 줄은 '승인' 탭에 그대로 있고 표시만 바뀐다. 실패는 E-ADMIN-ROLE
  const changeAdmin = (row: Application, admin: boolean, origin: HTMLElement | null) =>
    send(
      () => setAdmin(row.id, admin),
      () => setMarks((prev) => withAdmin(prev, row.id, admin)),
      adminDoneMessage(row.name, admin),
      'E-ADMIN-ROLE',
      origin,
    )

  // 지역 고치기(admin-view AC-8012.2): setHospitalRegion 한 번(지역 모름 = null) → 되면 손에 든 보기 목록의 그 줄만 고친다. 실패는 E-REGION-SAVE, 값은 그대로
  const changeRegion = (row: Application, value: string, origin: HTMLElement) => {
    const sido = REGION_CHOICES.find((c) => (c.value ?? '') === value)?.value ?? null
    return send(
      () => setHospitalRegion(row.id, sido),
      () => setViews((prev) => withRegion(prev, row.id, sido)),
      regionDoneMessage(row.name, sido),
      'E-REGION-SAVE',
      origin,
      'origin',
    )
  }

  // 채울 기간 바꾸기(admin-view AC-8022.3): 확인 창 없이 setUploadMonths 한 번 → 되면 손에 든 상태의 그 줄 months만 고친다(저절로 올림 글은
  // 그 값으로 다시 센다, 목록을 다시 읽지 않는다). 늘림·줄임 완료 줄은 fillChangedText. 실패는 E-AUTO-MONTHS, 값은 그대로, 초점은 그 상자
  const changeFill = (row: Application, months: number, origin: HTMLElement) =>
    send(
      () => setUploadMonths(row.id, months),
      () => setUploads((prev) => withUploadMonths(prev, row.id, months)),
      fillChangedText(row.name, uploadMonthsOf(uploads, row.id), months),
      'E-AUTO-MONTHS',
      origin,
      'origin',
    )

  // 숨기기(true) · 다시 보이기(false)(clinic-remove AC-13601.3 · AC-13601.4): 확인 창 없이 한 번. 실패는 E-ADMIN-HIDE, 줄은 그대로
  const changeHidden = (row: Application, on: boolean, origin: HTMLElement) =>
    send(
      () => setHidden(row.id, on),
      () => {
        if (on && hiddenRows.length === 0) setShowHidden(false) // 앞서 펴 둔 채 다 돌아왔으면 접고 숨긴다
        setHiddenIds((prev) => withHidden(prev, row.id, on))
      },
      hiddenDoneMessage(row.name, on),
      'E-ADMIN-HIDE',
      origin,
    )

  // 남은 파일 지우기(AC-13604.4): 못 지운 의원 번호만 남긴다
  const clearFiles = async (ids: readonly string[]) => {
    setBusy(true)
    const left: string[] = []
    for (const id of ids) if (!(await removeHospitalFiles(id))) left.push(id)
    setLeftFiles((prev) => [...prev.filter((id) => !ids.includes(id)), ...left])
    setBusy(false)
  }

  // 다른 의원을 보는 중이었으면 보기를 끝내고 앱 틀을 새로 읽는다(AC-13604.6): 지운 의원을 보던 줄은 DB에서 함께 사라져
  // 자료는 내 의원 것인데 띠 · 머리는 지운 의원 이름으로 남기 때문이다. 이 화면이 든 글 · 카드는 그대로다
  const endView = async () => {
    if (readViewKey(document.cookie) === null) return
    await stopAdminView().catch(() => {})
    dropViewKey()
    router.refresh()
  }

  // 삭제(AC-13604.2 · AC-13604.3): 계정 · 자료를 지운 뒤에만 줄을 빼고 파일을 지운다. 실패는 E-ADMIN-DELETE, 파일은 건드리지 않는다
  const removeClinic = async (row: Application, origin: HTMLElement | null) => {
    const done = await send(
      () => deleteHospital(row.id, row.name),
      () => {
        setRows((prev) => (prev === null ? prev : prev.filter((r) => r.id !== row.id)))
        setHiddenIds((prev) => withHidden(prev, row.id, false))
      },
      deletedMessage(row.name),
      'E-ADMIN-DELETE',
      origin,
    )
    if (!done) return
    await endView()
    await clearFiles([row.id])
  }

  // 다른 의원 보기(admin-view AC-8012.1): 확인 창 없이 startAdminView → 보기 열쇠 쿠키(setViewKey) → /dashboard를 새로 연다
  // (ViewPicker와 같은 흐름을 이 파일이 스스로 쓴다). 여는 동안 표는 막히고, 실패하면 E-VIEW-START 카드 + 초점은 누른 단추.
  // 동작 칸 [보기](memo-auto AC-10714.5)는 같은 흐름으로 /settings?ptab=auto를 연다
  const startView = async (row: Application, origin: HTMLElement, to = '/dashboard') => {
    setBusy(true)
    try {
      setViewKey(await startAdminView(row.id))
      window.location.assign(to)
    } catch {
      setMessage('')
      setFailed('E-VIEW-START')
      focusAfterRef.current = origin
      setBusy(false)
      setFocusTick((n) => n + 1)
    }
  }

  // 거절·정하기·빼기는 먼저 확인 창(아직 함수를 부르지 않는다)
  const ask = (row: Application, kind: ConfirmKind, opener: HTMLButtonElement) => {
    openerRef.current = opener
    setConfirming({ row, kind })
  }
  // [취소]·Esc: 아무것도 하지 않고 누른 줄 단추로 초점을 돌려준다
  const cancelConfirm = useCallback(() => {
    setConfirming(null)
    setDeleting(null)
    openerRef.current?.focus()
  }, [])
  const confirm = () => {
    if (confirming === null) return
    const { row, kind } = confirming
    setConfirming(null)
    if (kind === 'reject') void change(row, 'rejected', openerRef.current)
    else void changeAdmin(row, kind === 'add', openerRef.current)
  }

  const askDelete = (row: Application, opener: HTMLButtonElement) => {
    openerRef.current = opener
    setDeleting(row)
  }
  const confirmDelete = () => {
    if (deleting === null) return
    setDeleting(null)
    void removeClinic(deleting, openerRef.current)
  }

  // 동작 칸 끝의 [숨기기]/[다시 보이기] · [삭제](clinic-remove). 내 의원 · 주 관리자 의원은 없고, [삭제]는 주 관리자에게만
  const owner = amOwner(marks)
  const removeButtons = (row: Application) =>
    canRemove(marks, row.id) && (
      <>
        <button type="button" disabled={busy} onClick={(e) => void changeHidden(row, !hidden.has(row.id), e.currentTarget)} className={ds.button.secondarySmall}>
          {hidden.has(row.id) ? '다시 보이기' : '숨기기'}
        </button>
        {owner && (
          <button type="button" disabled={busy} onClick={(e) => askDelete(row, e.currentTarget)} className={deleteSmall}>
            삭제
          </button>
        )}
      </>
    )

  // '승인' 탭 동작 칸(multi-admin AC-7703.3): 내 줄 흐린 글자 `내 계정` · 남이 보는 주 관리자 줄 빈칸(아무도 뺄 수 없다) ·
  // 다른 관리자 [관리자 빼기] · 그 밖 [관리자로 정하기](둘 다 보조 작은 단추). '승인됨' 칩은 없다(탭이 이미 '승인'이다).
  // 볼 수 있는 줄(이름 단추가 있는 줄)은 그 앞에 [보기](보조 작은 단추, memo-auto AC-10714.5)
  const approvedAction = (row: Application, viewable: boolean) => {
    const role = adminRoleOf(marks, row.id)
    if (role === 'owner' && !viewable) return null
    return (
      <div className={actionRow}>
        {viewable && (
          <button type="button" disabled={busy} onClick={(e) => void startView(row, e.currentTarget, MEMO_VIEW_HREF)} className={ds.button.secondarySmall}>
            보기
          </button>
        )}
        {role === 'owner' ? null : role === 'mine' ? (
          <span className="text-small text-muted">내 계정</span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={(e) => ask(row, role === 'admin' ? 'remove' : 'add', e.currentTarget)}
            className={ds.button.secondarySmall}
          >
            {role === 'admin' ? '관리자 빼기' : '관리자로 정하기'}
          </button>
        )}
        {removeButtons(row)}
      </div>
    )
  }

  // 숨긴 줄은 표 · 개수에서 빠지고, 펴면 지금 탭의 숨긴 줄만 맨 아래에 붙는다
  const counts = rows === null ? null : countByTab(rows.filter((r) => !hidden.has(r.id)))
  const approvedTab = tab === 'approved'
  // '승인' 탭 줄은 이번 달 고친 메모 차례('—'는 맨 아래, AC-10714.3). 다른 탭은 지금 차례(신청일 내림차순)
  const all = rows === null ? [] : approvedTab ? sortRows(rowsOf(rows, tab), memoList, memoSort) : rowsOf(rows, tab)
  const hiddenRows = all.filter((r) => hidden.has(r.id))
  const list = [...all.filter((r) => !hidden.has(r.id)), ...(showHidden ? hiddenRows : [])]
  const label = TABS.find((t) => t.key === tab)?.label ?? ''
  const columns = approvedTab ? APPROVED_COLUMNS : COLUMNS
  const today = todayInKorea() // 저절로 올림 칸의 채울 기간 첫날과 도우미 칸의 마지막 연결을 세는 한국 오늘

  return (
    <div aria-busy={rows === null} className="flex flex-col gap-4 max-md:gap-3">
      {/* 관리자 표시와 제목은 읽는 중에도 안쪽 메뉴 위에 둔다(AC-8012.4). */}
      <div className="flex flex-col gap-3">
        <PageHeadline
          eyebrow={
            <>
              <Icon name="userCheck" size={14} className="shrink-0" />
              관리자
            </>
          }
        >
          가입 승인
        </PageHeadline>
        <AdminNav current="/admin" />
      </div>
      <p className="max-w-140 text-body text-ink-2">{INTRO}</p>

      {top}

      {counts !== null && (
        <>
          <div role="tablist" aria-label="신청 상태" onKeyDown={onTabKeyDown} className={ds.tabs.pill.row}>
            {TABS.map((t) => {
              const on = t.key === tab
              return (
                <button
                  key={t.key}
                  ref={(el) => {
                    tabRefs.current[t.key] = el
                  }}
                  type="button"
                  role="tab"
                  id={tabId(t.key)}
                  aria-selected={on}
                  aria-controls={panelId}
                  tabIndex={on ? 0 : -1}
                  onClick={() => select(t.key)}
                  className={on ? tabCurrent : tabIdle}
                >
                  {/* 굵기가 바뀌어도 탭 폭이 흔들리지 않게 지금 탭(600) 글자 폭을 보이지 않는 ::after로 미리 잡는다 */}
                  <span
                    data-label={t.label}
                    className="inline-flex flex-col items-center after:invisible after:h-0 after:overflow-clip after:font-semibold after:content-[attr(data-label)]"
                  >
                    {t.label}
                  </span>{' '}
                  {/* 개수는 칩이 아니라 글자(muted 500) */}
                  <span className={`${ds.tabs.pill.count} tabular-nums`}>{counts[t.key]}</span>
                </button>
              )
            })}
          </div>

          {/* '승인' 탭만 표 위 안내 줄(시안 .tnote): 올림 아이콘 16(꾸밈, muted, 첫 줄에 맞춰 위 2px) + 굵은 `저절로 올림` · 안내 글, small ink-2, 최대 폭 920px */}
          {approvedTab && (
            <p className="flex max-w-230 items-start gap-2 text-small text-ink-2">
              <Icon name="upload" size={16} className="mt-0.5 shrink-0 text-muted" />
              <span>
                <b className="font-semibold text-ink">{AUTO_NOTE_TITLE}</b> · {AUTO_NOTE}
              </span>
            </p>
          )}
          {/* 그 아래 도우미 안내 줄(helper-status AC-18404.3): 지금 보이는 의원 줄로 센다 */}
          {approvedTab && <HelperNote rows={list} lists={helpers} />}
          {/* 그 아래 메모 안내 줄(memo-auto AC-10714.4, 시안 ?s=admin .tnote): 문서 아이콘 16 + 굵은 두 이름 · 안내 글. 모양은 위 줄과 같다 */}
          {approvedTab && (
            <p className="flex max-w-230 items-start gap-2 text-small text-ink-2">
              <Icon name="doc" size={16} className="mt-0.5 shrink-0 text-muted" />
              <span>
                <b className="font-semibold text-ink">{MEMO_PCT}</b>
                {MEMO_NOTE_A}
                <b className="font-semibold text-ink">{MEMO_AUTO}</b>
                {MEMO_NOTE_B}
              </span>
            </p>
          )}

          {/* 완료 줄과 오류 카드는 같은 자리(탭 줄과 표 사이). 완료 줄 자리(role=status)는 늘 두고 글만 바꾼다 —
              새로 붙은 알림 자리는 화면 읽기가 놓칠 수 있다. 비면(:empty) 화면 밖으로 빼 자리를 차지하지 않는다(sr-only) */}
          <p role="status" className="flex items-center gap-2 text-small text-positive empty:sr-only">
            {message !== '' && (
              <>
                <CheckIcon size={16} />
                {message}
              </>
            )}
          </p>
          {failed !== null && <ErrorCard code={failed} />}
          {leftFiles.length > 0 && (
            <div className="flex flex-col items-start gap-2">
              <ErrorCard code="E-ADMIN-FILES" />
              <button type="button" disabled={busy} onClick={() => void clearFiles(leftFiles)} className={ds.button.secondarySmall}>
                남은 파일 지우기
              </button>
            </div>
          )}

          <div role="tabpanel" id={panelId} aria-labelledby={tabId(tab)}>
            <div data-track="" data-rise="" className={`${ds.table.wrap} max-md:-mx-4 max-md:overflow-visible`}>
              <table
                aria-label={`${label} 신청`}
                className={`${ds.table.table} border-y border-line bg-surface md:table-fixed max-md:block ${approvedTab ? APPROVED_MIN : PLAIN_MIN}`}
              >
                <thead className="max-md:hidden">
                  <tr>
                    {columns.map((c) =>
                      approvedTab && c.label === MEMO_PCT ? (
                        // 이번 달 고친 메모 머리(AC-10714.3): 차례 단추. 누르면 높은 차례 ↔ 낮은 차례
                        <th key={c.label} scope="col" aria-sort={memoSort} className={`${thNum} ${c.width}`}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setMemoSort((now) => (now === 'descending' ? 'ascending' : 'descending'))}
                            className={sortButton}
                          >
                            {c.label}
                            <Icon name="arrowDown" size={14} className={`shrink-0${memoSort === 'ascending' ? ' rotate-180' : ''}`} />
                          </button>
                        </th>
                      ) : (
                        <th key={c.label} scope="col" className={`${'num' in c && c.num ? thNum : ds.table.th} ${c.width}`}>
                          {c.label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody className="max-md:flex max-md:flex-col">
                  {list.length === 0 ? (
                    <tr>
                      <td colSpan={columns.length} className={emptyClass}>
                        <p className="font-medium">{EMPTY[tab].title}</p>
                        <p>{EMPTY[tab].body}</p>
                      </td>
                    </tr>
                  ) : (
                    list.map((row) => {
                      // 관리자인 승인 줄: 의원 이름 바로 뒤 표(주 관리자 줄 '주 관리자', 그 밖 '관리자', multi-admin AC-7703.3)
                      const approved = row.status === 'approved'
                      const badge = approved ? adminBadgeOf(marks, row.id) : null
                      // 보기 목록(admin_view_hospitals)에 있고 내 줄이 아닌 승인 줄: 이름이 보기 단추(admin-view AC-8012.1).
                      // 내 줄·대기·거절 줄과 목록에 아직 없는 줄(이 화면에서 막 승인함 — 다시 읽으면 생긴다)은 보통 글자
                      const viewable = approved && views.some((v) => v.hospitalId === row.id) && !isMine(views, marks, row.id)
                      const region = approved ? regionOfRow(views, row.id) : null
                      const dim = hidden.has(row.id) ? ' opacity-60' : '' // 숨긴 줄: 동작 칸만 빼고 흐리게
                      return (
                        <tr key={row.id} className={rowClass}>
                          <td className={`${cell.date}${dim}`}>
                            <span className="tabular-nums text-muted">{appliedOn(row.createdAt)}</span>
                          </td>
                          <td className={`${cell.clinic}${dim}`} title={row.name}>
                            {badge === null && !viewable ? (
                              row.name
                            ) : (
                              // 이름 뒤 6px에 표(ds.chip.accent). 이름만 말줄임되고 표는 늘 보인다(시안 notes.md '모양 결정'). 칸 title은 이름 그대로
                              <div className="flex min-w-0 items-center gap-1.5">
                                {viewable ? (
                                  <button
                                    type="button"
                                    title={viewTitle(row.name)}
                                    disabled={busy}
                                    onClick={(e) => void startView(row, e.currentTarget)}
                                    className={viewLink}
                                  >
                                    <Icon name="eye" size={14} className="shrink-0" />
                                    <span className="truncate">{row.name}</span>
                                  </button>
                                ) : (
                                  <span className="truncate">{row.name}</span>
                                )}
                                {badge !== null && <span className={ds.chip.accent}>{badge}</span>}
                              </div>
                            )}
                          </td>
                          {approvedTab && (
                            <td className={`${cell.region}${dim}`}>
                              <select
                                aria-label={`${row.name} 지역`}
                                value={region ?? ''}
                                disabled={busy}
                                title={region === null ? REGION_UNKNOWN_TIP : undefined}
                                onChange={(e) => void changeRegion(row, e.currentTarget.value, e.currentTarget)}
                                className={`${regionSelect} ${region === null ? 'font-medium text-warning' : 'text-ink'}`}
                              >
                                {REGION_CHOICES.map((c) => (
                                  <option key={c.label} value={c.value ?? ''}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                          )}
                          {approvedTab && (
                            <td className={`${cell.fill}${dim}`}>
                              <FillSelect
                                name={row.name}
                                months={uploadMonthsOf(uploads, row.id)}
                                disabled={busy}
                                onChange={(months, box) => void changeFill(row, months, box)}
                              />
                            </td>
                          )}
                          {approvedTab && (
                            <td className={`${cell.upload}${dim}`}>
                              <UploadState row={uploads.get(row.id)} months={uploadMonthsOf(uploads, row.id)} today={today} />
                            </td>
                          )}
                          {approvedTab && (
                            <td className={`${cell.upload}${dim}`}>
                              <HelperState id={row.id} emr={row.emr} lists={helpers} today={today} />
                            </td>
                          )}
                          <td className={`${cell.emr}${dim}`}>{EMR_LABEL[row.emr]}</td>
                          <td className={`${cell.who}${dim}`}>
                            <div className="flex min-w-0 flex-col">
                              <span title={row.applicantName} className={whoName}>
                                {row.applicantName}
                              </span>
                              <span title={row.email} className={whoEmail}>
                                <EmailText email={row.email} />
                              </span>
                            </div>
                          </td>
                          <td className={`${cell.phone}${dim}`}>
                            {phoneText(row.phone)}
                          </td>
                          {approvedTab && <MemoAutoTds item={memoList === null ? null : memoList.get(row.id)} today={today} cellClass={`${cell.memo}${dim}`} />}
                          <td className={cell.action}>
                            {/* 줄의 상태 칩은 없다(탭이 상태다) */}
                            {hidden.has(row.id) ? (
                              <div className={actionRow}>{removeButtons(row)}</div>
                            ) : row.status === 'approved' ? (
                              approvedAction(row, viewable)
                            ) : (
                              <div className={actionRow}>
                                {row.status === 'pending' ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={(e) => void change(row, 'approved', e.currentTarget)}
                                      className={ds.button.accentOutlineSmall}
                                    >
                                      승인
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={(e) => ask(row, 'reject', e.currentTarget)}
                                      className={ds.button.secondarySmall}
                                    >
                                      거절
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={(e) => void change(row, 'pending', e.currentTarget)}
                                    className={ds.button.secondarySmall}
                                  >
                                    <RestoreIcon />
                                    되돌리기
                                  </button>
                                )}
                                {removeButtons(row)}
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
            {hiddenRows.length > 0 && (
              <button type="button" aria-expanded={showHidden} onClick={() => setShowHidden((on) => !on)} className={`${ds.button.secondarySmall} mt-3`}>
                {showHidden ? '숨긴 의원 접기' : `숨긴 의원 ${hiddenRows.length}곳 보기`}
              </button>
            )}
          </div>
        </>
      )}

      {bottom}

      {confirming !== null && (
        <ConfirmDialog row={confirming.row} {...CONFIRM[confirming.kind]} onCancel={cancelConfirm} onConfirm={confirm} />
      )}
      {deleting !== null && <DeleteClinicDialog row={deleting} onCancel={cancelConfirm} onConfirm={confirmDelete} />}
    </div>
  )
}
