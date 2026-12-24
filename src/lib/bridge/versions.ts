// 웹이 받아 주는 도우미·확장 버전(design.md 4-4·13절). 도우미 버전(helper/Directory.Build.props)을 올릴 때
// LATEST_HELPER도 같은 커밋에서 올린다(handshake.test.ts가 맞춰 본다). 막아야 할 만큼 바뀌었으면 MIN_HELPER도 올린다
import { PROTOCOL } from './protocol'

/** 이보다 낮은 도우미는 막는다(update-helper) */
export const MIN_HELPER = '0.3.0'
/** 이보다 낮은 도우미는 쓰게 두되 "새 도우미가 있어요"를 보인다 */
export const LATEST_HELPER = '0.33.0'
/** 이보다 낮은 확장은 막는다(update-extension) */
export const MIN_EXTENSION = '0.1.0'
/**
 * 날 단위 처방 줄에 총투여량(다섯째 칸)을 주는 도우미(spec inv-bit-out REQ-17701). 이 판 이상이면 통로가 revenue.days args에 qty: true를 더하고,
 * 저장 표시의 day_qty가 거짓인 날을 다시 읽는다. 옛 도우미는 qty를 모르는 칸으로 거절하므로 낮으면 보내지 않는다(MIN_HELPER는 그대로)
 */
export const QTY_HELPER = '0.28.0'
/**
 * 예약 문자 명단·장기 미방문 명단(spec patients-bit-lists)을 읽는 도우미. 이보다 낮으면 두 도구는 읽지 않고 업데이트 안내를 보인다(AC-2802.5).
 * 다른 도구는 막지 않는다(MIN_HELPER는 그대로). 이 묶음의 도우미를 내보낼 때(TASK-7) 도우미 버전·LATEST_HELPER를 이 값으로 맞춘다
 */
export const LIST_HELPER = '0.5.0'
/**
 * 수납일지 하루 장부(contact.targets kind 'sunap')·달 파일 sunap 칸(spec sunap-ilji)을 쓰는 도우미. 이보다 낮으면 수납일지 탭은 읽지 않고
 * 업데이트 안내를 보인다. 다른 도구는 막지 않는다(MIN_HELPER는 그대로)
 */
export const SUNAP_HELPER = '0.8.0'
/**
 * 예약 탭 비트 찾기·접수와 비트 예약(contact.targets kind 'calfind'·'calday', spec clinic-calendar)을 쓰는 도우미. 이보다 낮으면 예약 탭은
 * 비트 없는 기기처럼 그린다(찾기·비트 예약 칸·도착 셈 없음). 다른 도구는 막지 않는다(MIN_HELPER는 그대로)
 */
export const CAL_HELPER = '0.10.0'
/**
 * 통계 답 v5의 환자·날 금액 줄 extra.pays(spec stats-insights)를 보내는 도우미. 이보다 낮으면 매출 칸 '신환 1명당' 탭은 업데이트 안내만 보인다(AC-6106.5).
 * 다른 도구는 막지 않는다(MIN_HELPER는 그대로)
 */
export const VALUE_HELPER = '0.11.0'
/**
 * bit.input 항목 appends(비트 메모 뒤에 붙이기, spec clinic-profile REQ-6611)를 아는 도우미. 옛 도우미는 appends를 모르는 칸으로 묶음 전체를 거절하므로
 * 이보다 낮으면 청구 화면이 [뒤에 붙이기]를 보이지 않는다(AC-6611.1). 다른 도구는 막지 않는다(MIN_HELPER는 그대로)
 */
export const APPEND_HELPER = '0.12.0'
/**
 * 수납일지 구글 시트 명령 sheet.*(spec google-link design.md 9-2)를 아는 도우미. 이보다 낮으면 수납일지 구글 시트는 sheet.*를 부르지 않고
 * 도우미 업데이트 안내(nobit)만 보인다(AC-8541.2). 다른 도구는 막지 않는다(MIN_HELPER는 그대로)
 */
export const SHEET_HELPER = '0.14.0'
/**
 * 예약 탭 지난 도착 채우기가 1년 전까지 가는 도우미(contact.targets kind 'calday' 시작 한도 오늘−400일, spec google-link AC-8511.6).
 * 이보다 낮으면 지난 도착 채우기는 옛 한도(오늘−62일) 안만 한다(AC-8541.2). 다른 도구는 막지 않는다
 */
export const CAL_PAST_HELPER = '0.14.0'
/**
 * sheet.*를 넘겨주는 크롬 확장(명령표를 빌드 때 묶어 넣어 목록 밖 명령은 E-BRIDGE-REJECTED). 이보다 낮으면 수납 넣기는 부르지 않고
 * E-GSHEET-EXT 안내만 보인다(AC-8541.2). 다른 도구는 막지 않는다(MIN_EXTENSION은 그대로). extension/manifest.json version과 같다
 */
