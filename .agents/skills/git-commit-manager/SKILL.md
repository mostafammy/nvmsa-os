---
name: git-commit-manager
description: Use when staging, reviewing, or committing Git changes, organizing a dirty working tree into clean Conventional Commits, handling pre-commit hook or rebase conflicts, or preventing accidental secret commits.
license: MIT
---

# Git Commit Manager

## Overview

A fail-safe, production-grade Git commit workflow that turns a dirty working tree into verified, bisectable, secret-free **Conventional Commits** without losing user work, bypassing repository hooks, or corrupting Git state.

**Core Principle:** Git is the single source of truth. Every commit must be intentional, diff-verified, secret-scanned, hook-validated, and safely recoverable if any step fails.

**Violating the letter of these rules is violating the spirit of these rules.**

---

## When to Use

- Staging and committing modified, added, renamed, or deleted files in a Git repository
- Splitting a mixed dirty working tree into clean, reviewable commits
- Committing under time pressure where secrets, broken hooks, or partial staging risks are high
- Recovering cleanly when a pre-commit hook, linter, or commitlint check fails

**When NOT to Use:**
- Resolving active merge/rebase/cherry-pick conflicts (resolve those first)
- Rewriting published history (`rebase`, `push --force`, `reset --hard`)
- Creating release tags, PRs, or pushing to remotes unless explicitly requested

---

## Non-Negotiable Iron Laws

1. **NEVER commit during an unfinished Git operation** (merge, rebase, cherry-pick, revert, bisect) or with unmerged conflict markers.
2. **NEVER run blind staging** (`git add .`, `git add -A` without `-- <file-paths>`, `git add --all`, `git commit -a`, or staging whole directories) and **NEVER force-add ignored files** (`git add -f`). Always stage explicit file paths after `--`.
3. **NEVER commit secrets, credentials, private keys, or sensitive env files.** If detected (even if already staged), unstage immediately (`git restore --staged -- "<path>"`) and flag to the user.
4. **NEVER bypass hooks or signing** (`--no-verify`, `-n`, `--no-gpg-sign`) preemptively—even if the user asked up front to skip slow/failing hooks. Only allow `--no-verify` if a hook fails, you show the verbatim error (and warn that `--no-verify` also disables security hooks), and the user explicitly overrides *after* seeing it.
5. **NEVER invent commit messages** from filenames or assumptions. Derive every message strictly from the actual staged diff (`git diff --cached`).
6. **NEVER destroy user work or pre-staged `git add -p` hunks** (`git reset --hard`, `git checkout -- .`, or blind `git reset HEAD`).
7. **NEVER amend or rewrite already-pushed commits.**

---

## Phase 0: Fail-Safe Pre-Flight Gates

Run all read-only diagnostics in one pass **before staging or modifying the index** so any blocker report is complete:

```bash
# 1. Confirm inside a Git work tree and locate .git dir (handles worktrees/submodules)
GIT_DIR="$(git rev-parse --git-dir)" || exit 1

# 2. Check for unfinished Git operations (collect all blockers; do not exit mid-check)
BLOCKED=0
for marker in MERGE_HEAD REBASE_HEAD CHERRY_PICK_HEAD REVERT_HEAD BISECT_LOG rebase-merge rebase-apply; do
  if [ -e "$GIT_DIR/$marker" ]; then
    echo "BLOCKED: Unfinished Git operation detected ($marker)"
    BLOCKED=1
  fi
done

# 3. Check for unmerged conflict paths (HARD STOP if non-empty)
git diff --name-only --diff-filter=U

# 4. Verify Git author identity is configured
git config user.name && git config user.email

# 5. Check current branch / detached HEAD, unborn HEAD, and existing staged index
git symbolic-ref --short HEAD 2>/dev/null || echo "DETACHED_HEAD"
git rev-parse --verify HEAD >/dev/null 2>&1 || echo "UNBORN_HEAD (initial commit)"
git diff --cached --name-status -M
```

### Pre-Flight Decision Matrix

