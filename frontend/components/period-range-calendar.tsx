"use client";

import { useMemo, useState } from "react";
import { ArrowStepper } from "@/components/arrow-stepper";
import { ACCENT } from "@/lib/colors";
import { cn } from "@/lib/utils";

const WEEKDAY_LABELS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"] as const;
const MONTH_LABELS = [
  "янв",
  "фев",
  "мар",
  "апр",
  "май",
  "июн",
  "июл",
  "авг",
  "сен",
  "окт",
  "ноя",
  "дек",
] as const;

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function getMonthBounds(year: number, monthIndex: number) {
  const start = new Date(year, monthIndex, 1);
  const end = new Date(year, monthIndex + 1, 0);
  return { startKey: toDateKey(start), endKey: toDateKey(end) };
}

function getIsoWeekBounds(dateKey: string) {
  const date = parseDateKey(dateKey);
  const offset = (date.getDay() + 6) % 7;
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset);
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6
  );
  return { startKey: toDateKey(monday), endKey: toDateKey(sunday) };
}

function formatMonthTitle(year: number, monthIndex: number) {
  const label = new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
  }).format(new Date(year, monthIndex, 1));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function buildMonthCells(year: number, monthIndex: number) {
  const first = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const mondayOffset = (first.getDay() + 6) % 7;
  const cells: Array<{ dateKey: string; day: number } | null> = [];

  for (let i = 0; i < mondayOffset; i += 1) {
    cells.push(null);
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({
      day,
      dateKey: toDateKey(new Date(year, monthIndex, day)),
    });
  }
  // Всегда 6 недель (42 ячейки) — иначе при смене месяца прыгает высота и кнопки.
  while (cells.length < 42) {
    cells.push(null);
  }
  return cells;
}

function normalizeRange(startKey: string, endKey: string) {
  if (!endKey) return { startKey, endKey: "" };
  return startKey <= endKey
    ? { startKey, endKey }
    : { startKey: endKey, endKey: startKey };
}

export type PeriodRangeCalendarProps = {
  startKey: string;
  endKey: string;
  onChange: (range: { startKey: string; endKey: string }) => void;
  /** "range" — произвольные даты; "fullPeriods" — только неделя / месяцы / год; "single" — одна дата. */
  selectionMode?: "range" | "fullPeriods" | "single";
  viewMode?: "days" | "months";
  className?: string;
};

