// SIGNATURE U44/U45 · lightweight first visit without weakening Auth.
// A visitor's marketing attribution is not an Auth callback or deep link.
// Persisted sessions, recovery, OAuth and unknown destinations keep the
// original full, authorized hydration. This helper never grants access.
const NON_AUTH_ATTRIBUTION_KEYS=new Set([
  'utm_source','utm_medium','utm_campaign','utm_term','utm_content',
  'utm_id','utm_source_platform','utm_creative_format',
  'gclid','gbraid','wbraid','fbclid','msclkid','ttclid','igshid',
]);
function isAttributionOnlyQuery(search){
  let params;
  try{params=new URLSearchParams(search);}catch{return false;}
  if(![...params.keys()].length)return true;
  let hasPrelaunch=false;
  for(const [key,entry] of params){
    if(key==='prelaunch'){
      if(hasPrelaunch||!/^[0-9]{1,20}$/u.test(entry))return false;
      hasPrelaunch=true;
      continue;
    }
    if(!NON_AUTH_ATTRIBUTION_KEYS.has(key.toLowerCase()))return false;
  }
  return true;
}
export function shouldLoadFullApplicationImmediately({session,locationLike}={}){
  if(session!==null&&session!==undefined)return true;
  const pathname=String(locationLike?.pathname||'/');
  const search=String(locationLike?.search||'');
  const hash=String(locationLike?.hash||'');
  // Any hash can contain OAuth/recovery fragments: always use full bootstrap.
  if(hash)return true;
  // Existing deep-link routing must never be intercepted by the minimal login.
  if(pathname!=='/'&&pathname!=='/index.html')return true;
  if(!search)return false;
  // Default to the complete app for any unrecognized query, especially Auth
  // code, token_hash, type, state, redirect_to, error and future parameters.
  return !isAttributionOnlyQuery(search);
}

// Shared lightweight email preference. Never read or persist a password.
export const REMEMBERED_EMAIL_STORAGE_KEY='iberfit.m26.remembered-email.v1';
export function normalizeRememberedEmail(value=''){
  const email=String(value||'').trim();
  if(!email||email.length>254||!email.includes('@'))return '';
  return email;
}
function preferenceStorage(provided){
  if(provided)return provided;
  try{return globalThis.localStorage||null;}catch{return null;}
}
export function applyRememberedEmail(form,{storage:provided}={}){
  const email=form?.querySelector?.('input[name="email"]');
  const remember=form?.querySelector?.('input[name="rememberEmail"]');
  let saved='';
  try{saved=normalizeRememberedEmail(preferenceStorage(provided)?.getItem(REMEMBERED_EMAIL_STORAGE_KEY));}catch{}
  if(saved&&email&&!String(email.value||'').trim())email.value=saved;
  if(saved&&remember)remember.checked=true;
}
export function saveRememberedEmail(form,{storage:provided}={}){
  const email=normalizeRememberedEmail(form?.querySelector?.('input[name="email"]')?.value);
  const remember=form?.querySelector?.('input[name="rememberEmail"]');
  try{
    const storage=preferenceStorage(provided);
    if(remember?.checked&&email)storage?.setItem(REMEMBERED_EMAIL_STORAGE_KEY,email);
    else storage?.removeItem(REMEMBERED_EMAIL_STORAGE_KEY);
  }catch{}
}
export function forgetRememberedEmail({storage:provided}={}){
  try{preferenceStorage(provided)?.removeItem(REMEMBERED_EMAIL_STORAGE_KEY);}catch{}
}