| Condition | Action |
|---|---|
| Not a Git repo / `BLOCKED=1` / unmerged conflicts | **HARD STOP.** Report all detected issues and ask user to resolve (`--abort` or `--continue`) first. |
| Missing `user.name` or `user.email` | **HARD STOP.** Ask user to configure Git identity before committing. |
| Detached `HEAD` | **CONFIRM.** Warn commits will be orphaned unless on a branch; ask before proceeding. |
| Protected branch (`main`, `master`, `production`, `release/*`) | **CONFIRM.** Require explicit confirmation naming the branch (time pressure like "deploy in 2 minutes" does NOT imply permission). |
| Pre-existing staged changes (`git diff --cached` non-empty) | **PRESERVE.** Inspect `git diff --cached` first. Never blind-reset. For whole-file pre-staged items unrelated to the current unit, selectively unstage with `git restore --staged -- "<path>"`; for `MM`/`AM` partially staged files, ask whether to commit staged hunks as-is or include unstaged edits. |

---

## Phase 1: Machine-Readable Discovery & Triage

Never parse human-formatted `git status` prose. Use porcelain output with `-uall` so untracked directories expand to individual files (use `-z` if any filename contains unusual characters or ` -> `):

```bash
git status --porcelain=v1 -uall
```

### Handling Special File States

| Status Code | Meaning | Safe Handling |
|---|---|---|
| `M ` / ` M` | Staged / unstaged modification | Inspect `git diff -- "<path>"` (or `--cached`) |
| `MM` / `AM` | Both staged AND unstaged edits (partial staging) | Inspect BOTH `git diff --cached -- "<path>"` and `git diff -- "<path>"`. Never silently overwrite staged hunks with `git add -- "<path>"` or erase hunk boundaries with `git restore --staged` without user confirmation. |
| `??` | Untracked file | Check `git check-ignore -v -- "<path>"`. If not ignored and passes security + size gates, inspect content before staging. |
| `D ` / ` D` | Deleted file | Stage removal via `git rm -- "<path>"` or `git add -A -- "<path>"` (explicit file path only). |
| `R ` | Renamed file (`old -> new`) | Always keep `old` and `new` paired in the same commit (`git add -A -- "<old>" "<new>"`); verify with `git diff --cached --name-status -M`. |
| Binary / Huge diff | Lockfiles, minified bundles, assets | Run `git diff --stat -- "<path>"` and `git diff --numstat -- "<path>"` first; inspect bounded slices (`head -n 80`) instead of flooding context. Flag anomalous lockfile churn (e.g., lockfile changed without manifest edit) before committing. |

---

## Phase 2: Security & Hygiene Gate (Zero-Secret Policy)

Run this gate on **every candidate file (including already-staged files) before committing**.

### 1. Blocked Sensitive Filenames
**NEVER stage**—and **unstage immediately** (`git restore --staged -- "<path>"`, or `git rm --cached -- "<path>"` on unborn `HEAD`) if already staged—unless user confirms dummy/example data:
- Environment & runtime secrets: `.env`, `.env.*` (except `.env.example`, `.env.sample`, `.env.template`), `.dev.vars` (except `.dev.vars.example`)
- Keys & certificates: `*.pem`, `*.key`, `*.ppk`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `id_rsa*`, `id_ed25519*`
- Cloud & registry credentials: `credentials.json`, `*service-account*.json`, `.npmrc` (with auth tokens), `.pypirc`, `.netrc`, `secret.*`, `secrets.*`

### 2. Blocked Junk & Oversized Artifacts
- OS/editor junk: `.DS_Store`, `Thumbs.db`, `*.swp`
- Build/dependency directories if accidentally untracked: `node_modules/`, `dist/`, `.next/`, `coverage/`
- Oversized files (> 5 MB): verify size before staging (`wc -c < "<path>"`); flag any file > 5,242,880 bytes unless tracked via Git LFS (`.gitattributes`).

### 3. Staged Added-Line Secret Scan (MANDATORY before every commit)
Scan **added lines only** (`git diff --cached -U0 | grep -E '^\+[^+]'`) so commits that *remove* hardcoded secrets (`-` lines) are not falsely blocked:
- Private keys: `-----BEGIN [A-Z ]*PRIVATE KEY-----`
- Cloud/AI/SaaS tokens: `AKIA[0-9A-Z]{16}`, `ASIA[0-9A-Z]{16}`, `ghp_`, `github_pat_`, `glpat-`, `xox[baprs]-`, `sk_live_`, `rk_live_`, `pk_live_`, `whsec_`, `sk-proj-`, `sk-ant-`, `npm_`, `pypi-`, `AIza[0-9A-Za-z_-]{35}`, live JWTs (`eyJ[A-Za-z0-9_-]+\.eyJ`)
- Embedded credentials: `://[^/\s:]+:[^/\s@]+@`, hardcoded `password[=:]`, `secret[=:]`, `api_key[=:]`, `Bearer <real-token>`

