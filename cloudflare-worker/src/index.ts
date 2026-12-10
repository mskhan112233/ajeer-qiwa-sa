interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ success?: boolean; meta?: unknown }>;
}

interface D1DatabaseBinding {
  prepare(query: string): D1PreparedStatement;
  batch?(statements: D1PreparedStatement[]): Promise<unknown[]>;
}

export interface Env {
  DB: D1DatabaseBinding;
}

interface NoticeDbRow {
  id: string;
  permit_number: string;
  status: string;
  token: string;
  share_url: string;
  form_json: string;
  updated_at: string;
}

interface NormalizedNoticeWrite {
  id: string;
  permitNumber: string;
  status: "valid" | "invalid";
  token: string;
  shareUrl: string;
  formJson: string;
  updatedAt: string;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

const CREATE_NOTICES_TABLE_SQL =
  "CREATE TABLE IF NOT EXISTS notices (" +
  "id TEXT PRIMARY KEY, " +
  "permit_number TEXT NOT NULL, " +
  "status TEXT NOT NULL DEFAULT 'valid', " +
  "token TEXT NOT NULL, " +
  "share_url TEXT NOT NULL DEFAULT '', " +
  "form_json TEXT NOT NULL, " +
  "updated_at TEXT NOT NULL" +
  ")";

const CREATE_TOKEN_INDEX_SQL =
  "CREATE INDEX IF NOT EXISTS idx_notices_token ON notices(token)";

const CREATE_UPDATED_INDEX_SQL =
  "CREATE INDEX IF NOT EXISTS idx_notices_updated_at ON notices(updated_at)";

const UPSERT_NOTICE_SQL =
  "INSERT INTO notices (id, permit_number, status, token, share_url, form_json, updated_at) " +
  "VALUES (?, ?, ?, ?, ?, ?, ?) " +
  "ON CONFLICT(id) DO UPDATE SET " +
  "permit_number = excluded.permit_number, " +
  "status = excluded.status, " +
  "token = excluded.token, " +
  "share_url = excluded.share_url, " +
  "form_json = excluded.form_json, " +
  "updated_at = excluded.updated_at";

const SELECT_NOTICE_COLUMNS =
  "id, permit_number, status, token, share_url, form_json, updated_at";

const MAX_BATCH_RECORDS = 100;

let schemaInitPromise: Promise<void> | null = null;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

function asTrimmedString(value: unknown, maxLen = 16384): string {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  return trimmed.length <= maxLen ? trimmed : trimmed.slice(0, maxLen);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function normalizeFormJson(
  rawFormJson: unknown,
  fallbackFormObj: unknown
): { serialized: string; parsed: Record<string, unknown> } | null {
  if (typeof rawFormJson === "string") {
    const trimmed = rawFormJson.trim();
    if (!trimmed) {
      return null;
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!isPlainRecord(parsed)) {
        return null;
      }
      return {
        serialized: JSON.stringify(parsed),
        parsed,
      };
    } catch {
      return null;
    }
  }

  const candidate = isPlainRecord(rawFormJson)
    ? rawFormJson
    : isPlainRecord(fallbackFormObj)
      ? fallbackFormObj
      : null;

  if (!candidate) {
    return null;
  }

  return {
    serialized: JSON.stringify(candidate),
    parsed: candidate,
  };
}

function parseNoticePayload(
  record: Record<string, unknown>
): NormalizedNoticeWrite | null {
  const id = asTrimmedString(record.id ?? record.noticeId, 128);
  const token = asTrimmedString(record.token, 16384);
  if (!id || !token) {
    return null;
  }

  const normalizedForm = normalizeFormJson(
    record.form_json,
    record.form ?? record.formData ?? record.noticeData
  );
  if (!normalizedForm) {
    return null;
  }

  const rawPermit = asTrimmedString(
    record.permit_number ??
      record.permitNumber ??
      normalizedForm.parsed.permitNumber,
    64
  );
  const rawStatus = record.status ?? normalizedForm.parsed.state;

  return {
    id,
    permitNumber: rawPermit || "permit",
    status: rawStatus === "invalid" ? "invalid" : "valid",
    token,
    shareUrl: asTrimmedString(record.share_url ?? record.shareUrl, 16384),
    formJson: normalizedForm.serialized,
    updatedAt:
      asTrimmedString(record.updated_at ?? record.updatedAt, 64) ||
      new Date().toISOString(),
  };
}

function mapRowToNoticeResponse(row: NoticeDbRow) {
  let parsedForm: Record<string, unknown> | null = null;
  try {
    const candidate = JSON.parse(row.form_json) as unknown;
    if (isPlainRecord(candidate)) {
      parsedForm = candidate;
    }
  } catch {
    parsedForm = null;
  }

  return {
    id: row.id,
    permit_number: row.permit_number,
    status: row.status,
    token: row.token,
    share_url: row.share_url,
    form_json: row.form_json,
    updated_at: row.updated_at,
    ...(parsedForm ? { form: parsedForm } : {}),
  };
}

async function ensureNoticesTable(db: D1DatabaseBinding): Promise<void> {
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      await db.prepare(CREATE_NOTICES_TABLE_SQL).run();
      await db.prepare(CREATE_TOKEN_INDEX_SQL).run();
      await db.prepare(CREATE_UPDATED_INDEX_SQL).run();
    })().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  await schemaInitPromise;
}

