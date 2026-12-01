# Persistent feature acceptance register

This register preserves the full product direction across sessions. It is not a shipped-feature list. Split each future phase into uniquely identified tasks in tasks.json before work. Acceptance requires real behavior and tests. Current evidence lives in IMPLEMENTATION_STATUS.md and agent reports.

## Website and dashboard

Public product landing/features, interactive real sample demo, configurable pricing, template discovery, help/FAQ, accurate terms/privacy, contact/feedback. Do not invent a legal entity, commercial terms, support address or payment eligibility. Dashboard: recent/new/duplicate projects; blank/upload/clipping/template/Magic Edit starts; saved templates; assets; brand kits; jobs/export history; settings/usage/subscription; folders/search. Desktop editor priority; mobile dashboard first, touch editing progressively.

## Editing workspace and interaction

Top project controls, left media/block library, central interactive canvas, right contextual properties, bottom multitrack, optional transcript/AI. Collapsible/resizable panels; readable type and controls, useful keyboard focus/shortcuts, dark/light themes. Original restrained creative-app visual identity. Avoid fake controls, decorative AI dashboards, excessive cards/glows/gradients.

Consistent drag sources: local video/images/audio, suggested clips/transcript selections, text, caption styles, stickers/shapes, transitions/effects/animations/layouts, B-roll/overlays/filters, recipes/templates/brand assets. Compatible track/canvas/clip drop targets with meaningful contextual outcomes. Ghost/preview, valid/invalid feedback, snapping/autoscroll, automatic tracks, multi-item selection and drag, collision validation, Escape/cancel, click/keyboard equivalents. One completed gesture is one undo step.

Timeline: source reuse/reorder/repeat; separate source and timeline frame time. Main/additional video/image/audio/music/caption/text/effect/overlay tracks. Trim/split/ripple delete/ripple edit/duplicate/copy/paste; grouping; lock/hide/mute; zoom/scrub/waveforms/filmstrips/markers/ranges/multiselect; speed/track resize/overlap policy. Nested compositions later. Single versioned project graph holds assets/tracks/instances/ranges/transforms/effects/keyframes/captions/transitions/audio/templates/metadata. Preview/export cannot diverge into disconnected models.

Canvas: direct move/resize/rotate/crop, alignment/snapping, layer order/selection, safe zones, opacity/masks/borders/shadows/background, groups/multiselect, zoom/fullscreen. Aspect ratios9:16/16:9/1:1/4:5/custom; preserve intent and reviewable automatic reframe. Platform safe zones labelled accurately.

## Smart Edit Blocks and recipes

Every block: stable ID/category/version, demonstrable preview/defaults/settings/compatible targets/duration/entitlement metadata, safe declarative serialization and tested preview/export adapters. Extensible registry, never arbitrary executable marketplace code.

Caption styles: animated/word/karaoke/keywords/podcast/minimal/gaming/documentary/custom typography. Motion: punch/slow/subject zoom, shake/pan/bounce/pop/impact/tracking. Visual: blur/pixel/glitch/grain/vignette/color/background/motion blur/light/highlights. Transitions: fade/dissolve/slide/swipe/zoom/blur/flash/spin/configurable. Audio: fades/enhancement/noise reduction/normalize/ducking/sound effects/beat sync/impact/transitions. Layout: podcast/gaming/reaction/PiP/split/interview/news/comparison/talking head/education. B-roll: licensed supporting footage/images/callouts/graphics.

Recipes coordinate editable blocks, captions/framing/zoom/transitions/music/sounds/branding/B-roll/intro/outro/conditional rules. Template Studio visually builds/saves/duplicates/previews/applies recipes with personal and controlled sharing; batch application/brand kits later. A viral-style recipe never claims guaranteed virality or invented licensed assets.

## Intelligence and transcript editing

Preserve/improve hybrid evidence: relative audio rises, verified sound events (laughter/applause/reactions), intensity/tone/rhythm/pauses; transcript hooks/claims/questions/answers/stories/emotion/punchlines/complete thoughts/topic/quotes; observed scene/motion/subject/speaker/reactions/screen activity. External replay/engagement only supported authorized real data. Configurable scoring/confidence/explanations, setup-to-payoff duration optimization and source-overlap removal. Modes: funny/gaming/education/podcast/emotion/story/hooks/action/custom topics. Suggestions/passages drag to editor. Loudness alone never confirms laughter.

