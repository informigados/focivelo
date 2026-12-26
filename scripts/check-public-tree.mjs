import { spawnSync } from 'node:child_process';

const result = spawnSync('git', [
  'ls-files', '--cached', '--ignored', '--exclude-from=.gitignore', '-z',
], { encoding: 'utf8' });

if (result.error || result.status !== 0) {
  console.error('The public tree check must run from the repository root with Git available.');
  if (result.error || result.stderr) console.error(result.error?.message ?? result.stderr.trim());
  process.exit(1);
}

const ignored = result.stdout.split('\0').filter(Boolean);
if (ignored.length) {
  console.error('These tracked or staged paths are excluded by the public repository rules:');
  for (const path of ignored) console.error(`- ${JSON.stringify(path)}`);
  process.exit(1);
}

console.log('The Git index contains no paths excluded by the public repository rules.');
