// Asset directory and file names vary in case across disc and PC installs.
import { readdirSync } from 'node:fs';
import path from 'node:path';

export function findFile(dir: string, name: string): string {
  const hit = readdirSync(dir).find((f) => f.toLowerCase() === name.toLowerCase());
  if (!hit) throw new Error(`${name} not found in ${dir}`);
  return path.join(dir, hit);
}
