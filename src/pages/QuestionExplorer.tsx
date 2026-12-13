import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Database,
  Eye,
  Filter,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartDrilldownSelection } from '../components/ChartStudentsModal';
import { ChartTooltip } from '../components/ChartTooltip';
import { EmptyState } from '../components/EmptyState';
import { KPICard } from '../components/KPICard';
import type {
  AppTheme,
  ColumnFieldType,
  DashboardAnalytics,
  QuestionAnalytics,
  StudentResponse,
} from '../types/dashboard';

interface QuestionExplorerProps {
  analytics: DashboardAnalytics;
  responses: StudentResponse[];
  theme: AppTheme;
  onSelectStudent: (student: StudentResponse) => void;
  onInspectStudents: (sel: ChartDrilldownSelection) => void;
}

const FIELD_TYPE_LABELS: Record<ColumnFieldType, string> = {
  date_availability: 'Date Availability',
  yes_no: 'Yes / No',
  single_select: 'Single Select',
  multi_select: 'Multi Select',
  categorical: 'Categorical',
  numeric: 'Numeric',
  free_text: 'Free Text',
  identity: 'Identity',
  unknown: 'Unknown / Custom',
};

function matchesQuestionOption(
  student: StudentResponse,
  question: QuestionAnalytics,
  optionLabel: string
): boolean {
  const { column } = question;
  if (optionLabel === 'Not specified') {
    return (student.values[column.id] ?? '').trim() === '';
  }

  if (column.fieldType === 'date_availability') {
    const status = student.dates[column.id] ?? 'Unknown';
    if (optionLabel === 'Unspecified') return status === 'Unknown';
    return status === optionLabel;
  }

  if (column.fieldType === 'multi_select') {
    const tokens = student.tokens[column.id] ?? [];
    return tokens.includes(optionLabel);
  }

  const raw = (student.values[column.id] ?? '').trim();
  if (!raw) return false;

  if (column.fieldType === 'yes_no') {
    const lower = raw.toLowerCase();
    const normalized =
      lower === 'yes' || lower === 'y'
        ? 'Yes'
        : lower.startsWith('may') || lower === 'not sure'
        ? 'May be'
        : lower === 'no' || lower === 'n'
        ? 'No'
        : raw;
    return normalized === optionLabel;
  }

  return raw === optionLabel;
}

function truncateAxisLabel(label: string, max = 22): string {
  if (label.length <= max) return label;
  return `${label.slice(0, max - 1)}…`;
}

