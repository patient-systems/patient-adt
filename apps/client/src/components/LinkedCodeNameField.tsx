import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CodedMasterItem } from "../types/api";

interface LinkedCodeNameFieldProps {
  label: string;
  required?: boolean;
  items: CodedMasterItem[];
  selectedId: string;
  onChange: (id: string) => void;
  codePlaceholder?: string;
  namePlaceholder?: string;
  error?: string | null;
}

/**
 * Two linked Code + Name fields with instant two-way lookup (used for Department & Diagnosis).
 */
export function LinkedCodeNameField({
  label,
  required,
  items,
  selectedId,
  onChange,
  codePlaceholder = "الكود",
  namePlaceholder = "ابحث بالاسم أو الكود...",
  error,
}: LinkedCodeNameFieldProps) {
  const id = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) ?? null,
    [items, selectedId],
  );

  const [codeText, setCodeText] = useState(selectedItem?.code ?? "");
  const [nameText, setNameText] = useState(selectedItem?.name ?? "");
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);

  useEffect(() => {
    setCodeText(selectedItem?.code ?? "");
    setNameText(selectedItem?.name ?? "");
  }, [selectedItem]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = nameText.trim().toLowerCase();
    if (!q) return items.slice(0, 30);
    return items
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [items, nameText]);

  function handleCodeChange(raw: string) {
    const normalized = raw.toUpperCase();
    setCodeText(normalized);
    const exact = items.find((i) => i.code.toUpperCase() === normalized.trim());
    if (exact) {
      setNameText(exact.name);
      onChange(exact.id);
    } else if (!normalized.trim()) {
      setNameText("");
      onChange("");
    }
  }

  function handlePick(item: CodedMasterItem) {
    setCodeText(item.code);
    setNameText(item.name);
    onChange(item.id);
    setOpen(false);
  }

  return (
    <div className="field" ref={wrapRef}>
      <label className="field-label" htmlFor={`${id}-code`}>
        <span>{label}</span>
        {required && <span className="required-mark">*</span>}
      </label>
      <div className="linked-code-name">
        <input
          id={`${id}-code`}
          type="text"
          dir="ltr"
          className={`input tabular ${error ? "invalid" : ""}`}
          style={{ textAlign: "center" }}
          placeholder={codePlaceholder}
          value={codeText}
          onChange={(e) => handleCodeChange(e.target.value)}
          onBlur={() => {
            if (!selectedItem && codeText.trim()) {
              const exact = items.find(
                (i) => i.code.toUpperCase() === codeText.trim().toUpperCase(),
              );
              if (exact) handlePick(exact);
            }
          }}
        />
        <input
          id={`${id}-name`}
          type="text"
          className={`input ${error ? "invalid" : ""}`}
          placeholder={namePlaceholder}
          value={nameText}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const val = e.target.value;
            setNameText(val);
            setOpen(true);
            setHighlightIdx(0);
            if (!val.trim()) {
              setCodeText("");
              onChange("");
            } else {
              const exactByName = items.find(
                (i) => i.name.trim().toLowerCase() === val.trim().toLowerCase(),
              );
              if (exactByName) {
                setCodeText(exactByName.code);
                onChange(exactByName.id);
              }
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (open) {
                e.stopPropagation();
                setOpen(false);
              }
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setHighlightIdx((idx) =>
                Math.min(idx + 1, Math.max(filtered.length - 1, 0)),
              );
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlightIdx((idx) => Math.max(idx - 1, 0));
            } else if (e.key === "Enter" && open && filtered[highlightIdx]) {
              e.preventDefault();
              handlePick(filtered[highlightIdx]);
            }
          }}
        />
      </div>
      {open && filtered.length > 0 && (
        <div className="combobox-menu" role="listbox">
          {filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={item.id === selectedId}
              className={`combobox-option ${idx === highlightIdx ? "highlighted" : ""}`}
              onMouseEnter={() => setHighlightIdx(idx)}
              onMouseDown={(e) => {
                e.preventDefault();
                handlePick(item);
              }}
            >
              <span>{item.name}</span>
              <span className="field-hint tabular" dir="ltr">
                {item.code}
              </span>
            </button>
          ))}
        </div>
      )}
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}
