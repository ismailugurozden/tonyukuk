import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import {
  MobileAttestationService,
  decodeCborValue,
  evaluatePlayIntegrityPayload,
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

  it('rejects expired nonces and never fabricates verified responses on sync path', () => {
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

  it('decodes valid CBOR maps and rejects malformed or oversized containers', () => {
    // { "fmt": "apple-appattest" } -> a1 63 "fmt" 6f "apple-appattest"
    const key = Buffer.from('fmt', 'utf8');
    const val = Buffer.from('apple-appattest', 'utf8');
    const valid = Buffer.concat([
      Buffer.from([0xa1, 0x60 + key.length]),
      key,
      Buffer.from([0x60 + val.length]),
      val,
    ]);
    const decoded = decodeCborValue(valid);
    assert.deepEqual(decoded?.value, { fmt: 'apple-appattest' });

    // Oversized array header (length 200 > MAX_CBOR_CONTAINER_ITEMS)
    const oversized = Buffer.from([0x98, 200]);
    assert.equal(decodeCborValue(oversized), null);
  });

  it('evaluates Play Integrity verdicts strictly', () => {
    const basePayload = {
      requestDetails: { requestPackageName: 'com.tonyukuk.fedaileri', requestHash: 'hash-1234567890123456' },
      appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' },
      deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
      accountDetails: { appLicensingVerdict: 'UNLICENSED' },
    };

    assert.equal(
      evaluatePlayIntegrityPayload(basePayload, 'com.tonyukuk.fedaileri', 'hash-1234567890123456', false).ok,
      true
    );
    assert.equal(
      evaluatePlayIntegrityPayload(basePayload, 'com.tonyukuk.fedaileri', 'hash-1234567890123456', true).code,
      'PLAY_LICENSE_REQUIRED'
    );
    assert.equal(
      evaluatePlayIntegrityPayload(basePayload, 'com.other.app', 'hash-1234567890123456', false).code,
      'PLAY_PACKAGE_MISMATCH'
    );
    assert.equal(
      evaluatePlayIntegrityPayload(basePayload, 'com.tonyukuk.fedaileri', 'wrong-hash-123456789', false).code,
      'PLAY_NONCE_MISMATCH'
    );
  });

  it('signs and verifies HMAC attestation proof tokens and rejects tampering', () => {
    const service = new MobileAttestationService({
      androidConfigured: false,
      iosConfigured: false,
      nonceTtlMs: 60_000,
      maxOutstandingNonces: 10,
      signingSecret: 'test-signing-secret-value-123456',
    });

    const proof = service.signAttestationProof('android', 'a'.repeat(48), 1_000);
    const verified = service.verifyAttestationProofToken(proof.token, 2_000);
    assert.equal(verified.valid, true);
    assert.equal(verified.platform, 'android');

    const tampered = `${proof.token.slice(0, -1)}X`;
    assert.equal(service.verifyAttestationProofToken(tampered, 2_000).valid, false);
    assert.equal(service.verifyAttestationProofToken(proof.token, proof.expiresAtMs + 1).valid, false);
  });

  it('executes async Google Play Integrity RS256 OAuth + decodeIntegrityToken flow cleanly', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const saJson = JSON.stringify({
      client_email: 'integrity@test.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      token_uri: 'https://oauth2.googleapis.com/token',
    });

    const mockFetch = (async (url: string | URL | Request) => {
      const target = String(url);
      if (target === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'tok-mock', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          tokenPayloadExternal: {
            requestDetails: {
              requestPackageName: 'com.tonyukuk.fedaileri',
              requestHash: 'req-hash-0123456789abcdef',
            },
            appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' },
            deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_STRONG_INTEGRITY'] },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const service = new MobileAttestationService(
      {
        androidConfigured: true,
        iosConfigured: false,
        nonceTtlMs: 60_000,
        maxOutstandingNonces: 100,
        playIntegrityServiceAccountJson: saJson,
        playIntegrityPackageName: 'com.tonyukuk.fedaileri',
        signingSecret: 'unit-test-hmac-secret',
      },
      { fetchFn: mockFetch }
    );

    const { nonce } = service.issueNonce(10_000);
    const res = await service.verifyRequest(
      {
        platform: 'android',
        nonce,
        token: 'J'.repeat(64),
        requestHash: 'req-hash-0123456789abcdef',
      },
      10_100
    );
    assert.equal(res.ok, true);
    assert.equal(res.verified, true);
    assert.equal(res.status, 200);
    assert.ok(res.attestationToken);
    assert.equal(service.verifyAttestationProofToken(res.attestationToken!, 10_200).valid, true);
  });

  it('fails closed for iOS App Attest when Apple Root CA PEM is missing', async () => {
    const service = new MobileAttestationService({
      androidConfigured: false,
      iosConfigured: true,
      nonceTtlMs: 60_000,
      maxOutstandingNonces: 100,
      appleKeyId: 'K'.repeat(24),
      appleTeamId: 'TEAM123456',
      appleBundleId: 'com.tonyukuk.fedaileri',
    });

    const { nonce } = service.issueNonce(1_000);
    const res = await service.verifyRequest(
      {
        platform: 'ios',
        nonce,
        attestationObject: 'C'.repeat(64),
        keyId: 'K'.repeat(24),
      },
      1_100
    );
    assert.equal(res.ok, false);
    assert.equal(res.status, 503);
    assert.equal(res.code, 'APPLE_ROOT_CA_MISSING');
  });
});
