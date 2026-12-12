import { errorInfo, isErrorCode } from '@/lib/errors'
import type { BitCatalogList } from './useBitCatalog'
import type { FindSource } from './CodeLine'

// 코드 설정 화면의 안내 글(specs/erp-tab AC-11413.1·2). 띠 · 머리 · 저장 줄 글은 승인 시안 그대로이고,
// 도우미가 없을 때 · 목록을 못 받았을 때 · 엑셀이 없을 때 글은 시안에 없어 AC-11413.1의 뜻으로 적었다

export const UNKNOWN_COMMAND = 'E-HELPER-UNKNOWN-COMMAND'

export const FIRST_TIME = {
  title: '처음 한 번 코드를 골라 주세요',
  text: '처방 코드는 병원마다 달라서 처음에는 비어 있어요. 고르지 않으면 치료별 줄이 비어 나와요.',
}
export const OLD_HELPER = {
  title: '도우미를 업데이트하면 보여요',
  text: '새 도우미가 비트에서 ERP 마감 숫자를 세어 와요. 비트 PC 연결 화면에서 업데이트할 수 있어요.',
}
export const leadText = (emr: 'bit' | 'uisarang') =>
  `ERP 줄마다 셀 ${emr === 'bit' ? '비트' : '의사랑'} 처방 코드를 고르세요. 여러 개를 고를 수 있어요. 코드를 고르지 않은 줄은 목록에서 비워 두고 까닭을 붙여요.`
export const SAVE = {
  dirty: '저장하지 않은 바뀜이 있어요.',
  line: '고른 코드는 병원 설정으로 저장돼요. 어느 PC에서 열어도 같아요.',
  stopped: '저장하지 않았어요.',
  done: '저장했어요',
  doneNote: '어느 PC에서 열어도 이 코드로 세요',
}

const count = (n: number) => n.toLocaleString('ko-KR')
export const visitsTail = (visits: number) => `지난 1년 ${count(visits)}회`
export const qtyTail = (qty: number) => `총투여량 ${count(qty)}`
export const amountTail = (amount: number) => `총액 ${count(amount)}원`

const FINDING = '도우미를 찾는 중이에요.'
const ASKING = '크롬이 물으면 [허용]을 눌러 주세요.'
const LOADING = '코드 목록을 받는 중이에요(30초쯤).'

/** 오류 번호 하나를 한 줄로. 도우미가 모르는 명령이면 옛 판이라는 글이다(design.md 7절) */
export function errorLine(code: string): string {
  if (code === UNKNOWN_COMMAND) return `${OLD_HELPER.title} · ${OLD_HELPER.text}`
  if (!isErrorCode(code)) return `오류 번호 ${code}`
  const { what, fix } = errorInfo(code)
  return `${what} · ${fix} · 오류 번호 ${code}`
}

/** 머리 아래 '어디에서 찾나' 한 줄(비트) */
export function bitSourceLine(list: BitCatalogList): string {
  switch (list.phase) {
    case 'finding':
      return list.asking ? ASKING : FINDING
    case 'loading':
      return LOADING
    case 'ready':
      return `코드 찾기는 이 PC 도우미가 읽은 지난 1년 처방 코드(${count(list.codes.length)}개)에서 찾아요. 예약 메모는 비트 예약 메모 목록에서 골라요.`
    case 'off':
      return list.old ? OLD_HELPER.text : '코드 찾기는 도우미와 이어진 비트 PC에서 할 수 있어요. 여기서는 코드를 직접 적어 넣을 수 있어요.'
    case 'failed':
      return errorLine(list.code)
  }
}

export const uisSourceLine = (codes: number) =>
  codes > 0
    ? `코드 찾기는 넣은 기간별처방통계 엑셀의 처방 코드(${count(codes)}개)에서 찾아요. 새 코드가 생기면 그 엑셀을 [입력 목록]에 다시 넣어 주세요.`
    : '코드 찾기는 넣은 기간별처방통계 엑셀에서 해요. [입력 목록]에 그 엑셀을 먼저 넣거나, 코드를 직접 적어 넣어 주세요.'

/** 목록이 아직 · 영 없을 때 찾기 자리: 기다리는 글, 아니면 직접 적는 칸 */
export function withoutList(list: Exclude<BitCatalogList, { phase: 'ready' }>, what: 'code' | 'memo'): FindSource {
  const [by, lost] =
    what === 'code'
      ? ['코드나 이름', '코드 목록을 받지 못해 찾을 수 없어요. 코드를 직접 적어 넣을 수 있어요.']
      : ['메모 번호나 이름', '예약 메모 목록을 받지 못해 찾을 수 없어요. 메모 번호를 직접 적어 넣을 수 있어요.']
  switch (list.phase) {
    case 'finding':
      return { kind: 'wait', text: list.asking ? ASKING : FINDING }
    case 'loading':
      return { kind: 'wait', text: LOADING }
    case 'off':
      return { kind: 'type', note: `${list.old ? '도우미를 업데이트하면' : '비트 PC에서는'} ${by}으로 찾아 고를 수 있어요.` }
    case 'failed':
      return { kind: 'type', note: lost }
  }
}
export const UIS_TYPE_NOTE = '기간별처방통계 엑셀을 넣으면 코드나 이름으로 찾아 고를 수 있어요.'
