export const SYNC_PART_BYTES = 4 * 1024 * 1024;
export const MAX_PACKAGE_BYTES = 512 * 1024 * 1024;
export const isPackageId = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);

export function partCount(size) {
  return Math.ceil(size / SYNC_PART_BYTES);
}

export function partSize(size, index) {
  return Math.min(SYNC_PART_BYTES, size - index * SYNC_PART_BYTES);
}

export function validPackage(metadata) {
  const { name, size } = metadata ?? {};
  return Number.isSafeInteger(size) && size > 0 && size <= MAX_PACKAGE_BYTES &&
    typeof name === 'string' && name.length <= 240 && /\.apkg$/i.test(name) &&
    !/[\\/\x00-\x1f\x7f]/.test(name);
}
