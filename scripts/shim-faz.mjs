/**
 * Applies delegating shims for already-extracted methods, plus the context getter.
 *
 * Usage:
 *   node shim-faz.mjs <engine.ts> <contextFieldName> <ContextType> <m1,m2,...>
 *
 * Each target's body is replaced by a call forwarding to the extracted free function with
 * `<this.context>` prepended. Parameter names are parsed from the original signature, so
 * the shim always forwards exactly the declared arguments — no hand-maintained arg list to
 * drift out of sync.
 */
import fs from 'node:fs';

const [enginePath, ctxField, ctxType, targetArg] = process.argv.slice(2);
if (!enginePath || !ctxField || !ctxType || !targetArg) {
  console.error('usage: node shim-faz.mjs <engine.ts> <ctxField> <ContextType> <m1,m2>');
  process.exit(1);
}
const targets = targetArg.split(',').map((s) => s.trim()).filter(Boolean);
const lines = fs.readFileSync(enginePath, 'utf8').split(/\r?\n/);

const classIdx = lines.findIndex((l) => /^export class SentinelsEngine/.test(l));
let depth = 0;
let classEnd = lines.length - 1;
for (let i = classIdx; i < lines.length; i++) {
  for (const ch of lines[i]) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
  }
  if (depth === 0 && i > classIdx) { classEnd = i; break; }
}

/** Extracts parameter names from `(a: T, b = 1, c?: U)` handling nested generics. */
function paramNames(sig) {
  const open = sig.indexOf('(');
  if (open < 0) return [];
  let d = 0;
  let close = -1;
  for (let i = open; i < sig.length; i++) {
    if (sig[i] === '(') d++;
    else if (sig[i] === ')') { d--; if (d === 0) { close = i; break; } }
  }
  if (close < 0) return [];
  const inner = sig.slice(open + 1, close);
  const parts = [];
  let cur = '';
  let nest = 0;
  for (const ch of inner) {
    if ('<[{('.includes(ch)) nest++;
    else if ('>]})'.includes(ch)) nest--;
    if (ch === ',' && nest === 0) { parts.push(cur); cur = ''; }
    else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => p.replace(/^\.\.\./, '').split(':')[0].split('=')[0].trim())
    .filter((n) => n && !n.startsWith('{') && !n.startsWith('['));
}

const jobs = [];
for (const t of targets) {
  const start = lines.findIndex(
    (l, i) =>
      i > classIdx &&
      i < classEnd &&
      new RegExp(`^  (private|public|protected) (?:async )?${t}\\(`).test(l)
  );
  if (start < 0) { console.error('missing ' + t); process.exit(1); }

  // Collect the declaration until its parameter list closes, then continue to the body
  // brace. Signatures like `private foo(\n  a: T\n): void {` put the brace on a later line
  // than the opening paren, so a naive "first line with {" check stops too early.
  let end = -1;
  let braceLine = -1;
  let sigText = '';
  let parenDepth = 0;
  let sawOpenParen = false;
  for (let i = start; i <= classEnd; i++) {
    sigText += (sigText ? ' ' : '') + lines[i];
    for (const ch of lines[i]) {
      if (ch === '(') { parenDepth++; sawOpenParen = true; }
      else if (ch === ')') parenDepth--;
    }
    // Only treat `{` as the body opener once the parameter list has closed and we are
    // not inside an object type literal (brace balance would be > 0 then).
    if (sawOpenParen && parenDepth === 0 && /\{\s*$/.test(lines[i])) {
      braceLine = i;
      break;
    }
  }
  if (braceLine < 0) { console.error('no body for ' + t); process.exit(1); }
  for (let i = braceLine + 1; i <= classEnd; i++) {
    if (lines[i] === '  }') { end = i; break; }
  }
  if (end < 0) { console.error('no end for ' + t); process.exit(1); }

  const declHead = sigText.slice(0, sigText.indexOf('{')).trimEnd();
  const args = paramNames(declHead);
  const callExpr = args.length
    ? `${t}(this.${ctxField}, ${args.join(', ')})`
    : `${t}(this.${ctxField})`;
  // Value-returning methods (`: T {`) need the delegate result forwarded.
  const returnsValue = /\)\s*:\s*(?!void\b|undefined\b)[A-Za-z_$][\w$.<>[\]| ]*\s*$/.test(declHead);
  const body = returnsValue ? `    return ${callExpr};` : `    ${callExpr};`;
  jobs.push({ name: t, start, end, text: [`${declHead} {`, body, '  }'] });
}

const lastStart = Math.max(...jobs.map((j) => j.start));
const getter = [
  '',
  '  /**',
  '   * Structural view of this engine for the extracted module. Same rationale as the',
  '   * other context getters: a single documented narrowing keeps encapsulation intact.',
  '   */',
  `  private get ${ctxField}(): ${ctxType} {`,
  `    return this as unknown as ${ctxType};`,
  '  }',
];

jobs.sort((a, b) => b.start - a.start);
for (const job of jobs) {
  lines.splice(job.start, job.end - job.start + 1, ...job.text);
}
// Place the getter as the final member of the class. Appending after the closing class
// brace's predecessor is robust: no splice-offset maths, and it can never land inside a
// method body the way an anchor search on call text did earlier.
const classStartIdx = lines.findIndex((l) => /^export class SentinelsEngine/.test(l));
let depth2 = 0;
let classCloseIdx = lines.length - 1;
for (let i = classStartIdx; i < lines.length; i++) {
  for (const ch of lines[i]) {
    if (ch === '{') depth2++;
    else if (ch === '}') depth2--;
  }
  if (depth2 === 0 && i > classStartIdx) { classCloseIdx = i; break; }
}
lines.splice(classCloseIdx, 0, ...getter);

fs.writeFileSync(enginePath, lines.join('\n'));
console.log(`OK: ${jobs.length} shims, getter ${ctxField}: ${ctxType}`);
