import type { DemoPack } from '../../types'
import { closingCodes, closingDay, closingFind } from './closing'
import { erpRows } from './erpSettings'
import { sheetBit } from './sheet'
import { spendRows } from './spends'
import { dayRows, editRows, fixedRows, pcRows, settingRows } from './sunapTables'
import { worklogDefaults, worklogRows, worklogSettingRows } from './worklog'

// 수납일지(/sunap) · 업무일지(/worklog) · ERP 마감(/erp) 묶음(specs/demo TASK-7). 숫자는 모두 세계의 접수에서 센다(AC-14006.3).
// 같이 쓰이지만 여기 없는 것: 장부의 비트 원본 답(contact.targets kind 'sunap')은 환자 묶음이 sunapTargets.ts를 불러 답하고,
// 업무일지가 채우는 revenue.days와 처방 묶음 표(stats_rx_groups)는 통계 묶음이 준다. erp.open은 도우미 흉내의 바탕 답(창을 열지 않음)을 쓴다

const ONE = { key: ['hospital_id'] }
const DAY = { key: ['hospital_id', 'work_date'] }

export const pack: DemoPack = {
  tables: (w) => ({
    get sunap_days() {
      return dayRows(w)
    },
    get sunap_fixed() {
      return fixedRows(w)
    },
    get sunap_edits() {
      return editRows(w)
    },
    get sunap_spends() {
      return spendRows(w)
    },
    get pc_sunap() {
      return pcRows(w)
    },
    get sunap_settings() {
      return settingRows()
    },
    get worklog_days() {
      return worklogRows(w)
    },
    get worklog_settings() {
      return worklogSettingRows()
    },
    get erp_settings() {
      return erpRows()
    },
    // 구글 시트는 잇지 않은 병원이다(sheet.ts)
    gsheet_settings: [],
    gsheet_months: [],
    gsheet_runs: [],
  }),
  rules: {
    sunap_days: DAY,
    sunap_fixed: DAY,
    sunap_edits: { key: ['hospital_id', 'work_date', 'chart', 'field'] },
    sunap_settings: ONE,
    worklog_days: { ...DAY, defaults: worklogDefaults },
    worklog_settings: ONE,
    erp_settings: { ...ONE, defaults: () => ({ bit: null, uis: null }) },
    gsheet_settings: { ...ONE, defaults: () => ({ conf: {}, secret_tag: null }) },
    gsheet_months: { key: ['hospital_id', 'ym'] },
  },
  bit: {
    ...sheetBit,
    'closing.day': (args, _db, w) => closingDay(args, w),
    'closing.codes': (_args, _db, w) => closingCodes(w),
    'closing.findCodes': closingFind,
  },
}
