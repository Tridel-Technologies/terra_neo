export type TiltStatusLevel = 'normal' | 'warning' | 'critical' | 'unavailable';

export interface TiltEvaluation {
  hasTilt: boolean;
  pitch: number;
  roll: number;
  totalTiltDeg: number;
  cosTilt: number;
  status: TiltStatusLevel;
  label: string;
}

export interface TiltCorrectedVector {
  speed: number;
  direction: number;
  applied: boolean;
}

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || val === 'N/A' || val === '—') {
    return null;
  }
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

/**
 * Evaluates instrument tilt from pitch & roll (degrees) against INHO operational thresholds.
 */
export function evaluateTilt(
  pitchRaw: unknown,
  rollRaw: unknown,
  warnThreshold = 15,
  badThreshold = 20
): TiltEvaluation {
  const p = toFiniteNumber(pitchRaw);
  const r = toFiniteNumber(rollRaw);

  if (p === null && r === null) {
    return {
      hasTilt: false,
      pitch: 0,
      roll: 0,
      totalTiltDeg: 0,
      cosTilt: 1,
      status: 'unavailable',
      label: 'N/A',
    };
  }

  const pitch = p ?? 0;
  const roll = r ?? 0;
  const pRad = (pitch * Math.PI) / 180;
  const rRad = (roll * Math.PI) / 180;
  const cosTilt = Math.min(1, Math.max(-1, Math.cos(pRad) * Math.cos(rRad)));
  const totalTiltDeg = (Math.acos(cosTilt) * 180) / Math.PI;
  const maxAxis = Math.max(Math.abs(pitch), Math.abs(roll), totalTiltDeg);

  if (maxAxis >= badThreshold) {
    return {
      hasTilt: true,
      pitch,
      roll,
      totalTiltDeg,
      cosTilt,
      status: 'critical',
      label: `Excessive (${totalTiltDeg.toFixed(1)}°)`,
    };
  }

  if (maxAxis >= warnThreshold) {
    return {
      hasTilt: true,
      pitch,
      roll,
      totalTiltDeg,
      cosTilt,
      status: 'warning',
      label: `Warning (${totalTiltDeg.toFixed(1)}°)`,
    };
  }

  return {
    hasTilt: true,
    pitch,
    roll,
    totalTiltDeg,
    cosTilt,
    status: 'normal',
    label: `Normal (${totalTiltDeg.toFixed(1)}°)`,
  };
}

/**
 * Applies 3D Euler pitch/roll tilt correction to horizontal current speed & direction.
 * Uses full 3D rotation when vertical velocity (w) is available; otherwise applies
 * cosine plane-projection compensation (clamped to avoid division blow-up).
 */
export function applyTiltCorrectionToVector(
  speedRaw: unknown,
  dirRaw: unknown,
  pitchRaw: unknown,
  rollRaw: unknown,
  verticalVelRaw?: unknown
): TiltCorrectedVector {
  const speed = toFiniteNumber(speedRaw);
  const dir = toFiniteNumber(dirRaw) ?? 0;
  const pitch = toFiniteNumber(pitchRaw);
  const roll = toFiniteNumber(rollRaw);

  if (speed === null || (pitch === null && roll === null)) {
    return { speed: speed ?? 0, direction: dir, applied: false };
  }

  const pRad = ((pitch ?? 0) * Math.PI) / 180;
  const rRad = ((roll ?? 0) * Math.PI) / 180;
  const w = toFiniteNumber(verticalVelRaw);

  if (w !== null) {
    const dirRad = (dir * Math.PI) / 180;
    const u = speed * Math.sin(dirRad); // East
    const v = speed * Math.cos(dirRad); // North

    // Roll rotation around X-axis, then Pitch rotation around Y-axis
    const v1 = v * Math.cos(rRad) - w * Math.sin(rRad);
    const w1 = v * Math.sin(rRad) + w * Math.cos(rRad);
    const uCorr = u * Math.cos(pRad) + w1 * Math.sin(pRad);
    const vCorr = v1;

    const speedCorr = Math.hypot(uCorr, vCorr);
    let dirCorr = (Math.atan2(uCorr, vCorr) * 180) / Math.PI;
    if (dirCorr < 0) dirCorr += 360;

    return {
      speed: Number(speedCorr.toFixed(4)),
      direction: Number(dirCorr.toFixed(2)),
      applied: true,
    };
  }

  const cosTilt = Math.max(0.5, Math.abs(Math.cos(pRad) * Math.cos(rRad)));
  return {
    speed: Number((speed / cosTilt).toFixed(4)),
    direction: dir,
    applied: true,
  };
}

/**
 * Corrects nominal acoustic bin distance for instrument tilt: d_corr = d * cos(pitch) * cos(roll).
 */
export function correctBinDepthForTilt(
  nominalDepth: number,
  pitchRaw: unknown,
  rollRaw: unknown
): number {
  const p = toFiniteNumber(pitchRaw);
  const r = toFiniteNumber(rollRaw);
  if (p === null && r === null) return nominalDepth;
  const cosTilt = Math.abs(Math.cos(((p ?? 0) * Math.PI) / 180) * Math.cos(((r ?? 0) * Math.PI) / 180));
  return Number((nominalDepth * cosTilt).toFixed(3));
}
