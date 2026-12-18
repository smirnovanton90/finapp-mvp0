"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { CircleX } from "lucide-react";

import type { PlanOut } from "@/lib/api";
import { DROPDOWN_BG, SIDEBAR_TEXT_ACTIVE, SIDEBAR_TEXT_INACTIVE } from "@/lib/colors";
import { AuthInput } from "@/components/ui/auth-input";
import { PlanVisualIcon } from "@/components/plan-card";

type PlanSelectorProps = {
  plans: PlanOut[];
  selectedPlanId: number | null;
  onChange?: (planId: number | null) => void;
  placeholder?: string;
  emptyMessage?: string;
  noResultsMessage?: string;
  clearLabel?: string;
  disabled?: boolean;
  className?: string;
};

export function PlanSelector({
  plans,
  selectedPlanId,
  onChange,
  placeholder = "Выберите план платежей",
  emptyMessage = "Нет планов платежей",
  noResultsMessage = "Ничего не найдено",
  clearLabel = "Очистить",
  disabled = false,
  className,
}: PlanSelectorProps) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? null,
    [plans, selectedPlanId]
  );

  useEffect(() => {
    if (selected) setQuery(selected.name);
    else if (!open) setQuery("");
  }, [selected, open]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("ru");
    if (!q) return plans;
    return plans.filter((p) => p.name.toLocaleLowerCase("ru").includes(q));
  }, [plans, query]);

  return (
    <div ref={rootRef} className={className} style={{ position: "relative" }}>
      <AuthInput
        value={query}
        disabled={disabled}
        placeholder={placeholder}
        prefixPlClass="pl-12"
        prefix={
          selected && query === selected.name ? (
            <PlanVisualIcon plan={selected} size={24} className="h-6 w-6 shrink-0" />
          ) : undefined
        }
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={open}
      />
      {selectedPlanId != null ? (
        <button
          type="button"
          aria-label={clearLabel}
          className="absolute right-2 top-1/2 -translate-y-1/2"
          onClick={() => {
            onChange?.(null);
            setQuery("");
          }}
          disabled={disabled}
        >
          <CircleX className="h-4 w-4 opacity-60" />
        </button>
      ) : null}
      {open && !disabled ? (
        <div
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-56 w-full overflow-auto rounded-md border shadow-md"
          style={
            {
              backgroundColor: DROPDOWN_BG,
              borderColor: "rgba(0,0,0,0.08)",
            } as CSSProperties
          }
        >
          {plans.length === 0 ? (
            <div className="px-3 py-2 text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
              {emptyMessage}
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-2 text-sm" style={{ color: SIDEBAR_TEXT_INACTIVE }}>
              {noResultsMessage}
            </div>
          ) : (
            filtered.map((plan) => (
              <button
                key={plan.id}
                type="button"
                role="option"
                className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:opacity-80"
                style={{
                  color:
                    plan.id === selectedPlanId
                      ? SIDEBAR_TEXT_ACTIVE
                      : SIDEBAR_TEXT_INACTIVE,
                }}
                onClick={() => {
                  onChange?.(plan.id);
                  setQuery(plan.name);
                  setOpen(false);
                }}
              >
                <PlanVisualIcon plan={plan} size={24} className="h-6 w-6 shrink-0" />
                <span className="min-w-0 flex-1 break-words">{plan.name}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
