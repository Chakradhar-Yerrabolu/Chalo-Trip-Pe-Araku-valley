import { useCallback, useState } from 'react';
import type { FilterState } from '../types/dashboard';
import { hasActiveFilters, INITIAL_FILTERS } from '../utils/analytics';

export function useFilters() {
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);

  const setSearch = useCallback((search: string) => {
    setFilters((prev) => ({
      ...prev,
      search,
    }));
  }, []);

  const setColumnFilter = useCallback((columnId: string, values: string[]) => {
    setFilters((prev) => {
      const nextMap = { ...prev.columnFilters };
      if (values.length === 0) {
        delete nextMap[columnId];
      } else {
        nextMap[columnId] = values;
      }
      return {
        ...prev,
        columnFilters: nextMap,
      };
    });
  }, []);

  const toggleColumnFilterValue = useCallback(
    (columnId: string, value: string) => {
      setFilters((prev) => {
        const current = prev.columnFilters[columnId] ?? [];
        const exists = current.includes(value);
        const nextValues = exists
          ? current.filter((v) => v !== value)
          : [...current, value];
        const nextMap = { ...prev.columnFilters };
        if (nextValues.length === 0) {
          delete nextMap[columnId];
        } else {
          nextMap[columnId] = nextValues;
        }
        return {
          ...prev,
          columnFilters: nextMap,
        };
      });
    },
    []
  );

  const clearColumnFilter = useCallback((columnId: string) => {
    setFilters((prev) => {
      if (!(columnId in prev.columnFilters)) return prev;
      const nextMap = { ...prev.columnFilters };
      delete nextMap[columnId];
      return {
        ...prev,
        columnFilters: nextMap,
      };
    });
  }, []);

  const pruneInvalidColumns = useCallback((validColumnIds: Set<string>) => {
    setFilters((prev) => {
      let changed = false;
      const nextMap: Record<string, string[]> = {};
      for (const [colId, vals] of Object.entries(prev.columnFilters)) {
        if (validColumnIds.has(colId) && vals.length > 0) {
          nextMap[colId] = vals;
        } else {
          changed = true;
        }
      }
      return changed ? { ...prev, columnFilters: nextMap } : prev;
    });
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(INITIAL_FILTERS);
  }, []);

  return {
    filters,
    setSearch,
    setColumnFilter,
    toggleColumnFilterValue,
    clearColumnFilter,
    pruneInvalidColumns,
    resetFilters,
    isFiltered: hasActiveFilters(filters),
  };
}
