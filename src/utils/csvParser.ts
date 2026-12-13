import Papa from 'papaparse';
import type {
  AvailabilityStatus,
  DiscoveredColumn,
  InterestStatus,
  StudentResponse,
  SurveySchema,
} from '../types/dashboard.ts';
import {
  discoverSchema,
  parseNumericCell,
  validateSchema,
} from './columnDetector.ts';
import { parseDestinationsCell } from './destinationParser.ts';
import { categorizeSuggestion } from './suggestionAnalyzer.ts';

function normalizeSpace(val: string): string {
  return val.replace(/\s+/g, ' ').trim();
}

export function normalizeInterestValue(raw: string): InterestStatus {
  const norm = normalizeSpace(raw).toLowerCase();
  if (norm === 'yes' || norm === 'y') return 'Yes';
  if (norm === 'may be' || norm === 'maybe' || norm === 'may-be') return 'Maybe';
  if (norm === 'no' || norm === 'n') return 'No';
  return 'Unknown';
}

export function normalizeAvailabilityValue(raw: string): AvailabilityStatus {
  const norm = normalizeSpace(raw).toLowerCase();
  if (norm === 'available') return 'Available';
  if (
    norm === 'not available' ||
    norm === 'unavailable' ||
    norm === 'not_available' ||
    norm === 'not-available'
  ) {
    return 'Not Available';
  }
  return 'Unknown';
}

function normalizeYesNoToken(raw: string): string {
  const norm = normalizeSpace(raw).toLowerCase();
  if (norm === 'yes' || norm === 'y') return 'Yes';
  if (norm === 'may be' || norm === 'maybe' || norm === 'may-be') return 'May be';
  if (norm === 'no' || norm === 'n') return 'No';
  if (norm === 'not sure') return 'Not sure';
  return normalizeSpace(raw) || 'Unknown';
}

function normalizeDay2(raw: string): { value: string; isFlexible: boolean } {
  const cleaned = normalizeSpace(raw);
  if (!cleaned) return { value: 'Not specified', isFlexible: false };
  const lower = cleaned.toLowerCase();

  if (lower.includes('vanajangi') || lower.includes('vanjangi')) {
    return { value: 'Vanajangi', isFlexible: false };
  }
  if (lower.includes('lambasinghi') || lower.includes('lambasingi')) {
    return { value: 'Lambasinghi', isFlexible: false };
  }
  if (lower.includes('balda')) {
    return { value: 'Balda Caves', isFlexible: false };
  }
  if (lower.includes('any thing is fine') || lower.includes('anything is fine')) {
    return { value: 'Anything is fine', isFlexible: true };
  }

  return { value: cleaned, isFlexible: false };
}

function normalizeTransport(raw: string): { value: string; isFlexible: boolean } {
  const cleaned = normalizeSpace(raw)
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')');
  if (!cleaned) return { value: 'Not specified', isFlexible: false };
  const lower = cleaned.toLowerCase();

  if (lower.includes('any thing is fine') || lower.includes('anything is fine')) {
    return { value: 'Anything is fine', isFlexible: true };
  }
  if (lower.includes('bus') && lower.includes('40')) {
    return { value: 'Bus (40 seater)', isFlexible: false };
  }
  if (lower.includes('tempo') && lower.includes('17')) {
    return { value: 'Tempo (17 seater)', isFlexible: false };
  }
  if (lower.includes('train')) {
    return { value: 'Train (half day gets wasted)', isFlexible: false };
  }

  return { value: cleaned, isFlexible: false };
}

function normalizeAccommodation(raw: string): string[] {
  const cleaned = normalizeSpace(raw);
  if (!cleaned) return [];

  const parts = cleaned
    .split(',')
    .map((p) => normalizeSpace(p).replace(/\(\s+/g, '(').replace(/\s+\)/g, ')'))
    .filter(Boolean);

  const unique = new Set<string>();
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'tents' || lower === 'tent') {
      unique.add('Tents');
    } else if (lower.includes('room') && lower.includes('4')) {
      unique.add('Room (4 membered)');
    } else if (lower.includes('room') && lower.includes('3')) {
      unique.add('Room (3 membered)');
    } else {
      unique.add(part);
    }
  }

  return Array.from(unique);
}

