/**
 * Ed25519 public keys (SPKI, DER, base64) that a release may be signed with; several so that a key can be replaced.
 * With an empty list `agent-office update` would check no signature. See packaging/README.md.
 */
export const RELEASE_KEYS: readonly string[] = [
  'MCowBQYDK2VwAyEAWfSsxivfX3vq+9XR5ihpjMhUlZrfLMUE78+ZgkkGBZQ=',
];
