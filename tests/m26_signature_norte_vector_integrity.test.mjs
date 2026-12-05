import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';

const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url));
const manifest=JSON.parse(read('src/m26/design/norte-identity.json'));
const root='public/m26/assets/brand/norte/';
const expected=Object.freeze({
  'iberfit-isotipo-norte-dorado.svg':'a97753e12ff059a54f971310acde03d6b9500d9a',
  'iberfit-isotipo-norte-verde.svg':'fd0905482979eea88b41da130b1324a1081d46be',
  'iberfit-firma-norte-claro.svg':'3fd64a8b031c49aef570712af8019c2f2586505f',
  'iberfit-firma-norte-oscuro.svg':'7a4177bd1f4ce856be5c0dbcaaf39892c8ff9afa',
});
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const svg=name=>read(root+name).toString('utf8');
const paths=source=>Array.from(source.matchAll(/<path\b[^>]*\bd="([^"]+)"/gu),m=>m[1]);
const gold=svg('iberfit-isotipo-norte-dorado.svg');
const green=svg('iberfit-isotipo-norte-verde.svg');
const light=svg('iberfit-firma-norte-claro.svg');
const dark=svg('iberfit-firma-norte-oscuro.svg');

test('Norte references retain independent pinned Git blob identity and origin',()=>{
  assert.equal(manifest.source.repository,'iberfit/iberfitweb');
  assert.equal(manifest.source.commit,'fbba5a161bb29d3a4bf7dba38540d04ebe7d7c76');
  assert.equal(manifest.source.pullRequest,24);
  assert.equal(manifest.assets.length,Object.keys(expected).length);
  assert.deepEqual(Object.fromEntries(manifest.assets.map(a=>[a.path,a.gitBlobSha])),
    Object.fromEntries(Object.entries(expected).map(([name,sha])=>[root+name,sha])));
  for(const [name,sha] of Object.entries(expected)){
    assert.equal(gitBlob(read(root+name)),sha,name);
  }
});

test('Norte original eight paths and exact optical orientation survive all four variants',()=>{
  assert.equal(paths(gold).length,8);
  assert.deepEqual(paths(green),paths(gold));
  for(const signature of [light,dark]){
    assert.equal(paths(signature).length,15);
    assert.deepEqual(paths(signature).slice(0,8),paths(gold));
  }
  assert.deepEqual(paths(light).slice(8),paths(dark).slice(8));
  for(const source of [gold,green,light,dark]){
    assert.ok(source.includes('rotate(4.51398846 347 312)'));
  }
  assert.equal(manifest.identity.rotationDegrees,4.51398846);
  assert.deepEqual(manifest.identity.rotationCenter,[347,312]);
});

