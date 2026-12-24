import { readErpPlace } from '@/components/erp/phone/erpPc'
import { createPhoneKeys } from '@/lib/phoneLink/keys'
import { createPhoneServer } from '@/lib/phoneLink/server'
import { createTicker } from '@/workers/tickClient'
import type { PhoneParts } from '../../ClaimScreen'

/** PC 폰 이어 주기의 부품(specs/phone-memo design.md 4-4): 짝 열쇠는 이 브라우저 IndexedDB, 서버는 RPC, 시계는 Worker. 청구 탭과 늘 연결의 이어 주는 쪽이 함께 쓴다 */
export const phoneParts: PhoneParts = () => ({ keys: createPhoneKeys(), server: createPhoneServer(), makeTicks: () => createTicker(), readErp: readErpPlace })
