// tools/signed.mjs: hands-free releases signed with Kim's SSH key. Real keys and real signed tags in throwaway folders;
// skipped where ssh-keygen is missing (git checks SSH signatures with it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT_REPO, tempDir, cleanEnv, fakeKit } from './helpers.mjs';
import { signerLine, fingerprint, handsFreeBlock, PRINCIPAL } from '../tools/signed.mjs';

const VERSION = readFileSync(join(KIT_REPO, 'VERSION'), 'utf8').trim();
const TAG = `v${VERSION}`;
const noKeygen = spawnSync('ssh-keygen', ['-?']).error ? 'ssh-keygen is not installed here' : false;

function newKey(name = 'kim') {
  const dir = tempDir('kit-key-');
  spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${name}@mac`, '-f', join(dir, 'key')]);
  const pub = readFileSync(join(dir, 'key.pub'), 'utf8');
  const signers = join(dir, 'signers');
  writeFileSync(signers, `${signerLine(pub).line}\n`);
  return { dir, priv: join(dir, 'key'), pub, pubFile: join(dir, 'key.pub'), signers };
}
// A signed annotated tag in a fake kit, made the way Kim's git makes it (gpg.format ssh).
const signTag = (k, key, tag = TAG) => k.git('-c', 'gpg.format=ssh', '-c', 'gpg.ssh.program=ssh-keygen', '-c', `user.signingkey=${key.priv}`,
  '-c', 'user.name=Kim', '-c', 'user.email=k@example.com', 'tag', '-s', '-f', tag, '-m', tag);

test('signerLine: an OpenSSH public key becomes the allowed-signers line; a private key or junk is refused', { skip: noKeygen }, () => {
  const key = newKey();
  const { line, fingerprint: fp } = signerLine(key.pub);
  assert.match(line, new RegExp(`^${PRINCIPAL} namespaces="git" ssh-ed25519 AAAA[A-Za-z0-9+/]+=*$`));
  const lf = spawnSync('ssh-keygen', ['-lf', key.pubFile], { encoding: 'utf8' }).stdout;
  assert.ok(lf.includes(fp), `${fp} in ${lf}`);
  assert.throws(() => signerLine(readFileSync(key.priv, 'utf8')), /private key/);
  assert.throws(() => signerLine('hello world'), /not an OpenSSH public key/);
  assert.throws(() => signerLine(`ssh-rsa ${key.pub.split(/\s+/)[1]}`), /not an OpenSSH public key/, 'the type must match the key');
  assert.equal(fingerprint(Buffer.from('abc').toString('base64')), 'SHA256:ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0');
});

test('kit.mjs signer prints the hands-free block with Kim\'s key; never anything for a private key', { skip: noKeygen }, () => {
  const key = newKey(), k = fakeKit();
  let r = k.kit('signer', key.pubFile);
  assert.equal(r.rc, 0, r.out);
  assert.ok(r.stdout.includes(signerLine(key.pub).line));
  assert.match(r.stdout, /^## Project-setup kit, hands-free \(written by Kim\)/);
  assert.match(r.stdout, /verify-tag TAG/);
  assert.match(r.stdout, /kit\.mjs move --signed/);
  assert.match(r.stdout, /Claude Code's sandbox/);
  assert.match(r.stderr, /key SHA256:/);
  r = k.kit('signer', key.priv);
  assert.equal(r.rc, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /private key/);
  assert.equal(k.kit('signer').rc, 2);
  assert.equal(handsFreeBlock('X').split('\n').filter(l => l.length > 300).length, 0, 'no line over 300 characters');
});

test('verify --tag --signers: Kim\'s signed tag = SIGNED; another key, a plain tag or no tag = STOP', { skip: noKeygen }, () => {
  const kim = newKey('kim'), other = newKey('other');
  const k = fakeKit({ tag: null });
  signTag(k, kim);
  let r = k.kit('verify', '--tag', TAG, '--signers', kim.signers);
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, new RegExp(`^PASS tag ${TAG.replace(/\./g, '\\.')} is signed by Kim's key \\(SHA256:`, 'm'));
  assert.match(r.stdout, new RegExp(`^verify: SIGNED ${TAG.replace(/\./g, '\\.')} at ${k.head()}$`, 'm'));

  r = k.kit('verify', '--tag', TAG, '--signers', other.signers);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /^STOP tag .* is not signed by the key in Kim's instructions: .*No principal matched/m);

  // Kim's key listed under another name (not the kit-release principal) does not count
  const renamed = join(kim.dir, 'renamed');
  writeFileSync(renamed, readFileSync(kim.signers, 'utf8').replace(PRINCIPAL, 'someone-else'));
  r = k.kit('verify', '--tag', TAG, '--signers', renamed);
  assert.equal(r.rc, 1, r.out);
  assert.match(r.stdout, /^STOP tag /m);

  // the whole check with the commit: VERIFIED only when the signature holds too
  r = k.kit('verify', k.head(), '--tag', TAG, '--signers', kim.signers, '--no-gh');
  assert.equal(r.rc, 0, r.out);
  assert.match(r.stdout, /^PASS tag .* is signed by Kim's key/m);
  assert.equal(k.kit('verify', k.head(), '--tag', TAG, '--signers', other.signers, '--no-gh').rc, 1);

  const plain = fakeKit();
  r = plain.kit('verify', '--tag', TAG, '--signers', kim.signers);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /is a plain tag, so it carries no signature/);
  r = fakeKit({ tag: null }).kit('verify', '--tag', TAG, '--signers', kim.signers);
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /no tag .* in the kit folder/);
  r = k.kit('verify', '--tag', TAG, '--signers', join(kim.dir, 'missing'));
  assert.equal(r.rc, 1);
  assert.match(r.stdout, /no signers file/);
});

