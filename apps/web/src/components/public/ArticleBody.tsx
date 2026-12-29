import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Block } from '../../content/types'

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/

/** 글자 속의 **굵게**, `기호`, [글자](주소) */
export function InlineText({ text }: { text: string }): ReactNode {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith('**')) return <strong key={i} className="font-semibold text-neutral-900">{part.slice(2, -2)}</strong>
    if (part.startsWith('`')) {
      return <code key={i} className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[0.9em] text-neutral-800">{part.slice(1, -1)}</code>
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
    if (!link) return part
    const className = 'text-primary-600 underline underline-offset-2 hover:text-primary-700'
    return link[2].startsWith('/')
      ? <Link key={i} to={link[2]} className={className}>{link[1]}</Link>
      : <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer" className={className}>{link[1]}</a>
  })
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case 'h2':
      return <h2 className="pt-6 text-xl font-bold tracking-tight text-neutral-900">{block.text}</h2>
    case 'p':
      return <p><InlineText text={block.text} /></p>
    case 'ul':
      return <ul className="list-disc space-y-2 pl-5">{block.items.map(item => <li key={item}><InlineText text={item} /></li>)}</ul>
    case 'ol':
      return <ol className="list-decimal space-y-2 pl-5">{block.items.map(item => <li key={item}><InlineText text={item} /></li>)}</ol>
    case 'note':
      return (
        <p className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-[15px] text-neutral-700">
          <InlineText text={block.text} />
        </p>
      )
    case 'code':
      return (
        <figure>
          {block.label && <figcaption className="mb-1.5 text-xs font-semibold text-neutral-500">{block.label}</figcaption>}
          <pre className="overflow-x-auto rounded-xl bg-neutral-900 px-4 py-3 font-mono text-sm leading-relaxed text-neutral-50">{block.text}</pre>
        </figure>
      )
    case 'table':
      return (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[15px]">
            <thead>
              <tr>{block.head.map(h => <th key={h} className="border-b-2 border-neutral-300 px-2 py-2 font-semibold sm:px-3 text-neutral-900">{h}</th>)}</tr>
            </thead>
            <tbody>
              {block.rows.map(row => (
                <tr key={row[0]}>
                  {row.map((cell, i) => <td key={i} className="border-b border-neutral-200 px-2 py-2 align-top sm:px-3"><InlineText text={cell} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'image':
      return (
        <figure>
          <img src={block.src} alt={block.alt} width={block.width} height={block.height} loading="lazy"
            className="h-auto w-full rounded-xl border border-neutral-200 shadow-sm" />
          <figcaption className="mt-2 text-sm text-neutral-500">{block.caption}</figcaption>
        </figure>
      )
  }
}

export function ArticleBody({ body }: { body: Block[] }) {
  return (
    <div className="space-y-4 text-base leading-[1.8] text-neutral-700 break-keep">
      {body.map((block, i) => <BlockView key={i} block={block} />)}
    </div>
  )
}
