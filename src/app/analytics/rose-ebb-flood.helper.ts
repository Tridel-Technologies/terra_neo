export type RosePlotMode = 'regular' | 'ebb_flood';
export type EbbFloodMethod = 'direction' | 'tide';
export type EbbFloodDisplayMode = 'combined' | 'flood' | 'ebb';
export type TideDataSource = 'adcp_pressure' | 'external_csv';
export type RoseSampleSubsetMode = 'all' | 'count' | 'percent';

export interface EbbFloodConfig {
  method: EbbFloodMethod;
  principalFloodDirDeg: number; // 0..360
  directionalToleranceDeg: number; // 10..90
  slackSpeedThreshold: number; // m/s (or active speed unit)
  tideSource: TideDataSource;
  tidePhaseOffsetMin: number; // minutes
  displayMode: EbbFloodDisplayMode;
  showSlackWater: boolean;
  sampleSubsetMode: RoseSampleSubsetMode;
  sampleSubsetCount: number;
  sampleSubsetPercent: number;
}

export interface PolarObservation {
  timeMs: number;
  speed: number;
  direction: number; // degrees
  waterLevel: number | null;
}

export type FlowPhase = 'flood' | 'ebb' | 'slack';

export interface ClassifiedObservation extends PolarObservation {
  phase: FlowPhase;
}

export interface PhaseStats {
  count: number;
  percentage: number;
  meanSpeed: number | null;
  maxSpeed: number | null;
  minSpeed: number | null;
  meanDirectionDeg: number | null;
  durationHours: number;
  durationLabel: string;
  resMagnitude: number | null;
  resDirectionDeg: number | null;
}

export interface EbbFloodBinAnalysis {
  classified: ClassifiedObservation[];
  floodStats: PhaseStats;
  ebbStats: PhaseStats;
  slackCount: number;
  slackPct: number;
  totalValid: number;
  warning: string | null;
}

export interface ExternalTidePoint {
  timeMs: number;
  level: number;
}

export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function signedAngleDiffDeg(a: number, b: number): number {
  return ((a - b + 180) % 360 + 360) % 360 - 180;
}

export function formatDurationHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '0h 00m';
  const totalMin = Math.round(hours * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function applySampleSubset<T>(
  items: T[],
  mode: RoseSampleSubsetMode,
  count: number,
  percent: number
): T[] {
  if (!items || items.length === 0 || mode === 'all') return items;
  if (mode === 'count') {
    const n = Math.max(1, Math.min(items.length, Math.floor(count || items.length)));
    return items.slice(0, n);
  }
  const pct = Math.max(1, Math.min(100, Number(percent || 100)));
  const n = Math.max(1, Math.round((items.length * pct) / 100));
  return items.slice(0, n);
}

export function parseExternalTideCsv(text: string): ExternalTidePoint[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const points: ExternalTidePoint[] = [];
  for (const line of lines) {
    const cols = line.split(/[,\t;]+/).map((c) => c.trim());
    if (cols.length < 2) continue;
    const tMs = new Date(cols[0]).getTime();
    const lvl = parseFloat(cols[1]);
    if (!isNaN(tMs) && Number.isFinite(lvl)) {
      points.push({ timeMs: tMs, level: lvl });
    }
  }
  points.sort((a, b) => a.timeMs - b.timeMs);
  return points;
}

function interpolateTideLevel(
  tideSeries: ExternalTidePoint[],
  targetMs: number,
  maxGapMs = 3 * 3600 * 1000
): number | null {
  if (tideSeries.length === 0) return null;
  if (targetMs < tideSeries[0].timeMs - maxGapMs || targetMs > tideSeries[tideSeries.length - 1].timeMs + maxGapMs) {
    return null;
  }
  // Binary search
  let lo = 0;
  let hi = tideSeries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = tideSeries[mid].timeMs;
    if (t === targetMs) return tideSeries[mid].level;
    if (t < targetMs) lo = mid + 1;
    else hi = mid - 1;
  }
  const left = hi >= 0 ? tideSeries[hi] : null;
  const right = lo < tideSeries.length ? tideSeries[lo] : null;
  if (left && right) {
    if (right.timeMs - left.timeMs > maxGapMs) return null;
    const frac = (targetMs - left.timeMs) / Math.max(1, right.timeMs - left.timeMs);
    return left.level + frac * (right.level - left.level);
  }
  const nearest = left || right;
  if (nearest && Math.abs(nearest.timeMs - targetMs) <= maxGapMs) return nearest.level;
  return null;
}

