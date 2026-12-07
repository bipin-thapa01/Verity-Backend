export function trustScore(item, prior = 4.2) {
  const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
  const logSat = (n, full) => clamp(Math.log1p(n) / Math.log1p(full));
  const num = (v) => parseFloat(String(v ?? "").replace(/,/g, "").match(/\d+\.?\d*/)?.[0]);

  const price = num(item.priceShow);
  const orig = num(item.originalPrice);
  const reviews = parseInt(item.review, 10) || 0;
  const rating = reviews ? parseFloat(item.ratingScore) : prior;
  const m = String(item.itemSoldCntShow ?? "").replace(/,/g, "").match(/([\d.]+)\s*([km])?/i);
  const sold = m ? parseFloat(m[1]) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] ?? 1) : null;

  const adj = (rating * reviews + prior * 20) / (reviews + 20);
  const quality = clamp((adj - 3) / 2);

  const evR = logSat(reviews, 500);
  const evidence = sold == null ? evR : (evR + logSat(sold, 2000)) / 2;

  const checks = [];
  if (price && orig > price) checks.push(1 - 0.8 * clamp((1 - price / orig - 0.3) / 0.6));
  if (sold >= 50) { const r = reviews / sold; checks.push(r > 0.6 ? 0.4 : r < 0.01 ? 0.7 : 1); }
  const integrity = checks.length ? checks.reduce((a, b) => a + b) / checks.length : 0.7;

  const productSignalsScore = quality * (0.5 + 0.5 * integrity) * (0.4 + 0.6 * evidence);
  const condition = Number(item.condition);

  // Hamrobazaar conditions are 1 = brand new, 2 = like new, 3 = used,
  // and 4 = not working. Lower condition numbers indicate a better condition.
  if (Number.isInteger(condition) && condition >= 1 && condition <= 4) {
    const conditionScore = (4 - condition) / 3;
    return +(productSignalsScore * 0.7 + conditionScore * 0.3).toFixed(3);
  }

  return +productSignalsScore.toFixed(3);
}
