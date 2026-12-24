// bit.input 연결(TASK-35, REQ-035)의 C# 시험을 감싼다.
// - InputWiring*: 내원 수·진짜 입력 기록(WorkStoreJournal)·비교(MemoMatcher)·쓰다 멈춘 사람 검사·직접 확인·풀 사람·확인할 수 없는 기록·store.* 잠금·명령 표부터 조각까지
// 비트 화면·확인 창·DB는 가짜다. 진짜 비트 화면은 의원 PC 시험이다(시험용 환자 한 명 → 실제 하루치 → 입력 중 크롬 닫기).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { compareVersions } from '../../src/lib/bridge/handshake'
import { BOARD_HELPER, LATEST_HELPER } from '../../src/lib/bridge/versions'
import { buildDotnet, runDotnet } from './runDotnet'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const HELPER_SRC = path.join(ROOT, 'helper', 'src')
const HELPER_CSPROJ = path.join('helper', 'src', 'Precheck.Helper', 'Precheck.Helper.csproj')

let run: { code: number; output: string } = { code: -1, output: '' }

// 잠금 폴더는 이 서버의 모든 작업 폴더가 같이 쓴다. 다른 쪽 dotnet을 기다리는 시간까지 넉넉히 준다
beforeAll(() => {
  run = runDotnet('InputWiring', { timeoutMs: 560_000 })
}, 580_000)

function tail(text: string): string {
  return text.split('\n').slice(-60).join('\n')
}

function expectAc(ac: string) {
  const escaped = ac.replace(/\./g, '\\.')
  const count = (prefix: string) => (run.output.match(new RegExp(`^\\s*${prefix} ${escaped}\\b`, 'gm')) ?? []).length
  expect(run.code, tail(run.output)).toBe(0)
  expect(count('Failed'), tail(run.output)).toBe(0)
  expect(count('Passed'), `${ac} 시험이 돌지 않았다\n${tail(run.output)}`).toBeGreaterThan(0)
}

