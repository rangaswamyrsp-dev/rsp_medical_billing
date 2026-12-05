import React, { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Calendar, ChevronLeft, ChevronRight, ChevronDown, Check } from "lucide-react";
import { formatMonthYearLabel } from "@/lib/data-entry-supabase";

interface ExpiryMonthYearPickerProps {
  value: string; // Canonical "YYYY-MM"
  onChange: (value: string) => void;
  minYear?: number;
  maxYear?: number;
  disabled?: boolean;
  ariaLabel?: string;
}

const MONTH_GRID = [
  { num: "01", short: "Jan" },
  { num: "02", short: "Feb" },
  { num: "03", short: "Mar" },
  { num: "04", short: "Apr" },
  { num: "05", short: "May" },
  { num: "06", short: "Jun" },
  { num: "07", short: "Jul" },
  { num: "08", short: "Aug" },
  { num: "09", short: "Sep" },
  { num: "10", short: "Oct" },
  { num: "11", short: "Nov" },
  { num: "12", short: "Dec" },
];

export function ExpiryMonthYearPicker({
  value,
  onChange,
  minYear = 2024,
  maxYear = 2045,
  disabled = false,
  ariaLabel = "Expiry Date",
}: ExpiryMonthYearPickerProps) {
  const currentYear = new Date().getFullYear();
  const parsed = String(value || "").match(/^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/);
  const selectedYear = parsed ? Number(parsed[1]) : null;
  const selectedMonth = parsed ? parsed[2] : null;

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(selectedYear || currentYear + 1);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedYear && selectedYear >= minYear && selectedYear <= maxYear) {
      setViewYear(selectedYear);
    }
  }, [selectedYear, minYear, maxYear]);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("touchstart", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("touchstart", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const years: number[] = [];
  for (let y = minYear; y <= maxYear; y++) {
    years.push(y);
  }

  const handleSelectMonth = (monthNum: string) => {
    const nextVal = `${viewYear}-${monthNum}`;
    onChange(nextVal);
    setOpen(false);
  };

  const formattedDisplay = formatMonthYearLabel(value);

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex h-9 sm:h-8 w-full items-center justify-between gap-2 rounded-md border bg-background px-2.5 text-xs shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring ${
          open ? "border-blue-500 ring-1 ring-blue-500/30" : "border-input hover:border-slate-400"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Calendar className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <span className={formattedDisplay ? "font-medium text-foreground truncate" : "text-muted-foreground truncate"}>
            {formattedDisplay || "Select month & year"}
          </span>
        </span>
        <ChevronDown className={`h-3.5 w-3.5 text-muted-foreground shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Select Expiry Month and Year"
          className="absolute right-0 bottom-full mb-1.5 z-50 w-[268px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white dark:bg-slate-950 dark:border-slate-800 p-3 shadow-xl space-y-2.5"
        >
          <div className="text-[11px] font-semibold text-center text-slate-600 dark:text-slate-300">
            Select Expiry Month &amp; Year
          </div>

          {/* Year Navigation Row */}
          <div className="flex items-center justify-between gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Previous Year"
              disabled={viewYear <= minYear}
              onClick={() => setViewYear((y) => Math.max(minYear, y - 1))}
              className="h-7 w-7 rounded-md"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>

            <select
              aria-label="Expiry Year"
              value={viewYear}
              onChange={(e) => setViewYear(Number(e.target.value))}
              className="h-7 rounded-md border border-input bg-background px-2.5 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Next Year"
              disabled={viewYear >= maxYear}
              onClick={() => setViewYear((y) => Math.min(maxYear, y + 1))}
              className="h-7 w-7 rounded-md"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>

          {/* 4x3 Month Selection Grid */}
          <div className="grid grid-cols-4 gap-1.5">
            {MONTH_GRID.map((m) => {
              const isSelected = selectedYear === viewYear && selectedMonth === m.num;
              return (
                <button
                  key={m.num}
                  type="button"
                  onClick={() => handleSelectMonth(m.num)}
                  className={`h-8 rounded-md text-xs font-medium transition-colors ${
                    isSelected
                      ? "bg-emerald-600 text-white font-semibold shadow-2xs"
                      : "bg-slate-50 hover:bg-slate-100 text-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 dark:text-slate-200 border border-transparent hover:border-slate-200"
                  }`}
                >
                  {m.short}
                </button>
              );
            })}
          </div>

          {/* Selected Month & Year Confirmation Banner */}
          {formattedDisplay && (
            <div className="flex items-center justify-center gap-1.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>Selected: {formattedDisplay}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
