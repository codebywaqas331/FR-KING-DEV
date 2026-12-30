import mysql from "mysql2/promise";

let pool: mysql.Pool | undefined;

export function getMySqlPool() {
  if (!pool) {
    const host = process.env["MYSQL_HOST"];
    const database = process.env["MYSQL_DATABASE"];
    const user = process.env["MYSQL_USER"];
    const password = process.env["MYSQL_PASSWORD"];
    if (host === undefined || database === undefined || user === undefined || password === undefined) {
      throw new Error("MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER, and MYSQL_PASSWORD must be configured.");
    }

    pool = mysql.createPool({
      host,
      port: Number(process.env["MYSQL_PORT"] || 3306),
      database,
      user,
      password,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      enableKeepAlive: true,
      dateStrings: true,
      ...(process.env["MYSQL_SSL"] === "true"
        ? {
            ssl: {
              rejectUnauthorized: process.env["MYSQL_SSL_REJECT_UNAUTHORIZED"] !== "false",
            },
          }
        : {}),
    });
  }
  return pool;
}

export function normalizeJson(value: unknown, fallback: unknown) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
}
