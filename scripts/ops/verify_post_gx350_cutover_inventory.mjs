// Read-only Git-object verification; never deploys, executes SQL or authorizes production.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const BASE='81b0003c940c2c84d9ef00c3e9d19c7099a99799', SOURCE='96738afed67fbbb042c79ee7ab40f6734d946cff';
const git=(args)=>execFileSync('/usr/bin/git',args,{encoding:'utf8',timeout:15000,maxBuffer:8*1024*1024}).trimEnd();
const fail=(s)=>{throw Error('POST_GX350_INVENTORY_'+s)};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const parseTree=(s)=>new Map(s.split('\0').filter(Boolean).map(line=>{
 const split=line.indexOf('\t'), [mode,type,sha]=line.slice(0,split).split(' ');
 if(type!=='blob')fail('UNEXPECTED_TREE_ENTRY');
 return [line.slice(split+1),sha];
}));
export function verifyInventory(m,run=git){
 if(m.schema!=='iberfit.post-gx350.cutover-inventory.v1'||m.previousRecordedLive!==BASE||m.sourceSha!==SOURCE||m.sourceBranch!=='canary/rc74-4'||m.authorization!=='NONE'||['productionAuthorized','backendActivationCertified','physicalCertified','fullPlatformRecoveryCertified'].some(k=>m[k]!==false))fail('IDENTITY_OR_AUTHORIZATION');
 if(run(['rev-parse',SOURCE+'^{tree}'])!==m.sourceTree)fail('TREE_DRIFT');
 run(['merge-base','--is-ancestor',BASE,SOURCE]);
 const before=parseTree(run(['ls-tree','-r','-z',BASE])),after=parseTree(run(['ls-tree','-r','-z',SOURCE]));
 const all=[...new Set([...before.keys(),...after.keys()])].sort((a,b)=>a<b?-1:a>b?1:0);
 const record=path=>({path,before:before.get(path)??null,after:after.get(path)??null});
 const changed=all.filter(p=>before.get(p)!==after.get(p));
 const delta=changed.filter(p=>p.startsWith('supabase/')).map(record);
 if(changed.length!==255||delta.length!==68||!same(delta,m.delta))fail('DELTA_DRIFT');
 const sql=delta.filter(x=>x.path.endsWith('.sql')),edge=delta.filter(x=>x.path.startsWith('supabase/functions/'));
 if(sql.length!==64||edge.length!==4||sql.some(x=>x.before!==null||!x.after))fail('CLASSIFICATION');
 const group=p=>p.includes('/connected360_v')?'connected360':p.includes('gx_connected360_')?'document':p.includes('gx_reassessment_')?'reassessment':'prescription';
 const pairs=sql.filter(x=>!x.path.endsWith('.rollback.sql')).map(x=>({install:x.path,rollback:x.path.replace(/\.sql$/,'.rollback.sql'),group:group(x.path)}));
 if(pairs.length!==32||pairs.some(x=>!sql.some(y=>y.path===x.rollback))||!same(pairs,m.sqlPairs))fail('PAIR_DRIFT');
 const order=pairs.filter(x=>x.group==='connected360').map(x=>x.install).sort((a,b)=>a<b?-1:a>b?1:0);
 if(order.length!==13||!same(order,m.connected360Order))fail('CONNECTED360_ORDER');
 const trees=['iberfit-evolution-report-emission-v1','iberfit-iri-report-emission-v1'].map(slug=>({slug,files:all.filter(p=>p.startsWith('supabase/functions/'+slug+'/')).map(record)}));
 if(!same(trees,m.edgeTrees)||!same([record('src/m26/workflows/report-trend-contract.js')],m.additionalEdgeBuildInputs))fail('EDGE_INPUT_DRIFT');
 return {source:SOURCE,changedPaths:changed.length,sqlPairs:pairs.length,edgeSourceChanges:edge.length,edgeFiles:trees.reduce((n,x)=>n+x.files.length,0),productionAuthorized:false};
}
export function loadInventory(){return JSON.parse(readFileSync(new URL('../../docs/ops/POST_GX350_CUTOVER_INVENTORY.json',import.meta.url),'utf8'))}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])console.log('POST_GX350_INVENTORY_VERIFIED_NO_GO:'+JSON.stringify(verifyInventory(loadInventory())));
