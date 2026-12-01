# Deployment and operations

Current supported runtime: one local Next.js frontend + one FastAPI worker, FFmpeg/FFprobe and SQLite/disk storage. Use README.md and DEVELOPMENT.md for exact installation/configuration. `npm run dev` starts both; `npm run build` then `npm start` runs a production frontend locally. Models are optional for manual editing.

Do not deploy the current long-running Python/media worker as a short-lived serverless function. Hosted design later separates web/API from bounded background processing with durable object storage and queue/account ownership. No free host, sign-up eligibility, throughput or price is promised here. Oracle and Lightning are not prerequisites. No infrastructure or billing is activated by this work.

Preserve data/cutlist.sqlite3 and editor asset manifests/media together for backups; a project JSON alone does not contain footage. Stop writes or use SQLite backup APIs for a consistent database backup. Keep model weights optional/re-downloadable; never publish recordings/secrets in source archives. Existing analysis jobs retain their explicit expiry; creative editor projects must use independent persistence.

Development recovery is separate from application project recovery. AGENTS.md and HANDOFF.md drive session resumption. Local verified commits/bundles are not remote pushes. Before public production: secure HTTPS cookies/exact origins, setup disabled, real auth/authorization, storage limits/retention notices, worker isolation, job cancellation/retry, dependency review, health/log/error monitoring, CI tests and restore rehearsal. Production deployment still needs explicit approval.
