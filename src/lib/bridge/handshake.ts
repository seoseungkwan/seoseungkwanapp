// 버전 맞추기(design.md 4-4, AC-004.4). 웹·확장·도우미 protocol이 같고 버전이 웹 기준 이상이어야 쓴다
import type { WebVersions } from './versions'

export type VersionInfo = { version: string; protocol: number }
export type VersionCheck = { status: 'ok'; helperUpdateAvailable: boolean } | { status: 'update-helper' | 'update-extension' }

const VERSION = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/

function parse(version: string): [number, number, number] | null {
  const m = VERSION.exec(version)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** x.y.z를 숫자로 비교한다. 읽을 수 없는 버전은 어떤 버전보다도 낮다 */
export function compareVersions(a: string, b: string): number {
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return x ? 1 : y ? -1 : 0
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

const atLeast = (version: string, min: string) => parse(version) !== null && compareVersions(version, min) >= 0

/** 판을 맞출 쪽들. 바로 잇기(link 'direct', spec helper-direct)에는 확장이 없다. link를 말하지 않으면 확장 길이다 */
export type VersionSides = { web: WebVersions; helper: VersionInfo } & (
  | { link?: 'extension'; extension: VersionInfo }
  | { link: 'direct'; extension?: undefined }
)

/**
 * 확장이 앞(웹 바로 다음)에 있으므로 둘 다 맞지 않으면 확장부터 업데이트하게 한다.
 * 바로 잇기면 확장 판 확인(MIN_EXTENSION·protocol)을 건너뛰고 도우미 판만 본다(AC-10806.1)
 */
export function checkVersions(sides: VersionSides): VersionCheck {
  const { web, helper } = sides
  if (sides.link !== 'direct') {
    const { extension } = sides
    if (extension.protocol !== web.protocol || !atLeast(extension.version, web.minExtension)) return { status: 'update-extension' }
  }
  if (helper.protocol !== web.protocol || !atLeast(helper.version, web.minHelper)) return { status: 'update-helper' }
  return { status: 'ok', helperUpdateAvailable: compareVersions(helper.version, web.latestHelper) < 0 }
}

/**
 * 확장 판이 필요한 기능 문(SHEET_EXTENSION·REVISIT_EXTENSION)을 지나가나(AC-10806.1). 바로 잇기(hello link 'direct')에는 확장이 없으니
 * 늘 된다. 확장 길은 hello의 확장 판 글자가 min 이상일 때만 되고, 판 글자를 모르거나 읽을 수 없으면 옛 판으로 친다
 */
export function extensionOk(
  hello: { link?: 'extension' | 'direct'; extensionVersion?: string | null } | null | undefined,
  min: string,
): boolean {
  if (hello?.link === 'direct') return true
  const version = hello?.extensionVersion
  return typeof version === 'string' && atLeast(version, min)
}
