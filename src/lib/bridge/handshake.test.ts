import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkVersions, compareVersions, extensionOk } from './handshake'
import { PROTOCOL } from './protocol'
import {
  APPEND_HELPER,
  AUTO_HELPER,
  BIT_OPEN_HELPER,
  BOARD_HELPER,
  CAL_HELPER,
  ERP_HELPER,
  EXTRA_HELPER,
  KAKAO_HELPER,
  LATEST_HELPER,
  LIST_HELPER,
  MIN_EXTENSION,
  MIN_HELPER,
  PATIENT_HELPER,
  PHONE_ALWAYS_HELPER,
  PHONE_ERP_HELPER,
  PHONE_HELPER,
  QUIET_HELPER,
  REVISIT_EXTENSION,
  REVISIT_HELPER,
  SHEET_EXTENSION,
  SHEET_HELPER,
  SUNAP_HELPER,
  SAM_HELPER,
  TALK_HELPER,
  VALUE_HELPER,
  WEB_VERSIONS,
} from './versions'

// 시험용 웹 기준: 도우미 0.2.0 이상(0.3.0이 최신), 확장 0.2.0 이상
const WEB = { protocol: 1, minHelper: '0.2.0', latestHelper: '0.3.0', minExtension: '0.2.0' }
const ok = (version: string) => ({ version, protocol: 1 })

describe('AC-004.4 checkVersions', () => {
  it('AC-004.4 protocol이 모두 같고 도우미·확장이 최소 이상이면 ok', () => {
    expect(checkVersions({ web: WEB, extension: ok('0.2.0'), helper: ok('0.3.0') })).toEqual({
      status: 'ok',
      helperUpdateAvailable: false,
    })
    expect(checkVersions({ web: WEB, extension: ok('1.0.0'), helper: ok('0.10.0') })).toEqual({
      status: 'ok',
      helperUpdateAvailable: false,
    })
  })

  it('AC-004.4 도우미가 최소 이상·최신 미만이면 ok + helperUpdateAvailable', () => {
    expect(checkVersions({ web: WEB, extension: ok('0.2.0'), helper: ok('0.2.0') })).toEqual({
      status: 'ok',
      helperUpdateAvailable: true,
    })
    expect(checkVersions({ web: WEB, extension: ok('0.2.0'), helper: ok('0.2.9') })).toEqual({
      status: 'ok',
      helperUpdateAvailable: true,
    })
  })

  it.each(['0.1.9', '0.1.10', '0.0.99'])('AC-004.4 도우미 %s(최소 0.2.0보다 낮음)이면 update-helper', (version) => {
    expect(checkVersions({ web: WEB, extension: ok('0.2.0'), helper: ok(version) })).toEqual({ status: 'update-helper' })
  })

  it.each([0, 2])('AC-004.4 도우미 protocol이 %i(웹과 다름)이면 update-helper', (protocol) => {
    expect(checkVersions({ web: WEB, extension: ok('0.2.0'), helper: { version: '0.3.0', protocol } })).toEqual({
      status: 'update-helper',
    })
  })

  it.each(['0.1.0', '0.1.99'])('AC-004.4 확장 %s(최소 0.2.0보다 낮음)이면 update-extension', (version) => {
    expect(checkVersions({ web: WEB, extension: ok(version), helper: ok('0.3.0') })).toEqual({ status: 'update-extension' })
  })

  it.each([0, 2])('AC-004.4 확장 protocol이 %i(웹과 다름)이면 update-extension', (protocol) => {
    expect(checkVersions({ web: WEB, extension: { version: '0.2.0', protocol }, helper: ok('0.3.0') })).toEqual({
      status: 'update-extension',
    })
  })

  it('AC-004.4 둘 다 맞지 않으면 앞에 있는 확장부터 업데이트하게 한다', () => {
    expect(checkVersions({ web: WEB, extension: ok('0.1.0'), helper: ok('0.1.0') })).toEqual({ status: 'update-extension' })
  })

  it.each(['', '1', '1.2', '1.2.3.4', 'v1.2.3', '1.2.x', '01.-2.3'])('AC-004.4 읽을 수 없는 버전 %j는 낮은 것으로 본다', (v) => {
    expect(checkVersions({ web: WEB, extension: ok('0.2.0'), helper: ok(v) })).toEqual({ status: 'update-helper' })
    expect(checkVersions({ web: WEB, extension: ok(v), helper: ok('0.3.0') })).toEqual({ status: 'update-extension' })
  })

  it('AC-004.4 버전은 x.y.z 숫자로 비교한다(글자 비교가 아니다)', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0)
    expect(compareVersions('2.0.0', '10.0.0')).toBeLessThan(0)
  })
})

