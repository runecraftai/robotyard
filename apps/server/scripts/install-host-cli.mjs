#!/usr/bin/env bun
/** Install the RobotYard command with the same absolute Bun used by the daemon. */
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.versions.bun) throw new Error('Run this installer with Bun');
const command = fileURLToPath(new URL('../bin/robotyard', import.meta.url));
if (!existsSync(command)) throw new Error(`robotyard command not found at ${command}`);

const windows = process.platform === 'win32';
const binDir = join(homedir(), '.local', 'bin');
const target = join(binDir, windows ? 'robotyard.cmd' : 'robotyard');
const shQuote = (value) => `'${value.replaceAll("'", "'\\''")}'`;
const cmdQuote = (value) => `"${value.replaceAll('%', '%%')}"`;
const content = windows
  ? `@echo off\r\n${cmdQuote(process.execPath)} ${cmdQuote(command)} %*\r\n`
  : `#!/bin/sh\nexec ${shQuote(process.execPath)} ${shQuote(command)} "$@"\n`;

mkdirSync(binDir, { recursive: true });
try {
  writeFileSync(target, content, { flag: 'wx', mode: 0o755 });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  if (!lstatSync(target).isFile() || readFileSync(target, 'utf8') !== content) {
    throw new Error(`Refusing to overwrite ${target}; remove it first.`);
  }
}
console.log(`RobotYard command: ${target}`);
