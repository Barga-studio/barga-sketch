// Which sketch to resume on opening: the Mac's (`remote`) or this browser's copy (`local`)?
// `synced` = timestamp of the last local copy the Mac did receive.
// - The local copy has nothing the Mac has not already received: the Mac is the reference (it may have been changed from another device).
// - It holds work the Mac does not have: it wins if it is the most recent; otherwise the two
//   sketches have diverged (or the copy predates saving on the Mac) and the person has to choose.
export function chooseSketch(local, remote, synced) {
  const atRisk = !!local?.elements?.length && (!local.savedAt || local.savedAt !== synced)
  if (!remote) return { sketch: local ?? null, toSave: !!local?.elements?.length }
  if (!atRisk || local.savedAt === remote.savedAt) return { sketch: remote, toSave: false } // same timestamp: same sketch
  if (local.savedAt > remote.savedAt) return { sketch: local, toSave: true }
  return { conflict: true }
}
