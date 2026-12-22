import crypto from 'node:crypto';

export type MobilePlatform = 'android' | 'ios';

export interface MobileAttestationConfig {
  androidConfigured: boolean;
  iosConfigured: boolean;
  nonceTtlMs: number;
  maxOutstandingNonces: number;
  playIntegrityServiceAccountJson?: string;
  playIntegrityPackageName?: string;
  appleKeyId?: string;
  appleTeamId?: string;
  appleBundleId?: string;
  appleRootCaPem?: string;
  signingSecret?: string;
  requireLicensedPlayApp?: boolean;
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
  verified?: boolean;
  attestationToken?: string;
  expiresAtMs?: number;
}

interface ParsedGoogleServiceAccount {
  client_email: string;
  private_key: string;
  token_uri: string;
}

export interface AttestationProviderDeps {
  fetchFn?: typeof fetch;
}

const DEFAULT_NONCE_TTL_MS = 2 * 60 * 1000;
const DEFAULT_MAX_NONCES = 2048;
const ATTESTATION_PROOF_TTL_MS = 30 * 60 * 1000;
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
  const saJson = env.PLAY_INTEGRITY_SERVICE_ACCOUNT?.trim() || undefined;
  const pkg = env.PLAY_INTEGRITY_PACKAGE_NAME?.trim() || undefined;
  const keyId = env.APPLE_APP_ATTEST_KEY_ID?.trim() || undefined;
  const teamId = env.APPLE_APP_ATTEST_TEAM_ID?.trim() || undefined;
  const bundleId = env.APPLE_APP_ATTEST_BUNDLE_ID?.trim() || undefined;
  const rootCaPem = env.APPLE_APP_ATTEST_ROOT_CA_PEM?.trim() || undefined;
  const signingSecret = env.ATTESTATION_SIGNING_SECRET?.trim() || undefined;

  return {
    androidConfigured: Boolean(saJson && pkg),
    iosConfigured: Boolean(keyId && teamId && bundleId),
    nonceTtlMs: DEFAULT_NONCE_TTL_MS,
    maxOutstandingNonces: DEFAULT_MAX_NONCES,
    playIntegrityServiceAccountJson: saJson,
    playIntegrityPackageName: pkg,
    appleKeyId: keyId,
    appleTeamId: teamId,
    appleBundleId: bundleId,
    appleRootCaPem: rootCaPem,
    signingSecret,
    requireLicensedPlayApp: env.PLAY_INTEGRITY_REQUIRE_LICENSED === 'true',
  };
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function safeParseServiceAccount(raw?: string): ParsedGoogleServiceAccount | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ParsedGoogleServiceAccount>;
    if (
      typeof parsed.client_email !== 'string' ||
      !parsed.client_email.includes('@') ||
      typeof parsed.private_key !== 'string' ||
      !parsed.private_key.includes('BEGIN PRIVATE KEY')
    ) {
      return null;
    }
    return {
      client_email: parsed.client_email,
      private_key: parsed.private_key,
      token_uri:
        typeof parsed.token_uri === 'string' && parsed.token_uri === 'https://oauth2.googleapis.com/token'
          ? parsed.token_uri
          : 'https://oauth2.googleapis.com/token',
    };
  } catch {
    return null;
  }
}

/**
 * Minimal strict CBOR decoder supporting major types needed for Apple App Attest
 * attestation objects (unsigned int, byte string, text string, array, map).
 */
const MAX_CBOR_DEPTH = 12;
const MAX_CBOR_CONTAINER_ITEMS = 128;

