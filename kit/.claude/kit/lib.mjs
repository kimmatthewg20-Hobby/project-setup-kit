// Shared helpers for the kit's commands and hooks.
export class Exit extends Error {
  constructor(code) { super(`exit ${code}`); this.code = code; }
}
// Ends the running command with this exit code (kit.mjs catches it); never call process.exit inside a command.
export const exit = code => { throw new Exit(code); };
