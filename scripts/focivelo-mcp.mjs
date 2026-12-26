import { randomUUID } from 'node:crypto';
import { open, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import packageInfo from '../package.json' with { type: 'json' };

const protocols = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const maxSnapshot = 32 * 1024 * 1024;
const schema = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const query = { type: 'string', maxLength: 160 };
const id = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const title = { type: 'string', minLength: 1, maxLength: 160 };
const readOnly = { readOnlyHint: true, openWorldHint: false };
const proposalOnly = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const tools = [
  { name: 'list_tasks', description: 'List tasks in the exported copy with optional text search and pagination.',
    inputSchema: schema({ query, offset: { type: 'integer', minimum: 0 }, include_archived: { type: 'boolean' } }), annotations: readOnly },
  { name: 'list_projects', description: 'List projects from the exported tasks and recent focus totals.',
    inputSchema: schema({ offset: { type: 'integer', minimum: 0 } }), annotations: readOnly },
  { name: 'focus_report', description: 'Read the 90-day focus totals in milliseconds, split by timed and manual focus.',
    inputSchema: schema({ project: query }), annotations: readOnly },
  { name: 'propose_create_task', description: 'Prepare a task creation proposal for the user to review in Focivelo.',
    inputSchema: schema({ title }, ['title']), annotations: proposalOnly },
  { name: 'propose_rename_task', description: 'Prepare a task rename proposal for the user to review in Focivelo.',
    inputSchema: schema({ id, title }, ['id', 'title']), annotations: proposalOnly },
  { name: 'propose_complete_task', description: 'Prepare a task completion proposal for the user to review in Focivelo.',
    inputSchema: schema({ id }, ['id']), annotations: proposalOnly },
];

async function readSnapshot(path) {
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maxSnapshot) throw new Error();
    const buffer = Buffer.alloc(info.size + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const { bytesRead } = await file.read(buffer, bytes, buffer.length - bytes);
      if (bytesRead === 0) break;
      bytes += bytesRead;
    }
    if (bytes !== info.size) throw new Error();
    const state = JSON.parse(buffer.toString('utf8', 0, bytes));
    if (state?.format !== 'focivelo-mcp-snapshot' || state.version !== 1 || !Number.isSafeInteger(state.revision) ||
      state.revision < 0 || !Array.isArray(state.tasks) || !Array.isArray(state.focus?.projects)) throw new Error();
    return state;
  } finally { await file.close(); }
}

function validArgs(args, inputSchema) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  if (inputSchema.required.some(key => !Object.hasOwn(args, key))) return false;
  return Object.entries(args).every(([key, value]) => {
    if (!Object.hasOwn(inputSchema.properties, key)) return false;
    const rule = inputSchema.properties[key];
    if (rule.type === 'string') return typeof value === 'string' && [...value].length <= rule.maxLength
      && [...value.trim()].length >= (rule.minLength ?? 0) && !/[\p{Cc}\p{Cf}]/u.test(value);
    if (rule.type === 'integer') return Number.isSafeInteger(value) && value >= rule.minimum;
    return typeof value === rule.type;
  });
}

function page(rows, offset = 0) {
  const items = rows.slice(offset, offset + 50);
  return { items, next_offset: offset + items.length < rows.length ? offset + items.length : null };
}

