import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";

export interface ComboboxOption {
  id: string;
  label: string;
  sublabel?: string;
  searchText?: string;
}

interface SearchableComboboxProps {
  label: string;
  required?: boolean;
  placeholder?: string;
  value: string;
  selectedId: string | null;
  options: ComboboxOption[];
  onInputChange: (text: string) => void;
  onSelect: (option: ComboboxOption) => void;
  onQuickAdd?: (text: string) => Promise<void> | void;
  quickAddLabel?: string;
  onRemoteSearch?: (text: string) => void;
  error?: string | null;
  hint?: string | null;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
  onEnterAfterSelect?: () => void;
}

export function SearchableCombobox({
  label,
  required,
  placeholder,
  value,
  selectedId,
  options,
  onInputChange,
  onSelect,
  onQuickAdd,
  quickAddLabel = "إضافة",
  onRemoteSearch,
  error,
  hint,
  inputRef,
  autoFocus,
  onEnterAfterSelect,
}: SearchableComboboxProps) {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [adding, setAdding] = useState(false);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q || onRemoteSearch) return options.slice(0, 30);
    return options
      .filter((opt) => {
        const hay = `${opt.label} ${opt.sublabel ?? ""} ${opt.searchText ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 30);
  }, [options, value, onRemoteSearch]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [value, open]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const showQuickAdd =
    Boolean(onQuickAdd) &&
    value.trim().length > 1 &&
    !options.some(
      (opt) => opt.label.trim().toLowerCase() === value.trim().toLowerCase(),
    );

  async function handleQuickAddClick() {
    if (!onQuickAdd || adding) return;
    setAdding(true);
    try {
      await onQuickAdd(value.trim());
      setOpen(false);
    } finally {
      setAdding(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      if (open) {
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlightIndex((idx) => Math.min(idx + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex((idx) => Math.max(idx - 1, 0));
      return;
    }
    if (e.key === "Enter") {
      if (open && filtered[highlightIndex] && !selectedId) {
        e.preventDefault();
        onSelect(filtered[highlightIndex]);
        setOpen(false);
        onEnterAfterSelect?.();
      } else if (open) {
        setOpen(false);
      }
    }
  }

  return (
    <div className="field" ref={containerRef}>
      <label className="field-label" htmlFor={id}>
        <span>{label}</span>
        {required && <span className="required-mark">*</span>}
      </label>
      <input
        id={id}
        ref={inputRef}
        type="text"
        className={`input ${error ? "invalid" : ""}`}
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          const next = e.target.value;
          onInputChange(next);
          onRemoteSearch?.(next);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
      />
      {open && (filtered.length > 0 || showQuickAdd) && (
        <div className="combobox-menu" role="listbox">
          {filtered.map((opt, index) => (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={opt.id === selectedId}
              className={`combobox-option ${index === highlightIndex ? "highlighted" : ""}`}
              onMouseEnter={() => setHighlightIndex(index)}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(opt);
                setOpen(false);
                onEnterAfterSelect?.();
              }}
            >
              <span>{opt.label}</span>
              {opt.sublabel && (
                <span className="field-hint tabular">{opt.sublabel}</span>
              )}
            </button>
          ))}
          {showQuickAdd && (
            <button
              type="button"
              className="combobox-option"
              style={{
                borderBlockStart: "1px solid var(--color-border)",
                color: "var(--color-primary-hover)",
                fontWeight: 600,
              }}
              onMouseDown={(e) => {
                e.preventDefault();
                void handleQuickAddClick();
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Plus size={14} />
                {adding ? "جاري الإضافة..." : `${quickAddLabel}: "${value.trim()}"`}
              </span>
            </button>
          )}
        </div>
      )}
      {error && <span className="field-error">{error}</span>}
      {!error && hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}
