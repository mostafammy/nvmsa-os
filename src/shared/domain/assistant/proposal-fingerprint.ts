/**
 * Computes a deterministic SHA-256 fingerprint over proposal target state
 * (entity versions, rule snapshot, current member totals) so any drift before
 * confirmation fails closed with STALE_PROPOSAL.
 */
export async function computeProposalFingerprint(parts: Record<string, unknown>): Promise<string> {
  const sortedKeys = Object.keys(parts).sort();
  const canonical: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    canonical[key] = parts[key];
  }
  const bytes = new TextEncoder().encode(JSON.stringify(canonical));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
