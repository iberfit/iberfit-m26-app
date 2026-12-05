import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const manifest=JSON.parse(read('docs/product/brand/2027/import-manifest.json'));
test('2027 imported raster and vector derivatives remain byte-identical to the supplied package',()=>{
  assert.equal(manifest.assets.length,30);
  assert.equal(new Set(manifest.assets.map(asset=>asset.path)).size,manifest.assets.length);
  for(const asset of manifest.assets){
    const bytes=read(asset.path);
    assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),asset.gitBlobSha,asset.path);
  }
});
test('2027 web assets are present in generated release warming without altering the critical shell contract',()=>{
  const marker='const APP_SHELL=/* RC58_GENERATED_APP_SHELL */';
  const line=read('public/m26/sw.js').toString('utf8').split('\n').find(l=>l.startsWith(marker));
  const shell=JSON.parse(line.slice(marker.length,-1));
  for(const asset of manifest.assets.filter(asset=>asset.path.startsWith('public/m26/'))){
    assert.ok(shell.includes(asset.path.replace(/^public/u,'')),asset.path);
  }
});