describe('AC-004.4 웹 versions.ts 값', () => {
  // 도우미 0.3.0 = 대시보드·통계·매출 쪽 0.2.0과 청구 쪽 새 명령(입력·저장)을 합친 판. 청구 화면이 새 명령과 정해 둔 사유 글자에 기대므로 MIN도 함께 올렸다.
  // 도우미 0.4.0 = 0.3.0 + 환자 탭 contact.targets. 0.3.0도 다른 화면은 그대로 쓰므로 MIN은 0.3.0에 두고 LATEST만 올린다("새 도우미가 있어요")
  // 도우미 0.5.0 = 0.4.0 + 통계 세 칸(stats.rows v3)·예약 문자 명단·장기 미방문 명단(spec stats-bit-sections·patients-bit-lists). MIN은 그대로 0.3.0
  // 도우미 0.5.1 = 0.5.0 + 긴 기간 통계 읽기 속도(첫 내원 해시 잇기, spec helper-stats-speed). MIN은 그대로 0.3.0
  // 도우미 0.6.0 = 0.5.1 + revenue.days 답에 날마다 처방별 금액 dayCodes(spec stats-revenue). 새 명령 없음, MIN은 그대로 0.3.0
  // 도우미 0.7.0 = 0.6.0 + stats.rows v4(90일초진 칸)·revenue.days 참고 금액 roughTotal(spec first90). 새 명령 없음, MIN은 그대로 0.3.0
  // 도우미 0.8.0 = 0.7.0 + 수납일지 하루 장부(contact.targets kind 'sunap')·달 파일 sunap 칸(spec sunap-ilji). 새 명령 없음, MIN은 그대로 0.3.0
  // 도우미 0.9.0 = 0.8.0 + 수납일지 장부 줄에 원장님(contact.targets sunap 답 v:2, spec sunap-doctors). 새 명령 없음, MIN·SUNAP은 그대로
  // 도우미 0.9.1 = 0.9.0 + 수납일지 장부 미수에서 건강생활유지비(QCV) 뺌(spec sunap-health). 새 명령·새 답 모양 없음(v:2), MIN·SUNAP은 그대로
  // 도우미 0.10.0 = 0.9.1 + 예약 탭 비트 찾기·접수·비트 예약(contact.targets kind calfind·calday, 선택 칸 q)·수납일지 답 v:3 건강생활 칸(spec clinic-calendar). 새 명령 없음, MIN·SUNAP·LIST는 그대로
  // 도우미 0.11.0 = 0.10.0 + stats.rows v5(접수 줄 신환 표시 칸, spec new-mark)·v5 extra.pays 환자·날 금액 줄(spec stats-insights). 새 명령 없음, MIN·SUNAP·LIST·CAL은 그대로
  // 도우미 0.12.0 = 0.11.0 + bit.input 항목 appends(비트 메모 뒤에 붙이기)·붙인 메모 견주기·3,000바이트(spec clinic-profile). 새 명령 없음, MIN·SUNAP·LIST·CAL·VALUE는 그대로
  // 도우미 0.13.0 = 0.12.0 + 환불·변경수납·예치금·연결 중복이 있는 날·달도 금액을 다 읽음(spec bit-total). 새 명령·새 칸 없음, MIN·SUNAP·LIST·CAL·VALUE·APPEND는 그대로
  // 도우미 0.13.4 = 0.13.3 + 매출·통계 읽기에서 찾는 칸을 RTRIM으로 감싸지 않음(precheck TASK-47)
  // 도우미 0.13.3 = 0.13.2 + 비트에 병원 범위가 여럿이어도 처음 등록(precheck TASK-46)
  // 도우미 0.13.2 = 0.13.1 + 비트 설치 위치 상관없이 찾기(precheck TASK-45)
  // 도우미 0.13.1 = 0.13.0 + 다른 의원 비트에서도 처음 등록·요양기관번호 없어도 청구(precheck TASK-43). 새 명령·새 칸 없음, 다른 최소 판은 그대로
  // 도우미 0.14.0 = 0.13.2 + 수납 구글 시트 명령 여덟(sheet.*)·지난 도착 calday 400일(google-link TASK-10). MIN·MIN_EXTENSION·다른 최소 판은 그대로
  // 도우미 0.14.1 = 0.14.0 + precheck TASK-46·47(병원 범위 여럿 처음 등록·매출 읽기 빠르게) + 병원이 여럿이면 등록 때 고르기 창(precheck TASK-48). 새 명령·새 칸 없음
  // 도우미 0.15.0 = 0.14.1 + claim.month 진료의 칸(visitDoctors·doctors)·다시 등록 때 전 병원 저장 파일 보관(claim-learn TASK-2). 새 명령 없음, MIN·다른 최소 판은 그대로
  // 도우미 0.16.0 = 0.15.0 + 리비짓 명령 넷(revisit.status·link·ping·push)·contact.targets kind lastvisit(revisit-sync TASK-8). MIN·다른 최소 판은 그대로
  // 도우미 0.16.1 = 0.16.0 + 리비짓 사람 줄 읽기의 차트번호 앞 빈칸 고침(revisit-sync TASK-19). 새 명령·새 칸 없음
  // 도우미 0.17.0 = 0.16.1 + stats.rows v6 처방 양 줄 doses(room-rx TASK-1). 새 명령 없음, MIN·다른 최소 판은 그대로
  // 도우미 0.18.0 = 0.17.0 + stats.rows v7 성별·상병·비급여 줄 sexes·dx·nonPays(stats-board TASK-5). 새 명령 없음, MIN·다른 최소 판은 그대로, 새 최소 판 BOARD_HELPER
  // 도우미 0.18.1 = 0.18.0 + 정상수납 매출 셋 OPTION (HASH JOIN)(stats-board TASK-49). 새 명령 · 새 칸 없음, MIN · BOARD는 그대로
  // 도우미 0.21.0 = 0.20.1 + contact.targets kind kakao · 선택 칸 ask(카톡알림 시험판, kakao-alimtalk TASK-6). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 KAKAO_HELPER
  // 도우미 0.22.0 = 0.21.0 + ERP 마감 명령 closing.codes · day · findCodes와 erp.open(ERP 마감 탭, erp-tab TASK-2). 새 명령 넷, MIN · 다른 최소 판은 그대로, 새 최소 판 ERP_HELPER
  // 도우미 0.23.0 = 0.22.0 + 카톡 ask talks · talk와 카톡만 보내는 열쇠(kakao-alimtalk TASK-27). 새 명령 이름 없음, MIN · KAKAO · 다른 최소 판은 그대로, 새 최소 판 TALK_HELPER
  // 도우미 0.24.0 = 0.23.0 + sam.latest(청구 파일 찾기 · 하나 읽기, sam-check TASK-9). 명령 이름은 표에 있던 것, MIN · 다른 최소 판은 그대로, 새 최소 판 SAM_HELPER
  // 도우미 0.25.0 = 0.24.0 + 카톡 ask patient(환자에게 알림톡 한 통, kakao-fu-send TASK-2). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 PATIENT_HELPER
  // 도우미 0.27.0 = 0.26.0 + contact.targets followup 답 끝에 내원마다 원장님(fu-doctor TASK-1). 새 명령 이름 없음, 다른 최소 판은 그대로
  // 도우미 0.28.0 = 0.27.0 + revenue.days 선택 칸 qty · dayCodes 다섯째 칸 총투여량(inv-bit-out TASK-2). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 QTY_HELPER
  // 도우미 0.30.0 = 0.28.0 + bit.check 선택 칸 uploadKey(올리기 열쇠)와 때맞춰 켜는 조용한 올리기(quiet-upload). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 QUIET_HELPER
  // 도우미 0.32.0 = 0.31.5 + 폰으로 청구메모 넣기(phone-memo): 명령 phone.pair · phone.off · phone.links · bit.listPeriod와 bit.input 선택 칸 remote. MIN · 다른 최소 판은 그대로, 새 최소 판 PHONE_HELPER
  // 도우미 0.32.1 = 0.32.0 + 폰 묶음의 바꾸기 · 붙이기(phone-memo 2차 AC-19110.3): 비트 글이 승인 해시에 든다. 명령 · 답의 칸은 그대로, PHONE_HELPER만 0.32.1
  // 도우미 0.33.0 = 0.32.1 + 폰으로 ERP 마감일지 채우기(phone-erp): 명령 erp.fill · erp.fillState · erp.fillStop. 다른 명령 · 답의 칸은 그대로, 새 최소 판 PHONE_ERP_HELPER
  // 도우미 0.34.0 = 0.33.0 + 비트 저절로 열기(bit-open, 명령 · 칸 그대로)와 늘 연결(phone-always): 명령 phone.host · phone.hostSay, store.save 선택 칸 visits. 다른 최소 판은 그대로, 새 최소 판 BIT_OPEN_HELPER · PHONE_ALWAYS_HELPER
  // 도우미 0.34.1 = 0.34.0 + 비트 새 판의 특정내역 창(dx-input AC-18507.5~.7, 전 판도 그대로). 명령 · 답의 칸과 다른 최소 판은 그대로
  // 도우미 0.31.5 = 0.30.0 + 청구메모와 함께 특정내역 · 상병 넣기(dx-input, bit.input 선택 칸 notes · dx · extraOnly). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 EXTRA_HELPER = 0.31.2
  // 도우미 0.31.6 = 0.31.5 + 청구메모를 넣기 전에 내원내역 날짜를 저절로 맞추기(input-period). 명령 · 답의 칸과 다른 최소 판은 그대로
  // 도우미 0.31.7 = 0.31.6 + 번호가 짧은 환자의 줄을 셈해 바로 열기(memo-input-speed REQ-18307). 명령 · 답의 칸과 다른 최소 판은 그대로
  it('AC-11325.6·AC-11315.3·AC-005.16·AC-004.4·AC-012.1·AC-604.1·AC-3402.1·AC-4101.5·AC-4405.3·AC-4902.6·AC-5002.3·AC-5401.3·AC-5903.5·AC-6106.1·AC-6611.2·AC-6912.6·AC-9715.2·AC-9902.3·AC-10018.1·AC-10042.1·AC-11203.1·AC-19115.1·AC-19406.2 지금 값은 도우미 최소 0.3.0·최신 0.34.1, 확장 최소 0.1.0이고 MIN ≤ LATEST, protocol은 명령 표와 같다', () => {
    expect(MIN_HELPER).toBe('0.3.0')
    expect(LATEST_HELPER).toBe('0.34.1')
    expect(MIN_EXTENSION).toBe('0.1.0')
    expect(compareVersions(MIN_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(WEB_VERSIONS).toEqual({
      protocol: PROTOCOL,
      minHelper: MIN_HELPER,
      latestHelper: LATEST_HELPER,
      minExtension: MIN_EXTENSION,
    })
  })

  it('AC-10204.1·AC-9317.5·AC-9715.2·AC-9902.3·AC-10018.1·AC-10042.1·AC-11203.1·AC-19115.1·AC-19406.2 도우미 0.34.1: LATEST_HELPER는 0.34.1(REVISIT_HELPER 0.16.0보다 높음)이고 helper/Directory.Build.props 판과 같으며 MIN_HELPER는 0.3.0 그대로다', () => {
    expect(LATEST_HELPER).toBe('0.34.1')
    expect(compareVersions(REVISIT_HELPER, LATEST_HELPER)).toBeLessThan(0)
    expect(MIN_HELPER).toBe('0.3.0')
    const props = readFileSync(new URL('../../../helper/Directory.Build.props', import.meta.url), 'utf8')
    expect(props.match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe(LATEST_HELPER)
  })

  // 폰으로 청구메모 넣기(phone-memo)가 보는 최소 판. 이보다 낮은 도우미면 PC 청구 탭에 폰 카드가 없다(AC-19115.2). 0.32.0을 내보낼 때 PHONE = LATEST였고 0.33.0부터는 이하다
  it('AC-19115.1 AC-19406.2 PHONE_HELPER는 0.32.1 그대로이고 LATEST_HELPER 이하이며 MIN_HELPER 0.3.0은 그대로다(WEB_VERSIONS 칸도 그대로)', () => {
    expect(PHONE_HELPER).toBe('0.32.1')
    expect(compareVersions(PHONE_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(MIN_HELPER).toBe('0.3.0')
    expect(compareVersions(MIN_HELPER, PHONE_HELPER)).toBeLessThan(0)
    expect(Object.keys(WEB_VERSIONS)).toEqual(['protocol', 'minHelper', 'latestHelper', 'minExtension'])
  })

  // 비트 저절로 열기(bit-open) · 늘 연결(phone-always)이 보는 최소 판. 0.34.0을 내보낼 때 둘 다 LATEST와 같았고 0.34.1부터는 이하다
  it('AC-19706.3 AC-19604.4 BIT_OPEN_HELPER와 PHONE_ALWAYS_HELPER는 둘 다 0.34.0 그대로이고 LATEST_HELPER 0.34.1 = helper/Directory.Build.props 판이며, 다른 하한은 오르지 않는다', () => {
    const props = readFileSync(new URL('../../../helper/Directory.Build.props', import.meta.url), 'utf8')
    expect([BIT_OPEN_HELPER, PHONE_ALWAYS_HELPER, LATEST_HELPER, props.match(/<Version>([^<]+)<\/Version>/)?.[1]]).toEqual(['0.34.0', '0.34.0', '0.34.1', '0.34.1'])
    expect([MIN_HELPER, PHONE_HELPER, PHONE_ERP_HELPER, QUIET_HELPER, EXTRA_HELPER]).toEqual(['0.3.0', '0.32.1', '0.33.0', '0.30.0', '0.31.2'])
    expect(checkVersions({ web: WEB_VERSIONS, link: 'direct', helper: ok(PHONE_ERP_HELPER) })).toEqual({ status: 'ok', helperUpdateAvailable: true })
  })

  // 폰으로 ERP 마감일지 채우기(phone-erp)가 보는 최소 판. 이보다 낮으면 PC는 erp.fill 셋을 부르지 않는다(AC-19406.1). 청구메모(PHONE_HELPER)는 막지 않는다
  it('AC-19406.2 PHONE_ERP_HELPER는 0.33.0 그대로이고 LATEST_HELPER 이하이며 PHONE_HELPER 0.32.1보다 높다. 0.32.1 도우미도 그대로 이어지고(ok) 새 판만 알린다', () => {
    expect(PHONE_ERP_HELPER).toBe('0.33.0')
    expect(compareVersions(PHONE_ERP_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(PHONE_HELPER, PHONE_ERP_HELPER)).toBeLessThan(0)
    expect(checkVersions({ web: WEB_VERSIONS, link: 'direct', helper: ok(PHONE_HELPER) })).toEqual({ status: 'ok', helperUpdateAvailable: true })
  })

  // 통계 보드(stats-board) 새 열쇠 카드가 보는 최소 판. 이보다 낮으면 그 카드만 '도우미를 업데이트하면 보여요', 다른 것은 막지 않는다
  // 0.18.0을 내보낼 때 BOARD = LATEST였다. 0.18.1부터는 BOARD(0.18.0)가 LATEST 이하인지만 본다(stats-board AC-10042.2)
  it('AC-10018.1·AC-10042.1 BOARD_HELPER는 0.18.0 그대로이고 LATEST_HELPER(= helper/Directory.Build.props 판) 이하이며 MIN_HELPER 0.3.0·REVISIT_HELPER 0.16.0보다 높다(WEB_VERSIONS 칸은 그대로)', () => {
    expect(BOARD_HELPER).toBe('0.18.0')
    expect(compareVersions(BOARD_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(MIN_HELPER, BOARD_HELPER)).toBeLessThan(0)
    expect(compareVersions(REVISIT_HELPER, BOARD_HELPER)).toBeLessThan(0)
    const props = readFileSync(new URL('../../../helper/Directory.Build.props', import.meta.url), 'utf8')
    expect(props.match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe(LATEST_HELPER)
    expect(Object.keys(WEB_VERSIONS)).toEqual(['protocol', 'minHelper', 'latestHelper', 'minExtension'])
  })

  // ERP 마감 탭(erp-tab)이 보는 최소 판. 0.22.0을 내보낼 때 ERP = LATEST였다. 0.23.0부터는 ERP(0.22.0)가 LATEST 이하인지만 본다
  it('AC-11402.3 ERP_HELPER는 0.22.0이고 AUTO_HELPER 0.19.0보다 높다. LATEST_HELPER(= helper/Directory.Build.props 판) 이하이며 MIN_HELPER 0.3.0·확장 manifest 0.6.0은 그대로다(WEB_VERSIONS 칸도 그대로)', () => {
    expect(ERP_HELPER).toBe('0.22.0')
    expect(compareVersions(AUTO_HELPER, ERP_HELPER)).toBeLessThan(0)
    expect(compareVersions(ERP_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(MIN_HELPER).toBe('0.3.0')
    const props = readFileSync(new URL('../../../helper/Directory.Build.props', import.meta.url), 'utf8')
    expect(props.match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe(LATEST_HELPER)
    const manifest = JSON.parse(readFileSync(new URL('../../../extension/manifest.json', import.meta.url), 'utf8'))
    expect(manifest.version).toBe('0.6.0')
    expect(Object.keys(WEB_VERSIONS)).toEqual(['protocol', 'minHelper', 'latestHelper', 'minExtension'])
  })

  // 0.16.0을 내보낼 때 REVISIT = LATEST다. 다음 판부터는 REVISIT(0.16.0)가 LATEST 이하인지만 본다
  it('AC-9715.2 리비짓 넣기가 보는 REVISIT_HELPER는 0.16.0, REVISIT_EXTENSION은 0.6.0(= manifest)이고 MIN_HELPER 0.3.0·MIN_EXTENSION 0.1.0·SHEET_HELPER 0.14.0·SHEET_EXTENSION 0.5.0은 그대로다', () => {
    expect(REVISIT_HELPER).toBe('0.16.0')
    expect(compareVersions(REVISIT_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(SHEET_HELPER, REVISIT_HELPER)).toBeLessThan(0)
    expect(REVISIT_EXTENSION).toBe('0.6.0')
    expect(compareVersions(SHEET_EXTENSION, REVISIT_EXTENSION)).toBeLessThan(0)
    const manifest = JSON.parse(readFileSync(new URL('../../../extension/manifest.json', import.meta.url), 'utf8'))
    expect(manifest.version).toBe(REVISIT_EXTENSION)
    expect(MIN_HELPER).toBe('0.3.0')
    expect(MIN_EXTENSION).toBe('0.1.0')
    expect(SHEET_HELPER).toBe('0.14.0')
    expect(SHEET_EXTENSION).toBe('0.5.0')
  })

  // 0.21.0을 내보낼 때 KAKAO = LATEST다. 다음 판부터는 KAKAO(0.21.0)가 LATEST 이하인지만 본다
  it('AC-11315.3 카톡알림이 보는 KAKAO_HELPER는 0.21.0이고 LATEST_HELPER 이하다. 이보다 낮은 도우미(0.20.1)는 막지 않지만(ok) KAKAO_HELPER보다 낮아 ask를 부르지 않는 쪽이다', () => {
    expect(KAKAO_HELPER).toBe('0.21.0')
    expect(compareVersions(KAKAO_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions('0.20.1', KAKAO_HELPER)).toBeLessThan(0)
    expect(compareVersions(MIN_HELPER, KAKAO_HELPER)).toBeLessThan(0)
    expect(checkVersions({ web: WEB_VERSIONS, extension: ok(REVISIT_EXTENSION), helper: ok('0.20.1') })).toEqual({ status: 'ok', helperUpdateAvailable: true })
    expect(checkVersions({ web: WEB_VERSIONS, link: 'direct', helper: ok(KAKAO_HELPER) })).toEqual({ status: 'ok', helperUpdateAvailable: compareVersions(KAKAO_HELPER, LATEST_HELPER) < 0 })
    expect(Object.keys(WEB_VERSIONS)).toEqual(['protocol', 'minHelper', 'latestHelper', 'minExtension'])
  })

  // 0.25.0을 내보낼 때 PATIENT = LATEST다. 다음 판부터는 PATIENT(0.25.0)가 LATEST 이하인지만 본다
  it('AC-15003.5 환자에게 보내기(ask patient)가 보는 PATIENT_HELPER는 0.25.0이고 LATEST_HELPER 이하, TALK_HELPER 0.23.0보다 높다. 그보다 낮은 도우미(0.24.0)는 막지 않고(ok) 새 판만 알린다', () => {
    expect(PATIENT_HELPER).toBe('0.25.0')
    expect(compareVersions(PATIENT_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(TALK_HELPER, PATIENT_HELPER)).toBeLessThan(0)
    expect(checkVersions({ web: WEB_VERSIONS, link: 'direct', helper: ok('0.24.0') })).toEqual({ status: 'ok', helperUpdateAvailable: true })
    expect(MIN_HELPER).toBe('0.3.0')
    expect(MIN_EXTENSION).toBe('0.1.0')
  })

  // 0.24.0을 내보낼 때 SAM = LATEST다. 다음 판부터는 SAM(0.24.0)이 LATEST 이하인지만 본다
  it('AC-13007.9 청구 파일 찾기(sam.latest)가 보는 SAM_HELPER는 0.24.0이고 LATEST_HELPER 이하다. 그보다 낮은 도우미(0.23.0)는 막지 않고(ok), 새 명령이 없어 확장 최소 판도 그대로다', () => {
    expect(SAM_HELPER).toBe('0.24.0')
    expect(compareVersions(SAM_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(TALK_HELPER, SAM_HELPER)).toBeLessThan(0)
    expect(checkVersions({ web: WEB_VERSIONS, link: 'direct', helper: ok('0.23.0') })).toEqual({ status: 'ok', helperUpdateAvailable: true })
    expect(MIN_EXTENSION).toBe('0.1.0')
  })

  // 0.23.0을 내보낼 때 TALK = LATEST다. 다음 판부터는 TALK(0.23.0)가 LATEST 이하인지만 본다
  it('AC-11325.6 시험 카톡(talks · talk)이 보는 TALK_HELPER는 0.23.0이고 LATEST_HELPER 이하이며 KAKAO_HELPER 0.21.0 · ERP_HELPER 0.22.0보다 높다. 그보다 낮은 도우미(0.22.0)는 막지 않는다(ok)', () => {
    expect(TALK_HELPER).toBe('0.23.0')
    expect(compareVersions(TALK_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(KAKAO_HELPER).toBe('0.21.0')
    expect(compareVersions(KAKAO_HELPER, TALK_HELPER)).toBeLessThan(0)
    expect(compareVersions(ERP_HELPER, TALK_HELPER)).toBeLessThan(0)
    expect(checkVersions({ web: WEB_VERSIONS, link: 'direct', helper: ok('0.22.0') })).toEqual({ status: 'ok', helperUpdateAvailable: true })
    expect(Object.keys(WEB_VERSIONS)).toEqual(['protocol', 'minHelper', 'latestHelper', 'minExtension'])
  })

  // 0.5.0을 내보낼 때는 LATEST = LIST였다. 0.5.1부터는 LIST(0.5.0)가 LATEST 이하인지만 본다(helper-stats-speed design.md)
  it('AC-2802.5·AC-3402.1 두 명단 도구가 보는 LIST_HELPER는 0.5.0 그대로이고 LATEST_HELPER 이하다(최신 도우미를 깔면 두 도구가 열린다)', () => {
    expect(LIST_HELPER).toBe('0.5.0')
    expect(compareVersions(LIST_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
  })

  it('AC-4902.6·AC-5002.3·AC-5401.3 수납일지 장부가 보는 SUNAP_HELPER는 0.8.0 그대로이고 LATEST_HELPER 이하다(최신 도우미를 깔면 장부가 열린다)', () => {
    expect(SUNAP_HELPER).toBe('0.8.0')
    expect(compareVersions(SUNAP_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(LIST_HELPER, SUNAP_HELPER)).toBeLessThan(0)
  })

  // 0.10.0을 내보낼 때는 CAL = LATEST였다. 0.11.0부터는 CAL(0.10.0)이 LATEST 이하인지만 본다(stats-insights TASK-5)
  it('AC-5903.5 예약 탭이 보는 CAL_HELPER는 0.10.0 그대로이고 LATEST_HELPER 이하다. MIN_HELPER 0.3.0·SUNAP_HELPER 0.8.0·LIST_HELPER 0.5.0은 그대로다(예약 탭만 0.10.0 미만을 비트 없는 기기처럼 그린다)', () => {
    expect(CAL_HELPER).toBe('0.10.0')
    expect(compareVersions(CAL_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(SUNAP_HELPER, CAL_HELPER)).toBeLessThan(0)
    expect(MIN_HELPER).toBe('0.3.0')
    expect(SUNAP_HELPER).toBe('0.8.0')
    expect(LIST_HELPER).toBe('0.5.0')
  })

  // 0.11.0을 내보낼 때는 VALUE = LATEST였다. 0.12.0부터는 VALUE(0.11.0)가 LATEST 이하인지만 본다(clinic-profile TASK-4)
  it('AC-6106.1 1명당 매출이 보는 VALUE_HELPER는 0.11.0 그대로이고 LATEST_HELPER 이하다. MIN_HELPER 0.3.0·CAL_HELPER 0.10.0·SUNAP_HELPER 0.8.0·LIST_HELPER 0.5.0은 그대로다(금액 줄 pays는 0.11.0부터 온다)', () => {
    expect(VALUE_HELPER).toBe('0.11.0')
    expect(compareVersions(VALUE_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(CAL_HELPER, VALUE_HELPER)).toBeLessThan(0)
    expect(MIN_HELPER).toBe('0.3.0')
    expect(CAL_HELPER).toBe('0.10.0')
    expect(SUNAP_HELPER).toBe('0.8.0')
    expect(LIST_HELPER).toBe('0.5.0')
  })

  // 0.12.0을 내보낼 때는 APPEND = LATEST였다. 0.13.0부터는 APPEND(0.12.0)가 LATEST 이하인지만 본다(bit-total TASK-9)
  it('AC-6611.2·AC-6912.6 뒤에 붙이기(bit.input appends)를 쓰는 APPEND_HELPER는 0.12.0 그대로이고 LATEST_HELPER 이하다. MIN_HELPER 0.3.0·VALUE_HELPER 0.11.0·CAL_HELPER 0.10.0·SUNAP_HELPER 0.8.0·LIST_HELPER 0.5.0은 그대로다(옛 도우미는 appends 칸을 모르는 칸으로 거절한다)', () => {
    expect(APPEND_HELPER).toBe('0.12.0')
    expect(compareVersions(APPEND_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(compareVersions(VALUE_HELPER, APPEND_HELPER)).toBeLessThan(0)
    expect(MIN_HELPER).toBe('0.3.0')
    expect(VALUE_HELPER).toBe('0.11.0')
    expect(CAL_HELPER).toBe('0.10.0')
    expect(SUNAP_HELPER).toBe('0.8.0')
    expect(LIST_HELPER).toBe('0.5.0')
  })

  it('AC-004.4·AC-3402.1·AC-4902.6·AC-5002.3·AC-5401.3·AC-5903.5·AC-6106.1·AC-6611.2·AC-6912.6 LATEST_HELPER는 helper/Directory.Build.props의 도우미 버전과 같다(같은 커밋에서 올린다)', () => {
    const props = readFileSync(new URL('../../../helper/Directory.Build.props', import.meta.url), 'utf8')
    expect(props.match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe(LATEST_HELPER)
  })

  // 확장 0.5.0 = 0.4.0 + 수납 명령 여덟(sheet.*)을 다시 묶은 명령표(google-link TASK-10, 확장 코드는 그대로)
  // 확장 0.6.0 = 0.5.0 + 리비짓 명령 넷(revisit.*)을 다시 묶은 명령표(revisit-sync TASK-8, 확장 코드는 그대로)
  it('AC-012.2·AC-038.3·AC-6401.2·AC-8511.1·AC-9715.2 확장 manifest의 version은 새 판 0.6.0이다(옛 0.5.0보다 높다)', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../../extension/manifest.json', import.meta.url), 'utf8'))
    expect(manifest.version).toBe('0.6.0')
  })

  it('AC-004.4 지금 확장(manifest)·도우미는 웹 기준으로 ok다', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../../extension/manifest.json', import.meta.url), 'utf8'))
    expect(
      checkVersions({
        web: WEB_VERSIONS,
        extension: { version: manifest.version, protocol: PROTOCOL },
        helper: { version: LATEST_HELPER, protocol: PROTOCOL },
      }),
    ).toEqual({ status: 'ok', helperUpdateAvailable: false })
  })

  it.each(['0.1.0', '0.1.1'])('AC-604.2 옛 도우미 %s는 stats.rows를 모르므로 update-helper로 막는다', (version) => {
    expect(
      checkVersions({
        web: WEB_VERSIONS,
        extension: { version: MIN_EXTENSION, protocol: PROTOCOL },
        helper: { version, protocol: PROTOCOL },
      }),
    ).toEqual({ status: 'update-helper' })
  })
})

describe('REQ-10806 바로 잇기 판 확인(spec helper-direct)', () => {
  it('AC-10806.1: link direct면 확장 판 확인을 하지 않는다(확장 칸 없이 ok)', () => {
    expect(checkVersions({ web: WEB, link: 'direct', helper: ok('0.3.0') })).toEqual({ status: 'ok', helperUpdateAvailable: false })
    expect(checkVersions({ web: WEB, link: 'direct', helper: ok('0.2.5') })).toEqual({ status: 'ok', helperUpdateAvailable: true })
  })

  it('AC-10806.1: link direct여도 도우미 판·protocol 확인은 그대로다', () => {
    expect(checkVersions({ web: WEB, link: 'direct', helper: ok('0.1.9') })).toEqual({ status: 'update-helper' })
    expect(checkVersions({ web: WEB, link: 'direct', helper: { version: '0.3.0', protocol: 2 } })).toEqual({ status: 'update-helper' })
  })

  it('AC-10806.1: link를 말하지 않거나 extension이면 지금처럼 확장 판부터 본다', () => {
    expect(checkVersions({ web: WEB, extension: ok('0.1.0'), helper: ok('0.3.0') })).toEqual({ status: 'update-extension' })
    expect(checkVersions({ web: WEB, link: 'extension', extension: ok('0.1.0'), helper: ok('0.3.0') })).toEqual({ status: 'update-extension' })
  })

  it('AC-10806.1: extensionOk — 바로 잇기(link direct)면 확장 판이 필요한 기능(SHEET_EXTENSION·REVISIT_EXTENSION)은 된다고 본다', () => {
    expect(extensionOk({ link: 'direct' }, SHEET_EXTENSION)).toBe(true)
    expect(extensionOk({ link: 'direct', extensionVersion: undefined }, REVISIT_EXTENSION)).toBe(true)
    expect(extensionOk({ link: 'direct', extensionVersion: null }, '99.0.0')).toBe(true)
  })

  it('AC-10806.1: extensionOk — 확장 길은 판 글자가 기준 이상일 때만, 모르거나 읽을 수 없으면 옛 판으로 친다', () => {
    expect(extensionOk({ extensionVersion: '0.6.0' }, REVISIT_EXTENSION)).toBe(true)
    expect(extensionOk({ extensionVersion: '0.10.0' }, REVISIT_EXTENSION)).toBe(true)
    expect(extensionOk({ link: 'extension', extensionVersion: '0.5.0' }, SHEET_EXTENSION)).toBe(true)
    expect(extensionOk({ extensionVersion: '0.5.9' }, REVISIT_EXTENSION)).toBe(false)
    expect(extensionOk({ extensionVersion: undefined }, SHEET_EXTENSION)).toBe(false)
    expect(extensionOk({ extensionVersion: null }, SHEET_EXTENSION)).toBe(false)
    expect(extensionOk({ extensionVersion: 'v0.6.0' }, SHEET_EXTENSION)).toBe(false)
    expect(extensionOk({}, SHEET_EXTENSION)).toBe(false)
    expect(extensionOk(null, SHEET_EXTENSION)).toBe(false)
    expect(extensionOk(undefined, SHEET_EXTENSION)).toBe(false)
  })

  it('AC-10806.3: AUTO_HELPER(스스로 바뀌는 첫 도우미 판)는 0.19.0이고 MIN_HELPER보다 높다', () => {
    expect(AUTO_HELPER).toBe('0.19.0')
    expect(compareVersions(AUTO_HELPER, MIN_HELPER)).toBeGreaterThan(0)
  })
})
