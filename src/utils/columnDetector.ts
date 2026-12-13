import type {
  ColumnFieldType,
  DiscoveredColumn,
  SemanticRole,
  SurveySchema,
} from '../types/dashboard.ts';
import {
  detectValueBasedPii,
  isIdentityHeader,
  isSensitiveColumnHeader,
} from './privacy.ts';

function normalizeSpace(val: string): string {
  return val.replace(/\s+/g, ' ').trim();
}

function normalizeHeaderTokens(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\[\]()?:.,/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifyHeader(raw: string, index: number): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!base) return `col_${index + 1}`;
  return base.slice(0, 64);
}

function buildDisplayLabels(rawHeader: string, cleanHeader: string): {
  label: string;
  shortLabel: string;
} {
  const bracketMatch = cleanHeader.match(/^(.*?)\[([^\]]+)\]\s*$/);
  if (bracketMatch) {
    const prefix = normalizeSpace(bracketMatch[1]);
    const inner = normalizeSpace(bracketMatch[2]);
    const formattedInner = inner.replace(/\s*-\s*/g, '–');
    const prefixNorm = prefix.toLowerCase();
    if (
      !prefix ||
      prefixNorm.includes('date') ||
      prefixNorm.includes('availability') ||
      prefixNorm.includes('slot') ||
      prefixNorm.includes('window')
    ) {
      return {
        label: inner.replace(/\s*-\s*/g, ' - '),
        shortLabel: formattedInner,
      };
    }
    return {
      label: `${prefix}: ${inner}`,
      shortLabel: formattedInner.length <= 28 ? formattedInner : `${prefix}: ${formattedInner}`,
    };
  }

  // Strip parenthetical hints if overly verbose for shortLabel
  const firstLine = normalizeSpace(rawHeader.split(/\r?\n/)[0] ?? cleanHeader);
  const cleaned = firstLine.replace(/[:?]+$/g, '').trim() || cleanHeader;
  const compact = cleaned.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || cleaned;

  return {
    label: cleaned,
    shortLabel: compact.length <= 32 ? compact : `${compact.slice(0, 29).trimEnd()}...`,
  };
}

function isAvailabilityToken(val: string): boolean {
  const norm = normalizeSpace(val).toLowerCase();
  return (
    norm === 'available' ||
    norm === 'not available' ||
    norm === 'unavailable' ||
    norm === 'not_available' ||
    norm === 'not-available'
  );
}

function isYesNoToken(val: string): boolean {
  const norm = normalizeSpace(val).toLowerCase();
  return (
    norm === 'yes' ||
    norm === 'y' ||
    norm === 'no' ||
    norm === 'n' ||
    norm === 'maybe' ||
    norm === 'may be' ||
    norm === 'may-be' ||
    norm === 'not sure'
  );
}

export function parseNumericCell(raw: string): number | null {
  const cleaned = normalizeSpace(raw);
  if (!cleaned) return null;
  // Reject values that look like dates or ranges with letters
  if (/[a-z]/i.test(cleaned.replace(/^(?:rs\.?|inr)\s*/i, ''))) {
    return null;
  }
  const stripped = cleaned
    .replace(/^(?:₹|\$|€|£|rs\.?|inr)\s*/i, '')
    .replace(/%$/, '')
    .replace(/,/g, '')
    .trim();
  if (!/^[-+]?\d+(?:\.\d+)?$/.test(stripped)) return null;
  const num = Number(stripped);
  return Number.isFinite(num) ? num : null;
}

function looksLikeSentenceOrCommentary(seg: string): boolean {
  const trimmed = normalizeSpace(seg);
  if (!trimmed) return false;
  const words = trimmed.split(/\s+/).length;
  if (trimmed.length > 48 || words > 6) return true;
  if (/[.!?]/.test(trimmed)) return true;
  return false;
}

