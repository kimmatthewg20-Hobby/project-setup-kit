---
paths:
  - "**/*.rs"
  - "**/Cargo.toml"
---

# Rust

- `main.rs` (or `lib.rs`) stays thin: parse args and wire modules. One module per feature (`src/<feature>.rs` or `src/<feature>/mod.rs`); its `pub` items are its interface. One error type in `src/error.rs`.
- Parse outside data into types once at the boundary (serde, clap).
- Errors are `Result` and `?`. No `unwrap` or `expect` outside tests and `main`.
- clippy clean with warnings as errors.
- `unsafe` only with a `// SAFETY:` note and Kim's OK.
- No new crate without naming why in the report.
- Tests: unit tests in the module's `#[cfg(test)] mod tests`; the public API and the binary in `tests/` (`tests/cli.rs` runs the binary with `assert_cmd`).
