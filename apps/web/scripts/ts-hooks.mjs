// 웹 lib 단위 테스트(npm test)용 — 확장자 없는 상대 import('./monthRoster')를 같은 이름의 .ts 파일로 찾는다.
// node --experimental-strip-types가 타입만 지우고 돌리므로 따로 빌드하지 않는다. 앱 빌드(vite)와는 상관없다.
// 주소 뒤의 '?tab=2'는 그 파일이 부르는 파일에도 이어진다 — 테스트에서 브라우저 탭을 새로 연 것처럼 모듈을 새로 불러온다.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export async function resolve(specifier, context, nextResolve) {
  const relative = specifier.startsWith('./') || specifier.startsWith('../')
  if (relative && context.parentURL && !/\.[cm]?[jt]sx?(\?|$)/.test(specifier)) {
    for (const ext of ['.ts', '.tsx']) {
      const url = new URL(specifier + ext, context.parentURL)
      if (!existsSync(fileURLToPath(url))) continue
      url.search = new URL(context.parentURL).search
      return nextResolve(url.href, context)
    }
  }
  return nextResolve(specifier, context)
}
