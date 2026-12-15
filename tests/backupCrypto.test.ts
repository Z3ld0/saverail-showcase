import { describe, expect, it, vi } from 'vitest'
import { BackupCryptoError, openBackup, sealBackup } from '../src/backupCrypto'

type Container = {
  app: string
  version: number
  kdf: string
  iterations: number
  salt: string
  cipher: string
  iv: string
  ciphertext: string
}

function parseContainer(fileText: string): Container {
  return JSON.parse(fileText) as Container
}

function withContainerChanges(fileText: string, changes: Partial<Container>): string {
  return JSON.stringify({ ...parseContainer(fileText), ...changes })
}

describe('offline encrypted backup container', () => {
  it('round-trips Unicode payloads without exposing their text in the container', async () => {
    const payload = 'Ahorro para 🌱東京 — café, niño, €'
    const fileText = await sealBackup(payload, 'clave-🔐-á')

    expect(fileText).not.toContain(payload)
    expect(await openBackup(fileText, 'clave-🔐-á')).toBe(payload)
  })

  it('uses fresh salt and IV values for each sealed backup', async () => {
    const first = parseContainer(await sealBackup('mismo contenido', 'contraseña'))
    const second = parseContainer(await sealBackup('mismo contenido', 'contraseña'))

    expect(first.salt).not.toBe(second.salt)
    expect(first.iv).not.toBe(second.iv)
    expect(first.ciphertext).not.toBe(second.ciphertext)
  })

  it('rejects another application and unsupported format versions with distinct codes', async () => {
    const fileText = await sealBackup('payload', 'contraseña')

    await expect(openBackup(withContainerChanges(fileText, { app: 'OtherApp' }), 'contraseña'))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'invalid' })
    await expect(openBackup(withContainerChanges(fileText, { version: 2 }), 'contraseña'))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'version' })
  })

  it('rejects modified parameters and unexpected container fields', async () => {
    const fileText = await sealBackup('payload', 'contraseña')
    const changedIv = parseContainer(fileText)
    changedIv.iv = (changedIv.iv[0] === 'A' ? 'B' : 'A') + changedIv.iv.slice(1)

    await expect(openBackup(withContainerChanges(fileText, { iterations: 1 }), 'contraseña'))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'invalid' })
    await expect(openBackup(JSON.stringify({ ...parseContainer(fileText), extra: 'value' }), 'contraseña'))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'invalid' })
    await expect(openBackup(JSON.stringify(changedIv), 'contraseña'))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'unlock' })
  })

  it('rejects malformed files as invalid and ciphertext changes as an unlock failure', async () => {
    const fileText = await sealBackup('payload', 'contraseña')
    const changed = parseContainer(fileText)
    changed.ciphertext = (changed.ciphertext[0] === 'A' ? 'B' : 'A') + changed.ciphertext.slice(1)

    await expect(openBackup(fileText.slice(0, -1), 'contraseña'))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'invalid' })
    await expect(openBackup(JSON.stringify(changed), 'contraseña'))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'unlock' })
  })

  it('reports a wrong password as an unlock failure', async () => {
    const fileText = await sealBackup('payload', 'correcta')

    await expect(openBackup(fileText, 'incorrecta'))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'unlock' })
  })

  it('rejects empty passwords and reports unavailable Web Crypto', async () => {
    await expect(sealBackup('payload', ''))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'password' })
    await expect(openBackup('{}', ''))
      .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'password' })

    vi.stubGlobal('crypto', undefined)
    try {
      await expect(sealBackup('payload', 'contraseña'))
        .rejects.toMatchObject({ name: 'BackupCryptoError', code: 'unavailable' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('exposes the typed error class for callers', async () => {
    try {
      await openBackup('not json', 'contraseña')
      throw new Error('Expected openBackup to reject invalid JSON.')
    } catch (error) {
      expect(error).toBeInstanceOf(BackupCryptoError)
      expect((error as BackupCryptoError).code).toBe('invalid')
    }
  })
})
