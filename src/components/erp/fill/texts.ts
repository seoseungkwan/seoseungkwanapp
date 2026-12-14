import type { HelperGate } from '@/types/erp'

// [ERP에 채우기] 창의 글(specs/erp-tab REQ-11414). 확인 · 연 뒤 · 도우미 없음은 승인 시안 fill-web 글자 그대로,
// 나머지 관문 글은 design.md 7절 표와 10절 7번('도우미 없음' 창의 첫 두 줄만 바뀜), 명령 오류 글은 lib/errors.ts다

export const FILL_TITLE = 'ERP에 채우기'

export const OPENED = {
  title: 'ERP 창을 열었어요',
  text: '새로 열린 ERP 창에서 이어 가 주세요. 로그인 화면이 보이면 로그인하면 돼요.',
  tail: '창이 안 보이면 화면 아래 작업 표시줄에서 새로 열린 창을 눌러 주세요.',
}

/** 체험판(specs/demo AC-14005.3): 창을 열지 않으니 열었다고 하지 않는다 */
export const OPENED_DEMO: typeof OPENED = {
  title: '체험판이라 ERP 창은 열리지 않아요',
  text: '실제로는 이 PC 도우미가 ERP 창을 따로 열어 날마다 칸을 채우고 저장까지 해요.',
  tail: '체험판에서는 숫자 칸을 눌러 복사하거나 엑셀로 받아 볼 수 있어요.',
}

/** 채울 수 없는 목록(AC-11414.4). 목록 화면이 먼저 막지만 이 창도 ERP를 열지 않는다 */
export const STOPPED = {
  long: '한 번에 366일까지 채울 수 있어요. 기간을 나눠 주세요.',
  none: '채울 날이 없어요. 진료 0건인 날과 넣을 숫자가 없는 날은 채우지 않아요.',
}

/** 도우미를 찾는 동안 */
export const LOOKING: Readonly<Record<'wait' | 'ask', string>> = {
  wait: '도우미를 찾는 중이에요.',
  ask: '크롬이 물으면 [허용]을 눌러 주세요.',
}

/** 도우미를 쓸 수 없을 때 첫 두 줄. setup = [도우미 받기](비트 PC 연결 화면)를 두나 */
export const NO_HELPER: Readonly<Record<Exclude<HelperGate, 'ready' | 'error' | 'wait' | 'ask'>, { title: string; text: string; setup: boolean }>> = {
  missing: {
    title: '이 PC에 도우미가 있어야 채울 수 있어요',
    text: 'ERP 칸은 이 PC에 깔린 도우미가 채워요. 도우미 하나면 되고, 크롬 확장은 필요 없어요.',
    setup: true,
  },
  old: {
    title: '도우미를 새 판으로 바꿔 주세요',
    text: '새 도우미가 ERP 칸을 채워요. 비트 PC 연결 화면에서 바꿀 수 있어요.',
    setup: true,
  },
  blocked: {
    title: '크롬이 이 PC 도우미와 잇는 것을 막고 있어요',
    text: '주소 칸 왼쪽 단추에서 허용으로 바꿔 주세요.',
    setup: true,
  },
  busy: {
    title: '다른 창이 도우미를 쓰는 중이에요',
    text: '그 창을 닫고 [다시 확인]을 눌러 주세요.',
    setup: false,
  },
}
export const STILL_COPY = '도우미가 없어도 숫자 칸을 눌러 복사하거나 엑셀로 받을 수 있어요.'
