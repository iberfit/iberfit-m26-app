import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const brand = 'public/m26/assets/brand/';
const assets = [
  [brand + '2027/iberfit-isotipo-dorado.svg', '6b59ff59d527477aa2e29f6c45b8de1d5a8a4ec1'],
  [brand + '2027/iberfit-isotipo-verde.svg', '060037eecae36ab923159db2d47e08abfa19ce34'],
  [brand + '2027/iberfit-firma-oscuro.svg', 'ca8a3c9293907295bd18c99ab48b16c0b6950a9c'],
  [brand + '2027/iberfit-firma-claro.svg', 'd74439906d26dc7d69eda87c3b6d5d89db5b361b'],
  ['docs/product/brand/signature-icons/any.svg', '354f25beee0b2ba594a2bc1a60873094834572b4'],
  ['docs/product/brand/signature-icons/maskable.svg', 'b89ac040b751382569314d1236864efbf782d055'],
  ['docs/product/brand/signature-icons/apple.svg', 'db6d3dbdd86a545dc849e540c83133725376f50a'],
  ['docs/product/brand/signature-icons/android-foreground.svg', '433845ac02efe8bcdc264a34a4d30aa9f73934e1'],
  ['docs/product/brand/signature-icons/favicon.svg', 'de0b2c2e1f8751ce084b04168576a856d137682c'],
  ['docs/product/brand/signature-icons/watch.svg', 'b478ce83388104fe5d1bd9253588dc91faa83b93'],
  [brand + 'norte/iberfit-firma-norte-oscuro.svg', '7a4177bd1f4ce856be5c0dbcaaf39892c8ff9afa'],
  [brand + 'norte/iberfit-firma-norte-claro.svg', '3fd64a8b031c49aef570712af8019c2f2586505f'],
];

function read(path) {
  return readFileSync(new URL('../' + path, import.meta.url));
}

function pathData(svg) {
  return [...svg.matchAll(/<path\b[^>]*\bd="([^"]+)"/gu)].map(match => match[1]);
}

function wordmark(svg) {
  const match = svg.match(/<g id="wordmark"[^>]*>[\s\S]*?<\/g>/u);
  assert.ok(match, 'Missing optical wordmark');
  return match[0];
}

test('2027 versioned vector masters and historical wordmarks retain exact Git blob bytes', () => {
  for (const [path, expected] of assets) {
    const bytes = read(path);
    const actual = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    assert.equal(actual, expected, path);
  }
});

test('2027 signatures preserve all seven historical letter paths and their group attributes', () => {
  for (const [candidateIndex, historicalIndex] of [[2, 10], [3, 11]]) {
    const candidate = wordmark(read(assets[candidateIndex][0]).toString('utf8'));
    const historical = wordmark(read(assets[historicalIndex][0]).toString('utf8'));
    assert.equal(pathData(candidate).length, 7);
    assert.equal(candidate, historical);
  }
});

test('2027 variants use the same nine emblem contours without reinterpretation', () => {
  const canonical = pathData(read(assets[0][0]).toString('utf8'));
  assert.equal(canonical.length, 9);
  for (const [index, [path]] of assets.slice(1, 10).entries()) {
    const svg = read(path).toString('utf8');
    const signature = index === 1 || index === 2;
    const contours = pathData(svg);
    assert.equal(contours.length, signature ? 16 : 9, path);
    assert.deepEqual(contours.slice(0, 9), canonical, path);
  }
});


test('PM09F device gallery tests current 2027 consumers, not only historical Norte assets',()=>{
  const gallery=read('qa/visual/signature-norte-identity.fixture.html').toString('utf8');
  const shell=read('src/m26/shell/shell-render.js').toString('utf8');
  const preauth=read('public/m26/index.html').toString('utf8');
  const styles=read('src/m26/design/brand-vision.css').toString('utf8');
  const spec=read('qa/device-experience/signature-norte-identity.spec.mjs').toString('utf8');
  const current='/m26/assets/brand/2027/';
  assert.equal((gallery.match(/src="\/m26\/assets\/brand\/2027\//gu)||[]).length,12);
  for(const file of ['iberfit-firma-oscuro.svg','iberfit-isotipo-dorado.svg']){
    assert.ok(gallery.includes(current+file));assert.ok(shell.includes(current+file));assert.ok(preauth.includes(current+'iberfit-firma-oscuro.svg'));
  }
  assert.ok(gallery.includes('/public/isotipo-iberfit.png'));
  assert.match(styles,/img\.m26-norte-signature\{[^}]*aspect-ratio:33\/7;[^}]*object-fit:contain/u);
  assert.match(styles,/\.m26-brand span\{[^}]*overflow-wrap:anywhere/u);
  assert.ok(spec.includes("'/src/m26/design/brand-vision.css'"));
  assert.ok(spec.includes("'/src/m26/design/adaptive-layout.css'"));
});
