import { useRef, type ReactNode } from 'react'
import { gsap, useGSAP } from './gsap'

type Section = { heading: string | null; lines: string[] }

export function ReportMarkdown({ markdown, reveal }: { markdown: string; reveal: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const sections = splitSections(markdown)

  useGSAP(() => {
    if (!reveal || !ref.current) return
    const nodes = ref.current.querySelectorAll('.report-section')
    if (nodes.length === 0) return
    const mm = gsap.matchMedia()
    mm.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(nodes, {
        autoAlpha: 0,
        y: 18,
        duration: 0.22,
        stagger: 0.08,
        ease: 'power2.out',
      })
    })
    return () => mm.revert()
  }, { scope: ref, dependencies: [reveal, markdown] })

  if (sections.length === 0) return null
  return (
    <div className="report" ref={ref}>
      {sections.map((section, index) => (
        <article className="plate prose report-section" key={`${section.heading ?? 'body'}-${index}`}>
          {section.heading ? <h2>{section.heading}</h2> : null}
          {renderBlocks(section.lines)}
        </article>
      ))}
    </div>
  )
}

function splitSections(markdown: string): Section[] {
  const sections: Section[] = []
  let current: Section = { heading: null, lines: [] }
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^(#{2,3})\s+(.+)$/.exec(line)
    if (heading) {
      if (current.heading || current.lines.some((item) => item.trim())) sections.push(current)
      current = { heading: heading[2].trim(), lines: [] }
    } else {
      current.lines.push(line)
    }
  }
  if (current.heading || current.lines.some((item) => item.trim())) sections.push(current)
  return sections
}

function renderBlocks(lines: string[]): ReactNode[] {
  const blocks: ReactNode[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index += 1
      continue
    }
    if (line.trim().startsWith('|')) {
      const table: string[] = []
      while (index < lines.length && lines[index].trim().startsWith('|')) {
        table.push(lines[index])
        index += 1
      }
      blocks.push(<div key={`t-${index}`}>{renderTable(table)}</div>)
      continue
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = []
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*]\s+/, ''))
        index += 1
      }
      blocks.push(
        <ul key={`u-${index}`}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item)}</li>
          ))}
        </ul>,
      )
      continue
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*\d+\.\s+/, ''))
        index += 1
      }
      blocks.push(
        <ol key={`o-${index}`}>
          {items.map((item, itemIndex) => (
            <li key={itemIndex}>{inline(item)}</li>
          ))}
        </ol>,
      )
      continue
    }
    if (line.trim().startsWith('>')) {
      const quotes: string[] = []
      while (index < lines.length && lines[index].trim().startsWith('>')) {
        quotes.push(lines[index].trim().replace(/^>\s?/, ''))
        index += 1
      }
      blocks.push(<blockquote key={`q-${index}`}>{inline(quotes.join(' '))}</blockquote>)
      continue
    }
    const paragraph: string[] = []
    while (
      index < lines.length &&
      lines[index].trim() &&
      !lines[index].trim().startsWith('|') &&
      !/^\s*[-*]\s+/.test(lines[index]) &&
      !/^\s*\d+\.\s+/.test(lines[index]) &&
      !lines[index].trim().startsWith('>')
    ) {
      paragraph.push(lines[index].trim())
      index += 1
    }
    blocks.push(<p key={`p-${index}`}>{inline(paragraph.join(' '))}</p>)
  }
  return blocks
}

function renderTable(rows: string[]) {
  const parsed = rows
    .map((row) => row.split('|').slice(1, -1).map((cell) => cell.trim()))
    .filter((cells) => cells.length > 0 && !cells.every((cell) => /^:?-+:?$/.test(cell)))
  if (parsed.length === 0) return null
  const [head, ...body] = parsed
  return (
    <table>
      <thead>
        <tr>
          {head.map((cell, index) => (
            <th key={index}>{inline(cell)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {body.map((cells, rowIndex) => (
          <tr key={rowIndex}>
            {cells.map((cell, cellIndex) => (
              <td key={cellIndex}>{inline(cell)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>
    return <span key={index}>{part}</span>
  })
}
