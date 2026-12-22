import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // .claude/, scripts/ and .githooks/ hold harness files (kit v7 and v6.9), not app code.
  { ignores: ['node_modules', 'hidden', '.claude', '.scratch', 'scripts', '.githooks', '.trash'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
