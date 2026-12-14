import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {contrastRatio} from '../src/m26/ui/design-system.js';
const dark=readFileSync('src/m26/design/dark-iberfit-v2.css','utf8');
const premium=readFileSync('src/m26/design/iberfit-premium-v3.css','utf8');
const shell=readFileSync('src/m26/shell/shell-render.js','utf8');
test('dark workspace shortcuts do not inherit the light-material arrow color',()=>{
 assert.match(dark,/\.m26-shell \.m26-workspace \.m26-workspace-action > b\{\s*color:var\(--iberfit-color-accent-strong\);/);
 assert.match(shell,/<b aria-hidden="true">→<\/b>/);
 assert.ok(contrastRatio('#D7BA7C','#1F3028')>=4.5);
});
test('dossier labels use readable opaque ink on the brighter forest material',()=>{
 assert.match(premium,/\.m26-shell \.m26-client360-v2 \.m26-profile-hero-copy > \.m26-eyebrow\{\s*color:var\(--iberfit-color-text-subtle\)!important;/);
 assert.match(dark,/\.m26-client360-header-action > small\{\s*color:var\(--iberfit-color-text-secondary\) !important;\s*font-size:\.75rem;/);
 // Representative bright gradient stop; browser audit separately samples the full cascade.
 assert.ok(contrastRatio('#CDD4D0','#34553E')>=4.5);
 assert.ok(contrastRatio('#BAC8C0','#34553E')>=4.5);
});