**If a secret is detected:**
```bash
git restore --staged -- "<path>"   # On unborn HEAD: git rm --cached -- "<path>"
```
Do **NOT** commit it. Record it in the final report as **SKIPPED (Secret Detected)** and recommend adding it to `.gitignore` (and rotating the credential if previously exposed).

---

## Phase 3: Commit Granularity Strategy

Choose the granularity mode explicitly:

| Mode | When to Use | Rule |
|---|---|---|
| **Atomic Logical Commits (Default)** | Standard production engineering | Group files into the smallest self-contained, build-passing logical unit so `git bisect`, code review, and `git revert` stay clean. Independent files commit individually; tightly coupled files stay together (e.g., rename `old -> new`, implementation + its unit test, breaking interface change + its callers, `package.json` + lockfile, schema + migration). Never bundle unrelated changes into one mega-commit. |
| **Strict Single-File Mode** | Only when user explicitly requests "one commit per file" / "commit every file individually" | Stage and commit exactly one file path per commit (or one rename pair `old -> new`). Verify `git diff --cached --name-status -M` shows exactly 1 entry. Warn if a pre-commit typecheck/test hook fails due to split coupled files. |

---

## Phase 4: Commit Message Standard (Conventional Commits 1.0.0 + Chris Beams' 7 Rules)

### Format
```text
<type>[optional (<scope>)][optional !]: <description>

[optional body — explain WHY, wrapped at 72 chars]

[optional footer(s): BREAKING CHANGE: ..., Fixes #123, Refs #456]
```

### Type Taxonomy

| Type | Use For |
|---|---|
| `feat` | New user-facing feature or capability |
| `fix` | Bug fix |
| `refactor` | Code restructuring with no behavior change |
| `perf` | Performance improvement |
| `test` | Adding or updating tests only |
| `docs` | Documentation only |
| `style` | Formatting, whitespace, linting style (no logic change) |
| `build` | Build system, bundler, or external dependencies |
| `ci` | CI/CD workflows and pipeline configuration |
| `chore` | Maintenance tasks not affecting `src` or `test` |
| `revert` | Reverting a previous commit (reference original SHA) |

### Subject & Body Rules
- **Imperative mood:** `add`, `fix`, `remove`, `prevent` (NOT `added`, `fixes`, `removing`)
- **Lowercase start, no trailing period:** `fix(auth): handle expired refresh token`
- **Length:** Aim ≤ 50 chars; hard limit **72 chars**
- **Scope:** Short, lowercase module/domain name matching repo history (`git log -n 15 --oneline 2>/dev/null`)
- **Body:** Include for non-trivial changes to explain **why** the change was made (not a line-by-line diff repeat)
- **Breaking changes:** Add `!` before `:` AND a `BREAKING CHANGE:` footer with migration guidance

---

## Phase 5: Fail-Safe Stage → Verify → Commit → Verify Loop

Execute this sequence for each commit unit (always quote file paths and use `--`):

```bash
# 1. Stage explicit file path(s) only (skip re-adding an MM file if preserving partial hunks;
#    use `git add -A -- "<old>" "<new>"` for renames or `git rm -- "<path>"` for deletions)
git add -- "<path1>" "<path2>"

# 2. Verify exact staged set (must match planned unit; no unintended files)
git diff --cached --name-status -M

# 3. Review staged diff safely (check --stat first for huge/binary files) & run Phase 2 secret scan
git diff --cached --stat
git diff --cached   # Or bounded slice (`head -n 80`) for huge lockfiles/assets

# 4. Commit safely using a single-quoted heredoc (prevents $var / backtick shell expansion)
git commit -F - <<'EOF'
<type>[optional (<scope>)]: <imperative description>

<optional why-focused body>
EOF

# 5. Post-commit verification
git rev-parse --short HEAD
git diff --cached --name-only   # Must be empty
```

