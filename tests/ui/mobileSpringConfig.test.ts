import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Regression guard for a real runtime crash: React Native's SpringAnimation throws
 * "You can define one of bounciness/speed, tension/friction, or stiffness/damping/mass,
 * but not more than one" when an `Animated.spring` config mixes option families.
 * TypeScript and the web build cannot catch this, and it only reproduces on device.
 */
const MOBILE_SRC = path.resolve(__dirname, '../../mobile/src');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(tsx?|jsx?)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** Returns the config keys used by each `Animated.spring(...)` call, ignoring strings/comments. */
function springCalls(source: string): { line: number; keys: string[] }[] {
  const calls: { line: number; keys: string[] }[] = [];
  const marker = 'Animated.spring(';
  let index = 0;
  while ((index = source.indexOf(marker, index)) >= 0) {
    const start = index + marker.length - 1; // at '('
    let depth = 0;
    let quote: string | null = null;
    let lineComment = false;
    let blockComment = false;
    let end = start;
    for (let i = start; i < source.length; i++) {
      const ch = source[i];
      const next = source[i + 1];
      if (lineComment) {
        if (ch === '\n') lineComment = false;
        continue;
      }
      if (blockComment) {
        if (ch === '*' && next === '/') {
          blockComment = false;
          i++;
        }
        continue;
      }
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '/' && next === '/') {
        lineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        blockComment = true;
        i++;
        continue;
      }
      if (ch === '\'' || ch === '"' || ch === '`') {
        quote = ch;
        continue;
      }
      if (ch === '(' || ch === '{' || ch === '[') depth++;
      else if (ch === ')' || ch === '}' || ch === ']') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    const call = source.slice(start, end);
    const keys = [...new Set([...call.matchAll(/(\w+)\s*:/g)].map((m) => m[1]))];
    const line = source.slice(0, index).split('\n').length;
    calls.push({ line, keys });
    index = end;
  }
  return calls;
}

describe('mobile Animated.spring configs', () => {
  it('never mix bounciness/speed, tension/friction, or stiffness/damping/mass', () => {
    const violations: string[] = [];
    for (const file of walk(MOBILE_SRC)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const call of springCalls(text)) {
        const keys = new Set(call.keys);
        const families = [
          keys.has('bounciness') || keys.has('speed'),
          keys.has('tension') || keys.has('friction'),
          keys.has('stiffness') || keys.has('damping') || keys.has('mass'),
        ].filter(Boolean).length;
        if (families > 1) {
          violations.push(
            `${path.relative(MOBILE_SRC, file)}:${call.line} mixes spring config families (${call.keys.join(', ')})`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
