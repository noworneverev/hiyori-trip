import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rulesPath = resolve(process.cwd(), 'firestore.rules');
const src = readFileSync(rulesPath, 'utf8');

const errors = [];

// 1. Must declare rules_version = '2'
if (!/rules_version\s*=\s*['"]2['"]\s*;/.test(src)) {
  errors.push("Missing `rules_version = '2';` declaration.");
}

// 2. Balanced braces & parentheses check (ignoring comments and single-quoted strings)
const stripped = src
  .replace(/\/\/[^\n]*/g, '')
  .replace(/'(?:\\.|[^'\\])*'/g, "''");

let braceDepth = 0;
let parenDepth = 0;
for (const ch of stripped) {
  if (ch === '{') braceDepth++;
  else if (ch === '}') braceDepth--;
  else if (ch === '(') parenDepth++;
  else if (ch === ')') parenDepth--;
  if (braceDepth < 0) {
    errors.push('Unmatched closing brace `}`.');
    break;
  }
  if (parenDepth < 0) {
    errors.push('Unmatched closing parenthesis `)`.');
    break;
  }
}
if (braceDepth !== 0) errors.push(`Unbalanced braces (remaining depth: ${braceDepth}).`);
if (parenDepth !== 0) errors.push(`Unbalanced parentheses (remaining depth: ${parenDepth}).`);

// 3. Default catch-all deny required
if (!/match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read\s*,\s*write\s*:\s*if\s+false\s*;/.test(stripped)) {
  errors.push('Missing default deny catch-all `match /{document=**} { allow read, write: if false; }`.');
}

// 4. Forbid unconditional `allow ...: if true;`
if (/allow\s+[a-z,\s]+:\s*if\s+true\s*;/i.test(stripped)) {
  errors.push('Forbidden unconditional `allow ...: if true;` rule detected.');
}

// 5. Legacy /shared_trips writes must remain frozen
if (!/match\s+\/shared_trips\/\{shareId\}[\s\S]*?allow\s+create\s*,\s*update\s*:\s*if\s+false\s*;/.test(stripped)) {
  errors.push('Expected `/shared_trips/{shareId}` create/update to be locked (`if false`).');
}

// 6. Verify settings & meta doc IDs are constrained
if (!/metaId\s*==\s*''/.test(stripped) && !/metaId\s*==\s*'tombstones'/.test(src)) {
  errors.push('Expected `/users/{userId}/meta/{metaId}` to restrict `metaId == \'tombstones\'`.');
}
if (!/settingId\s+in\s+\['imageHost',\s*'passport'\]/.test(src)) {
  errors.push("Expected `/users/{userId}/settings/{settingId}` to whitelist `['imageHost', 'passport']`.");
}

if (errors.length > 0) {
  console.error('[lint:rules] Firestore security rules check FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log('[lint:rules] firestore.rules passed all structural & security guardrail checks.');