export const SHEET_EXTENSION = '0.5.0'
/**
 * 리비짓 명령 revisit.status·link·ping·push와 contact.targets kind 'lastvisit'(spec revisit-sync design.md 3-9)을 아는 도우미. 이보다 낮으면
 * 리비짓 넣기는 revisit.*를 부르지 않고 도우미 업데이트 안내만 보인다. 다른 도구는 막지 않는다(MIN_HELPER는 그대로)
 */
export const REVISIT_HELPER = '0.16.0'
/**
 * revisit.*를 넘겨주는 크롬 확장(명령표를 빌드 때 묶어 넣어 목록 밖 명령은 E-BRIDGE-REJECTED). 이보다 낮으면 리비짓 넣기는 부르지 않고
 * 확장 업데이트 안내만 보인다. 다른 도구는 막지 않는다(MIN_EXTENSION은 그대로). extension/manifest.json version과 같다
 */
export const REVISIT_EXTENSION = '0.6.0'
/**
 * 통계 답 v7의 성별·상병·비급여 줄 extra.sexes·dx·nonPays(spec stats-board REQ-10018)를 보내는 도우미. 이보다 낮으면 그 줄을 쓰는 통계 보드 카드만
 * '도우미를 업데이트하면 보여요'를 보인다(AC-10018.4). 다른 것은 막지 않는다(MIN_HELPER는 그대로)
 */
export const BOARD_HELPER = '0.18.0'
/**
 * 통계 답 v8의 내원별 머문 시간 줄 extra.stays(spec new-stay REQ-10901)를 보내는 도우미. 카드 c102는 판 숫자가 아니라 줄이 있는지로 '모름'을 정하고,
 * 이 값은 저절로 올리기 서명(새 도우미 여부, AC-10906.4)에 쓴다. 다른 것은 막지 않는다(MIN_HELPER는 그대로)
 */
export const STAY_HELPER = '0.20.0'

/**
 * 스스로 새 판을 받아 바뀌는 첫 도우미(spec helper-direct REQ-10806 AC-10806.3, 창구 모드 · 바로 잇기 포함). 이보다 낮은 도우미는
 * 사람이 이 판을 한 번 손으로 설치해야 그다음부터 저절로 바뀐다(연결 화면 안내 AC-10807.6·.7). 다른 것은 막지 않는다(MIN_HELPER는 그대로)
 */
export const AUTO_HELPER = '0.19.0'

/**
 * 카톡알림(contact.targets kind 'kakao' · 선택 칸 ask, spec kakao-alimtalk REQ-11315)을 아는 도우미. 이보다 낮으면 카톡알림 탭은 ask를 부르지 않고
 * 도우미 업데이트 안내만 보인다. 크롬 확장은 명령 이름만 보므로 새 판이 없다(0.6.0 그대로). 다른 도구는 막지 않는다(MIN_HELPER는 그대로)
 */
export const KAKAO_HELPER = '0.21.0'
/**
 * ERP 마감 명령 closing.codes·day·findCodes와 erp.open(spec erp-tab design.md 2-2)을 아는 도우미. 이보다 낮으면 ERP 마감 탭의 비트 쪽만
 * 명령을 부르지 않고 도우미 업데이트 안내를 보인다. 다른 것은 막지 않는다(MIN_HELPER는 그대로).
 */
export const ERP_HELPER = '0.22.0'
/**
 * 시험 카톡(contact.targets kind 'kakao'의 ask talks · talk)과 카톡만 보내는 열쇠(spec kakao-alimtalk REQ-11325 · AC-11323.2)를 아는 도우미. 이보다 낮으면
 * 솔라피 채널 · 문구 잇기와 시험 카톡만 ask를 부르지 않고 도우미 업데이트 안내를 보인다. 다른 것은 막지 않는다(MIN_HELPER · KAKAO_HELPER는 그대로)
 */
export const TALK_HELPER = '0.23.0'
/**
 * 청구 파일 찾기 · 하나 읽기(sam.latest, spec sam-check REQ-13007)를 아는 도우미. 이보다 낮으면 SAM점검은 부르지 않고 파일을 직접 올리는 자리만 보인다.
 * 명령 이름은 처음부터 명령 표에 있어 크롬 확장은 새 판이 없다. 다른 것은 막지 않는다(MIN_HELPER는 그대로)
 */