function looksLikeMultiSelectValues(
  cleanHeader: string,
  nonEmptyValues: string[]
): boolean {
  if (nonEmptyValues.length === 0) return false;

  const headerNorm = normalizeHeaderTokens(cleanHeader);
  if (
    headerNorm.includes('write here') ||
    headerNorm.includes('suggestion') ||
    headerNorm.includes('feedback') ||
    headerNorm.includes('comment') ||
    headerNorm.includes('remarks')
  ) {
    return false;
  }

  let commaCellsWithValidTokens = 0;
  let totalValidTokensInCommaCells = 0;
  let proseLikeCells = 0;
  const tokenFreq = new Map<string, number>();

  for (const raw of nonEmptyValues) {
    if (raw.includes('\n')) proseLikeCells++;
    const hasComma = raw.includes(',') || raw.includes(';');
    const parts = raw
      .split(/[,;]/)
      .map((p) => normalizeSpace(p))
      .filter(Boolean);

    if (!hasComma) {
      if (looksLikeSentenceOrCommentary(raw)) {
        proseLikeCells++;
      } else if (parts[0]) {
        const key = parts[0].toLowerCase();
        tokenFreq.set(key, (tokenFreq.get(key) ?? 0) + 1);
      }
      continue;
    }

    const shortParts = parts.filter((p) => !looksLikeSentenceOrCommentary(p));
    if (shortParts.length >= 2) {
      commaCellsWithValidTokens++;
      totalValidTokensInCommaCells += shortParts.length;
      for (const p of shortParts) {
        const key = p.toLowerCase();
        tokenFreq.set(key, (tokenFreq.get(key) ?? 0) + 1);
      }
    } else if (parts.some((p) => looksLikeSentenceOrCommentary(p))) {
      proseLikeCells++;
    }
  }

  if (proseLikeCells > nonEmptyValues.length * 0.45 && commaCellsWithValidTokens === 0) {
    return false;
  }

  const multiSelectRatio = commaCellsWithValidTokens / nonEmptyValues.length;
  if (commaCellsWithValidTokens >= 1 && multiSelectRatio >= 0.12) {
    const repeatedTokens = Array.from(tokenFreq.values()).filter((c) => c >= 2).length;
    if (repeatedTokens >= 1 || commaCellsWithValidTokens >= 2 || totalValidTokensInCommaCells >= 3) {
      return true;
    }
  }

  return false;
}

