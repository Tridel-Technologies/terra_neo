export interface ParameterStatSummary {
  key: string;
  label: string;
  unit: string;
  count: number;
  missing: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  median: number | null;
  stdDev: number | null;
  variance: number | null;
  rms: number | null;
  p5: number | null;
  p25: number | null;
  p75: number | null;
  p95: number | null;
}

export interface HistogramResult {
  labels: string[];
  counts: number[];
  percentages: number[];
  totalValid: number;
}

export interface CorrelationMatrixResult {
  keys: string[];
  labels: string[];
  matrix: [number, number, number | null][]; // [xIdx, yIdx, r]
}

export interface DatasetCapabilitySummary {
  recordCount: number;
  startIso: string | null;
  endIso: string | null;
  durationHours: number | null;
  samplingIntervalSec: number | null;
  gapCount: number;
  categories: {
    currents: boolean;
    verticalVelocity: boolean;
    multiBin: boolean;
    amplitude: boolean;
    attitude: boolean;
    environmental: boolean;
    power: boolean;
    waveBursts: boolean;
  };
  supportedFeatures: string[];
  unsupportedFeatures: { feature: string; reason: string }[];
  keyObservations: string[];
}

function toFinite(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || val === 'N/A' || val === 'NA' || val === '—') {
    return null;
  }
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function computeSingleParamStats(
  rows: any[],
  key: string,
  label: string,
  unit: string
): ParameterStatSummary {
  const vals: number[] = [];
  let missing = 0;

  for (const r of rows) {
    const v = toFinite(r?.[key]);
    if (v !== null) vals.push(v);
    else missing++;
  }

  if (vals.length === 0) {
    return {
      key,
      label,
      unit,
      count: 0,
      missing,
      min: null,
      max: null,
      mean: null,
      median: null,
      stdDev: null,
      variance: null,
      rms: null,
      p5: null,
      p25: null,
      p75: null,
      p95: null,
    };
  }

  const sorted = [...vals].sort((a, b) => a - b);
  const n = vals.length;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    sum += vals[i];
    sumSq += vals[i] * vals[i];
  }
  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const d = vals[i] - mean;
    varSum += d * d;
  }
  const variance = n > 1 ? varSum / (n - 1) : 0;
  const stdDev = Math.sqrt(variance);
  const rms = Math.sqrt(sumSq / n);

  return {
    key,
    label,
    unit,
    count: n,
    missing,
    min: Number(sorted[0].toFixed(4)),
    max: Number(sorted[n - 1].toFixed(4)),
    mean: Number(mean.toFixed(4)),
    median: Number(quantile(sorted, 0.5).toFixed(4)),
    stdDev: Number(stdDev.toFixed(4)),
    variance: Number(variance.toFixed(4)),
    rms: Number(rms.toFixed(4)),
    p5: Number(quantile(sorted, 0.05).toFixed(4)),
    p25: Number(quantile(sorted, 0.25).toFixed(4)),
    p75: Number(quantile(sorted, 0.75).toFixed(4)),
    p95: Number(quantile(sorted, 0.95).toFixed(4)),
  };
}

export function computeHistogram(values: (number | null)[], binCount = 15): HistogramResult {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) {
    return { labels: [], counts: [], percentages: [], totalValid: 0 };
  }

  const min = Math.min(...valid);
  const max = Math.max(...valid);
  if (min === max) {
    return {
      labels: [`${min.toFixed(2)}`],
      counts: [valid.length],
      percentages: [100],
      totalValid: valid.length,
    };
  }

  const width = (max - min) / binCount;
  const counts = new Array(binCount).fill(0);
  for (const v of valid) {
    let idx = Math.floor((v - min) / width);
    if (idx >= binCount) idx = binCount - 1;
    if (idx < 0) idx = 0;
    counts[idx]++;
  }

  const labels = counts.map((_, i) => {
    const lo = min + i * width;
    const hi = lo + width;
    return `${lo.toFixed(2)}–${hi.toFixed(2)}`;
  });
  const percentages = counts.map((c) => Number(((c / valid.length) * 100).toFixed(1)));

  return { labels, counts, percentages, totalValid: valid.length };
}

