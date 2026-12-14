import { emptyBitSettings } from '@/lib/erp/settings'
import type { BitErpSettings } from '@/types/erp'
import type { Row } from '../../types'
import { BLOCK_GROUP, PT_GROUP } from './groups'

// ERP 마감 코드 설정(표 erp_settings): 이 의원이 쓰는 처방으로 이미 골라 둔 모양. 쓰지 않는 줄(CT · 수술 등)은 비워 둔다

const bit: BitErpSettings = {
  ...emptyBitSettings(),
  picks: {
    carm: ['carm1'],
    sono: ['sono1'],
    arthro: ['MM410'],
    manual: ['도수'],
    eswt: ['ESWT'],
    pt: PT_GROUP.codes,
    etc1: BLOCK_GROUP.codes,
    etc2: ['KK090', 'A49'],
    injection: ['KK090', 'KK061', 'KK062', 'MM410', ...BLOCK_GROUP.codes],
    // 물리치료만 받고 간 날의 진찰료
    ptVisit: ['AA222'],
  },
  etcNames: { etc1: '신경차단술', etc2: '관절강내주사', etc3: '', etc4: '' },
  reservations: { injection: ['1'], followup: ['2'], manual: ['3'], eswt: ['4'] },
  amounts: {
    carm: { prefixes: [], codes: ['LA358', 'LA354', 'MM410', 'A41'] },
    sono: { prefixes: [], codes: ['LA247', 'LA274', 'KK090', 'KK061', 'KK062'] },
  },
}

export const erpRows = (): Row[] => [{ bit, uis: null }]