test('Norte is static self-contained vector artwork, not externally loaded or recolored',()=>{
  for(const source of [gold,green,light,dark]){
    assert.doesNotMatch(source,/<(?:script|foreignObject|image|use|style)\b|(?:href|src|on\w+)\s*=|url\s*\(/iu);
    assert.match(source,/^<svg\b/u);
  }
  assert.match(gold,/fill="#B8973A"/u);
  assert.match(green,/fill="#1F3D2B"/u);
  assert.match(light,/id="wordmark" fill="#1F3D2B"/u);
  assert.match(dark,/id="wordmark" fill="#F5F5F0"/u);
  assert.equal(manifest.policy.allowRecolor,false);
  assert.equal(manifest.policy.allowReconstruction,false);
  assert.equal(manifest.policy.uiTokensAreNotLogoColors,true);
});

test('Reference staging preserves historical certification without claiming wordmark approval',()=>{
  assert.equal(manifest.policy.preserveHistoricalRasterEvidence,true);
  const history=JSON.parse(read('src/m26/design/brand-truth.json'));
  assert.equal(history.officialAsset.path,'public/isotipo-iberfit.png');
  assert.equal(history.officialAsset.sha256,'d4707b688db39e11fee7d027bf9d3f2514225dfc806797ae3f9379d710ef07aa');
  assert.ok(['reference-import-only','candidate-integration'].includes(manifest.status));
  assert.equal(manifest.assets.filter(a=>a.status==='exact-web-master-candidate').length,2);
});

test('Approved Norte marks are release-pinned offline without broad SVG precaching',()=>{
  const sw=read('public/m26/sw.js').toString('utf8');
  const generator=read('scripts/generate_rc58_app_shell.mjs').toString('utf8');
  const marker='const APP_SHELL=/* RC58_GENERATED_APP_SHELL */';
  const line=sw.split('\n').find(l=>l.startsWith(marker));
  assert.ok(line);
  const shell=JSON.parse(line.slice(marker.length,-1));
  for(const name of Object.keys(expected)){
    const path=root+name;
    const webPath=path.replace(/^public/u,'');
    assert.ok(shell.includes(webPath),webPath);
    assert.ok(generator.includes("'"+path+"'"),path);
  }
  assert.ok(shell.includes('/public/isotipo-iberfit.png'));
  assert.ok(!shell.includes('/m26/runtime-config.js'));
});

test('Sidebar branding has one undecorated presentation owner without changing its layout',()=>{
  const vision=read('src/m26/design/brand-vision.css').toString('utf8');
  const role=read('src/m26/design/role-surfaces.css').toString('utf8');
  const signature=read('src/m26/design/signature-ux-v2.css').toString('utf8');
  const block=vision.match(/\.m26-shell \.m26-sidebar \.m26-brand img\{([^}]+)\}/u)?.[1]||'';
  assert.match(block,/width:2\.65rem;/u);
  assert.match(block,/height:2\.65rem;/u);
  assert.match(block,/border:0;/u);
  assert.match(block,/background:none;/u);
  assert.match(block,/box-shadow:none;/u);
  assert.match(block,/flex-shrink:0;/u);
  assert.doesNotMatch(role.match(/\.m26-brand img \{([^}]+)\}/u)?.[1]||'',/gradient|shadow|filter/u);
  assert.doesNotMatch(signature,/\.m26-shell \.m26-brand img\{\s*filter:drop-shadow/u);
});

test('Primary web identity selects the 2027 vector with corresponding raster fallback',()=>{
  const mark='/m26/assets/brand/2027/iberfit-isotipo-dorado.svg';
  const html=read('public/m26/index.html').toString('utf8');
  const shell=read('src/m26/shell/shell-render.js').toString('utf8');
  const attrs='src="'+mark+'"';
  const signatureAttrs='src="/m26/assets/brand/2027/iberfit-firma-oscuro.png" srcset="/m26/assets/brand/2027/iberfit-firma-oscuro.svg 1x"';
  assert.ok(html.includes('class="m26-auth-logo" '+signatureAttrs));
  assert.ok(shell.includes('class="m26-brand"><img '+signatureAttrs));
  assert.ok(shell.includes('class="m26-topbar-brand-mark" '+attrs));
  assert.equal(manifest.identity.wordmarkRuntimeActivation,true);
  const sw=read('public/m26/sw.js').toString('utf8');
  const critical=sw.split('const CRITICAL_APP_SHELL=Object.freeze([')[1].split(']);')[0];
  assert.ok(critical.includes("'"+mark+"'"));
  assert.ok(critical.includes("'/m26/assets/brand/2027/iberfit-firma-oscuro.svg'"));
});

test('Access watermark and principal identity share the same 2027 vector without raster filtering',()=>{
  const path='/m26/assets/brand/2027/iberfit-isotipo-dorado.svg';
  const critical=read('public/m26/preauth-critical.css').toString('utf8');
  const premium=read('src/m26/design/iberfit-premium-v3.css').toString('utf8');
  for(const source of [critical,premium]){
    const rule=source.match(/\.m26-auth-page::after\s*\{([^}]+)\}/u)?.[1]||'';
    assert.ok(rule.includes(path));
    assert.doesNotMatch(rule,/\bfilter\s*:/u);
    assert.match(rule,/pointer-events\s*:\s*none/u);
  }
});

