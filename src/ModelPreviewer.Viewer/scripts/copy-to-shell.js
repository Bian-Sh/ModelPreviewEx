// Copies the built viewer (dist/) into the shell project's embedded Web/ folder,
// where the .NET COM server embeds it as resources. Run after `npm run build`.
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const viewerRoot = resolve(here, '..');
const src = resolve(viewerRoot, 'dist');
const dest = resolve(viewerRoot, '../ModelPreviewer.Shell/Web');

await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });
await cp(src, dest, { recursive: true });
console.log(`Copied viewer build -> ${dest}`);