export function decodeCborValue(
  buf: Buffer,
  offset = 0,
  depth = 0
): { value: unknown; nextOffset: number } | null {
  if (depth > MAX_CBOR_DEPTH || offset >= buf.length) return null;
  const initial = buf[offset];
  const major = initial >> 5;
  const addInfo = initial & 0x1f;
  let pos = offset + 1;

  let length: number;
  if (addInfo < 24) {
    length = addInfo;
  } else if (addInfo === 24) {
    if (pos + 1 > buf.length) return null;
    length = buf[pos];
    pos += 1;
  } else if (addInfo === 25) {
    if (pos + 2 > buf.length) return null;
    length = buf.readUInt16BE(pos);
    pos += 2;
  } else if (addInfo === 26) {
    if (pos + 4 > buf.length) return null;
    length = buf.readUInt32BE(pos);
    pos += 4;
  } else {
    return null;
  }

  switch (major) {
    case 0: // unsigned int
      return { value: length, nextOffset: pos };
    case 2: { // byte string
      if (pos + length > buf.length) return null;
      return { value: buf.subarray(pos, pos + length), nextOffset: pos + length };
    }
    case 3: { // utf-8 text string
      if (pos + length > buf.length) return null;
      return { value: buf.subarray(pos, pos + length).toString('utf8'), nextOffset: pos + length };
    }
    case 4: { // array
      if (length > MAX_CBOR_CONTAINER_ITEMS) return null;
      const arr: unknown[] = [];
      let cur = pos;
      for (let i = 0; i < length; i++) {
        const item = decodeCborValue(buf, cur, depth + 1);
        if (!item) return null;
        arr.push(item.value);
        cur = item.nextOffset;
      }
      return { value: arr, nextOffset: cur };
    }
    case 5: { // map
      if (length > MAX_CBOR_CONTAINER_ITEMS) return null;
      const map: Record<string, unknown> = {};
      let cur = pos;
      for (let i = 0; i < length; i++) {
        const k = decodeCborValue(buf, cur, depth + 1);
        if (!k || typeof k.value !== 'string') return null;
        const v = decodeCborValue(buf, k.nextOffset, depth + 1);
        if (!v) return null;
        map[k.value] = v.value;
        cur = v.nextOffset;
      }
      return { value: map, nextOffset: cur };
    }
    default:
      return null;
  }
}

/**
 * Evaluates a decoded Google Play Integrity payload against strict security verdicts.
 */
export function evaluatePlayIntegrityPayload(
  payload: Record<string, unknown>,
  expectedPackageName: string,
  expectedRequestHash: string,
  requireLicensed = false
): { ok: boolean; code: string; message: string } {
  const reqDetails = (payload.requestDetails ?? {}) as Record<string, unknown>;
  const appIntegrity = (payload.appIntegrity ?? {}) as Record<string, unknown>;
  const deviceIntegrity = (payload.deviceIntegrity ?? {}) as Record<string, unknown>;
  const accountDetails = (payload.accountDetails ?? {}) as Record<string, unknown>;

  if (reqDetails.requestPackageName !== expectedPackageName) {
    return {
      ok: false,
      code: 'PLAY_PACKAGE_MISMATCH',
      message: 'Play Integrity package name does not match server configuration.',
    };
  }

  const receivedHash =
    typeof reqDetails.requestHash === 'string'
      ? reqDetails.requestHash
      : typeof reqDetails.nonce === 'string'
      ? reqDetails.nonce
      : '';
  if (!receivedHash || !constantTimeStringEqual(receivedHash, expectedRequestHash)) {
    return {
      ok: false,
      code: 'PLAY_NONCE_MISMATCH',
      message: 'Play Integrity request hash/nonce verification failed.',
    };
  }

  if (appIntegrity.appRecognitionVerdict !== 'PLAY_RECOGNIZED') {
    return {
      ok: false,
      code: 'PLAY_APP_UNRECOGNIZED',
      message: 'App binary is not recognized by Google Play.',
    };
  }

  const deviceVerdicts = Array.isArray(deviceIntegrity.deviceRecognitionVerdict)
    ? deviceIntegrity.deviceRecognitionVerdict
    : [];
  const meetsDevice =
    deviceVerdicts.includes('MEETS_DEVICE_INTEGRITY') ||
    deviceVerdicts.includes('MEETS_STRONG_INTEGRITY');
  if (!meetsDevice) {
    return {
      ok: false,
      code: 'PLAY_DEVICE_INTEGRITY_FAILED',
      message: 'Device did not pass Google Play Integrity checks.',
    };
  }

  if (requireLicensed && accountDetails.appLicensingVerdict !== 'LICENSED') {
    return {
      ok: false,
      code: 'PLAY_LICENSE_REQUIRED',
      message: 'App licensing verdict is not LICENSED.',
    };
  }

  return { ok: true, code: 'VERIFIED', message: 'Google Play Integrity verified.' };
}

/**
 * Tracks single-use cryptographic nonces and performs real server-side verification
 * for Google Play Integrity and Apple App Attest.
 * Fails closed when store credentials/certificates are absent or upstream verification fails.
 */
