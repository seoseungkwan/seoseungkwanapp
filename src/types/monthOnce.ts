// 그 달 1회 신환(spec rx-month-once). 고른 처방 묶음·셈 요청·날 저장 줄의 합친 숫자뿐이다 — 환자 번호·날 목록은 없다

/** 고른 처방 묶음(처방 탭 › 처방 골라 보기). key = pickKeyOf(codes), codes = codeKey(대문자)·겹침 뺌·글자 차례 */
export type PickSet = { key: string; codes: string[] }
/** Worker 불러오기에 싣는 '그 달 1회 신환' 셈 요청. picks null = 고른 처방이 없거나 못 읽음(pickOnce를 만들지 않음) */
export type MonthOnceAsk = { picks: PickSet | null }
/** 원장님 몫 한 분(spec rx-once-doctor AC-2301.2·AC-2301.3). name = 원장님 이름 또는 '진료의 미지정'. newPatients ≥ 1 */
export type OnceDoctor = { name: string; newPatients: number; once: number }
/** 날 저장 줄의 고른 처방 합친 숫자(spec rx-month-once AC-4302.1) + 원장님 몫(rx-once-doctor AC-2302.1, 없으면 원장님 몫을 세기 전 줄) */
export type PickOnce = { key: string; newPatients: number; once: number; doctors?: OnceDoctor[] }
