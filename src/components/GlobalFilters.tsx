import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  DynamicFilterDefinition,
  FilterState,
} from '../types/dashboard';

interface GlobalFiltersProps {
  filters: FilterState;
  filterDefinitions: DynamicFilterDefinition[];
  onSearchChange: (search: string) => void;
  onSetColumnFilter: (columnId: string, values: string[]) => void;
  onReset: () => void;
  isFiltered: boolean;
  totalCount: number;
  filteredCount: number;
}

interface SearchableMultiSelectProps {
  definition: DynamicFilterDefinition;
  selectedValues: string[];
  onChange: (nextValues: string[]) => void;
}

const SearchableMultiSelect: React.FC<SearchableMultiSelectProps> = ({
  definition,
  selectedValues,
  onChange,
}) => {
  const [open, setOpen] = useState(false);
  const [optionQuery, setOptionQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    } else {
      setOptionQuery('');
    }
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = optionQuery.trim().toLowerCase();
    if (!q) return definition.options;
    return definition.options.filter((opt) =>
      opt.label.toLowerCase().includes(q)
    );
  }, [definition.options, optionQuery]);

  const toggleValue = (value: string) => {
    if (selectedValues.includes(value)) {
      onChange(selectedValues.filter((v) => v !== value));
    } else {
      onChange([...selectedValues, value]);
    }
  };

  const triggerLabel =
    selectedValues.length === 0
      ? 'All'
      : selectedValues.length === 1
      ? selectedValues[0]
      : `${selectedValues.length} selected`;

  const hasSelection = selectedValues.length > 0;

  return (
    <div ref={containerRef} className="relative">
      <label className="mb-1 block truncate text-[11px] font-medium text-emerald-800/80 blue:text-slate-600 dark:text-emerald-300/80">
        {definition.column.shortLabel}
      </label>

      <div className="relative flex items-center">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="listbox"
          className={`flex h-9 w-full items-center justify-between gap-1.5 rounded-lg border px-2.5 text-left text-xs transition-colors focus:outline-none ${
            hasSelection
              ? 'border-emerald-500 bg-emerald-50/70 font-semibold text-emerald-950 blue:border-blue-500 blue:bg-blue-50/80 blue:text-blue-950 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-50'
              : 'border-emerald-900/15 bg-white text-emerald-950 hover:border-emerald-400 blue:border-blue-200 blue:bg-white blue:text-slate-900 blue:hover:border-blue-400 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100'
          }`}
        >
          <span className="truncate">{triggerLabel}</span>
          <span className="flex items-center gap-1 shrink-0">
            {hasSelection && (
              <span
                role="button"
                tabIndex={0}
                aria-label={`Clear ${definition.column.shortLabel} filter`}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange([]);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    onChange([]);
                  }
                }}
                className="rounded p-0.5 text-emerald-700 hover:bg-emerald-200/70 blue:text-blue-700 blue:hover:bg-blue-200/70 dark:text-emerald-300 dark:hover:bg-emerald-800/60"
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 text-emerald-700/60 transition-transform blue:text-blue-600/60 dark:text-emerald-400/60 ${
                open ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>
      </div>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className="absolute left-0 z-40 mt-1.5 w-64 max-w-[85vw] rounded-xl border border-emerald-900/15 bg-white p-2 shadow-xl blue:border-blue-200 dark:border-emerald-800/65 dark:bg-[#0e1e1a]"
        >
          <div className="mb-1.5 flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={optionQuery}
                onChange={(e) => setOptionQuery(e.target.value)}
                placeholder="Search options..."
                className="h-8 w-full rounded-lg border border-emerald-900/15 bg-[#f6fbf8] pl-6 pr-2 text-xs text-emerald-950 focus:border-emerald-600 focus:outline-none blue:border-blue-200 blue:bg-blue-50/40 blue:text-slate-900 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100"
              />
            </div>
            {hasSelection && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="h-8 rounded-lg border border-emerald-900/15 px-2 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50 blue:border-blue-200 blue:text-blue-800 blue:hover:bg-blue-50 dark:border-emerald-800/55 dark:text-emerald-200 dark:hover:bg-emerald-900/40"
              >
                Clear
              </button>
            )}
          </div>

          <div className="max-h-56 space-y-0.5 overflow-y-auto">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => {
                const checked = selectedValues.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    onClick={() => toggleValue(opt.value)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                      checked
                        ? 'bg-emerald-50 font-medium text-emerald-950 blue:bg-blue-50 blue:text-blue-950 dark:bg-emerald-900/50 dark:text-emerald-50'
                        : 'text-emerald-900 hover:bg-emerald-50/60 blue:text-slate-700 blue:hover:bg-blue-50/60 dark:text-emerald-200 dark:hover:bg-emerald-900/30'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          checked
                            ? 'border-emerald-600 bg-emerald-600 text-white blue:border-blue-600 blue:bg-blue-600'
                            : 'border-emerald-900/25 bg-white blue:border-blue-300 dark:border-emerald-700 dark:bg-[#071310]'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className="truncate">{opt.label}</span>
                    </span>
                    <span className="araku-num shrink-0 text-[11px] text-emerald-700/70 blue:text-slate-500 dark:text-emerald-300/70">
                      {opt.count}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="px-2 py-3 text-center text-[11px] text-slate-400">
                No matching options
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const GlobalFilters: React.FC<GlobalFiltersProps> = ({
  filters,
  filterDefinitions,
  onSearchChange,
  onSetColumnFilter,
  onReset,
  isFiltered,
  totalCount,
  filteredCount,
}) => {
  const [expandedMobile, setExpandedMobile] = useState(false);
  const [showAllDesktopFilters, setShowAllDesktopFilters] = useState(false);

  const activeColumnEntries = useMemo(() => {
    return Object.entries(filters.columnFilters)
      .filter(([, vals]) => vals.length > 0)
      .map(([colId, vals]) => {
        const def = filterDefinitions.find((d) => d.column.id === colId);
        return {
          colId,
          label: def?.column.shortLabel ?? colId,
          values: vals,
        };
      });
  }, [filters.columnFilters, filterDefinitions]);

  const activeFilterCount =
    (filters.search.trim().length > 0 ? 1 : 0) + activeColumnEntries.length;

  const hasOverflowFilters = filterDefinitions.length > 8;
  const visibleDesktopFilters = showAllDesktopFilters
    ? filterDefinitions
    : filterDefinitions.slice(0, 8);

  return (
    <section
      aria-label="Global dashboard filters"
      className="no-print araku-card-hover rounded-xl border border-emerald-900/10 bg-white p-3.5 shadow-xs blue:border-blue-200 blue:bg-white dark:border-emerald-800/50 dark:bg-[#0e1e1a]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-emerald-700/50 blue:text-blue-500/70 dark:text-emerald-400/50"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filters.search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search any student name, answer, destination, or note..."
            aria-label="Search student responses"
            className="h-10 sm:h-9 w-full rounded-lg border border-emerald-900/15 bg-[#f6fbf8] pl-8 pr-3 text-xs text-emerald-950 placeholder:text-emerald-700/45 focus:border-emerald-600 focus:bg-white focus:outline-none blue:border-blue-200 blue:bg-blue-50/50 blue:text-slate-900 blue:placeholder:text-slate-400 blue:focus:border-blue-600 blue:focus:bg-white dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono text-emerald-800/75 tabular-nums blue:text-slate-600 dark:text-emerald-300/75">
            Showing{' '}
            <strong className="font-semibold text-emerald-950 blue:text-blue-800 dark:text-emerald-50">
              {filteredCount}
            </strong>{' '}
            of{' '}
            <strong className="font-semibold text-emerald-950 blue:text-blue-800 dark:text-emerald-50">
              {totalCount}
            </strong>
          </span>

          {hasOverflowFilters && (
            <button
              type="button"
              onClick={() => setShowAllDesktopFilters((v) => !v)}
              className="hidden lg:inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-900/15 bg-white px-2.5 text-xs font-medium text-emerald-900 hover:bg-emerald-50 blue:border-blue-200 blue:text-blue-900 blue:hover:bg-blue-50 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100"
            >
              <span>
                {showAllDesktopFilters
                  ? 'Show Top 8 Filters'
                  : `All Filters (${filterDefinitions.length})`}
              </span>
              {showAllDesktopFilters ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          {isFiltered && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex h-10 sm:h-8 items-center gap-1.5 rounded-lg border border-emerald-900/15 bg-white px-3 text-xs font-medium text-emerald-900 transition-all hover:border-emerald-400 hover:bg-emerald-50 whitespace-nowrap shrink-0 blue:border-blue-200 blue:bg-yellow-50 blue:text-blue-900 blue:hover:bg-blue-50 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100 dark:hover:bg-emerald-900/40"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset All Filters</span>
            </button>
          )}

          {filterDefinitions.length > 0 && (
            <button
              type="button"
              onClick={() => setExpandedMobile((v) => !v)}
              aria-expanded={expandedMobile}
              className="inline-flex h-10 sm:h-8 items-center gap-1.5 rounded-lg border border-emerald-900/15 bg-white px-3 text-xs font-medium text-emerald-900 transition-all hover:border-emerald-400 hover:bg-emerald-50 lg:hidden whitespace-nowrap shrink-0 blue:border-blue-200 blue:bg-white blue:text-blue-900 blue:hover:bg-blue-50 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100 dark:hover:bg-emerald-900/40"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>
                Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </span>
              {expandedMobile ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Dynamic Multi-Select Dropdown Grid */}
      {filterDefinitions.length > 0 && (
        <div
          className={`mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-4 ${
            expandedMobile ? 'grid' : 'hidden lg:grid'
          }`}
        >
          {(expandedMobile ? filterDefinitions : visibleDesktopFilters).map(
            (def) => (
              <SearchableMultiSelect
                key={def.column.id}
                definition={def}
                selectedValues={filters.columnFilters[def.column.id] ?? []}
                onChange={(vals) => onSetColumnFilter(def.column.id, vals)}
              />
            )
          )}
        </div>
      )}

      {/* Active Filter Summary */}
      {activeColumnEntries.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-emerald-900/10 pt-2.5 text-[11px] blue:border-blue-100 dark:border-emerald-800/45">
          <span className="font-medium text-emerald-800/70 blue:text-slate-500 dark:text-emerald-300/70">
            Active:
          </span>
          {activeColumnEntries.map((entry) => (
            <button
              key={entry.colId}
              type="button"
              onClick={() => onSetColumnFilter(entry.colId, [])}
              title={`Clear ${entry.label} filter`}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-900 hover:bg-emerald-100 blue:border-blue-300 blue:bg-blue-50 blue:text-blue-900 blue:hover:bg-blue-100 dark:border-emerald-700/60 dark:bg-emerald-950/60 dark:text-emerald-100"
            >
              <span>
                {entry.label}: {entry.values.join(', ')}
              </span>
              <X className="h-3 w-3 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
