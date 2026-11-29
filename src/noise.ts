/**
 * ピンクノイズ（-3dB/oct）のサンプル列を作る。Paul Kellet の近似フィルター。
 * ピークが peak になるように正規化する。
 */
export function pinkNoise(length: number, peak = 0.9, rng: () => number = Math.random): Float32Array {
  const out = new Float32Array(length);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let max = 0;
  for (let i = 0; i < length; i++) {
    const white = rng() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    out[i] = v;
    max = Math.max(max, Math.abs(v));
  }
  if (max > 0) for (let i = 0; i < length; i++) out[i] = (out[i] / max) * peak;
  return out;
}