function parseGenericMultiSelect(raw: string): string[] {
  const cleaned = normalizeSpace(raw);
  if (!cleaned) return [];

  const parts = cleaned
    .split(/[,;]/)
    .map((p) => normalizeSpace(p))
    .filter(Boolean);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const words = part.split(/\s+/).length;
    if (part.length > 52 || words > 7 || /[.!?]/.test(part)) {
      continue;
    }
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(part);
    }
  }

  // If everything looked unusual, preserve the trimmed cell as a single token
  if (out.length === 0) {
    return [cleaned];
  }
  return out;
}

function extractColumnTokens(
  col: DiscoveredColumn,
  rawCell: string,
  semanticDestinations: string[] | null,
  semanticAccom: string[] | null,
  semanticDay2: string | null,
  semanticTransport: string | null
): string[] {
  const trimmed = rawCell.trim();
  if (!trimmed) return [];

  if (col.semanticRole === 'destinations' && semanticDestinations) {
    return semanticDestinations;
  }
  if (col.semanticRole === 'accommodation' && semanticAccom) {
    return semanticAccom;
  }
  if (col.semanticRole === 'day2' && semanticDay2) {
    return [semanticDay2];
  }
  if (col.semanticRole === 'transport' && semanticTransport) {
    return [semanticTransport];
  }

  if (col.fieldType === 'date_availability') {
    return [normalizeAvailabilityValue(trimmed)];
  }
  if (col.fieldType === 'yes_no') {
    return [normalizeYesNoToken(trimmed)];
  }
  if (col.fieldType === 'multi_select') {
    return parseGenericMultiSelect(trimmed);
  }
  if (col.fieldType === 'numeric') {
    const num = parseNumericCell(trimmed);
    return [num !== null ? String(num) : normalizeSpace(trimmed)];
  }
  if (col.fieldType === 'free_text') {
    return [trimmed.replace(/^\n+|\n+$/g, '')];
  }
  return [normalizeSpace(trimmed)];
}

export interface ParsedSheetResult {
  responses: StudentResponse[];
  schema: SurveySchema;
}

