
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../../',import.meta.url));
const files = {
  "qa/sql/account_decommission_assignment_v5_transaction.sql": "b284b597757b739a85d5ce2d356bb70f3da182940a85349b4540a6c4a85e71d7",
  "qa/sql/account_decommission_negative_v5_transaction.sql": "9a23020757ebe3a69b2f36b0172b0df217747a23169e290ce0e1dd482a1accf7"
,
  "qa/sql/account_decommission_historical_transaction.sql": "dbfa6394007eebd175707bad6575c5efaf23d7893351aacd5d485152bc3feec3",
  "qa/sql/account_decommission_historical_v6_transaction.sql": "8fdeb9c5d20b41168181e324dabbbf67354cb3580a5c40862e578786e0a35a61",
  "qa/sql/account_decommission_protected_transaction.sql": "7a3570f19c701d7ee13248bdb231cf3d52e3baddb9a02339edff36f99d805e9f"
};
const directive = "-- @iberfit-include-v5-function";

const file = process.argv[2];

assert.ok(Object.hasOwn(files,file),'Unsupported SQL contract');

const source = fs.readFileSync(
  path.join(root,"supabase/migrations/20261229223335_account_decommission_assignment_integrity_v5.sql"),'utf8'
);

const start = source.indexOf(
  'create or replace function public.iberfit_admin_decommission_user_v1('
);

const marker = '$function$;';
const stop = source.indexOf(marker,start);

assert.ok(start >= 0 && stop > start);

const body = source.slice(start,stop+marker.length);
const template = fs.readFileSync(path.join(root,file+'.in'),'utf8');



let sql = template;
if (sql.includes(directive)) {
  assert.equal(sql.split(directive).length,2);
  sql = sql.replace(directive,()=>body);
}
const includes = {
  "-- @iberfit-include-assignment-repair-candidate": [
    "qa/sql/account_decommission_assignment_repair_candidate.sql",
    "do"
  ],
  "-- @iberfit-include-historical-v6-candidate": [
    "qa/sql/account_decommission_historical_v6_candidate.sql",
    "do"
  ],
  "-- @iberfit-include-assignment-forward-candidate": [
    "qa/sql/account_decommission_assignment_forward_candidate.sql",
    "whole"
  ]
};
for (const [marker,[file,mode]] of Object.entries(includes)) {
  if (!sql.includes(marker)) continue;
  const source = fs.readFileSync(path.join(root,file),'utf8');
  const fragment = mode === 'whole' ? source.trimEnd() : source.slice(source.indexOf('do $$'),source.lastIndexOf('rollback;')).trimEnd();
  assert.ok(fragment.length>0);
  sql = sql.replaceAll(marker,()=>fragment);
}
const digest = crypto.createHash('sha256').update(sql).digest('hex');

assert.equal(digest,files[file],'SQL contract changed');

process.stdout.write(sql);
