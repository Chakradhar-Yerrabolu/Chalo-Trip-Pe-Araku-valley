import Papa from 'papaparse';
import type {
  DashboardAnalytics,
  StudentResponse,
  SurveySchema,
} from '../types/dashboard';

function triggerCsvDownload(
  filename: string,
  rows: Array<Record<string, string | number>>
): void {
  const csv = Papa.unparse(rows, {
    quotes: true,
    newline: '\r\n',
  });

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Exports all non-PII, non-identity survey columns dynamically (never exposes
 * student names, emails, or phone numbers in exported files).
 */
export function exportFilteredResponsesCsv(
  responses: StudentResponse[],
  schema?: SurveySchema
): void {
  const exportColumns = schema
    ? schema.columns.filter(
        (c) => c.sensitivity === 'none' && c.fieldType !== 'identity'
      )
    : [];

  const rows = responses.map((r) => {
    const row: Record<string, string | number> = {
      Respondent: `Response #${r.rowNumber}`,
    };

    if (exportColumns.length > 0) {
      for (const col of exportColumns) {
        row[col.label] = r.values[col.id] ?? '';
      }
    } else {
      row.Interest = r.interest;
      for (const [key, val] of Object.entries(r.dates)) {
        row[`Date (${key})`] = val;
      }
      row['Mandatory Visit Places'] = r.destinations.join(', ');
      row['Day 2 Option'] = r.day2;
      row['Preferred Transport'] = r.transport;
      row.Accommodation = r.accommodation.join(', ');
      row.Suggestion = r.suggestion;
    }

    return row;
  });

  triggerCsvDownload(`trip-insights-responses-${dateStamp()}.csv`, rows);
}

export function exportQuestionSummaryCsv(analytics: DashboardAnalytics): void {
  const rows = analytics.questions.map((q) => {
    const topOptions = q.options
      .slice(0, 5)
      .map((o) => `${o.label}: ${o.count} (${o.percentage}%)`)
      .join(' | ');
    const numericSummary = q.numericStats
      ? `Min ${q.numericStats.min}, Mean ${q.numericStats.mean}, Median ${q.numericStats.median}, Max ${q.numericStats.max}`
      : '';

    return {
      Question: q.column.label,
      'Field Type': q.column.fieldType,
      'Answered Count': q.answeredCount,
      'Total Responses': q.totalResponses,
      'Fill Rate': `${q.fillRate}%`,
      'Unique Values': q.uniqueOptionCount,
      'Numeric Summary': numericSummary,
      'Top Distribution': topOptions,
    };
  });

  triggerCsvDownload(`trip-insights-questions-${dateStamp()}.csv`, rows);
}

export function exportDestinationsCsv(analytics: DashboardAnalytics): void {
  const rows = analytics.destinations.rankings.map((d, index) => ({
    Rank: index + 1,
    Destination: d.name,
    'Selection Count': d.count,
    'Percentage of Filtered Students': `${d.percentage}%`,
  }));

  triggerCsvDownload(`trip-insights-destinations-${dateStamp()}.csv`, rows);
}

export function exportDateAvailabilityCsv(analytics: DashboardAnalytics): void {
  const rows = analytics.dates.metrics.map((d) => ({
    'Date Window': d.label,
    Available: d.available,
    'Not Available': d.notAvailable,
    Unspecified: d.unknown,
    'Total Responses': d.total,
    'Availability Percentage': `${d.availabilityPercentage}%`,
  }));

  triggerCsvDownload(`trip-insights-date-availability-${dateStamp()}.csv`, rows);
}

export function exportTransportCsv(analytics: DashboardAnalytics): void {
  const rows = analytics.transport.rankings.map((t, index) => ({
    Rank: index + 1,
    'Transport Option': t.label,
    Type: t.isFlexible ? 'Flexible Preference' : 'Specific Mode',
    Count: t.count,
    Percentage: `${t.percentage}%`,
  }));

  triggerCsvDownload(`trip-insights-transport-${dateStamp()}.csv`, rows);
}

export function exportAccommodationCsv(analytics: DashboardAnalytics): void {
  const rows = analytics.accommodation.rankings.map((a, index) => ({
    Rank: index + 1,
    'Accommodation Option': a.label,
    'Selection Count': a.count,
    'Percentage of Students': `${a.percentage}%`,
  }));

  triggerCsvDownload(`trip-insights-accommodation-${dateStamp()}.csv`, rows);
}

export function exportSuggestionsCsv(responses: StudentResponse[]): void {
  const rows = responses
    .filter((r) => r.suggestion.trim().length > 0)
    .map((r) => ({
      Respondent: `Response #${r.rowNumber}`,
      Category: r.suggestionCategory ?? 'General suggestions',
      Interest: r.interest,
      Suggestion: r.suggestion,
    }));

  triggerCsvDownload(`trip-insights-suggestions-${dateStamp()}.csv`, rows);
}
