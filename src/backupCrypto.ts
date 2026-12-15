const APP_MARKER = 'SaveRail'
const FORMAT_VERSION = 1
const KDF_NAME = 'PBKDF2-SHA256'
const KDF_ITERATIONS = 600_000
const CIPHER_NAME = 'AES-GCM-256'
const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BITS = 128
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export type BackupCryptoErrorCode = 'invalid' | 'version' | 'unlock' | 'unavailable' | 'password'

export class BackupCryptoError extends Error {
  constructor(readonly code: BackupCryptoErrorCode, message: string) {
    super(message)
    this.name = 'BackupCryptoError'
  }
}

type BackupHeader = {
  app: typeof APP_MARKER
  version: typeof FORMAT_VERSION
  kdf: typeof KDF_NAME
  iterations: typeof KDF_ITERATIONS
  salt: string
  cipher: typeof CIPHER_NAME
  iv: string
}

type BackupContainer = BackupHeader & { ciphertext: string }
type WebCryptoBytes = Uint8Array<ArrayBuffer>

function fail(code: BackupCryptoErrorCode, message: string): never {
  throw new BackupCryptoError(code, message)
}

function validatePassword(password: string) {
  if (typeof password !== 'string' || password.length === 0) {
    fail('password', 'A non-empty backup password is required.')
  }
}

function webCrypto(): Crypto {
  const api = globalThis.crypto
  if (!api || !api.subtle || typeof api.getRandomValues !== 'function') {
    fail('unavailable', 'Web Crypto is unavailable in this environment.')
  }
  return api
}

function encodeBase64(bytes: Uint8Array<ArrayBufferLike>): string {
  let encoded = ''
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]!
    const hasSecond = index + 1 < bytes.length
    const hasThird = index + 2 < bytes.length
    const second = hasSecond ? bytes[index + 1]! : 0
    const third = hasThird ? bytes[index + 2]! : 0

    encoded += BASE64_ALPHABET[first >> 2]
    encoded += BASE64_ALPHABET[((first & 0x03) << 4) | (second >> 4)]
    encoded += hasSecond ? BASE64_ALPHABET[((second & 0x0f) << 2) | (third >> 6)] : '='
    encoded += hasThird ? BASE64_ALPHABET[third & 0x3f] : '='
  }
  return encoded
}

