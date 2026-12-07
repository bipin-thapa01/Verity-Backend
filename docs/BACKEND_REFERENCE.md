# Backend Reference

## Overview

This repository contains the Express backend for Which to Buy. It authenticates users with Supabase, searches Daraz Nepal, records authenticated search terms, calculates a product-level score, and provides an on-demand endpoint that fetches Daraz reviews and analyzes them with Gemini.

The service is a single Node.js process. It does not contain a frontend, background worker, cache layer, or automated database migration runner.

## Stack

| Layer | Technology | Role |
|---|---|---|
| Runtime | Node.js, ECMAScript modules | Runs the server and scraper code. The package requires Node.js 22 or newer. |
| HTTP server | Express 5 | Routes, JSON request parsing, CORS headers, and middleware. |
| Authentication and data | Supabase Auth, PostgreSQL, `@supabase/supabase-js` | Signup, login, bearer-token verification, search-history inserts, and popular-search RPC calls. |
| External HTTP | Axios | Calls Daraz catalog, review, and Hamrobazaar endpoints. Gemini is called with native `fetch`. |
| AI | Gemini Developer API | Produces a review-text sentiment score, summary, and candidate positive/negative review highlights. |
| Configuration | dotenv | Loads local `.env` values into `process.env`. |
| Development runner | Nodemon | Restarts the server when watched files change. |
| Database DDL | PostgreSQL SQL in `supabase/get_popular_searches.sql` | Creates the search-count table, trigger, and RPC; it must be applied in Supabase SQL Editor manually. |

Dependencies are declared in `package.json` and pinned through `package-lock.json`. `cheerio` is installed but is not currently imported by the source. `scrapers/hamroBazar.js` exists, but its call from the active search route is commented out.

| Repository file | Purpose |
|---|---|
| `package.json` | Project metadata, npm scripts, and dependency ranges. |
| `package-lock.json` | Resolved dependency versions for reproducible npm installs. |
| `.env.example` | Safe list of environment variable names and defaults; contains no credentials. |
| `.env` | Local credentials/configuration; ignored by Git and intentionally excluded from this document. |
| `.gitignore` | Excludes `node_modules/` and `.env`. |
| `docs/BACKEND_REFERENCE.md` | This backend/API/implementation reference. |

## Run and configure

Install dependencies with `npm install`; run the production server with `npm start` and the local auto-reloading development server with `npm run dev`. The server listens on `PORT`, defaulting to `8000` locally; Render supplies its own port.

Copy the variable names from `.env.example` into the ignored local `.env` file and supply values there. Do not commit `.env` or expose `GEMINI_API_KEY` to browser code. On a deployed host, define the same variables in its secret/environment configuration.

| Variable | Required | Use |
|---|---:|---|
| `PORT` | No | Express listening port; defaults to `8000`. |
| `SUPABASE_URL` | Yes | Supabase project URL used by the Supabase client and per-user database client. |
| `SUPABASE_PUBLISHABLE_KEY` | Yes | Public/publishable Supabase key used to initialize the base client and authenticate PostgREST requests. The user access token is sent separately for authenticated inserts. |
| `SUPABASE_SERVICE_ROLE_KEY` | Required to persist AI training records | Server-only Supabase service-role secret used by the admin client to insert rows into the locked-down training table. Without it, analysis still succeeds but `trainingDataSaved` is `false`. |
| `GEMINI_API_KEY` | Required for review analysis | Server-side credential sent in the `x-goog-api-key` header. If missing, a request with written comments returns `503`; no-comment requests skip Gemini. |
| `GEMINI_MODEL` | No | Gemini model ID; defaults to `gemini-3.5-flash-lite`. |
| `FRONTEND_URL` | No | Signup confirmation redirect URL; defaults to `http://localhost:3000`. Add the production frontend URL to Supabase Auth's allowed redirect URLs. |

`npm test` is currently a placeholder that exits with an error; there is no automated test suite in this repository.

## HTTP conventions and middleware

