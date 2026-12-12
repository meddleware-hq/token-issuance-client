// Tests of the portable deployment result (FU-0186): it round-trips, every refusal is exercised, and the published schema names exactly the members the code writes.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEPLOYMENT_SCHEMA, DeploymentFormatError, deploymentToJson, parseDeploymentJson } from '../src/export.js'
import type { PublishResult } from '../src/types.js'

/** An id: 64 hex digits from one byte. */
const id = (b: string): string => `0x${b.repeat(32)}`
/** A transaction digest of the right shape. */
const DIGEST = 'F'.repeat(44)
/** A full result, every optional member present. */
const full: PublishResult = {
  network: 'testnet',
  packageId: id('ab'),
  coinType: `${id('ab')}::mytoken::MYTOKEN`,
  treasuryCapId: id('01'),
  metadataCapId: id('02'),
  initialCoinId: id('03'),
  currencyId: id('04'),
  currencyVersion: '12345678901234567890',
  currencyDigest: DIGEST,
  upgradeCapId: id('05'),
  digest: DIGEST,
  feeRecipient: id('06'),
  feeMist: '1000000000',
}
/** The export time. */
const at = new Date('2026-12-12T10:00:00.000Z')
/** Whether `fn` throws a format error whose message contains `part`. */
const refuses = (fn: () => unknown, part: string): void => {
  expect(fn).toThrow(DeploymentFormatError)
  expect(fn).toThrow(part)
}

describe('deployment result export', () => {
  // A full result and a minimal one both round-trip, and the members come in a fixed order.
  it('round-trips', () => {
    const text = deploymentToJson(full, at)
    expect(text.endsWith('}\n')).toBe(true)
    expect(Object.keys(JSON.parse(text))[0]).toBe('schema')
    expect(parseDeploymentJson(text)).toEqual({ schema: DEPLOYMENT_SCHEMA, exportedAt: at.toISOString(), ...full })
    const min: PublishResult = { network: 'mainnet', packageId: full.packageId, coinType: full.coinType, digest: DIGEST, feeRecipient: id('06'), feeMist: '0' }
    expect(parseDeploymentJson(deploymentToJson(min, at))).toEqual({ schema: DEPLOYMENT_SCHEMA, exportedAt: at.toISOString(), ...min })
  })

  // Members the format does not name never reach the file.
  it('writes only documented members', () => {
    expect(deploymentToJson({ ...full, secret: 'x' } as PublishResult, at)).not.toContain('secret')
  })

  // Every refusal.
  it('refuses a file that is not exactly this format', () => {
    const edit = (f: (d: Record<string, unknown>) => void): string => {
      const d = JSON.parse(deploymentToJson(full, at)) as Record<string, unknown>
      f(d)
      return JSON.stringify(d)
    }
    refuses(() => parseDeploymentJson('{'), 'not JSON')
    refuses(() => parseDeploymentJson('[]'), 'not a deployment result')
    refuses(() => parseDeploymentJson('x'.repeat(100_001)), 'larger')
    refuses(() => parseDeploymentJson(edit((d) => (d.schema = 'meddleware.token-deployment/2'))), DEPLOYMENT_SCHEMA)
    refuses(() => parseDeploymentJson(edit((d) => (d.network = 'devnet'))), 'network')
    refuses(() => parseDeploymentJson(edit((d) => (d.packageId = '0x12'))), 'packageId')
    refuses(() => parseDeploymentJson(edit((d) => (d.coinType = 'bad'))), 'coinType')
    refuses(() => parseDeploymentJson(edit((d) => (d.coinType = `${id('cd')}::mytoken::MYTOKEN`))), 'not defined in packageId')
    refuses(() => parseDeploymentJson(edit((d) => (d.treasuryCapId = 5))), 'treasuryCapId')
    refuses(() => parseDeploymentJson(edit((d) => (d.currencyVersion = '01'))), 'currencyVersion')
    refuses(() => parseDeploymentJson(edit((d) => (d.digest = 'not-a-digest'))), 'digest')
    refuses(() => parseDeploymentJson(edit((d) => (d.feeMist = 5))), 'feeMist')
    refuses(() => parseDeploymentJson(edit((d) => (d.feeMist = '-1'))), 'feeMist')
    refuses(() => parseDeploymentJson(edit((d) => (d.exportedAt = 'yesterday'))), 'exportedAt')
    refuses(() => parseDeploymentJson(edit((d) => delete d.feeRecipient)), 'feeRecipient')
  })

  // The published schema names exactly the members the code writes.
  it('is described by the published schema', () => {
    const schema = JSON.parse(readFileSync(new URL('../schemas/token-deployment.schema.json', import.meta.url), 'utf8')) as {
      required: string[]
      properties: Record<string, { const?: string }>
    }
    const doc = JSON.parse(deploymentToJson(full, at)) as Record<string, unknown>
    expect(schema.properties.schema?.const).toBe(DEPLOYMENT_SCHEMA)
    expect(Object.keys(doc).sort()).toEqual(Object.keys(schema.properties).sort())
    const min = JSON.parse(deploymentToJson({ ...full, treasuryCapId: undefined, metadataCapId: undefined, initialCoinId: undefined, currencyId: undefined, upgradeCapId: undefined, currencyVersion: undefined, currencyDigest: undefined }, at)) as Record<string, unknown>
    expect(Object.keys(min).sort()).toEqual([...schema.required].sort())
  })
})
