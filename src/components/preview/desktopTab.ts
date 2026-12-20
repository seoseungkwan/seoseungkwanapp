import { ds } from '@/components/ui/classes'

// 폭에 따라 모양이 바뀌지 않는 화면에서도 탭의 간격·색·초점은 공용 모양을 따른다.
const item = ds.tabs.pill.item.replace(' max-md:h-11', '')
const current = item.replace('text-ink-2', ds.tabs.pill.on)

export function desktopTab(selected: boolean) {
  return `${selected ? current : item} whitespace-nowrap`
}