export const SAM_HELPER = '0.24.0'
/**
 * 환자에게 알림톡 한 통(contact.targets kind 'kakao'의 ask patient, spec kakao-fu-send REQ-15003)을 아는 도우미. 이보다 낮으면 환자 탭 명단의
 * 보내기 칸은 부르지 않고 도우미 업데이트 안내를 보인다. 다른 것은 막지 않는다(MIN_HELPER · TALK_HELPER는 그대로)
 */
export const PATIENT_HELPER = '0.25.0'
/**
 * 올리기 열쇠(bit.check 선택 칸 uploadKey)를 맡고 때맞춰 조용한 쪽을 켜는 도우미(spec quiet-upload). 이보다 낮으면 웹은 uploadKey를 보내지 않는다
 * (옛 도우미는 모르는 칸으로 거절). 명령 이름은 그대로라 크롬 확장은 새 판이 없다. 다른 것은 막지 않는다(MIN_HELPER는 그대로)
 */
export const QUIET_HELPER = '0.30.0'
/**
 * 특정내역 · 상병(claim.month의 medicaid · lineNotes, bit.input의 notes · dx · extraOnly, spec dx-input)을 아는 도우미. 이보다 낮으면 두 칸을 보이지 않고 보내지 않는다
 * (옛 도우미는 모르는 칸으로 묶음 전체를 거절). 명령 이름은 그대로라 크롬 확장은 새 판이 없다. 청구메모 입력은 막지 않는다(MIN_HELPER는 그대로)
 */
export const EXTRA_HELPER = '0.31.2'
/**
 * 문구로 만든 특정내역의 표시(bit.input notes의 ifEmpty, spec dx-input AC-18506.7)를 아는 도우미. 이보다 낮으면 문구로 글을 만들지 않는다(칸과 직접 쓰기는 그대로)
 * (옛 도우미는 모르는 칸으로 묶음 전체를 거절)
 */
export const MADE_NOTE_HELPER = '0.31.5'
/**
 * 폰으로 청구메모 넣기(spec phone-memo)의 명령 phone.pair · phone.off · phone.links · bit.listPeriod와 bit.input 선택 칸 remote를 아는 도우미.
 * 이보다 낮으면 PC 청구 탭에 폰 카드를 보이지 않고 폰은 PC가 답하지 않는 것으로 본다(AC-19115.2). 다른 것은 막지 않는다(MIN_HELPER는 그대로).
 * 0.32.0은 폰 묶음의 바꾸기 · 붙이기(replaces · appends)를 거절해 0.32.1부터다(2차 AC-19110.3).
 * 크롬 확장 0.6.0은 이 넷을 모르는 명령으로 막으므로 바로 잇기(창구)로 이어진 PC에서만 쓴다
 */
export const PHONE_HELPER = '0.32.1'
/**
 * 폰으로 ERP 마감일지 채우기(spec phone-erp)의 명령 erp.fill · erp.fillState · erp.fillStop을 아는 도우미. 이보다 낮으면 폰 화면은
 * 도우미 업데이트 안내만 보인다(AC-19406.2). 청구메모 · ERP 열기는 막지 않는다(PHONE_HELPER · MIN_HELPER는 그대로).
 * 크롬 확장 0.6.0은 이 셋을 모르는 명령으로 막으므로 바로 잇기(창구)로 이어진 PC에서만 쓴다
 */
export const PHONE_ERP_HELPER = '0.33.0'
/**
 * [비트에 입력] · 폰 넣기 때 비트 외래진료실을 켜고 [외래환자] · [기간] · 날짜 · [검색]까지 누르는 도우미(spec bit-open).
 * 이보다 낮으면 폰은 지금처럼 PC 비트 내원내역 창에 든 날만 고른다(AC-19603.2). 명령 이름 · 칸은 그대로다
 */
export const BIT_OPEN_HELPER = '0.34.0'
/**
 * 늘 연결(phone.host · phone.hostSay, spec phone-always)과 진료마다 저장(store.save의 visits)을 아는 도우미. 이보다 낮으면 청구 탭에 [늘 연결 켜기]가 없고
 * (AC-19701.7) 저장은 지금처럼 달 전체를 보낸다(AC-19705.3). 크롬 확장 0.6.0은 두 명령을 모르므로 바로 잇기(창구)로 이어진 PC에서만 쓴다
 */
export const PHONE_ALWAYS_HELPER = '0.34.0'

export type WebVersions = { protocol: number; minHelper: string; latestHelper: string; minExtension: string }

export const WEB_VERSIONS: WebVersions = {
  protocol: PROTOCOL,
  minHelper: MIN_HELPER,
  latestHelper: LATEST_HELPER,
  minExtension: MIN_EXTENSION,
}