test('Historical Norte PDF module retains the exact certified source and byte hashes',async()=>{
  const oldPath='docs/product/brand/2027/archive/norte-signature-previous.mjs';
  assert.equal(gitBlob(read(oldPath)),'12323f333b81399e6508c0deb05624c1228da261');
  const brand=await import('../'+oldPath);
  assert.equal(brand.NORTE_SOURCE_BLOB,expected['iberfit-firma-norte-oscuro.svg']);
  assert.equal(brand.NORTE_MARK_SOURCE_BLOB,expected['iberfit-isotipo-norte-verde.svg']);
  assert.equal(createHash('sha256').update(brand.norteSignatureBytes()).digest('hex'),manifest.identity.pdfVector.sha256);
  assert.equal(createHash('sha256').update(brand.norteMarkBytes()).digest('hex'),manifest.identity.pdfMarkVector.sha256);
  assert.equal(manifest.identity.pdfMarkVector.sourceBlob,brand.NORTE_MARK_SOURCE_BLOB);
  assert.deepEqual(manifest.identity.pdfMarkVector.viewBoxPt,[390,390]);
});

test('Official 2027 candidate PDF assets are byte-identical across both issuers and exact approved masters',async()=>{
  const candidate=JSON.parse(read('docs/product/brand/2027/native-pdf-candidate.json'));
  const [signature,mark]=candidate.pdf.assets;
  const [iriPath,evolutionPath]=candidate.pdf.targetModules;
  assert.deepEqual(read(iriPath),read(evolutionPath));
  const brand=await import('../'+iriPath);
  assert.equal(brand.NORTE_SOURCE_BLOB,gitBlob(read('public/m26/assets/brand/2027/iberfit-firma-oscuro.svg')));
  assert.equal(brand.NORTE_MARK_SOURCE_BLOB,gitBlob(read('public/m26/assets/brand/2027/iberfit-isotipo-verde.svg')));
  assert.equal(brand.NORTE_SOURCE_BLOB,signature.sourceBlob);
  assert.equal(brand.NORTE_MARK_SOURCE_BLOB,mark.sourceBlob);
  assert.equal(brand.NORTE_PDF_SHA256,signature.sha256);
  assert.equal(brand.NORTE_MARK_PDF_SHA256,mark.sha256);
  assert.deepEqual(Buffer.from(brand.norteSignatureBytes()),read(signature.path));
  assert.deepEqual(Buffer.from(brand.norteMarkBytes()),read(mark.path));
  const code=bytes=>bytes.toString('utf8').split('\n').filter(line=>!(/^\s*\/\//.test(line)||/^export const NORTE_/.test(line)||/^const (?:MARK_)?PDF_BASE64=/.test(line))).join('\n');
  assert.equal(code(read(iriPath)),code(read('docs/product/brand/2027/archive/norte-signature-previous.mjs')),'artwork-only change; renderer functions and opacity semantics unchanged');
});


test('Norte PDF mark isolates original opaque artwork so caller opacity is honored',()=>{
 const source=read('supabase/functions/iberfit-iri-report-emission-v1/norte-signature.js').toString('utf8');
 assert.match(source,/await page\.embed\(\)/u);
 assert.match(source,/form\.dict\.set\(doc\.context\.obj\('Group'\),doc\.context\.obj\(\{Type:'Group',S:'Transparency',I:true,CS:'DeviceRGB'\}\)\)/u);
 assert.match(source,/page\.drawPage\(mark,\{x,y,width,height:width,opacity\}\)/u);
 const smoke=read('.github/workflows/m44-wip-report-quality.yml').toString('utf8');
 assert.match(smoke,/IRI_NORTE_WATERMARK_RASTER=GREEN/u);
 assert.match(smoke,/assert 3<=max_delta<=12/u);
});
