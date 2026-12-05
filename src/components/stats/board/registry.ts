import type {
  BoardGroup,
  BoardItem,
  BoardTabId,
  BoardTemplate,
  ItemId,
  ItemSize,
  ItemSource,
  ItemStatus,
  PeriodKind,
  SummaryCell,
} from '@/types/statsBoard'

// 통계 카드 항목 목록 하나(spec stats-board REQ-10001). 통계 탭 · 보고 탭 · 받는 HTML이 모두 이 목록을 읽는다.
// 기준은 승인 시안 메모 docs/mockups/stats-board/notes.md '탭마다 카드 목록' · '카드 [?] 설명' · '화면에 나오는 글'이다
// (73 대기·머문 시간은 사용자 12-05 "대기시간빼자"로, 12 남은 미수금 잔액 · 68 비트 시행 치료사도 12-05 뺌 → 97개). [?] 글 셋(39 · 66 · 92)만 requirements.md '시안과 다르게 정한 것' 글이다.
// 차례 = 탭 → 묶음 → 표 차례. registry.test.ts가 notes.md를 읽어 줄마다 견준다

export const BOARD_TABS: readonly { id: BoardTabId; name: string }[] = [
  { id: 'summary', name: '요약' },
  { id: 'revenue', name: '매출' },
  { id: 'patients', name: '환자' },
  { id: 'retention', name: '재방문·이탈' },
  { id: 'rx', name: '진료·처방' },
  { id: 'people', name: '원장님·치료사' },
  { id: 'ops', name: '운영·예약' },
]
export const REPORT_TAB = { id: 'report', name: '보고' } as const

/** 자료 출처 네 가지의 notes.md 이름(표 차례) */
export const SOURCE_NAME: Readonly<Record<ItemSource, string>> = {
  saved: '저장본(지금 있음)',
  web: '웹이 계산해 저장본에 더함(웹+서버)',
  server: '서버 표 새로',
  helper: '도우미 새 판',
}

export const BOARD_GROUPS: readonly BoardGroup[] = [
  { id: 's1', tab: 'summary', name: '알림·목표' },
  { id: 's2', tab: 'summary', name: '추세·점검' },
  { id: 'r1', tab: 'revenue', name: '한눈에' },
  { id: 'r2', tab: 'revenue', name: '구성' },
  { id: 'r3', tab: 'revenue', name: '원인·효율' },
  { id: 'r4', tab: 'revenue', name: '비용·수금' },
  { id: 'p1', tab: 'patients', name: '신환 유입' },
  { id: 'p2', tab: 'patients', name: '환자층' },
  { id: 'p3', tab: 'patients', name: '보험·자보' },
  { id: 'p4', tab: 'patients', name: '단골' },
  { id: 't1', tab: 'retention', name: '재방문' },
  { id: 't2', tab: 'retention', name: '치료 완주' },
  { id: 't3', tab: 'retention', name: '이탈·흐름' },
  { id: 't4', tab: 'retention', name: '약속 지킴' },
  { id: 'x0', tab: 'rx', name: '처방별' },
  { id: 'x1', tab: 'rx', name: '구성' },
  { id: 'x2', tab: 'rx', name: '골라 보기' },
  { id: 'x3', tab: 'rx', name: '조합·흐름' },
  { id: 'x4', tab: 'rx', name: '진단·부위' },
  { id: 'd1', tab: 'people', name: '원장님 · 환자·매출' },
  { id: 'd2', tab: 'people', name: '원장님 · 진료' },
  { id: 'd3', tab: 'people', name: '치료사' },
  { id: 'o1', tab: 'ops', name: '진료 시간' },
  { id: 'o2', tab: 'ops', name: '예약' },
]

const TAB_OF_GROUP = new Map(BOARD_GROUPS.map((group) => [group.id, group.tab]))

/**
 * 항목 한 줄. flags 글자: r 처방별 ○ · d 원장님별 ○ · b 비트 표시 · l 줄면 좋은 카드.
 * period: view = 보는 기간(회색 꼬리표), 나머지 = 기간이 정해진 카드(노란 꼬리표)
 */
