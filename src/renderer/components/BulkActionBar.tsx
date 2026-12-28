import type { LucideIcon } from "lucide-react";

interface Props {
  eligible: { id: number }[];
  selected: Set<number>;
  onSelect: (ids: Set<number>) => void;
  actions: { label: string; icon: LucideIcon; onClick: () => void }[];
  className?: string;
}

export default function BulkActionBar({ eligible, selected, onSelect, actions, className = "" }: Props) {
  const count = eligible.filter(v => selected.has(v.id)).length;
  return (
    <div className={`grid grid-cols-[24px_20px_minmax(0,1fr)] items-center gap-4 px-4 py-1 rounded-xl bg-base-300 ${className}`}>
      <input
        type="checkbox"
        className="checkbox checkbox-sm"
        aria-label="Select page"
        ref={input => { if (input) input.indeterminate = count > 0 && count < eligible.length; }}
        checked={count > 0 && count === eligible.length}
        onChange={e => onSelect(new Set(e.target.checked ? eligible.map(v => v.id) : []))}
        disabled={!eligible.length}
      />
      <div className="flex items-center justify-center">
        <div className="w-px h-3 bg-base-content/20" />
      </div>
      <div className="flex items-center gap-1">
        {actions.map(({ label, icon: Icon, onClick }) => (
          <button
            key={label}
            className="btn btn-ghost btn-sm btn-square tooltip text-base-content/50 hover:bg-base-content/10 hover:text-base-content/80 disabled:opacity-25"
            data-tip={label}
            aria-label={label}
            disabled={!count}
            onClick={onClick}
          >
            <Icon className="w-4 h-4" strokeWidth={1.5} />
          </button>
        ))}
        {count > 0 && <span className="text-sm text-base-content/50 ml-1">{count} selected</span>}
      </div>
    </div>
  );
}
