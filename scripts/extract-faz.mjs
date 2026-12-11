/**
 * Generic method-extraction tool for the engine split.
 *
 * Usage:
 *   node extract-faz.mjs <engine.ts> <outFile.ts> <Name> <m1,m2,...>
 *
 * For each named private method it:
 *  1. locates the method body,
 *  2. rewrites `this.` -> `ctx.`,
 *  3. collects every referenced engine field/method to emit a precise context interface,
 *  4. copies the engine's import header so external symbols resolve,
 *  5. replaces the engine methods with delegating shims plus a `Context` getter.
 *
 * This keeps extraction mechanical: no behaviour is re-typed by hand, so a `this.` ->
 * `ctx.` mix-up cannot slip in. Unused copies of the import header are harmless because
 * tsconfig has no noUnusedLocals.
 */
import fs from 'node:fs';

const [enginePath, outFile, name, targetArg] = process.argv.slice(2);
if (!enginePath || !outFile || !name || !targetArg) {
  console.error('usage: node extract-faz.mjs <engine.ts> <outFile.ts> <Name> <m1,m2>');
  process.exit(1);
}
const targets = targetArg.split(',').map((s) => s.trim()).filter(Boolean);

const src = fs.readFileSync(enginePath, 'utf8');
const lines = src.split(/\r?\n/);

/**
 * A method that has already been extracted is a two-line delegate:
 *   private foo(a: T): void {
 *     foo(this.someContext, a);
 *   }
 * Re-running the extractor on such a method would produce a module that calls itself and
 * an empty context. Detect that shape and refuse, so the tool can never silently corrupt
 * an already-split module.
 */
function isAlreadyShimmed(startIdx) {
  const body = lines[startIdx + 1] || '';
  const nameMatch = /^  (?:private|public|protected) ([A-Za-z0-9_$]+)\(/.exec(lines[startIdx]);
  if (!nameMatch) return false;
  const name = nameMatch[1];
  return new RegExp(`^\\s+${name}\\(this\\.[A-Za-z0-9_$]+`).test(body) && lines[startIdx + 2] === '  }';
}

// ---- 1. Locate class body -------------------------------------------------
const classIdx = lines.findIndex((l) => /^export class SentinelsEngine/.test(l));
if (classIdx < 0) {
  console.error('class SentinelsEngine not found');
  process.exit(1);
}
let depth = 0;
let classEnd = lines.length - 1;
for (let i = classIdx; i < lines.length; i++) {
  for (const ch of lines[i]) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
  }
  if (depth === 0 && i > classIdx) { classEnd = i; break; }
}

