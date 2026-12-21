import {createHash,createPublicKey,verify} from 'node:crypto';
const P=0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const N=0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const B=0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const G=[0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n,0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n];
const mod=(a,m)=>(a%m+m)%m;
function pow(a,e,m){let r=1n;a=mod(a,m);while(e){if(e&1n)r=r*a%m;a=a*a%m;e>>=1n;}return r;}
function add(a,b){if(!a)return b;if(!b)return a;const [x,y]=a,[u,v]=b;if(x===u&&mod(y+v,P)===0n)return null;
 const k=mod(x===u?(3n*x*x-3n)*pow(2n*y,P-2n,P):(v-y)*pow(u-x,P-2n,P),P);
 const nx=mod(k*k-x-u,P);return [nx,mod(k*(x-nx)-y,P)];}
function mul(k,a){let r=null;while(k){if(k&1n)r=add(r,a);a=add(a,a);k>>=1n;}return r;}
const fromHex=s=>BigInt('0x'+s),coord=x=>Buffer.from(x.toString(16).padStart(64,'0'),'hex');
export function recoverPublicQaCandidates(message,signature){
 if(typeof message!=='string'||message.length>1024||!/^[a-f0-9]{128}$/.test(signature))throw Error('INVALID_SIGNATURE');
 const r=fromHex(signature.slice(0,64)),s=fromHex(signature.slice(64)),z=fromHex(createHash('sha256').update(message).digest('hex'));
 if(r<1n||r>=N||s<1n||s>=N)throw Error('INVALID_SIGNATURE');
 const inv=pow(r,N-2n,N),candidates=[];
 for(let x=r;x<P;x+=N){const v=mod(x*x*x-3n*x+B,P),y=pow(v,(P+1n)/4n,P);if(y*y%P!==v)continue;
  for(const ry of [y,mod(-y,P)]){const q=add(mul(mod(s*inv,N),[x,ry]),mul(mod(-z*inv,N),G));if(!q)continue;
   const key=createPublicKey({key:{kty:'EC',crv:'P-256',x:coord(q[0]).toString('base64url'),y:coord(q[1]).toString('base64url')},format:'jwk'});
   if(!verify('sha256',Buffer.from(message),{key,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'hex')))continue;
   const der=key.export({type:'spki',format:'der'});
   candidates.push({spki:der.toString('base64'),pin:createHash('sha256').update(der).digest('hex')});
  }
 }return candidates;
}