function item(
  group: string,
  id: ItemId,
  cat: string,
  title: string,
  size: ItemSize,
  status: ItemStatus,
  source: ItemSource,
  flags: string,
  period: PeriodKind,
  how: string,
): BoardItem {
  const tab = TAB_OF_GROUP.get(group)
  if (tab === undefined) throw new Error(`없는 묶음: ${group}`)
  return {
    id,
    cat,
    tab,
    group,
    title,
    size,
    status,
    source,
    rx: flags.includes('r'),
    doc: flags.includes('d'),
    bit: flags.includes('b'),
    period,
    how,
    lowerIsBetter: flags.includes('l'),
  }
}

export const BOARD_ITEMS: readonly BoardItem[] = [
  // ── 요약 (9) ──
  item('s1', 'c72', '72', '평소와 다른 것', 'L', 'a', 'saved', '', 'week', '이번 주(12/1–12/4)를 지난 4주의 같은 요일 평균과 견줘요. 20% 넘게 달라진 것만 보여요.'),
  item('s1', 'c85', '85', '목표·월말 예상', 'M', 'a', 'saved', '', 'goalMonth', '목표는 설정에서 달마다 적어요. 월말 예상은 지난 8주 같은 요일 평균에 남은 진료일(공휴일·휴진 빼고)을 곱해 더해요. 7일이 지나야 보여요. 지난 달을 고르면 그 달 목표를 얼마나 채웠는지 보여요.'),
  item('s1', 'c91', '91', '묶음·주 단위 목표', 'M', 'c', 'server', '', 'week', '설정에서 묶음마다 주 목표를 적으면 이번 주(월–토) 채운 만큼 보여요.'),
  item('s2', 'c89', '89', '올해 누적 매출', 'S', 'b저장', 'saved', 'rd', 'year', '1/1부터 어제까지 매출을 작년 같은 날짜까지와 견줘요.'),
  item('s2', 'c90', '90', '다음 달 예상 내원', 'S', 'b저장', 'saved', 'rd', 'nextMonth', '지난 3년 1월의 흐름과 최근 석 달 추세로 셈해요. 범위는 지난 예상이 틀린 만큼이에요.'),
  item('s2', 'c101', '101', '자료 점검', 'S', 'b저장', 'saved', '', 'view', '진료한 날마다 내원·매출 숫자가 다 저장됐는지 봐요. 노란 점은 확인할 날이에요.'),
  item('s2', 'c87', '87', '달라진 것', 'M', 'a', 'saved', 'd', 'view', '보는 기간을 비교 기간과 견줘 가장 크게 달라진 숫자 5개를 모아요. 최근 30일 기본 화면에서는 모두 10% 넘게 달라진 것들이에요.'),
  item('s2', 'c88', '88', '내원 흐름 12달', 'M', 'a', 'saved', 'rd', 'm12', '달마다 접수 건수예요(한 사람이 두 번 오면 2건). 이번 달은 아직 집계 중이라 빗금으로 보여요.'),
  item('s2', 'c92', '92', '비슷한 병원 평균과 견주기', 'L', 'c', 'server', '', 'view', '이 웹앱을 쓰는 정형외과 {n}곳의 가운데값이에요. 다른 병원 이름은 보이지 않아요.'),

  // ── 매출 (17) ──
  item('r1', 'c1', '1', '총매출·하루 평균', 'S', 'a', 'saved', 'rd', 'view', '비트 수납 금액(공단부담 포함 총진료비)을 더해요. 하루 평균은 진료한 날로 나눠요.'),
  item('r1', 'c5', '5', '건당 진료비', 'S', 'a', 'saved', 'rd', 'view', '총매출을 내원 건수로 나눠요.'),
  item('r1', 'c15', '15', '진료 1시간당 매출', 'S', 'b저장', 'saved', 'd', 'view', '총매출을 병원 정보에 적은 진료시간(점심 빼고)으로 나눠요.'),
  item('r1', 'c2', '2', '매출 추이', 'L', 'a', 'saved', 'rd', 'view', '진료한 날마다 매출이에요. 일요일·휴진일은 빼요.'),
  item('r2', 'c3', '3', '급여·비급여·기타', 'M', 'a', 'saved', 'd', 'view', '공단부담·본인부담(급여), 비급여, 기타로 나눠요.'),
  item('r2', 'c4', '4', '치료별 매출', 'M', 'a', 'saved', 'rd', 'view', '처방 묶음마다 처방 금액을 더해요. 한 내원에 여러 묶음이 있으면 각 묶음에 나눠 더해요.'),
  item('r2', 'c9', '9', '처방 단가 추이', 'M', 'b저장', 'saved', 'r', 'm12', '처방 코드마다 1건 평균 금액이에요. 값을 올리거나 할인한 효과가 보여요.'),
  item('r2', 'c14', '14', '1회 진료비 구간', 'M', 'b비트', 'web', 'db', 'view', '내원 한 번에 낸 진료비로 건수를 나눠요.'),
  item('r3', 'c7', '7', '매출 증감 원인 나누기', 'M', 'b저장', 'saved', 'd', 'view', '앞 기간에서 이번 기간까지 달라진 매출을 환자 수 · 건당 진료비 · 치료 구성 세 가지로 나눠요.'),
  item('r3', 'c8', '8', '요일별 매출·건당', 'M', 'b저장', 'saved', 'rd', 'view', '요일마다 매출을 더해요. 건당 진료비는 그 요일 매출 ÷ 내원이에요.'),
  item('r3', 'c74', '74', '시간대별 매출', 'M', 'b비트', 'web', 'rdb', 'view', '접수 시각으로 시간대를 나눠 매출을 더해요.'),
  item('r3', 'c13', '13', '매출 쏠림', 'M', 'b비트', 'web', 'b', 'view', '환자를 낸 진료비 순으로 줄 세워 위에서부터 몫을 더해요.'),
  item('r4', 'c10', '10', '결제 수단 비율', 'S', 'b저장', 'saved', 'd', 'view', '수납한 돈을 카드·계좌·현금으로 나눠요.'),
  item('r4', 'c11', '11', '미수금 받은 돈', 'S', 'b저장', 'saved', '', 'view', '보는 기간에 받은 지난 미수금이에요.'),
  item('r4', 'c17', '17', '매출 대비 인건비율', 'S', 'b저장', 'saved', 'l', 'view', '직원 탭 급여 합 ÷ 총매출이에요.'),
  item('r4', 'c16', '16', '치료별 재료 원가율', 'L', 'b저장', 'saved', 'rl', 'view', '재고 탭에 적은 단가 × 쓴 양을 그 묶음 매출로 나눠요. 단가를 적은 묶음만 보여요.'),

  // ── 환자 (15) ──
  item('p1', 'c18', '18', '신환 수', 'S', 'a', 'saved', 'rd', 'view', '비트 신환 표시가 있는 첫 내원을 세요(사람 수).'),
  item('p1', 'c20', '20', '90일초진', 'S', 'a', 'saved', 'rd', 'view', '90일 넘게 안 오다가 다시 온 환자예요(사람 수).'),
  item('p1', 'c6', '6', '신환 1명당 매출', 'S', 'a', 'saved', 'rd', 'view', '보는 기간 신환이 다음 달 말까지 낸 진료비를 신환 수로 나눠요.'),
  item('p1', 'c23', '23', '신환 예약률', 'S', 'a', 'saved', 'd', 'view', '신환 가운데 다음 예약을 잡고 간 몫이에요. 수납일지를 마감한 날만 세요.'),
  item('p1', 'c25', '25', '신환 요일·시간대', 'M', 'b비트', 'web', 'rdb', 'view', '신환 첫 접수 시각을 요일 × 시로 나눠 세요(사람 수).'),
  item('p1', 'c27', '27', '광고비 대비 신환', 'M', 'c', 'server', '', 'm6', '설정에 달마다 적은 광고비 ÷ 그 달 신환이에요.'),
  item('p1', 'c19', '19', '일별 내원 구성', 'L', 'a', 'saved', 'rd', 'view', '진료한 날마다 신환 · 90일초진 · 재진 내원 건수예요.'),
  item('p1', 'c22', '22', '처방별 신환·재진', 'L', 'a', 'saved', 'rdb', 'view', '그 묶음을 받은 신환(사람 수)과 재진(내원 건수, 90일초진 포함)을 세요.'),
  item('p2', 'c21', '21+78', '연령·보험·동네', 'L', 'a', 'saved', 'rdb', 'view', '보는 기간에 온 환자(사람 수)를 연령대 · 보험 · 동네로 나눠요. 5명 넘는 묶음만 보여요.'),
  item('p2', 'c79', '79', '성별', 'M', 'c', 'helper', 'rd', 'view', '보는 기간에 온 환자(사람 수)를 성별로 나눠요.'),
  item('p2', 'c80', '80', '연령·동네별 재방문율·1명당 매출', 'M', 'b비트', 'web', 'db', 'view', '묶음마다 30일 재방문율과 1명당 매출을 견줘요. 5명 넘는 묶음만 보여요.'),
  item('p2', 'c83', '83', '연령대별 많이 받는 치료', 'M', 'b비트', 'web', 'db', 'view', '연령대마다 내원 가운데 그 묶음을 받은 몫이에요.'),
  item('p3', 'c81', '81', '보험 종류별 매출·건당', 'M', 'b비트', 'web', 'db', 'view', '접수 보험 종류로 내원과 매출을 나눠요.'),
  item('p3', 'c82', '82', '자보 따로 보기', 'M', 'b비트', 'web', 'db', 'view', '자동차보험 환자만 모아 봐요.'),
  item('p4', 'c84', '84', '단골 등급', 'L', 'b비트', 'web', 'db', 'm12', '최근 12달 내원 횟수로 환자를 나눠 사람 몫과 매출 몫을 견줘요.'),

  // ── 재방문·이탈 (14) ──
  item('t1', 'c28', '28', '신환 재방문율 7·14·30일', 'M', 'a', 'saved', 'rd', 'view', '30일이 지난 같은 신환 무리로 7·14·30일 안에 다시 온 몫을 세요. 그래서 30일이 늘 14일보다 커요.'),
  item('t1', 'c29', '29', '첫 재방문까지 날수', 'M', 'a', 'saved', 'rd', 'view', '다시 온 신환이 첫 내원 뒤 며칠 만에 왔는지 나눠요.'),
  item('t1', 'c41', '41', '회차 사이 간격', 'L', 'b비트', 'web', 'rdb', 'view', '같은 묶음을 다시 받기까지 걸린 날수의 가운데값이에요.'),
  item('t1', 'c30', '30', '같은 처방 재방문', 'L', 'a', 'web', 'rdb', 'view', '그 묶음을 받은 신환이 7·14·30일 안에 같은 묶음을 다시 받은 몫이에요.'),
  item('t2', 'c31', '31+26', '몇 번까지 받나', 'M', 'a', 'saved', 'rdb', 'view', '신환이 첫 내원부터 몇 번째 내원까지 왔는지 남은 몫이에요.'),
  item('t2', 'c32', '32', '1회 신환', 'M', 'a', 'saved', 'rdl', 'm12', '첫 내원 뒤 다음 달 말까지 다시 오지 않은 신환의 몫이에요.'),
  item('t3', 'c33', '33', '신환 따라가기', 'M', 'a', 'saved', 'rd', 'lastMonthNew', '지난달 신환을 다음 달 말까지 따라가 봐요.'),
  item('t3', 'c34', '34', '신환 행방', 'M', 'a', 'saved', 'r', 'view', '신환이 다음에 누구에게 왔는지 나눠요.'),
  item('t3', 'c35', '35', '다니는 환자 수 추이', 'M', 'b비트', 'web', 'b', 'm12', '달마다 최근 90일 안에 한 번이라도 온 환자 수예요.'),
  item('t3', 'c38', '38', '끊긴 환자의 마지막 치료', 'M', 'b비트', 'web', 'db', 'view', '90일 넘게 안 온 환자가 마지막에 받은 치료를 나눠요.'),
  item('t3', 'c36', '36', '환자 흐름표', 'L', 'b비트', 'web', 'b', 'm12', '달마다 새로 온 · 돌아온 · 계속 다니는 · 끊긴(90일 넘게 안 온) 환자 수예요.'),
  item('t3', 'c37', '37', '신환 달별 남은 비율표', 'L', 'b비트', 'web', 'b', 'view', '첫 내원 달마다 신환이 1·2·3·6달 뒤에도 온 몫이에요. 아직 오지 않은 달은 점으로 둬요.'),
  item('t4', 'c39', '39', 'F/U 약속 지킴률', 'M', 'b비트', 'web', 'db', 'view', '예약 탭에 잡힌 예약 날 ±3일 안에 그 환자가 온 몫이에요.'),
  item('t4', 'c40', '40', '안 온 예약 뒤 다시 옴', 'M', 'b', 'web', '', 'view', '예약에 안 온 환자가 그 뒤에 다시 온 몫이에요.'),

  // ── 진료·처방 (9) ──
  item('x0', 'cRX', '새', '처방별 한눈에', 'L', 'b', 'web', 'rdb', 'view', '묶음과 코드마다 환자·내원·매출과 재방문율·1회 비율을 한 표에 모았어요. 재방문율·1회 비율은 비트 PC가 계산해 저장본에 넣어요.'),
  item('x1', 'c42', '42', '묶음별 추세', 'L', 'a', 'saved', 'rd', 'view', '묶음마다 신환(사람)과 재진(건)을 세고, 환자 가운데 그 묶음을 받은 몫을 견줘요.'),
  item('x1', 'c45', '45', '치료 건수', 'M', 'a', 'saved', 'rd', 'view', '묶음마다 처방 건수를 세요.'),
  item('x1', 'c46', '46', '진료만 온 비율', 'M', 'b비트', 'web', 'dbl', 'm12', '치료 없이 진찰·약만 받은 내원의 몫이에요. 낮을수록 치료를 많이 받은 거예요.'),
  item('x2', 'c43', '43', '처방 골라 보기', 'L', 'a', 'web', 'rdb', 'view', '보고 싶은 처방 코드를 골라 건수·신환·재진을 견줘요. 고른 코드는 다음에도 남아요.'),
  item('x3', 'c44', '44', '함께 받은 치료', 'M', 'a', 'web', 'rdb', 'view', '줄의 치료를 받은 날 칸의 치료도 함께 받은 몫이에요.'),
  item('x3', 'c47', '47', '치료 넘어감 흐름', 'M', 'b비트', 'web', 'rdb', 'view', '신환이 첫 치료 뒤 다음 내원에 다른 묶음으로 바꾼 몫이에요.'),
  item('x4', 'c48', '48', '상병·부위별 환자·매출', 'M', 'c', 'helper', 'd', 'view', '주 상병 코드를 부위로 묶어 환자(사람)와 매출을 세요.'),
  item('x4', 'c49', '49', '진단 × 치료 짝', 'M', 'c', 'helper', 'd', 'view', '부위마다 내원 가운데 그 묶음을 받은 몫이에요.'),

  // ── 원장님·치료사 (23) ──
  item('d1', 'c24', '24', '신환 원장님 나눔', 'S', 'a', 'saved', 'r', 'view', '신환 첫 내원의 접수 원장님으로 나눠요.'),
  item('d1', 'c56', '56', '진료일 하루당 진료비', 'S', 'a', 'saved', '', 'view', '원장님 매출 ÷ 그 원장님이 진료한 날수예요.'),
  item('d1', 'c58', '58', '오래 다니는 환자', 'S', 'b비트', 'web', 'b', 'view', '6달 넘게 꾸준히 다니는 환자를 담당 원장님으로 나눠요.'),
  item('d1', 'c59', '59', '원장님별 비급여 몫', 'S', 'c', 'helper', '', 'view', '원장님 매출 가운데 비급여 몫이에요.'),
  item('d1', 'c50', '50', '원장님별 환자·매출', 'L', 'a', 'saved', 'rb', 'view', '내원과 매출 모두 접수 원장님으로 나눠요(수납 원장님과 다르면 접수 원장님을 따라요). 두 원장님께 모두 온 환자는 한 번만 세요.'),
  item('d1', 'c51', '51', '원장님별 예약·전환', 'L', 'a', 'saved', '', 'view', '수납일지 마감한 날의 예약 표시로 세요.'),
  item('d1', 'c52', '52', '원장님별 1회 신환', 'M', 'a', 'saved', 'rl', 'm6', '달마다 원장님 신환 가운데 다시 오지 않은 몫이에요.'),
  item('d1', 'c60', '60', '원장님별 목표', 'M', 'c', 'server', '', 'goalMonth', '설정에서 원장님마다 달 목표를 적으면 채운 만큼 보여요.'),
  item('d2', 'c53a', '53', '원장님별 F/U 적은 몫', 'M', 'a', 'saved', '', 'm6', '원장님 내원 가운데 차트에 F/U 날을 적은 몫이에요.'),
  item('d2', 'c53b', '53', '원장님별 신환 재방문', 'M', 'a', 'saved', 'r', 'view', '원장님 신환이 7·14·30일 안에 다시 온 몫이에요(같은 신환 무리).'),
  item('d2', 'c53c', '53', '원장님별 처방 비교', 'L', 'a', 'saved', 'r', 'view', '원장님 내원 가운데 그 묶음을 처방한 몫이에요.'),
  item('d2', 'c53d', '53', '원장님별 총투여량', 'M', 'a', 'saved', '', 'view', '보는 기간에 처방한 주사 약 양을 원장님마다 더해요.'),
  item('d2', 'c55', '55', '여러 묶음 치료율', 'M', 'a', 'saved', '', 'view', '내원 한 번에 받은 묶음 수로 나눠요.'),
  item('d2', 'c54', '54', '주차별 치료율', 'L', 'a', 'saved', '', 'w5', '주마다 원장님 내원 가운데 주사·도수를 받은 몫이에요. 이번 주는 집계 중이에요.'),
  item('d2', 'c57', '57', '원장님별 시간대 부하', 'L', 'b비트', 'web', 'rb', 'view', '원장님마다 시간대별 하루 평균 접수예요.'),
  item('d3', 'c62', '62', '다시 예약 (14일 안)', 'S', 'a', 'saved', '', 'view', '시행자마다 치료 뒤 14일 안에 다음 예약을 잡은 몫이에요.'),
  item('d3', 'c67', '67', '물리치료사 1시간당 건수', 'S', 'b저장', 'saved', '', 'view', '물리치료 건수 ÷ 근무표의 물리치료사 근무 시간이에요.'),
  item('d3', 'c65', '65', '시행자별 담당 매출', 'S', 'b', 'web', '', 'view', '시행자가 맡은 예약 환자의 그날 진료비를 더해요.'),
  item('d3', 'c61', '61', '시행자별 예약·취소·변경·안 옴', 'L', 'a', 'saved', '', 'view', '예약 탭의 시행자로 나눠요.'),
  item('d3', 'c63', '63', '시행자별 12달 예약 수', 'M', 'a', 'saved', '', 'm12', '달마다 시행자 예약 건수예요.'),
  item('d3', 'c64', '64', '빈자리', 'M', 'a', 'saved', '', 'view', '예약 칸이 찬 정도예요. 진할수록 꽉 찼어요.'),
  item('d3', 'c66', '66', '인센티브 실적 자동 채우기', 'L', 'b', 'web', '', 'view', '시행자별 도수·충격파 건수와 담당 매출을 모아요. […] → 표 복사로 직원 탭 급여 계산에 붙여 넣어요.'),

  // ── 운영·예약 (12) ──
  item('o1', 'c70', '70', '시간대별 접수', 'L', 'a', 'saved', 'rdb', 'view', '요일 × 시로 하루 평균 접수 건수예요.'),
  item('o1', 'c69', '69', '요일별 내원', 'M', 'a', 'saved', 'rd', 'view', '요일마다 하루 평균 접수 건수예요.'),
  item('o1', 'c75', '75', '진료시간 밖 접수', 'M', 'b비트', 'web', 'db', 'view', '병원 정보에 적은 진료시간 기준으로 문 열기 전 · 점심시간 · 닫기 30분 전에 들어온 접수예요.'),
  item('o1', 'c76', '76', '직원 1명당 환자', 'M', 'b저장', 'saved', '', 'view', '시간대별 접수 ÷ 근무표의 그 시간 근무 인원이에요.'),
  item('o1', 'c77', '77', '계절 겹쳐 보기', 'M', 'b저장', 'saved', 'rd', 'y3', '해마다 같은 달 내원을 겹쳐 봐요. 올해 12월은 집계 중이라 빼요.'),
  item('o1', 'c71', '71', '휴일 앞뒤', 'M', 'a', 'saved', '', 'm12', '평소 날과 연휴 전날 · 다음 날의 하루 내원을 견줘요.'),
  item('o2', 'c95', '95', '비트 예약 안 옴률', 'S', 'a', 'saved', 'l', 'view', '비트 예약 가운데 그날 오지 않은 몫이에요.'),
  item('o2', 'c97', '97', '예약 vs 그냥 온 환자', 'S', 'b', 'web', '', 'view', '그날 내원 가운데 예약하고 온 몫이에요.'),
  item('o2', 'c98', '98', '안 옴·취소로 놓친 매출', 'S', 'b', 'saved', 'l', 'view', '안 온 예약 건수 × 그 종류 평균 진료비예요.'),
  item('o2', 'c93', '93', '12달 예약·취소·안 옴', 'L', 'a', 'saved', '', 'm12', '예약 탭의 달마다 예약 건수예요. 아래 줄은 마지막 다 찬 달의 비율이에요.'),
  item('o2', 'c94', '94', '종류별 예약', 'M', 'a', 'saved', '', 'view', '예약 종류마다 예약 건수와 안 옴률이에요.'),
  item('o2', 'c96', '96', '예약 미리 잡는 날수', 'M', 'b저장', 'saved', '', 'view', '예약을 만든 날과 예약한 날 사이 날수예요.'),
]

