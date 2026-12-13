import Papa from 'papaparse';

const SENSITIVE_HEADER_PATTERNS = [
  'email',
  'e-mail',
  'phone',
  'mobile',
  'telephone',
  'whatsapp',
  'timestamp',
  'submitted at',
  'contact number',
  'contact_number',
  'contact no',
  'roll no',
  'roll number',
  'registration no',
  'regd no',
  'ip address',
];

const PROTECTED_SURVEY_KEYWORDS = ['name', 'write here', 'suggestion', 'feedback'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const PHONE_RE = /^(?:\+?\d[\d\s\-().]{7,15}\d)$/;
const TIMESTAMP_RE =
  /^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)?$/i;

function normHeader(header: string): string {
  return header.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isSensitiveColumnHeader(header: string): boolean {
  const normalized = normHeader(header);
  if (!normalized) return false;

  if (PROTECTED_SURVEY_KEYWORDS.some((kw) => normalized.includes(kw))) {
    if (
      !normalized.includes('email') &&
      !normalized.includes('e-mail') &&
      !normalized.includes('phone') &&
      !normalized.includes('mobile') &&
      !normalized.includes('contact')
    ) {
      return false;
    }
  }

  return SENSITIVE_HEADER_PATTERNS.some((pattern) => normalized.includes(pattern));
}

export function detectValueBasedPii(nonEmptyValues: string[]): boolean {
  if (nonEmptyValues.length === 0) return false;
  let emailMatches = 0;
  let phoneMatches = 0;
  let timestampMatches = 0;

  const sample = nonEmptyValues.slice(0, 120);
  for (const raw of sample) {
    const val = raw.trim();
    if (!val) continue;
    if (EMAIL_RE.test(val)) {
      emailMatches++;
    } else if (TIMESTAMP_RE.test(val)) {
      timestampMatches++;
    } else if (PHONE_RE.test(val)) {
      const digits = val.replace(/\D/g, '');
      if (digits.length >= 8 && digits.length <= 15) {
        phoneMatches++;
      }
    }
  }

  const threshold = Math.max(2, Math.ceil(sample.length * 0.4));
  return (
    emailMatches >= threshold ||
    phoneMatches >= threshold ||
    timestampMatches >= threshold
  );
}

export function isIdentityHeader(header: string): boolean {
  const normalized = normHeader(header)
    .replace(/[\[\]()?:.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;
  if (isSensitiveColumnHeader(header)) return false;

  const nonPersonWords = [
    'place',
    'destination',
    'spot',
    'hotel',
    'room',
    'bus',
    'trip',
    'college',
    'department',
    'branch',
    'group',
    'team',
    'nickname',
  ];
  if (nonPersonWords.some((w) => normalized.includes(w))) {
    return false;
  }

  return (
    normalized === 'name' ||
    normalized.startsWith('name ') ||
    normalized.includes('student name') ||
    normalized.includes('full name') ||
    normalized.includes('your name') ||
    normalized.includes('participant name')
  );
}

export function stripPiiColumnsFromCsv(csvText: string): {
  csv: string;
  strippedCount: number;
} {
  const parsed = Papa.parse<string[]>(csvText, {
    header: false,
    skipEmptyLines: false,
  });

  const rows = parsed.data;
  if (!rows || rows.length === 0) {
    return { csv: csvText, strippedCount: 0 };
  }

  const headerIdx = rows.findIndex((r) =>
    r.some((c) => (c ?? '').replace(/\s+/g, ' ').trim().length > 0)
  );
  if (headerIdx === -1) {
    return { csv: csvText, strippedCount: 0 };
  }

  const headers = rows[headerIdx];
  const dataRows = rows.slice(headerIdx + 1);
  const keepIndices: number[] = [];
  let strippedCount = 0;

  headers.forEach((rawH, colIdx) => {
    const cleanH = (rawH ?? '').replace(/\s+/g, ' ').trim();
    const colValues = dataRows
      .map((r) => (r?.[colIdx] ?? '').trim())
      .filter((v) => v.length > 0);

    if (cleanH && (isSensitiveColumnHeader(cleanH) || detectValueBasedPii(colValues))) {
      strippedCount++;
      return;
    }

    if (!cleanH && colValues.length === 0) {
      return;
    }

    keepIndices.push(colIdx);
  });

  const sanitizedRows = [
    keepIndices.map((idx) => headers[idx] ?? ''),
    ...dataRows
      .filter((r) => r && r.some((c) => (c ?? '').trim().length > 0))
      .map((r) => keepIndices.map((idx) => r[idx] ?? '')),
  ];

  const csv = Papa.unparse(sanitizedRows, {
    quotes: true,
    newline: '\r\n',
  });

  return { csv, strippedCount };
}
