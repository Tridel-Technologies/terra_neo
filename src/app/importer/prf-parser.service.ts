import { Injectable } from '@angular/core';

export interface PrfDeploymentInfo {
  serialNumber: string;
  firmwareVersion: string;
  headSerial: string;
  headFrequencyKhz: number;
  deploymentName: string;
  coordSystem: 'ENU' | 'XYZ' | 'BEAM';
  nBins: number;
  binInterval: number;
  blankSpace: number;
  profileIntervalSec: number;
  avgIntervalSec: number;
  salinityPpt: number;
  waveEnabled: boolean;
  waveIntervalSec: number;
  waveNSamples: number;
  waveSamplingRateHz: number;
  waveCellSize: number;
  currentRecordCount: number;
  waveBurstCount: number;
  waveSampleCount: number;
  hasWaveData: boolean;
}

export interface PrfWaveRecord {
  fileName: string;
  datetime: string;
  date: string;
  hm0: number | null;
  h3: number | null;
  h10: number | null;
  hmax: number | null;
  hmean: number | null;
  tp: number | null;
  tm01: number | null;
  tm02: number | null;
  tz: number | null;
  peak_frequency: number | null;
  peak_direction: number | null;
  mean_direction: number | null;
  directional_spread: number | null;
  mean_pressure: number | null;
  water_depth: number | null;
  current_speed: number | null;
  current_direction: number | null;
  temperature: number | null;
  battery: number | null;
  heading: number | null;
  pitch: number | null;
  roll: number | null;
  sample_count: number;
  is_valid: boolean;
  error_code: number;
  frequency_bins: number[];
  energy_spectrum: number[];
  direction_spectrum: number[];
}

export interface PrfParseResult {
  metadata: PrfDeploymentInfo;
  currentRows: any[];
  waveData: PrfWaveRecord[];
}

interface RawWaveBurst {
  datetime: string;
  battery: number;
  soundSpeed: number;
  heading: number;
  pitch: number;
  roll: number;
  temperature: number;
  expectedSamples: number;
  p: number[];
  ast: number[];
  b1: number[];
  b2: number[];
  b3: number[];
}

