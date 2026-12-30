// 공개 페이지(소개·가이드·개인정보처리방침 등)와 사이트맵을 dist에 쓴다 — `npm run build`의 마지막 단계.
// dist/index.html(빌드된 앱 껍데기)을 틀로 써서, 같은 JS·CSS를 읽고 브라우저에서는 앱이 다시 그린다.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const ssrDir = join(root, 'dist-ssr')

const { PUBLIC_PAGES, headTags, render, sitemap } = await import(pathToFileURL(join(ssrDir, 'prerender.js')).href)
const template = await readFile(join(dist, 'index.html'), 'utf8')

const escapeHtml = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function fill(html, pattern, value, what) {
  if (!pattern.test(html)) throw new Error(`index.html에서 ${what} 자리를 찾지 못했습니다`)
  return html.replace(pattern, () => value)
}

for (const page of PUBLIC_PAGES) {
  let html = template
  if (page.noAds) html = fill(html, /[ \t]*<script[^>]*adsbygoogle\.js[^>]*><\/script>\n?/, '', '광고 스크립트')
  html = fill(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(page.title)}</title>`, '<title>')
  html = fill(html, /<meta name="description" content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${escapeHtml(page.description)}" />`, 'description')
  html = fill(html, /<\/head>/, `  ${headTags(page)}\n  </head>`, '</head>')
  html = fill(html, /<div id="root"><\/div>/, `<div id="root">${render(page)}</div>`, '<div id="root">')
  const target = join(dist, page.file)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, html)
  console.log(`prerendered ${page.path} → dist/${page.file} (${Math.round(html.length / 1024)} KB)`)
}

await writeFile(join(dist, 'sitemap.xml'), sitemap())

await rm(ssrDir, { recursive: true, force: true })