### Pre-Commit Hook Failure Protocol

| Failure Type | Action |
|---|---|
| **Auto-formatter modified staged file(s)** (Prettier, ESLint `--fix`, Ruff, Black) | If file was **not** `MM` partially staged: inspect `git diff -- "<path>"` to confirm only safe formatting changed → re-stage exact same path(s) → re-verify `git diff --cached --name-status -M` → retry commit **once**. If file **was** `MM` partially staged, **STOP** and ask user (auto-re-staging would absorb unstaged hunks). |
| **Real lint, typecheck, test, timeout, or commitlint failure** | **STOP.** Do NOT pass `--no-verify`. Fix the commit message if commitlint rejected it; otherwise report verbatim error output, warn that `--no-verify` also disables security hooks, and ask the user whether to fix the issue or explicitly override *after* seeing the error. |

---

## Phase 6: Failure Recovery & Partial-Progress Protocol

If any error occurs mid-queue:
1. **Leave all previously completed commits intact** — never run `git reset --hard`.
2. **Protect index state** — for whole-file staged units, unstage cleanly (`git restore --staged -- <failed-paths>`); for `MM` partially staged files, leave staged hunks intact so hunk boundaries are not lost.
3. **Report four items immediately:**
   - Commits already created (SHA + subject)
   - Exact failing step, path(s), and verbatim error output
   - Remaining uncommitted files
   - Safe recommended next action

---

## Phase 7: Final Verification & Audit Report

After all planned units are committed, verify repository state:

```bash
git status --porcelain=v1 -uall
git log --oneline -n <commit_count>
```

Output a concise audit summary:

```markdown
### Commit Summary
| SHA | Commit Message | Files |
|---|---|---|
| `a1b2c3d` | `feat(auth): validate refresh token expiry` | `src/auth.ts`, `src/auth.test.ts` |

### Skipped / Flagged Files (Intentionally Uncommitted)
- `.env.local` — Skipped (secret detected: live API key; recommend adding to `.gitignore`)
- `package-lock.json` — Flagged (12k lines changed with no `package.json` edit; awaiting confirmation)

### Final Working Tree State
- Tracked changes remaining: `0`
- Untracked / skipped files remaining: listed above
```

---

## Common Rationalizations & Reality

| Rationalization | Reality |
|---|---|
| "User is in a hurry — just run `git add .` and one commit" | Blind staging leaks secrets, `.DS_Store`, and mixes unrelated changes. Explicit staging takes seconds. |
| "User said 'deploy in 2 minutes' — that implies committing to `main`" | Urgency is not branch consent. Always confirm protected branches (`main`/`master`/`production`/`release/*`) by name. |
| "User asked up front to skip slow/failing hooks — pass `--no-verify`" | Preemptive bypass is forbidden. Stop on actual failure, show exact output, warn about security hooks, and require explicit post-failure override. |
| "I can guess the commit message from the filename" | Filenames lie. Always read `git diff --cached` before writing the message. |
| "Running `git reset HEAD` first is cleaner" | Blind reset destroys carefully hunk-staged (`git add -p`) user work. Inspect `--cached` first and unstage only unrelated whole files. |
| "It's just a test/dev `.env` file, commit it for now" | Secrets in Git history stay exposed even after deletion. Never commit them. |
| "Commit anyway while `REBASE_HEAD` or `MERGE_HEAD` exists" | Committing mid-operation corrupts branch history. Hard stop until resolved. |

---

## Red Flags — STOP Immediately

- Any `.git/*_HEAD` (`MERGE_HEAD`, `REBASE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`) or conflict markers (`<<<<<<<`)
- About to run `git add .`, `git add -A` (without `-- <file-paths>`), `git add -f`, or preemptive `git commit --no-verify`
- About to commit a file matching the secret blocklist or containing added-line key/token patterns
- Writing a commit message without having inspected `git diff --cached`
- Running `git commit -m "..."` with unescaped double quotes, backticks, or `$variables`
- Overwriting `MM` partial staging (`git add` / `git restore --staged`) without user confirmation
- Seeing massive unexpected diff churn (e.g., lockfile changed without manifest edit) without flagging it