test('verify --signers: usage errors, and a broken signing program in Kim\'s git config changes nothing', { skip: noKeygen }, () => {
  const kim = newKey();
  const k = fakeKit({ tag: null });
  signTag(k, kim);
  assert.equal(k.kit('verify', '--signers', kim.signers).rc, 2, '--signers needs --tag');
  assert.equal(k.kit('verify', '--tag', TAG).rc, 2, 'no commit and no --signers');
  assert.equal(k.kit('verify', '--tag', TAG, '--signers').rc, 2);
  // a global gpg.ssh.program that cannot verify (1Password's or any other): the kit runs ssh-keygen itself
  const home = tempDir('kit-home-');
  writeFileSync(join(home, '.gitconfig'), '[gpg "ssh"]\n\tprogram = /nonexistent/signer\n[gpg]\n\tformat = ssh\n');
  const r = spawnSync(process.execPath, [join(k.dir, 'tools/kit.mjs'), 'verify', '--tag', TAG, '--signers', kim.signers],
    { cwd: k.dir, encoding: 'utf8', env: cleanEnv({ HOME: home, GIT_CONFIG_GLOBAL: join(home, '.gitconfig') }) });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
});

test('the hands-free block\'s own commands, run as written, find and check the newest signed tag', { skip: noKeygen }, () => {
  const kim = newKey();
  const remote = fakeKit({ origin: null, tag: null });
  remote.git('-c', 'tag.gpgSign=false', 'tag', 'v1.0');
  signTag(remote, kim, 'v99.1');
  signTag(remote, kim, 'v99.10');
  // a tag name that would run code if pasted into a shell sorts first; the block says to skip it, and verify refuses it
  const evil = 'v99.99$(touch${IFS}pwned)';
  remote.git('-c', 'tag.gpgSign=false', 'tag', evil);
  const block = handsFreeBlock(signerLine(kim.pub).line);
  const cmd = block.match(/`(git ls-remote [^`]+)`/)[1].replace(/https:\S+\.git/, remote.dir);
  const names = spawnSync('sh', ['-c', cmd], { encoding: 'utf8', env: cleanEnv() }).stdout.split('\n').map(l => l.split('refs/tags/')[1]).filter(Boolean);
  assert.equal(names[0], evil, 'the odd name sorts first, so the rule to skip it matters');
  assert.match(block, /only `v`, digits and dots/);
  assert.equal(names.find(n => /^v[0-9]+(\.[0-9]+)*$/.test(n)), 'v99.10', 'v99.10 sorts above v99.1 and v1.0');
  assert.equal(remote.kit('verify', '--tag', evil, '--signers', kim.signers).rc, 2);
  assert.ok(!existsSync(join(remote.dir, 'pwned')));
  const kitDir = join(tempDir('kit-home-'), 'project-setup');
  spawnSync('git', ['clone', '-q', '--no-checkout', remote.dir, kitDir], { env: cleanEnv() });
  const check = block.match(/`(git -C T -c gpg[^`]+)`/)[1].replace('-C T', `-C ${kitDir}`).replace('SIGNERS', kim.signers).replace('TAG', 'v99.10');
  const r = spawnSync('sh', ['-c', check], { encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, new RegExp(`Good "git" signature for ${PRINCIPAL}`));
  const bad = spawnSync('sh', ['-c', check.replace('v99.10', 'v1.0')], { encoding: 'utf8', env: cleanEnv() });
  assert.notEqual(bad.status, 0, 'a plain tag fails the same command');
});
