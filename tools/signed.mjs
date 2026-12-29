// Hands-free kit releases: a release tag Kim signed with his SSH key. The key is the trust anchor: Kim writes its
// allowed-signers line into his own global agent instructions (the block `kit.mjs signer` prints), so an agent installs
// or updates the kit with no install line from him, and never a release he did not sign.
//   node <KIT>/tools/kit.mjs signer <his public key file>     prints that block (refuses a private key)
//   node <KIT>/tools/kit.mjs verify --tag vX.Y --signers FILE   checks the tag's signature only (release.mjs)
// The check runs ssh-keygen itself (gpg.ssh.program), whatever signing program Kim's git config names.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

export const PRINCIPAL = 'kit-release';
const URL = 'https://github.com/kimmatthewg20-Hobby/project-setup-kit.git';
const KEY_TYPES = /^(ssh-ed25519|sk-ssh-ed25519@openssh\.com|ecdsa-sha2-nistp(256|384|521)|sk-ecdsa-sha2-nistp256@openssh\.com|ssh-rsa)$/;

// Is the tag an annotated tag signed by a key in signersFile (allowed-signers format, principal PRINCIPAL)?
// Returns { ok: true, key: 'SHA256:...' } or { ok: false, why }.
export function signedBy(kitDir, tag, signersFile) {
  const file = resolve(signersFile || '');
  if (!signersFile || !existsSync(file)) return { ok: false, why: `no signers file at ${file}` };
  const t = spawnSync('git', ['cat-file', '-t', `refs/tags/${tag}`], { cwd: kitDir, encoding: 'utf8' });
  if (t.status !== 0) return { ok: false, why: `no tag ${tag} in the kit folder (git fetch --tags origin first)` };
  if (t.stdout.trim() !== 'tag') return { ok: false, why: `${tag} is a plain tag, so it carries no signature` };
  const r = spawnSync('git', ['-c', 'gpg.format=ssh', '-c', 'gpg.ssh.program=ssh-keygen', '-c', `gpg.ssh.allowedSignersFile=${file}`,
    'verify-tag', tag], { cwd: kitDir, encoding: 'utf8', timeout: 30000 });
  const said = `${r.stderr || ''}${r.stdout || ''}${r.error ? r.error.message : ''}`.trim();
  const m = said.match(new RegExp(`^Good "git" signature for ${PRINCIPAL} with \\S+ key (SHA256:\\S+)`, 'm'));
  return r.status === 0 && m ? { ok: true, key: m[1] } : { ok: false, why: said.split('\n').filter(Boolean).join(' / ') || `git verify-tag exited ${r.status}` };
}

// The key's OpenSSH fingerprint, as `ssh-keygen -lf` prints it.
export const fingerprint = b64 => `SHA256:${createHash('sha256').update(Buffer.from(b64, 'base64')).digest('base64').replace(/=+$/, '')}`;

// One public key (a .pub file's text) -> its allowed-signers line. Throws on anything else, a private key above all.
export function signerLine(text) {
  if (/PRIVATE KEY/.test(text)) throw new Error('that is a private key: give the .pub file (never share the private one)');
  const [type, b64] = String(text).trim().split('\n')[0].trim().split(/\s+/);
  if (!KEY_TYPES.test(type || '') || !/^[A-Za-z0-9+/]+={0,3}$/.test(b64 || '') || !Buffer.from(b64, 'base64').toString('latin1').includes(type))
    throw new Error('not an OpenSSH public key line (like "ssh-ed25519 AAAA... you@mac")');
  return { line: `${PRINCIPAL} namespaces="git" ${type} ${b64}`, fingerprint: fingerprint(b64) };
}

// The block Kim pastes into ~/.claude/CLAUDE.md (Claude Code) and ~/.codex/AGENTS.md (Codex). It is the whole bootstrap:
// an agent runs no kit code until the signature check in step 4 has passed.
export function handsFreeBlock(line) {
  return `## Project-setup kit, hands-free (written by Kim)

In a git repo with no \`.claude/kit.json\`, offer once to install my project-setup kit. When \`/project-setup\` says a newer kit release is out, update the kit.
Either way, take only my newest release signed with my key, and check that before you run any of the kit's code:

1. TAG: in \`git ls-remote --tags --refs --sort=-v:refname ${URL} 'v*'\`, the first name after \`refs/tags/\` that is only \`v\`, digits and dots
   (like v1.2). Skip any other name and never put it in a command.
2. KIT = \`~/.claude/skills/project-setup\` as a full path. No KIT: \`git clone --no-checkout ${URL} KIT\`.
   KIT there: \`git -C KIT status --porcelain\` must print nothing, then \`git -C KIT fetch --tags origin\`.
3. Write this one line, exactly, to a new temporary file SIGNERS:
   ${line}
4. Check the signature. A repo with no kit: \`git -C KIT -c gpg.format=ssh -c gpg.ssh.program=ssh-keygen -c gpg.ssh.allowedSignersFile=SIGNERS verify-tag TAG\`
   must exit 0 and say \`Good "git" signature for ${PRINCIPAL}\`. A repo that has the kit: \`node KIT/tools/kit.mjs verify --tag TAG --signers SIGNERS\`
   (the kit you already have checks the new release) must end with \`verify: SIGNED\`; a usage error means a kit too old for that: ask me for this release's install line.
5. COMMIT = \`git -C KIT rev-parse TAG^{commit}\`, then \`git -C KIT checkout --detach COMMIT\`. Then follow \`KIT/INSTALL.md\` from step 4 with that TAG
   and COMMIT, adding \`--signers SIGNERS\` to its verify. Sent here by \`/project-setup\` (its Step 0): stop after INSTALL step 5 and go back to it.

Anything that does not match: stop and tell me. Never install an unsigned release, one signed by another key, or \`main\`.
`;
}

export function signer(argv) {
  const f = argv.find(a => !a.startsWith('--'));
  if (!f) { console.error('usage: node <KIT>/tools/kit.mjs signer <your public key file, e.g. ~/.ssh/id_ed25519.pub>'); return 2; }
  let s;
  try { s = signerLine(readFileSync(resolve(f), 'utf8')); } catch (e) { console.error(`signer: ${e.code === 'ENOENT' ? `no file ${f}` : e.message}`); return 2; }
  console.log(handsFreeBlock(s.line));
  console.error(`signer: key ${s.fingerprint}. Check it matches \`ssh-keygen -lf ${f}\`, then paste the block above into ~/.claude/CLAUDE.md and ~/.codex/AGENTS.md.`);
  return 0;
}
