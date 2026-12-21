import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const base='native/android-host/';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const watch=p=>read(base+'wear-app/src/debug/java/cl/iberfit/m26/wear/'+p+'.kt');
test('signed registration provisions or opens the complete encrypted bundle before installing the real service owner',()=>{
 const a=watch('WearAccountLinkHost'),m=watch('WearCaptureEnrollmentMount');
 assert.match(a,/WearCaptureEnrollmentMount\.fromCompiledPins/);
 assert.match(a,/mount\?\.register\(authorized\)/);
 assert.match(a,/receipt!=null&&authorized\(\)&&!cl\.iberfit\.nativebridge\.runtime\.IBERFITLegacySportAdmission\.allows\(app\)&&mount\.install\(receipt\)/);
 assert.ok(m.indexOf('check(enrollment.register')<m.indexOf('prepareJournal(authorized)'));
 assert.match(m,/CREATE_NEW/);assert.match(m,/storage\.enrollBundle/);assert.match(m,/storage\.openBundle/);
 assert.match(m,/WearAutonomousMount\.installFromVerifiedNativeOwner\(e\)/);
 assert.match(m,/prior\.scope!=key\.scope\|\|prior\.session!=r\.session\|\|prior\.device!=key\.pin/);
});
test('screen pause disconnects only the relay, local consent removal retires the owner',()=>{
 const a=watch('WearAccountLinkHost'),m=watch('WearCaptureEnrollmentMount');
 assert.match(a,/val local=\{selection\.load\(\)==peer&&persisted\.load\(\)==fingerprint\}/);
 assert.match(a,/fun peerChanged\(\)\{WearCaptureEnrollmentMount\.revokeLocal\(\)/);
 assert.match(m,/val still=\{runCatching\{local\(\)&&independent\(\)\}/);
 const detach=m.slice(m.indexOf('fun detachTransport'),m.indexOf('fun revokeLocal'));
 assert.doesNotMatch(detach,/retireEnrollment/);
 assert.match(m,/port===p&&c\(\)&&p\.available\(\)/);
});
test('phone must verify exact registration receipt before allowing exclusive sporting relay',()=>{
 const p=read(base+'phone-app/src/debug/java/cl/iberfit/m26/phone/WearAccountProofHost.kt');
 assert.match(p,/!enrollment&&\(IBERFITLegacySportAdmission\.allows\(app\)\|\|b\.registered!=candidate\)/);
 assert.match(p,/IBERFIT_CAPTURE_DEVICE_REGISTERED_V1/);
 assert.ok(p.indexOf('receipt.verify(')<p.indexOf('b.registered=candidate'));
 assert.match(p,/scope\.optString\("device"\)!=candidate\.pin/);
});
