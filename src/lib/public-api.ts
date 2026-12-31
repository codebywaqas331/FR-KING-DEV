import { CURRENCY_PAIRS } from "@/app/constants";
import {
  analyzePairContext, buildMarketContext, MARKET_BASKET,
} from "@/app/utils/marketContext";

// Single API router mirroring the original Express backend (/api/*), backed by MySQL.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
};
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });
const DEFAULT_PW = process.env["ADMIN_PASSWORD"] || "";
function databaseErrorMessage(error: unknown): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : error instanceof Error
        ? error.message
        : "";

  if (code === "ER_NO_SUCH_TABLE") {
    return "Database table is missing. Run database.sql in the selected MySQL database.";
  }
  if (code === "APP_CONFIG_ROW_MISSING") {
    return "App configuration is missing. Run database.sql in the selected MySQL database.";
  }
  if (code === "ER_ACCESS_DENIED_ERROR") {
    return "MySQL rejected the configured user or password. Check MYSQL_USER and MYSQL_PASSWORD.";
  }
  if (code === "ER_BAD_DB_ERROR") {
    return "MySQL database was not found. Check MYSQL_DATABASE.";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return "MySQL hostname could not be resolved. Check MYSQL_HOST.";
  }
  if (
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ESOCKETTIMEDOUT" ||
    code === "ECONNRESET" ||
    code === "EHOSTUNREACH"
  ) {
    return "Cannot reach MySQL. Check MYSQL_HOST, MYSQL_PORT, and Hostinger's remote database access settings.";
  }
  return "MySQL is unavailable. Check the Hostinger database settings and database.sql setup.";
}
interface CandleIntervalConfig {
  providerInterval: string;
  factor: number;
  bucketMilliseconds?: number;
  calendarMonths?: boolean;
}
const CANDLE_INTERVALS: Record<string, CandleIntervalConfig> = {
  "1m": { providerInterval: "1min", factor: 1 },
  "3m": { providerInterval: "1min", factor: 3, bucketMilliseconds: 3 * 60000 },
  "5m": { providerInterval: "5min", factor: 1 },
  "15m": { providerInterval: "15min", factor: 1 },
  "30m": { providerInterval: "30min", factor: 1 },
  "45m": { providerInterval: "45min", factor: 1 },
  "1h": { providerInterval: "1h", factor: 1 },
  "2h": { providerInterval: "2h", factor: 1 },
  "3h": { providerInterval: "1h", factor: 3, bucketMilliseconds: 3 * 3600000 },
  "4h": { providerInterval: "4h", factor: 1 },
  "1d": { providerInterval: "1day", factor: 1 },
  "1w": { providerInterval: "1week", factor: 1 },
  "1mo": { providerInterval: "1month", factor: 1 },
  "3mo": { providerInterval: "1month", factor: 3, calendarMonths: true },
  "6mo": { providerInterval: "1month", factor: 6, calendarMonths: true },
  "12mo": { providerInterval: "1month", factor: 12, calendarMonths: true },
};
const candleCache = new Map<
  string,
  { expiresAt: number; candles: MarketCandle[] }
>();
const DAY = 86400000;
const DUR: Record<string, number> = {
  "1 Day": 1, "2 Days": 2, "3 Days": 3, "5 Days": 5, "1 Week": 7, "15 Days": 15,
  "1 Month": 30, "3 Months": 90, "6 Months": 180, "1 Year": 365,
};
interface MarketCandle {
  datetime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number | undefined;
}