const ITEM_BY_ID = new Map(BOARD_ITEMS.map((one) => [one.id, one]))

export function itemById(id: ItemId): BoardItem | undefined {
  return ITEM_BY_ID.get(id)
}

/** 그 탭 항목(목록 차례 = 묶음 → 표 차례) */
export function itemsOf(tab: BoardTabId): BoardItem[] {
  return BOARD_ITEMS.filter((one) => one.tab === tab)
}

/** 그 탭 묶음(차례대로) */
export function groupsOf(tab: BoardTabId): BoardGroup[] {
  return BOARD_GROUPS.filter((group) => group.tab === tab)
}

// ── 보고 틀 6개(notes.md '보고 틀 6개'). 주간 회의만 기본 이번 달 ──
export const BOARD_TEMPLATES: readonly BoardTemplate[] = [
  { id: 'monthly', name: '월말 원장님 보고', per: 'last', items: ['c1', 'c2', 'c5', 'c3', 'c4', 'c7', 'c18', 'c19', 'c28', 'c35', 'c31', 'c50', 'c85', 'c87', 'c93'] },
  { id: 'weekly', name: '주간 회의', per: 'this', items: ['c72', 'c18', 'c69', 'c70', 'c61', 'c64', 'c98', 'c85', 'c95'] },
  { id: 'marketing', name: '마케팅 점검', per: 'last', items: ['c18', 'c25', 'c21', 'c79', 'c27', 'c6', 'c28', 'c37', 'c22', 'c23', 'c84'] },
  { id: 'sentence', name: '보고 문장', per: 'last', items: ['c18', 'c1', 'c45', 'c87', 'c28', 'c42'] },
  { id: 'monthreport', name: '월간 보고서', per: 'last', items: ['c88', 'c1', 'c2', 'c18', 'c19', 'c28', 'c42', 'c50', 'c87', 'c3'] },
  { id: 'injweek', name: '주차별 치료 현황', per: 'last', items: ['c54', 'c55', 'c56', 'c33', 'c34', 'c52'] },
]

