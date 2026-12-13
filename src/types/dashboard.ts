export type AppTheme = 'light' | 'blue' | 'dark';

export type PageId =
  | 'overview'
  | 'explorer'
  | 'places'
  | 'dates'
  | 'destinations'
  | 'travel'
  | 'voices'
  | 'responses';

export type InterestStatus = 'Yes' | 'Maybe' | 'No' | 'Unknown';

export type AvailabilityStatus = 'Available' | 'Not Available' | 'Unknown';

export type SuggestionCategory =
  | 'Destination feedback'
  | 'Travel planning'
  | 'Transportation'
  | 'Accommodation'
  | 'Food and restaurants'
  | 'Attendance and participation'
  | 'Budget'
  | 'General suggestions';

export type ColumnFieldType =
  | 'date_availability'
  | 'yes_no'
  | 'single_select'
  | 'multi_select'
  | 'categorical'
  | 'numeric'
  | 'free_text'
  | 'identity'
  | 'unknown';

export type ColumnSensitivity = 'none' | 'identity' | 'pii';

export type SemanticRole =
  | 'interest'
  | 'date_availability'
  | 'destinations'
  | 'day2'
  | 'transport'
  | 'accommodation'
  | 'suggestion'
  | 'name'
  | 'none';

export interface DiscoveredColumn {
  id: string;
  index: number;
  originalHeader: string;
  cleanHeader: string;
  label: string;
  shortLabel: string;
  fieldType: ColumnFieldType;
  sensitivity: ColumnSensitivity;
  semanticRole: SemanticRole;
  nonEmptyCount: number;
  uniqueCount: number;
  isFilterable: boolean;
}

export interface SurveySchema {
  signature: string;
  columns: DiscoveredColumn[];
  excludedSensitiveColumns: string[];
  excludedPiiCount: number;
  dateColumns: DiscoveredColumn[];
}

export type DateAvailabilityMap = Record<string, AvailabilityStatus>;

export interface StudentResponse {
  id: string;
  rowNumber: number;
  name: string;
  values: Record<string, string>;
  tokens: Record<string, string[]>;
  numericValues: Record<string, number | null>;
  interest: InterestStatus;
  interestRaw: string;
  dates: DateAvailabilityMap;
  datesRaw: Record<string, string>;
  destinations: string[];
  destinationComment: string;
  destinationsRaw: string;
  day2: string;
  day2Raw: string;
  day2Flexible: boolean;
  transport: string;
  transportRaw: string;
  transportFlexible: boolean;
  accommodation: string[];
  accommodationRaw: string;
  suggestion: string;
  suggestionCategory: SuggestionCategory | null;
}

export interface FilterState {
  search: string;
  columnFilters: Record<string, string[]>;
}

export interface DynamicFilterOption {
  value: string;
  label: string;
  count: number;
}

export interface DynamicFilterDefinition {
  column: DiscoveredColumn;
  options: DynamicFilterOption[];
}

export interface SheetConfig {
  url: string;
  spreadsheetId: string;
  gid: string;
}

export type ConnectionStatus = 'idle' | 'syncing' | 'connected' | 'error';

export interface InterestBreakdownItem {
  label: InterestStatus;
  count: number;
  percentage: number;
  color: string;
}

export interface DateMetric {
  key: string;
  label: string;
  shortLabel: string;
  available: number;
  notAvailable: number;
  unknown: number;
  yesAvailable?: number;
  maybeAvailable?: number;
  total: number;
  availabilityPercentage: number;
}

export interface DateCompatibilityBucket {
  id: string;
  availCount: number;
  label: string;
  description: string;
  count: number;
  percentage: number;
}

export interface DestinationMetric {
  name: string;
  count: number;
  percentage: number;
  students: StudentResponse[];
}

export interface OptionMetric {
  label: string;
  count: number;
  percentage: number;
  isFlexible?: boolean;
}

export interface AccommodationComboMetric {
  label: string;
  options: string[];
  count: number;
  percentage: number;
}

export interface DynamicInsight {
  id: string;
  title: string;
  explanation: string;
  metricValue: string;
  metricLabel: string;
  category:
    | 'dates'
    | 'interest'
    | 'destinations'
    | 'transport'
    | 'accommodation'
    | 'voices'
    | 'questions';
}

export interface QuestionOptionStat {
  label: string;
  count: number;
  percentage: number;
  fillRatePercentage: number;
}

export interface QuestionNumericStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  median: number;
  sum: number;
}

export interface QuestionAnalytics {
  column: DiscoveredColumn;
  totalResponses: number;
  answeredCount: number;
  blankCount: number;
  fillRate: number;
  uniqueOptionCount: number;
  options: QuestionOptionStat[];
  numericStats: QuestionNumericStats | null;
}

export interface DashboardAnalytics {
  totalResponses: number;
  schema: SurveySchema;
  questions: QuestionAnalytics[];
  interest: {
    hasColumn: boolean;
    yesCount: number;
    maybeCount: number;
    noCount: number;
    unknownCount: number;
    yesPercentage: number;
    maybePercentage: number;
    noPercentage: number;
    breakdown: InterestBreakdownItem[];
  };
  dates: {
    metrics: DateMetric[];
    mostAvailableDate: DateMetric | null;
    compatibility: DateCompatibilityBucket[];
  };
  destinations: {
    hasColumn: boolean;
    rankings: DestinationMetric[];
    totalSelections: number;
    mostPopular: DestinationMetric | null;
    leastPopular: DestinationMetric | null;
    averagePerStudent: number;
  };
  day2: {
    hasColumn: boolean;
    rankings: OptionMetric[];
    flexibleCount: number;
    flexiblePercentage: number;
    specificCount: number;
    topOption: OptionMetric | null;
  };
  transport: {
    hasColumn: boolean;
    rankings: OptionMetric[];
    flexibleCount: number;
    flexiblePercentage: number;
    specificCount: number;
    specificPercentage: number;
    topSpecificOption: OptionMetric | null;
  };
  accommodation: {
    hasColumn: boolean;
    rankings: OptionMetric[];
    totalSelections: number;
    combinations: AccommodationComboMetric[];
    mostCommonCombo: AccommodationComboMetric | null;
  };
  suggestions: {
    hasColumn: boolean;
    totalWithSuggestions: number;
    items: StudentResponse[];
    categoryCounts: Record<SuggestionCategory, number>;
  };
  insights: DynamicInsight[];
}
