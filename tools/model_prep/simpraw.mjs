// simpraw.mjs in.bin out.bin errMetres lock: fewer triangles, same corners (so shading and colours stay exactly as made)
import { readFileSync, writeFileSync } from 'fs'; import { createRequire } from 'module';
const { MeshoptSimplifier: S } = await import(process.env.MESHOPT || 'meshoptimizer'); await S.ready;
const [,, a, b, err, lock] = process.argv, f = readFileSync(a), nv = f.readUInt32LE(0), ni = f.readUInt32LE(4), P = new Float32Array(f.buffer.slice(f.byteOffset + 8, f.byteOffset + 8 + nv * 12)), I = new Uint32Array(f.buffer.slice(f.byteOffset + 8 + nv * 12, f.byteOffset + 8 + nv * 12 + ni * 4));
const [o] = S.simplify(I, P, 3, Math.floor(ni * 0.04 / 3) * 3, +err / S.getScale(P, 3), lock === '1' ? ['LockBorder'] : []); writeFileSync(b, Buffer.from(o.buffer, o.byteOffset, o.byteLength));