- API routes are mounted under `/api` except for `/`.
- JSON request bodies are parsed with `express.json()`.
- CORS currently allows every origin (`*`), methods `GET,POST,PUT,PATCH,DELETE,OPTIONS`, and headers `Content-Type, Authorization`. `OPTIONS` requests receive `204`.
- `identifyUser` is global and optional: requests without an Authorization header continue as anonymous. If a header is present, it must be a valid `Bearer <access-token>` value; malformed, invalid, or expired tokens are rejected before route execution.
- The search, popular-search, and detailed-analysis routes do not require authentication. Search history is recorded only when middleware has attached a verified user.
- JSON errors generally use `{ "error": "..." }`; routes that define stable error codes also include `code`.

## API endpoints

### `GET /health`

Lightweight public health-check endpoint for uptime monitors. It performs no database or upstream requests and returns `200` with `{"status":"ok"}` while the Express process is serving requests. Responses use `Cache-Control: no-store`.

### `GET /`

Health/status response. It also reports the authenticated Supabase user when a valid bearer token was supplied.

**Response `200`:**

```json
{
  "message": "Server is running.",
  "user": null
}
```

For an authenticated request, `user` contains the Supabase Auth user object.

### `GET /api/me`

Returns the authenticated Supabase user. The route relies on the global optional-auth middleware.

**Response `200`:** `{ "user": <Supabase user> }`

**Response `401`:** `{ "error": "You must be logged in." }` when the request has no verified user.

### `GET /api/me/search-history?limit=20&offset=0`

Returns the current user's searches in reverse chronological order. Requires `Authorization: Bearer <Supabase access token>`. The email filter comes from the verified token, not from a request parameter. `limit` defaults to `20` and is capped at `100`; `offset` defaults to `0`.

**Response `200`:**

```json
{
  "history": [
    { "id": 1, "key": "jacket", "created_at": "2026-12-07T12:00:00+00:00" }
  ],
  "pagination": { "limit": 20, "offset": 0, "total": 1, "hasMore": false }
}
```

**Errors:** `401` when not authenticated; `400` for invalid pagination or an account without an email; `500` if the history query fails. Apply `supabase/get_popular_searches.sql` to install the own-history SELECT policy.

### `PATCH /api/me`

Updates the authenticated user's display name, password, or both. Requires `Authorization: Bearer <Supabase access token>` and a JSON body containing only `name` and/or `password`:

```json
{ "name": "New Name", "password": "a-new-password" }
```

Email changes are not supported; requests containing `email` or `mail` are rejected. **Success `200`:** `{ "message": "Profile updated successfully.", "user": <updated Supabase user> }`. **Errors:** `400` for invalid/unsupported fields or Supabase validation errors; `401` for an invalid/expired token; `502` if Supabase Auth is unavailable.

### `POST /api/signup`

Creates an account through Supabase Auth. JSON body:

```json
{
  "name": "Example User",
  "mail": "user@example.com",
  "password": "..."
}
```

The backend maps `mail` to Supabase's `email` property and stores `name` in Auth user metadata. Its email redirect is currently hard-coded to `http://localhost:3000` and must be changed for a deployed frontend.

**Success `201`:** message, `user`, and `session` from Supabase. The session may be `null` if email confirmation is required.

**Errors:** `400` for missing fields or Supabase signup error; `409` when Supabase returns a user with an empty `identities` array (existing account).

### `POST /api/login`

Authenticates with Supabase password auth. JSON body:

```json
{
  "mail": "user@example.com",
  "password": "..."
}
```

**Success `200`:** `{ "message", "user", "session" }`. The frontend should retain the session access token and send it as a bearer token on authenticated requests.

**Errors:** `400` for missing email/password; `401` for Supabase authentication failure.

### `GET /api/search?key=<query>`

Searches Daraz Nepal and Hamrobazaar and returns product cards. `key` must be a non-empty string. Every search increments the normalized global count. Authenticated requests also attempt a new `{ email, key }` insert into `public.search_history`, including repeated searches by the same user; anonymous requests do not create history rows. If the history insert fails, the route still attempts to increment the global count. Apply `supabase/get_popular_searches.sql` to the deployed Supabase project to allow repeated history rows and create the count RPC and trigger.

Example:

```http
GET /api/search?key=headphones
Authorization: Bearer <Supabase access token>  # omit for anonymous search
```

**Success `200`:**

