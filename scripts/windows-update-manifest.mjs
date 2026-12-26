import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

const [installer, destination] = process.argv.slice(2);
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const name = `Focivelo_${version}_x64-setup.exe`;
if (!installer || basename(installer) !== name || !/^\d+\.\d+\.\d+$/.test(version)) {
  throw new Error(`Provide the Windows x64 installer for the current stable version (${name}).`);
}
const bytes = await readFile(installer);
if (bytes[0] !== 0x4d || bytes[1] !== 0x5a) throw new Error('The installer is not a Windows executable.');
const signature = (await readFile(`${installer}.sig`, 'utf8')).trim();
const signedVersion = Buffer.from(signature, 'base64').toString('utf8').split(/\r?\n/)
  .find(line => line.startsWith('trusted comment: '))?.split('\t').find(field => field === `version:${version}`);
if (!signedVersion) throw new Error(`The signature must bind the package to version ${version}.`);

const manifest = {
  version,
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/informigados/focivelo/releases/download/v${version}/${name}`,
    },
  },
};
const output = destination ?? join(dirname(installer), 'latest.json');
await writeFile(output, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
console.log(`Created ${output}`);
