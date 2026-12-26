import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

function run(program, args) {
  const task = spawnSync(program, args, { stdio: 'inherit' });
  if (task.error) throw task.error;
  if (task.status !== 0) process.exit(task.status ?? 1);
}

run('cargo', ['build', '--locked', '-p', 'focus-wasm', '--target', 'wasm32-unknown-unknown', '--release']);
const target = resolve(process.env.CARGO_TARGET_DIR ?? 'target');
run(process.env.WASM_BINDGEN ?? 'wasm-bindgen', [
  resolve(target, 'wasm32-unknown-unknown/release/focus_wasm.wasm'), '--target', 'web',
  '--out-dir', 'apps/web/src/pkg', '--out-name', 'focus_core',
]);
