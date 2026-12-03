import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let googleKeys: JWTVerifyGetKey | null = null;

export interface VerifiedUser {
  uid: string;
  emailVerified: boolean;
}

/**
 * Verify a Firebase Auth ID token the way Firebase documents for third-party
 * JWT libraries: RS256 signature against Google's published keys, issuer
 * `https://securetoken.google.com/<project>`, audience `<project>`, unexpired,
 * issued and authenticated in the past, non-empty subject.
 *
 * firebase-admin/auth is not used because its jwks-rsa dependency require()s
 * the ESM-only jose package, which crashes on Vercel's Node runtime.
 *
 * Auth emulator tokens are unsigned, so outside production they are only
 * decoded and checked for project, expiry, and subject.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options: { projectId: string; keys?: JWTVerifyGetKey; now?: Date; env?: Record<string, string | undefined> }
): Promise<VerifiedUser> {
  const { projectId } = options;
  const env = options.env ?? process.env;
  if (!projectId) throw new Error('Firebase project ID is not configured');
  const issuer = `https://securetoken.google.com/${projectId}`;
  const nowSeconds = Math.floor((options.now ?? new Date()).getTime() / 1000);
  let payload: JWTPayload;

  if (env.FIREBASE_AUTH_EMULATOR_HOST && env.NODE_ENV !== 'production' && !options.keys) {
    payload = decodeJwt(token);
    if (payload.aud !== projectId) throw new Error('Token is for another project');
    if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) throw new Error('Token expired');
  } else {
    googleKeys ??= createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));
    ({ payload } = await jwtVerify(token, options.keys ?? googleKeys, {
      issuer,
      audience: projectId,
      algorithms: ['RS256'],
      currentDate: options.now,
    }));
  }

  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) throw new Error('Token has no subject');
  if (typeof payload.iat !== 'number' || payload.iat > nowSeconds + 300) throw new Error('Token issued in the future');
  const authTime = (payload as { auth_time?: unknown }).auth_time;
  if (typeof authTime !== 'number' || authTime > nowSeconds + 300) throw new Error('Token has an invalid auth time');
  return { uid: payload.sub, emailVerified: (payload as { email_verified?: unknown }).email_verified === true };
}