function smoothTideSeries(series: ExternalTidePoint[], windowSize = 3): ExternalTidePoint[] {
  if (series.length < 3) return series;
  const half = Math.floor(windowSize / 2);
  return series.map((pt, idx) => {
    let sum = 0;
    let cnt = 0;
    for (let k = Math.max(0, idx - half); k <= Math.min(series.length - 1, idx + half); k++) {
      sum += series[k].level;
      cnt++;
    }
    return { timeMs: pt.timeMs, level: sum / cnt };
  });
}

function computePhaseStats(
  items: ClassifiedObservation[],
  totalValid: number,
  medianStepHours: number
): PhaseStats {
  const count = items.length;
  const percentage = totalValid > 0 ? Number(((count / totalValid) * 100).toFixed(2)) : 0;
  if (count === 0) {
    return {
      count: 0,
      percentage,
      meanSpeed: null,
      maxSpeed: null,
      minSpeed: null,
      meanDirectionDeg: null,
      durationHours: 0,
      durationLabel: '0h 00m',
      resMagnitude: null,
      resDirectionDeg: null,
    };
  }

  let sumSpd = 0;
  let maxSpd = -Infinity;
  let minSpd = Infinity;
  let sumSin = 0;
  let sumCos = 0;
  let sumU = 0;
  let sumV = 0;

  for (const it of items) {
    sumSpd += it.speed;
    if (it.speed > maxSpd) maxSpd = it.speed;
    if (it.speed < minSpd) minSpd = it.speed;
    const rad = (it.direction * Math.PI) / 180;
    const s = Math.sin(rad);
    const c = Math.cos(rad);
    sumSin += s;
    sumCos += c;
    sumU += it.speed * s;
    sumV += it.speed * c;
  }

  const meanSpeed = Number((sumSpd / count).toFixed(3));
  const meanDirectionDeg = Number(
    normalizeDeg((Math.atan2(sumSin / count, sumCos / count) * 180) / Math.PI).toFixed(1)
  );
  const meanU = sumU / count;
  const meanV = sumV / count;
  const resMagnitude = Number(Math.hypot(meanU, meanV).toFixed(3));
  const resDirectionDeg = Number(
    normalizeDeg((Math.atan2(meanU, meanV) * 180) / Math.PI).toFixed(1)
  );
  const durationHours = Number((count * medianStepHours).toFixed(2));

  return {
    count,
    percentage,
    meanSpeed,
    maxSpeed: Number(maxSpd.toFixed(3)),
    minSpeed: Number(minSpd.toFixed(3)),
    meanDirectionDeg,
    durationHours,
    durationLabel: formatDurationHours(durationHours),
    resMagnitude,
    resDirectionDeg,
  };
}

