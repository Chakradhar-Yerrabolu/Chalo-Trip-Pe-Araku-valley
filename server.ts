import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { computeAnalytics } from './src/utils/analytics.ts';
import { parseSurveyCsv } from './src/utils/csvParser.ts';
import { stripPiiColumnsFromCsv } from './src/utils/privacy.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  (fs.existsSync(path.resolve(__dirname, 'dist', 'index.html')) &&
    !process.argv[1]?.endsWith('tsx') &&
    process.env.NODE_ENV !== 'development');

const SESSION_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// ============================================================================
// Server-only GOOGLE_SHEET_URL resolver (read-only, never exposed to clients)
// ============================================================================
export class SheetConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'SheetConfigError';
    this.statusCode = statusCode;
  }
}

export function resolveGoogleSheetCsvUrl(rawEnvUrl?: string): URL {
  const rawUrl = (rawEnvUrl ?? process.env.GOOGLE_SHEET_URL ?? '').trim();
  if (!rawUrl) {
    throw new SheetConfigError(
      'GOOGLE_SHEET_URL is not configured in .env. Add your shared public Google Sheet URL to .env and refresh.',
      503
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SheetConfigError(
      'GOOGLE_SHEET_URL in .env is not a valid URL. Use a shared Google Sheets link.',
      500
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new SheetConfigError(
      'GOOGLE_SHEET_URL must use http or https.',
      500
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'docs.google.com' && host !== 'sheets.googleapis.com') {
    throw new SheetConfigError(
      'GOOGLE_SHEET_URL must point to a Google Sheets URL on docs.google.com.',
      500
    );
  }

  // Published Google Sheet format (/spreadsheets/d/e/<PUB_ID>/pub...)
  const pubMatch = parsed.pathname.match(/\/spreadsheets\/d\/e\/([a-zA-Z0-9-_]+)/i);
  if (pubMatch?.[1]) {
    const csvUrl = new URL(
      `https://docs.google.com/spreadsheets/d/e/${encodeURIComponent(pubMatch[1])}/pub`
    );
    csvUrl.searchParams.set('output', 'csv');
    const gid =
      parsed.searchParams.get('gid') ||
      parsed.hash.match(/gid=(\d+)/i)?.[1] ||
      '';
    if (gid) {
      csvUrl.searchParams.set('gid', gid);
      csvUrl.searchParams.set('single', 'true');
    }
    return csvUrl;
  }

  // Standard Google Sheet format (/spreadsheets/d/<SHEET_ID>/...)
  const idMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i);
  if (!idMatch?.[1]) {
    throw new SheetConfigError(
      'Could not extract a Google Spreadsheet ID from GOOGLE_SHEET_URL.',
      500
    );
  }

  const sheetId = idMatch[1];
  const gid =
    parsed.searchParams.get('gid') ||
    parsed.hash.match(/gid=(\d+)/i)?.[1] ||
    '';

  const csvUrl = new URL(
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq`
  );
  csvUrl.searchParams.set('tqx', 'out:csv');
  if (gid) {
    csvUrl.searchParams.set('gid', gid);
  }
  return csvUrl;
}

// ============================================================================
// Admin Authentication (scrypt + HMAC-SHA256 in-memory Bearer session)
// ============================================================================
const DATA_DIR = path.resolve(__dirname, '.data');
const AUTH_STORE_FILE = path.resolve(DATA_DIR, 'admin-auth.json');

interface PersistedAuthState {
  passwordHash: string;
  envFingerprint: string;
}

function getEnvPassword(): string {
  return (process.env.DASHBOARD_PASSWORD ?? '').trim();
}

function fingerprint(val: string): string {
  return crypto.createHash('sha256').update(val, 'utf8').digest('hex');
}

function loadPersistedAuth(): PersistedAuthState | null {
  try {
    if (!fs.existsSync(AUTH_STORE_FILE)) return null;
    const raw = fs.readFileSync(AUTH_STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedAuthState>;
    if (
      typeof parsed.passwordHash === 'string' &&
      parsed.passwordHash.includes(':')
    ) {
      return {
        passwordHash: parsed.passwordHash,
        envFingerprint:
          typeof parsed.envFingerprint === 'string' ? parsed.envFingerprint : '',
      };
    }
  } catch {
    // Ignore corrupt store
  }
  return null;
}

function savePersistedAuth(state: PersistedAuthState): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(AUTH_STORE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Keep in-memory fallback if filesystem is read-only
  }
}

let inMemoryAuthOverride: PersistedAuthState | null = loadPersistedAuth();

function getActiveAuthVerifier():
  | { mode: 'hash'; hash: string }
  | { mode: 'env'; secret: string }
  | { mode: 'none' } {
  const envPw = getEnvPassword();
  const envFp = envPw ? fingerprint(envPw) : '';

  if (inMemoryAuthOverride) {
    if (envPw && inMemoryAuthOverride.envFingerprint !== envFp) {
      return { mode: 'env', secret: envPw };
    }
    return { mode: 'hash', hash: inMemoryAuthOverride.passwordHash };
  }

  if (envPw.length > 0) {
    return { mode: 'env', secret: envPw };
  }

  return { mode: 'none' };
}

function hashScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expectedBuf = Buffer.from(keyHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function verifyConstantTime(input: string, target: string): boolean {
  const inputHash = crypto.createHash('sha256').update(input, 'utf8').digest();
  const targetHash = crypto.createHash('sha256').update(target, 'utf8').digest();
  return crypto.timingSafeEqual(inputHash, targetHash);
}

function verifySubmittedPassword(password: string): boolean {
  const active = getActiveAuthVerifier();
  if (active.mode === 'hash') return verifyScrypt(password, active.hash);
  if (active.mode === 'env') return verifyConstantTime(password, active.secret);
  return false;
}

function signSessionToken(): string {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({ iat: now, exp: now + TOKEN_TTL_MS }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as { exp?: number };
    return typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token || !verifySessionToken(token)) {
    res.status(401).json({ error: 'Admin password required.' });
    return;
  }
  next();
}

// ============================================================================
// Server-side Google Sheet read-only fetch & sanitized public analytics
// ============================================================================
async function fetchRawSheetCsv(): Promise<string> {
  const targetUrl = resolveGoogleSheetCsvUrl();

  const upstream = await fetch(targetUrl.toString(), {
    method: 'GET',
    headers: { Accept: 'text/csv,text/plain,*/*' },
  });

  if (!upstream.ok) {
    throw new Error('Survey data source is temporarily unavailable.');
  }

  const csvText = await upstream.text();
  const head = csvText.trimStart().slice(0, 200).toLowerCase();
  if (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.includes('accounts.google.com')
  ) {
    throw new Error(
      'Survey spreadsheet access is restricted. Ensure link sharing is set to "Anyone with the link can view".'
    );
  }

  return csvText;
}

export function buildPublicSummaryFromCsv(csvText: string) {
  const { responses, schema } = parseSurveyCsv(csvText);
  const analytics = computeAnalytics(responses, schema);

  // Strip identity columns and all individual student records from public payload
  const publicColumns = schema.columns.filter(
    (c) => c.sensitivity === 'none' && c.fieldType !== 'identity'
  );

  return {
    syncedAt: new Date().toISOString(),
    totalResponses: analytics.totalResponses,
    schema: {
      signature: schema.signature,
      columns: publicColumns,
      excludedSensitiveColumns: [] as string[],
      excludedPiiCount: schema.excludedPiiCount,
      dateColumns: schema.dateColumns,
    },
    questions: analytics.questions,
    interest: analytics.interest,
    dates: analytics.dates,
    destinations: {
      hasColumn: analytics.destinations.hasColumn,
      rankings: analytics.destinations.rankings.map((d) => ({
        name: d.name,
        count: d.count,
        percentage: d.percentage,
      })),
      totalSelections: analytics.destinations.totalSelections,
      mostPopular: analytics.destinations.mostPopular
        ? {
            name: analytics.destinations.mostPopular.name,
            count: analytics.destinations.mostPopular.count,
            percentage: analytics.destinations.mostPopular.percentage,
          }
        : null,
      leastPopular: analytics.destinations.leastPopular
        ? {
            name: analytics.destinations.leastPopular.name,
            count: analytics.destinations.leastPopular.count,
            percentage: analytics.destinations.leastPopular.percentage,
          }
        : null,
      averagePerStudent: analytics.destinations.averagePerStudent,
    },
    day2: analytics.day2,
    transport: analytics.transport,
    accommodation: {
      hasColumn: analytics.accommodation.hasColumn,
      rankings: analytics.accommodation.rankings,
      totalSelections: analytics.accommodation.totalSelections,
    },
    insights: analytics.insights,
  };
}

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const active = getActiveAuthVerifier();
    const configured = active.mode !== 'none';
    res.json({
      configured,
      needsSetup: !configured,
    });
  });

  app.post('/api/auth/setup', (req: Request, res: Response) => {
    const active = getActiveAuthVerifier();
    if (active.mode !== 'none') {
      res.status(409).json({
        error: 'Admin password is already configured. Please sign in.',
      });
      return;
    }

    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.trim().length < 6) {
      res.status(400).json({
        error: 'Password must be at least 6 characters long.',
      });
      return;
    }

    const envPw = getEnvPassword();
    const nextState: PersistedAuthState = {
      passwordHash: hashScrypt(password),
      envFingerprint: envPw ? fingerprint(envPw) : '',
    };
    inMemoryAuthOverride = nextState;
    savePersistedAuth(nextState);

    const token = signSessionToken();
    res.json({ token });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Please enter the admin password.' });
      return;
    }

    const active = getActiveAuthVerifier();
    if (active.mode === 'none') {
      res.status(400).json({
        error: 'No password has been set yet. Create the admin password first.',
      });
      return;
    }

    if (!verifySubmittedPassword(password)) {
      res.status(401).json({ error: 'Incorrect password. Please try again.' });
      return;
    }

    const token = signSessionToken();
    res.json({ token });
  });

  app.post('/api/auth/change-password', requireAuth, (req: Request, res: Response) => {
    const currentPassword =
      typeof req.body?.currentPassword === 'string'
        ? req.body.currentPassword
        : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || !newPassword) {
      res.status(400).json({
        error: 'Both current password and new password are required.',
      });
      return;
    }

    if (newPassword.trim().length < 6) {
      res.status(400).json({
        error: 'New password must be at least 6 characters long.',
      });
      return;
    }

    if (!verifySubmittedPassword(currentPassword)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const envPw = getEnvPassword();
    const nextState: PersistedAuthState = {
      passwordHash: hashScrypt(newPassword),
      envFingerprint: envPw ? fingerprint(envPw) : '',
    };
    inMemoryAuthOverride = nextState;
    savePersistedAuth(nextState);

    const token = signSessionToken();
    res.json({ ok: true, token });
  });

  app.get('/api/auth/verify', requireAuth, (_req: Request, res: Response) => {
    res.json({ authenticated: true });
  });

  // Public aggregate endpoint: zero student names, zero emails/phones, zero advices, zero sheet URLs
  app.get('/api/public-analytics', async (_req: Request, res: Response) => {
    try {
      const csvText = await fetchRawSheetCsv();
      const summary = buildPublicSummaryFromCsv(csvText);
      res.setHeader('Cache-Control', 'no-store');
      res.json(summary);
    } catch (err) {
      const status = err instanceof SheetConfigError ? err.statusCode : 502;
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load trip analytics right now.';
      res.status(status).json({ error: msg });
    }
  });

  // Admin-only sanitized CSV endpoint: strips PII columns (emails, phones, timestamps) server-side
  app.get('/api/admin-csv', requireAuth, async (_req: Request, res: Response) => {
    try {
      const rawCsv = await fetchRawSheetCsv();
      const sanitized = stripPiiColumnsFromCsv(rawCsv);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(sanitized.csv);
    } catch (err) {
      const status = err instanceof SheetConfigError ? err.statusCode : 502;
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load trip survey data right now.';
      res.status(status).json({ error: msg });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}

async function startServer() {
  const app = await createApp();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*splat', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Chalo Trip Pe Araku server listening on port ${PORT}`);
  });
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  void startServer();
}
