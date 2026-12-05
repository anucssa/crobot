# Quote sync cache

The `/quotes` route serves cached data only. There are no Discord quote requests at startup: the first refresh is scheduled one hour after the bot begins listening, and refreshes repeat hourly after completion. The existing backwards pagination stops at the newest message seen by the last successful scan, waiting one minute between pages. The initial history scan may take a while, without monopolizing the bot.

The cache and its last completed checkpoint are saved together to `data/quotes-cache.json` (or `CROBOT_QUOTE_CACHE_PATH`). Keep this private, writable file across restarts. Failed or interrupted scans leave the previous checkpoint and data intact; the next hourly scan retries from it. The route returns 503 with Retry-After until the first successful scan, and serves the prior cache during later refreshes. Old message edits and deletions are not comprehensively reconciled.

```sh
npm run build
node --test dist/quote-history.test.js
```

No Discord credentials are needed for the tests.