export function classifyEbbFloodObservations(
  observations: PolarObservation[],
  config: EbbFloodConfig,
  externalTidePoints: ExternalTidePoint[] = []
): EbbFloodBinAnalysis {
  const sorted = [...observations]
    .filter(
      (o) =>
        Number.isFinite(o.timeMs) &&
        Number.isFinite(o.speed) &&
        o.speed >= 0 &&
        Number.isFinite(o.direction)
    )
    .sort((a, b) => a.timeMs - b.timeMs);

  // Estimate median sampling interval in hours for duration calculation
  const deltasHr: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const d = (sorted[i].timeMs - sorted[i - 1].timeMs) / 3600000;
    if (d > 0 && d < 6) deltasHr.push(d);
  }
  deltasHr.sort((a, b) => a - b);
  const medianStepHours = deltasHr.length > 0 ? deltasHr[Math.floor(deltasHr.length / 2)] : 1 / 6;

  let warning: string | null = null;
  let tideSeries: ExternalTidePoint[] = [];

  if (config.method === 'tide') {
    if (config.tideSource === 'external_csv') {
      tideSeries = smoothTideSeries(externalTidePoints, 3);
      if (tideSeries.length < 3) {
        warning = 'External tide gauge data is missing or has fewer than 3 valid records. Upload a valid CSV (timestamp, water_level) or switch to Direction-Based classification.';
      }
    } else {
      const rawTide: ExternalTidePoint[] = [];
      const seenT = new Set<number>();
      for (const o of sorted) {
        if (o.waterLevel !== null && Number.isFinite(o.waterLevel) && !seenT.has(o.timeMs)) {
          seenT.add(o.timeMs);
          rawTide.push({ timeMs: o.timeMs, level: o.waterLevel });
        }
      }
      tideSeries = smoothTideSeries(rawTide, 3);
      if (tideSeries.length < 3) {
        warning = 'Valid ADCP pressure/water-level data is unavailable in this dataset. Please switch to Direction-Based classification or upload external tide data.';
      }
    }
  }

  const floodDir = normalizeDeg(config.principalFloodDirDeg || 0);
  const tol = Math.max(10, Math.min(90, Number(config.directionalToleranceDeg || 90)));
  const slackThresh = Math.max(0, Number(config.slackSpeedThreshold || 0));
  const offsetMs = (config.tidePhaseOffsetMin || 0) * 60 * 1000;
  const classified: ClassifiedObservation[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const obs = sorted[i];
    const dir = normalizeDeg(obs.direction);
    let phase: FlowPhase = 'slack';

    if (obs.speed < slackThresh) {
      phase = 'slack';
    } else if (config.method === 'direction') {
      const diffFlood = signedAngleDiffDeg(dir, floodDir);
      const diffEbb = signedAngleDiffDeg(dir, normalizeDeg(floodDir + 180));
      const vAxial = obs.speed * Math.cos((diffFlood * Math.PI) / 180);

      if (Math.abs(diffFlood) <= tol && vAxial > 0) {
        phase = 'flood';
      } else if (Math.abs(diffEbb) <= tol && vAxial < 0) {
        phase = 'ebb';
      } else {
        // Cross-axis / outside directional tolerance
        phase = 'slack';
      }
    } else if (tideSeries.length >= 3) {
      const tCurr = obs.timeMs + offsetMs;
      const stepMs = Math.max(60000, medianStepHours * 3600000);
      const hCurr = interpolateTideLevel(tideSeries, tCurr);
      const hPrev = interpolateTideLevel(tideSeries, tCurr - stepMs);
      if (hCurr !== null && hPrev !== null) {
        const ratePerHour = (hCurr - hPrev) / (stepMs / 3600000);
        if (Math.abs(ratePerHour) < 0.005) {
          phase = 'slack';
        } else {
          phase = ratePerHour > 0 ? 'flood' : 'ebb';
        }
      } else {
        phase = 'slack';
      }
    }

    classified.push({ ...obs, direction: dir, phase });
  }

  const floodItems = classified.filter((c) => c.phase === 'flood');
  const ebbItems = classified.filter((c) => c.phase === 'ebb');
  const slackItems = classified.filter((c) => c.phase === 'slack');
  const totalValid = classified.length;

  return {
    classified,
    floodStats: computePhaseStats(floodItems, totalValid, medianStepHours),
    ebbStats: computePhaseStats(ebbItems, totalValid, medianStepHours),
    slackCount: slackItems.length,
    slackPct: totalValid > 0 ? Number(((slackItems.length / totalValid) * 100).toFixed(2)) : 0,
    totalValid,
    warning,
  };
}
