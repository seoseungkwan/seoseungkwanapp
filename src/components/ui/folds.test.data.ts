// PC 모양만 두던 화면(입지 분석 · 주소록 · 직원 · 자료실 …)의 시험이 같이 쓴다(spec phone-text AC-21704.9)

const FOLD = /not-print:max-(?:md|lg):[^\s'"`]+/g

/** 글자가 눌리지 않게 접는 규칙(not-print:max-md: · not-print:max-lg:)만 뺀 글. 그 밖의 화면 폭 앞말은 남아서 그대로 걸린다 */
export const withoutFolds = (text: string) => text.replace(FOLD, '')
