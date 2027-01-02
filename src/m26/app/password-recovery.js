const MAX_TOKEN_CHARS = 16_384;
const MAX_RECOVERY_LIFETIME_SECONDS = 24 * 60 * 60;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function validToken(value) {
  return Boolean(
    value &&
    value.length <= MAX_TOKEN_CHARS &&
    !CONTROL_CHARS.test(value)
  );
}

function integerParameter(params, name) {
  const raw = params.get(name);

  if (raw === null || !/^\d+$/.test(raw)) return null;

  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

function recoveryFragmentPresent(params) {
  return (
    ['recovery','invite'].includes(params.get('type')) ||
    params.has('access_token') ||
    params.has('refresh_token') ||
    params.has('error') ||
    params.has('error_code')
  );
}

export function inspectPasswordRecoveryHash(
  hash = '',
  { nowSeconds = Math.floor(Date.now() / 1000) } = {}
) {
  const rawHash = String(hash || '').trim();

  if (!rawHash.startsWith('#')) return Object.freeze({ status: 'none', session: null });
  // Oversized fragments must be scrubbed by both access surfaces rather
  // than treated as ordinary navigation; never parse or retain their tokens.
  if (rawHash.length > (MAX_TOKEN_CHARS * 2) + 4096)
    return Object.freeze({ status: 'invalid', session: null });

  const params = new URLSearchParams(rawHash.slice(1));

  if (!recoveryFragmentPresent(params)) {
    return Object.freeze({ status: 'none', session: null });
  }

  // URLSearchParams.get() silently chooses the first duplicate. Never let
  // conflicting credentials, errors, type or lifetime select an identity.
  const single=['type','access_token','refresh_token','expires_at','expires_in',
    'error','error_code','error_description','token_type'];
  if(single.some(key=>params.getAll(key).length>1))
    return Object.freeze({ status: 'invalid', session: null });
  const errorCode = String(params.get('error_code') || '').toLowerCase();

  if (errorCode.includes('expired') || errorCode === 'otp_expired') {
    return Object.freeze({ status: 'expired', session: null });
  }

  // A confirmed Supabase invite link is a first-access password setup,
  // not an OAuth/magic-link or a generic signup grant. Reuse the bounded
  // recovery token protocol, but allow only these two explicit link types.
  const linkType = params.get('type');
  if (params.has('error') || params.has('error_code') || params.has('error_description') || !['recovery','invite'].includes(linkType)) {
    return Object.freeze({ status: 'invalid', session: null });
  }

  const accessToken = params.get('access_token') || '';

  if (
    !validToken(accessToken) ||
    (params.has('token_type') && params.get('token_type').toLowerCase()!=='bearer') ||
    (params.get('refresh_token') && !validToken(params.get('refresh_token')))
  ) {
    return Object.freeze({ status: 'invalid', session: null });
  }

  const now = Number(nowSeconds);
  const expiresAtParameter = integerParameter(params, 'expires_at');
  const expiresInParameter = integerParameter(params, 'expires_in');
  // An explicitly malformed absolute expiry must not fall back to a
  // relative lifetime. Real Supabase links may contain both; local clock
  // skew means they need not be identical, but both must be well-formed.
  if ((params.has('expires_at') && expiresAtParameter===null) ||
      (params.has('expires_in') && (expiresInParameter===null || expiresInParameter<=0 ||
        expiresInParameter>MAX_RECOVERY_LIFETIME_SECONDS)))
    return Object.freeze({ status: 'invalid', session: null });
  let expiresAt = expiresAtParameter;

  if (!Number.isSafeInteger(now) || now < 0) {
    return Object.freeze({ status: 'invalid', session: null });
  }

  if (expiresAt === null) {
    if (
      expiresInParameter === null ||
      expiresInParameter <= 0 ||
      expiresInParameter > MAX_RECOVERY_LIFETIME_SECONDS
    ) {
      return Object.freeze({ status: 'invalid', session: null });
    }

    expiresAt = now + expiresInParameter;
  }

  if (
    expiresAt <= now ||
    expiresAt > now + MAX_RECOVERY_LIFETIME_SECONDS
  ) {
    return Object.freeze({ status: 'expired', session: null });
  }

  return Object.freeze({
    status: 'valid',
    session: Object.freeze({
      accessToken,
      expiresAt,
      type: linkType,
    }),
  });
}

export function parsePasswordRecoveryHash(hash = '', options = {}) {
  const inspected = inspectPasswordRecoveryHash(hash, options);
  return inspected.status === 'valid' ? inspected.session : null;
}

export function recoveryUrlWithoutFragment(locationLike = globalThis.location) {
  const pathname = String(locationLike?.pathname || '/');
  const search = String(locationLike?.search || '');

  if (
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    /[\\#?]/.test(pathname) ||
    search.includes('#') ||
    CONTROL_CHARS.test(pathname) ||
    CONTROL_CHARS.test(search) ||
    (search && !search.startsWith('?'))
  ) {
    return '/';
  }

  return `${pathname}${search}`;
}