export const QuestionExplorer: React.FC<QuestionExplorerProps> = ({
  analytics,
  responses,
  theme,
  onSelectStudent,
  onInspectStudents,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<ColumnFieldType | 'all'>('all');
  const [expandedQuestionIds, setExpandedQuestionIds] = useState<Set<string>>(
    () => new Set()
  );
  const [rowSearchByCol, setRowSearchByCol] = useState<Record<string, string>>({});

  const isDark = theme === 'dark';
  const isBlue = theme === 'blue';

  const tickColor = isDark ? '#a7f3d0' : isBlue ? '#1e3a8a' : '#065f46';
  const gridStroke = isDark ? '#064e3b' : isBlue ? '#bfdbfe' : '#a7f3d0';
  const labelColor = isDark ? '#6ee7b7' : isBlue ? '#1d4ed8' : '#047857';
  const palette = isBlue
    ? ['#2563EB', '#0EA5E9', '#16A34A', '#EAB308', '#1D4ED8', '#0284C7']
    : ['#059669', '#0D9488', '#16A34A', '#14B8A6', '#D97706', '#0284C7'];

  const availableTypes = useMemo(() => {
    const counts = new Map<ColumnFieldType, number>();
    for (const q of analytics.questions) {
      counts.set(q.column.fieldType, (counts.get(q.column.fieldType) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [analytics.questions]);

  const filteredQuestions = useMemo(() => {
    const qLower = searchQuery.trim().toLowerCase();
    return analytics.questions.filter((item) => {
      if (selectedType !== 'all' && item.column.fieldType !== selectedType) {
        return false;
      }
      if (!qLower) return true;
      if (item.column.label.toLowerCase().includes(qLower)) return true;
      if (item.column.originalHeader.toLowerCase().includes(qLower)) return true;
      if (FIELD_TYPE_LABELS[item.column.fieldType].toLowerCase().includes(qLower)) {
        return true;
      }
      return item.options.some((opt) =>
        opt.label.toLowerCase().includes(qLower)
      );
    });
  }, [analytics.questions, searchQuery, selectedType]);

  const toggleExpandResponses = (colId: string) => {
    setExpandedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) next.delete(colId);
      else next.add(colId);
      return next;
    });
  };

  if (analytics.questions.length === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        title="No survey questions discovered yet"
        description="Sync a spreadsheet with response columns to automatically analyze every question."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KPICard
          title="Discovered Questions"
          value={analytics.questions.length}
          subtitle="Auto-detected from live sheet headers"
          icon={ClipboardList}
          tone="success"
        />
        <KPICard
          title="Filtered Responses"
          value={analytics.totalResponses}
          subtitle="Applied to all question distributions"
          icon={Database}
          tone="neutral"
        />
        <KPICard
          title="Detected Field Types"
          value={availableTypes.length}
          subtitle="Dates, selects, numeric, text & custom"
          icon={Filter}
          tone="accent"
        />
        <KPICard
          title="PII Columns Stripped"
          value={analytics.schema.excludedPiiCount}
          subtitle="Emails, phones & timestamps protected"
          icon={ShieldCheck}
          tone="warning"
        />
      </div>

      {/* Search & Field Type Filter Toolbar */}
      <section className="araku-card-hover rounded-xl border border-emerald-900/10 bg-white p-4 shadow-xs blue:border-blue-200 dark:border-emerald-800/50 dark:bg-[#0e1e1a]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-emerald-700/50 blue:text-blue-500/70 dark:text-emerald-400/50"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any question header, option, or field type..."
              aria-label="Search discovered questions"
              className="h-9 w-full rounded-lg border border-emerald-900/15 bg-[#f6fbf8] pl-8 pr-3 text-xs text-emerald-950 placeholder:text-emerald-700/45 focus:border-emerald-600 focus:bg-white focus:outline-none blue:border-blue-200 blue:bg-blue-50/50 blue:text-slate-900 blue:placeholder:text-slate-400 blue:focus:border-blue-600 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100"
            />
          </div>

          <span className="araku-num text-xs text-emerald-800/75 blue:text-slate-600 dark:text-emerald-300/75">
            Showing <strong className="font-semibold">{filteredQuestions.length}</strong> of{' '}
            <strong className="font-semibold">{analytics.questions.length}</strong> questions
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedType('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
              selectedType === 'all'
                ? 'bg-emerald-600 text-white shadow-xs blue:bg-blue-600'
                : 'border border-emerald-900/15 bg-white text-emerald-900 hover:bg-emerald-50 blue:border-blue-200 blue:text-blue-900 blue:hover:bg-blue-50 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-200 dark:hover:bg-emerald-900/40'
            }`}
          >
            All Questions ({analytics.questions.length})
          </button>

          {availableTypes.map(([type, count]) => (
            <button
              key={type}
              type="button"
              onClick={() => setSelectedType(type)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap ${
                selectedType === type
                  ? 'bg-emerald-600 text-white shadow-xs blue:bg-blue-600'
                  : 'border border-emerald-900/15 bg-white text-emerald-900 hover:bg-emerald-50 blue:border-blue-200 blue:text-blue-900 blue:hover:bg-blue-50 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-200 dark:hover:bg-emerald-900/40'
              }`}
            >
              {FIELD_TYPE_LABELS[type]} ({count})
            </button>
          ))}
        </div>
      </section>

      {/* Discovered Questions List */}
      {filteredQuestions.length === 0 ? (
        <EmptyState
          title="No questions match your search"
          description="Clear the question search or select a different field type filter."
          actionLabel="Show All Questions"
          onAction={() => {
            setSearchQuery('');
            setSelectedType('all');
          }}
        />
      ) : (
        <div className="space-y-5">
          {filteredQuestions.map((question) => {
            const { column, answeredCount, totalResponses, fillRate, options, numericStats } =
              question;
            const isExpanded = expandedQuestionIds.has(column.id);
            const chartOptions = options.slice(0, 12);
            const useHorizontalBar =
              chartOptions.length > 4 ||
              chartOptions.some((o) => o.label.length > 14);
            const chartHeight = useHorizontalBar
              ? Math.max(190, chartOptions.length * 32)
              : 220;
            const rowFilter = (rowSearchByCol[column.id] ?? '').trim().toLowerCase();

            const matchingRows = responses.filter((r) => {
              if (!rowFilter) return true;
              const rawVal = (r.values[column.id] ?? '').toLowerCase();
              return (
                r.name.toLowerCase().includes(rowFilter) ||
                rawVal.includes(rowFilter)
              );
            });

            return (
              <article
                key={column.id}
                className="araku-card-hover rounded-xl border border-emerald-900/10 bg-white p-5 shadow-xs blue:border-blue-200 dark:border-emerald-800/50 dark:bg-[#0e1e1a]"
              >
                {/* Question Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-emerald-900/10 pb-3.5 blue:border-blue-100 dark:border-emerald-800/45">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-bold text-emerald-950 blue:text-blue-950 dark:text-emerald-50">
                      {column.label}
                    </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-emerald-800/75 blue:text-slate-600 dark:text-emerald-300/75">
                      <span className="font-semibold text-emerald-700 blue:text-blue-700 dark:text-emerald-400">
                        {FIELD_TYPE_LABELS[column.fieldType]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="araku-num">
                        {answeredCount}/{totalResponses} answered ({fillRate}%)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="araku-num">
                        {question.uniqueOptionCount} unique value
                        {question.uniqueOptionCount === 1 ? '' : 's'}
                      </span>
                      {column.cleanHeader !== column.label && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-md text-[11px] opacity-80">
                            Header: {column.cleanHeader}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleExpandResponses(column.id)}
                    aria-expanded={isExpanded}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-900/15 bg-white px-3 text-xs font-medium text-emerald-900 transition-colors hover:border-emerald-400 hover:bg-emerald-50 whitespace-nowrap shrink-0 blue:border-blue-200 blue:text-blue-900 blue:hover:bg-blue-50 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100 dark:hover:bg-emerald-900/40"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>
                      {isExpanded
                        ? 'Hide Individual Responses'
                        : `Individual Responses (${responses.length})`}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                {/* Numeric Stats (when fieldType === numeric) */}
                {numericStats && (
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-emerald-900/10 bg-[#f6fbf8] px-3 py-2.5 blue:border-blue-100 blue:bg-blue-50/50 dark:border-emerald-800/50 dark:bg-[#071310]">
                      <span className="block text-[11px] text-emerald-800/70 blue:text-slate-500 dark:text-emerald-300/70">
                        Minimum
                      </span>
                      <span className="araku-num mt-0.5 block text-base font-bold text-emerald-950 blue:text-blue-950 dark:text-emerald-50">
                        {numericStats.min.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="rounded-lg border border-emerald-900/10 bg-[#f6fbf8] px-3 py-2.5 blue:border-blue-100 blue:bg-blue-50/50 dark:border-emerald-800/50 dark:bg-[#071310]">
                      <span className="block text-[11px] text-emerald-800/70 blue:text-slate-500 dark:text-emerald-300/70">
                        Mean (Average)
                      </span>
                      <span className="araku-num mt-0.5 block text-base font-bold text-emerald-700 blue:text-blue-700 dark:text-emerald-400">
                        {numericStats.mean.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="rounded-lg border border-emerald-900/10 bg-[#f6fbf8] px-3 py-2.5 blue:border-blue-100 blue:bg-blue-50/50 dark:border-emerald-800/50 dark:bg-[#071310]">
                      <span className="block text-[11px] text-emerald-800/70 blue:text-slate-500 dark:text-emerald-300/70">
                        Median
                      </span>
                      <span className="araku-num mt-0.5 block text-base font-bold text-emerald-950 blue:text-blue-950 dark:text-emerald-50">
                        {numericStats.median.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="rounded-lg border border-emerald-900/10 bg-[#f6fbf8] px-3 py-2.5 blue:border-blue-100 blue:bg-blue-50/50 dark:border-emerald-800/50 dark:bg-[#071310]">
                      <span className="block text-[11px] text-emerald-800/70 blue:text-slate-500 dark:text-emerald-300/70">
                        Maximum
                      </span>
                      <span className="araku-num mt-0.5 block text-base font-bold text-emerald-950 blue:text-blue-950 dark:text-emerald-50">
                        {numericStats.max.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                )}

                {/* Chart + Option Distribution */}
                {chartOptions.length > 0 && column.fieldType !== 'free_text' ? (
                  <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
                    <div className="lg:col-span-7" style={{ height: `${chartHeight}px` }}>
                      <ResponsiveContainer width="100%" height="100%">
                        {useHorizontalBar ? (
                          <BarChart
                            data={chartOptions}
                            layout="vertical"
                            margin={{ top: 4, right: 44, left: 6, bottom: 4 }}
                          >
                            <CartesianGrid
                              strokeDasharray="3 3"
                              horizontal={false}
                              stroke={gridStroke}
                              className="dark:opacity-35"
                            />
                            <XAxis
                              type="number"
                              allowDecimals={false}
                              tick={{ fontSize: 11, fill: tickColor }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <YAxis
                              type="category"
                              dataKey="label"
                              width={140}
                              tickFormatter={(val: string) => truncateAxisLabel(val)}
                              tick={{ fontSize: 11, fill: tickColor }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <Tooltip
                              cursor={false}
                              content={
                                <ChartTooltip
                                  theme={theme}
                                  formatValue={(val, item) => {
                                    const pct =
                                      (item?.payload?.percentage as number | undefined) ?? 0;
                                    return `${val ?? 0} students (${pct}%)`;
                                  }}
                                />
                              }
                            />
                            <Bar
                              dataKey="count"
                              radius={[0, 5, 5, 0]}
                              maxBarSize={22}
                              cursor="pointer"
                              onClick={(_entry, index) => {
                                const opt = chartOptions[index];
                                if (!opt) return;
                                const students = responses.filter((r) =>
                                  matchesQuestionOption(r, question, opt.label)
                                );
                                onInspectStudents({
                                  title: `${column.shortLabel}: ${opt.label}`,
                                  subtitle: `${opt.count} students (${opt.percentage}%)`,
                                  students,
                                });
                              }}
                            >
                              {chartOptions.map((opt, idx) => (
                                <Cell
                                  key={opt.label}
                                  fill={palette[idx % palette.length]}
                                />
                              ))}
                              <LabelList
                                dataKey="count"
                                position="right"
                                style={{ fontSize: 11, fontWeight: 700, fill: labelColor }}
                              />
                            </Bar>
                          </BarChart>
                        ) : (
                          <BarChart
                            data={chartOptions}
                            margin={{ top: 20, right: 12, left: -12, bottom: 4 }}
                          >
                            <CartesianGrid
                              strokeDasharray="3 3"
                              vertical={false}
                              stroke={gridStroke}
                              className="dark:opacity-35"
                            />
                            <XAxis
                              dataKey="label"
                              tickFormatter={(val: string) => truncateAxisLabel(val, 16)}
                              tick={{ fontSize: 11, fill: tickColor }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <YAxis
                              allowDecimals={false}
                              tick={{ fontSize: 11, fill: tickColor }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <Tooltip
                              cursor={false}
                              content={
                                <ChartTooltip
                                  theme={theme}
                                  formatValue={(val, item) => {
                                    const pct =
                                      (item?.payload?.percentage as number | undefined) ?? 0;
                                    return `${val ?? 0} students (${pct}%)`;
                                  }}
                                />
                              }
                            />
                            <Bar
                              dataKey="count"
                              radius={[5, 5, 0, 0]}
                              maxBarSize={48}
                              cursor="pointer"
                              onClick={(_entry, index) => {
                                const opt = chartOptions[index];
                                if (!opt) return;
                                const students = responses.filter((r) =>
                                  matchesQuestionOption(r, question, opt.label)
                                );
                                onInspectStudents({
                                  title: `${column.shortLabel}: ${opt.label}`,
                                  subtitle: `${opt.count} students (${opt.percentage}%)`,
                                  students,
                                });
                              }}
                            >
                              {chartOptions.map((opt, idx) => (
                                <Cell
                                  key={opt.label}
                                  fill={palette[idx % palette.length]}
                                />
                              ))}
                              <LabelList
                                dataKey="count"
                                position="top"
                                style={{ fontSize: 11, fontWeight: 700, fill: labelColor }}
                              />
                            </Bar>
                          </BarChart>
                        )}
                      </ResponsiveContainer>
                    </div>

                    <div className="space-y-2 lg:col-span-5 max-h-64 overflow-y-auto pr-1">
                      {options.map((opt, idx) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => {
                            const students = responses.filter((r) =>
                              matchesQuestionOption(r, question, opt.label)
                            );
                            onInspectStudents({
                              title: `${column.shortLabel}: ${opt.label}`,
                              subtitle: `${opt.count} students (${opt.percentage}%)`,
                              students,
                            });
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-emerald-900/10 bg-[#f6fbf8] px-3 py-2 text-left text-xs transition-all hover:border-emerald-400 hover:bg-emerald-50 blue:border-blue-100 blue:bg-blue-50/50 blue:hover:border-blue-400 blue:hover:bg-blue-50 dark:border-emerald-800/50 dark:bg-[#071310] dark:hover:border-emerald-600"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-sm"
                              style={{
                                backgroundColor: palette[idx % palette.length],
                              }}
                            />
                            <span className="truncate font-medium text-emerald-950 blue:text-slate-800 dark:text-emerald-100">
                              {opt.label}
                            </span>
                          </div>
                          <span className="araku-num shrink-0 font-semibold text-emerald-900 blue:text-blue-900 dark:text-emerald-100">
                            {opt.count} ({opt.percentage}%)
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 rounded-lg border border-emerald-900/10 bg-[#f6fbf8] px-3.5 py-3 text-xs text-emerald-800/80 blue:border-blue-100 blue:bg-blue-50/50 blue:text-slate-600 dark:border-emerald-800/45 dark:bg-[#071310] dark:text-emerald-300/80">
                    {answeredCount > 0 ? (
                      <span>
                        Free-text / open-ended field with{' '}
                        <strong className="araku-num">{answeredCount}</strong> written
                        responses. Expand Individual Responses to inspect every entry.
                      </span>
                    ) : (
                      <span>No non-empty responses recorded in this selection yet.</span>
                    )}
                  </div>
                )}

                {/* Expandable Individual Responses Table */}
                {isExpanded && (
                  <div className="mt-4 border-t border-emerald-900/10 pt-4 blue:border-blue-100 dark:border-emerald-800/45">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-950 blue:text-blue-950 dark:text-emerald-100">
                        Individual Responses ({matchingRows.length})
                      </span>
                      <input
                        type="search"
                        value={rowSearchByCol[column.id] ?? ''}
                        onChange={(e) =>
                          setRowSearchByCol((prev) => ({
                            ...prev,
                            [column.id]: e.target.value,
                          }))
                        }
                        placeholder="Filter by student or answer..."
                        className="h-8 w-56 rounded-lg border border-emerald-900/15 bg-white px-2.5 text-xs text-emerald-950 focus:border-emerald-600 focus:outline-none blue:border-blue-200 dark:border-emerald-800/55 dark:bg-[#071310] dark:text-emerald-100"
                      />
                    </div>

                    <div className="max-h-72 overflow-y-auto rounded-lg border border-emerald-900/10 blue:border-blue-100 dark:border-emerald-800/45">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 bg-[#f6fbf8] text-emerald-800/75 blue:bg-blue-50 blue:text-blue-900 dark:bg-[#071310] dark:text-emerald-300/80">
                          <tr className="border-b border-emerald-900/10 blue:border-blue-100 dark:border-emerald-800/45">
                            <th className="px-3 py-2 font-medium w-14">#</th>
                            <th className="px-3 py-2 font-medium">Student</th>
                            <th className="px-3 py-2 font-medium">Recorded Response</th>
                            <th className="px-3 py-2 text-right font-medium w-20">
                              Profile
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-emerald-900/10 blue:divide-blue-100 dark:divide-emerald-800/40">
                          {matchingRows.map((student) => {
                            const rawVal = (student.values[column.id] ?? '').trim();
                            return (
                              <tr
                                key={student.id}
                                className="hover:bg-emerald-50/70 blue:hover:bg-blue-50/60 dark:hover:bg-emerald-900/25"
                              >
                                <td className="px-3 py-2 araku-num text-emerald-700/70 blue:text-slate-500">
                                  #{student.rowNumber}
                                </td>
                                <td className="px-3 py-2 font-medium text-emerald-950 whitespace-nowrap blue:text-slate-900 dark:text-emerald-100">
                                  {student.name}
                                </td>
                                <td className="px-3 py-2 text-emerald-900/90 blue:text-slate-700 dark:text-emerald-200">
                                  {rawVal ? (
                                    <span className="whitespace-pre-wrap">{rawVal}</span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => onSelectStudent(student)}
                                    className="font-semibold text-emerald-700 hover:underline blue:text-blue-600 dark:text-emerald-400"
                                  >
                                    View
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
