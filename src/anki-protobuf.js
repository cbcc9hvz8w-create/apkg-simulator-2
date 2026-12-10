function* parseFields(bytes) {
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
    const start = offset;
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
    yield { number, value, encoded: bytes.subarray(start, offset) };
  }
}

export function readFields(bytes) {
  const fields = new Map();
  for (const { number, value } of parseFields(bytes)) {
    const values = fields.get(number) ?? [];
    values.push(value);
    fields.set(number, values);
  }
  return fields;
}

export function joinBytes(chunks) {
  const output = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

export function replaceFields(bytes, changes) {
  const chunks = [];
  for (const { number, encoded } of parseFields(bytes)) {
    if (!changes.has(number)) chunks.push(encoded);
  }
  return joinBytes([...chunks, ...changes.values()]);
}

function varintBytes(number) {
  let value = BigInt.asUintN(64, BigInt(number));
  const bytes = [];
  do {
    const byte = Number(value & 127n);
    value >>= 7n;
    bytes.push(byte | (value ? 128 : 0));
  } while (value);
  return Uint8Array.from(bytes);
}

export function encodeInteger(number, value) {
  return joinBytes([varintBytes(number * 8), varintBytes(Number(value))]);
}

export function encodeBlob(number, value) {
  return joinBytes([varintBytes(number * 8 + 2), varintBytes(value.length), value]);
}

export function encodeFloats(number, values) {
  const data = new Uint8Array(values.length * 4);
  const view = new DataView(data.buffer);
  values.forEach((value, index) => view.setFloat32(index * 4, value, true));
  return encodeBlob(number, data);
}

export function encodeFloat(number, value) {
  const data = new Uint8Array(4);
  new DataView(data.buffer).setFloat32(0, value, true);
  return joinBytes([varintBytes(number * 8 + 5), data]);
}

const decoder = new TextDecoder('utf-8');

export function fieldText(fields, number) {
  const value = fields.get(number)?.at(-1);
  return value instanceof Uint8Array ? decoder.decode(value) : '';
}