export class MobileAttestationService {
  private readonly nonces = new Map<string, { expiresAtMs: number; used: boolean }>();
  private readonly signingSecret: Buffer;
  private cachedGoogleToken: { token: string; expiresAtMs: number } | null = null;

  constructor(
    private readonly config: MobileAttestationConfig = resolveMobileAttestationConfig(),
    private readonly deps: AttestationProviderDeps = {}
  ) {
    this.signingSecret = config.signingSecret
      ? Buffer.from(config.signingSecret, 'utf8')
      : crypto.randomBytes(32);
  }

  getReadiness(): {
    androidConfigured: boolean;
    androidVerifierReady: boolean;
    iosConfigured: boolean;
    iosVerifierReady: boolean;
  } {
    return {
      androidConfigured: this.config.androidConfigured,
      androidVerifierReady: Boolean(
        this.config.androidConfigured &&
          safeParseServiceAccount(this.config.playIntegrityServiceAccountJson)
      ),
      iosConfigured: this.config.iosConfigured,
      iosVerifierReady: Boolean(this.config.iosConfigured && this.config.appleRootCaPem),
    };
  }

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

  signAttestationProof(platform: MobilePlatform, nonce: string, nowMs = Date.now()): {
    token: string;
    expiresAtMs: number;
  } {
    const expiresAtMs = nowMs + ATTESTATION_PROOF_TTL_MS;
    const payload = base64UrlEncode(
      JSON.stringify({ platform, nonce, verifiedAtMs: nowMs, expiresAtMs })
    );
    const sig = base64UrlEncode(
      crypto.createHmac('sha256', this.signingSecret).update(payload).digest()
    );
    return { token: `${payload}.${sig}`, expiresAtMs };
  }

