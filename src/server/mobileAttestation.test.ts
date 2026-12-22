import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MobileAttestationService,
  resolveMobileAttestationConfig,
} from './mobileAttestation';

describe('MobileAttestationService (fail-closed Play Integrity & App Attest)', () => {
  it('detects missing credentials cleanly from env', () => {
    const cfg = resolveMobileAttestationConfig({});
    assert.equal(cfg.androidConfigured, false);
    assert.equal(cfg.iosConfigured, false);
  });

  it('issues bounded cryptographic nonces and prunes expired ones', () => {
    const service = new MobileAttestationService({
      androidConfigured: false,
      iosConfigured: false,
      nonceTtlMs: 1000,
      maxOutstandingNonces: 2,
    });

    const n1 = service.issueNonce(1000);
    const n2 = service.issueNonce(1100);
    const n3 = service.issueNonce(1200);
    assert.match(n1.nonce, /^[a-f0-9]{48}$/);
    assert.notEqual(n1.nonce, n2.nonce);
    assert.notEqual(n2.nonce, n3.nonce);
    assert.equal(service.getOutstandingNonceCount(), 2);

    service.pruneExpired(2500);
    assert.equal(service.getOutstandingNonceCount(), 0);
  });

  it('fails closed with 503 for valid Android payload when unconfigured and blocks nonce replay', () => {
    const service = new MobileAttestationService({
      androidConfigured: false,
      iosConfigured: false,
      nonceTtlMs: 60_000,
      maxOutstandingNonces: 100,
    });

    const { nonce } = service.issueNonce(1000);
    const payload = {
      platform: 'android',
      nonce,
      token: 'A'.repeat(64),
      requestHash: 'B'.repeat(32),
    };

    const first = service.validateAndConsumeRequest(payload, 1500);
    assert.equal(first.ok, false);
    assert.equal(first.status, 503);
    assert.equal(first.code, 'ATTESTATION_NOT_CONFIGURED');

    const replay = service.validateAndConsumeRequest(payload, 1600);
    assert.equal(replay.ok, false);
    assert.equal(replay.status, 409);
    assert.equal(replay.code, 'REPLAYED_NONCE');
  });

  it('rejects malformed payloads and fails closed with 503 for unconfigured iOS App Attest', () => {
    const service = new MobileAttestationService({
      androidConfigured: false,
      iosConfigured: false,
      nonceTtlMs: 60_000,
      maxOutstandingNonces: 100,
    });

    const badPlatform = service.validateAndConsumeRequest({ platform: 'web' }, 1000);
    assert.equal(badPlatform.status, 400);
    assert.equal(badPlatform.code, 'INVALID_PLATFORM');

    const { nonce } = service.issueNonce(1000);
    const shortKey = service.validateAndConsumeRequest(
      {
        platform: 'ios',
        nonce,
        attestationObject: 'C'.repeat(64),
        keyId: 'short',
      },
      1100
    );
    assert.equal(shortKey.status, 400);
    assert.equal(shortKey.code, 'INVALID_KEY_ID');

    const validIos = service.validateAndConsumeRequest(
      {
        platform: 'ios',
        nonce,
        attestationObject: 'C'.repeat(64),
        keyId: 'D'.repeat(24),
      },
      1200
    );
    assert.equal(validIos.ok, false);
    assert.equal(validIos.status, 503);
    assert.equal(validIos.code, 'ATTESTATION_NOT_CONFIGURED');
  });

  it('rejects expired nonces and never fabricates verified responses even when env vars exist', () => {
    const service = new MobileAttestationService({
      androidConfigured: true,
      iosConfigured: true,
      nonceTtlMs: 1000,
      maxOutstandingNonces: 100,
    });

    const expired = service.issueNonce(1000);
    const expiredRes = service.validateAndConsumeRequest(
      {
        platform: 'android',
        nonce: expired.nonce,
        token: 'A'.repeat(64),
        requestHash: 'B'.repeat(32),
      },
      5000
    );
    assert.equal(expiredRes.status, 400);
    assert.equal(expiredRes.code, 'UNKNOWN_OR_EXPIRED_NONCE');

    const fresh = service.issueNonce(5000);
    const configuredRes = service.validateAndConsumeRequest(
      {
        platform: 'android',
        nonce: fresh.nonce,
        token: 'A'.repeat(64),
        requestHash: 'B'.repeat(32),
      },
      5100
    );
    assert.equal(configuredRes.ok, false);
    assert.equal(configuredRes.status, 503);
    assert.equal(configuredRes.code, 'ATTESTATION_VERIFIER_PENDING');
  });
});
