import { createMiddleware } from '@tanstack/react-start'
import { getRequest, setResponseStatus } from '@tanstack/react-start/server'
import { createClient } from '@supabase/supabase-js'
import type { Database } from './types'

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith('sb_publishable_') || value.startsWith('sb_secret_');
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    // New Supabase API keys are opaque strings, not bearer JWTs.
    if (isNewSupabaseApiKey(supabaseKey) && headers.get('Authorization') === `Bearer ${supabaseKey}`) {
      headers.delete('Authorization');
    }

    headers.set('apikey', supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

/**
 * Builds the auth middleware. The acting user is ALWAYS derived from the verified JWT.
 * Unless `allowPasswordChangePending` is set, accounts that still have
 * `must_change_password = true` are rejected with HTTP 403 (enforced server-side,
 * not just by UI routing).
 */
function buildAuthMiddleware(opts: { allowPasswordChangePending: boolean }) {
  return createMiddleware({ type: 'function' }).server(async ({ next }) => {
    const SUPABASE_URL = process.env['SUPABASE_URL'];
    const SUPABASE_PUBLISHABLE_KEY = process.env['SUPABASE_PUBLISHABLE_KEY'];

    if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
      console.error('[Supabase] Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY');
      throw new Error('Service temporarily unavailable');
    }

    const request = getRequest();
    const authHeader = request?.headers?.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      setResponseStatus(401);
      throw new Error('Invalid credentials or session expired');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.split('.').length !== 3) {
      setResponseStatus(401);
      throw new Error('Invalid credentials or session expired');
    }

    const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      global: {
        fetch: createSupabaseFetch(SUPABASE_PUBLISHABLE_KEY),
        headers: { Authorization: `Bearer ${token}` },
      },
      auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await supabase.auth.getClaims(token);
    if (error || !data?.claims?.sub) {
      setResponseStatus(401);
      throw new Error('Invalid credentials or session expired');
    }
    const userId = data.claims.sub;

    if (!opts.allowPasswordChangePending) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('must_change_password')
        .eq('id', userId)
        .maybeSingle();
      if (!profile) {
        setResponseStatus(401);
        throw new Error('Invalid credentials or session expired');
      }
      if (profile.must_change_password) {
        setResponseStatus(403);
        throw new Error('Forbidden: Password update required');
      }
    }

    return next({
      context: {
        supabase,
        userId,
        claims: data.claims,
      },
    });
  });
}

export const requireSupabaseAuth = buildAuthMiddleware({ allowPasswordChangePending: false });

/** Only for the first-login flow (profile lookup, OTP request, password change). */
export const requireSupabaseAuthAllowPasswordChange = buildAuthMiddleware({ allowPasswordChangePending: true });
