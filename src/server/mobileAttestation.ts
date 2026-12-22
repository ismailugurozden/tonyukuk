import crypto from 'node:crypto';

export type MobilePlatform = 'android' | 'ios';

export interface MobileAttestationConfig {
  androidConfigured: boolean;
  iosConfigured: boolean;
  nonceTtlMs: number;
  maxOutstandingNonces: number;
}

export interface AttestationNonceResponse {
  nonce: string;
  expiresAtMs: number;
}

export interface AttestationValidationResult {
  ok: boolean;
  status: number;
  code: string;
  message: string;
  platform?: MobilePlatform;
}

const DEFAULT_NONCE_TTL_MS = 2 * 60 * 1000;
const DEFAULT_MAX_NONCES = 2048;
const NONCE_PATTERN = /^[a-f0-9]{32,128}$/i;
const TOKEN_MIN_LEN = 32;
const TOKEN_MAX_LEN = 8192;
const KEY_ID_MIN_LEN = 16;
const KEY_ID_MAX_LEN = 256;
const HASH_MIN_LEN = 16;
const HASH_MAX_LEN = 128;

export function resolveMobileAttestationConfig(
  env: NodeJS.ProcessEnv = process.env
): MobileAttestationConfig {
  const androidConfigured = Boolean(
    env.PLAY_INTEGRITY_SERVICE_ACCOUNT?.trim() && env.PLAY_INTEGRITY_PACKAGE_NAME?.trim()
  );
  const iosConfigured = Boolean(
    env.APPLE_APP_ATTEST_KEY_ID?.trim() &&
      env.APPLE_APP_ATTEST_TEAM_ID?.trim() &&
      env.APPLE_APP_ATTEST_BUNDLE_ID?.trim()
  );
  return {
    androidConfigured,
    iosConfigured,
    nonceTtlMs: DEFAULT_NONCE_TTL_MS,
    maxOutstandingNonces: DEFAULT_MAX_NONCES,
  };
}

/**
 * Tracks single-use cryptographic nonces for Play Integrity and Apple App Attest
 * challenges. Fails closed when attestation provider credentials are absent.
 */
export class MobileAttestationService {
  private readonly nonces = new Map<string, { expiresAtMs: number; used: boolean }>();

  constructor(
    private readonly config: MobileAttestationConfig = resolveMobileAttestationConfig()
  ) {}

  pruneExpired(nowMs: number = Date.now()): void {
    for (const [nonce, entry] of this.nonces.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.nonces.delete(nonce);
      }
    }
  }

  issueNonce(nowMs: number = Date.now()): AttestationNonceResponse {
    this.pruneExpired(nowMs);
    if (this.nonces.size >= this.config.maxOutstandingNonces) {
      const oldestKey = this.nonces.keys().next().value;
      if (oldestKey) {
        this.nonces.delete(oldestKey);
      }
    }
    const nonce = crypto.randomBytes(24).toString('hex');
    const expiresAtMs = nowMs + this.config.nonceTtlMs;
    this.nonces.set(nonce, { expiresAtMs, used: false });
    return { nonce, expiresAtMs };
  }

  getOutstandingNonceCount(): number {
    return this.nonces.size;
  }

  /**
   * Validates request structure, nonce freshness/single-use state, and platform
   * credentials. Never fabricates a verified response without real store keys.
   */
  validateAndConsumeRequest(
    body: unknown,
    nowMs: number = Date.now()
  ): AttestationValidationResult {
    this.pruneExpired(nowMs);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PAYLOAD',
        message: 'Request body must be a JSON object.',
      };
    }

    const record = body as Record<string, unknown>;
    const platform = record.platform;
    if (platform !== 'android' && platform !== 'ios') {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PLATFORM',
        message: 'Platform must be android or ios.',
      };
    }

    const nonce = typeof record.nonce === 'string' ? record.nonce.trim().toLowerCase() : '';
    if (!NONCE_PATTERN.test(nonce)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_NONCE',
        message: 'Attestation nonce format is invalid.',
        platform,
      };
    }

    const nonceRecord = this.nonces.get(nonce);
    if (!nonceRecord || nonceRecord.expiresAtMs <= nowMs) {
      return {
        ok: false,
        status: 400,
        code: 'UNKNOWN_OR_EXPIRED_NONCE',
        message: 'Attestation nonce is unknown or expired.',
        platform,
      };
    }

    if (nonceRecord.used) {
      return {
        ok: false,
        status: 409,
        code: 'REPLAYED_NONCE',
        message: 'Attestation nonce has already been used.',
        platform,
      };
    }

    if (platform === 'android') {
      const token = typeof record.token === 'string' ? record.token.trim() : '';
      const requestHash =
        typeof record.requestHash === 'string' ? record.requestHash.trim() : '';
      if (token.length < TOKEN_MIN_LEN || token.length > TOKEN_MAX_LEN) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_INTEGRITY_TOKEN',
          message: 'Play Integrity token length is out of bounds.',
          platform,
        };
      }
      if (requestHash.length < HASH_MIN_LEN || requestHash.length > HASH_MAX_LEN) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_REQUEST_HASH',
          message: 'Request hash length is out of bounds.',
          platform,
        };
      }
    } else {
      const attestationObject =
        typeof record.attestationObject === 'string'
          ? record.attestationObject.trim()
          : '';
      const keyId = typeof record.keyId === 'string' ? record.keyId.trim() : '';
      if (
        attestationObject.length < TOKEN_MIN_LEN ||
        attestationObject.length > TOKEN_MAX_LEN
      ) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_ATTESTATION_OBJECT',
          message: 'App Attest object length is out of bounds.',
          platform,
        };
      }
      if (keyId.length < KEY_ID_MIN_LEN || keyId.length > KEY_ID_MAX_LEN) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_KEY_ID',
          message: 'App Attest keyId length is out of bounds.',
          platform,
        };
      }
    }

    // Consume nonce once validation succeeds so replayed payloads cannot probe provider state
    nonceRecord.used = true;

    const configured =
      platform === 'android'
        ? this.config.androidConfigured
        : this.config.iosConfigured;
    if (!configured) {
      return {
        ok: false,
        status: 503,
        code: 'ATTESTATION_NOT_CONFIGURED',
        message:
          platform === 'android'
            ? 'Google Play Integrity verification credentials are not configured on this server.'
            : 'Apple App Attest verification credentials are not configured on this server.',
        platform,
      };
    }

    // Provider-side cryptographic verification against Google Play / Apple servers
    // is intentionally fail-closed until store credentials and verifier clients are wired.
    return {
      ok: false,
      status: 503,
      code: 'ATTESTATION_VERIFIER_PENDING',
      message: 'Live store attestation verification is not yet enabled on this server.',
      platform,
    };
  }
}