export function computeCorrelationMatrix(
  rows: any[],
  params: { key: string; label: string }[]
): CorrelationMatrixResult {
  const active = params.filter((p) =>
    rows.some((r) => toFinite(r?.[p.key]) !== null)
  );
  const keys = active.map((p) => p.key);
  const labels = active.map((p) => p.label);
  const matrix: [number, number, number | null][] = [];

  for (let i = 0; i < keys.length; i++) {
    for (let j = 0; j < keys.length; j++) {
      if (i === j) {
        matrix.push([i, j, 1]);
        continue;
      }
      const k1 = keys[i];
      const k2 = keys[j];
      const x: number[] = [];
      const y: number[] = [];
      for (const r of rows) {
        const vx = toFinite(r?.[k1]);
        const vy = toFinite(r?.[k2]);
        if (vx !== null && vy !== null) {
          x.push(vx);
          y.push(vy);
        }
      }
      if (x.length < 3) {
        matrix.push([i, j, null]);
        continue;
      }
      const n = x.length;
      const mx = x.reduce((a, b) => a + b, 0) / n;
      const my = y.reduce((a, b) => a + b, 0) / n;
      let num = 0;
      let dx2 = 0;
      let dy2 = 0;
      for (let k = 0; k < n; k++) {
        const dx = x[k] - mx;
        const dy = y[k] - my;
        num += dx * dy;
        dx2 += dx * dx;
        dy2 += dy * dy;
      }
      const denom = Math.sqrt(dx2 * dy2);
      const rVal = denom > 0 ? Number((num / denom).toFixed(3)) : null;
      matrix.push([i, j, rVal]);
    }
  }

  return { keys, labels, matrix };
}

export function computeMovingAverage(values: (number | null)[], windowSize = 6): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - windowSize + 1);
    let sum = 0;
    let cnt = 0;
    for (let j = start; j <= i; j++) {
      const v = values[j];
      if (v !== null && Number.isFinite(v)) {
        sum += v;
        cnt++;
      }
    }
    out.push(cnt > 0 ? Number((sum / cnt).toFixed(4)) : null);
  }
  return out;
}