function aggregateCandles(
  candles: MarketCandle[],
  config: CandleIntervalConfig,
  limit = 48,
): MarketCandle[] {
  if (config.factor === 1) return candles.slice(-limit);

  const grouped = new Map<number, MarketCandle[]>();
  for (const candle of candles) {
    let bucket: number;
    if (config.calendarMonths) {
      const month = new Date(`${candle.datetime.replace(" ", "T")}Z`);
      const monthIndex = month.getUTCFullYear() * 12 + month.getUTCMonth();
      bucket = Math.floor(monthIndex / config.factor) * config.factor;
    } else {
      const timestamp = new Date(`${candle.datetime.replace(" ", "T")}Z`).getTime();
      bucket = Math.floor(timestamp / (config.bucketMilliseconds ?? 1));
    }

    const bucketCandles = grouped.get(bucket);
    if (bucketCandles) bucketCandles.push(candle);
    else grouped.set(bucket, [candle]);
  }

  return [...grouped.entries()]
    .sort(([left], [right]) => left - right)
    .slice(-limit)
    .map(([bucket, values]) => {
      const first = values[0];
      const last = values.at(-1);
      if (!first || !last) {
        throw new Error("Cannot aggregate an empty candle bucket.");
      }
      const datetime = config.calendarMonths
        ? (() => {
            const year = Math.floor(bucket / 12);
            const month = bucket % 12;
            return `${year}-${String(month + 1).padStart(2, "0")}-01 00:00:00`;
          })()
        : new Date(bucket * (config.bucketMilliseconds ?? 1)).toISOString().replace("T", " ").slice(0, 19);
      const volumes = values.map(({ volume }) => volume);
      const candle: MarketCandle = {
        datetime,
        open: first.open,
        high: Math.max(...values.map(({ high }) => high)),
        low: Math.min(...values.map(({ low }) => low)),
        close: last.close,
      };
      if (volumes.every((volume) => volume !== undefined)) {
        candle.volume = volumes.reduce((sum, volume) => sum + (volume ?? 0), 0);
      }
      return candle;
    });
}


/** Fetch candles through the shared cache. Returns null on any failure
 * (caller decides error vs graceful partial). Cache TTL: 1m = 15s
 * (live strike safety), basket/context 5m = 120s to protect quota. */
