
export function EmptySketch({
  title,
  description,
  variant = 'search',
}: {
  title: string
  description?: string
  variant?: 'search' | 'box'
}) {
  return (
    <div className="rounded-2xl border border-outline bg-card px-6 py-10 text-center flex flex-col items-center space-y-4">
      <div className="relative w-[140px] text-soft" aria-hidden="true">
        {variant === 'search' ? (
          <svg viewBox="0 0 140 100" fill="none" className="w-full h-auto overflow-visible">
            <circle
              cx="60"
              cy="44"
              r="22"
              stroke="var(--ink)"
              strokeWidth="2.6"
              strokeLinecap="round"
              className="sketch-line sketch-d1"
            />
            <path
              d="M 76 60 L 98 82"
              stroke="var(--accent)"
              strokeWidth="3.2"
              strokeLinecap="round"
              className="sketch-line sketch-d2"
            />
            <path
              d="M 48 44 C 54 38, 66 50, 72 42"
              stroke="var(--control)"
              strokeWidth="2"
              strokeLinecap="round"
              className="sketch-line sketch-d3"
            />
          </svg>
        ) : (
          <svg viewBox="0 0 140 100" fill="none" className="w-full h-auto overflow-visible">
            <path
              d="M 32 46 L 70 30 L 108 46 L 108 78 L 70 92 L 32 78 Z"
              stroke="var(--ink)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="sketch-line sketch-d1"
            />
            <path
              d="M 32 46 L 70 60 L 108 46 M 70 60 L 70 92"
              stroke="var(--ink)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="sketch-line sketch-d2"
            />
            <path
              d="M 64 16 C 68 10, 76 14, 74 22"
              stroke="var(--accent)"
              strokeWidth="2.2"
              strokeLinecap="round"
              className="sketch-float"
            />
          </svg>
        )}
      </div>
      <div className="space-y-1 max-w-[36ch]">
        <p className="font-display text-lg font-medium text-text m-0">{title}</p>
        {description && <p className="text-sm text-soft m-0">{description}</p>}
      </div>
    </div>
  )
}

export function SketchDivider() {
  return (
    <div className="flex justify-center py-4" aria-hidden="true">
      <svg viewBox="0 0 160 20" fill="none" className="w-[140px] h-auto overflow-visible">
        <path
          d="M 10 10 C 32 3, 48 17, 70 10 C 92 3, 118 17, 150 10"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.7"
          className="sketch-line sketch-d1"
        />
      </svg>
    </div>
  )
}

export function SketchCheck() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="w-4 h-4 inline-block mr-1 align-text-bottom" aria-hidden="true">
      <path
        d="M 4 10.5 L 8.2 14.5 L 16 5.5"
        stroke="var(--accent)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="sketch-line-fast"
      />
    </svg>
  )
}

export function SketchArrow() {
  return (
    <svg viewBox="0 0 36 16" fill="none" className="w-7 h-3.5 ml-2 inline-block overflow-visible" aria-hidden="true">
      <path
        d="M 2 9 C 12 7, 22 9, 31 8 M 25 3 L 32 8 L 25 13"
        stroke="var(--accent)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="sketch-line-fast"
      />
    </svg>
  )
}
