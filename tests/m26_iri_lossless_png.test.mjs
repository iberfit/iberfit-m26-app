import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {validatedPngScanlines} from '../supabase/functions/iberfit-iri-report-emission-v1/lossless-png.js';
const rgb=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAGElEQVR4nGP4z8DAAMHMPKr///9nYGAAAD1WBi9PX6t+AAAAAElFTkSuQmCC','base64');
const rgba=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAIUlEQVR4nAXBsREAEAAAsXBKM+isYv+NXiKOROba9yWMPmQJB5aDXm1LAAAAAElFTkSuQmCC','base64');
const gray=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAAAAAC4HznGAAAAEElEQVR4nGNkYKxn/M8tAgAFvAGhRBpIqwAAAABJRU5ErkJggg==','base64');
test('IRI PNG preserves compressed bytes, filters, dimensions and color channels without loss',async()=>{
 for(const [input,colors] of [[rgb,3],[gray,1]]){
  const png=await validatedPngScanlines(input);
  assert.ok(png);assert.equal(png.width,3);assert.equal(png.height,2);assert.equal(png.colors,colors);
  const expected=input.subarray(41,41+input.readUInt32BE(33));
  assert.deepEqual(Buffer.from(png.compressed),expected);
  assert.equal(inflateSync(png.compressed).length,(3*colors+1)*2);
 }
});
test('IRI lossless fast path declines alpha, corrupted, truncated and non-PNG inputs',async()=>{
 const corrupted=Buffer.from(rgb);corrupted[45]^=1;
 for(const input of [rgba,corrupted,rgb.subarray(0,-1),Buffer.from('not png')]){
   assert.equal(await validatedPngScanlines(input),null);
 }
});