function code(...parts: string[]): string {
  return readFileSync(path.join(HELPER_SRC, ...parts), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

describe('REQ-035 bit.input 연결 (C# InputWiring*)', () => {
  it('AC-035.1 내원 수가 정확히 1건인 진료만 남고 2건 이상·0건은 열지 않는다, 읽기 실패면 E-BIT-READ-FAILED', () => {
    expectAc('AC-035.1')
  })

  it('AC-035.2 진짜 입력 기록: Mark는 돌아오기 전에 달 파일에, SaveResults는 앞선 기록을 덮지 않는다', () => {
    expectAc('AC-035.2')
  })

  it('AC-035.3 쓰기 전 비교는 Core/Claim/MemoCompare로 판단한다', () => {
    expectAc('AC-035.3')
  })

  it('AC-035.4 쓰다 멈춘 사람을 뺀 묶음은 확인 창 없이 stopped와 unconfirmed', () => {
    expectAc('AC-035.4')
  })

  it('AC-035.5 직접 확인: 쓰다 멈춘 사람으로 보지 않고 SkippedByHand를 남긴다', () => {
    expectAc('AC-035.5')
  })

  it('AC-035.6 store.save와 .bak으로 되살리는 store.load는 잠금을 잡은 동안에만 쓴다', () => {
    expectAc('AC-035.6')
  })

  it('AC-035.7 명령 표 검사부터 조각까지 끝까지 돈다', () => {
    expectAc('AC-035.7')
  })

  it('AC-035.8 차례: 묶음 검사 → 잠금 → 등록·내원 수 → 기록 → 쓰다 멈춘 사람 → 빼기, 남는 사람도 풀 사람도 없으면 창 없이 finished, 풀 사람은 [확인] 뒤 열지 않고 푼다', () => {
    expectAc('AC-035.8')
  })

  it('AC-035.9 확인할 수 없는 기록: 검사는 고치지 않고 창 하나로 묻고, 확인은 바이트 해시로 input-acks.dat에 둔다', () => {
    expectAc('AC-035.9')
  })
})

describe('REQ-035 도우미 배선 (글자·빌드)', () => {
  it('AC-035.7 Program.cs는 표준 입력 닫힘 신호와 진짜 입력 기록·비교를 부품으로 넘겨 메시지 고리 전에 bit.input을 붙인다', () => {
    const program = code('Precheck.Helper', 'Program.cs')
    expect(program).toMatch(/InputCommands\.Register\(dispatcher, InputParts\.Create\(\w+, signal, HelperStore\.OpenJournal, new MemoMatcher\(\), log\.Write\)\);/)
    expect(program.indexOf('new HostSignal()')).toBeLessThan(program.indexOf('InputCommands.Register('))
    expect(program.indexOf('InputCommands.Register(')).toBeLessThan(program.indexOf('MessageLoop.Run('))
  })

  it('AC-035.2 도우미의 입력 기록은 도우미 저장 폴더·DPAPI 위의 WorkStoreJournal이다', () => {
    const store = code('Precheck.Helper', 'Commands', 'HelperStore.cs')
    expect(store).toMatch(/OpenJournal\(HospitalRegistration registration\)/)
    expect(store).toContain('new WorkStoreJournal(')
    expect(store).toContain('new DpapiProtector()')
    expect(store).toContain('HelperServices.DataDirectory()')
  })

  it('AC-035.3 Input 안에 비교를 다시 만들지 않는다: MemoMatcher는 MemoCompare.Matches를 부른다', () => {
    const matcher = code('Precheck.Core', 'Input', 'MemoMatcher.cs')
    expect(matcher).toContain('MemoCompare.Matches(')
    expect(matcher).not.toMatch(/Replace\(|string\.Equals/)
  })

  it('AC-035.1 Sql.cs의 새 상수는 다른 상수 끝(매개변수 표 앞)에 두고 허용 목록에 든다', () => {
    const sql = code('Precheck.Core', 'Bit', 'Sql.cs')
    const constant = sql.indexOf('public const string InputVisitCountSql')
    expect(constant).toBeGreaterThan(sql.indexOf('public const string ClaimDatesSql'))
    expect(constant).toBeLessThan(sql.indexOf('private static readonly SqlParam[] FocusRange'))
    expect(sql).toMatch(/\[InputVisitCountSql\] = /)
  })

  // TASK-35는 판을 올리지 않고 릴리스 때 같은 커밋에서 올리기로 했다(design.md 13절). 대시보드·통계·매출 쪽과 합친 릴리스가 0.3.0이었다.
  // 0.4.0 = 0.3.0 + 환자 탭 contact.targets(patients TASK-9). 0.3.0도 다른 화면은 그대로 쓰므로 막는 기준 MIN_HELPER는 0.3.0에 둔다
  // 0.5.0 = 0.4.0 + 통계 세 칸(stats.rows v3)·예약 문자 명단·장기 미방문 명단(stats-bit-sections·patients-bit-lists TASK-7). MIN은 그대로 0.3.0
  // 0.5.1 = 0.5.0 + 긴 기간 통계 읽기 속도(첫 내원 해시 잇기, helper-stats-speed TASK-2). MIN은 그대로 0.3.0
  // 0.6.0 = 0.5.1 + revenue.days 답에 날마다 처방별 금액 dayCodes(stats-revenue TASK-1). 새 명령 없음, MIN은 그대로 0.3.0
  // 0.7.0 = 0.6.0 + stats.rows v4(patientDays 다섯째 칸 90일초진)·revenue.days 확인 필요한 날의 roughTotal(first90 TASK-1). 새 명령 없음, MIN은 그대로 0.3.0
  // 0.9.1 = 0.9.0 + 수납일지 장부 미수에서 건강생활유지비(QCV) 뺌(sunap-health TASK-1). 새 명령 없음, MIN은 그대로 0.3.0
  // 0.10.0 = 0.9.1 + 예약 탭 비트 찾기·접수·비트 예약·수납일지 답 v:3(clinic-calendar TASK-2). 새 명령 없음, MIN은 그대로 0.3.0
  // 0.11.0 = 0.10.0 + stats.rows v5 접수 줄 신환 표시 칸(new-mark)·extra.pays 환자·날 금액 줄(stats-insights TASK-5). 새 명령 없음, MIN은 그대로 0.3.0
  // 0.12.0 = 0.11.0 + bit.input 묶음의 appends(뒤에 붙이기)·3,000바이트 한도(clinic-profile TASK-4). 새 명령 없음, MIN은 그대로 0.3.0
  // 0.13.0 = 0.12.0 + 환불·변경수납·예치금·연결 중복이 있는 날·달도 금액을 다 읽음(revenue.days·stats.rows 보고, bit-total TASK-9). 새 명령·새 칸 없음, MIN은 그대로 0.3.0
  // 0.13.1 = 0.13.0 + 다른 의원 비트에서도 처음 등록·요양기관번호 없어도 청구(precheck TASK-43). 새 명령·새 칸 없음, MIN은 그대로 0.3.0
  // 0.13.2 = 0.13.1 + 비트 설치 위치(드라이브·폴더 이름) 상관없이 찾기(precheck TASK-45). 새 명령·새 칸 없음, MIN은 그대로 0.3.0
  // 0.13.3 = 0.13.2 + 비트에 병원 범위가 여럿이어도 계정 범위·최근 내원으로 처음 등록(precheck TASK-46). 새 명령·새 칸 없음, MIN은 그대로 0.3.0
  // 0.13.4 = 0.13.3 + 매출 처방 이름·통계 사람 줄에서 찾는 칸을 RTRIM으로 감싸지 않아 빨라짐(precheck TASK-47). 새 명령·새 칸 없음, MIN은 그대로 0.3.0
  // 0.14.0 = 0.13.2 + 수납 구글 시트 명령 여덟(sheet.*)·지난 도착 calday 400일(google-link TASK-10). MIN은 그대로 0.3.0
  // 0.14.1 = 0.14.0 + TASK-46·47 + 병원이 여럿이면 등록 때 고르기 창(precheck TASK-48). 새 명령·새 칸 없음, MIN은 그대로 0.3.0
  // 0.15.0 = 0.14.1 + claim.month 진료의 칸·다시 등록 때 전 병원 저장 파일 보관(claim-learn TASK-2). 새 명령 없음, MIN은 그대로 0.3.0
  // 0.16.0 = 0.15.0 + 리비짓 명령 넷(revisit.*)·contact.targets kind lastvisit(revisit-sync TASK-8). MIN은 그대로 0.3.0
  // 0.16.1 = 0.16.0 + 리비짓 사람 줄 차트번호 앞 빈칸 고침(revisit-sync TASK-19). REVISIT_HELPER는 0.16.0 그대로
  // 0.17.0 = 0.16.1 + stats.rows v6 처방 양 줄 doses(room-rx TASK-1). 새 명령 없음, MIN은 그대로 0.3.0
  // 0.18.0 = 0.17.0 + stats.rows v7 성별·상병·비급여 줄 sexes·dx·nonPays(stats-board TASK-5). 새 명령 없음, MIN은 그대로 0.3.0, 새 최소 판 BOARD_HELPER 0.18.0
  // 0.18.1 = 0.18.0 + 정상수납 매출 셋 OPTION (HASH JOIN)(stats-board TASK-49). 새 명령 · 새 칸 없음, MIN · BOARD는 그대로
  // 0.19.0 = 0.18.2 + 창구 모드(확장 없이 바로 잇기)·스스로 새 판(helper-direct). 새 명령 없음, MIN · BOARD는 그대로, AUTO_HELPER = 0.19.0
  // 0.20.0 = 0.19.0 + stats.rows v8 머문 시간 줄 stays(new-stay). 새 명령 없음, MIN · BOARD · AUTO 그대로, STAY_HELPER = 이 판
  // 0.20.1 = 0.20.0 + 장기 미방문·마지막 내원 SQL 이음 힌트 · System.Text.Json 10.0.16(list-sql-speed). 새 명령 없음, 판 상수 그대로
  // 0.21.0 = 0.20.1 + contact.targets kind kakao·선택 칸 ask(카톡알림 시험판, kakao-alimtalk TASK-6). 새 명령 이름 없음, MIN은 그대로 0.3.0, 새 최소 판 KAKAO_HELPER = 이 판
  // 0.22.0 = 0.21.0 + ERP 마감 명령 closing.* 셋과 erp.open(erp-tab TASK-2 · TASK-9). 새 명령 넷, MIN은 그대로 0.3.0, 새 최소 판 ERP_HELPER = 이 판
  // 0.23.0 = 0.22.0 + 카톡 ask talks · talk와 카톡만 보내는 열쇠(kakao-alimtalk TASK-27). 새 명령 이름 없음, MIN은 그대로 0.3.0, 새 최소 판 TALK_HELPER
  // 0.24.0 = 0.23.0 + sam.latest(청구 파일 찾기 · 하나 읽기, sam-check TASK-9). 새 명령 이름 없음, MIN은 그대로 0.3.0, 새 최소 판 SAM_HELPER = 이 판
  // 0.26.0 = 0.24.0 + 카톡 ask patient(환자에게 알림톡 한 통, kakao-fu-send TASK-2). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 PATIENT_HELPER
  // 0.27.0 = 0.26.0 + contact.targets followup 답 끝에 내원마다 원장님 visitDoctors · doctors(fu-doctor TASK-1). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로
  // 0.28.0 = 0.27.0 + revenue.days 선택 칸 qty · dayCodes 다섯째 칸 총투여량(inv-bit-out TASK-2). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 QTY_HELPER
  // 0.30.0 = 0.28.0 + 청구메모 빨리 넣기(memo-input-speed) + bit.check 선택 칸 uploadKey와 때맞춰 켜는 조용한 올리기(quiet-upload). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 QUIET_HELPER = 이 판
  // 0.31.5 = 0.30.0 + 청구메모와 함께 특정내역 · 상병 넣기(dx-input, bit.input 선택 칸 notes · dx · extraOnly). 새 명령 이름 없음, MIN · 다른 최소 판은 그대로, 새 최소 판 EXTRA_HELPER = 0.31.2
  // 0.31.6 = 0.31.5 + 청구메모를 넣기 전에 내원내역 날짜를 저절로 맞추기(input-period). 명령 · 답의 칸과 다른 최소 판은 그대로
  // 0.31.7 = 0.31.6 + 번호가 짧은 환자의 줄을 셈해 바로 열기(memo-input-speed REQ-18307). 명령 · 답의 칸과 다른 최소 판은 그대로
  // 0.32.0 = 0.31.7(번호가 짧은 환자 바로 열기, memo-input-speed) + 폰으로 청구메모 넣기(phone-memo, 명령 phone.pair · phone.off · phone.links · bit.listPeriod, bit.input 선택 칸 remote). MIN · 다른 최소 판은 그대로, 새 최소 판 PHONE_HELPER = 이 판
  it('AC-11325.6·AC-11315.3·AC-005.16·AC-035.7·AC-3402.2·AC-4101.5·AC-4405.3·AC-5401.3·AC-5903.5·AC-6106.1·AC-6611.1·AC-6912.6·AC-8511.1·AC-9715.2·AC-9902.3·AC-10018.1·AC-10042.1·AC-11203.1 릴리스: 도우미 Version과 웹 LATEST_HELPER가 같은 판 0.34.0, BOARD_HELPER는 0.18.0(LATEST 이하), REVISIT_HELPER는 0.16.0이고 MIN_HELPER는 0.3.0이다', () => {
    const props = readFileSync(path.join(ROOT, 'helper', 'Directory.Build.props'), 'utf8')
    expect(props.match(/<Version>([^<]+)<\/Version>/)?.[1]).toBe('0.34.0')
    const versions = readFileSync(path.join(ROOT, 'src', 'lib', 'bridge', 'versions.ts'), 'utf8')
    expect(versions).toContain("MIN_HELPER = '0.3.0'")
    expect(versions).toContain("LATEST_HELPER = '0.34.0'")
    expect(versions).toContain("BOARD_HELPER = '0.18.0'")
    // 0.18.0을 내보낼 때 BOARD = LATEST였다. 0.18.1부터는 BOARD가 LATEST 이하인지만 본다(stats-board AC-10042.2)
    expect(compareVersions(BOARD_HELPER, LATEST_HELPER)).toBeLessThanOrEqual(0)
    expect(versions).toContain("REVISIT_HELPER = '0.16.0'")
    expect(versions).toContain("KAKAO_HELPER = '0.21.0'")
    expect(versions).toContain("ERP_HELPER = '0.22.0'")
    expect(versions).toContain("TALK_HELPER = '0.23.0'")
    expect(versions).toContain("SAM_HELPER = '0.24.0'")
    expect(versions).toContain("PATIENT_HELPER = '0.25.0'")
  })

  it('AC-035.7 배선까지 넣은 도우미가 x86 net48로 빌드된다(Program.cs·InputParts.cs는 이 빌드로만 컴파일된다)', () => {
    const build = buildDotnet(HELPER_CSPROJ, { timeoutMs: 560_000 })
    expect(build.code, tail(build.output)).toBe(0)
  }, 580_000)
})