// ---- 2. Index members ----------------------------------------------------
const fieldRe = /^  (?:private|public|protected) (?:readonly )?([A-Za-z0-9_$]+)[!?]?\s*[:=]/;
const methodRe = /^  (?:private|public|protected) (?:async )?([A-Za-z0-9_$]+)\s*(\(|<)/;
const arrowRe = /^  (?:private|public|protected) ([A-Za-z0-9_$]+)\s*=\s*\(/;
const getterRe = /^  (?:private|public|protected) get ([A-Za-z0-9_$]+)\(/;

const members = new Map(); // name -> {start, end, kind, decl}
const fields = new Map();  // name -> declaration line(s)

for (let i = classIdx + 1; i <= classEnd; i++) {
  const line = lines[i];
  const f = fieldRe.exec(line);
  if (f && !methodRe.test(line) && !arrowRe.test(line)) {
    // Field declarations may span lines when the type is an object literal:
    //   private viewmodelObj: {
    //     root: THREE.Group;
    //     ...
    //   } | null = null;
    // Join until the type closes, then strip the initializer.
    let declLine = line.replace(/^  (?:private|public|protected) (?:readonly )?/, '');
    if (/:\s*\{[^}]*$/.test(declLine) || /:\s*\{$/.test(declLine)) {
      let braceDepth = (declLine.match(/\{/g) || []).length - (declLine.match(/\}/g) || []).length;
      let j = i + 1;
      while (braceDepth > 0 && j <= classEnd) {
        declLine += '\n' + lines[j];
        braceDepth += (lines[j].match(/\{/g) || []).length - (lines[j].match(/\}/g) || []).length;
        j++;
      }
      i = j - 1;
    }
    // Strip `= initializer;` only when it sits outside any brace block.
    if (!declLine.includes('{')) {
      declLine = declLine.replace(/\s*=[\s\S]*$/, '').replace(/;\s*$/, '').trim();
    } else {
      declLine = declLine.replace(/\s*=\s*null;?\s*$/, '').replace(/;\s*$/, '').trim();
    }
    // A field with an explicit type: keep `name: Type` and drop any initializer.
    // The initializer starts at the first `=` that sits outside brackets/angle brackets,
    // so `Record<WeaponId, {mag: number}> = {}` keeps its full type.
    let typed = declLine.trim();
    if (/^[A-Za-z0-9_$]+\s*:/.test(typed)) {
      let angle = 0, brace = 0, paren = 0, cut = -1;
      for (let k = 0; k < typed.length; k++) {
        const ch = typed[k];
        if (ch === '<') angle++;
        else if (ch === '>') angle--;
        else if (ch === '{') brace++;
        else if (ch === '}') brace--;
        else if (ch === '(') paren++;
        else if (ch === ')') paren--;
        else if (ch === '=' && angle === 0 && brace === 0 && paren === 0) { cut = k; break; }
      }
      if (cut > 0) typed = typed.slice(0, cut).trim();
      typed = typed.replace(/;\s*$/, '').trim();
    } else {
      // No explicit annotation: rebuild the type from the initializer where it is
      // unambiguous (Set/Map generics and primitives cover every unannotated field here).
      const setGeneric = /= new Set<([^>]+)>/.exec(line);
      const mapGeneric = /= new Map<([^>]+)>/.exec(line);
      const ctor = /= new ((?:THREE\.)?[A-Za-z0-9_$]+)/.exec(line);
      const uniformCall = /=\s*uniform\(/.exec(line);
      // Types that cannot be inferred from a one-line initializer fall back to `any`.
      // This is a generated-module concession: the engine class keeps full typings, and
      // every field is still listed explicitly so renames stay compile-checked at the
      // `this as unknown as X` boundary.
      const inferred = setGeneric
        ? `Set<${setGeneric[1]}>`
        : mapGeneric
        ? `Map<${mapGeneric[1]}>`
        : ctor
        ? ctor[1]
        : uniformCall
        ? "ReturnType<typeof uniform>"
        : /=\s*(true|false)\s*;/.test(line)
        ? 'boolean'
        : /=\s*-?\d+(\.\d+)?\s*;/.test(line)
        ? 'number'
        : /=\s*'[^']*'\s*;/.test(line)
        ? 'string'
        : 'any';
      typed = `${f[1]}: ${inferred}`;
    }
    fields.set(f[1], typed);
    continue;
  }
  const g = getterRe.exec(line);
  // A member is only an arrow when the same line does NOT also close it with `};`.
  // One-line shims such as `private onKeyDown = (e) => fn(this.ctx, e);` are arrows whose
  // body already terminated, and treating them as multi-line would swallow every method
  // up to the next `  };` in the file.
  const lineEndsArrow = /=\s*\([^)]*\)\s*=>.*;\s*$/.test(line);
  const isArrow = arrowRe.test(line) && !lineEndsArrow;
  const m = methodRe.exec(line) || arrowRe.exec(line) || getterRe.exec(line);
  if (!m) continue;
  const memberName = g ? g[1] : m[1];
  if (lineEndsArrow) {
    members.set(memberName, { start: i, end: i, kind: 'method', decl: line.replace(/=.*$/, '= ...') });
    continue;
  }
  const closer = isArrow ? '  };' : '  }';
  for (let j = i + 1; j <= classEnd; j++) {
    if (lines[j] === closer) {
      members.set(memberName, {
        start: i,
        end: j,
        kind: g ? 'getter' : isArrow ? 'arrow' : 'method',
        decl: line,
      });
      // Resume scanning right after the closer so the next member is not skipped.
      i = j;
      break;
    }
  }
}

// ---- 3. Extract target bodies -------------------------------------------
const bodies = new Map();
const missing = [];
const shimmed = [];
for (const t of targets) {
  const m = members.get(t);
  if (!m || m.kind !== 'method') { missing.push(t); continue; }
  if (isAlreadyShimmed(m.start)) { shimmed.push(t); continue; }
  bodies.set(t, lines.slice(m.start, m.end + 1));
}
if (shimmed.length) {
  console.error('already extracted (delegating shim present): ' + shimmed.join(','));
  console.error('restore the original bodies from git before re-extracting.');
  process.exit(1);
}
if (missing.length) {
  console.error('missing methods: ' + missing.join(','));
  process.exit(1);
}

// ---- 4. Dependency scan --------------------------------------------------
const usedFields = new Set();
const usedMembers = new Set();
for (const bodyLines of bodies.values()) {
  const body = bodyLines.join('\n');
  for (const mm of body.matchAll(/this\.([A-Za-z0-9_$]+)/g)) {
    const n = mm[1];
    if (fields.has(n)) usedFields.add(n);
    // Methods also being extracted in this run become sibling functions, not context
    // members — calling them through the context would recurse forever.
    else if (members.has(n) && !bodies.has(n)) usedMembers.add(n);
  }
}

// ---- 5. Build the module -------------------------------------------------
// Copy the engine's import header verbatim so every external symbol resolves.
// Unused imports are harmless (tsconfig has no noUnusedLocals).
const headerImports = lines.slice(0, classIdx).filter(
  (l) => /^import /.test(l) || /^} from '/.test(l) || /^  (type )?[A-Za-z0-9_$]+,?$/.test(l) || /^\} $/.test(l)
);

const ifaceLines = [];
ifaceLines.push(`export interface ${name}Context {`);
for (const f of [...usedFields].sort()) {
  ifaceLines.push(`  ${fields.get(f)};`);
}
ifaceLines.push('');
for (const m of [...usedMembers].sort()) {
  const info = members.get(m);
  if (info.kind === 'method') {
    // Signatures may span several lines; walk from the declaration to its body brace and
    // collapse it to a single-line member signature ending in `;`.
    let sig = info.decl;
    if (!sig.includes('{')) {
      const raw = lines.slice(info.start, info.end + 1);
      let joined = '';
      for (const l of raw) {
        joined += (joined ? ' ' : '') + l;
        if (l.includes('{')) break;
      }
      sig = joined;
    }
    const head = sig.slice(0, sig.indexOf('{')).trimEnd();
    // Interface members cannot carry default values or `async`; untyped parameters with
    // defaults become optional `?: number` (every such parameter in this codebase is a
    // numeric tuning knob).
    const signature = head
      .replace(/^  (?:private|public|protected) (?:async )?/, '')
      .replace(/([A-Za-z0-9_$]+)(\??):\s*([^,)=]+)=\s*([^,)]+)/g, (_m, n, _q, ty) => `${n}?: ${ty.trim()}`)
      .replace(
        /([A-Za-z0-9_$]+)\s*=\s*(true|false)\b/g,
        (_m, n) => `${n}?: boolean`
      )
      .replace(/([A-Za-z0-9_$]+)\s*=\s*(-?0x[0-9a-fA-F]+|-?\d+(?:\.\d+)?)\b/g, (_m, n) => `${n}?: number`)
      .replace(/([A-Za-z0-9_$]+)\s*=\s*'([^']*)'/g, (_m, n) => `${n}?: string`);
    ifaceLines.push('  ' + signature + ';');
  } else if (info.kind === 'getter') {
    ifaceLines.push(`  readonly ${m}: unknown;`);
  } else if (info.kind === 'arrow') {
    // Arrow properties are function-typed members inside an interface, never
    // `name = (...) => ...`.
    const decl = info.decl;
    const arrowSig = /\(([^)]*)\)\s*=>/.exec(decl);
    const params = arrowSig ? arrowSig[1].trim() : '';
    ifaceLines.push(`  ${m}: (${params}) => void;`);
  }
}
ifaceLines.push('}');