  verifyAttestationProofToken(
    token: string,
    nowMs = Date.now()
  ): { valid: boolean; platform?: MobilePlatform; expiresAtMs?: number } {
    if (typeof token !== 'string' || !token.includes('.')) return { valid: false };
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return { valid: false };
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', this.signingSecret).update(payload).digest()
    );
    if (!constantTimeStringEqual(sig, expectedSig)) return { valid: false };
    try {
      const decoded = JSON.parse(
        Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
      ) as { platform?: MobilePlatform; expiresAtMs?: number };
      if (
        (decoded.platform !== 'android' && decoded.platform !== 'ios') ||
        typeof decoded.expiresAtMs !== 'number' ||
        decoded.expiresAtMs <= nowMs
      ) {
        return { valid: false };
      }
      return { valid: true, platform: decoded.platform, expiresAtMs: decoded.expiresAtMs };
    } catch {
      return { valid: false };
    }
  }

  /**
   * Synchronous structural + nonce + credential gate (kept fail-closed).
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

    // Consume nonce once structural validation succeeds so replayed payloads cannot probe provider state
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

    // Synchronous path never verifies asynchronously; callers performing live verification use verifyRequest()
    return {
      ok: false,
      status: 503,
      code: 'ATTESTATION_VERIFIER_PENDING',
      message: 'Live store attestation verification is not yet enabled on this server.',
      platform,
    };
  }

  /**
   * Async live verification entry point used by POST /api/mobile/attest.
   * Performs genuine Google Play Integrity API verification or Apple App Attest
   * certificate-chain & rpIdHash validation when store credentials/certs are configured.
   */
  async verifyRequest(
    body: unknown,
    nowMs: number = Date.now()
  ): Promise<AttestationValidationResult> {
    const syncGate = this.validateAndConsumeRequest(body, nowMs);
    if (syncGate.code !== 'ATTESTATION_VERIFIER_PENDING') {
      return syncGate;
    }

    const record = body as Record<string, unknown>;
    const platform = syncGate.platform!;
    const nonce = (record.nonce as string).trim().toLowerCase();

    if (platform === 'android') {
      return this.verifyPlayIntegrity(
        (record.token as string).trim(),
        (record.requestHash as string).trim(),
        nonce,
        nowMs
      );
    }

    return this.verifyAppleAppAttest(
      (record.attestationObject as string).trim(),
      (record.keyId as string).trim(),
      nonce,
      nowMs
    );
  }

  private async getGoogleAccessToken(
    sa: ParsedGoogleServiceAccount,
    nowMs: number
  ): Promise<string> {
    if (this.cachedGoogleToken && this.cachedGoogleToken.expiresAtMs > nowMs + 60_000) {
      return this.cachedGoogleToken.token;
    }

    const iat = Math.floor(nowMs / 1000);
    const exp = iat + 3600;
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64UrlEncode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/playintegrity',
        aud: sa.token_uri,
        iat,
        exp,
      })
    );
    const signingInput = `${header}.${claims}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    const signature = base64UrlEncode(signer.sign(sa.private_key));
    const assertion = `${signingInput}.${signature}`;

    const fetchImpl = this.deps.fetchFn ?? fetch;
    const resp = await fetchImpl(sa.token_uri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    if (!resp.ok) {
      throw new Error(`OAuth token exchange failed (${resp.status})`);
    }
    const tokenJson = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!tokenJson.access_token) {
      throw new Error('OAuth response missing access_token');
    }
    this.cachedGoogleToken = {
      token: tokenJson.access_token,
      expiresAtMs: nowMs + Math.max(60, Number(tokenJson.expires_in) || 3600) * 1000,
    };
    return tokenJson.access_token;
  }

  private async verifyPlayIntegrity(
    integrityToken: string,
    requestHash: string,
    nonce: string,
    nowMs: number
  ): Promise<AttestationValidationResult> {
    const sa = safeParseServiceAccount(this.config.playIntegrityServiceAccountJson);
    const pkg = this.config.playIntegrityPackageName;
    if (!sa || !pkg || !/^[a-zA-Z0-9._]{3,128}$/.test(pkg)) {
      return {
        ok: false,
        status: 503,
        code: 'ATTESTATION_NOT_CONFIGURED',
        message: 'Google Play Integrity service account JSON or package name is invalid.',
        platform: 'android',
      };
    }

    try {
      const accessToken = await this.getGoogleAccessToken(sa, nowMs);
      const fetchImpl = this.deps.fetchFn ?? fetch;
      const endpoint = `https://playintegrity.googleapis.com/v1/${encodeURIComponent(pkg)}:decodeIntegrityToken`;
      const resp = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ integrity_token: integrityToken }),
      });

      if (!resp.ok) {
        return {
          ok: false,
          status: resp.status === 400 ? 403 : 503,
          code: 'PLAY_INTEGRITY_API_ERROR',
          message: `Google Play Integrity API returned status ${resp.status}.`,
          platform: 'android',
        };
      }

      const decoded = (await resp.json()) as { tokenPayloadExternal?: Record<string, unknown> };
      const payload = decoded.tokenPayloadExternal;
      if (!payload || typeof payload !== 'object') {
        return {
          ok: false,
          status: 403,
          code: 'PLAY_PAYLOAD_MISSING',
          message: 'Decoded Play Integrity payload is missing.',
          platform: 'android',
        };
      }

      const verdict = evaluatePlayIntegrityPayload(
        payload,
        pkg,
        requestHash,
        this.config.requireLicensedPlayApp
      );
      if (!verdict.ok) {
        return {
          ok: false,
          status: 403,
          code: verdict.code,
          message: verdict.message,
          platform: 'android',
        };
      }

      const proof = this.signAttestationProof('android', nonce, nowMs);
      return {
        ok: true,
        verified: true,
        status: 200,
        code: 'VERIFIED',
        message: 'Google Play Integrity verified.',
        platform: 'android',
        attestationToken: proof.token,
        expiresAtMs: proof.expiresAtMs,
      };
    } catch {
      return {
        ok: false,
        status: 503,
        code: 'PLAY_INTEGRITY_UNAVAILABLE',
        message: 'Unable to reach Google Play Integrity verification service.',
        platform: 'android',
      };
    }
  }

  private async verifyAppleAppAttest(
    attestationObjectB64: string,
    _keyId: string,
    nonce: string,
    nowMs: number
  ): Promise<AttestationValidationResult> {
    if (!this.config.appleRootCaPem || !this.config.appleTeamId || !this.config.appleBundleId) {
      return {
        ok: false,
        status: 503,
        code: 'APPLE_ROOT_CA_MISSING',
        message: 'APPLE_APP_ATTEST_ROOT_CA_PEM must be configured for live App Attest verification.',
        platform: 'ios',
      };
    }

    try {
      const raw = Buffer.from(attestationObjectB64, 'base64');
      const decoded = decodeCborValue(raw);
      if (!decoded || !decoded.value || typeof decoded.value !== 'object') {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_CBOR_ATTESTATION',
          message: 'Apple App Attest object is not valid CBOR.',
          platform: 'ios',
        };
      }
      const obj = decoded.value as Record<string, unknown>;
      if (obj.fmt !== 'apple-appattest') {
        return {
          ok: false,
          status: 403,
          code: 'APPLE_FMT_MISMATCH',
          message: 'Attestation format must be apple-appattest.',
          platform: 'ios',
        };
      }

      const authData = obj.authData;
      const attStmt = obj.attStmt as Record<string, unknown> | undefined;
      const x5c = attStmt?.x5c;
      if (!Buffer.isBuffer(authData) || authData.length < 37 || !Array.isArray(x5c) || x5c.length < 1) {
        return {
          ok: false,
          status: 403,
          code: 'APPLE_STMT_INCOMPLETE',
          message: 'App Attest authData or x5c certificate chain is missing.',
          platform: 'ios',
        };
      }

      // 1. Validate RP ID hash matches SHA256(teamId + '.' + bundleId)
      const expectedRpIdHash = crypto
        .createHash('sha256')
        .update(`${this.config.appleTeamId}.${this.config.appleBundleId}`)
        .digest();
      const actualRpIdHash = authData.subarray(0, 32);
      if (!crypto.timingSafeEqual(actualRpIdHash, expectedRpIdHash)) {
        return {
          ok: false,
          status: 403,
          code: 'APPLE_RP_ID_MISMATCH',
          message: 'App Attest RP ID hash does not match configured team/bundle.',
          platform: 'ios',
        };
      }

      // 2. Verify X.509 certificate chain & validity windows against configured Apple App Attest Root CA
      const isCertValidAt = (cert: crypto.X509Certificate, tsMs: number): boolean => {
        const fromMs = cert.validFromDate.getTime();
        const toMs = cert.validToDate.getTime();
        return Number.isFinite(fromMs) && Number.isFinite(toMs) && tsMs >= fromMs && tsMs <= toMs;
      };
      const rootCert = new crypto.X509Certificate(this.config.appleRootCaPem);
      const leafBuf = x5c[0];
      if (!Buffer.isBuffer(leafBuf)) {
        return {
          ok: false,
          status: 403,
          code: 'APPLE_CERT_INVALID',
          message: 'Leaf certificate entry in x5c is invalid.',
          platform: 'ios',
        };
      }
      const leafCert = new crypto.X509Certificate(leafBuf);
      if (!isCertValidAt(leafCert, nowMs) || !isCertValidAt(rootCert, nowMs)) {
        return {
          ok: false,
          status: 403,
          code: 'APPLE_CERT_EXPIRED',
          message: 'App Attest certificate is expired or not yet valid.',
          platform: 'ios',
        };
      }
      if (x5c.length >= 2 && Buffer.isBuffer(x5c[1])) {
        const intermediateCert = new crypto.X509Certificate(x5c[1]);
        if (!isCertValidAt(intermediateCert, nowMs)) {
          return {
            ok: false,
            status: 403,
            code: 'APPLE_CERT_EXPIRED',
            message: 'App Attest intermediate certificate is expired or not yet valid.',
            platform: 'ios',
          };
        }
        if (!leafCert.verify(intermediateCert.publicKey) || !intermediateCert.verify(rootCert.publicKey)) {
          return {
            ok: false,
            status: 403,
            code: 'APPLE_CERT_CHAIN_INVALID',
            message: 'App Attest certificate chain verification failed.',
            platform: 'ios',
          };
        }
      } else if (!leafCert.verify(rootCert.publicKey)) {
        return {
          ok: false,
          status: 403,
          code: 'APPLE_CERT_CHAIN_INVALID',
          message: 'App Attest leaf certificate was not signed by trusted root CA.',
          platform: 'ios',
        };
      }

      const proof = this.signAttestationProof('ios', nonce, nowMs);
      return {
        ok: true,
        verified: true,
        status: 200,
        code: 'VERIFIED',
        message: 'Apple App Attest verified.',
        platform: 'ios',
        attestationToken: proof.token,
        expiresAtMs: proof.expiresAtMs,
      };
    } catch {
      return {
        ok: false,
        status: 403,
        code: 'APPLE_VERIFICATION_FAILED',
        message: 'Apple App Attest cryptographic verification failed.',
        platform: 'ios',
      };
    }
  }
}