export function computeDatasetCapabilitySummary(
  rows: any[],
  opts?: { hasWaveData?: boolean; binCount?: number }
): DatasetCapabilitySummary {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      recordCount: 0,
      startIso: null,
      endIso: null,
      durationHours: null,
      samplingIntervalSec: null,
      gapCount: 0,
      categories: {
        currents: false,
        verticalVelocity: false,
        multiBin: false,
        amplitude: false,
        attitude: false,
        environmental: false,
        power: false,
        waveBursts: false,
      },
      supportedFeatures: [],
      unsupportedFeatures: [{ feature: 'All Analyses', reason: 'Dataset contains 0 records.' }],
      keyObservations: [],
    };
  }

  const sample = rows.slice(0, Math.min(rows.length, 50));
  const hasAny = (keys: string[]) =>
    sample.some((r) => keys.some((k) => toFinite(r?.[k]) !== null));

  const currents = hasAny(['speed', 'current_speed', 'u', 'v', 'bin_1_speed']);
  const verticalVelocity = hasAny(['w', 'vertical_velocity', 'bin_1_w']);
  const multiBin = (opts?.binCount ?? 0) > 1 || hasAny(['bin_2_speed', 'bin_2_u', 'bin_2_amplitude']);
  const amplitude = hasAny(['bin_1_amplitude', 'bin_1_amp', 'mean_amp_b1', 'amplitude', 'amp']);
  const attitude = hasAny(['pitch', 'roll', 'heading', 'tilt']);
  const environmental = hasAny(['temperature', 'pressure', 'water_level']);
  const power = hasAny(['battery']);
  const waveBursts = Boolean(opts?.hasWaveData);

  const timesMs: number[] = [];
  for (const r of rows) {
    const ms = new Date(r?.date ?? r?.datetime).getTime();
    if (Number.isFinite(ms)) timesMs.push(ms);
  }
  timesMs.sort((a, b) => a - b);

  let samplingIntervalSec: number | null = null;
  let gapCount = 0;
  if (timesMs.length > 1) {
    const deltas: number[] = [];
    for (let i = 1; i < timesMs.length; i++) {
      const d = (timesMs[i] - timesMs[i - 1]) / 1000;
      if (d > 0) deltas.push(d);
    }
    if (deltas.length > 0) {
      const sortedDeltas = [...deltas].sort((a, b) => a - b);
      samplingIntervalSec = Math.round(sortedDeltas[Math.floor(sortedDeltas.length / 2)]);
      const gapThresh = samplingIntervalSec * 1.5;
      gapCount = deltas.filter((d) => d > gapThresh).length;
    }
  }

  const startIso = timesMs.length > 0 ? new Date(timesMs[0]).toISOString() : null;
  const endIso = timesMs.length > 0 ? new Date(timesMs[timesMs.length - 1]).toISOString() : null;
  const durationHours =
    timesMs.length > 1 ? Number(((timesMs[timesMs.length - 1] - timesMs[0]) / 3600000).toFixed(2)) : null;

  const supportedFeatures: string[] = [];
  const unsupportedFeatures: { feature: string; reason: string }[] = [];

  if (currents) {
    supportedFeatures.push('Current Speed & Direction Time-Series', 'Current Rose Plot', 'Progressive Vector Diagram', 'Statistical & Correlation Analysis');
  } else {
    unsupportedFeatures.push({ feature: 'Current Analysis & PVD', reason: 'Missing speed, U, or V velocity columns.' });
  }

  if (multiBin) {
    supportedFeatures.push('Multi-Bin Spectrogram', 'Current Velocity Profile (Vertical Snapshot)');
  } else {
    unsupportedFeatures.push({ feature: 'Multi-Bin Vertical Profile', reason: 'Dataset has single-cell / non-binned velocity only.' });
  }

  if (verticalVelocity) {
    supportedFeatures.push('Vertical Velocity Profile (W)');
  } else {
    unsupportedFeatures.push({ feature: 'Vertical Velocity Profile (W)', reason: 'Missing vertical velocity (W) column.' });
  }

  if (amplitude) {
    supportedFeatures.push('Amplitude Heatmap');
  } else {
    unsupportedFeatures.push({ feature: 'Amplitude Heatmap', reason: 'Missing acoustic amplitude / echo intensity columns.' });
  }

  if (attitude) {
    supportedFeatures.push('Instrument Tilt Monitoring & Tilt Correction');
  } else {
    unsupportedFeatures.push({ feature: 'Instrument Tilt Monitoring', reason: 'Missing Pitch, Roll, Tilt, and Heading columns.' });
  }

  if (environmental || power) {
    supportedFeatures.push('Environmental & Sensor Trends (Temp / Pressure / Battery)');
  } else {
    unsupportedFeatures.push({ feature: 'Environmental & Sensor Trends', reason: 'Missing temperature, pressure, and battery columns.' });
  }

  if (waveBursts) {
    supportedFeatures.push('Wave Height, Period, Direction & Energy Spectrum');
  } else {
    unsupportedFeatures.push({
      feature: 'Wave Analysis (Hm0, Tp, Spectra)',
      reason: 'No high-frequency (>= 1 Hz) wave burst records in this dataset.',
    });
  }

  const keyObservations: string[] = [];
  if (currents) {
    const spdStat = computeSingleParamStats(rows, rows[0]?.speed != null ? 'speed' : 'current_speed', 'Speed', 'm/s');
    if (spdStat.mean !== null && spdStat.max !== null) {
      keyObservations.push(`Current Speed: mean ${spdStat.mean} m/s, max ${spdStat.max} m/s (P95: ${spdStat.p95} m/s).`);
    }
  }
  if (environmental) {
    const tempStat = computeSingleParamStats(rows, 'temperature', 'Temperature', '°C');
    if (tempStat.min !== null && tempStat.max !== null) {
      keyObservations.push(`Temperature range: ${tempStat.min}°C to ${tempStat.max}°C (mean ${tempStat.mean}°C).`);
    }
  }
  if (samplingIntervalSec !== null) {
    keyObservations.push(`Sampling interval: ${samplingIntervalSec}s (${gapCount} interval gap(s) detected).`);
  }

  return {
    recordCount: rows.length,
    startIso,
    endIso,
    durationHours,
    samplingIntervalSec,
    gapCount,
    categories: {
      currents,
      verticalVelocity,
      multiBin,
      amplitude,
      attitude,
      environmental,
      power,
      waveBursts,
    },
    supportedFeatures,
    unsupportedFeatures,
    keyObservations,
  };
}