```json
{
  "daraz": [
    {
      "name": "Product title",
      "itemId": "291633112",
      "image": "https://...",
      "priceShow": "Rs. 3,218",
      "discount": "16%",
      "ratingScore": "4.6",
      "review": "86",
      "sellerName": "Seller",
      "location": "Overseas",
      "inStock": true,
      "originalPrice": "Rs. 3,828",
      "itemSoldCntShow": "...",
      "itemUrl": "https://www.daraz.com.np/products/...-i291633112.html",
      "trustScore": 0.72
    }
  ]
}
```

The example values are illustrative; Daraz controls the actual types and availability of catalog fields. `trustScore` is computed by `scoreCalc/score.js`. `400` indicates an invalid/missing key; `502` indicates Daraz could not provide a usable product list.

### `GET /api/search/popular`

Returns up to six globally popular normalized search terms and their counts. It is available anonymously and exposes aggregate values only.

**Success `200`:**

```json
{
  "popularSearches": [
    { "key": "headphones", "search_count": 12 }
  ]
}
```

No recorded searches returns `{ "popularSearches": [] }`. The counts include anonymous and authenticated searches, while anonymous searches do not appear in individual history. An RPC/schema/cache/database failure returns `500` with `{ "error": "Could not load popular searches." }`; details are written to the backend log.

The endpoint calls `public.get_popular_searches()`. Its implementation and the summary table/trigger are in `supabase/get_popular_searches.sql`. That SQL must already have been run in the correct Supabase project.

### `POST /api/search/detailed-analysis`

Fetches all available Daraz review pages, computes the existing product-signals score, and—when written comments exist—calls Gemini for review sentiment and highlights.

The route accepts only HTTPS Daraz Nepal product links on `daraz.com.np` or `www.daraz.com.np`; the path must contain a Daraz product item ID. Absolute, protocol-relative, and root-relative product paths are supported. JSON body:

```json
{
  "itemUrl": "https://www.daraz.com.np/products/example-i291633112.html",
  "productSignals": {
    "priceShow": "Rs. 3,218",
    "originalPrice": "Rs. 3,828",
    "ratingScore": "4.6",
    "review": "86",
    "itemSoldCntShow": "100 sold"
  }
}
```

`productSignals` are the corresponding fields from the existing search result and are optional. If rating/review count are omitted, the route falls back to the values returned by Daraz's review endpoint. Price and sold-count fields are not available in that fallback and therefore contribute only if supplied. These values are caller-provided; the route does not independently refetch or verify the catalog signals.

**Success `200`, with comments:**

```json
{
  "itemId": "291633112",
  "productName": "Product title",
  "averageRating": 4.6,
  "reviewCount": 86,
  "commentCount": 80,
  "comments": [
    {
      "rating": 5,
      "title": null,
      "comment": "Original review text",
      "date": "20 Sep 2026",
      "reviewer": "A***r",
      "isAnonymous": true,
      "images": ["https://..."]
    }
  ],
  "trustScore": 0.81,
  "scoreBreakdown": {
    "productSignals": 0.77,
    "reviewSentiment": 0.85
  },
  "analysis": {
    "confidence": "high",
    "summary": "Balanced review summary.",
    "scoreMeaning": "Review-based satisfaction signal; it does not verify product or seller authenticity.",
    "positiveHighlights": [
      {
        "reviewIndex": 0,
        "reason": "The review reports a positive experience.",
        "comment": { "rating": 5, "comment": "Original review text" }
      }
    ],
    "concernHighlights": []
  },
  "trainingDataSaved": true
}
```

The final `trustScore` is the arithmetic mean of `scoreBreakdown.productSignals` and `scoreBreakdown.reviewSentiment`, rounded to three decimal places. The product-signals component reuses the existing heuristic score. Gemini's score is an estimate from review text and ratings; `confidence` is a simple comment-count band (`low` under 5 comments, `medium` under 20, otherwise `high`), not a calibrated model probability. Highlight entries reference source comment indices and include the original comment object.

If Daraz returns no written comments, the backend skips Gemini and returns `200` with `analysis: null`, `scoreBreakdown.reviewSentiment: null`, and `trustScore` equal to the product-signals score.

**Error responses:**

