# RTK verification — December 1, 2026

This records actual execution, not a hook installation or token-savings forecast. RTK reports version1.3.0. Repository `/home/jover/CutList` was clean on main at `cc3097ad3ff5fe6bdc560c64b85f9485d353b7e2` before the requested documentation updates. The user's newer commit is preserved; the previous temporary development worktrees were absent.

## Result

**Effective automatic command-output compression works in the main agent and two actual native subagents. Statistics recording cannot be verified in this sandbox: the existing RTK history database is read-only from all three contexts.** No extra token savings are claimed.

The tool path available to all three agents was `functions.exec` → `tools.exec_command`. Ordinary commands were issued without manual RTK prefixes. The native agents were real `/root/rtk_editor_audit` and `/root/rtk_media_audit`, created with native delegation; no agents were simulated. They independently inspected the editor read adapter and media export code, respectively, and made no file changes. Both initially reported unchanged counters; follow-up controls established compression independently of those counters.

## Actual before/after global statistics

The first `rtk gain` established the baseline. `rtk gain --format json` confirmed it before main-agent Git/search checks; both native agents collected matching before/after snapshots. A final main-agent snapshot remained identical.

| RTK metric | Before | After | Recorded delta |
|---|---:|---:|---:|
| Commands | 1 | 1 | 0 |
| Input token estimate | 25 | 25 | 0 |
| Output token estimate | 12 | 12 | 0 |
| Saved token estimate | 13 | 13 | 0 |
| Savings percentage | 52.0% | 52.0% | unchanged |
| Recorded execution time | 6ms | 6ms | 0ms |

History still contains only the pre-existing `rtk git status` entry, timestamped12-01 18:54. Those13estimated saved tokens predate this test and are not credited to it. Global snapshots are shared, not per-agent counters, and must not be summed across agents. RTK estimates are not measured billed-model usage. `rtk gain --by-method --format json` returned an empty hook list; by-pipeline returned no records. No counters were reset or relocated.

## Commands and observed output

| Context | Ordinary commands actually executed | Result |
|---|---|---|
| Main | git status --short; git status; git log -4 --oneline; git log -5 --oneline; rg -n 'class CaptionLookup\|function captionAtFrame\|createPreviewIndex' app/editor/playback.ts worker/editor_render.py; rg --files app/editor | Exit0; condensed full status/grouped10file search; ordinary line-numbered code matches |
| Native editor audit | git status --short; git log -2 --oneline; rg -n 'captionAtFrame\|previewItemsAt\|createPreviewIndex' app/editor/playback.ts; git status; rg --files app/editor | Exit0; same condensed full status; grouped10file search; actual cached immutable read adapter inspected |
| Native media audit | git status --porcelain=v1; git log -3 --oneline -- worker/editor_render.py; rg -n 'CaptionLookup\|caption_lookups\|ass_frame_stamp' worker/editor_render.py; git status; rg --files worker -g '*editor*' | Exit0; same condensed full status; grouped8file search; actual per-job lookup use inspected |

Full status, run directly before documentation changes in all three contexts, returned:

```text
* main...origin/main
clean — nothing to commit
```

The read-only control called `/usr/bin/git status` via Python subprocess without an RTK prefix. All three controls returned standard Git text,100characters/four lines, exit0 and empty stderr:

```text
On branch main
Your branch is up to date with 'origin/main'.

nothing to commit, working tree clean
```

The file searches were similarly grouped by directory: `app/editor/ (10 files)` and `worker/ (8 files)`. Thus short/empty status output alone was not used as proof. Log/search commands that already have small output need not look different to be eligible for optimization. No token savings were inferred from character counts.

## Sandbox and hook attribution

A non-mutating probe in each context attempted only to open the existing `/home/jover/.local/share/rtk/history.db` with O_RDWR, closing it immediately if successful. Every probe failed with **OSError30, Read-only file system (EROFS)**. No rows/files were written, no database was created, no permissions were bypassed and no alternate database was used. Tracking is enabled in the existing RTK config. This is a concrete accounting limitation; silent, unchanged counters are not proof that output compression failed. No hook/command execution error was surfaced during ordinary checks.

The installed user hooks.json contains one RTK handler: PreToolUse, matcherBash, command`rtk hook codex`. The visible tool names differ from that literal matcher. Because effective output optimization is present, this audit does not assume a matcher failure or edit it based on names alone. It confirms inherited behavior, **not independently traced delivery of a particular internal hook event**. The unavailable statistics/method records prevent that stronger attribution.

An isolated `rtk hook check --agent codex git status` diagnostic returned `rtk git status`; this is a dry-run rewrite, not an executed Git command and not credited savings. Direct handler diagnostics with three tool-name payloads returned empty output/exit0 and were not treated as native inheritance evidence. The conclusions above use real native agents and ordinary output/control comparisons. A writable normal-user session can repeat the same checks to verify usage accounting; this audit did not weaken sandbox restrictions.

## Permanent instructions and preserved configuration

AGENTS.md now imports `/home/jover/.codex/RTK.md` and explains ordinary commands, narrowly scoped bypass, native-agent verification, shared/global estimated counters, read-only statistics handling, and no duplicate hooks/initialization/database relocation. Existing Agent Office and development/recovery instructions remain intact. Agent Office status/peers were used through the existing integration; no replacement was installed.

No Codex/RTK configuration or hook file was changed. SHA256 comparisons cover ~/.codex/hooks.json, ~/.codex/config.toml, ~/.codex/RTK.md and ~/.config/rtk/config.toml. Exactly one RTK handler remains in the inspected user hooks.json. No init/uninstall, paid service, model/dependency install, deployment or remote push occurred.

Official OpenAI documentation was consulted for background only: [plugin hook configuration](https://developers.openai.com/plugins/build/plugins). It is not evidence for local execution; the measured commands and permission probes above establish this result.

Evidence JSON/config hashes live under ignored `data/development-recovery/test-evidence/rtk-2026-12-01`. The initial JSON is explicitly transcribed from the initial tool response; final JSON is captured directly from rtk gain. No Cutlist application code changed, so expensive media/model regressions were not repeated. Recovery/backlog validation and instruction-preservation checks are recorded in the handoff. Editor UI-005 remains TESTING and its normal-browser gate is unaffected.