function classifyFieldType(
  rawHeader: string,
  cleanHeader: string,
  nonEmptyValues: string[]
): ColumnFieldType {
  if (isIdentityHeader(cleanHeader)) {
    return 'identity';
  }

  const headerNorm = normalizeHeaderTokens(cleanHeader);
  const looksLikeDateWindowHeader =
    /\[[^\]]*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2}\s*[-–]\s*\d{1,2})[^\]]*\]/i.test(
      cleanHeader
    ) ||
    ((headerNorm.includes('preferred date') ||
      headerNorm.includes('available date') ||
      headerNorm.includes('date window')) &&
      /\[[^\]]+\]/.test(cleanHeader));

  if (nonEmptyValues.length === 0) {
    if (looksLikeDateWindowHeader) return 'date_availability';
    return 'unknown';
  }

  // 1. Date availability detection
  const availCount = nonEmptyValues.filter((v) => isAvailabilityToken(v)).length;
  const availRatio = availCount / nonEmptyValues.length;
  if (availRatio >= 0.6) {
    return 'date_availability';
  }
  if (looksLikeDateWindowHeader) {
    const dateTokenMatches = nonEmptyValues.filter(
      (v) => isAvailabilityToken(v) || isYesNoToken(v)
    ).length;
    if (dateTokenMatches / nonEmptyValues.length >= 0.5) {
      return 'date_availability';
    }
  }

  // 2. Numeric detection
  const numericMatches = nonEmptyValues.filter((v) => parseNumericCell(v) !== null).length;
  if (numericMatches / nonEmptyValues.length >= 0.8) {
    return 'numeric';
  }

  // 3. Yes / No / Maybe detection
  const yesNoCount = nonEmptyValues.filter((v) => isYesNoToken(v)).length;
  if (yesNoCount === nonEmptyValues.length) {
    return 'yes_no';
  }

  // 4. Multi-select detection
  if (looksLikeMultiSelectValues(cleanHeader, nonEmptyValues)) {
    return 'multi_select';
  }

  // 5. Free-text detection
  const hasNewline = nonEmptyValues.some((v) => /[\r\n]/.test(v));
  const avgLen =
    nonEmptyValues.reduce((sum, v) => sum + v.length, 0) / nonEmptyValues.length;
  const maxLen = Math.max(...nonEmptyValues.map((v) => v.length));
  const avgWords =
    nonEmptyValues.reduce((sum, v) => sum + v.split(/\s+/).length, 0) /
    nonEmptyValues.length;
  const uniqueNormalized = new Set(nonEmptyValues.map((v) => v.toLowerCase()));
  const uniqueRatio = uniqueNormalized.size / nonEmptyValues.length;

  const openEndedHeaderCues = [
    'write here',
    'suggestion',
    'feedback',
    'comment',
    'remarks',
    'describe',
    'explain',
    'reason',
    'why ',
    'anything else',
    'notes',
    'advice',
  ];
  const headerSuggestsText = openEndedHeaderCues.some((cue) =>
    headerNorm.includes(cue.trim())
  );

  if (
    hasNewline ||
    avgLen > 52 ||
    maxLen > 110 ||
    (headerSuggestsText && (avgWords >= 2.5 || uniqueRatio >= 0.65)) ||
    (uniqueRatio >= 0.85 && avgWords >= 4.5 && nonEmptyValues.length >= 3)
  ) {
    return 'free_text';
  }

  // 6. Single-select vs Categorical vs Unknown
  const valueFreq = new Map<string, number>();
  for (const v of nonEmptyValues) {
    const k = normalizeSpace(v).toLowerCase();
    valueFreq.set(k, (valueFreq.get(k) ?? 0) + 1);
  }
  const hasRepeats = Array.from(valueFreq.values()).some((c) => c >= 2);
  const uniqueCount = uniqueNormalized.size;

  if (
    (uniqueCount <= 10 && maxLen <= 60 && (hasRepeats || nonEmptyValues.length <= 8)) ||
    (uniqueCount <= 12 && uniqueRatio <= 0.5)
  ) {
    return 'single_select';
  }

  if (uniqueRatio <= 0.72 || (hasRepeats && avgWords <= 4)) {
    return 'categorical';
  }

  // Preserve unknown / heterogeneous short columns without dropping them
  void rawHeader;
  return 'unknown';
}

function inferSemanticRole(
  cleanHeader: string,
  fieldType: ColumnFieldType,
  assignedRoles: Set<SemanticRole>
): SemanticRole {
  const norm = normalizeHeaderTokens(cleanHeader);

  if (fieldType === 'identity' && !assignedRoles.has('name')) {
    return 'name';
  }

  if (fieldType === 'date_availability') {
    return 'date_availability';
  }

  if (
    !assignedRoles.has('interest') &&
    (fieldType === 'yes_no' || fieldType === 'single_select') &&
    (norm.includes('interested') || norm.includes('interest') || norm.includes('join'))
  ) {
    return 'interest';
  }

  if (
    !assignedRoles.has('destinations') &&
    (fieldType === 'multi_select' || fieldType === 'categorical') &&
    (norm.includes('mandatory') ||
      norm.includes('visit places') ||
      norm.includes('destinations'))
  ) {
    return 'destinations';
  }

  if (
    !assignedRoles.has('day2') &&
    (norm.includes('day 2') || norm.includes('day2'))
  ) {
    return 'day2';
  }

  if (
    !assignedRoles.has('transport') &&
    (norm.includes('transport') || norm.includes('mode of travel'))
  ) {
    return 'transport';
  }

  if (
    !assignedRoles.has('accommodation') &&
    (norm.includes('accomodation') || norm.includes('accommodation'))
  ) {
    return 'accommodation';
  }

  if (
    !assignedRoles.has('suggestion') &&
    (fieldType === 'free_text' ||
      norm.includes('write here') ||
      norm.includes('suggestion') ||
      norm.includes('feedback'))
  ) {
    return 'suggestion';
  }

  return 'none';
}

