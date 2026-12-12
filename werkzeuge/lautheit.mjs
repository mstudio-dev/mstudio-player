// Lautheit nach ITU-R BS.1770 / EBU R128 (integriert, LUFS) für einen Kanal: K-Filter, 400-ms-Blöcke,
// absolutes (-70 LUFS) und relatives Gate (-10 LU). Filterkoeffizienten für jede Abtastrate (wie pyloudnorm).

function biquad(x, b0, b1, b2, a0, a1, a2) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

export function lufs(x, rate) {
  // Stufe 1: Höhenanhebung (Kopf), Stufe 2: Hochpass (RLB)
  let w = 2 * Math.PI * 1681.9744509555319 / rate, A = 10 ** (3.99984385397 / 40), al = Math.sin(w) / (2 * 0.7071752369554193), c = Math.cos(w), s = 2 * Math.sqrt(A) * al;
  let y = biquad(x, A * ((A + 1) + (A - 1) * c + s), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - s),
    (A + 1) - (A - 1) * c + s, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - s);
  w = 2 * Math.PI * 38.13547087613982 / rate; al = Math.sin(w) / (2 * 0.5003270373253953); c = Math.cos(w);
  y = biquad(y, (1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al);

  const block = Math.round(0.4 * rate), schritt = Math.round(0.1 * rate), z = [];
  for (let start = 0; start + block <= y.length; start += schritt) {
    let sum = 0;
    for (let i = start; i < start + block; i++) sum += y[i] * y[i];
    z.push(sum / block);
  }
  const laut = (q) => -0.691 + 10 * Math.log10(q);
  const ueberAbs = z.filter((q) => laut(q) > -70);
  if (!ueberAbs.length) return -Infinity;
  const rel = laut(ueberAbs.reduce((a, b) => a + b, 0) / ueberAbs.length) - 10;
  const drin = ueberAbs.filter((q) => laut(q) > rel);
  return laut(drin.reduce((a, b) => a + b, 0) / drin.length);
}