@Injectable({
  providedIn: 'root',
})
export class PrfParserService {
  /**
   * Decodes a Nortek Aquadopp Profiler (.prf) binary file:
   * - Instrument & deployment configuration (0x05, 0x04, 0x00)
   * - Current profiles (0x21) with U/V/W, speed/direction, amplitude, sound speed
   * - Wave bursts (0x31, 0x30) processed using PUV spectral & directional analysis
   */
  parsePrfBuffer(
    buffer: ArrayBuffer,
    fileName: string,
    options?: { mountingHeight?: number; orientation?: 'downward' | 'upward' },
  ): PrfParseResult {
    const view = new DataView(buffer);
    const len = buffer.byteLength;
    const bcd = (b: number): number => (b >> 4) * 10 + (b & 0x0f);
    const readAscii = (start: number, count: number): string => {
      let out = '';
      for (let i = 0; i < count && start + i < len; i++) {
        const ch = view.getUint8(start + i);
        if (ch === 0) break;
        out += String.fromCharCode(ch);
      }
      return out.trim();
    };

    const verifyChecksum = (offset: number, sizeBytes: number): boolean => {
      if (sizeBytes < 6 || offset + sizeBytes > len) return false;
      let sum = 0xb58c;
      for (let i = 0; i < sizeBytes - 2; i += 2) {
        sum = (sum + view.getUint16(offset + i, true)) & 0xffff;
      }
      return sum === view.getUint16(offset + sizeBytes - 2, true);
    };

    let serialNumber = '';
    let firmwareVersion = '';
    let headSerial = '';
    let headFrequencyKhz = 600;
    let transMatrix: number[] | null = null;

    let nBins = 0;
    let coordSystemCode = 0; // 0=ENU, 1=XYZ, 2=BEAM
    let binLength = 0;
    let t2BlankCount = 0;
    let profileIntervalSec = 60;
    let avgIntervalSec = 10;
    let deploymentName = '';
    let salinityPpt = 35;
    let waveIntervalSec = 0;
    let waveCellSize = 0;
    let waveEnabled = false;
    let waveNSamples = 0;
    let waveSamplingRateHz = 1;

    const currentRows: any[] = [];
    const rawBursts: RawWaveBurst[] = [];
    let currentBurst: RawWaveBurst | null = null;
    let waveSampleCount = 0;

    let offset = 0;
    while (offset <= len - 4) {
      if (view.getUint8(offset) !== 0xa5) {
        offset++;
        continue;
      }

      const id = view.getUint8(offset + 1);
      const sizeWords = view.getUint16(offset + 2, true);
      const sizeBytes = sizeWords * 2;

      if (
        sizeBytes < 6 ||
        offset + sizeBytes > len ||
        !verifyChecksum(offset, sizeBytes)
      ) {
        offset++;
        continue;
      }

      if (id === 0x05 && sizeBytes >= 46) {
        // Hardware Configuration
        serialNumber = readAscii(offset + 4, 14);
        firmwareVersion = readAscii(offset + 42, 4);
      } else if (id === 0x04 && sizeBytes >= 48) {
        // Head Configuration: 3x3 Transformation Matrix starts at byte offset 30 (int16 / 4096)
        headFrequencyKhz = view.getUint16(offset + 6, true) || 600;
        headSerial = readAscii(offset + 10, 12);
        transMatrix = [];
        for (let i = 0; i < 9; i++) {
          transMatrix.push(view.getInt16(offset + 30 + i * 2, true) / 4096.0);
        }
      } else if (id === 0x00 && sizeBytes >= 460) {
        // User Configuration
        t2BlankCount = view.getUint16(offset + 6, true);
        avgIntervalSec = view.getUint16(offset + 16, true);
        coordSystemCode = view.getUint16(offset + 32, true);
        nBins = view.getUint16(offset + 34, true);
        binLength = view.getUint16(offset + 36, true);
        profileIntervalSec = view.getUint16(offset + 38, true);
        deploymentName = readAscii(offset + 40, 8);
        waveIntervalSec = view.getUint16(offset + 54, true);
        salinityPpt = Number(
          (view.getUint16(offset + 74, true) * 0.1).toFixed(1),
        );
        waveCellSize = Number(
          (view.getUint16(offset + 414, true) * 0.01).toFixed(2),
        );
        const waveMode = view.getUint16(offset + 442, true);
        waveEnabled = (waveMode & 0x02) !== 0 || waveIntervalSec > 0;
        waveNSamples = view.getUint16(offset + 446, true);
        const rawRate = view.getUint16(offset + 452, true);
        waveSamplingRateHz = rawRate > 0 ? Math.max(1, Math.round(10 / rawRate)) : 1;
      } else if (id === 0x21 && sizeBytes >= 32) {
        // Aquadopp Profiler Current Profile Data
        const binCount = nBins > 0 ? nBins : Math.floor((sizeBytes - 32) / 9);
        if (binCount <= 0 || 30 + binCount * 9 + 2 > sizeBytes) {
          offset += sizeBytes;
          continue;
        }

        const isoTimestamp = this.parseBcdTimestamp(view, offset + 4, bcd);
        if (!isoTimestamp) {
          offset += sizeBytes;
          continue;
        }

        const errorCode = view.getUint16(offset + 10, true);
        const battery = Number(
          (view.getUint16(offset + 14, true) * 0.1).toFixed(2),
        );
        const soundSpeed = Number(
          (view.getUint16(offset + 16, true) * 0.1).toFixed(1),
        );
        const heading = Number(
          (view.getInt16(offset + 18, true) * 0.1).toFixed(2),
        );
        const pitch = Number(
          (view.getInt16(offset + 20, true) * 0.1).toFixed(2),
        );
        const roll = Number(
          (view.getInt16(offset + 22, true) * 0.1).toFixed(2),
        );
        const pMSB = view.getUint8(offset + 24);
        const statusCode = view.getUint8(offset + 25);
        const pLSW = view.getUint16(offset + 26, true);
        const pressure = Number((((pMSB << 16) | pLSW) * 0.001).toFixed(4));
        const temperature = Number(
          (view.getInt16(offset + 28, true) * 0.01).toFixed(2),
        );

        const row: any = {
          fileName,
          type: 'awac',
          datetime: isoTimestamp,
          date: isoTimestamp,
          battery,
          sound_speed: soundSpeed,
          heading,
          pitch,
          roll,
          pressure,
          temperature,
          error_code: errorCode,
          status_code: statusCode,
          lat: null,
          lon: null,
          high_water_level: 0,
        };

        const velBase = offset + 30;
        const ampBase = velBase + binCount * 6;
        const hRad = ((heading - 90) * Math.PI) / 180;
        const pRad = (pitch * Math.PI) / 180;
        const rRad = (roll * Math.PI) / 180;

        for (let b = 0; b < binCount; b++) {
          const raw1 = view.getInt16(velBase + b * 2, true);
          const raw2 = view.getInt16(velBase + binCount * 2 + b * 2, true);
          const raw3 = view.getInt16(velBase + binCount * 4 + b * 2, true);

          const amp1 = view.getUint8(ampBase + b);
          const amp2 = view.getUint8(ampBase + binCount + b);
          const amp3 = view.getUint8(ampBase + binCount * 2 + b);
          const avgAmp = Math.round((amp1 + amp2 + amp3) / 3);
          row[`bin_${b + 1}_amplitude`] = avgAmp;

          if (raw1 === -32768 || raw2 === -32768) {
            row[`bin_${b + 1}_speed`] = null;
            row[`bin_${b + 1}_direction`] = null;
            row[`bin_${b + 1}_u`] = null;
            row[`bin_${b + 1}_v`] = null;
            row[`bin_${b + 1}_w`] = null;
            continue;
          }

          let v1 = raw1 * 0.001;
          let v2 = raw2 * 0.001;
          let v3 = raw3 === -32768 ? 0 : raw3 * 0.001;

          if (coordSystemCode === 2 && transMatrix) {
            const x =
              transMatrix[0] * v1 + transMatrix[1] * v2 + transMatrix[2] * v3;
            const y =
              transMatrix[3] * v1 + transMatrix[4] * v2 + transMatrix[5] * v3;
            const z =
              transMatrix[6] * v1 + transMatrix[7] * v2 + transMatrix[8] * v3;
            v1 = x;
            v2 = y;
            v3 = z;
          }

          let east = v1;
          let north = v2;
          let up = v3;
          if (coordSystemCode === 1 || coordSystemCode === 2) {
            [east, north, up] = this.xyzToEnu(v1, v2, v3, hRad, pRad, rRad);
          }

          const speed = Math.sqrt(east * east + north * north);
          const direction =
            (((Math.atan2(east, north) * 180) / Math.PI + 360) % 360);

          row[`bin_${b + 1}_u`] = Number(east.toFixed(3));
          row[`bin_${b + 1}_v`] = Number(north.toFixed(3));
          row[`bin_${b + 1}_w`] = Number(up.toFixed(3));
          row[`bin_${b + 1}_speed`] = Number(speed.toFixed(3));
          row[`bin_${b + 1}_direction`] = Number(direction.toFixed(2));
        }

        currentRows.push(row);
      } else if (id === 0x31 && sizeBytes >= 60) {
        // Wave Burst Header
        const isoTimestamp = this.parseBcdTimestamp(view, offset + 4, bcd);
        if (isoTimestamp) {
          currentBurst = {
            datetime: isoTimestamp,
            expectedSamples: view.getUint16(offset + 10, true),
            battery: Number(
              (view.getUint16(offset + 14, true) * 0.1).toFixed(2),
            ),
            soundSpeed: Number(
              (view.getUint16(offset + 16, true) * 0.1).toFixed(1),
            ),
            heading: Number(
              (view.getInt16(offset + 18, true) * 0.1).toFixed(2),
            ),
            pitch: Number(
              (view.getInt16(offset + 20, true) * 0.1).toFixed(2),
            ),
            roll: Number((view.getInt16(offset + 22, true) * 0.1).toFixed(2)),
            temperature: Number(
              (view.getInt16(offset + 28, true) * 0.01).toFixed(2),
            ),
            p: [],
            ast: [],
            b1: [],
            b2: [],
            b3: [],
          };
          rawBursts.push(currentBurst);
        }
      } else if (id === 0x30 && sizeBytes >= 24 && currentBurst) {
        // Wave Sample Data
        currentBurst.p.push(view.getUint16(offset + 4, true) * 0.001);
        currentBurst.ast.push(view.getUint16(offset + 6, true) * 0.001);
        currentBurst.b1.push(view.getInt16(offset + 10, true) * 0.001);
        currentBurst.b2.push(view.getInt16(offset + 12, true) * 0.001);
        currentBurst.b3.push(view.getInt16(offset + 14, true) * 0.001);
        waveSampleCount++;
      }

      offset += sizeBytes;
    }

    const { binInterval, blankSpace } = this.computeGeometry(
      headFrequencyKhz,
      binLength,
      t2BlankCount,
    );

    const mountingHeight = options?.mountingHeight ?? 0.5;
    const waveData = rawBursts.map((burst) =>
      this.processWaveBurst(
        burst,
        fileName,
        transMatrix,
        waveSamplingRateHz,
        mountingHeight,
      ),
    );

    const coordSystem: 'ENU' | 'XYZ' | 'BEAM' =
      coordSystemCode === 1 ? 'XYZ' : coordSystemCode === 2 ? 'BEAM' : 'ENU';

    return {
      metadata: {
        serialNumber,
        firmwareVersion,
        headSerial,
        headFrequencyKhz,
        deploymentName,
        coordSystem,
        nBins,
        binInterval,
        blankSpace,
        profileIntervalSec,
        avgIntervalSec,
        salinityPpt,
        waveEnabled: waveEnabled || rawBursts.length > 0,
        waveIntervalSec,
        waveNSamples,
        waveSamplingRateHz,
        waveCellSize,
        currentRecordCount: currentRows.length,
        waveBurstCount: rawBursts.length,
        waveSampleCount,
        hasWaveData: waveData.length > 0,
      },
      currentRows,
      waveData,
    };
  }