async function runTool(name, args, state, proposalDir) {
  if (name === 'list_tasks') {
    const query = args.query?.trim().toLowerCase() ?? '';
    return { exported_utc: state.exported_utc, ...page(state.tasks.filter(task => (!task.archived || args.include_archived)
      && [task.title, task.project, task.notes, ...task.tags].some(text => text?.toLowerCase().includes(query))), args.offset) };
  }
  if (name === 'list_projects') {
    const projects = new Map();
    for (const row of [...state.tasks, ...state.focus.projects]) {
      if (row.project) projects.set(row.project.toLowerCase(), row.project);
    }
    return { exported_utc: state.exported_utc, ...page([...projects.values()].sort(), args.offset) };
  }
  if (name === 'focus_report') {
    const projects = args.project === undefined ? state.focus.projects
      : state.focus.projects.filter(row => row.project?.toLowerCase() === args.project.toLowerCase());
    const totals = projects.reduce((sum, row) => ({ timed_ms: sum.timed_ms + row.timed_ms, manual_ms: sum.manual_ms + row.manual_ms }),
      { timed_ms: 0, manual_ms: 0 });
    return { ...state.focus, projects: projects.slice(0, 100), projects_truncated: projects.length > 100, totals };
  }
  let change;
  if (name === 'propose_create_task') change = { operation: 'create', title: args.title.trim() };
  else {
    const task = state.tasks.find(task => task.id === args.id && !task.archived && !task.done);
    if (!task) throw new Error('Choose an open task from the exported copy.');
    const target = { id: task.id, expected_title: task.title };
    change = name === 'propose_rename_task' ? { operation: 'rename', ...target, title: args.title.trim() }
      : { operation: 'complete', ...target };
  }
  const proposal = { format: 'focivelo-mcp-proposal', version: 1, revision: state.revision, change };
  if (!proposalDir) return { proposal };
  const filename = 'focivelo-proposal-' + randomUUID() + '.json';
  try {
    await writeFile(join(proposalDir, filename), JSON.stringify(proposal, null, 2), { flag: 'wx', mode: 0o600 });
  } catch { throw new Error('Could not save the proposal in the configured directory.'); }
  return { proposal, filename };
}

async function start() {
  const { values } = parseArgs({ options: { snapshot: { type: 'string' }, 'proposal-dir': { type: 'string' } } });
  if (!values.snapshot) throw new Error('A --snapshot path is required.');
  const snapshot = resolve(values.snapshot);
  const proposalDir = values['proposal-dir'] && resolve(values['proposal-dir']);
  const send = (id, payload) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...payload }) + '\n');
  const fail = (id, code, message) => send(id, { error: { code, message } });
  const toolResult = (id, data, isError = false) => send(id, { result: {
    content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }], isError,
  } });
  let initialized = false;
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let request;
    try { request = JSON.parse(line); } catch { fail(null, -32700, 'Parse error'); continue; }
    const { id, method, params } = request ?? {};
    if (request?.jsonrpc !== '2.0' || typeof method !== 'string' ||
      (id !== undefined && typeof id !== 'string' && !Number.isSafeInteger(id))) {
      fail(null, -32600, 'Invalid request'); continue;
    }
    if (id === undefined) continue;
    if (method === 'initialize') {
      if (typeof params?.protocolVersion !== 'string') { fail(id, -32602, 'Invalid protocol version'); continue; }
      initialized = true;
      send(id, { result: { protocolVersion: protocols.includes(params.protocolVersion) ? params.protocolVersion : protocols[0],
        capabilities: { tools: {} }, serverInfo: { name: 'focivelo', version: packageInfo.version } } });
    } else if (method === 'ping') send(id, { result: {} });
    else if (!initialized) fail(id, -32002, 'Initialize the server first');
    else if (method === 'tools/list') send(id, { result: { tools } });
    else if (method === 'tools/call') {
      const tool = tools.find(tool => tool.name === params?.name);
      const args = params?.arguments === undefined ? {} : params.arguments;
      if (!tool || !validArgs(args, tool.inputSchema)) { fail(id, -32602, 'Unknown tool or invalid arguments'); continue; }
      let state;
      try { state = await readSnapshot(snapshot); }
      catch { toolResult(id, 'Export a valid Focivelo snapshot to the configured file.', true); continue; }
      try { toolResult(id, await runTool(tool.name, args, state, proposalDir)); }
      catch (error) {
        const messages = ['Choose an open task from the exported copy.', 'Could not save the proposal in the configured directory.'];
        toolResult(id, messages.includes(error?.message) ? error.message : 'The exported data could not be processed.', true);
      }
    } else fail(id, -32601, 'Method not found');
  }
}

start().catch(error => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
