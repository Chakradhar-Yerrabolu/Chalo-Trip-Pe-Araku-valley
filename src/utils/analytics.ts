import type {
  AccommodationComboMetric,
  DashboardAnalytics,
  DateCompatibilityBucket,
  DateMetric,
  DestinationMetric,
  DiscoveredColumn,
  DynamicFilterDefinition,
  DynamicInsight,
  FilterState,
  InterestBreakdownItem,
  OptionMetric,
  QuestionAnalytics,
  QuestionNumericStats,
  QuestionOptionStat,
  StudentResponse,
  SuggestionCategory,
  SurveySchema,
} from '../types/dashboard.ts';
import { ALL_SUGGESTION_CATEGORIES } from './suggestionAnalyzer.ts';

export const EMPTY_SCHEMA: SurveySchema = {
  signature: '0-empty',
  columns: [],
  excludedSensitiveColumns: [],
  excludedPiiCount: 0,
  dateColumns: [],
};

export const INITIAL_FILTERS: FilterState = {
  search: '',
  columnFilters: {},
};

export function hasActiveFilters(filters: FilterState): boolean {
  if (filters.search.trim().length > 0) return true;
  return Object.values(filters.columnFilters).some((vals) => vals.length > 0);
}

export function filterResponses(
  responses: StudentResponse[],
  filters: FilterState
): StudentResponse[] {
  const query = filters.search.trim().toLowerCase();
  const activeEntries = Object.entries(filters.columnFilters).filter(
    ([, selected]) => selected.length > 0
  );

  return responses.filter((student) => {
    for (const [colId, selectedValues] of activeEntries) {
      const rowTokens = student.tokens[colId] ?? [];
      const effectiveTokens =
        rowTokens.length > 0 ? rowTokens : ['Not specified'];
      const matches = selectedValues.some((sel) =>
        effectiveTokens.includes(sel)
      );
      if (!matches) return false;
    }

    if (query) {
      const haystackParts = [
        student.name,
        student.destinationComment,
        ...Object.values(student.values),
      ];
      const haystack = haystackParts.join(' ').toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function formatComboLabel(options: string[]): string {
  const hasTents = options.includes('Tents');
  const hasRoom4 = options.includes('Room (4 membered)');
  const hasRoom3 = options.includes('Room (3 membered)');

  if (hasTents && hasRoom4 && hasRoom3 && options.length === 3) {
    return 'All three options';
  }
  if (hasTents && hasRoom4 && !hasRoom3 && options.length === 2) {
    return 'Tents + 4-member room';
  }
  if (hasTents && hasRoom3 && !hasRoom4 && options.length === 2) {
    return 'Tents + 3-member room';
  }
  if (hasRoom4 && hasRoom3 && !hasTents && options.length === 2) {
    return '4-member room + 3-member room';
  }
  if (hasTents && options.length === 1) {
    return 'Tents only';
  }
  if (hasRoom4 && options.length === 1) {
    return '4-member room only';
  }
  if (hasRoom3 && options.length === 1) {
    return '3-member room only';
  }
  if (options.length === 0) {
    return 'No selection';
  }
  return options.join(' + ');
}

function computeNumericStats(numbers: number[]): QuestionNumericStats | null {
  if (numbers.length === 0) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, n) => acc + n, 0);
  const mean = Math.round((sum / sorted.length) * 100) / 100;
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? sorted[mid]
      : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;

  return {
    count: sorted.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean,
    median,
    sum: Math.round(sum * 100) / 100,
  };
}

export function buildDynamicFilterDefinitions(
  responses: StudentResponse[],
  schema: SurveySchema
): DynamicFilterDefinition[] {
  const definitions: DynamicFilterDefinition[] = [];

  for (const column of schema.columns) {
    if (!column.isFilterable) continue;

    const counts = new Map<string, number>();
    for (const r of responses) {
      const tokens = r.tokens[column.id] ?? [];
      if (tokens.length === 0) {
        if (column.fieldType === 'date_availability') {
          counts.set('Unknown', (counts.get('Unknown') ?? 0) + 1);
        }
        continue;
      }
      for (const t of tokens) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }

    const options = Array.from(counts.entries())
      .map(([value, count]) => ({
        value,
        label: value,
        count,
      }))
      .sort((a, b) => {
        if (column.fieldType === 'date_availability') {
          const order: Record<string, number> = {
            Available: 0,
            'Not Available': 1,
            Unknown: 2,
          };
          return (order[a.value] ?? 9) - (order[b.value] ?? 9);
        }
        if (column.fieldType === 'yes_no') {
          const order: Record<string, number> = {
            Yes: 0,
            'May be': 1,
            No: 2,
            'Not sure': 3,
          };
          return (order[a.value] ?? 9) - (order[b.value] ?? 9);
        }
        return b.count - a.count || a.label.localeCompare(b.label);
      });

    if (options.length > 0) {
      definitions.push({ column, options });
    }
  }

  return definitions;
}

export function computeQuestionAnalytics(
  responses: StudentResponse[],
  schema: SurveySchema
): QuestionAnalytics[] {
  const total = responses.length;
  const analyzableCols = schema.columns.filter(
    (c) => c.sensitivity !== 'pii' && c.fieldType !== 'identity'
  );

  return analyzableCols.map((column: DiscoveredColumn) => {
    let answeredCount = 0;
    const optionCounts = new Map<string, number>();
    const numericSamples: number[] = [];

    for (const r of responses) {
      const rawVal = (r.values[column.id] ?? '').trim();
      const hasAnswer = rawVal.length > 0;
      if (hasAnswer) {
        answeredCount++;
      }

      if (column.fieldType === 'numeric') {
        const n = r.numericValues[column.id];
        if (n !== null && n !== undefined) {
          numericSamples.push(n);
        }
      }

      const rowTokens = r.tokens[column.id] ?? [];
      if (column.fieldType === 'date_availability') {
        const status = rowTokens[0] ?? 'Unknown';
        optionCounts.set(status, (optionCounts.get(status) ?? 0) + 1);
      } else if (hasAnswer && column.fieldType !== 'free_text') {
        for (const tok of rowTokens) {
          optionCounts.set(tok, (optionCounts.get(tok) ?? 0) + 1);
        }
      }
    }

    const blankCount = Math.max(0, total - answeredCount);
    const options: QuestionOptionStat[] = Array.from(optionCounts.entries())
      .map(([label, count]) => ({
        label,
        count,
        percentage: pct(count, total),
        fillRatePercentage: pct(count, Math.max(answeredCount, 1)),
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

    return {
      column,
      totalResponses: total,
      answeredCount,
      blankCount,
      fillRate: pct(answeredCount, total),
      uniqueOptionCount: options.length,
      options,
      numericStats:
        column.fieldType === 'numeric'
          ? computeNumericStats(numericSamples)
          : null,
    };
  });
}

export function computeAnalytics(
  responses: StudentResponse[],
  schema: SurveySchema = EMPTY_SCHEMA
): DashboardAnalytics {
  const total = responses.length;
  const hasInterestCol = schema.columns.some(
    (c) => c.semanticRole === 'interest'
  );
  const hasDestCol = schema.columns.some(
    (c) => c.semanticRole === 'destinations'
  );
  const hasDay2Col = schema.columns.some((c) => c.semanticRole === 'day2');
  const hasTransportCol = schema.columns.some(
    (c) => c.semanticRole === 'transport'
  );
  const hasAccomCol = schema.columns.some(
    (c) => c.semanticRole === 'accommodation'
  );
  const hasSuggestionCol = schema.columns.some(
    (c) => c.semanticRole === 'suggestion'
  );

  // 1. Interest analysis
  let yesCount = 0;
  let maybeCount = 0;
  let noCount = 0;
  let unknownCount = 0;

  for (const r of responses) {
    if (r.interest === 'Yes') yesCount++;
    else if (r.interest === 'Maybe') maybeCount++;
    else if (r.interest === 'No') noCount++;
    else unknownCount++;
  }

  const interestBreakdown: InterestBreakdownItem[] = [
    {
      label: 'Yes',
      count: yesCount,
      percentage: pct(yesCount, total),
      color: '#16A34A',
    },
    {
      label: 'Maybe',
      count: maybeCount,
      percentage: pct(maybeCount, total),
      color: '#D97706',
    },
    {
      label: 'No',
      count: noCount,
      percentage: pct(noCount, total),
      color: '#64748B',
    },
  ];
  if (unknownCount > 0) {
    interestBreakdown.push({
      label: 'Unknown',
      count: unknownCount,
      percentage: pct(unknownCount, total),
      color: '#64748B',
    });
  }

  // 2. Dynamic Date Availability analysis (0..N discovered date columns)
  const dateCols = schema.dateColumns;
  const dateMetrics: DateMetric[] = dateCols.map((col) => {
    let available = 0;
    let notAvailable = 0;
    let unknown = 0;
    let yesAvailable = 0;
    let maybeAvailable = 0;

    for (const r of responses) {
      const status = r.dates[col.id] ?? 'Unknown';
      if (status === 'Available') {
        available++;
        if (r.interest === 'Yes') yesAvailable++;
        if (r.interest === 'Maybe') maybeAvailable++;
      } else if (status === 'Not Available') {
        notAvailable++;
      } else {
        unknown++;
      }
    }

    return {
      key: col.id,
      label: col.label,
      shortLabel: col.shortLabel,
      available,
      notAvailable,
      unknown,
      yesAvailable,
      maybeAvailable,
      total,
      availabilityPercentage: pct(available, total),
    };
  });

  const mostAvailableDate =
    dateMetrics.length > 0
      ? dateMetrics.reduce((best, curr) =>
          curr.available > best.available ? curr : best
        )
      : null;

  const numWindows = dateCols.length;
  const compatCounts = new Map<number, number>();
  for (let k = 0; k <= numWindows; k++) {
    compatCounts.set(k, 0);
  }

  for (const r of responses) {
    const availCount = dateCols.filter(
      (col) => r.dates[col.id] === 'Available'
    ).length;
    compatCounts.set(availCount, (compatCounts.get(availCount) ?? 0) + 1);
  }

  const compatibility: DateCompatibilityBucket[] = [];
  if (numWindows > 0) {
    for (let k = numWindows; k >= 0; k--) {
      const count = compatCounts.get(k) ?? 0;
      const label =
        k === numWindows
          ? `All ${numWindows} date windows`
          : k === 0
          ? `Unavailable for all ${numWindows}`
          : k === 1
          ? 'Exactly 1 date window'
          : `Exactly ${k} date windows`;
      const description =
        k === numWindows
          ? `Available across every proposed date window (${numWindows}/${numWindows})`
          : k === 0
          ? `Not marked available for any of the ${numWindows} proposed windows`
          : `Available for ${k} out of ${numWindows} proposed date windows`;

      compatibility.push({
        id: k === numWindows ? 'all' : k === 0 ? 'none' : `exact_${k}`,
        availCount: k,
        label,
        description,
        count,
        percentage: pct(count, total),
      });
    }
  }

  // 3. Destinations analysis
  const destMap = new Map<string, StudentResponse[]>();
  let totalDestSelections = 0;

  for (const r of responses) {
    for (const dest of r.destinations) {
      totalDestSelections++;
      const arr = destMap.get(dest);
      if (arr) arr.push(r);
      else destMap.set(dest, [r]);
    }
  }

  const destinationRankings: DestinationMetric[] = Array.from(destMap.entries())
    .map(([name, students]) => ({
      name,
      count: students.length,
      percentage: pct(students.length, total),
      students,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const mostPopularDest = destinationRankings[0] ?? null;
  const leastPopularDest =
    destinationRankings.length > 0
      ? destinationRankings[destinationRankings.length - 1]
      : null;

  // 4. Day 2 preference analysis
  const day2Map = new Map<string, { count: number; isFlexible: boolean }>();
  let day2FlexibleCount = 0;
  let day2SpecificCount = 0;

  for (const r of responses) {
    if (r.day2Flexible) day2FlexibleCount++;
    else if (r.day2 !== 'Not specified') day2SpecificCount++;

    const prev = day2Map.get(r.day2);
    if (prev) prev.count++;
    else day2Map.set(r.day2, { count: 1, isFlexible: r.day2Flexible });
  }

  const day2Rankings: OptionMetric[] = Array.from(day2Map.entries())
    .map(([label, meta]) => ({
      label,
      count: meta.count,
      percentage: pct(meta.count, total),
      isFlexible: meta.isFlexible,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const topDay2Specific =
    day2Rankings.find((d) => !d.isFlexible && d.label !== 'Not specified') ??
    day2Rankings[0] ??
    null;

  // 5. Transport analysis
  const transportMap = new Map<string, { count: number; isFlexible: boolean }>();
  let transportFlexibleCount = 0;
  let transportSpecificCount = 0;

  for (const r of responses) {
    if (r.transportFlexible) transportFlexibleCount++;
    else if (r.transport !== 'Not specified') transportSpecificCount++;

    const prev = transportMap.get(r.transport);
    if (prev) prev.count++;
    else
      transportMap.set(r.transport, {
        count: 1,
        isFlexible: r.transportFlexible,
      });
  }

  const transportRankings: OptionMetric[] = Array.from(transportMap.entries())
    .map(([label, meta]) => ({
      label,
      count: meta.count,
      percentage: pct(meta.count, total),
      isFlexible: meta.isFlexible,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const topSpecificTransport =
    transportRankings.find(
      (t) => !t.isFlexible && t.label !== 'Not specified'
    ) ?? null;

  // 6. Accommodation analysis
  const accomMap = new Map<string, number>();
  const comboMap = new Map<string, { options: string[]; count: number }>();
  let totalAccomSelections = 0;

  for (const r of responses) {
    for (const opt of r.accommodation) {
      totalAccomSelections++;
      accomMap.set(opt, (accomMap.get(opt) ?? 0) + 1);
    }

    const sortedOpts = [...r.accommodation].sort();
    const comboKey = sortedOpts.join(' | ');
    const prevCombo = comboMap.get(comboKey);
    if (prevCombo) prevCombo.count++;
    else comboMap.set(comboKey, { options: sortedOpts, count: 1 });
  }

  const accommodationRankings: OptionMetric[] = Array.from(accomMap.entries())
    .map(([label, count]) => ({
      label,
      count,
      percentage: pct(count, total),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  const accommodationCombos: AccommodationComboMetric[] = Array.from(
    comboMap.values()
  )
    .map((entry) => ({
      label: formatComboLabel(entry.options),
      options: entry.options,
      count: entry.count,
      percentage: pct(entry.count, total),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  // 7. Suggestions summary
  const suggestionItems = responses.filter(
    (r) => r.suggestion.trim().length > 0
  );
  const categoryCounts = ALL_SUGGESTION_CATEGORIES.reduce(
    (acc, cat) => {
      acc[cat] = 0;
      return acc;
    },
    {} as Record<SuggestionCategory, number>
  );

  for (const item of suggestionItems) {
    if (item.suggestionCategory) {
      categoryCounts[item.suggestionCategory] =
        (categoryCounts[item.suggestionCategory] ?? 0) + 1;
    }
  }

  // 8. Generic Question Analytics
  const questions = computeQuestionAnalytics(responses, schema);

  // 9. Deterministic Insights Engine
  const insights: DynamicInsight[] = [];

  if (total > 0) {
    if (mostAvailableDate) {
      const allWindowsCount = compatCounts.get(numWindows) ?? 0;
      insights.push({
        id: 'insight-date',
        title: `${mostAvailableDate.shortLabel} has the highest student availability`,
        explanation: `${mostAvailableDate.available} out of ${total} students marked themselves Available for ${mostAvailableDate.label} (${allWindowsCount} available across all ${numWindows} windows).`,
        metricValue: `${mostAvailableDate.availabilityPercentage}%`,
        metricLabel: `${mostAvailableDate.available} of ${total} available`,
        category: 'dates',
      });
    }

    if (hasInterestCol) {
      insights.push({
        id: 'insight-interest',
        title: `${yesCount + maybeCount} students are open to joining the trip`,
        explanation: `${yesCount} students (${pct(yesCount, total)}%) confirmed "Yes" and ${maybeCount} (${pct(maybeCount, total)}%) responded "May be", while ${noCount} declined.`,
        metricValue: `${pct(yesCount, total)}%`,
        metricLabel: `${yesCount} confirmed Yes`,
        category: 'interest',
      });
    }

    if (mostPopularDest) {
      insights.push({
        id: 'insight-dest',
        title: `${mostPopularDest.name} leads mandatory destination selections`,
        explanation: `Selected by ${mostPopularDest.count} students (${mostPopularDest.percentage}%), averaging ${Math.round((totalDestSelections / total) * 10) / 10} destination picks per student.`,
        metricValue: `${mostPopularDest.percentage}%`,
        metricLabel: `${mostPopularDest.count} selections`,
        category: 'destinations',
      });
    }

    if (hasDay2Col && topDay2Specific) {
      insights.push({
        id: 'insight-day2',
        title: `${topDay2Specific.label} is the top specific Day 2 choice`,
        explanation: `${topDay2Specific.count} students (${topDay2Specific.percentage}%) specifically picked ${topDay2Specific.label}, while ${day2FlexibleCount} (${pct(day2FlexibleCount, total)}%) said anything is fine.`,
        metricValue: `${topDay2Specific.count}`,
        metricLabel: `${topDay2Specific.percentage}% preference`,
        category: 'destinations',
      });
    }

    if (hasTransportCol && topSpecificTransport) {
      insights.push({
        id: 'insight-transport',
        title: `${topSpecificTransport.label} leads among specific vehicle choices`,
        explanation: `${transportFlexibleCount} students (${pct(transportFlexibleCount, total)}%) are flexible ("Anything is fine"), while ${transportSpecificCount} (${pct(transportSpecificCount, total)}%) named a specific transport mode led by ${topSpecificTransport.label} (${topSpecificTransport.count}).`,
        metricValue: `${pct(transportFlexibleCount, total)}%`,
        metricLabel: `${transportFlexibleCount} flexible students`,
        category: 'transport',
      });
    }

    const topAccom = accommodationRankings[0];
    if (hasAccomCol && topAccom) {
      insights.push({
        id: 'insight-accom',
        title: `${topAccom.label} is the most selected accommodation option`,
        explanation: `Chosen by ${topAccom.count} students (${topAccom.percentage}%). The most common combination is "${accommodationCombos[0]?.label ?? topAccom.label}" (${accommodationCombos[0]?.count ?? topAccom.count} students).`,
        metricValue: `${topAccom.percentage}%`,
        metricLabel: `${topAccom.count} selections`,
        category: 'accommodation',
      });
    }

    // Add insights for any custom/newly discovered questions
    const customQuestions = questions.filter(
      (q) => q.column.semanticRole === 'none' && q.answeredCount > 0
    );
    for (const cq of customQuestions.slice(0, 3)) {
      if (cq.numericStats) {
        insights.push({
          id: `insight-custom-${cq.column.id}`,
          title: `${cq.column.shortLabel}: average ${cq.numericStats.mean}`,
          explanation: `Range ${cq.numericStats.min} to ${cq.numericStats.max} across ${cq.answeredCount} responses (${cq.fillRate}% response rate).`,
          metricValue: `${cq.numericStats.mean}`,
          metricLabel: `median ${cq.numericStats.median}`,
          category: 'questions',
        });
      } else if (cq.options[0]) {
        const topOpt = cq.options[0];
        insights.push({
          id: `insight-custom-${cq.column.id}`,
          title: `${cq.column.shortLabel}: "${topOpt.label}" leads`,
          explanation: `${topOpt.count} responses (${topOpt.percentage}%) across ${cq.uniqueOptionCount} detected options.`,
          metricValue: `${topOpt.percentage}%`,
          metricLabel: `${topOpt.count} votes`,
          category: 'questions',
        });
      }
    }
  }

  return {
    totalResponses: total,
    schema,
    questions,
    interest: {
      hasColumn: hasInterestCol,
      yesCount,
      maybeCount,
      noCount,
      unknownCount,
      yesPercentage: pct(yesCount, total),
      maybePercentage: pct(maybeCount, total),
      noPercentage: pct(noCount, total),
      breakdown: interestBreakdown,
    },
    dates: {
      metrics: dateMetrics,
      mostAvailableDate,
      compatibility,
    },
    destinations: {
      hasColumn: hasDestCol,
      rankings: destinationRankings,
      totalSelections: totalDestSelections,
      mostPopular: mostPopularDest,
      leastPopular: leastPopularDest,
      averagePerStudent:
        total > 0 ? Math.round((totalDestSelections / total) * 10) / 10 : 0,
    },
    day2: {
      hasColumn: hasDay2Col,
      rankings: day2Rankings,
      flexibleCount: day2FlexibleCount,
      flexiblePercentage: pct(day2FlexibleCount, total),
      specificCount: day2SpecificCount,
      topOption: topDay2Specific,
    },
    transport: {
      hasColumn: hasTransportCol,
      rankings: transportRankings,
      flexibleCount: transportFlexibleCount,
      flexiblePercentage: pct(transportFlexibleCount, total),
      specificCount: transportSpecificCount,
      specificPercentage: pct(transportSpecificCount, total),
      topSpecificOption: topSpecificTransport,
    },
    accommodation: {
      hasColumn: hasAccomCol,
      rankings: accommodationRankings,
      totalSelections: totalAccomSelections,
      combinations: accommodationCombos,
      mostCommonCombo: accommodationCombos[0] ?? null,
    },
    suggestions: {
      hasColumn: hasSuggestionCol,
      totalWithSuggestions: suggestionItems.length,
      items: suggestionItems,
      categoryCounts,
    },
    insights,
  };
}
