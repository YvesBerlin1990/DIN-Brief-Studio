import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { publishFiles } from '../tools/release/publish-artifacts.mjs';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

test('Eine bereits veröffentlichte Version wird beim erneuten Upload nicht verändert', async () => {
  const commands = [];
  const run = (_executable, args) => {
    commands.push(args);
    return { status: 0, stdout: JSON.stringify({ isDraft: false, assets: [] }) };
  };
  await assert.rejects(publishFiles(pkg, ['release/beispiel.exe'], run), /bereits veröffentlicht/);
  assert.equal(commands.length, 1);
  assert.equal(commands[0][1], 'view');
});

test('Ein unvollständiger Release-Entwurf wird nicht veröffentlicht', async () => {
  const commands = [];
  let views = 0;
  const run = (_executable, args) => {
    commands.push(args);
    if (args[1] === 'view') {
      views++;
      return views === 1
        ? { status: 1, stderr: 'release not found' }
        : { status: 0, stdout: JSON.stringify({ isDraft: true, assets: [] }) };
    }
    return { status: 0 };
  };
  await assert.rejects(publishFiles(pkg, ['release/beispiel.exe'], run), /nicht alle geprüften Dateien/);
  assert.ok(commands.some(args => args[1] === 'create' && args.includes('--draft')));
  assert.equal(commands.some(args => args[1] === 'edit'), false);
});
