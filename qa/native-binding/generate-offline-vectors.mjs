import {webcrypto} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {createNativeBindingIssuer} from './issuer.mjs';
const projectRef='gjztkdwfmunnzhtvxrsu', now=1700000000000;
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ownerId=id(1),clientId=id(10),sessionId=id(21),workoutId=id(31);
const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const sign=async (n,offline=false,session=sessionId)=>{
 const challenge=n.toString(16).padStart(2,'0').repeat(32);
 const issue=createNativeBindingIssuer({enabled:true,offlineEnabled:true,signingKey:keys.privateKey,cryptoImpl:webcrypto,clock:()=>now,authorize:async()=>({schema:'iberfit.native-binding-authority.v1',projectRef,ownerId,clientId,sessionId:session,challenge})});
 return issue({token:'synthetic',request:offline?{operation:'offline-capture',clientId,challenge,workoutId}:{clientId,challenge}});
};
const proofs=[];
for(let i=1;i<=9;i++){proofs.push(await sign(i*2-1),await sign(i*2,true,i===4?id(22):sessionId));}
writeFileSync(process.argv[2],[Buffer.from(await webcrypto.subtle.exportKey('spki',keys.publicKey)).toString('hex'),...proofs.flatMap(p=>[p.message,p.signature])].join('\n')+'\n');