async function handleSync(request: Request, env: Env): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  if (!isPlainRecord(body)) {
    return jsonResponse({ ok: false, error: "JSON object payload required" }, 400);
  }

  await ensureNoticesTable(env.DB);

  if (Array.isArray(body.records)) {
    const entries = body.records
      .slice(0, MAX_BATCH_RECORDS)
      .filter(isPlainRecord)
      .map(parseNoticePayload)
      .filter((item): item is NormalizedNoticeWrite => item !== null);

    if (entries.length === 0) {
      return jsonResponse({ ok: true, syncedCount: 0 });
    }

    const statements = entries.map((entry) =>
      env.DB.prepare(UPSERT_NOTICE_SQL).bind(
        entry.id,
        entry.permitNumber,
        entry.status,
        entry.token,
        entry.shareUrl,
        entry.formJson,
        entry.updatedAt
      )
    );

    if (typeof env.DB.batch === "function") {
      await env.DB.batch(statements);
    } else {
      for (const stmt of statements) {
        await stmt.run();
      }
    }

    return jsonResponse({
      ok: true,
      syncedCount: entries.length,
    });
  }

  const entry = parseNoticePayload(body);
  if (!entry) {
    return jsonResponse(
      { ok: false, error: "Missing required fields: id, token, and form_json" },
      400
    );
  }

  await env.DB.prepare(UPSERT_NOTICE_SQL)
    .bind(
      entry.id,
      entry.permitNumber,
      entry.status,
      entry.token,
      entry.shareUrl,
      entry.formJson,
      entry.updatedAt
    )
    .run();

  return jsonResponse({
    ok: true,
    id: entry.id,
    updated_at: entry.updatedAt,
  });
}

async function handleGetNotice(url: URL, env: Env): Promise<Response> {
  const id = asTrimmedString(
    url.searchParams.get("id") ?? url.searchParams.get("noticeId"),
    128
  );
  const token = asTrimmedString(url.searchParams.get("token"), 16384);

  if (!id && !token) {
    return jsonResponse(
      { ok: false, error: "Missing query parameter: id or token" },
      400
    );
  }

  await ensureNoticesTable(env.DB);

  let row: NoticeDbRow | null = null;
  if (id && token) {
    row = await env.DB.prepare(
      `SELECT ${SELECT_NOTICE_COLUMNS} FROM notices WHERE id = ? OR token = ? ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, updated_at DESC LIMIT 1`
    )
      .bind(id, token, id)
      .first<NoticeDbRow>();
  } else if (id) {
    row = await env.DB.prepare(
      `SELECT ${SELECT_NOTICE_COLUMNS} FROM notices WHERE id = ? LIMIT 1`
    )
      .bind(id)
      .first<NoticeDbRow>();
  } else {
    row = await env.DB.prepare(
      `SELECT ${SELECT_NOTICE_COLUMNS} FROM notices WHERE token = ? ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(token)
      .first<NoticeDbRow>();
  }

  if (!row) {
    return jsonResponse({ ok: true, found: false, notice: null });
  }

  return jsonResponse({
    ok: true,
    found: true,
    notice: mapRowToNoticeResponse(row),
  });
}

async function handleListNotices(url: URL, env: Env): Promise<Response> {
  const rawLimit = Number(url.searchParams.get("limit") ?? 50);
  const rawOffset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
    : 50;
  const offset = Number.isFinite(rawOffset)
    ? Math.max(0, Math.floor(rawOffset))
    : 0;

  await ensureNoticesTable(env.DB);

  const result = await env.DB.prepare(
    `SELECT ${SELECT_NOTICE_COLUMNS} FROM notices ORDER BY updated_at DESC LIMIT ? OFFSET ?`
  )
    .bind(limit + 1, offset)
    .all<NoticeDbRow>();

  const rows = Array.isArray(result?.results) ? result.results : [];
  const hasMore = rows.length > limit;
  const sliced = hasMore ? rows.slice(0, limit) : rows;

  return jsonResponse({
    ok: true,
    items: sliced.map(mapRowToNoticeResponse),
    hasMore,
  });
}

async function handleDeleteNotice(
  request: Request,
  url: URL,
  env: Env
): Promise<Response> {
  let id = asTrimmedString(
    url.searchParams.get("id") ?? url.searchParams.get("noticeId"),
    128
  );

  if (!id) {
    try {
      const body = (await request.json()) as unknown;
      if (isPlainRecord(body)) {
        id = asTrimmedString(body.id ?? body.noticeId, 128);
      }
    } catch {
      id = "";
    }
  }

  if (!id) {
    return jsonResponse(
      { ok: false, error: "Missing notice id to delete" },
      400
    );
  }

  await ensureNoticesTable(env.DB);
  await env.DB.prepare("DELETE FROM notices WHERE id = ?").bind(id).run();

  return jsonResponse({
    ok: true,
    deleted: true,
    id,
  });
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
      });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if ((pathname === "/" || pathname === "/health") && request.method === "GET") {
        return jsonResponse({
          ok: true,
          service: "ajeer-d1-sync",
          database: "ajeer-notices-db",
        });
      }

      if (pathname === "/sync") {
        if (request.method !== "POST") {
          return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
        }
        return await handleSync(request, env);
      }

      if (pathname === "/notice") {
        if (request.method === "GET") {
          return await handleGetNotice(url, env);
        }
        if (request.method === "DELETE") {
          return await handleDeleteNotice(request, url, env);
        }
        return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
      }

      if (pathname === "/notices") {
        if (request.method !== "GET") {
          return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
        }
        return await handleListNotices(url, env);
      }

      return jsonResponse({ ok: false, error: "Not found" }, 404);
    } catch {
      return jsonResponse(
        { ok: false, error: "Internal D1 worker error" },
        500
      );
    }
  },
};

export default worker;
