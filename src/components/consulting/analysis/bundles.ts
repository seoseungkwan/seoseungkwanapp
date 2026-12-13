import type { BoardTabId, ItemId } from '@/types/statsBoard'

// 정밀분석 '원장님 · 치료별로 보기'의 카드 묶음(spec consulting AC-13211.4). 카드는 통계 탭 목록(registry.ts)의 것이고,
// 자료를 탭마다 따로 읽으므로 묶음 하나에 탭을 둘까지만 섞는다

export type Bundle = { id: string; name: string; parts: readonly { tab: BoardTabId; ids: readonly ItemId[] }[] }

export const BUNDLES: readonly Bundle[] = [
  { id: 'doctors', name: '원장님별 실적', parts: [{ tab: 'people', ids: ['c50', 'c56', 'c24', 'c58', 'c59', 'c53b', 'c52', 'c53c'] }] },
  { id: 'visits', name: '신환 · 재진 구성', parts: [{ tab: 'patients', ids: ['c19', 'c18', 'c20', 'c23', 'c22'] }] },
  { id: 'treatments', name: '치료별 환자 구성', parts: [{ tab: 'rx', ids: ['c42', 'c45', 'c44', 'cRX'] }, { tab: 'revenue', ids: ['c4'] }] },
  { id: 'care', name: '블락 · 도수 · 충격파 · 물리치료', parts: [{ tab: 'people', ids: ['c51', 'c55', 'c53a', 'c54'] }, { tab: 'retention', ids: ['c31', 'c41', 'c30'] }] },
  { id: 'hours', name: '시간대', parts: [{ tab: 'ops', ids: ['c70', 'c69', 'c75'] }, { tab: 'revenue', ids: ['c74', 'c8'] }] },
  { id: 'people', name: '나이 · 지역', parts: [{ tab: 'patients', ids: ['c21', 'c80', 'c83'] }] },
  { id: 'booking', name: '예약 지킴', parts: [{ tab: 'retention', ids: ['c39', 'c40'] }, { tab: 'ops', ids: ['c93', 'c94', 'c96'] }] },
]
