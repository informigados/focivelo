import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('serves local queries and creates an inert proposal over MCP stdio', () => {
  const dir = mkdtempSync(join(tmpdir(), 'focivelo-mcp-'));
  const snapshot = join(dir, 'snapshot.json');
  const contents = JSON.stringify({
    format: 'focivelo-mcp-snapshot', version: 1, revision: 7, exported_utc: 100,
    tasks: [{ id: 2, title: 'Leitura', project: 'Estudo', tags: [], done: false, archived: false }],
    focus: { from_utc: 10, through_utc: 100, projects: [{ project: 'Estudo', timed_ms: 100, manual_ms: 60 }] },
  });
  writeFileSync(snapshot, contents);
  let proposalPath;
  try {
    const methods = [
      ['initialize', { protocolVersion: '2025-11-25' }], ['tools/list'],
      ['tools/call', { name: 'list_tasks', arguments: { query: 'estudo' } }],
      ['tools/call', { name: 'list_projects' }],
      ['tools/call', { name: 'focus_report', arguments: { project: 'ESTUDO' } }],
      ['tools/call', { name: 'propose_complete_task', arguments: { id: 2 } }],
      ['tools/call', { name: 'propose_complete_task', arguments: { id: 99 } }],
      ['tools/call', { name: 'list_tasks', arguments: { path: 'other.json' } }],
    ];
    const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/focivelo-mcp.mjs', import.meta.url)),
      '--snapshot', snapshot, '--proposal-dir', dir], {
      input: methods.map(([method, params], id) => JSON.stringify({ jsonrpc: '2.0', id, method, params })).join('\n') + '\n',
      encoding: 'utf8', timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr);
    const responses = result.stdout.trim().split('\n').map(JSON.parse);
    const data = id => JSON.parse(responses[id].result.content[0].text);
    const { proposal, filename } = data(5);
    assert.match(filename, /^focivelo-proposal-[a-f0-9-]+\.json$/);
    proposalPath = join(dir, filename);
    assert.equal(responses[0].result.protocolVersion, '2025-11-25');
    assert.equal(responses[1].result.tools.length, 6);
    assert.equal(data(2).items[0].title, 'Leitura');
    assert.deepEqual(data(3).items, ['Estudo']);
    assert.deepEqual(data(4).totals, { timed_ms: 100, manual_ms: 60 });
    assert.deepEqual(proposal.change, { operation: 'complete', id: 2, expected_title: 'Leitura' });
    assert.deepEqual(JSON.parse(readFileSync(proposalPath, 'utf8')), proposal);
    assert.equal(responses[6].result.isError, true);
    assert.equal(responses[7].error.code, -32602);
    assert.equal(readFileSync(snapshot, 'utf8'), contents);
  } finally {
    if (proposalPath) unlinkSync(proposalPath);
    unlinkSync(snapshot);
    rmdirSync(dir);
  }
});
