// Lossless, transient QA Coach archive encoding. Exact subtree interning, not
// truncation or a larger bootstrap wire limit. No network, storage or new dependency.
const MARK='__iberfitQaCoachArchiveDagV1';
const SECTIONS=Object.freeze(['m26Entities','domainEvents','sessionExecutions','sessions','reports','checkins']);
const MAX_WIRE=20_000_000;
const MIN_ARCHIVE=8_000_000;
const MAX_EXPANDED=64_000_000;
const MAX_NODES=750_000;
const MAX_VISITS=4_000_000;
const MAX_ROWS=50_000;
const MAX_DEPTH=64;
const forbidden=new Set(['__proto__','prototype','constructor']);
const own=(o,k)=>Object.hasOwn(o,k);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const utf8=new TextEncoder();
const size=x=>utf8.encode(JSON.stringify(x)).length;
const qaCoach=s=>(typeof s?.environment==='string'?s.environment:s?.environment?.mode)==='QA'&&s?.user?.role==='coach'&&s?.canary?.active===true&&s?.canary?.scope==='allowlist';
const bad=()=>{throw Error('QA_COACH_ARCHIVE_DAG_INVALID')};
const limit=()=>{throw Error('QA_COACH_ARCHIVE_DAG_BUDGET')};
function primitive(v){return v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v))}
function safeKey(k){return typeof k==='string'&&k.length<=512&&!forbidden.has(k)}
function makeEncoder(){
 const nodes=[],seen=new Map();
 function intern(node){
  const key=JSON.stringify(node),old=seen.get(key);
  if(old!==undefined)return old;
  if(nodes.length>=MAX_NODES)limit();
  const id=nodes.length;nodes.push(node);seen.set(key,id);return id;
 }
 function encode(v,depth=0){
  if(depth>MAX_DEPTH)limit();
  if(primitive(v))return intern(v);
  if(Array.isArray(v))return intern([0,...v.map(x=>encode(x,depth+1))]);
  if(!obj(v)||Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)bad();
  const row=[1];
  for(const k of Object.keys(v)){if(!safeKey(k))bad();row.push(intern(k),encode(v[k],depth+1))}
  return intern(row);
 }
 return {nodes,encode};
}
function decodePacket(packet){
 if(!obj(packet)||Object.keys(packet).length!==3||packet.version!==1||!Array.isArray(packet.nodes)||!obj(packet.roots))bad();
 const nodes=packet.nodes;
 if(!nodes.length||nodes.length>MAX_NODES)limit();
 const names=Object.keys(packet.roots);
 if(!names.length||names.some(k=>!SECTIONS.includes(k)))bad();
 const costs=[],visits=[],depths=[];
 const checkIndex=(id,before)=>{if(!Number.isSafeInteger(id)||id<0||id>=before)bad()};
 for(let i=0;i<nodes.length;i++){
  const n=nodes[i];
  if(primitive(n)){costs[i]=size(n);visits[i]=1;depths[i]=0;continue}
  if(!Array.isArray(n)||!n.length||![0,1].includes(n[0])||n[0]===1&&n.length%2!==1)bad();
  let cost=2,count=1,depth=0;
  const keys=new Set(),step=n[0]===0?1:2;
  for(let j=1;j<n.length;j+=step){
   if(j>1)cost++;
   if(n[0]===1){
    checkIndex(n[j],i);const key=nodes[n[j]];
    if(!safeKey(key)||keys.has(key))bad();
    keys.add(key);cost+=costs[n[j]]+1;count++;
   }
   const id=n[j+step-1];checkIndex(id,i);
   cost+=costs[id];count+=visits[id];depth=Math.max(depth,depths[id]+1);
   if(cost>MAX_EXPANDED||count>MAX_VISITS||depth>MAX_DEPTH)limit();
  }
  costs[i]=cost;visits[i]=count;depths[i]=depth;
 }
 let total=0,totalVisits=0;
 for(const name of names){
  const id=packet.roots[name];checkIndex(id,nodes.length);
  const n=nodes[id];
  if(!Array.isArray(n)||n[0]!==0||n.length-1>MAX_ROWS)bad();
  total+=costs[id];totalVisits+=visits[id];
  if(total>MAX_EXPANDED||totalVisits>MAX_VISITS)limit();
 }
 // No expansion until all references, sizes, depth and counts are checked.
 // Materialize fresh containers on every visit, never shared mutable objects.
 function value(id){
  const n=nodes[id];if(primitive(n))return n;
  if(n[0]===0)return n.slice(1).map(value);
  const pairs=[];
  for(let j=1;j<n.length;j+=2)pairs.push([nodes[n[j]],value(n[j+1])]);
  return Object.fromEntries(pairs);
 }
 return Object.fromEntries(names.map(name=>[name,value(packet.roots[name])]));
}
export function compactQaCoachArchive(snapshot){
 if(!qaCoach(snapshot)||!obj(snapshot.data))return snapshot;
 if(own(snapshot.data,MARK))bad();
 const parts=Object.fromEntries(SECTIONS.filter(k=>Array.isArray(snapshot.data[k])&&snapshot.data[k].length>0).map(k=>[k,snapshot.data[k]]));
 const original=size(parts);
 if(original<MIN_ARCHIVE)return snapshot;
 if(original>MAX_EXPANDED||Object.values(parts).some(a=>a.length>MAX_ROWS))limit();
 const {nodes,encode}=makeEncoder();
 const roots=Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,encode(v)]));
 const packet={version:1,nodes,roots};
 if(size(packet)+256>=original)return snapshot;
 // Keep the ordinary 20 MB guard on the actual compact envelope. This
 // representation never grants an exception to assertProductionSnapshot.
 const data={...snapshot.data,[MARK]:packet};
 for(const k of Object.keys(parts))data[k]=[];
 const next={...snapshot,data};
 if(size(next)>=MAX_WIRE)return snapshot;
 return next;
}
export function expandQaCoachArchive(snapshot){
 if(!obj(snapshot?.data)||!own(snapshot.data,MARK))return snapshot;
 if(!qaCoach(snapshot))bad();
 const packet=snapshot.data[MARK];
 if(!obj(packet)||!obj(packet.roots))bad();
 for(const k of Object.keys(packet.roots))if(!SECTIONS.includes(k)||!Array.isArray(snapshot.data[k])||snapshot.data[k].length!==0)bad();
 const restored=decodePacket(packet);
 const data={...snapshot.data,...restored};delete data[MARK];
 return {...snapshot,data};
}
export const __qaCoachArchiveInternals=Object.freeze({MARK,MAX_EXPANDED,MAX_NODES,MAX_ROWS,MAX_DEPTH,MAX_VISITS});
