// The portable form of a token deployment's result (FU-0186, ADR-0013 commitment 2): a versioned JSON document holding what a person needs to
// find, mint, rename or audit the coin they published, so another tool can read it without this one. The source package already has its own
// download; this is the on-chain half. Pure functions over plain data: no network, no storage, no clock (the caller passes the export time).
// Everything on it is public chain data. Everything read back is untrusted and is checked field by field, a bad field refusing the whole file.

import type { PublishResult, TokenNetwork } from './types.js'

/** The `schema` member of the JSON document; the number is the format's version and changes only with a breaking change. */
export const DEPLOYMENT_SCHEMA = 'meddleware.token-deployment/1'

/** The networks a deployment can be on. */
const NETWORKS: readonly TokenNetwork[] = ['testnet', 'mainnet', 'localnet']

/** The optional object-id members, in the order they are written. */
const OPTIONAL_IDS = ['treasuryCapId', 'metadataCapId', 'initialCoinId', 'currencyId', 'upgradeCapId'] as const

/** The JSON document of an exported deployment result: the {@link PublishResult} plus when it was exported. */
export type DeploymentDocument = PublishResult & {
  /** Always {@link DEPLOYMENT_SCHEMA}. */
  schema: typeof DEPLOYMENT_SCHEMA
  /** When the file was made, RFC 3339 in UTC. */
  exportedAt: string
}

/** A file that is not a deployment result of this format; the message names the rule it broke and never repeats the file's content. */
export class DeploymentFormatError extends Error {
  /** @param message What was wrong, in words a person can act on. */
  constructor(message: string) {
    super(message)
    this.name = 'DeploymentFormatError'
  }
}

/** A Sui object or package id: `0x` and 64 lower-case hex digits. */
const OBJECT_ID = /^0x[0-9a-f]{64}$/
/** A transaction digest: base58, 32 bytes (43 or 44 characters). */
const DIGEST = /^[1-9A-HJ-NP-Za-km-z]{43,44}$/
/** A coin type: a package id, a module and a struct name. */
const COIN_TYPE = /^0x[0-9a-f]{64}::[a-z][a-z0-9_]{0,63}::[A-Z][A-Za-z0-9_]{0,63}$/
/** RFC 3339 in UTC with a `Z`. */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$/
/** A decimal amount in MIST, or an object version, as a string (a `u64` does not fit a JSON number). */
const DECIMAL = /^(0|[1-9]\d{0,19})$/

/** The JSON text of a deployment result: two-space indent, members in a fixed order, one trailing newline. */
export function deploymentToJson(result: PublishResult, exportedAt: Date): string {
  const doc: Record<string, unknown> = {
    schema: DEPLOYMENT_SCHEMA,
    exportedAt: exportedAt.toISOString(),
    network: result.network,
    packageId: result.packageId,
    coinType: result.coinType,
  }
  // Only members that are present are written, and only the documented ones, so nothing else can leak into a file a person shares.
  for (const k of OPTIONAL_IDS) if (result[k] !== undefined) doc[k] = result[k]
  if (result.currencyVersion !== undefined) doc.currencyVersion = result.currencyVersion
  if (result.currencyDigest !== undefined) doc.currencyDigest = result.currencyDigest
  doc.digest = result.digest
  doc.feeRecipient = result.feeRecipient
  doc.feeMist = result.feeMist
  return `${JSON.stringify(doc, null, 2)}\n`
}

/** One member that must be a string matching `re`. */
function text(o: Record<string, unknown>, key: string, re: RegExp, what: string): string {
  const v = o[key]
  if (typeof v !== 'string' || !re.test(v)) throw new DeploymentFormatError(`${key} is not ${what}`)
  return v
}

/** Read a deployment result. A file that is not this format, is of another version, or has a bad member throws {@link DeploymentFormatError}. */
export function parseDeploymentJson(input: string): DeploymentDocument {
  if (input.length > 100_000) throw new DeploymentFormatError('the file is larger than a deployment result can be')
  let doc: unknown
  try {
    doc = JSON.parse(input)
  } catch {
    throw new DeploymentFormatError('the file is not JSON')
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) throw new DeploymentFormatError('the file is not a deployment result')
  const o = doc as Record<string, unknown>
  // A different schema string is refused, so a file of a later version is never half-understood.
  if (o.schema !== DEPLOYMENT_SCHEMA) throw new DeploymentFormatError(`the file is not ${DEPLOYMENT_SCHEMA}`)
  const network = o.network
  if (typeof network !== 'string' || !NETWORKS.includes(network as TokenNetwork)) throw new DeploymentFormatError('network is not testnet, mainnet or localnet')
  const packageId = text(o, 'packageId', OBJECT_ID, 'a Sui package id')
  const coinType = text(o, 'coinType', COIN_TYPE, 'a coin type')
  // The coin type must be defined in the named package, or the file contradicts itself.
  if (!coinType.startsWith(`${packageId}::`)) throw new DeploymentFormatError('coinType is not defined in packageId')
  const out: DeploymentDocument = {
    schema: DEPLOYMENT_SCHEMA,
    exportedAt: text(o, 'exportedAt', TIMESTAMP, 'a UTC time'),
    network: network as TokenNetwork,
    packageId,
    coinType,
    digest: text(o, 'digest', DIGEST, 'a transaction digest'),
    feeRecipient: text(o, 'feeRecipient', OBJECT_ID, 'a Sui address'),
    feeMist: text(o, 'feeMist', DECIMAL, 'a whole amount in MIST written as text'),
  }
  for (const k of OPTIONAL_IDS) if (o[k] !== undefined) out[k] = text(o, k, OBJECT_ID, 'a Sui object id')
  if (o.currencyVersion !== undefined) out.currencyVersion = text(o, 'currencyVersion', DECIMAL, 'an object version written as text')
  if (o.currencyDigest !== undefined) out.currencyDigest = text(o, 'currencyDigest', DIGEST, 'an object digest')
  return out
}
