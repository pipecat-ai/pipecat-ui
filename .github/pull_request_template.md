Describe the problem and resulting behavior.

- Does this change source installed by consumers, dependencies, targets or CSS?
- Affected components:
- Validation performed (include a fresh installation for registry changes):

Generated registry files are built by the docs app and are not committed.

Merging releases automatically: the title's type sets the version (`feat` minor,
`fix`/`perf` patch, others none). Use `docs:`, `chore:` or `ci:` when nothing
consumers install changes. If consumers must change their code or CSS
after updating, mark the title breaking (`feat!:`, `fix(scope)!:`) and fill in
the section below; the release notes open with it. Otherwise delete it.

## Migration notes
