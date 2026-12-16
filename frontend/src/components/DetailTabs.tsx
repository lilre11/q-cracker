"use client";

import { useRef, useState } from "react";

interface DetailTabsProps {
  tabs: Array<{ id: string; label: string; content: React.ReactNode }>;
}

export function DetailTabs({ tabs }: DetailTabsProps) {
  const [activeId, setActiveId] = useState(tabs[0].id);
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === activeId);
    let next: number;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    setActiveId(tabs[next].id);
    buttons.current[tabs[next].id]?.focus();
  };

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0];

  return (
    <section aria-label="Run details">
      <div
        role="tablist"
        aria-label="Run details"
        onKeyDown={handleKeyDown}
        className="flex flex-wrap gap-1"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              buttons.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t.id === active.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={t.id === active.id ? 0 : -1}
            onClick={() => setActiveId(t.id)}
            className="tab"
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`panel-${active.id}`}
        aria-labelledby={`tab-${active.id}`}
        className="mt-4"
      >
        {active.content}
      </div>
    </section>
  );
}
