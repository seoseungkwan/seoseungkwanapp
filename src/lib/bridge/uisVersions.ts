// 의사랑 도우미 판(spec uis-helper design.md 4절). 새 판을 내면 LATEST를, 옛 판을 막아야 할 때만 MIN을 올린다(helper/ErpAuto.props와 같은 커밋)
export const MIN_UIS_HELPER = '1.1.0'
export const LATEST_UIS_HELPER = '1.2.0'
/** 폰으로 ERP 마감일지 채우기(spec phone-erp-uis)의 명령을 아는 첫 판. 더 낮으면 카드가 안내 글만 보인다 */
export const PHONE_UIS_HELPER = '1.2.0'
/** 처음 한 번 직접 까는 파일(그다음부터는 도우미가 저절로 바뀐다) */
export const UIS_HELPER_ZIP = `https://github.com/seoseungkwan/seoseungkwanapp/releases/download/uis-helper-v${LATEST_UIS_HELPER}/uis-helper-${LATEST_UIS_HELPER}.zip`
