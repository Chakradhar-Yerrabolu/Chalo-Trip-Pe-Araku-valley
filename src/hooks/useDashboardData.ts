import { useMemo } from 'react';
import type {
  FilterState,
  StudentResponse,
  SurveySchema,
} from '../types/dashboard';
import {
  buildDynamicFilterDefinitions,
  computeAnalytics,
  EMPTY_SCHEMA,
  filterResponses,
} from '../utils/analytics';

export function useDashboardData(
  allResponses: StudentResponse[],
  schema: SurveySchema | null,
  filters: FilterState
) {
  const activeSchema = schema ?? EMPTY_SCHEMA;

  const filteredResponses = useMemo(
    () => filterResponses(allResponses, filters),
    [allResponses, filters]
  );

  const analytics = useMemo(
    () => computeAnalytics(filteredResponses, activeSchema),
    [filteredResponses, activeSchema]
  );

  const filterDefinitions = useMemo(
    () => buildDynamicFilterDefinitions(allResponses, activeSchema),
    [allResponses, activeSchema]
  );

  return {
    filteredResponses,
    analytics,
    filterDefinitions,
  };
}