async function fetchCandlesCached(
  symbol: string, interval: string, limit: number,
): Promise<MarketCandle[] | null> {
  const intervalConfig = CANDLE_INTERVALS[interval];
  const apiKey = process.env["TWELVE_DATA_API_KEY"];
  if (!intervalConfig || !apiKey) return null;
  const cacheKey = `${symbol}:${interval}:${limit}`;
  const cached = candleCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.candles;

  const providerUrl = new URL("https://api.twelvedata.com/time_series");
  providerUrl.searchParams.set("symbol", symbol);
  providerUrl.searchParams.set("interval", intervalConfig.providerInterval);
  providerUrl.searchParams.set("outputsize", String(Math.min(5000, limit * intervalConfig.factor)));
  providerUrl.searchParams.set("timezone", "UTC");
  providerUrl.searchParams.set("apikey", apiKey);
  try {
    const response = await fetch(providerUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    const payload = (await response.json()) as { values?: Array<Record<string, unknown>> };
    if (!response.ok || !Array.isArray(payload.values)) return null;
    const candles = payload.values
      .map((value) => ({
        datetime: String(value["datetime"] ?? ""),
        open: Number(value["open"]),
        high: Number(value["high"]),
        low: Number(value["low"]),
        close: Number(value["close"]),
        volume:
          value["volume"] !== undefined && value["volume"] !== null &&
          String(value["volume"]).trim() !== "" && Number.isFinite(Number(value["volume"]))
            ? Number(value["volume"]) : undefined,
      }))
      .filter((candle) =>
        candle.datetime.length > 0 &&
        !Number.isNaN(new Date(`${candle.datetime.replace(" ", "T")}Z`).getTime()) &&
        [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite))
      .sort((a, b) => a.datetime.localeCompare(b.datetime))
      .filter((candle, i, arr) => i === arr.length - 1 || arr[i + 1]?.datetime !== candle.datetime);
    const chartCandles = aggregateCandles(candles, intervalConfig, limit);
    if (chartCandles.length === 0) return null;
    const cacheTtlMs = interval === "1m" ? 15000 : interval === "5m" ? 120000 : 60000;
    candleCache.set(cacheKey, { candles: chartCandles, expiresAt: Date.now() + cacheTtlMs });
    if (candleCache.size > 64) {
      const oldestKey = candleCache.keys().next().value;
      if (oldestKey) candleCache.delete(oldestKey);
    }
    return chartCandles;
  } catch {
    return null;
  }
}

let newsCache: { expiresAt: number; raw: unknown } | null = null;

/** ForexFactory weekly calendar (free, no key). Cached 30 min.
 * Returns null when unavailable — caller labels it, never invents. */
async function fetchNewsCalendar(): Promise<unknown | null> {
  if (newsCache && newsCache.expiresAt > Date.now()) return newsCache.raw;
  try {
    const response = await fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json", {
      headers: { Accept: "application/json", "User-Agent": "FR-KING-Terminal/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const raw = await response.json();
    if (!Array.isArray(raw)) return null;
    newsCache = { raw, expiresAt: Date.now() + 30 * 60000 };
    return raw;
  } catch {
    return null;
  }
}

/** GET /api/public/market-context?pair=EUR/USD&market=live
 * Whole-market basket analysis + economic news check, run before
 * signal generation. Basket uses 5m candles cached 120s shared
 * across users (7 pairs max per refresh) to protect Twelve quota. */
async function getMarketContext(request: Request) {
  const url = new URL(request.url);
  const pair = (url.searchParams.get("pair") ?? "EUR/USD").replace(/\s*\(OTC\)/i, "").trim().toUpperCase();
  if (!CURRENCY_PAIRS.includes(pair)) {
    return json({ ok: false, error: "Unsupported forex pair." }, 400);
  }
  if (!process.env["TWELVE_DATA_API_KEY"]) {
    return json({ ok: false, error: "Twelve Data API key is not configured on the server." }, 503);
  }
  const [basketCandles, newsRaw] = await Promise.all([
    Promise.all(MARKET_BASKET.map(async (symbol) => {
      const candles = await fetchCandlesCached(symbol, "5m", 60);
      return candles ? analyzePairContext(symbol, candles) : null;
    })),
    fetchNewsCalendar(),
  ]);
  const basket = basketCandles.filter((c) => c !== null);
  if (basket.length < 3) {
    return json({ ok: false, error: "Market context unavailable (basket data missing)." }, 502);
  }
  return json(buildMarketContext({ pair, basket, newsRaw, nowMs: Date.now() }));
}

async function getMarketCandles(request: Request) {
  const url = new URL(request.url);
  const symbol = url.searchParams.get("symbol") ?? "";
  const interval = url.searchParams.get("interval") ?? "";
  // Backtest needs more history; cap at 300 to protect provider quota.
  const limit = Math.min(300, Math.max(10, Number(url.searchParams.get("limit")) || 48));

  const intervalConfig = CANDLE_INTERVALS[interval];
  if (!CURRENCY_PAIRS.includes(symbol) || !intervalConfig) {
    return json({ ok: false, error: "Unsupported forex pair or chart interval." }, 400);
  }

  const apiKey = process.env["TWELVE_DATA_API_KEY"];
  if (!apiKey) {
    return json({ ok: false, error: "Twelve Data API key is not configured on the server." }, 503);
  }

  const cacheKey = `${symbol}:${interval}:${limit}`;
  const cached = candleCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return json({
      ok: true, symbol, interval, source: "Twelve Data", candles: cached.candles,
      latestCandleTime: cached.candles.at(-1)?.datetime ?? null, cached: true,
    });
  }

  const providerUrl = new URL("https://api.twelvedata.com/time_series");
  providerUrl.searchParams.set("symbol", symbol);
  providerUrl.searchParams.set("interval", intervalConfig.providerInterval);
  providerUrl.searchParams.set("outputsize", String(Math.min(5000, limit * intervalConfig.factor)));
  providerUrl.searchParams.set("timezone", "UTC");
  providerUrl.searchParams.set("apikey", apiKey);

  try {
    const response = await fetch(providerUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    const payload = (await response.json()) as {
      values?: Array<Record<string, unknown>>;
      message?: string;
      status?: string;
    };

    if (!response.ok || !Array.isArray(payload.values)) {
      const error =
        typeof payload.message === "string"
          ? payload.message.slice(0, 240)
          : "Market data provider returned an invalid response.";
      return json({ ok: false, error }, 502);
    }

    const candles = payload.values
      .map((value) => ({
        datetime: String(value["datetime"] ?? ""),
        open: Number(value["open"]),
        high: Number(value["high"]),
        low: Number(value["low"]),
        close: Number(value["close"]),
        volume:
          value["volume"] !== undefined &&
          value["volume"] !== null &&
          String(value["volume"]).trim() !== "" &&
          Number.isFinite(Number(value["volume"]))
            ? Number(value["volume"])
            : undefined,
      }))
      .filter(
        (candle) =>
          candle.datetime.length > 0 &&
          !Number.isNaN(new Date(`${candle.datetime.replace(" ", "T")}Z`).getTime()) &&
          [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite),
      )
      // Never trust provider order: sort ascending, dedupe by time
      // (keep last). An unsorted feed made an older candle look latest.
      .sort((a, b) => a.datetime.localeCompare(b.datetime))
      .filter((candle, i, arr) => i === arr.length - 1 || arr[i + 1]?.datetime !== candle.datetime);

    const chartCandles = aggregateCandles(candles, intervalConfig, limit);
    if (chartCandles.length === 0) {
      return json({ ok: false, error: "No forex candles are available for this pair." }, 502);
    }

    // 1m candles feed live signals: cache only 15s so a strike can
    // never be built on minutes-old data. Longer intervals change slowly.
    const cacheTtlMs = interval === "1m" ? 15000 : 60000;
    candleCache.set(cacheKey, { candles: chartCandles, expiresAt: Date.now() + cacheTtlMs });
    if (candleCache.size > 64) {
      const oldestKey = candleCache.keys().next().value;
      if (oldestKey) candleCache.delete(oldestKey);
    }

    return json({
      ok: true, symbol, interval, source: "Twelve Data", candles: chartCandles,
      latestCandleTime: chartCandles.at(-1)?.datetime ?? null, cached: false,
    });
  } catch {
    return json({ ok: false, error: "Unable to reach the market data provider." }, 502);
  }
}
export function calculateExpiry(label: string) {
  if (label === "Lifetime") return { expires_at: null as string | null, lifetime: true };
  return { expires_at: new Date(Date.now() + (DUR[label] ?? 30) * DAY).toISOString(), lifetime: false };
}

function normalizeLicenseDevices(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

async function db() {
  const { getMySqlPool } = await import("@/integrations/mysql/client");
  return getMySqlPool();
}
async function getConfig(db: any) {
  const [rows] = await db.execute(
    "SELECT data FROM app_config WHERE id = 1 LIMIT 1",
  );
  const row = (rows as any[])[0];
  if (!row) return {};
  if (typeof row.data === "string") {
    try {
      return JSON.parse(row.data);
    } catch {
      return {};
    }
  }
  return row.data ?? {};
}
const isAdmin = (cfg: any, pw: unknown) => typeof pw === "string" && pw.length > 0 && pw === (cfg.adminPassword || DEFAULT_PW);
const rnd = () => Math.floor(1000 + Math.random() * 9000);

async function createLicense(db: any, i: any) {
  const duration = i.duration || "1 Month";
  const exp = calculateExpiry(duration);
  const now = new Date().toISOString();
  const lic = {
    id: `lic_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    license_key: (i.custom_key?.trim().toUpperCase()) || `FRK-${rnd()}-${rnd()}-${rnd()}`,
    full_name: String(i.full_name).trim().slice(0, 200),
    phone: String(i.phone).trim().slice(0, 50),
    email: String(i.email).trim().slice(0, 200),
    amount: String(i.amount || "Paid").trim().slice(0, 100),
    status: i.status || "pending",
    duration_label: duration,
    ...exp,
    max_devices: Number(i.max_devices) || 1,
    license_devices: [],
    created_at: now,
    updated_at: now,
  };
  try {
    await db.execute(
      `INSERT INTO licenses
       (id, license_key, full_name, phone, email, amount, status, duration_label,
        expires_at, lifetime, max_devices, license_devices, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        lic.id,
        lic.license_key,
        lic.full_name,
        lic.phone,
        lic.email,
        lic.amount,
        lic.status,
        lic.duration_label,
        lic.expires_at,
        lic.lifetime,
        lic.max_devices,
        JSON.stringify(lic.license_devices),
        lic.created_at,
        lic.updated_at,
      ],
    );
  } catch (error: any) {
    if (error?.code === "ER_DUP_ENTRY") throw new Error("License key already exists.");
    throw error;
  }
  return lic;
}

async function handle(request: Request, path: string) {
  if (path === "market-context") {
    if (request.method !== "GET") {
      return json({ ok: false, error: "Method not allowed." }, 405);
    }
    return getMarketContext(request);
  }

  if (path === "market/candles") {
    if (request.method !== "GET") {
      return json({ ok: false, error: "Method not allowed." }, 405);
    }
    return getMarketCandles(request);
  }

  if (path === "health") {
    try {
      const mysql = await db();
      const [rows] = await mysql.execute(
        "SELECT id FROM app_config WHERE id = 1 LIMIT 1",
      );
      if (!(rows as unknown[]).length) {
        const error = new Error("App configuration row is missing.");
        Object.assign(error, { code: "APP_CONFIG_ROW_MISSING" });
        throw error;
      }
      return json({
        ok: true,
        service: "FR Jenu Bot Terminal Backend",
        status: "online",
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Backend health check failed:", error);
      return json(
        {
          ok: false,
          service: "FR Jenu Bot Terminal Backend",
          status: "unavailable",
          error: databaseErrorMessage(error),
          timestamp: new Date().toISOString(),
        },
        503,
      );
    }
  }

  const method = request.method;
  const body: any = method === "POST" ? await request.json().catch(() => ({})) : {};

  if (path === "admin/login") {
    try {
      const mysql = await db();
      const cfg = await getConfig(mysql);
      if (!isAdmin(cfg, body.password)) {
        return json({ ok: false, error: "Invalid admin password." }, 401);
      }
      return json({ ok: true });
    } catch (error) {
      console.error("Admin authentication service is unavailable:", error);
      return json(
        {
          ok: false,
          error: databaseErrorMessage(error),
        },
        503,
      );
    }
  }

  const mysql = await db();

  if (path === "config") {
    const cfg = await getConfig(mysql);
    if (method === "GET") { const { adminPassword, ...safe } = cfg; return json(safe); }
    if (!isAdmin(cfg, body.password)) return json({ ok: false, error: "Unauthorized: Invalid admin password." }, 401);
    const u: any = {};
    for (const k of ["apiKey", "authMode"]) if (body[k] !== undefined) u[k] = body[k];
    if (body.allowMasterApiKeyBypass !== undefined) u.allowMasterApiKeyBypass = Boolean(body.allowMasterApiKeyBypass);
    if (typeof body.adminPassword === "string" && body.adminPassword.trim()) u.adminPassword = body.adminPassword.trim();
    const next = { ...cfg, ...u };
    await mysql.execute("UPDATE app_config SET data = ? WHERE id = 1", [JSON.stringify(next)]);
    const { adminPassword, ...safe } = next;
    return json({ ok: true, config: safe });
  }

  if (path === "verify-key") {
    if (!body.key || typeof body.key !== "string") return json({ ok: false, error: "License key is required." }, 400);
    const key = body.key.trim().toUpperCase();
    const device = typeof body.device === "string" ? body.device.trim().slice(0, 200) : "device-unknown";
    const cfg = await getConfig(mysql);
    if (cfg.allowMasterApiKeyBypass && cfg.apiKey && key === String(cfg.apiKey).toUpperCase()) {
      return json({ ok: true, license: { id: "master_api_key", license_key: key, full_name: "VIP Master Admin", status: "approved", lifetime: true, duration_label: "Master API Key", max_devices: 999, license_devices: [device], created_at: new Date().toISOString() } });
    }
    const [licRows] = await mysql.execute(
      "SELECT * FROM licenses WHERE UPPER(license_key) = ? LIMIT 1",
      [key],
    );
    const lic = (licRows as any[])[0];
    if (!lic) return json({ ok: false, error: "License key not found. Please register or contact @codetrader to purchase." });
    lic.license_devices = normalizeLicenseDevices(lic.license_devices);
    if (lic.status === "blocked") return json({ ok: false, error: "This license has been blocked by administrator." });
    if (lic.status === "pending") return json({ ok: false, error: "Payment verification pending. Please wait for admin approval in the Admin Panel." });
    if (!lic.lifetime && lic.expires_at && new Date(lic.expires_at) < new Date())
      return json({ ok: false, error: `License key expired on ${new Date(lic.expires_at).toLocaleDateString()}. Please renew with admin.` });
    const devices: string[] = lic.license_devices || [];
    if (!devices.some((d) => d.trim().toLowerCase() === device.toLowerCase())) {
      if (devices.length >= lic.max_devices)
        return json({ ok: false, error: `Device limit reached (${devices.length}/${lic.max_devices} bound). Please ask admin to reset devices or upgrade limit.` });
      devices.push(device);
      lic.license_devices = devices;
      lic.updated_at = new Date().toISOString();
      await mysql.execute(
        "UPDATE licenses SET license_devices = ?, updated_at = ? WHERE id = ?",
        [JSON.stringify(devices), lic.updated_at, lic.id],
      );
    }
    return json({ ok: true, license: lic });
  }

  if (path === "register-key") {
    if (!body.full_name || !body.phone || !body.email) return json({ ok: false, error: "Full name, phone, and Gmail are required." }, 400);
    try {
      const lic = await createLicense(mysql, { full_name: body.full_name, phone: body.phone, email: body.email, amount: body.amount || "Pending Payment", duration: "1 Month", max_devices: 1, status: "pending" });
      return json({ ok: true, key: lic.license_key, license: lic });
    } catch (e: any) { return json({ ok: false, error: e.message || "Registration failed." }, 500); }
  }

  if (path.startsWith("admin/")) {
    const cfg = await getConfig(mysql);
    if (!isAdmin(cfg, body.password)) return json({ ok: false, error: path === "admin/login" ? "Invalid admin password." : "Invalid admin credentials." }, 401);
    if (path === "admin/keys") {
      const [rows] = await mysql.execute("SELECT * FROM licenses ORDER BY created_at DESC");
      const keys = (rows as any[]).map((lic) => ({ ...lic, license_devices: normalizeLicenseDevices(lic.license_devices) }));
      return json({ ok: true, keys });
    }
    if (path === "admin/create-key") {
      try {
        const lic = await createLicense(mysql, { custom_key: body.custom_key, full_name: body.full_name || "VIP Client", phone: body.phone || "+966554573612", email: body.email || "client@frkings.pro", amount: "Admin Minted", duration: body.duration || "1 Month", max_devices: body.max_devices || 1, status: "approved" });
        return json({ ok: true, license: lic });
      } catch (e: any) { return json({ ok: false, error: e.message || "Failed to mint key." }, 500); }
    }
    if (path === "admin/action") {
      const { id, action, duration, max_devices, deviceId } = body;
      if (!id || !action) return json({ ok: false, error: "License ID and action are required." }, 400);
      const [licRows] = await mysql.execute(
        "SELECT * FROM licenses WHERE id = ? OR license_key = ? LIMIT 1",
        [String(id).replace(/[,()]/g, ""), String(id).replace(/[,()]/g, "")],
      );
      const lic = (licRows as any[])[0];
      if (!lic) return json({ ok: false, error: "License not found." }, 400);
      lic.license_devices = normalizeLicenseDevices(lic.license_devices);
      if (action === "delete") {
        await mysql.execute("DELETE FROM licenses WHERE id = ?", [lic.id]);
        return json({ ok: true });
      }
      const u: any = { updated_at: new Date().toISOString() };
      if (action === "approve") {
        u.status = "approved";
        if (duration) { u.duration_label = duration; Object.assign(u, calculateExpiry(duration)); }
        if (Number(max_devices) > 0) u.max_devices = Number(max_devices);
      } else if (action === "block") u.status = "blocked";
      else if (action === "reset_devices") u.license_devices = [];
      else if (action === "remove_device" && deviceId)
        u.license_devices = (lic.license_devices || []).filter((d: string) => d.trim().toLowerCase() !== String(deviceId).trim().toLowerCase());
      else return json({ ok: false, error: `Unknown action: ${action}` }, 400);
      const setClauses: string[] = ["updated_at = ?"];
      const values: any[] = [u.updated_at];
      if (u.status !== undefined) { setClauses.push("status = ?"); values.push(u.status); }
      if (u.duration_label !== undefined) { setClauses.push("duration_label = ?"); values.push(u.duration_label); }
      if (u.expires_at !== undefined) { setClauses.push("expires_at = ?", "lifetime = ?"); values.push(u.expires_at, u.lifetime); }
      if (u.max_devices !== undefined) { setClauses.push("max_devices = ?"); values.push(u.max_devices); }
      if (u.license_devices !== undefined) { setClauses.push("license_devices = ?"); values.push(JSON.stringify(u.license_devices)); }
      values.push(lic.id);
      await mysql.execute(`UPDATE licenses SET ${setClauses.join(", ")} WHERE id = ?`, values);
      const [updatedRows] = await mysql.execute("SELECT * FROM licenses WHERE id = ? LIMIT 1", [lic.id]);
      const updated = (updatedRows as any[])[0];
      if (updated) updated.license_devices = normalizeLicenseDevices(updated.license_devices);
      return json({ ok: true, license: updated });
    }
  }

  if (path === "mysql/test") {
    try {
      await mysql.execute("SELECT 1");
      return json({ ok: true, message: "Successfully connected to MySQL.", tableStatus: "Active" });
    } catch (error: any) {
      return json({ ok: false, error: `Could not connect to MySQL: ${error.message || "Database error"}` });
    }
  }

  if (path === "signals") {
    if (method === "GET") {
      const pageSize = 1000;
      const signals: Record<string, unknown>[] = [];
      for (let offset = 0; ; offset += pageSize) {
        const [rows] = await mysql.execute(
          "SELECT * FROM signals ORDER BY created_at DESC, id ASC LIMIT ? OFFSET ?",
          [pageSize, offset],
        );
        const batch = rows as Record<string, unknown>[];
        signals.push(...batch);
        if (batch.length < pageSize) break;
      }
      return json({ ok: true, signals });
    }
    const s = body.signal;
    if (!s || !s.pair || !s.direction) return json({ ok: false, error: "Invalid signal payload." }, 400);
    const rec = { id: String(s.id || `sig_${Date.now()}`).slice(0, 100), pair: String(s.pair), market: s.market, timer: s.timer, mode: s.mode, direction: s.direction, entry: s.entry, expiry: s.expiry, accuracy: s.accuracy != null ? String(s.accuracy) : null, strength: s.strength != null ? String(s.strength) : null, created_at: new Date().toISOString() };
    await mysql.execute(
      `INSERT INTO signals
       (id, pair, market, timer, mode, direction, entry, expiry, accuracy, strength, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         pair = VALUES(pair), market = VALUES(market), timer = VALUES(timer),
         mode = VALUES(mode), direction = VALUES(direction), entry = VALUES(entry),
         expiry = VALUES(expiry), accuracy = VALUES(accuracy),
         strength = VALUES(strength), created_at = VALUES(created_at)`,
      [rec.id, rec.pair, rec.market, rec.timer, rec.mode, rec.direction, rec.entry, rec.expiry, rec.accuracy, rec.strength, rec.created_at],
    );
    return json({ ok: true, signal: rec });
  }

  return json({ ok: false, error: "Not found" }, 404);
}

export async function handlePublicApi(request: Request, path: string) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  return handle(request, path);
}
