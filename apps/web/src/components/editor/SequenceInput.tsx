interface Props {
  value: string
  onChange: (v: string) => void
}

export function SequenceInput({ value, onChange }: Props) {
  const parts = value ? value.split('-').filter(Boolean) : []

  return (
    <div className="flex flex-col gap-2.5">
      <input
        type="text"
        data-reload-safe
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder="예: I-V1-C-C-B-C"
        className="w-full border border-neutral-200 rounded-lg px-3 py-2 text-xs font-mono outline-none bg-neutral-50/50 hover:bg-neutral-50 focus:bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100 transition-all uppercase placeholder:normal-case placeholder:text-neutral-400 text-neutral-800"
      />
      {parts.length > 0 && (
        <div className="flex gap-1 flex-wrap items-center">
          {parts.map((p, i) => (
            <span 
              key={i} 
              className="text-[10px] font-bold bg-neutral-100 border border-neutral-200/50 text-neutral-600 font-mono rounded px-2 py-0.5 select-none"
            >
              {p}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
