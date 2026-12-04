/**
 * Copies the built shared frontend (apps/web/dist/shared: /assets, /icons, /brochure, sw.js, ...) to
 * <repo>/public, the document root the hosting panel's nginx template uses. Its template answers
 * .js/.css/.png/.woff2/... requests straight from that folder instead of proxying them to the app,
 * so the files must exist there. The app keeps serving the same files itself; this is only a mirror.
 */
import { cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'apps', 'web', 'dist', 'shared');
const target = join(root, 'public');

if (!existsSync(source)) {
    console.error(`publish-static: ${source} not found (build apps/web first)`);
    process.exit(1);
}
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
console.log(`publish-static: copied ${source} -> ${target}`);