| Status | Code | Meaning |
|---:|---|---|
| `400` | `INVALID_ITEM_URL` | Missing, malformed, non-Daraz, or non-product URL. |
| `422` | `REVIEWS_PAGE_LIMIT` | Product exceeds the 100-page review-fetch limit. |
| `429` | `GEMINI_RATE_LIMIT` | Gemini rejected the request due to quota/rate limits. |
| `502` | `DARAZ_REVIEWS_RESPONSE_INVALID` | Daraz returned an unsupported review response shape. |
| `502` | `DARAZ_REVIEWS_FAILED` | Daraz request failed or returned an unexpected review payload. |
| `502` | `GEMINI_UPSTREAM_ERROR` / `GEMINI_INVALID_RESPONSE` / `GEMINI_ANALYSIS_FAILED` | Gemini failed or returned unusable analysis. |
| `503` | `AI_NOT_CONFIGURED` | Written comments exist but `GEMINI_API_KEY` is missing. |
| `503` | `DARAZ_REVIEWS_BLOCKED` | Daraz returned an anti-bot validation challenge for the review request. |
| `504` | `DARAZ_TIMEOUT` | Daraz review request timed out. |
| `504` | `GEMINI_TIMEOUT` | Gemini analysis timed out. |

The scraper requests 20 reviews per page, fetches later pages in batches of three, and caps fetching at 100 pages. The API returns all mapped comments with written text or a title, and does not return Daraz's full raw review object.

After a successful Gemini response, the backend attempts to save a training record. `trainingDataSaved` reports whether that insert succeeded. This is best-effort logging: a missing service key or database error is logged but does not discard the analysis response. No record is created when there are no comments or when Gemini fails.

## Score model

`scoreCalc/score.js` returns a normalized value from 0 to 1. It uses a Bayesian-style adjusted rating with a `4.2` prior and 20 prior reviews, logarithmic evidence saturation for review volume and sales, then integrity penalties/checks based on discount depth and the reviews-to-sales ratio. The helper parses formatted price and sold-count strings (including `k`/`m` suffixes).

The detailed-analysis score is deliberately decomposed:

1. `productSignals`: existing deterministic heuristic using the search result's price, original price, average rating, review count, and sold count.
2. `reviewSentiment`: Gemini's review-derived estimate.
3. `trustScore`: equal-weight mean of those two components when written comments exist; baseline-only when there are none.

This score is not a verified probability of authenticity or seller integrity. Gemini's API key is single-key configuration; quota errors are returned to the caller rather than bypassed by rotating keys.

## Data flow

### Authentication and search history

1. `identifyUser` reads `Authorization` if present and verifies the access token with Supabase Auth `getUser`.
2. On every authenticated `/api/search` request, the route creates a Supabase client with that bearer token and attempts a new insert into `search_history` using the verified email and trimmed key. Repeated searches are separate history rows; the insert trigger increments the popular-search count.
3. Anonymous searches call `public.increment_search_count()` directly and do not create a history row. If an authenticated history insert fails, the route also attempts this RPC so the search can still count.
4. `GET /api/me/search-history` selects only the verified user's own rows; the SQL migration installs the corresponding RLS SELECT policy.
5. `created_at` is expected to be supplied by a database default.

### Popular searches

1. The migration locks `search_history`, drops the accidental unique email and key constraints or standalone indexes, enables RLS, installs an own-email SELECT policy, and backfills missing aggregate keys from existing history rows without resetting counts already recorded (including anonymous searches).
2. `public.increment_search_count(search_key)` lowercases/trims a key and inserts or increments its aggregate row. It is granted to anonymous and authenticated roles; direct reads of the summary table remain revoked.
3. The `search_history` insert trigger calls the same increment function, so authenticated inserts count once. Anonymous searches call it directly and are not added to `search_history`.
4. The security-definer `get_popular_searches()` RPC returns the six highest counts, ordered by count then key.

### Product search

`GET /api/search` calls Daraz and Hamrobazaar concurrently, maps the available product fields, and returns whichever source succeeds. Every request also updates the aggregate search count; only authenticated searches are recorded in user history.

### Detailed analysis