function decodeBase64(value: unknown): WebCryptoBytes {
  if (
    typeof value !== 'string' ||
    value.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) {
    fail('invalid', 'The backup contains invalid encoded data.')
  }

  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0
  const bytes = new Uint8Array((value.length / 4) * 3 - padding)
  let outputIndex = 0
  for (let index = 0; index < value.length; index += 4) {
    const first = BASE64_ALPHABET.indexOf(value[index]!)
    const second = BASE64_ALPHABET.indexOf(value[index + 1]!)
    const third = value[index + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(value[index + 2]!)
    const fourth = value[index + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(value[index + 3]!)
    bytes[outputIndex++] = (first << 2) | (second >> 4)
    if (value[index + 2] !== '=') bytes[outputIndex++] = ((second & 0x0f) << 4) | (third >> 2)
    if (value[index + 3] !== '=') bytes[outputIndex++] = ((third & 0x03) << 6) | fourth
  }

  if (encodeBase64(bytes) !== value) fail('invalid', 'The backup contains non-canonical encoded data.')
  return bytes
}

function createHeader(salt: string, iv: string): BackupHeader {
  return {
    app: APP_MARKER,
    version: FORMAT_VERSION,
    kdf: KDF_NAME,
    iterations: KDF_ITERATIONS,
    salt,
    cipher: CIPHER_NAME,
    iv,
  }
}

function associatedData(header: BackupHeader): WebCryptoBytes {
  return new TextEncoder().encode(JSON.stringify(header))
}

async function deriveKey(api: Crypto, password: string, salt: WebCryptoBytes): Promise<CryptoKey> {
  try {
    const material = await api.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveKey'],
    )
    return await api.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: KDF_ITERATIONS, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
  } catch {
    fail('unavailable', 'Web Crypto could not derive a backup key.')
  }
}

export async function sealBackup(payload: string, password: string): Promise<string> {
  validatePassword(password)
  if (typeof payload !== 'string') fail('invalid', 'Backup payload must be a string.')

  const api = webCrypto()
  try {
    const saltBytes = api.getRandomValues(new Uint8Array(SALT_BYTES))
    const ivBytes = api.getRandomValues(new Uint8Array(IV_BYTES))
    const salt = encodeBase64(saltBytes)
    const iv = encodeBase64(ivBytes)
    const header = createHeader(salt, iv)
    const key = await deriveKey(api, password, saltBytes)
    const encrypted = await api.subtle.encrypt(
      { name: 'AES-GCM', iv: ivBytes, additionalData: associatedData(header), tagLength: TAG_BITS },
      key,
      new TextEncoder().encode(payload),
    )
    const container: BackupContainer = { ...header, ciphertext: encodeBase64(new Uint8Array(encrypted)) }
    return JSON.stringify(container)
  } catch (error) {
    if (error instanceof BackupCryptoError) throw error
    fail('unavailable', 'Web Crypto could not seal the backup.')
  }
}

function parseContainer(fileText: string): {
  header: BackupHeader
  salt: WebCryptoBytes
  iv: WebCryptoBytes
  ciphertext: WebCryptoBytes
} {
  let parsed: unknown
  try {
    parsed = JSON.parse(fileText)
  } catch {
    fail('invalid', 'The backup is not valid JSON.')
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    fail('invalid', 'The backup container must be a JSON object.')
  }

  const record = parsed as Record<string, unknown>
  if (typeof record.version === 'number' && record.version !== FORMAT_VERSION) {
    fail('version', 'This backup version is not supported.')
  }

  const expectedFields = ['app', 'version', 'kdf', 'iterations', 'salt', 'cipher', 'iv', 'ciphertext']
  const fields = Object.keys(record)
  if (fields.length !== expectedFields.length || fields.some(field => !expectedFields.includes(field))) {
    fail('invalid', 'The backup has missing or unexpected fields.')
  }
  if (record.app !== APP_MARKER) fail('invalid', 'This file is not a SaveRail backup.')
  if (record.version !== FORMAT_VERSION) fail('invalid', 'The backup version field is invalid.')
  if (record.kdf !== KDF_NAME || record.iterations !== KDF_ITERATIONS || record.cipher !== CIPHER_NAME) {
    fail('invalid', 'The backup uses unsupported cryptographic parameters.')
  }
  if (typeof record.salt !== 'string' || typeof record.iv !== 'string' || typeof record.ciphertext !== 'string') {
    fail('invalid', 'The backup contains invalid cryptographic fields.')
  }

  const header = createHeader(record.salt, record.iv)
  const container: BackupContainer = { ...header, ciphertext: record.ciphertext }
  if (JSON.stringify(container) !== fileText) {
    fail('invalid', 'The backup must use the canonical SaveRail JSON format.')
  }

  const salt = decodeBase64(record.salt)
  const iv = decodeBase64(record.iv)
  const ciphertext = decodeBase64(record.ciphertext)
  if (salt.length !== SALT_BYTES || iv.length !== IV_BYTES || ciphertext.length < TAG_BITS / 8) {
    fail('invalid', 'The backup contains invalid cryptographic data lengths.')
  }
  return { header, salt, iv, ciphertext }
}

function isUnsupportedCryptoError(error: unknown): boolean {
  return !!error && typeof error === 'object' &&
    'name' in error && (error.name === 'NotSupportedError' || error.name === 'InvalidAccessError')
}

export async function openBackup(fileText: string, password: string): Promise<string> {
  validatePassword(password)
  if (typeof fileText !== 'string') fail('invalid', 'Backup file content must be a string.')
  const { header, salt, iv, ciphertext } = parseContainer(fileText)
  const api = webCrypto()
  const key = await deriveKey(api, password, salt)

  let cleartext: ArrayBuffer
  try {
    cleartext = await api.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: associatedData(header), tagLength: TAG_BITS },
      key,
      ciphertext,
    )
  } catch (error) {
    if (isUnsupportedCryptoError(error)) fail('unavailable', 'Web Crypto could not open the backup.')
    fail('unlock', 'The password is incorrect or the backup has been changed.')
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(cleartext)
  } catch {
    fail('invalid', 'The decrypted backup payload is not valid UTF-8.')
  }
}
