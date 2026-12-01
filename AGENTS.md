@/home/jover/.codex/RTK.md

# Cutlist development instructions

## RTK command output and native agents

Read `/home/jover/.codex/RTK.md` in the main agent and native subagents. Run ordinary commands such as `git status`, `git log` and `rg` normally; allow the installed integration to optimize supported output automatically. Do not manually add RTK prefixes merely to make verification counters increase. Batch related read-only commands when useful and preserve complete errors and exit statuses.

Treat condensed output as the complete result unless it explicitly supplies a recovery path. Use `rtk bypass <cmd>` only when output is unusable: unexpectedly empty, inconsistent with its exit code, or garbled. Do not bypass merely because output is shorter.

For RTK verification, record `rtk gain` or `rtk gain --format json` before and after real main-agent and native-subagent commands. Statistics are global and RTK token estimates are not billed model-token measurements; do not add the same global snapshot across agents or credit pre-existing savings. Confirm output compression separately from statistics recording. If the history database is read-only or counters do not advance, report the observed limitation and unrecorded delta honestly; do not reset statistics, relocate the database or bypass sandbox permissions to manufacture savings. Instructions alone do not prove hook execution or inheritance.

Do not install duplicate hooks, run RTK initialization/uninstallation, or rewrite existing Codex/RTK configuration during routine development. Reuse the installed integration and preserve Agent Office configuration, statuses, peer checks and the recovery protocol below. Read-only audits may share this checkout with no owned source files; implementation agents still require separate branches/worktrees and disjoint ownership. See `docs/RTK_VERIFICATION.md` for the latest measured behavior and sandbox limits.

## Product and preservation

Build a real drag-and-drop video editor incrementally. Read docs/PRODUCT_VISION.md, docs/FEATURE_BACKLOG.md and docs/ROADMAP.md. Preserve the working Next.js/FastAPI clip discovery, transcripts, trimming, framing, previews, exports and saved analysis jobs. Never replace a working feature with a placeholder. Keep manual editing usable without model downloads or paid APIs. Target an 8 GB laptop. Original media is immutable; one versioned project graph drives timeline, preview and export. Marketplace configurations must never execute code.

## Mandatory session recovery

At every new session, before implementation:
1. Read this file, docs/ROADMAP.md, docs/CHECKPOINT.md, docs/HANDOFF.md, docs/AGENT_TASKS.md, docs/IMPLEMENTATION_STATUS.md and docs/KNOWN_ISSUES.md.
2. Inspect Git status, branch, HEAD and worktrees; compare docs/tasks.json with actual files, commits and tests. Treat uncommitted files as unfinished work to preserve, never as permission to discard.
3. Recover unfinished agent work and inspect the diff before integrating. Do not regenerate completed features or repeat expensive media/model analysis without a reason.
4. Run checks relevant to the interrupted task. Resume the earliest incomplete, unblocked task; reinitialize only agents necessary for it.

The master specification is persisted in the vision, roadmap, architecture and acceptance documents. The user need not resend it. Documentation is evidence of intent; implementation and actual test output establish completion.

## Continuous checkpoints and task states

Maintain docs/PRODUCT_VISION.md, docs/ROADMAP.md, docs/IMPLEMENTATION_STATUS.md, docs/AGENT_TASKS.md, docs/CHECKPOINT.md, docs/HANDOFF.md and docs/KNOWN_ISSUES.md throughout work, not just on exit. docs/tasks.json is the structured backlog. Each unique task ID has exactly one state: PENDING, IN_PROGRESS, BLOCKED, REVIEW_REQUIRED, TESTING, COMPLETED. Record acceptance criteria, owner, dependencies and actual validation. Complete only when criteria pass; distinguish authored tests from executed tests and optional skips.