1. The backend validates the Daraz Nepal product URL and extracts the item ID.
2. `darazReviews.js` calls Daraz's review-list endpoint and fetches all pages, then maps reviews to display-safe fields.
3. The backend applies the existing product-signals score using `productSignals` supplied by the caller, with rating and review-count fallbacks from Daraz.
4. With written comments, the backend sends product metadata and all mapped review text to Gemini once. The prompt treats review text as untrusted input and requests a JSON response with a 0–1 score, summary, and selected source indices.
5. Backend code validates the score and highlight indices, attaches the original comment objects, and combines component scores.
6. After a successful model response, the backend best-effort inserts the structured model input, exact prompt instructions, model output, product signals, and score components into `ai_review_analysis_training`. The API response reports insert success as `trainingDataSaved`.

## Source-file and variable reference

### `server.js` — application entry point

Creates the Express app, installs CORS and JSON parsing, mounts global user identification, defines the root route, mounts signup/login/me/search routers, and listens on the configured port.

| Binding | Purpose |
|---|---|
| `server` | Express application instance. |
| `port` | `PORT` or default `8000`. |
| `req`, `res`, `next` | Express request, response, and middleware continuation in CORS. |
| `login`, `signup`, `me`, `search`, `identifyUser` | Imported route/middleware modules. |

### `search.js` — search and analysis API routes

Owns popular-search, detailed-analysis, and product-search handlers.

| Binding | Purpose |
|---|---|
| `search` | Express router mounted at `/api/search`. |
| `req`, `res` | Express request/response in each handler. `req.user` and `req.accessToken` are set by auth middleware when a valid bearer token exists. |
| `data`, `error` | Supabase RPC result and RPC error in `/popular`. |
| `itemUrl` | Request's product URL for detailed analysis. |
| `parsedUrl`, `allowedHosts`, `itemIdMatch` | Parsed/validated URL, allowed Daraz Nepal hostnames, and extracted item ID. |
| `result` | Mapped reviews and product metadata from `scrapeDarazReviews`. |
| `suppliedSignals` | Optional client-supplied search-result values used by the product score. |
| `scoringSignals`, `initialScore` | Inputs and deterministic score from `calculateProductSignalsScore`. |
| `analysis`, `reviewSentimentScore`, `finalTrustScore`, `analysisDetails` | Gemini result, its score component, combined score, and the analysis fields returned to the client. |
| `trainingData`, `trainingDataSaved` | Private model-call capture passed to the persistence helper, and whether the database insert succeeded. |
| `searchKey` | Validated query parameter for catalog search/history. |
| `userSupabase` | Supabase client scoped with the verified current request's bearer token. |
| `darazJson`, `hamroBazarJson` | Scraper outputs; Hamrobazaar call is currently commented out. |
| `scrapeDaraz`, `scrapeDarazReviews`, `analyzeDarazReviews`, `calculateProductSignalsScore`, `supabase` | Imported scraper, analysis, scoring, and database modules. |

### `auth/identifyUser.js` — optional bearer-token authentication

| Binding | Purpose |
|---|---|
| `identifyUser` | Middleware that allows anonymous requests but validates any supplied Authorization header. |
| `req`, `res`, `next` | Express middleware context. |
| `authorization` | Raw Authorization header. |
| `scheme`, `accessToken`, `extra` | Parsed bearer scheme, token, and any invalid trailing components. |
| `data`, `error` | Supabase Auth `getUser` result. |
| `supabase` | Shared Supabase client used to verify the token. |

On success it sets `req.user` and `req.accessToken`. It does not make any endpoint private by itself.

### `auth/login.js` — password login

| Binding | Purpose |
|---|---|
| `login` | Router mounted at `/api/login`. |
| `req`, `res` | Express context. |
| `mail`, `password` | Input credentials; `mail` is translated to Supabase's `email`. |
| `data`, `error` | Supabase sign-in result/error. |
| `supabase` | Shared Supabase Auth client. |

### `auth/signup.js` — account creation

| Binding | Purpose |
|---|---|
| `signup` | Router mounted at `/api/signup`. |
| `req`, `res` | Express context. |
| `name`, `mail`, `password` | Signup input; name is stored as Auth metadata. |
| `data`, `error` | Supabase signup result/error. |
| `supabase` | Shared Supabase Auth client. |

