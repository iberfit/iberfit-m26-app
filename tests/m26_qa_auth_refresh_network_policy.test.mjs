import test from 'node:test';
import assert from 'node:assert/strict';
import {
  installCurrentSourceQaNetworkPolicy,
  SUPABASE_ORIGIN
} from '../qa/rc64/secure-current-source-auth.mjs';

async function evaluate({
  origin=SUPABASE_ORIGIN,
  path='/auth/v1/token?grant_type=refresh_token',
  method='POST',
  body={refresh_token:'synthetic-test-token'},
  malformed=false
}={}){
  let handler;
  const actions=[];
  const blocked=[];

  await installCurrentSourceQaNetworkPolicy({
    route:async(pattern,fn)=>{handler=fn;}
  },{
    readOnlyRpcs:[],
    onBlocked:label=>blocked.push(label)
  });

  await handler({
    request:()=>({
      url:()=>origin+path,
      method:()=>method,
      headers:()=>({}),
      postDataJSON:()=>{
        if(malformed)throw new Error('INVALID_JSON');
        return body;
      }
    }),
    continue:async()=>actions.push('allow'),
    abort:async()=>actions.push('deny')
  });

  assert.equal(actions.length,1);
  assert.equal(blocked.length,actions[0]==='deny'?1:0);
  return actions[0];
}

const cases=[
  ['Valid QA refresh',{},'allow'],
  ['Production forbidden',{
    origin:'https://pjhmrhejsoofmouedavw.supabase.co'
  },'deny'],
  ['External host forbidden',{
    origin:'https://example.com'
  },'deny'],
  ['GET forbidden',{method:'GET'},'deny'],
  ['PUT forbidden',{method:'PUT'},'deny'],
  ['Empty token',{body:{refresh_token:''}},'deny'],
  ['Whitespace token',{body:{refresh_token:' '}},'deny'],
  ['Missing token',{body:{}},'deny'],
  ['Numeric token',{body:{refresh_token:123}},'deny'],
  ['Null body',{body:null},'deny'],
  ['Array body',{body:[]},'deny'],
  ['Malformed JSON',{malformed:true},'deny'],
  ['Additional fields',{
    body:{refresh_token:'synthetic',extra:true}
  },'deny'],
  ['Additional query',{
    path:'/auth/v1/token?grant_type=refresh_token&extra=1'
  },'deny'],
  ['Repeated grant',{
    path:'/auth/v1/token?grant_type=refresh_token&grant_type=refresh_token'
  },'deny'],
  ['Wrong endpoint',{
    path:'/auth/v1/token-extra?grant_type=refresh_token'
  },'deny'],
  ['Unsupported grant',{
    path:'/auth/v1/token?grant_type=unsupported'
  },'deny'],
  ['Password login preserved',{
    path:'/auth/v1/token?grant_type=password',
    body:{email:'synthetic@example.com',password:'synthetic'}
  },'allow'],
  ['Logout preserved',{
    path:'/auth/v1/logout',body:{}
  },'allow'],
  ['User read preserved',{
    path:'/auth/v1/user',method:'GET'
  },'allow'],
  ['Unscoped command forbidden',{
    path:'/rest/v1/rpc/iberfit_execute_command_v26'
  },'deny'],
  ['Storage mutation forbidden',{
    path:'/storage/v1/object/private/test.webp'
  },'deny']
];

for(const [name,input,expected] of cases){
  test(name,async()=>{
    assert.equal(await evaluate(input),expected);
  });
}