  private computeGeometry(
    freqKhz: number,
    binLength: number,
    t2BlankCount: number,
  ): { binInterval: number; blankSpace: number } {
    const csCoefs: Record<number, number> = {
      2000: 0.0239,
      1000: 0.0478,
      600: 0.0797,
      400: 0.1195,
    };
    const csFactor = csCoefs[freqKhz] ?? 47.82 / (freqKhz || 600);
    const cos25 = Math.cos((25 * Math.PI) / 180);
    const binInterval =
      binLength > 0
        ? Number((((binLength / 256) * csFactor * cos25)).toFixed(2))
        : 0;
    const blankSpace =
      t2BlankCount > 0
        ? Number((t2BlankCount * (8.22 / (freqKhz || 600))).toFixed(2))
        : 0;
    return { binInterval, blankSpace };
  }

  private parseBcdTimestamp(
    view: DataView,
    start: number,
    bcd: (b: number) => number,
  ): string | null {
    const minute = bcd(view.getUint8(start));
    const second = bcd(view.getUint8(start + 1));
    const day = bcd(view.getUint8(start + 2));
    const hour = bcd(view.getUint8(start + 3));
    const year = 2000 + bcd(view.getUint8(start + 4));
    const month = bcd(view.getUint8(start + 5));
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const dt = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    return isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  private xyzToEnu(
    x: number,
    y: number,
    z: number,
    hRad: number,
    pRad: number,
    rRad: number,
  ): [number, number, number] {
    const ch = Math.cos(hRad);
    const sh = -Math.sin(hRad);
    const cp = Math.cos(pRad);
    const sp = Math.sin(pRad);
    const cr = Math.cos(rRad);
    const sr = Math.sin(rRad);

    const east =
      ch * cp * x +
      (ch * sp * sr - sh * cr) * y +
      (ch * sp * cr + sh * sr) * z;
    const north =
      sh * cp * x +
      (sh * sp * sr + ch * cr) * y +
      (sh * sp * cr - ch * sr) * z;
    const up = -sp * x + cp * sr * y + cp * cr * z;
    return [east, north, up];
  }

  /**
   * Processes a single wave burst using the PUV (Pressure-Velocity) spectral method.
   */
  private processWaveBurst(
    burst: RawWaveBurst,
    fileName: string,
    transMatrix: number[] | null,
    fs: number,
    sensorHeight: number,
  ): PrfWaveRecord {
    const n = burst.p.length;
    const meanPressure =
      n > 0 ? Number((burst.p.reduce((a, b) => a + b, 0) / n).toFixed(3)) : 0;

    const baseRecord: PrfWaveRecord = {
      fileName,
      datetime: burst.datetime,
      date: burst.datetime,
      hm0: null,
      h3: null,
      h10: null,
      hmax: null,
      hmean: null,
      tp: null,
      tm01: null,
      tm02: null,
      tz: null,
      peak_frequency: null,
      peak_direction: null,
      mean_direction: null,
      directional_spread: null,
      mean_pressure: meanPressure,
      water_depth: null,
      current_speed: null,
      current_direction: null,
      temperature: burst.temperature,
      battery: burst.battery,
      heading: burst.heading,
      pitch: burst.pitch,
      roll: burst.roll,
      sample_count: n,
      is_valid: false,
      error_code: 0,
      frequency_bins: [],
      energy_spectrum: [],
      direction_spectrum: [],
    };

    if (n < 256 || meanPressure <= 0.1) {
      baseRecord.error_code = n < 256 ? 1 : 287;
      return baseRecord;
    }

    const g = 9.81;
    const rho = 1025.0;
    const fMin = 0.02;
    const fMax = 0.49;
    const kpMin = 0.1;

    const head = burst.p.map((p) => (p * 10000) / (rho * g));
    const meanHead = head.reduce((a, b) => a + b, 0) / n;
    const waterDepth = meanHead + sensorHeight;
    baseRecord.water_depth = Number(waterDepth.toFixed(3));

    // Transform Beam -> XYZ -> ENU orbital velocities
    const hRad = ((burst.heading - 90) * Math.PI) / 180;
    const pRad = (burst.pitch * Math.PI) / 180;
    const rRad = (burst.roll * Math.PI) / 180;
    const M = transMatrix || [
      1.5774, -0.7891, -0.7891, 0, -1.3662, 1.3662, 0.3677, 0.3677, 0.3677,
    ];

    const u: number[] = new Array(n);
    const v: number[] = new Array(n);
    let sumU = 0;
    let sumV = 0;
    for (let i = 0; i < n; i++) {
      const b1 = burst.b1[i];
      const b2 = burst.b2[i];
      const b3 = burst.b3[i];
      const x = M[0] * b1 + M[1] * b2 + M[2] * b3;
      const y = M[3] * b1 + M[4] * b2 + M[5] * b3;
      const z = M[6] * b1 + M[7] * b2 + M[8] * b3;
      const [east, north] = this.xyzToEnu(x, y, z, hRad, pRad, rRad);
      u[i] = east;
      v[i] = north;
      sumU += east;
      sumV += north;
    }

    const meanU = sumU / n;
    const meanV = sumV / n;
    baseRecord.current_speed = Number(
      Math.sqrt(meanU * meanU + meanV * meanV).toFixed(3),
    );
    baseRecord.current_direction = Number(
      (((Math.atan2(meanU, meanV) * 180) / Math.PI + 360) % 360).toFixed(2),
    );

    // Welch PSD and Cross-Spectral Density (nperseg = 256, noverlap = 128)
    const spp = this.welchCSD(head, head, fs, 256, 128);
    const suu = this.welchCSD(u, u, fs, 256, 128);
    const svv = this.welchCSD(v, v, fs, 256, 128);
    const spu = this.welchCSD(head, u, fs, 256, 128);
    const spv = this.welchCSD(head, v, fs, 256, 128);
    const df = spp.freq[1] - spp.freq[0];

    const freqBins: number[] = [];
    const energySpec: number[] = [];
    const dirSpec: number[] = [];

    let m0 = 0;
    let m1 = 0;
    let m2 = 0;
    let maxEnergy = -1;
    let fp = 0;
    let peakDir = 0;
    let peakSpread = 0;
    let sumEast = 0;
    let sumNorth = 0;

    for (let i = 0; i < spp.freq.length; i++) {
      const f = spp.freq[i];
      if (f < fMin || f > fMax) continue;

      const k = this.solveDispersion(f, waterDepth);
      const kp = Math.cosh(k * sensorHeight) / Math.cosh(k * waterDepth);
      if (kp < kpMin) continue;

      const sEta = spp.re[i] / (kp * kp);
      if (!isFinite(sEta) || sEta < 0) continue;

      m0 += sEta * df;
      m1 += f * sEta * df;
      m2 += f * f * sEta * df;

      const denom = Math.sqrt(
        Math.max(1e-12, spp.re[i] * (suu.re[i] + svv.re[i])),
      );
      const a1 = spu.re[i] / denom;
      const b1 = spv.re[i] / denom;
      const dirFrom = (((Math.atan2(a1, b1) * 180) / Math.PI + 180) + 360) % 360;
      const r1 = Math.min(1, Math.sqrt(a1 * a1 + b1 * b1));
      const spread = (Math.sqrt(Math.max(0, 2 * (1 - r1))) * 180) / Math.PI;

      sumEast += a1 * sEta;
      sumNorth += b1 * sEta;

      freqBins.push(Number(f.toFixed(4)));
      energySpec.push(Number(sEta.toFixed(6)));
      dirSpec.push(Number(dirFrom.toFixed(2)));

      if (sEta > maxEnergy) {
        maxEnergy = sEta;
        fp = f;
        peakDir = dirFrom;
        peakSpread = spread;
      }
    }

    if (m0 <= 0 || m1 <= 0 || m2 <= 0 || fp <= 0 || freqBins.length < 2) {
      baseRecord.error_code = 2;
      return baseRecord;
    }

    const hm0 = 4 * Math.sqrt(m0);
    const tp = 1 / fp;
    const tm01 = m0 / m1;
    const tm02 = Math.sqrt(m0 / m2);
    const meanDir =
      (((Math.atan2(sumEast, sumNorth) * 180) / Math.PI + 180) + 360) % 360;

    // Reconstruct surface elevation time series for zero-upcrossing H3, H10, Hmax, Hmean, Tz
    const td = this.timeDomainWaveStats(
      head,
      fs,
      waterDepth,
      sensorHeight,
      fMin,
      fMax,
      kpMin,
    );

    return {
      ...baseRecord,
      hm0: Number(hm0.toFixed(3)),
      h3: td ? td.h3 : Number(hm0.toFixed(3)),
      h10: td ? td.h10 : Number((hm0 * 1.27).toFixed(3)),
      hmax: td ? td.hmax : Number((hm0 * 1.65).toFixed(3)),
      hmean: td ? td.hmean : Number((hm0 * 0.63).toFixed(3)),
      tp: Number(tp.toFixed(2)),
      tm01: Number(tm01.toFixed(2)),
      tm02: Number(tm02.toFixed(2)),
      tz: td ? td.tz : Number(tm02.toFixed(2)),
      peak_frequency: Number(fp.toFixed(4)),
      peak_direction: Number(peakDir.toFixed(2)),
      mean_direction: Number(meanDir.toFixed(2)),
      directional_spread: Number(peakSpread.toFixed(2)),
      is_valid: true,
      error_code: 0,
      frequency_bins: freqBins,
      energy_spectrum: energySpec,
      direction_spectrum: dirSpec,
    };
  }

  private timeDomainWaveStats(
    head: number[],
    fs: number,
    waterDepth: number,
    sensorHeight: number,
    fMin: number,
    fMax: number,
    kpMin: number,
  ): { h3: number; h10: number; hmax: number; hmean: number; tz: number } | null {
    // Pad/slice to power of 2 (1024)
    const pow2 = Math.pow(2, Math.floor(Math.log2(head.length)));
    if (pow2 < 256) return null;
    const detrended = this.detrendLinear(head.slice(0, pow2));
    const re = Float64Array.from(detrended);
    const im = new Float64Array(pow2);
    this.fft(re, im, false);

    for (let i = 0; i < pow2; i++) {
      const freqIdx = i <= pow2 / 2 ? i : pow2 - i;
      const f = (freqIdx * fs) / pow2;
      if (f < fMin || f > fMax) {
        re[i] = 0;
        im[i] = 0;
      } else {
        const k = this.solveDispersion(f, waterDepth);
        const kp = Math.cosh(k * sensorHeight) / Math.cosh(k * waterDepth);
        if (kp < kpMin) {
          re[i] = 0;
          im[i] = 0;
        } else {
          re[i] /= kp;
          im[i] /= kp;
        }
      }
    }

    this.fft(re, im, true);

    // Zero-upcrossing analysis on reconstructed surface elevation eta = re
    const crossings: number[] = [];
    for (let i = 1; i < pow2; i++) {
      if (re[i - 1] <= 0 && re[i] > 0) {
        const frac = -re[i - 1] / (re[i] - re[i - 1] || 1e-12);
        crossings.push(i - 1 + frac);
      }
    }

    if (crossings.length < 3) return null;

    const heights: number[] = [];
    const periods: number[] = [];
    for (let c = 0; c < crossings.length - 1; c++) {
      const iStart = Math.floor(crossings[c]);
      const iEnd = Math.ceil(crossings[c + 1]);
      let maxV = -Infinity;
      let minV = Infinity;
      for (let i = iStart; i <= iEnd && i < pow2; i++) {
        if (re[i] > maxV) maxV = re[i];
        if (re[i] < minV) minV = re[i];
      }
      if (isFinite(maxV) && isFinite(minV)) {
        heights.push(maxV - minV);
        periods.push((crossings[c + 1] - crossings[c]) / fs);
      }
    }

    if (heights.length === 0) return null;

    const sorted = [...heights].sort((a, b) => b - a);
    const n3 = Math.max(1, Math.round(sorted.length / 3));
    const n10 = Math.max(1, Math.round(sorted.length / 10));

    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

    return {
      h3: Number(avg(sorted.slice(0, n3)).toFixed(3)),
      h10: Number(avg(sorted.slice(0, n10)).toFixed(3)),
      hmax: Number(sorted[0].toFixed(3)),
      hmean: Number(avg(sorted).toFixed(3)),
      tz: Number(avg(periods).toFixed(2)),
    };
  }

  private solveDispersion(f: number, h: number): number {
    const g = 9.81;
    const w2 = (2 * Math.PI * f) ** 2;
    let lo = 0;
    let hi = 10;
    for (let it = 0; it < 45; it++) {
      const mid = (lo + hi) / 2;
      if (g * mid * Math.tanh(mid * h) < w2) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  private detrendLinear(arr: number[]): number[] {
    const n = arr.length;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < n; i++) {
      sx += i;
      sy += arr[i];
      sxx += i * i;
      sxy += i * arr[i];
    }
    const denom = n * sxx - sx * sx;
    const slope = denom ? (n * sxy - sx * sy) / denom : 0;
    const intercept = (sy - slope * sx) / n;
    return arr.map((y, i) => y - (intercept + slope * i));
  }

  private welchCSD(
    x: number[],
    y: number[],
    fs: number,
    nperseg: number,
    noverlap: number,
  ): { re: Float64Array; im: Float64Array; freq: number[] } {
    const step = nperseg - noverlap;
    const win = Array.from(
      { length: nperseg },
      (_, i) => 0.5 * (1 - Math.cos((2 * Math.PI * i) / (nperseg - 1))),
    );
    const winPow = win.reduce((a, w) => a + w * w, 0);
    const nFreq = nperseg / 2 + 1;
    const reSum = new Float64Array(nFreq);
    const imSum = new Float64Array(nFreq);
    let kSeg = 0;

    for (let start = 0; start + nperseg <= x.length; start += step) {
      const sx = this.detrendLinear(x.slice(start, start + nperseg)).map(
        (val, i) => val * win[i],
      );
      const sy = this.detrendLinear(y.slice(start, start + nperseg)).map(
        (val, i) => val * win[i],
      );
      const rX = Float64Array.from(sx);
      const iX = new Float64Array(nperseg);
      const rY = Float64Array.from(sy);
      const iY = new Float64Array(nperseg);
      this.fft(rX, iX, false);
      this.fft(rY, iY, false);

      for (let f = 0; f < nFreq; f++) {
        const scale =
          f === 0 || f === nperseg / 2 ? 1 / (fs * winPow) : 2 / (fs * winPow);
        reSum[f] += (rX[f] * rY[f] + iX[f] * iY[f]) * scale;
        imSum[f] += (iX[f] * rY[f] - rX[f] * iY[f]) * scale;
      }
      kSeg++;
    }

    if (kSeg > 0) {
      for (let f = 0; f < nFreq; f++) {
        reSum[f] /= kSeg;
        imSum[f] /= kSeg;
      }
    }

    return {
      re: reSum,
      im: imSum,
      freq: Array.from({ length: nFreq }, (_, i) => (i * fs) / nperseg),
    };
  }

  private fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }

    for (let len = 2; len <= n; len <<= 1) {
      const ang = ((inverse ? 2 : -2) * Math.PI) / len;
      const wlenR = Math.cos(ang);
      const wlenI = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let wR = 1;
        let wI = 0;
        for (let j = 0; j < len / 2; j++) {
          const uR = re[i + j];
          const uI = im[i + j];
          const vR = re[i + j + len / 2] * wR - im[i + j + len / 2] * wI;
          const vI = re[i + j + len / 2] * wI + im[i + j + len / 2] * wR;
          re[i + j] = uR + vR;
          im[i + j] = uI + vI;
          re[i + j + len / 2] = uR - vR;
          im[i + j + len / 2] = uI - vI;
          const nR = wR * wlenR - wI * wlenI;
          wI = wR * wlenI + wI * wlenR;
          wR = nR;
        }
      }
    }

    if (inverse) {
      for (let i = 0; i < n; i++) {
        re[i] /= n;
        im[i] /= n;
      }
    }
  }
}