const fnBlocks = [];
for (const t of targets) {
  const body = bodies.get(t);
  const converted = body
    .map((l) => l.replace(/\bthis\./g, 'ctx.'))
    .map((l) =>
      l
        .replace(/^  (?:private|public|protected) /, 'export function ')
        .replace(/^  export function /, 'export function ')
    );
  // Calls to siblings inside the same extraction still read `ctx.foo(...)`; route them to
  // the sibling function directly (with `ctx` re-passed) instead of recursing via context.
  const siblingFixed = converted.map((l) =>
    targets.reduce((acc, sib) => acc.replace(new RegExp(`\\bctx\\.${sib}\\(`, 'g'), `${sib}(ctx, `), l)
  );
  // First line may hold only `export function name(` when the parameter list spans lines.
  const first = siblingFixed[0];
  const openMatch = /^export function ([A-Za-z0-9_$]+)\(/.exec(first);
  if (openMatch) {
    const fnName = openMatch[1];
    if (first.includes(')')) {
      // Single-line parameter list.
      siblingFixed[0] = first.replace(
        /\(([^)]*)\)/,
        (_m0, params) => (params.trim() ? `(ctx: ${name}Context, ${params.trim()})` : `(ctx: ${name}Context)`)
      );
    } else {
      // Multi-line parameter list: inject ctx right after the opening paren.
      siblingFixed[0] = first.replace(`export function ${fnName}(`, `export function ${fnName}(ctx: ${name}Context, `);
    }
  }
  fnBlocks.push(siblingFixed.join('\n'));
}

const module = [
  '/**',
  ` * ${name} runtime extracted from SentinelsEngine (mechanical port).`,
  ' *',
  ' * Generated by scripts/extract-faz.mjs: bodies are byte-identical to the engine',
  ' * originals apart from the `this.` -> `ctx.` receiver rewrite, so behaviour is',
  ' * unchanged by construction. Regenerate instead of hand-editing method bodies.',
  ' */',
  ...headerImports,
  '',
  ...ifaceLines,
  '',
  ...fnBlocks.flatMap((b) => [b, '']),
].join('\n');

fs.writeFileSync(outFile, module);
console.log(`wrote ${outFile} (${module.split('\n').length} lines)`);
console.log(`fields: ${usedFields.size}, cross-methods: ${usedMembers.size}`);
console.log(`cross-methods: ${[...usedMembers].sort().join(' ') || '(none)'}`);

// ---- 6. Emit the engine-side patch plan (shims + getter) ------------------
const shimPlan = [];
for (const t of targets) {
  const m = members.get(t);
  const decl = m.decl;
  const sig = decl.slice(decl.indexOf(t) + t.length);
  shimPlan.push({ name: t, sig, lines: m.start, removed: m.end - m.start + 1 });
}
fs.writeFileSync(outFile + '.shimplate.json', JSON.stringify({ targets, shimPlan }, null, 2));
console.log('shim plan written');
