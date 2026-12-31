import { ClipboardPlus, Home, ShieldCheck, X } from "lucide-react";

export type WorkspaceTabKind = "home" | "registration" | "edit" | "admin";

export interface WorkspaceTab {
  id: string;
  kind: WorkspaceTabKind;
  title: string;
  closable: boolean;
  admissionId?: string;
}

interface TabBarProps {
  tabs: WorkspaceTab[];
  activeTabId: string;
  onSelect: (tabId: string) => void;
  onClose: (tabId: string) => void;
}

export function TabBar({ tabs, activeTabId, onSelect, onClose }: TabBarProps) {
  return (
    <nav className="tab-bar no-print" role="tablist" aria-label="التبويبات الرئيسية">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={0}
            className={`tab-item ${isActive ? "active" : ""}`}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(tab.id);
              }
            }}
          >
            {tab.kind === "home" && <Home size={15} />}
            {(tab.kind === "registration" || tab.kind === "edit") && (
              <ClipboardPlus size={15} />
            )}
            {tab.kind === "admin" && <ShieldCheck size={15} />}
            <span>{tab.title}</span>
            {tab.closable && (
              <button
                type="button"
                className="tab-close"
                aria-label={`إغلاق تبويب ${tab.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(tab.id);
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>
        );
      })}
    </nav>
  );
}
