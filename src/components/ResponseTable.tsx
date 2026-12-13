import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Columns3,
} from 'lucide-react';
import type {
  AvailabilityStatus,
  DiscoveredColumn,
  InterestStatus,
  StudentResponse,
  SurveySchema,
} from '../types/dashboard';

interface ResponseTableProps {
  responses: StudentResponse[];
  schema: SurveySchema;
  onViewDetail: (student: StudentResponse) => void;
}

function interestColor(val: InterestStatus): string {
  if (val === 'Yes') return 'text-emerald-700 dark:text-emerald-400';
  if (val === 'Maybe') return 'text-amber-700 dark:text-amber-300';
  if (val === 'No') return 'text-rose-700 dark:text-slate-400';
  return 'text-slate-500 dark:text-slate-400';
}

function availColor(val: AvailabilityStatus): string {
  if (val === 'Available') return 'text-emerald-700 dark:text-emerald-400';
  if (val === 'Not Available') return 'text-rose-700 dark:text-slate-400';
  return 'text-slate-400';
}

export const ResponseTable: React.FC<ResponseTableProps> = ({
  responses,
  schema,
  onViewDetail,
}) => {
  const orderedColumns = useMemo<DiscoveredColumn[]>(() => {
    const idCols = schema.columns.filter((c) => c.fieldType === 'identity');
    const otherCols = schema.columns.filter((c) => c.fieldType !== 'identity');
    return [...idCols, ...otherCols];
  }, [schema.columns]);

  const [sortKey, setSortKey] = useState<string>('rowNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [pageSize, setPageSize] = useState<number>(10);
  const [page, setPage] = useState<number>(1);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState<Set<string>>(
    () => new Set(orderedColumns.map((c) => c.id))
  );

  // Sync visible columns automatically when schema changes (added/renamed/removed columns)
  useEffect(() => {
    setVisibleColumns(new Set(orderedColumns.map((c) => c.id)));
    if (
      sortKey !== 'rowNumber' &&
      !orderedColumns.some((c) => c.id === sortKey)
    ) {
      setSortKey('rowNumber');
      setSortDir('asc');
    }
    setPage(1);
  }, [schema.signature, orderedColumns]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const sortedResponses = useMemo(() => {
    const copy = [...responses];
    const targetCol = orderedColumns.find((c) => c.id === sortKey);

    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'rowNumber' || !targetCol) {
        cmp = a.rowNumber - b.rowNumber;
      } else if (targetCol.fieldType === 'numeric') {
        const na = a.numericValues[targetCol.id];
        const nb = b.numericValues[targetCol.id];
        if (na === null && nb === null) cmp = 0;
        else if (na === null) cmp = 1;
        else if (nb === null) cmp = -1;
        else cmp = na - nb;
      } else if (targetCol.fieldType === 'identity') {
        cmp = a.name.localeCompare(b.name);
      } else if (targetCol.fieldType === 'date_availability') {
        const da = a.dates[targetCol.id] ?? 'Unknown';
        const db = b.dates[targetCol.id] ?? 'Unknown';
        cmp = da.localeCompare(db);
      } else {
        const va = a.values[targetCol.id] ?? '';
        const vb = b.values[targetCol.id] ?? '';
        cmp = va.localeCompare(vb);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [responses, orderedColumns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedResponses.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageItems = sortedResponses.slice(startIdx, startIdx + pageSize);

  const toggleRowExpand = (id: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleColumn = (id: string) => {
    setVisibleColumns((prev) => {
      const next = new Set(prev);
      if (next.has(id) && next.size > 1) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const activeColumns = orderedColumns.filter((c) => visibleColumns.has(c.id));
  const visibleCount = activeColumns.length + 3; // expand + # + action

  const renderSortIcon = (key: string) => {
    if (sortKey !== key) return <ArrowUpDown className="h-3 w-3 text-slate-400" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-emerald-600 blue:text-blue-600 dark:text-emerald-400" />
    ) : (
      <ArrowDown className="h-3 w-3 text-emerald-600 blue:text-blue-600 dark:text-emerald-400" />
    );
  };

  const renderCellContent = (student: StudentResponse, col: DiscoveredColumn) => {
    if (col.fieldType === 'identity') {
      return (
        <span className="font-medium text-slate-900 dark:text-slate-100">
          {student.name}
        </span>
      );
    }

    if (col.semanticRole === 'interest') {
      return (
        <span className={`font-semibold ${interestColor(student.interest)}`}>
          {student.interest === 'Maybe' ? 'May be' : student.interest}
        </span>
      );
    }

    if (col.fieldType === 'date_availability') {
      const status = student.dates[col.id] ?? 'Unknown';
      return (
        <span className={`font-medium ${availColor(status)}`}>
          {status}
        </span>
      );
    }

    if (col.semanticRole === 'destinations') {
      return student.destinations.length > 0 ? (
        <span className="text-slate-700 dark:text-slate-300">
          {student.destinations.length} places ({student.destinations.slice(0, 2).join(', ')}
          {student.destinations.length > 2 ? '...' : ''})
        </span>
      ) : (
        <span className="text-slate-400">—</span>
      );
    }

    if (col.semanticRole === 'suggestion') {
      const hasSuggestion = student.suggestion.trim().length > 0;
      if (!hasSuggestion) return <span className="text-slate-400">—</span>;
      const preview =
        student.suggestion.slice(0, 44) +
        (student.suggestion.length > 44 ? '...' : '');
      return (
        <button
          type="button"
          onClick={() => onViewDetail(student)}
          className="max-w-full truncate text-left font-medium text-emerald-700 hover:underline blue:text-blue-600 dark:text-emerald-400"
          title="Click to read complete response"
        >
          {preview}
        </button>
      );
    }

    const rawVal = (student.values[col.id] ?? '').trim();
    if (!rawVal) return <span className="text-slate-400">—</span>;

    if (col.fieldType === 'numeric') {
      const num = student.numericValues[col.id];
      return (
        <span className="araku-num font-medium text-slate-800 dark:text-slate-200">
          {num !== null && num !== undefined ? num.toLocaleString('en-IN') : rawVal}
        </span>
      );
    }

    return (
      <span className="text-slate-700 dark:text-slate-300" title={rawVal}>
        {rawVal.length > 48 ? `${rawVal.slice(0, 48)}...` : rawVal}
      </span>
    );
  };

  return (
    <div className="rounded-xl border border-emerald-900/10 bg-white shadow-xs blue:border-blue-200 dark:border-emerald-800/50 dark:bg-[#0e1e1a]">
      {/* Table toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-900/10 px-4 py-3 blue:border-blue-100 dark:border-emerald-800/45">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono tabular-nums">
            {sortedResponses.length === 0
              ? '0 rows'
              : `${startIdx + 1}–${Math.min(
                  startIdx + pageSize,
                  sortedResponses.length
                )} of ${sortedResponses.length} students`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <span>Rows:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              {[10, 25, 50, 100].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColumnMenu((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Columns3 className="h-3.5 w-3.5" />
              <span>Columns ({activeColumns.length}/{orderedColumns.length})</span>
            </button>

            {showColumnMenu && (
              <div className="absolute right-0 z-30 mt-1.5 max-h-72 w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-800 dark:bg-slate-900">
                <div className="px-2 py-1 text-[11px] font-medium text-slate-400">
                  Toggle Visible Columns
                </div>
                {orderedColumns.map((col) => (
                  <label
                    key={col.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <input
                      type="checkbox"
                      checked={visibleColumns.has(col.id)}
                      onChange={() => toggleColumn(col.id)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="truncate">{col.shortLabel}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Responsive dynamic table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500 blue:border-blue-100 blue:bg-blue-50/70 blue:text-blue-900 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <th className="w-9 px-3 py-2.5" aria-label="Expand row" />
              <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleSort('rowNumber')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  <span>#</span>
                  {renderSortIcon('rowNumber')}
                </button>
              </th>
              {activeColumns.map((col) => (
                <th key={col.id} className="px-3 py-2.5 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort(col.id)}
                    title={col.label}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    <span>{col.shortLabel}</span>
                    {renderSortIcon(col.id)}
                  </button>
                </th>
              ))}
              <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                Action
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {pageItems.map((student) => {
              const isExpanded = expandedRows.has(student.id);

              return (
                <React.Fragment key={student.id}>
                  <tr className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => toggleRowExpand(student.id)}
                        aria-label={isExpanded ? 'Collapse row' : 'Expand row'}
                        aria-expanded={isExpanded}
                        className="flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </td>

                    <td className="px-2.5 py-2.5 araku-num text-slate-400 whitespace-nowrap">
                      {student.rowNumber}
                    </td>

                    {activeColumns.map((col) => (
                      <td
                        key={col.id}
                        className="max-w-[220px] truncate px-3 py-2.5 whitespace-nowrap"
                      >
                        {renderCellContent(student, col)}
                      </td>
                    ))}

                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewDetail(student)}
                        className="rounded-md px-2 py-1 font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        View
                      </button>
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr className="bg-slate-50/60 dark:bg-slate-950/50">
                      <td colSpan={visibleCount} className="px-6 py-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {orderedColumns
                            .filter((c) => c.fieldType !== 'identity')
                            .map((col) => {
                              const val = (student.values[col.id] ?? '').trim();
                              return (
                                <div key={col.id}>
                                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    {col.label}
                                  </div>
                                  <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                                    {val || '—'}
                                  </p>
                                </div>
                              );
                            })}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800">
          <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