export function PeriodRangeCalendar({
  startKey,
  endKey,
  onChange,
  selectionMode = "range",
  viewMode: controlledViewMode,
  className,
}: PeriodRangeCalendarProps) {
  const initialView = parseDateKey(startKey || toDateKey(new Date()));
  const [viewYear, setViewYear] = useState(initialView.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialView.getMonth());
  const viewMode = controlledViewMode ?? "days";
  /** Ждём клик по дате окончания / второму месяцу. */
  const [awaitingEnd, setAwaitingEnd] = useState(false);
  const [monthAnchor, setMonthAnchor] = useState<{
    startKey: string;
    endKey: string;
  } | null>(null);

  const cells = useMemo(
    () => buildMonthCells(viewYear, viewMonth),
    [viewMonth, viewYear]
  );

  const { startKey: rangeStart, endKey: rangeEnd } = normalizeRange(
    startKey,
    endKey
  );
  const effectiveRangeEnd = rangeEnd || rangeStart;

  const goPrevMonth = () => {
    const date = new Date(viewYear, viewMonth - 1, 1);
    setViewYear(date.getFullYear());
    setViewMonth(date.getMonth());
  };

  const goNextMonth = () => {
    const date = new Date(viewYear, viewMonth + 1, 1);
    setViewYear(date.getFullYear());
    setViewMonth(date.getMonth());
  };

  const goPrevYear = () => setViewYear((year) => year - 1);
  const goNextYear = () => setViewYear((year) => year + 1);

  const commitRange = (nextStart: string, nextEnd: string) => {
    const range = normalizeRange(nextStart, nextEnd);
    onChange(range);
    setAwaitingEnd(false);
    setMonthAnchor(null);
  };

  const handleMonthTitleClick = () => {
    const bounds = getMonthBounds(viewYear, viewMonth);
    commitRange(bounds.startKey, bounds.endKey);
  };

  const handleYearClick = () => {
    commitRange(`${viewYear}-01-01`, `${viewYear}-12-31`);
  };

  const handleDayClick = (dateKey: string) => {
    if (selectionMode === "single") {
      commitRange(dateKey, dateKey);
      return;
    }
    if (selectionMode === "fullPeriods") {
      const week = getIsoWeekBounds(dateKey);
      commitRange(week.startKey, week.endKey);
      return;
    }
    if (!awaitingEnd) {
      onChange({ startKey: dateKey, endKey: "" });
      setAwaitingEnd(true);
      return;
    }
    commitRange(startKey || dateKey, dateKey);
  };

  const handleMonthCellClick = (monthIndex: number) => {
    const bounds = getMonthBounds(viewYear, monthIndex);
    if (selectionMode === "single") {
      commitRange(bounds.endKey, bounds.endKey);
      return;
    }
    if (!awaitingEnd || !monthAnchor) {
      setMonthAnchor(bounds);
      setAwaitingEnd(true);
      onChange({ startKey: bounds.startKey, endKey: bounds.endKey });
      return;
    }
    const nextRange =
      monthAnchor.startKey <= bounds.startKey
        ? { startKey: monthAnchor.startKey, endKey: bounds.endKey }
        : { startKey: bounds.startKey, endKey: monthAnchor.endKey };
    commitRange(nextRange.startKey, nextRange.endKey);
  };

  return (
    <div className={cn("w-full select-none", className)}>
      {viewMode === "days" ? (
        <>
          <ArrowStepper
            className="mb-3"
            label={formatMonthTitle(viewYear, viewMonth)}
            onPrev={goPrevMonth}
            onNext={goNextMonth}
            prevLabel="Предыдущий месяц"
            nextLabel="Следующий месяц"
            onLabelClick={
              selectionMode === "single" ? undefined : handleMonthTitleClick
            }
            labelTitle={
              selectionMode === "single" ? undefined : "Выбрать весь месяц"
            }
          />

          <div className="mb-1 grid grid-cols-7 gap-0.5">
            {WEEKDAY_LABELS.map((label) => (
              <div
                key={label}
                className="py-1 text-center text-[11px] font-medium text-white/45"
              >
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((cell, index) => {
              if (!cell) {
                return <div key={`empty-${index}`} className="h-10" />;
              }

              const isStart = Boolean(rangeStart) && rangeStart === cell.dateKey;
              const isEnd = Boolean(rangeEnd) && rangeEnd === cell.dateKey;
              const inRange =
                Boolean(rangeStart) &&
                Boolean(rangeEnd) &&
                cell.dateKey > rangeStart &&
                cell.dateKey < rangeEnd;
              const isSingle =
                isStart && (!rangeEnd || rangeStart === rangeEnd);

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => handleDayClick(cell.dateKey)}
                  className={cn(
                    "h-10 text-sm font-medium transition-colors",
                    selectionMode === "fullPeriods" &&
                      rangeStart <= cell.dateKey &&
                      cell.dateKey <= effectiveRangeEnd &&
                      "bg-[rgba(127,92,255,0.28)] text-white",
                    inRange && "bg-[rgba(127,92,255,0.28)] text-white",
                    isStart &&
                      rangeEnd &&
                      rangeStart !== rangeEnd &&
                      "rounded-l-lg text-white",
                    isEnd &&
                      rangeEnd &&
                      rangeStart !== rangeEnd &&
                      "rounded-r-lg text-white",
                    isSingle && "rounded-lg text-white",
                    !inRange &&
                      !isStart &&
                      !isEnd &&
                      !(
                        selectionMode === "fullPeriods" &&
                        rangeStart <= cell.dateKey &&
                        cell.dateKey <= effectiveRangeEnd
                      ) &&
                      "rounded-lg text-white/85 hover:bg-white/10"
                  )}
                  style={
                    isStart || isEnd || isSingle
                      ? { backgroundColor: ACCENT }
                      : undefined
                  }
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <p className="mt-3 text-center text-xs text-white/45">
            {selectionMode === "single"
              ? "Выберите дату"
              : selectionMode === "fullPeriods"
                ? "Нажмите на дату — выберется полная неделя (пн–вс). Название месяца — весь месяц."
                : awaitingEnd && startKey && !endKey
                  ? "Выберите дату окончания"
                  : "Дата начала и окончания — или нажмите название месяца"}
          </p>
        </>
      ) : (
        <>
          <ArrowStepper
            className="mb-3"
            label={String(viewYear)}
            onPrev={goPrevYear}
            onNext={goNextYear}
            prevLabel="Предыдущий год"
            nextLabel="Следующий год"
            onLabelClick={
              selectionMode === "single" ? undefined : handleYearClick
            }
            labelTitle={
              selectionMode === "single" ? undefined : "Выбрать весь год"
            }
          />

          <div className="grid grid-cols-3 gap-0.5">
            {MONTH_LABELS.map((label, monthIndex) => {
              const bounds = getMonthBounds(viewYear, monthIndex);
              const monthKey = bounds.startKey.slice(0, 7);
              const rangeStartMonthKey = rangeStart
                ? rangeStart.slice(0, 7)
                : "";
              const rangeEndMonthKey = effectiveRangeEnd
                ? effectiveRangeEnd.slice(0, 7)
                : "";
              const inMonthRange =
                Boolean(rangeStart) &&
                rangeStartMonthKey <= monthKey &&
                monthKey <= rangeEndMonthKey;
              const isStart =
                Boolean(rangeStart) && monthKey === rangeStartMonthKey;
              const isEnd =
                Boolean(effectiveRangeEnd) && monthKey === rangeEndMonthKey;
              const isSingle = isStart && isEnd;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => handleMonthCellClick(monthIndex)}
                  className={cn(
                    "h-12 text-sm font-medium transition-colors",
                    inMonthRange && "text-white",
                    inMonthRange &&
                      !isStart &&
                      !isEnd &&
                      "bg-[rgba(127,92,255,0.28)]",
                    isStart && !isSingle && "rounded-l-lg text-white",
                    isEnd && !isSingle && "rounded-r-lg text-white",
                    isSingle && "rounded-lg text-white",
                    !inMonthRange &&
                      "rounded-lg text-white/85 hover:bg-white/10"
                  )}
                  style={
                    isStart || isEnd || isSingle
                      ? { backgroundColor: ACCENT }
                      : undefined
                  }
                >
                  {label}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
