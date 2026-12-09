export type AmplitudeBeamOption = 'combined' | 'beam1' | 'beam2' | 'beam3' | 'beam4';

export type AmplitudePaletteKey = 'viridis' | 'plasma' | 'inferno' | 'ylgnbu' | 'cividis';

export interface AmplitudePaletteDef {
  key: AmplitudePaletteKey;
  label: string;
  colors: string[];
}

export const AMPLITUDE_PALETTES: AmplitudePaletteDef[] = [
  {
    key: 'viridis',
    label: 'Viridis (Sequential)',
    colors: ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
  },
  {
    key: 'plasma',
    label: 'Plasma (Sequential)',
    colors: ['#0d0887', '#46039f', '#7201a8', '#9c179e', '#bd3786', '#d8576b', '#ed7953', '#fb9f3a', '#fdca26', '#f0f921'],
  },
  {
    key: 'inferno',
    label: 'Inferno (Sequential)',
    colors: ['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f7d13d', '#fcffa4'],
  },
  {
    key: 'ylgnbu',
    label: 'YlGnBu (Oceanic)',
    colors: ['#ffffd9', '#edf8b1', '#c7e9b4', '#7fcdbb', '#41b6c4', '#1d91c0', '#225ea8', '#253494', '#081d58'],
  },
  {
    key: 'cividis',
    label: 'Cividis (Colorblind-Safe)',
    colors: ['#00204d', '#00336f', '#39486b', '#575c6d', '#707173', '#8a8779', '#a69d75', '#c4b56c', '#e4cf5b', '#ffea46'],
  },
];

export interface AmplitudeDetectionResult {
  hasAmplitude: boolean;
  unit: string;
  availableBeams: { label: string; value: AmplitudeBeamOption }[];
}

function parseStrictFinite(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || val === 'N/A' || val === 'NA' || val === 'null' || val === '—') {
    return null;
  }
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

/**
 * Extracts raw acoustic amplitude for a given row, bin number, and beam option.
 * Preserves valid 0 values and returns null for missing/invalid values.
 */
export function extractRowBinAmplitude(
  row: any,
  bin: number,
  beam: AmplitudeBeamOption = 'combined'
): number | null {
  if (!row || typeof row !== 'object') return null;

  const rowBin = row.bin != null ? Number(row.bin) : row.cell != null ? Number(row.cell) : null;
  const isThisRowBin = rowBin === bin;

  const pickFirst = (keys: string[]): number | null => {
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(row, k)) {
        const parsed = parseStrictFinite(row[k]);
        if (parsed !== null) return parsed;
      }
    }
    return null;
  };

  if (beam !== 'combined') {
    const bNum = beam.replace('beam', '');
    if (isThisRowBin) {
      const rowVal = pickFirst([
        `amp_b${bNum}`,
        `amp_beam${bNum}`,
        `beam${bNum}_amp`,
        `beam_${bNum}_amp`,
        `amplitude_b${bNum}`,
        `amplitude_beam${bNum}`,
        `echo_b${bNum}`,
        `amp${bNum}`,
      ]);
      if (rowVal !== null) return rowVal;
    }
    return pickFirst([
      `bin_${bin}_amp_b${bNum}`,
      `bin_${bin}_amplitude_b${bNum}`,
      `bin_${bin}_amp_beam${bNum}`,
      `bin_${bin}_amplitude_beam${bNum}`,
      `bin_${bin}_beam${bNum}_amp`,
      `bin_${bin}_echo_b${bNum}`,
      `bin${bin}_amp_b${bNum}`,
      `amp_b${bNum}_bin_${bin}`,
      `beam${bNum}_bin_${bin}_amp`,
    ]);
  }

  if (isThisRowBin) {
    const rowVal = pickFirst(['amplitude', 'amp', 'echo', 'echo_intensity', 'intensity']);
    if (rowVal !== null) return rowVal;
  }

  const combined = pickFirst([
    `bin_${bin}_amplitude`,
    `bin${bin}_amplitude`,
    `bin_${bin}_amp`,
    `bin${bin}_amp`,
    `amp_bin_${bin}`,
    `amp_bin${bin}`,
    `bin_${bin}_echo`,
    `bin_${bin}_echo_intensity`,
    `echo_bin_${bin}`,
    `amp#${bin}`,
    `amp_${bin}`,
  ]);
  if (combined !== null) return combined;

  // If only per-beam amplitude exists for this bin, compute exact arithmetic mean of available beams
  const beamVals: number[] = [];
  for (let b = 1; b <= 4; b++) {
    const v = extractRowBinAmplitude(row, bin, `beam${b}` as AmplitudeBeamOption);
    if (v !== null) beamVals.push(v);
  }
  if (beamVals.length > 0) {
    const avg = beamVals.reduce((acc, v) => acc + v, 0) / beamVals.length;
    return Number(avg.toFixed(2));
  }

  return null;
}

/**
 * Inspects a dataset to determine whether real amplitude data exists,
 * which beam options are supported by the actual columns, and the source unit.
 */
export function detectDatasetAmplitudeSupport(
  rows: any[],
  bins: number[]
): AmplitudeDetectionResult {
  if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(bins) || bins.length === 0) {
    return { hasAmplitude: false, unit: 'counts', availableBeams: [] };
  }

  const sampleLimit = Math.min(rows.length, 40);
  let unit = 'counts';
  for (let i = 0; i < sampleLimit; i++) {
    const u = rows[i]?.amplitude_unit || rows[i]?.amp_unit;
    if (typeof u === 'string' && u.trim().length > 0) {
      unit = u.trim();
      break;
    }
  }

  const beamFlags: Record<AmplitudeBeamOption, boolean> = {
    combined: false,
    beam1: false,
    beam2: false,
    beam3: false,
    beam4: false,
  };

  for (let i = 0; i < sampleLimit; i++) {
    const row = rows[i];
    for (const bin of bins) {
      if (!beamFlags.combined && extractRowBinAmplitude(row, bin, 'combined') !== null) {
        beamFlags.combined = true;
      }
      for (let b = 1; b <= 4; b++) {
        const key = `beam${b}` as AmplitudeBeamOption;
        if (!beamFlags[key] && extractRowBinAmplitude(row, bin, key) !== null) {
          beamFlags[key] = true;
        }
      }
    }
  }

  const hasPerBeam = beamFlags.beam1 || beamFlags.beam2 || beamFlags.beam3 || beamFlags.beam4;
  const hasAmplitude = beamFlags.combined || hasPerBeam;

  const availableBeams: { label: string; value: AmplitudeBeamOption }[] = [];
  if (hasAmplitude) {
    availableBeams.push({
      label: hasPerBeam ? 'All Beams (Mean)' : 'Combined / Default',
      value: 'combined',
    });
    if (beamFlags.beam1) availableBeams.push({ label: 'Beam 1', value: 'beam1' });
    if (beamFlags.beam2) availableBeams.push({ label: 'Beam 2', value: 'beam2' });
    if (beamFlags.beam3) availableBeams.push({ label: 'Beam 3', value: 'beam3' });
    if (beamFlags.beam4) availableBeams.push({ label: 'Beam 4', value: 'beam4' });
  }

  return { hasAmplitude, unit, availableBeams };
}