### `config/supabase.js` — Supabase client configuration

| Binding | Purpose |
|---|---|
| `supabaseUrl` | Value of `SUPABASE_URL`. |
| `supabaseKey` | Value of `SUPABASE_PUBLISHABLE_KEY`. |
| `serviceRoleKey` | Optional value of `SUPABASE_SERVICE_ROLE_KEY`. |
| `supabase` | Shared publishable-key client. Module initialization throws if URL or publishable key is missing. |
| `supabaseAdmin` | Optional service-role client with session persistence/refresh disabled; used only for backend training-record inserts. |
| `createClient` | Supabase SDK factory. |

### `scrapers/daraz.js` — Daraz catalog scraper

| Binding | Purpose |
|---|---|
| `scrapeDaraz(searchKey, page = 1)` | Requests Daraz catalog and maps product-card fields. |
| `data` | Axios response body. |
| `listItems` | Daraz catalog product list; missing/non-array is treated as an invalid upstream response. |
| `filteredData` | Mapped product results returned to the route. |
| `item` | Raw Daraz catalog item while mapping. |
| `trustScore` | Existing score function used for each result. |

### `scrapers/darazReviews.js` — paginated review scraper

| Binding | Purpose |
|---|---|
| `REVIEW_API` | Daraz Nepal review-list endpoint. |
| `PAGE_SIZE` | Reviews requested per page (`20`). |
| `MAX_PAGES` | Maximum pages fetched for a product (`100`). |
| `PAGE_CONCURRENCY` | Later pages fetched in parallel per batch (`3`). |
| `fetchReviewPage(itemId, pageNo)` | Calls Daraz and validates the upstream envelope. |
| `data` | Raw Axios body for one review page. |
| `scrapeDarazReviews(itemId)` | Fetches pages, maps comments, and returns product/review summary. |
| `firstPage`, `totalPages`, `pageCount` | Initial result and page-count metadata. |
| `models` | Per-page Daraz response models. |
| `startPage`, `pageNumbers`, `index`, `nextPages` | Batch pagination loop state. |
| `comments`, `model`, `review` | Flattened mapped comments, page models, and raw review being mapped. |

### `scrapers/hamroBazar.js` — inactive Hamrobazaar scraper

| Binding | Purpose |
|---|---|
| `scrapeHamroBazar(searchKey, pageNumber = 1)` | Sends a POST search request to Hamrobazaar and returns its response body. |
| `data` | Axios response body. |
| `e` | Caught request error; Axios errors log status and response data before rethrow. |
|
The active search route currently comments out its call, so this scraper does not affect current API results.

### `scoreCalc/score.js` — deterministic product score

| Binding | Purpose |
|---|---|
| `trustScore(item, prior = 4.2)` | Returns a score from `0` to `1`, rounded to three decimals. |
| `clamp(x, lo, hi)` | Bounds a numeric value. |
| `logSat(n, full)` | Logarithmic evidence saturation relative to a reference volume. |
| `num(v)` | Extracts a numeric value from a formatted price string. |
| `price`, `orig` | Parsed sale and original prices. |
| `reviews`, `rating` | Parsed review count and rating/prior. |
| `m`, `sold` | Sold-count match and parsed sold volume; supports `k`/`m` suffixes. |
| `adj`, `quality` | Prior-adjusted rating and normalized quality component. |
| `evR`, `evidence` | Review evidence and combined review/sales evidence. |
| `checks`, `r` | Price/sales integrity checks and reviews-to-sales ratio. |

### `analysis/geminiReviewAnalysis.js` — Gemini review analysis