Magic Edit: target/style/intensity (minimal/balanced/dynamic/high-energy/cinematic/custom), coherent clip arrangement, reviewed pause/filler removal, hooks/captions/framing/zooms/B-roll/transitions/authorized music/normalization/brand/outro/export settings, multiple individually editable variants. Underlying originals immutable; review proposed changes first.

AI Director: natural language -> provider-independent typed validated edit operations -> proposed change list -> accept/reject -> undo. Examples: captions, pauses, cinematic section, meaningful zoom, location B-roll suggestion, Short/aspect/color, three variants, punchline sound, opening hook. No arbitrary generated code or browser secrets; explicit external provider media consent and usage/cost accounting. Do not label deterministic keyword rules as a model understanding the video.

Transcript: seek words/cues, select/drag/remove/reorder passages, search, supported speakers, filler/silence detection, captions and corrections. Typo correction never removes footage. Use actual timing; mark estimated word boundaries. Optional advanced speech: word timestamps, speaker identification, multilingual/translation, profanity edits, filler/silence removal, voice isolation/normalization/denoise/beat detection and safe-position subtitles. All generated results manually correctable.

## Persistence, business and security

Autosave/manual save, bounded undo/redo, crash drafts, revision history, duplicate/folders/search, missing-media relink, portable project files, export history and recoverable jobs. Explicit retention, notice/export opportunities at limits; no silent creative-project expiry.

SaaS: real auth/authorization and tenant ownership, durable PostgreSQL/object-storage adapters/shared queues when justified, controlled signed media, atomic metering/reservations/refunds, configurable Free/Creator/Studio entitlements, AI/render/analysis/storage quotas, brand kits/client workspaces, admin and subscription/billing history/upgrades/downgrades/cancel. Verify payment eligibility/country/payout/taxes first; sandbox billing until explicit real activation approval. No permanent made-up prices or unlimited compute promise.

Batch clipping/bulk edit/multiple exports/repurposing/client workspaces/comments/collaboration follow secure core. Marketplace follows subscriptions and stable templates: creator publishing/preview/favorites/free or paid/rating/follow/products; rights/moderation/refunds/verification/malicious data protection/payouts and revenue shares gated by legal/operational review. Uploaded assets are not assumed licensed for redistribution.

Security: owner checks on every media/project/job/export, safe uploads/types/sizes, rate/resource limits, secrets, signed media, verified billing webhooks, dependency audit, account/media deletion/retention, isolated subprocess/container work and audit logs. Transcripts/templates/model instructions untrusted; no third-party private upload without consent. No paid infrastructure, production deployment, destructive migration or remote push without explicit authorization.

Performance: 8 GB laptop, streamed/resumable large uploads, lazy/proxy native playback, virtualized timeline, on-demand/cached thumbnails/waveforms, background workers and incremental analysis, bounded memory, cancel/priorities/hardware where measured, graceful degradation. Edit before models finish. No whole-recording browser buffers. Original-media final exports. Do not run heavy models together or claim speedup from detected hardware without benchmarks.

## Verification gates

Test upload, drag/rearrange/reuse/trim, caption/effect blocks, canvas move/resize, music/transitions, undo/redo, save/reopen/recovery, discovery/proposed AI edits/export, interrupted jobs, entitlements and unauthorized access as each feature ships. Baseline clipper regression: captions/audio/combined, silence/steady/spike honesty, exact preview stop/source bounds and nonoverlap, sample with/without illustrative markers.

First editor milestone: sample/upload -> new project -> drag two source portions -> reorder -> animated captions -> zoom -> music -> canvas move -> undo/redo -> close/reopen -> real matching export. Check rendered source order/duration/audio/pixels and document frame/font/render tolerances. Browser workflow must run in ordinary interface; authored tests alone do not satisfy it. Do not call the whole platform production-ready until security/performance/browser/migrations/failure recovery/billing/deployment checks pass.
