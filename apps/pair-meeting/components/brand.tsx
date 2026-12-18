export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand" aria-label="Pair">
      <span className="brand-mark" aria-hidden="true">
        <span className="brand-loop brand-loop-left" />
        <span className="brand-loop brand-loop-right" />
      </span>
      {!compact && <span className="brand-word">pair</span>}
    </div>
  )
}