| Binding | Purpose |
|---|---|
| `DEFAULT_MODEL` | Default Gemini model ID. |
| `REQUEST_TIMEOUT_MS` | Gemini fetch timeout (`30,000` ms). |
| `responseSchema` | Required structured JSON fields from Gemini. |
| `asHighlights(candidates, comments)` | Validates returned indices, removes duplicates/out-of-range values, limits each list to three, and attaches original comments. |
| `candidates`, `comments`, `seen`, `candidate`, `reviewIndex`, `reason` | Highlight validation inputs and loop state. |
| `analyzeDarazReviews({ productName, averageRating, comments })` | Sends review data to Gemini and returns normalized analysis. |
| `apiKey`, `model` | Gemini credential and selected model from environment. |
| `controller`, `timeout` | Request cancellation and timer state. |
| `response`, `payload`, `responseText` | HTTP response, parsed Gemini envelope, and candidate JSON text. |
| `part` | Gemini text part while assembling its response. |
| `analysis` | Parsed model JSON after validation. |
| `PROMPT_VERSION`, `modelInput`, `promptText`, `generationConfig` | Versioned prompt/data capture and request settings saved for future dataset reconstruction. |
| `trainingData` | Internal-only record metadata, exact structured input, prompt, generation settings, and raw parsed model output; removed from the client response. |
| `error` | Typed/configured error with `code` and sometimes `status`; route maps it to HTTP errors. |

### `training/saveAIReviewRun.js` — training-record persistence

Inserts a successful analysis capture into `public.ai_review_analysis_training` using `supabaseAdmin`. It deliberately returns a boolean and logs failures instead of failing the analysis request.

| Binding | Purpose |
|---|---|
| `saveAIReviewRun(record)` | Maps a normalized record object to database column names and inserts one row. |
| `supabaseAdmin` | Optional service-role client. If absent, no insert is attempted. |
| `record` | Product ID/name, model/prompt metadata, product signals and scores, model input/prompt/config/output, and normalized analysis. |
| `error` | Supabase insert error; only code/message are logged. |

### `supabase/get_popular_searches.sql` — database setup and aggregate maintenance

Creates/rebuilds the `public.search_term_counts` aggregate, installs the `search_history` insert trigger, and defines `public.increment_search_count(text)` and `public.get_popular_searches()`. It drops the `search_history_email_key` and `search_history_key_key` unique constraints and standalone unique indexes, if present, so one user can save repeated searches while leaving any email foreign key intact. Anonymous searches call the increment RPC directly; the history trigger uses it for authenticated searches.

| SQL binding | Purpose |
|---|---|
| `sh` | Source alias for `public.search_history` during the backfill query. |
| `counts` | Alias for `public.search_term_counts` during upsert and top-count query. |
| `normalized_key` | Trigger-local lowercased/trimmed search key. |
| `NEW.key` | Search key from the row that fired the trigger. |

The migration takes a transaction-level table lock during backfill/trigger setup, preserves existing aggregate counts, then sends `NOTIFY pgrst, 'reload schema'`. It does not delete rows from `search_history`. Apply it in Supabase SQL Editor; this repository does not run migrations automatically.

`public.search_history` is expected to exist before this script runs. The application expects its `email` and `key` columns; the existing table also has an ID and creation timestamp, with `created_at` normally supplied by a database default. The migration drops the known `search_history_email_key` and `search_history_key_key` unique constraints or indexes so searches can be repeated; it does not create the history table or its email foreign key.

`supabase/create_ai_review_analysis_training.sql` is separate from this migration. It creates the training capture table and indexes, enables RLS, removes public/anonymous/authenticated table access, and permits inserts by `service_role` only.

## Operational notes and constraints

- Search history depends on an INSERT RLS policy permitting the authenticated user's email. The backend uses the verified user's token for the insert. A failure is logged but does not fail search results.
- Popular-search RPC execution is granted to `anon` and `authenticated`; it returns aggregate keys/counts, not individual history rows.
- `productSignals` in the detailed-analysis request are supplied by the frontend and are not independently verified server-side. Treat resulting scores as informational, not security or financial decisions.
- A successful Daraz response can still take time because every available review page is fetched before Gemini is called. Gemini is one outbound model request per non-empty product analysis; the service uses one configured API key and returns quota errors rather than rotating keys.
- Daraz's review endpoint and payload are external dependencies and may change. The scraper maps its expected `success`, `model.items`, and pagination metadata shape and reports validation challenges as `DARAZ_REVIEWS_BLOCKED`.
- The frontend should send `Authorization: Bearer <access-token>` on login-aware searches. It should never send or receive the Supabase publishable secret or Gemini API key.
- The server currently has no request rate limiter, response cache, centralized error middleware, logging framework, or graceful-shutdown handler.
