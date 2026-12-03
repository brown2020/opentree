import { describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { verifyFirebaseIdToken } from './verifyIdToken';

const PROJECT = 'demo-project';
const NOW = new Date('2026-12-03T12:00:00Z');
const nowS = Math.floor(NOW.getTime() / 1000);

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const keys = createLocalJWKSet({ keys: [jwk] });
  const sign = (claims: JWTPayload, opts: { iss?: string; aud?: string; exp?: number } = {}) =>
    new SignJWT({ auth_time: nowS - 60, email_verified: true, ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(opts.iss ?? `https://securetoken.google.com/${PROJECT}`)
      .setAudience(opts.aud ?? PROJECT)
      .setSubject('user-1')
      .setIssuedAt(nowS - 60)
      .setExpirationTime(opts.exp ?? nowS + 3600)
      .sign(privateKey);
  return { keys, sign };
}

describe('verifyFirebaseIdToken', () => {
  it('accepts a valid token and reads uid and email_verified', async () => {
    const { keys, sign } = await setup();
    await expect(verifyFirebaseIdToken(await sign({}), { projectId: PROJECT, keys, now: NOW, env: {} })).resolves.toEqual({ uid: 'user-1', emailVerified: true });
    await expect(verifyFirebaseIdToken(await sign({ email_verified: false }), { projectId: PROJECT, keys, now: NOW, env: {} })).resolves.toMatchObject({ emailVerified: false });
  });

  it('rejects wrong project, wrong issuer, expired, future auth_time, and forged signatures', async () => {
    const { keys, sign } = await setup();
    const opts = { projectId: PROJECT, keys, now: NOW, env: {} };
    await expect(verifyFirebaseIdToken(await sign({}, { aud: 'other' }), opts)).rejects.toThrow();
    await expect(verifyFirebaseIdToken(await sign({}, { iss: 'https://evil.example' }), opts)).rejects.toThrow();
    await expect(verifyFirebaseIdToken(await sign({}, { exp: nowS - 10 }), opts)).rejects.toThrow();
    await expect(verifyFirebaseIdToken(await sign({ auth_time: nowS + 3600 }), opts)).rejects.toThrow();
    const other = await setup();
    await expect(verifyFirebaseIdToken(await other.sign({}), opts)).rejects.toThrow();
  });

  it('only trusts unsigned emulator tokens outside production', async () => {
    const unsigned = (claims: object) =>
      `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.`;
    const token = unsigned({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: 'u', iat: nowS - 5, exp: nowS + 60, auth_time: nowS - 5 });
    await expect(verifyFirebaseIdToken(token, { projectId: PROJECT, now: NOW, env: { FIREBASE_AUTH_EMULATOR_HOST: 'x', NODE_ENV: 'development' } })).resolves.toMatchObject({ uid: 'u' });
    await expect(verifyFirebaseIdToken(token, { projectId: PROJECT, now: NOW, env: { FIREBASE_AUTH_EMULATOR_HOST: 'x', NODE_ENV: 'production' } })).rejects.toThrow();
  });
});
