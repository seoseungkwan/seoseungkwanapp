import type { DxLine } from '@/types/precheck'

/** 상병 구분 이름(비트 주상병여부). 구분을 모르면 '상병' */
export const dxRole = ({ m }: Pick<DxLine, 'm'>) => (m === true ? '주상병' : m === false ? '부상병' : m === 'x' ? '배제상병' : '상병')
