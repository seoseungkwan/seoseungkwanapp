import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import type { SaveExcel } from './saveExcel'

/** [엑셀로 받기]. 목록이 없으면 막히고, 만드는 동안 다시 눌러도 한 번이다 */
export function ExcelButton({ excel, small = false }: { excel: SaveExcel; small?: boolean }) {
  return (
    <button
      type="button"
      className={small ? ds.button.secondarySmall : ds.button.secondary}
      disabled={!excel.ready}
      aria-busy={excel.busy ? true : undefined}
      onClick={excel.save}
    >
      <Icon name="download" className="shrink-0" />
      엑셀로 받기
    </button>
  )
}
