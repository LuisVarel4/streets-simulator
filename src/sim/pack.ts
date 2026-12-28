/**
 * Tiny container for typed arrays + JSON, gzipped.
 * Layout: u32 header length | header JSON (padded to 8 bytes) | sections (each padded to 8 bytes)
 */
export type Packable = Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array;
type Section = { name: string; type: string; offset: number; length: number };

const TYPES = { Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array } as const;
const pad8 = (n: number) => (n + 7) & ~7;

export function encodePack(meta: unknown, arrays: Record<string, Packable>): Uint8Array {
  const sections: Section[] = [];
  let offset = 0;
  for (const [name, a] of Object.entries(arrays)) {
    sections.push({ name, type: a.constructor.name, offset, length: a.length });
    offset += pad8(a.byteLength);
  }
  const header = new TextEncoder().encode(JSON.stringify({ meta, sections }));
  const base = pad8(4 + header.length);
  const out = new Uint8Array(base + offset);
  new DataView(out.buffer).setUint32(0, header.length, true);
  out.set(header, 4);
  Object.values(arrays).forEach((a, i) => {
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), base + sections[i].offset);
  });
  return out;
}

export function decodePack<M, A>(buf: ArrayBuffer): { meta: M } & A {
  const headerLen = new DataView(buf).getUint32(0, true);
  const { meta, sections } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headerLen))) as {
    meta: M;
    sections: Section[];
  };
  const base = pad8(4 + headerLen);
  const out: Record<string, unknown> = { meta };
  for (const s of sections) {
    const T = TYPES[s.type as keyof typeof TYPES];
    out[s.name] = new T(buf, base + s.offset, s.length);
  }
  return out as { meta: M } & A;
}

export async function loadPack<M, A>(url: string): Promise<{ meta: M } & A> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Could not load ${url} (${res.status})`);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return decodePack<M, A>(buf);
}
