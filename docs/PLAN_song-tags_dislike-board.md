# Plan — Song Tags, "이 노래 싫어요" Dislike Board, Sequence/Graph Polish

> Status: **v2 (revised after design review) — approved for implementation**
> Date: 2026-12-07 · Branch: `claude/kind-wu-6e9c5f` · Baseline commit: `2bc8b28`

---

## 0. Original request (verbatim)

> 두 가지 기능을 추가하고 싶은데
> 1) 이 노래 싫어요 탭 : 랭킹 형식으로 링크 추가할 수 있고, 추가된 유튜브 또는 유튜브 뮤직 링크를 임베딩 된 형태로 볼 수 있게 하며, 각자 싫어요 버튼이 있어서 싫어요 랭킹을 보여줄 수 있어야함
> 2) 노래 별 태그 추가 기능, 데이터베이스도 수정 필요. 악보 업로드 또는 레파토리 입력 페이지에서 태그를 추가 가능
> * 부차적인 수정
>   * 진행 순서 버튼 클릭해 추가하는 버튼 삭제
>   * 워십 그래프 반발력 줄이고 노드 크기 키우기, 적절한 그래프 형태로 보이도록

---

## 1. English technical prompt

You are working on **PO,RR**, a worship-PPT tool: FastAPI server (`server/app/`, SQLite `weekly_repertoire.db`), React 19 + Vite + TypeScript + Tailwind v4 web app (`apps/web/`), Tauri v2 desktop shell reusing the web build. Follow `CLAUDE.md`: small incremental steps, additive DB migrations only, keep legacy GUI endpoints and PPT output unchanged, never trust a client-sent `church` (use the session's `auth.church`).

### Feature A — "이 노래 싫어요" (Disliked Songs) tab
1. Add a new top-level tab/route **"이 노래 싫어요"** for logged-in users.
2. Users can **submit a YouTube or YouTube Music link** (any common URL shape: `watch?v=`, `youtu.be/`, `shorts/`, `embed/`, `live/`, `music.youtube.com/watch?v=`). Validate on client and server; store a canonical 11-char video id.
3. Each entry is **viewable as an embedded player** inside the page.
4. Every entry has a **"싫어요" (dislike) button**; one vote per user per entry, toggleable. The page shows entries as a **ranking ordered by dislike count**.
5. Submitting a link that already exists must not create a duplicate; it counts as the submitter's dislike vote instead.
6. Creator or admin can delete an entry.

### Feature B — Per-song tags
1. Introduce a **tag model in the database** (new table, additive migration) so any song (by title) can carry multiple free-form tags.
2. Tags can be added/removed from **(a) the sheet-music upload dialog** and **(b) the repertoire input page** (`/app` song editor, next to title/sequence).
3. Provide autocomplete from existing tags to keep the vocabulary consistent; tags are case-insensitively unique per song.

### Secondary changes
1. **Remove the click-to-append sequence preset buttons** (`I, V, V1 … O` + "삭제") from the sequence editor; keep the free-text sequence input and the parsed-part badges.
2. **Worship graph (`/graph`)**: reduce repulsion, enlarge nodes, and tune the layout so it reads as a proper network graph (compact clusters, no overlaps, settled layout, readable labels).

### Non-functional
- Additive, idempotent SQLite migrations in `init_history_db()`.
- Pytest coverage for new services + API smoke tests; `npm run build` must pass; no new ESLint errors.
- Update `CLAUDE.md`, `docs/ARCHITECTURE_MIGRATION.md`, `docs/ImplementationMemory.md`.

---

## 2. Relevant as-is facts (from code reading)

| Area | Fact | Consequence |
|---|---|---|
| Tenancy | `weekly_repertoire` is per-church; `lyrics_catalog` and sheet drive (`sheet_files`) are global | Team/social data → church-scoped; song metadata → global |
| Title keys | `lyrics_catalog.title_key` = Korean part of `"한글, English"` lowercased; `sheet_files.song_title_key` = NFC + collapsed whitespace + lowercased full title | Tags need one canonical key that both resolve to |
| Auth | `require_user` / `get_optional_auth_context` / `auth_service.is_admin`; cookie `session` | Reuse for permissions |
| Upload dialog | `components/sheets/UploadModal.tsx` is used by DrivePage, PreviewModal, and the `/app` editor's sheet panel | One integration point covers every upload path |
| Repertoire input | `/app` = `SetlistPanel` + `LyricsEditorPanel` (title, 진행 순서, lyrics) + `DeckPanel` | Tag field goes into `LyricsEditorPanel` |
| Sequence presets | `components/editor/SequenceInput.tsx` `PRESETS` row + "삭제" (remove-last) | Delete both; the undo button only exists for the presets |
| Graph | `GraphPage.tsx`: charge −50, collision radius = max(r+8, label half-width ≤ 37px, r+10), r = clamp(5+1.5w, 5, 15), cooldownTicks 80 | See review items G1–G5 |
| Tests | Existing services import `history_db_path` by name → monkeypatching `db.history_db_path` does not reach them | New services call it through the module |
| Baseline | pytest: 144 pass / 4 pre-existing failures; web build OK; ESLint: 17 pre-existing errors in 10 files | Regression criteria |

---

## 3. Plan v1 (first draft)

- **Tags**: add a `tags` JSON-array column to `lyrics_catalog`. `PUT /api/lyrics/tags {title, tags}` replaces the array. Add a comma-separated text field to `UploadModal` and `LyricsEditorPanel`; save on submit/blur.
- **Dislikes**: table `dislike_links(id, url, title, dislike_count INTEGER, created_at)`. `POST /api/dislikes` inserts, `POST /api/dislikes/{id}/dislike` increments `dislike_count`. Page renders one `<iframe>` per row, ordered by `dislike_count DESC`.
- **Sequence**: delete the `PRESETS.map(...)` buttons.
- **Graph**: change `CHARGE_STRENGTH` −50 → −20 and multiply node radii by 1.5.

---

## 4. Design completeness review of v1

Scored 1 (missing) … 5 (complete).

| # | Criterion | v1 | Gap found | v2 resolution |
|---|---|---|---|---|
| T1 | Tag data model | 2 | JSON column in `lyrics_catalog` cannot tag songs that exist only in the sheet drive without creating catalog rows as a side effect; no per-tag uniqueness/index; aggregating tags for autocomplete requires scanning/parsing JSON | Dedicated `song_tags(song_key, tag COLLATE NOCASE, …)` table, PK `(song_key, tag)`, index on `tag` |
| T2 | Song identity | 1 | Catalog key ≠ sheet key (`"주의 은혜라, Your Grace"` → `주의 은혜라` vs `주의 은혜라, your grace`) | Shared `normalize_song_key()` = NFC → Korean part via `split_display_title` → collapse whitespace → lower |
| T3 | Write semantics | 2 | Replace-all from the upload dialog wipes tags the user never saw if the prefill has not loaded yet; concurrent editors lose updates | `PATCH /api/songs/tags {title, add[], remove[]}` delta semantics, returns resulting list |
| T4 | Input UX | 2 | Comma text field: no autocomplete → vocabulary drift (`빠른곡` vs `빠른 곡`); Korean IME `Enter` double-commit bug | Chip input with suggestions from `GET /api/tags`, `isComposing` guard, `#`/whitespace normalization, max 20 chars, max 15 per song |
| D1 | Vote integrity | 1 | Integer counter: unlimited votes per user, no undo, no "disliked by me" | `disliked_song_votes(song_id, user_id)` PK; `PUT`/`DELETE …/vote` idempotent toggle |
| D2 | Tenancy/visibility | 1 | Global list mixes churches; guest behaviour undefined | Church-scoped from session; tab + API user-only |
| D3 | Duplicates | 1 | Same video via `youtu.be` vs `watch?v=` vs `music.youtube.com` → duplicates | Canonical `video_id`, `UNIQUE(church, video_id)`; re-submitting adds the submitter's vote and reports `created:false` |
| D4 | Input security | 1 | Arbitrary URL stored/embedded; server-side fetch of user URL would be SSRF | Strict host allow-list + 11-char id regex; only canonical `youtube.com/embed/{id}` is embedded; oEmbed is called with a server-constructed URL only |
| D5 | Metadata | 1 | Title must be typed manually; no channel/artist | Optional title; otherwise server fetches YouTube oEmbed (title, author) with 4s timeout; offline → empty, still accepted |
| D6 | Embed performance | 1 | N iframes ≈ N×~1 MB of player JS, multiple players playing at once | Click-to-load facade (thumbnail + play) → single active iframe per page |
| D7 | Embed failures | 1 | Rights-restricted YouTube Music tracks refuse embedding; Tauri origins may break embeds | `embeddable` flag from oEmbed 401/403; thumbnail + "YouTube(Music)에서 열기" link always available; `referrerpolicy=strict-origin-when-cross-origin` |
| D8 | Ranking semantics | 2 | Ties and tie-break undefined | Order `dislike_count DESC, created_at ASC`; standard competition rank (1,2,2,4) computed server-side |
| D9 | Moderation | 1 | No delete | Creator or admin (`PORR_ADMIN_USERS`) can delete; votes deleted in same transaction |
| D10 | Not-found links | 1 | Dead/typo ids accepted | oEmbed 400/404 → reject with 400 "영상을 찾을 수 없습니다" (verified: nonexistent id returns 400) |
| S1 | Sequence editor | 3 | Removing only presets leaves an orphan "삭제" (remove-last) button | Remove both; keep text input + part badges |
| G1 | Graph forces never applied on first load | 1 | Force-config effect depends on `[nodes, links]` but runs before `ForceGraph2D` mounts (`dim === null`) → collision force not installed until data changes (latent bug) | Add graph-ready flag to effect deps; configure all forces in one effect and reheat |
| G2 | Node size | 2 | `5 + 1.5w` clamped at 15 saturates for w ≥ 7 → most-used songs look identical; ×1.5 keeps the saturation | `r = 7 + 15·sqrt(t)`, `t` = min-max normalized weight → 7…22 px, area ∝ usage |
| G3 | Repulsion | 2 | Hidden repulsion from label-width collision radius (≤ 37 px) dominates; disconnected components drift away | Charge −30 with `distanceMax(220)`, collision `r + 4`, weak `forceX/forceY` gravity (0.05) |
| G4 | Graph shape | 1 | Link distance ignores weight/radius; `cooldownTicks 80` stops at alpha ≈ 0.16 (unsettled) | Link distance `rS + rT + 34/sqrt(w)`; cooldown 250 ticks (alpha → ~0.003) then zoom-to-fit |
| G5 | Labels | 2 | 7 px labels in graph units become unreadable when zoomed out; link width cap 50 px | Screen-constant 11 px labels, label culling for small nodes when zoomed out (< 0.75), link width cap 6 px |
| Q1 | Testability | 2 | No tests planned | Service tests (URL parser, normalization, deltas, votes, ranks, tenancy, permissions), migration test, API smoke tests via TestClient |
| Q2 | Docs | 1 | Not planned | Update CLAUDE.md, ARCHITECTURE_MIGRATION.md, ImplementationMemory.md |

**v1 overall ≈ 1.6 / 5 — not ready.** Main risks: data loss (replace semantics), vote abuse, cross-church leakage, duplicates, heavy pages, and a graph tuned on top of a force-setup bug.

**v2 target ≈ 4.5 / 5.** Residual risks are listed in §5.8.

---

## 5. Plan v2 (revised — implement this)

### 5.1 Database (additive, idempotent — `server/app/services/db.py`)

```sql
-- Feature B: global per-song tags
CREATE TABLE IF NOT EXISTS song_tags (
    song_key      TEXT NOT NULL,                 -- normalize_song_key(title)
    tag           TEXT NOT NULL COLLATE NOCASE,  -- display casing kept, uniqueness case-insensitive
    display_title TEXT NOT NULL DEFAULT '',      -- latest title used when tagging
    created_by    TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL,
    PRIMARY KEY (song_key, tag)
);
CREATE INDEX IF NOT EXISTS idx_song_tags_tag ON song_tags(tag);

-- Feature A: church-scoped dislike board
CREATE TABLE IF NOT EXISTS disliked_songs (
    id          TEXT PRIMARY KEY,                -- uuid4 hex
    church      TEXT NOT NULL,
    video_id    TEXT NOT NULL,                   -- 11 chars [A-Za-z0-9_-]
    source      TEXT NOT NULL DEFAULT 'youtube', -- 'youtube' | 'youtube_music'
    url         TEXT NOT NULL,                   -- canonical watch URL
    title       TEXT NOT NULL DEFAULT '',
    author      TEXT NOT NULL DEFAULT '',
    embeddable  INTEGER NOT NULL DEFAULT 1,
    created_by  TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    UNIQUE (church, video_id)
);
CREATE TABLE IF NOT EXISTS disliked_song_votes (
    song_id    TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (song_id, user_id)
);
```

Migrations: `_migrate_create_song_tags(conn)`, `_migrate_create_dislike_tables(conn)` appended to `init_history_db()`.

### 5.2 API

| Method | Path | Auth | Body / Query | Response |
|---|---|---|---|---|
| GET | `/api/tags` | public | `q?`, `limit≤200` | `{items:[{tag,count}]}` by usage desc |
| GET | `/api/songs/tags` | public | `title` | `{title, song_key, tags[]}` (insertion order) |
| PATCH | `/api/songs/tags` | user | `{title, add?[], remove?[]}` | `{title, song_key, tags[]}`; 400 on >15 tags / tag >20 chars |
| GET | `/api/dislikes` | user | — | `{items:[DislikeItem], count}` ranked, church-scoped |
| POST | `/api/dislikes` | user | `{url, title?}` | `{item, created}`; dedupes by video id and adds submitter's vote |
| PUT | `/api/dislikes/{id}/vote` | user | — | `{item}` (idempotent) |
| DELETE | `/api/dislikes/{id}/vote` | user | — | `{item}` (idempotent) |
| DELETE | `/api/dislikes/{id}` | creator/admin | — | `{ok:true}`; 403 otherwise; 404 for other church |

`DislikeItem = {id, rank, video_id, source, url, title, author, embeddable, created_by_nickname, created_at, dislike_count, disliked_by_me, can_delete}`

### 5.3 Service rules

- `parse_youtube_url(raw)` → `(video_id, source)` or `None`. Hosts: `youtube.com`, `www.`, `m.`, `music.`, `youtu.be`, `youtube-nocookie.com`. Paths: `/watch?v=`, `/shorts/`, `/embed/`, `/live/`, `/v/`, `youtu.be/{id}`. Scheme optional. Rejects playlists/channels/other hosts. Mirrored in TS for instant validation and preview.
- oEmbed: `https://www.youtube.com/oembed?url=<canonical>&format=json`, 4 s timeout (stdlib `urllib`). 200 → title/author; 401/403 → `embeddable=0`; 400/404 → reject; network/other → accept with empty metadata.
- Tags: `normalize_tag` = NFC, commas → space, strip leading `#`, collapse whitespace, drop non-printables; empty ignored; >20 chars → 400; per-song max 15 (checked inside the transaction, rollback on violation).
- New services resolve the DB path via `db.history_db_path()` (module reference) for testability.

### 5.4 Frontend (`apps/web/src`)

- `api/tags.ts`, `api/dislikes.ts`, `lib/youtube.ts` (URL parser mirror), `hooks/useDebouncedValue.ts`.
- `components/tags/TagInput.tsx` — controlled chip input: Enter/`,` commit, paste splitting, IME guard, suggestions dropdown (mouse + ↑/↓/Enter/Esc), optional `commitOnBlur`, `readOnly` mode.
- `components/tags/SongTagsField.tsx` — live editor for `/app` (debounced title, optimistic PATCH per change, read-only for guests). Keyed by song id.
- `UploadModal.tsx` — "태그 (선택 · 같은 제목의 곡에 공통 적용)" field: prefilled from the server for the typed (debounced) title; edits are kept as an add/remove delta against the server tags. *As built:* on submit the delta is PATCHed **before** the upload starts (only if edited); if the tag save fails, the upload is not started and the dialog shows "태그 저장 실패: …" so the user can retry. (Tags first, so a user never leaves the dialog believing tags were saved when they were not.)
- `pages/DislikePage.tsx` (lazy route `/dislikes`) — header + "링크 추가" modal with live preview; ranked list with rank badge (top-3 accent), facade player (one active at a time), title/channel/source badge, submitter + date, dislike toggle with count (optimistic), external link, delete (creator/admin). Empty/loading/error states consistent with other pages.
- `Header.tsx` — new tab `ThumbsDown` "이 노래 싫어요" (user only). `App.tsx` route.

### 5.5 Secondary changes

- `SequenceInput.tsx`: remove `PRESETS` buttons and remove-last button (and `CornerUpLeft` import).
- `GraphPage.tsx`: items G1–G5 above; constants documented at the top of the file.

**As built — graph (values tuned by the headless simulation; they supersede the G2–G5 targets):**

- G1: all forces are configured in one effect keyed on `ready` (`dim !== null`, i.e. the canvas is mounted) plus the data, followed by `d3ReheatSimulation()`.
- G6 (found while implementing): force-graph's `forceLink` overwrites `link.source/target` with node objects **in place**, and the query-cache edges were passed directly. Effects: changing "최소 공동 수록 횟수" emptied the graph (`connected.has(id)` never matched), and clicking a node found no neighbours (`l.source === id`), so the neighbour highlight and "주요 연결 곡" card were empty. Fix: `filterGraph()` hands force-graph fresh link copies with string ids; every endpoint read goes through `linkId()`. Verified by replaying the old/new `filterGraph` source through d3's link force.
- Node radius `9 + 19·√t` (t = min-max normalised usage; 9…28). Charge −18 with `distanceMax(260)` (was −50, unbounded). Link distance `rS + rT + 26/√w`. Collision `r + 7`, 1 iteration (2 iterations ≈ +1.6 ms/tick at 382 nodes). `forceX/forceY` strength `0.05 + 0.12·t` — keeps disconnected clusters on screen and puts the most-used songs in the middle.
- Warmup 30 ticks (synchronous) + cooldown 250 ticks, `alphaDecay 0.03` → settles at alpha ≈ 2e-4 (old: stopped at 0.025).
- Links: width `0.8 + 0.7·√(w−1)` screen px (max 4, was up to 50); alpha `0.16 + 0.07·√(w−1)` (max 0.55).
- Labels: screen-constant 11–12.5 px with a white halo; placed greedily by usage and skipped when they would overlap (more appear when zooming in). Selected/hovered always shown; neighbours of the selection next.
- Fit: radius-aware bbox (`nodeRelSize=1`, `nodeVal=r²`), padding 48 px, max zoom 2 (small graphs no longer blow up).

Simulation results (synthetic setlists, 1100×650 canvas, old = −50 charge / default link / no collision as it actually ran):

| Dataset (songs / links) | Old: overlaps · fit zoom · node radius on screen (median / max) | New: overlaps · fit zoom · node radius on screen (median / max) |
|---|---|---|
| medium (186 / 1473) | 88 · 1.24 · 9.9 / 18.5 px | 0 · 0.91 · 10.5 / 25.6 px |
| large (382 / 3931) | 302 · 0.84 · 8.0 / 12.6 px | 0 · 0.70 · 7.7 / 19.6 px |
| with 4 isolated clusters (211 / 1528) | 98 · **0.24** · **1.9** / 3.6 px | 0 · 0.86 · 9.9 / 24.1 px |
| medium, min co-occurrence 2 (90 / 274) | 71 · 1.43 · 17.9 / 21.5 px | 0 · 1.25 · 16.6 / 34.9 px |

Cost per tick (Node.js, 382 songs): old ≈ 2.3 ms, new ≈ 5 ms.

### 5.6 Tests & verification

- `tests/test_song_tag_service.py`, `tests/test_dislike_service.py`, `tests/test_tags_dislikes_api.py`, migration assertions.
- `python -m pytest tests` → no new failures (baseline 4 pre-existing failures).
- `npm run build` passes; ESLint error count per touched file not increased.
- Graph: headless d3 simulation (old vs new constants) on synthetic data — overlap count, settled alpha, bounding box.
- Not verifiable here: real-browser rendering (no headless browser installed), Tauri embed behaviour.
- *Results:* pytest 241 passed, 4 failed — the same 4 fail on a clean export of the checkpoint commit (pre-existing: graph cache, slide estimator, 2× sheet service). `npm run build` OK. ESLint: no new issues in touched files (`LyricsEditorPanel.tsx` keeps its pre-existing `set-state-in-effect` error). Graph simulation: see §5.5.

### 5.7 Docs

`CLAUDE.md` (APIs, pages, decisions), `docs/ARCHITECTURE_MIGRATION.md` (DB + API), `docs/ImplementationMemory.md` (decision reasons and pitfalls).

### 5.8 Out of scope / follow-ups / residual risks

- Showing tags on setlist cards, filtering the graph or lyrics search by tag.
- Tags in the history "셋리스트 기록 추가" modal (only `/app` editor + upload dialog are in scope).
- Tags are keyed by title text: renaming a song does not migrate its tags.
- oEmbed needs outbound internet; offline submissions have empty metadata (title can be typed manually).
- Tauri webview + YouTube embed (Error 153 / referrer) not verified; fallback link mitigates.

---

## 6. Execution order

1. Commit this plan (checkpoint before code changes).
2. Backend: migrations → `song_tag_service` + `api/tags` → `dislike_service` + `api/dislikes` → router registration → tests.
3. Frontend: API clients → TagInput/SongTagsField → UploadModal + LyricsEditorPanel → DislikePage + nav/route.
4. Secondary: SequenceInput, GraphPage.
5. Docs; full verification (pytest, build, lint, graph simulation).
