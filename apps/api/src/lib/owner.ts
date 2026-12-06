/**
 * One scan has exactly one owner. Routes resolve a user from the session first,
 * then fall back to the guest cookie; everything below that receives an owner
 * instead of guessing.
 */
export type ScanOwner = { kind: 'user'; userId: string } | { kind: 'guest'; guestId: string }

/** Prisma filter for the owning column. */
export function ownerFilter(owner: ScanOwner): { userId: string } | { guestId: string } {
  return owner.kind === 'user' ? { userId: owner.userId } : { guestId: owner.guestId }
}

/** Cache-key segment; user and guest ids are independent namespaces. */
export function ownerCacheSegment(owner: ScanOwner): string {
  return owner.kind === 'user' ? `user:${owner.userId}` : `guest:${owner.guestId}`
}

/** Resolves the owner of a claimed scan; null only for an invalid row. */
export function ownerFromScan(scan: {
  userId: string | null
  guestId: string | null
}): ScanOwner | null {
  if (scan.userId !== null) return { kind: 'user', userId: scan.userId }
  if (scan.guestId !== null) return { kind: 'guest', guestId: scan.guestId }
  return null
}