After every meaningful task or milestone, update the backlog, implementation status and handoff, then run `npm run checkpoint`. Record phase/task, completed/in-progress/pending work, assignments/dependencies, changed files, decisions, tests/results, bugs, uncommitted state, branch/commit/worktree locations and exact next steps. The checkpoint command inventories Git and tasks; it never invents test results or marks tasks complete. Keep work in small recoverable units. Assume any agent can stop without notice. If usage information approaches exhaustion, save and test current work before starting another large task; otherwise checkpoint continuously.

Use local Git commits for verified changes, stage only reviewed owned files, and preserve existing user modifications. Never discard unfinished work or push remotely without authorization. If .git is read-only, do not bypass sandbox permissions: work in an independent local clone/worktrees, integrate reviewed files, and persist a Git bundle in ignored data/development-recovery. /tmp worktrees are disposable; never rely on them as the only recovery copy. Source changes and handoff must remain in this checkout. Record actual branch/hash plus isolated integration branch/hash separately.

## Agent coordination

Use actual agents when supported, a small number concurrently (maximum three children here). Lead owns shared contracts, integration, backlog, checkpoints and status docs. Allocate separate branches/worktrees and disjoint files; never concurrently edit shared core files. Nine functional roles are architect/PM, UI, engine, AI, media, backend, business, QA/security and DevOps. One agent can cover several roles; document real assignments, not fictional activity. Each agent must report changed files, executed tests/results, unresolved issues and dependencies. Independently review major changes before acceptance.

Only the lead may modify the shared integration checkout. Agents must set the working directory explicitly for every Git mutation and use their own worktree, including when preparing test harnesses. Before pushing, verify the intended commit and its complete diff, then push that exact commit hash rather than a moving HEAD. If an unintended commit reaches a remote branch, preserve the work and correct the branch with a reviewed non-force follow-up commit.

Use Agent Office skill/status/peers when available; no secrets or customer media in statuses. Persist tasks independently so Office availability does not affect recovery. If unavailable, continue locally.

Maintain two or three active native specialized workers whenever independent tasks are available. Keep reusable specialist configurations in `.codex/agents/` using the supported Codex schema. Use the installed FFmpeg skill at `/home/jover/.agents/skills/ffmpeg-skill/` for media processing, rendering, caption validation and export testing; apply its workflow where relevant. Preserve the existing RTK integration in all agents and do not repeat completed RTK verification without a specific reason.

Resume feature development after lightweight recovery checks. Continue to the next unblocked task after each verified task, checkpoint or phase; document blockers and pursue independent work. Use targeted tests during development and comprehensive verification at phase boundaries. Stop only when the active objective is complete, a mandatory usage limit is reached, or no safe unblocked work remains.

## Engineering and permissions

Prefer extending the existing Next.js/TypeScript, FastAPI, SQLite, native browser playback and FFmpeg stack. Source frames and project frames are separate; new editor v1 uses integer 30 fps project frames. New editor storage must not inherit expiring analysis-job retention. Uploaded text/model instructions/templates are untrusted. Validate project ownership, references, numeric ranges, upload sizes and render costs server-side. No arbitrary paths, URLs, shell execution or generated code from project data. Never send private footage to external models without disclosure and authorization.

Run meaningful model, API/media and browser tests. Export must match supported preview behavior; explicitly reject unsupported graphs instead of silently ignoring them. Log actual performance without claiming measured long-stream speedup. Document unsupported advanced controls instead of displaying decorative buttons.

Routine reversible implementation is authorized. Ask only for consequential destructive migrations, paid services, production deployment or real billing activation. Payment provider selection requires owner eligibility/country/payout/tax verification; development billing stays sandbox. Marketplace follows a stable editor and subscription foundation. No secrets in Git, no unnecessary paid dependencies.

The user authorizes routine dependency installation, tests, local servers, Git branches, worktrees, commits and pushes to the existing Cutlist GitHub repository. After a completed phase or substantial verified milestone, commit and push reviewed changes automatically: verify the intended remote, inspect staged changes for secrets and private media, respect branch protection and never force-push. Preserve existing user work and inspect development branches and recovery bundles before assuming main is current. Do not spend money, activate production billing, deploy to production, expose credentials or modify unrelated personal files.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
