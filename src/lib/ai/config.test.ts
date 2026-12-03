import { describe, expect, it } from 'vitest';
import { DEFAULT_AI_MODEL, getAiConfig } from './config';

const creds = { FIREBASE_ADMIN_CLIENT_EMAIL: 'svc@example.iam.gserviceaccount.com', FIREBASE_ADMIN_PRIVATE_KEY: 'key' };

describe('getAiConfig', () => {
  it('is disabled without the gateway key or admin credentials', () => {
    expect(getAiConfig({})).toMatchObject({ enabled: false, reason: expect.stringMatching(/AI_GATEWAY_API_KEY/) });
    expect(getAiConfig({ AI_GATEWAY_API_KEY: 'k' })).toMatchObject({ enabled: false, reason: expect.stringMatching(/Firebase Admin/) });
    expect(getAiConfig({ AI_GATEWAY_API_KEY: 'k', ...creds, AI_ASSISTANT_DISABLED: '1' }).enabled).toBe(false);
  });

  it('is enabled with both, using the default model and a $20 cap', () => {
    expect(getAiConfig({ AI_GATEWAY_API_KEY: 'k', ...creds })).toMatchObject({ enabled: true, reason: null, model: DEFAULT_AI_MODEL, monthlyBudgetUsd: 20 });
  });

  it('lets env lower the cap but never raise it above $20', () => {
    expect(getAiConfig({ AI_GATEWAY_API_KEY: 'k', ...creds, AI_MONTHLY_BUDGET_USD: '5' }).monthlyBudgetUsd).toBe(5);
    expect(getAiConfig({ AI_GATEWAY_API_KEY: 'k', ...creds, AI_MONTHLY_BUDGET_USD: '500' }).monthlyBudgetUsd).toBe(20);
    expect(getAiConfig({ AI_GATEWAY_API_KEY: 'k', ...creds, AI_MONTHLY_BUDGET_USD: 'abc' }).monthlyBudgetUsd).toBe(20);
  });

  it('allows the emulator and the fake model only outside production', () => {
    expect(getAiConfig({ AI_FAKE_MODEL: '1', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', NODE_ENV: 'development' })).toMatchObject({ enabled: true, fakeModel: true });
    expect(getAiConfig({ AI_FAKE_MODEL: '1', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', NODE_ENV: 'production' }).enabled).toBe(false);
  });
});
