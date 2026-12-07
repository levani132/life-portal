import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * LP-261: the everyday foods' photos ship with the API (`src/assets/everyday/<key>.jpg`, copied
 * into the build beside `main.js`), each a 640 px copy of the Wikimedia Commons file named in
 * `EVERYDAY_FOODS` with its credit. Shipping them is what makes them arrive: Wikimedia answers a
 * server's burst of requests with 429 after a handful. Nothing here is anyone's data.
 */
const FOLDERS = [join(__dirname, 'assets', 'everyday'), join(process.cwd(), 'apps', 'api', 'src', 'assets', 'everyday')];

export async function everydayPhoto(key: string): Promise<Uint8Array | undefined> {
  if (!/^[a-z0-9-]+$/.test(key)) return undefined;
  for (const folder of FOLDERS) {
    try {
      return new Uint8Array(await readFile(join(folder, `${key}.jpg`)));
    } catch {
      // Not in this folder: the next one, then none.
    }
  }
  return undefined;
}