// ── 탭마다 위 4칸(notes.md '탭마다 위 4칸') ──
// pick = 'num'이면 그 카드 모델 num, 아니면 그 카드가 내놓는 칸 이름(stat4 칸 label 등).
// 이름의 {doc1}·{doc2} = 원장님 차례 이름, {grp1}~{grp3} = 처방 묶음 차례 이름, {month} = 마지막 다 찬 달('11월') — cellName이 채운다
export const SUMMARY_CELLS: Readonly<Record<BoardTabId, readonly SummaryCell[]>> = {
  summary: [
    { name: '내원', item: 'c19', pick: 'num' },
    { name: '신환', item: 'c18', pick: 'num' },
    { name: '총매출', item: 'c1', pick: 'num' },
    { name: '건당 진료비', item: 'c5', pick: 'num' },
  ],
  revenue: [
    { name: '총매출', item: 'c1', pick: 'num' },
    { name: '하루 평균', item: 'c1', pick: '하루 평균' },
    { name: '건당 진료비', item: 'c5', pick: 'num' },
    { name: '비급여 몫', item: 'c3', pick: '비급여' },
  ],
  patients: [
    { name: '신환', item: 'c18', pick: 'num' },
    { name: '환자', item: 'c21', pick: 'num' },
    { name: '내원', item: 'c19', pick: 'num' },
    { name: '90일초진', item: 'c20', pick: 'num' },
  ],
  retention: [
    { name: '30일 재방문율', item: 'c28', pick: '30일' },
    { name: '다니는 환자', item: 'c35', pick: 'num' },
    { name: '끊긴 환자 ({month})', item: 'c36', pick: '끊긴' },
    { name: '1회 신환', item: 'c32', pick: 'num' },
  ],
  rx: [
    { name: '치료 받은 내원', item: 'c46', pick: '치료 받은 내원' },
    { name: '{grp1}', item: 'c45', pick: 'grp1' },
    { name: '{grp2}', item: 'c45', pick: 'grp2' },
    { name: '{grp3}', item: 'c45', pick: 'grp3' },
  ],
  people: [
    { name: '{doc1} 매출', item: 'c50', pick: 'doc1' },
    { name: '{doc2} 매출', item: 'c50', pick: 'doc2' },
    { name: '치료사 예약', item: 'c61', pick: 'num' },
    { name: '다시 예약 (14일)', item: 'c62', pick: 'num' },
  ],
  ops: [
    { name: '하루 평균 내원', item: 'c69', pick: 'num' },
    { name: '예약 안 옴률', item: 'c95', pick: 'num' },
    { name: '놓친 매출', item: 'c98', pick: 'num' },
    { name: '예약하고 온 몫', item: 'c97', pick: 'num' },
  ],
}

/** 위 칸 이름을 그 병원 값으로 채운다. 없는 차례는 '원장님 2' · '묶음 3'처럼 차례 이름이다 */
export function cellName(
  cell: SummaryCell,
  names: { doctors: readonly string[]; groups: readonly string[]; month: string },
): string {
  return cell.name
    .replace(/\{doc(\d)\}/g, (_all, n: string) => names.doctors[Number(n) - 1] ?? `원장님 ${n}`)
    .replace(/\{grp(\d)\}/g, (_all, n: string) => names.groups[Number(n) - 1] ?? `묶음 ${n}`)
    .replace('{month}', names.month)
}
