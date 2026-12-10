export function readFields(bytes) {
  const fields = new Map();
  let offset = 0;

  function varint() {
    let value = 0n;
    for (let shift = 0n; shift < 70n && offset < bytes.length; shift += 7n) {
      const byte = bytes[offset++];
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) return value;
    }
    throw new Error('Ankiのデータが途中で切れています。');
  }

  while (offset < bytes.length) {
    const tag = Number(varint());
    const number = tag >>> 3;
    const wire = tag & 7;
    let value;
    if (wire === 0) value = varint();
    else {
      const length = wire === 2 ? Number(varint()) : wire === 1 ? 8 : wire === 5 ? 4 : -1;
      if (length < 0 || !Number.isSafeInteger(length) || length > bytes.length - offset) {
        throw new Error('Ankiのデータ形式を読み取れません。');
      }
      value = bytes.subarray(offset, offset + length);
      offset += length;
    }
    const values = fields.get(number) ?? [];
    values.push(value);
    fields.set(number, values);
  }
  return fields;
}

const decoder = new TextDecoder('utf-8');

export function fieldText(fields, number) {
  const value = fields.get(number)?.at(-1);
  return value instanceof Uint8Array ? decoder.decode(value) : '';
}
