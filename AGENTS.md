# Rules for every AI assistant in this repo

1. **No co-author / attribution lines in commits or PRs.** No `Co-Authored-By`, no "Generated with ...", no session links. Commits are authored by the human only.
2. **Keep code clear and minimal.** Write code only when it is needed. No speculative abstractions, no extra dependencies, no boilerplate.
3. **Claude users: use the `ponytail` skill** for all coding work.
4. **Stay in your lane.** Only edit files inside the folders your human owns (see `ORGANIZATION.md`). Never edit `contract/` unless your human explicitly asks.
5. **The API contract in `contract/` is the source of truth.** Don't invent endpoints or fields; if something is missing, tell your human so they can propose a contract change.
6. **Database changes only through a new Alembic migration** in `backend/migrations/versions/` (raw SQL via `op.execute`). Never edit an existing migration or the database by hand.
