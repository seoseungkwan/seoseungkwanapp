// ERP 화면에서 도는 채우기 프로그램(erp-fill/src)을 도우미가 싣는 한 파일로 묶는다(spec erp-tab TASK-6, design.md 6-3).
// 쓰는 법: npm run erp-fill:build          — erp-fill/src나 src/lib/erp/fillJob.ts를 고친 뒤 꼭 다시 돌린다(scripts/buildErpFill.test.ts가 같은지 본다)
//         node scripts/build-erp-fill.mjs --out <파일>   — 다른 곳에 만든다(시험이 견줄 때)
// 묶은 파일은 저장소에 둔다: 도우미 빌드에는 npm이 없다. 글이 빌드한 PC와 상관없이 같도록 경로는 저장소 뿌리부터, 줄 끝은 LF, 글은 UTF-8 그대로다.
// 내놓는 이름은 sskErpFillStart 하나다(도우미와의 약속은 erp-fill/src/main.ts 머리). 도우미 신호 통로 이름 sskErpFill과 겹치면 안 된다
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_FILE = path.join(ROOT, 'helper', 'src', 'Precheck.Core', 'Erp', 'erp-fill.js')
// 묶일 수 있는 파일: erp-fill/src의 시험 아닌 것과 쪽지 검사 하나뿐
const ALLOWED = /^(erp-fill\/src\/[A-Za-z]+\.ts|src\/lib\/erp\/fillJob\.ts)$/
const BANNER = '// 이 파일은 `npm run erp-fill:build`(scripts/build-erp-fill.mjs)가 erp-fill/src에서 만든다. 손으로 고치지 않는다.'

async function bundle() {
  const esbuild = createRequire(import.meta.url)('esbuild')
  const result = await esbuild.build({
    entryPoints: ['erp-fill/src/main.ts'],
    absWorkingDir: ROOT,
    tsconfigRaw: {},
    bundle: true,
    write: false,
    format: 'iife',
    // esbuild는 묶음을 이 이름의 그릇에 담는다. 끝 줄이 그릇을 그 안의 함수로 바꿔, 이름 하나만 남긴다
    globalName: 'sskErpFillStart',
    banner: { js: BANNER },
    footer: { js: 'sskErpFillStart = sskErpFillStart.sskErpFillStart;' },
    platform: 'browser',
    target: ['es2020'],
    minify: false,
    legalComments: 'none',
    charset: 'utf8',
    metafile: true,
    logLevel: 'silent',
  })
  const leaked = Object.keys(result.metafile.inputs).filter((file) => !ALLOWED.test(file) || file.endsWith('.test.ts'))
  if (leaked.length > 0) throw new Error(`erp-fill에 다른 파일이 딸려 왔어요: ${leaked.join(', ')}`)
  return result.outputFiles[0].text.replaceAll('\r\n', '\n')
}

const args = process.argv.slice(2)
if (args.length > 0 && (args.length !== 2 || args[0] !== '--out')) {
  console.error('쓰는 법: node scripts/build-erp-fill.mjs [--out <파일>]')
  process.exit(2)
}
const out = args.length > 0 ? path.resolve(args[1]) : OUT_FILE
try {
  const text = await bundle()
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, text)
  console.log('만듦: ' + path.relative(ROOT, out))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