export function parseSurveyCsv(csvText: string): ParsedSheetResult {
  const parsed = Papa.parse<string[]>(csvText, {
    header: false,
    skipEmptyLines: false,
  });

  if (parsed.errors && parsed.errors.length > 0) {
    const fatalError = parsed.errors.find(
      (e) => e.type === 'Quotes' || e.type === 'FieldMismatch'
    );
    if (fatalError && parsed.data.length === 0) {
      throw new Error('Could not parse the spreadsheet CSV format cleanly.');
    }
  }

  const rows = parsed.data;
  if (!rows || rows.length === 0) {
    throw new Error('The spreadsheet contains no rows.');
  }

  const headerIndex = rows.findIndex((r) =>
    r.some((cell) => normalizeSpace(cell ?? '').length > 0)
  );
  if (headerIndex === -1) {
    throw new Error('No column headers were found in the spreadsheet.');
  }

  const headerRow = rows[headerIndex];
  const candidateRows = rows.slice(headerIndex + 1).filter((r) =>
    Boolean(r && r.some((cell) => normalizeSpace(cell ?? '').length > 0))
  );

  const schema = discoverSchema(headerRow, candidateRows);
  validateSchema(schema);

  const nameCol = schema.columns.find((c) => c.semanticRole === 'name') ?? null;
  const interestCol =
    schema.columns.find((c) => c.semanticRole === 'interest') ?? null;
  const destCol =
    schema.columns.find((c) => c.semanticRole === 'destinations') ?? null;
  const day2Col = schema.columns.find((c) => c.semanticRole === 'day2') ?? null;
  const transportCol =
    schema.columns.find((c) => c.semanticRole === 'transport') ?? null;
  const accomCol =
    schema.columns.find((c) => c.semanticRole === 'accommodation') ?? null;
  const suggestionCol =
    schema.columns.find((c) => c.semanticRole === 'suggestion') ?? null;

  const responses: StudentResponse[] = [];
  let responseOrder = 0;

  for (const row of candidateRows) {
    // Check if row has content in at least one analyzable column
    const hasContent = schema.columns.some((col) => {
      const val = col.index < row.length ? row[col.index] ?? '' : '';
      return normalizeSpace(val).length > 0;
    });
    if (!hasContent) continue;

    responseOrder += 1;

    const getColRaw = (col: DiscoveredColumn | null): string => {
      if (!col || col.index < 0 || col.index >= row.length) return '';
      return row[col.index] ?? '';
    };

    const nameRaw = getColRaw(nameCol);
    const interestRaw = getColRaw(interestCol);
    const destRaw = getColRaw(destCol);
    const day2Raw = getColRaw(day2Col);
    const transportRaw = getColRaw(transportCol);
    const accomRaw = getColRaw(accomCol);
    const suggestionRaw = getColRaw(suggestionCol);

    const parsedDest = parseDestinationsCell(destRaw);
    const day2Norm = normalizeDay2(day2Raw);
    const transportNorm = normalizeTransport(transportRaw);
    const accomList = normalizeAccommodation(accomRaw);

    const hasSuggestion = suggestionRaw.trim().length > 0;
    const suggestionText = hasSuggestion
      ? suggestionRaw.replace(/^\n+|\n+$/g, '')
      : '';

    const values: Record<string, string> = {};
    const tokens: Record<string, string[]> = {};
    const numericValues: Record<string, number | null> = {};
    const dates: Record<string, AvailabilityStatus> = {};
    const datesRaw: Record<string, string> = {};

    for (const col of schema.columns) {
      const rawCell = getColRaw(col);
      const preserved =
        col.fieldType === 'free_text'
          ? rawCell.replace(/^\n+|\n+$/g, '')
          : normalizeSpace(rawCell);

      values[col.id] = preserved;

      if (col.fieldType === 'date_availability') {
        const status = normalizeAvailabilityValue(rawCell);
        dates[col.id] = status;
        datesRaw[col.id] = normalizeSpace(rawCell);
      }

      if (col.fieldType === 'numeric') {
        numericValues[col.id] = parseNumericCell(rawCell);
      }

      tokens[col.id] = extractColumnTokens(
        col,
        rawCell,
        col.semanticRole === 'destinations' ? parsedDest.destinations : null,
        col.semanticRole === 'accommodation' ? accomList : null,
        col.semanticRole === 'day2' ? day2Norm.value : null,
        col.semanticRole === 'transport' ? transportNorm.value : null
      );
    }

    responses.push({
      id: `response-${responseOrder}`,
      rowNumber: responseOrder,
      name: normalizeSpace(nameRaw) || `Student #${responseOrder}`,
      values,
      tokens,
      numericValues,
      interest: normalizeInterestValue(interestRaw),
      interestRaw: normalizeSpace(interestRaw),
      dates,
      datesRaw,
      destinations: parsedDest.destinations,
      destinationComment: parsedDest.comment,
      destinationsRaw: normalizeSpace(destRaw),
      day2: day2Norm.value,
      day2Raw: normalizeSpace(day2Raw),
      day2Flexible: day2Norm.isFlexible,
      transport: transportNorm.value,
      transportRaw: normalizeSpace(transportRaw),
      transportFlexible: transportNorm.isFlexible,
      accommodation: accomList,
      accommodationRaw: normalizeSpace(accomRaw),
      suggestion: suggestionText,
      suggestionCategory: hasSuggestion
        ? categorizeSuggestion(suggestionText)
        : null,
    });
  }

  return { responses, schema };
}
