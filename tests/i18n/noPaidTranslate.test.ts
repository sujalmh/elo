import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SCAN_DIRS = ['app', 'components', 'lib', 'scripts'];
const FORBIDDEN = /api\.sarvam\.ai\/translate|sarvam-translate:v1/i;

function collectFiles(dir: string, out: string[] = []): string[] {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return out;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const target = path.join(full, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      collectFiles(path.join(dir, entry.name), out);
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      out.push(target);
    }
  }
  return out;
}

describe('no paid runtime translation calls', () => {
  it('keeps UI i18n fully static (no Sarvam translate API calls in app or scripts)', () => {
    const offenders: string[] = [];
    for (const dir of SCAN_DIRS) {
      for (const file of collectFiles(dir)) {
        const content = fs.readFileSync(file, 'utf8');
        if (FORBIDDEN.test(content)) offenders.push(path.relative(ROOT, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