function computeSignature(columns: DiscoveredColumn[]): string {
  const payload = columns
    .map((c) => `${c.id}:${c.originalHeader}:${c.fieldType}:${c.sensitivity}`)
    .join('|');
  // Deterministic FNV-1a 64-bit style dual hash
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${columns.length}-${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}`;
}

export function discoverSchema(
  rawHeaders: string[],
  dataRows: string[][]
): SurveySchema {
  const columns: DiscoveredColumn[] = [];
  const excludedSensitiveColumns: string[] = [];
  const seenIds = new Map<string, number>();
  const assignedRoles = new Set<SemanticRole>();

  rawHeaders.forEach((rawHeader, index) => {
    const originalHeader = (rawHeader ?? '').trim();
    const cleanHeader = normalizeSpace(originalHeader);

    const nonEmptyValues: string[] = [];
    for (const row of dataRows) {
      if (!row || index >= row.length) continue;
      const cell = (row[index] ?? '').trim();
      if (cell.length > 0) {
        nonEmptyValues.push(cell);
      }
    }

    // Ignore completely empty phantom trailing columns with no header and no values
    if (!cleanHeader && nonEmptyValues.length === 0) {
      return;
    }

    const effectiveHeader = cleanHeader || `Column ${index + 1}`;
    const isPii =
      isSensitiveColumnHeader(effectiveHeader) ||
      detectValueBasedPii(nonEmptyValues);

    if (isPii) {
      excludedSensitiveColumns.push(effectiveHeader);
      return;
    }

    const baseId = slugifyHeader(effectiveHeader, index);
    const prevCount = seenIds.get(baseId) ?? 0;
    seenIds.set(baseId, prevCount + 1);
    const id = prevCount === 0 ? baseId : `${baseId}_${prevCount + 1}`;

    const fieldType = classifyFieldType(
      originalHeader,
      effectiveHeader,
      nonEmptyValues
    );
    const sensitivity = fieldType === 'identity' ? 'identity' : 'none';
    const semanticRole = inferSemanticRole(
      effectiveHeader,
      fieldType,
      assignedRoles
    );
    if (semanticRole !== 'none' && semanticRole !== 'date_availability') {
      assignedRoles.add(semanticRole);
    }

    const { label, shortLabel } = buildDisplayLabels(
      originalHeader,
      effectiveHeader
    );
    const uniqueCount = new Set(
      nonEmptyValues.map((v) => normalizeSpace(v).toLowerCase())
    ).size;

    const isFilterable =
      sensitivity === 'none' &&
      fieldType !== 'free_text' &&
      nonEmptyValues.length > 0;

    columns.push({
      id,
      index,
      originalHeader: originalHeader || effectiveHeader,
      cleanHeader: effectiveHeader,
      label,
      shortLabel,
      fieldType,
      sensitivity,
      semanticRole,
      nonEmptyCount: nonEmptyValues.length,
      uniqueCount,
      isFilterable,
    });
  });

  const dateColumns = columns.filter((c) => c.fieldType === 'date_availability');

  return {
    signature: computeSignature(columns),
    columns,
    excludedSensitiveColumns,
    excludedPiiCount: excludedSensitiveColumns.length,
    dateColumns,
  };
}

export function validateSchema(schema: SurveySchema): void {
  if (schema.columns.length === 0) {
    throw new Error(
      'No analyzable survey columns were detected in this spreadsheet.'
    );
  }
}
