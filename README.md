# GreenBasket Server

The server is the GreenBasket REST API. It uses Express, TypeScript, MongoDB, Better
Auth, and Zod validation.

## Requirements

- Node.js 20.9 or later
- npm
- A reachable MongoDB instance
- A Google Gemini API key for the AI assistant

## Local setup

```sh
npm ci
cp .env.example .env
```

In PowerShell, use `Copy-Item .env.example .env`. Edit `server/.env` before starting:
configure `MONGODB_URI`, set a unique `BETTER_AUTH_SECRET` with at least 32 characters,
and set `GEMINI_API_KEY`. The example values are for local development only.

Start the API:

```sh
npm run dev
```

The API listens on `http://localhost:5000` by default. REST endpoints are mounted under
`/api/v1`; Better Auth is mounted under `/api/auth`.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | HTTP port; defaults to `5000`. |
| `CLIENT_ORIGIN` | No | Primary exact client origin used for redirects and CORS; defaults to `http://localhost:3000`. |
| `CLIENT_ORIGINS` | No | Comma-separated additional exact origins allowed by CORS and Better Auth; `http://localhost:3000` and `https://greenbaskets-client.vercel.app` are always allowed. |
| `BETTER_AUTH_URL` | No | Server origin used by Better Auth; defaults to `http://localhost:5000`. |
| `BETTER_AUTH_SECRET` | Yes | Private secret of at least 32 characters. Generate a unique value; do not reuse the example. |
| `MONGODB_URI` | Yes | MongoDB connection URI. |
| `DB_NAME` | No | MongoDB database name; defaults to `greenbasketDB`. |
| `GEMINI_API_KEY` | Yes | Google Gemini API key used by the AI assistant. |
| `GEMINI_AI_MODEL` | Yes | Gemini model name, for example `gemini-2.5-flash`. |
| `SSLCOMMERZ_STORE_ID` | For payments | SSLCommerz store ID. |
| `SSLCOMMERZ_STORE_PASS` | For payments | SSLCommerz store password. |
| `SSLCOMMERZ_STORE_IS_LIVE` | For payments | Set to `true` only for an approved live payment configuration; otherwise use `false`. |
| `ADMIN_PASSWORD` | For admin seeding | Password used by the optional `npm run seed:admin` command; use a strong local secret. |

Never commit `.env` or use development credentials in production.

## Useful scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the API with file watching |
| `npm run build` | Compile the server |
| `npm start` | Start the compiled server |
| `npm run typecheck` | Run TypeScript without emitting files |
| `npm test` | Run server unit tests |
| `npm run seed:admin` | Create the initial admin account using `ADMIN_PASSWORD` |

## API and implementation notes

- API prefix: `/api/v1`
- Authentication endpoints: `/api/auth`
- MongoDB must be reachable before server startup.
- See the shared [API design](../docs/04-api-design.md) and
  [deployment guide](../docs/09-deployment-guide.md) for additional context.
