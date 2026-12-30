# FR Jenu Bot

## Technology
- Next.js App Router with React and TypeScript
- MySQL 8.0+ via `mysql2/promise`
- Node.js 20.9+ runtime

The client-side trading interface is in `src/app`, and `/api/public/*` is
implemented as a Next.js Route Handler backed by the Hostinger MySQL tables
(`licenses`, `signals`, and `app_config`).

## Hostinger MySQL setup
1. Create a MySQL database and database user in Hostinger.
2. Open phpMyAdmin, select that database, choose Import, and import `database.sql`.
3. Copy `.env.example` to `.env` and replace every placeholder with your own Hostinger credentials and API keys.
4. Set the same environment variables in the Hostinger Node.js application settings. Do not upload `.env.example` as live credentials.
5. Build and start the Next.js application using the Hostinger Node.js hosting controls.

Required environment variables: `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`,
`MYSQL_USER`, `MYSQL_PASSWORD`, and `ADMIN_PASSWORD`. API keys are optional
until their corresponding market-data providers are configured.

## Build and start
```sh
npm ci
npm run build
npm run start
```

For local development, run `npm run dev`. The application requires a Node.js
hosting plan; ordinary PHP-only shared hosting cannot run Next.js or its API
routes.

## Health check
After deployment, open `/api/public/health`. A successful response reports
`status: online`.

## Security
- Never commit or publicly upload `.env`.
- Use a unique, long `ADMIN_PASSWORD`.
- Rotate any database passwords or API keys that have previously been exposed in an archive, screenshot, or chat.
- The API must be served over HTTPS.
