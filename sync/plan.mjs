// Compare both copies with the last successfully synchronized revision.
// An unpaired device with existing data must never silently replace another
// device's data or have its own data replaced.
export function planProgressSync(local, remote, checkpoint) {
  if (local.hash && local.hash === remote.hash) return 'unchanged';
  if (!checkpoint) {
    if (!remote.revision) return local.hash ? 'upload' : 'unchanged';
    return local.hash ? 'conflict' : 'download';
  }

  const localChanged = local.hash !== checkpoint.hash;
  const remoteChanged = remote.revision !== checkpoint.revision;
  if (localChanged && remoteChanged) return 'conflict';
  if (remoteChanged) return remote.revision ? 'download' : 'conflict';
  if (localChanged) return local.hash ? 'upload' : 'conflict';
  return 'unchanged';
}
