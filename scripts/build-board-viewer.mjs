// 받는 HTML의 보기 꾸러미 만들기(spec stats-board TASK-20, design.md §9 보기 꾸러미).
// esbuild(데브 의존성 0.28.2 고정)가 src/components/stats/board/export/viewer.tsx(React + 모델 + BoardCard + Viz + ReportView)를
// IIFE 하나로 묶어 public/board-viewer.js로 쓴다(커밋 안 함, .gitignore). package.json predev · prebuild · pree2e가 부른다.
// 꾸러미에는 supabase · fetch · XMLHttpRequest · WebSocket · 저장소를 쓰는 모듈이 들어가지 않는다:
//  - Supabase를 부르는 특수 부품(custom/*)은 custom/index.tsx를 빈 CUSTOM으로 바꿔 넣지 않는다(받은 파일은 fallback 표로 그린다)
//  - 막은 모듈이 한 바이트라도 들어가거나 막은 글자가 남으면 빌드를 멈춘다
// 쓰기: node scripts/build-board-viewer.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const EXPORT_DIR = path.join(ROOT, 'src', 'components', 'stats', 'board', 'export')
const ENTRY = "import { mountViewer } from './viewer'\nmountViewer(document)\n"
const BLOCKED = /@supabase|src[\\/]lib[\\/](supabase|storage|auth|bridge)[\\/]|board[\\/]custom[\\/](?!index)|report[\\/]ReportTab|[\\/]next[\\/]/
const FORBIDDEN = ['supabase', 'XMLHttpRequest', 'WebSocket', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch(', 'sendBeacon']

const SERVER_DIR = /[\\/]src[\\/]lib[\\/](storage|supabase)[\\/]/
const AGAIN = { boardViewer: 'resolved' }

/**
 * custom/index.tsx → 빈 CUSTOM(특수 부품과 그 Supabase · 저장소 import를 꾸러미에 넣지 않는다).
 * lib/storage · lib/supabase 모듈은 '부작용 없음'으로 풀어, 쓰지 않는 다시 내보내기(예: monthOnceView의 readRxPicks)만으로는 한 줄도 들어가지 않게 한다.
 * 정말 쓰는 곳이 생기면 들어가고, 아래 막은 모듈 검사가 빌드를 멈춘다
 */
const noServer = {
  name: 'board-viewer-no-server',
  setup(build) {
    build.onLoad({ filter: /[\\/]board[\\/]custom[\\/]index\.tsx$/ }, () => ({ contents: 'export const CUSTOM = {}\n', loader: 'ts' }))
    build.onResolve({ filter: /^(@\/lib\/(storage|supabase)\/|\.)/ }, async (args) => {
      if (args.pluginData === AGAIN) return undefined
      if (!args.path.startsWith('@/') && !SERVER_DIR.test(args.importer)) return undefined
      const found = await build.resolve(args.path, { kind: args.kind, importer: args.importer, resolveDir: args.resolveDir, pluginData: AGAIN })
      if (found.errors.length > 0) return { errors: found.errors }
      if (!SERVER_DIR.test(found.path)) return undefined
      return { path: found.path, namespace: found.namespace, sideEffects: false }
    })
  },
}

/**
 * @typedef {{ path: string, bytes: number }} ViewerInput
 * @typedef {{ text: string, bytes: number, inputs: ViewerInput[], outfile: string | null }} ViewerBuild
 */

/**
 * @param {{ write?: boolean, outfile?: string }} [options]
 * @returns {Promise<ViewerBuild>}
 */
export async function buildBoardViewer({ write = true, outfile = path.join(ROOT, 'public', 'board-viewer.js') } = {}) {
  const esbuild = createRequire(import.meta.url)('esbuild')
  const result = await esbuild.build({
    stdin: { contents: ENTRY, resolveDir: EXPORT_DIR, sourcefile: 'board-viewer-entry.tsx', loader: 'tsx' },
    absWorkingDir: ROOT,
    tsconfig: path.join(ROOT, 'tsconfig.json'),
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    jsx: 'automatic',
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    metafile: true,
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [noServer],
  })
  const output = Object.values(result.metafile.outputs)[0]
  const inputs = Object.entries(output.inputs).map(([file, info]) => ({ path: file, bytes: info.bytesInOutput }))
  const leaked = inputs.filter((one) => one.bytes > 0 && BLOCKED.test(one.path)).map((one) => one.path)
  if (leaked.length > 0) throw new Error(`보기 꾸러미에 막은 모듈이 들어갔어요: ${leaked.join(', ')}`)
  const text = result.outputFiles[0].text
  const words = FORBIDDEN.filter((word) => text.includes(word))
  if (words.length > 0) throw new Error(`보기 꾸러미에 막은 글자가 있어요: ${words.join(', ')}`)
  if (write) {
    mkdirSync(path.dirname(outfile), { recursive: true })
    writeFileSync(outfile, text)
  }
  return { text, bytes: Buffer.byteLength(text), inputs, outfile: write ? outfile : null }
}

const cli = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (cli) {
  buildBoardViewer()
    .then((built) => console.log(`보기 꾸러미를 만들었어요: ${path.relative(ROOT, built.outfile ?? '')} (${Math.round(built.bytes / 1024)}KB)`))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    })
}
