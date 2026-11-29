import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validRetailCode, ZXING_VERSION } from './barcode-reader';

describe('validRetailCode (spec 051)', () => {
  it('accepts EAN-13 and UPC-A with a correct check digit, and rejects a wrong one', () => {
    expect(validRetailCode('4006381333931')).toBe(true);
    expect(validRetailCode('4006381333932')).toBe(false);
    expect(validRetailCode('036000291452')).toBe(true);
    expect(validRetailCode('036000291453')).toBe(false);
  });

  it('leaves 8-digit codes to the reader (UPC-E checks its expanded form) and refuses anything else', () => {
    expect(validRetailCode('96385074')).toBe(true);
    expect(validRetailCode('12345')).toBe(false);
    expect(validRetailCode('https://example.com')).toBe(false);
  });
});

describe('the barcode reader’s WebAssembly (spec 051)', () => {
  it('is served from this site for exactly the installed zxing-wasm version', () => {
    const root = join(__dirname, '../../../..');
    const installed = JSON.parse(readFileSync(join(root, 'node_modules/zxing-wasm/package.json'), 'utf8')).version;
    expect(ZXING_VERSION).toBe(installed);
    // After upgrading: cp node_modules/zxing-wasm/dist/reader/zxing_reader.wasm apps/web/public/zxing/zxing_reader-<version>.wasm
    expect(existsSync(join(root, `apps/web/public/zxing/zxing_reader-${ZXING_VERSION}.wasm`))).toBe(true);
  });
});
