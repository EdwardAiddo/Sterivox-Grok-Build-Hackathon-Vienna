import { GLOSSARY } from '../lib/voice'
import { Tooltip } from './ui/tooltip'

export function GlossaryChip({ term, text }: { term: string; text: string }) {
  return (
    <Tooltip label={text}>
      <button type="button" className="glossary-chip">
        {term}
      </button>
    </Tooltip>
  )
}

export function GlossaryRow() {
  return (
    <div className="glossary-row">
      {GLOSSARY.map((item) => (
        <GlossaryChip key={item.id} term={item.term} text={item.text} />
      ))}
    </div>
  )
}
