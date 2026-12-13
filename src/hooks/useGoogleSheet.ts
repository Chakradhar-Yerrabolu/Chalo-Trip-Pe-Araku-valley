import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ConnectionStatus,
  StudentResponse,
  SurveySchema,
} from '../types/dashboard';
import { parseSurveyCsv } from '../utils/csvParser';
import {
  fetchAdminCsv,
  fetchPublicOverview,
  PublicOverviewPayload,
} from '../utils/googleSheets';

// Auto-fetch every 10 minutes
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

export interface SchemaChangeNotice {
  addedLabels: string[];
  removedLabels: string[];
  message: string;
  detectedAt: Date;
}

export interface UseGoogleSheetResult {
  publicOverview: PublicOverviewPayload | null;
  responses: StudentResponse[];
  schema: SurveySchema | null;
  schemaNotice: SchemaChangeNotice | null;
  dismissSchemaNotice: () => void;
  status: ConnectionStatus;
  error: string | null;
  lastSynced: Date | null;
  isInitialLoading: boolean;
  isRefreshing: boolean;
  refreshNow: () => Promise<void>;
}

function summarizeSchemaDiff(
  prev: SurveySchema,
  next: SurveySchema
): SchemaChangeNotice | null {
  if (prev.signature === next.signature) return null;

  const prevNonId = prev.columns.filter((c) => c.fieldType !== 'identity');
  const nextNonId = next.columns.filter((c) => c.fieldType !== 'identity');

  const prevIds = new Set(prevNonId.map((c) => c.id));
  const nextIds = new Set(nextNonId.map((c) => c.id));

  const addedLabels = nextNonId
    .filter((c) => !prevIds.has(c.id))
    .map((c) => c.label);
  const removedLabels = prevNonId
    .filter((c) => !nextIds.has(c.id))
    .map((c) => c.label);

  if (
    addedLabels.length === 0 &&
    removedLabels.length === 0 &&
    prevNonId.length === nextNonId.length
  ) {
    // Reordered or type refined without column ID changes
    return {
      addedLabels: [],
      removedLabels: [],
      message:
        'Spreadsheet layout or column types changed; analytics and filters updated automatically.',
      detectedAt: new Date(),
    };
  }

  const parts: string[] = [];
  if (addedLabels.length > 0) {
    parts.push(`added ${addedLabels.join(', ')}`);
  }
  if (removedLabels.length > 0) {
    parts.push(`removed ${removedLabels.join(', ')}`);
  }

  return {
    addedLabels,
    removedLabels,
    message: `Form schema updated (${parts.join('; ')}). Analytics, Question Explorer, and filters adapted automatically.`,
    detectedAt: new Date(),
  };
}

export function useGoogleSheet(
  authToken: string | null,
  onUnauthorized?: () => void
): UseGoogleSheetResult {
  const [publicOverview, setPublicOverview] =
    useState<PublicOverviewPayload | null>(null);
  const [responses, setResponses] = useState<StudentResponse[]>([]);
  const [schema, setSchema] = useState<SurveySchema | null>(null);
  const [schemaNotice, setSchemaNotice] = useState<SchemaChangeNotice | null>(
    null
  );
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);

  const inFlightRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const prevSchemaRef = useRef<SurveySchema | null>(null);

  const performSync = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus('syncing');
    setError(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const overview = await fetchPublicOverview(controller.signal);
      setPublicOverview(overview);

      let activeSchema: SurveySchema = overview.schema;

      if (authToken) {
        const csvText = await fetchAdminCsv(authToken, controller.signal);
        const parsed = parseSurveyCsv(csvText);
        setResponses(parsed.responses);
        setSchema(parsed.schema);
        activeSchema = parsed.schema;
      } else {
        setResponses([]);
        setSchema(overview.schema);
      }

      if (prevSchemaRef.current) {
        const diff = summarizeSchemaDiff(prevSchemaRef.current, activeSchema);
        if (diff) {
          setSchemaNotice(diff);
        }
      }
      prevSchemaRef.current = activeSchema;

      setLastSynced(new Date());
      setStatus('connected');
      setHasLoadedOnce(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to synchronize trip data right now.';
      if (message.toLowerCase().includes('session expired')) {
        onUnauthorized?.();
      }
      setError(message);
      setStatus('error');
    } finally {
      inFlightRef.current = false;
      abortControllerRef.current = null;
    }
  }, [authToken, onUnauthorized]);

  // Initial load & re-sync whenever auth state changes (lock/unlock)
  useEffect(() => {
    if (!authToken) {
      setResponses([]);
    }
    void performSync();
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [authToken, performSync]);

  // Auto-fetch every 10 minutes
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!inFlightRef.current && document.visibilityState !== 'hidden') {
        void performSync();
      }
    }, REFRESH_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [performSync]);

  const dismissSchemaNotice = useCallback(() => {
    setSchemaNotice(null);
  }, []);

  return {
    publicOverview,
    responses,
    schema,
    schemaNotice,
    dismissSchemaNotice,
    status,
    error,
    lastSynced,
    isInitialLoading: !hasLoadedOnce && status === 'syncing',
    isRefreshing: hasLoadedOnce && status === 'syncing',
    refreshNow: performSync,
  };
}
