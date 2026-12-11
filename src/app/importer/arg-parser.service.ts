import { Injectable } from '@angular/core';

export interface ArgDeploymentInfo {
  serialNumber: string;
  instrumentModel: string;
  firmwareVersion: string;
  dspVersion: string;
  boardRev: string;
  configDate: string;
  deploymentName: string;
  orientation: 'upward' | 'downward';
  coordSystem: 'ENU' | 'XYZ' | 'BEAM';
  nBins: number;
  binInterval: number;
  blankSpace: number;
  nPings: number;
  pressOffsetDbar: number;
  pressScaleDbarPerCount: number;
  pressScale2: number;
  recordLengthBytes: number;
}

export interface ArgParseSummary {
  totalBytes: number;
  headerBytes: number;
  totalRecordsFound: number;
  validRecords: number;
  invalidRecords: number;
  skippedRecords: number;
  diagnosticBlocksSkipped: number;
  checksumErrors: number;
  truncatedTailBytes: number;
  warnings: string[];
}

export interface ArgParseResult {
  metadata: ArgDeploymentInfo;
  summary: ArgParseSummary;
  currentRows: any[];
  availableColumns: string[];
}

@Injectable({
  providedIn: 'root',
})
export class ArgParserService {
  private static readonly FILE_HEADER_SIZE = 418;
  private static readonly ADCM_CONF_TYPE = 0x40;
  private static readonly ADCM_OPER_TYPE = 0x41;
  private static readonly USER_SETUP_TYPE = 0x42;
  private static readonly SYNC_BYTE_0 = 0xb0;
  private static readonly CHECKSUM_SEED = 0xa5;
  private static readonly SONTEK_EPOCH_MS = Date.UTC(1980, 0, 1);
  private static readonly MIN_VALID_UTC_MS = Date.UTC(1990, 0, 1);
  private static readonly MAX_VALID_UTC_MS = Date.UTC(2100, 0, 1);
  private static readonly INVALID_INT16_POS = 32767;
  private static readonly INVALID_INT16_NEG = -32768;

  /**
   * Parses and validates a SonTek Argonaut (.arg) binary file buffer.
   */
  parseArgBuffer(buffer: ArrayBuffer, fileName: string): ArgParseResult {
    if (!buffer || buffer.byteLength === 0) {
      throw new Error(`Argonaut file "${fileName}" is empty.`);
    }
    if (buffer.byteLength < ArgParserService.FILE_HEADER_SIZE) {
      throw new Error(
        `Argonaut file "${fileName}" is truncated (${buffer.byteLength} bytes; expected at least ${ArgParserService.FILE_HEADER_SIZE}-byte header).`
      );
    }

    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const metadata = this.parseHeader(view, bytes, fileName);
    return this.decodeRecords(view, bytes, metadata, fileName);
  }

  /**
   * Decodes the 418-byte SonTek Argonaut File Header:
   * - AdcmConf (96 bytes, 0x40)
   * - AdcmOper (64 bytes, 0x41)
   * - UserSetup (258 bytes, 0x42)
   */
  private parseHeader(view: DataView, bytes: Uint8Array, fileName: string): ArgDeploymentInfo {
    const confType = view.getUint8(0);
    const confVer = view.getUint8(1);
    const confBytes = view.getUint16(2, true);
    if (confType !== ArgParserService.ADCM_CONF_TYPE || confBytes !== 96) {
      throw new Error(
        `Invalid SonTek Argonaut AdcmConf header in "${fileName}" (type=0x${confType.toString(16)}, bytes=${confBytes}).`
      );
    }

    const operType = view.getUint8(96);
    const operBytes = view.getUint16(98, true);
    if (operType !== ArgParserService.ADCM_OPER_TYPE || operBytes !== 64) {
      throw new Error(
        `Invalid SonTek Argonaut AdcmOper header in "${fileName}" (type=0x${operType.toString(16)}, bytes=${operBytes}).`
      );
    }

    const userType = view.getUint8(160);
    const userBytes = view.getUint16(162, true);
    if (userType !== ArgParserService.USER_SETUP_TYPE || userBytes !== 258) {
      throw new Error(
        `Invalid SonTek Argonaut UserSetup header in "${fileName}" (type=0x${userType.toString(16)}, bytes=${userBytes}).`
      );
    }

    const readAscii = (start: number, maxLen: number): string => {
      let out = '';
      for (let i = 0; i < maxLen && start + i < bytes.length; i++) {
        const c = bytes[start + i];
        if (c === 0) break;
        if (c >= 32 && c < 127) out += String.fromCharCode(c);
      }
      return out.trim();
    };

    const year = view.getUint16(4, true);
    const day = view.getUint8(6);
    const month = view.getUint8(7);
    const minute = view.getUint8(8);
    const hour = view.getUint8(9);
    const second = view.getUint8(11);
    const configDate =
      year >= 1990 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31
        ? `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`
        : 'Unknown';

    const swRaw = view.getUint8(12);
    const firmwareVersion = `${(swRaw / 10).toFixed(1)} (v${confVer})`;
    const dspVersion = `${view.getUint8(13)}`;
    const boardRev = String.fromCharCode(view.getUint8(14) || 63);
    const serialNumber = readAscii(15, 10) || 'Unknown';
    const deploymentName = readAscii(209, 10) || serialNumber;
    const orientationByte = view.getUint8(30);
    const orientation: 'upward' | 'downward' =
      orientationByte === 1 ? 'upward' : 'downward';

    // Pressure calibration constants stored in AdcmConf:
    // PressScale at byte 70 (uint16 * 1e-8 dbar/count), PressOffset at byte 74 (int32 * 1e-5 dbar),
    // PressScale_2 at byte 84 (int16 * 1e-12 dbar/count^2).
    const pressScaleRaw = view.getUint16(70, true);
    const pressOffsetDbar = view.getInt32(74, true) * 1e-5;
    const pressScaleDbarPerCount =
      pressScaleRaw > 0
        ? pressScaleRaw * 1e-8
        : view.getInt32(78, true) * 1e-10;
    const pressScale2 = view.getInt16(84, true) * 1e-12;

    // AdcmOper (offset 96..159) & UserSetup (offset 160..417)
    const coordRaw = view.getUint16(96 + 16, true);
    const coordSystem: 'ENU' | 'XYZ' | 'BEAM' =
      coordRaw === 0 ? 'BEAM' : coordRaw === 2 ? 'XYZ' : 'ENU';
    const blankSpace = Number((view.getUint16(96 + 18, true) / 100).toFixed(3));
    const cellSizeOperM = Number((view.getUint16(96 + 54, true) / 100).toFixed(3));
    const cellSizeUserM = Number((view.getUint16(160 + 250, true) / 1000).toFixed(3));
    const binInterval =
      cellSizeOperM > 0
        ? cellSizeOperM
        : cellSizeUserM > 0
          ? cellSizeUserM
          : Number((view.getUint16(96 + 22, true) / 10).toFixed(3));
    const nBins = Math.max(0, Math.min(128, view.getUint16(96 + 24, true)));
    const nPings = view.getUint16(96 + 26, true);

    // Optional ASCII system banner at offset 487 if diagnostic header follows 418
    let instrumentModel = 'SonTek Argonaut';
    if (bytes.length > 520) {
      const banner = readAscii(487, 36);
      if (banner.toLowerCase().includes('argonaut')) {
        instrumentModel = banner;
      }
    }

    // 41 fixed bytes (2 sync + 4 time + 34 ensemble + 1 checksum) + 12 bytes per profile bin
    const recordLengthBytes = 41 + nBins * 12;

    return {
      serialNumber,
      instrumentModel,
      firmwareVersion,
      dspVersion,
      boardRev,
      configDate,
      deploymentName,
      orientation,
      coordSystem,
      nBins,
      binInterval,
      blankSpace,
      nPings,
      pressOffsetDbar,
      pressScaleDbarPerCount,
      pressScale2,
      recordLengthBytes,
    };
  }

  private detectRecordLength(
    view: DataView,
    bytes: Uint8Array,
    headerRecLen: number
  ): number {
    const len = bytes.length;
    const scanLimit = Math.min(len - 41, 16384);
    const counts = new Map<number, number>();

    for (let p = ArgParserService.FILE_HEADER_SIZE; p < scanLimit; p++) {
      if (bytes[p] !== ArgParserService.SYNC_BYTE_0) continue;
      const candLen = bytes[p + 1];
      if (candLen < 41 || (candLen - 41) % 12 !== 0 || p + candLen > len) continue;

      let sum = ArgParserService.CHECKSUM_SEED;
      for (let i = 0; i < candLen - 1; i++) {
        sum = (sum + bytes[p + i]) & 0xff;
      }
      if (sum !== bytes[p + candLen - 1]) continue;

      const timeSec = view.getUint32(p + 2, true);
      const utcMs = ArgParserService.SONTEK_EPOCH_MS + timeSec * 1000;
      if (
        utcMs < ArgParserService.MIN_VALID_UTC_MS ||
        utcMs > ArgParserService.MAX_VALID_UTC_MS
      ) {
        continue;
      }

      counts.set(candLen, (counts.get(candLen) || 0) + 1);
    }

    if (counts.size === 0) return headerRecLen;
    if ((counts.get(headerRecLen) || 0) >= 2) return headerRecLen;

    let bestLen = headerRecLen;
    let bestCount = 0;
    for (const [cand, cnt] of counts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestLen = cand;
      }
    }
    return bestLen;
  }

  /**
   * Scans records starting after the 418-byte header, verifying 0xB0 + Nbytes sync
   * and 8-bit checksum (0xA5 + sum(bytes[0..len-2])) & 0xFF.
   */
  private decodeRecords(
    view: DataView,
    bytes: Uint8Array,
    metadata: ArgDeploymentInfo,
    fileName: string
  ): ArgParseResult {
    const warnings: string[] = [];
    const detectedRecLen = this.detectRecordLength(view, bytes, metadata.recordLengthBytes);
    if (detectedRecLen !== metadata.recordLengthBytes) {
      const detectedBins = Math.max(0, Math.floor((detectedRecLen - 41) / 12));
      warnings.push(
        `Adjusted record length from ${metadata.recordLengthBytes}B (${metadata.nBins} bins) to ${detectedRecLen}B (${detectedBins} bins) based on actual binary records.`
      );
      metadata.recordLengthBytes = detectedRecLen;
      metadata.nBins = detectedBins;
    }

    const recLen = metadata.recordLengthBytes;
    const expectedNbytes = recLen & 0xff;
    const len = bytes.length;

    let pos = ArgParserService.FILE_HEADER_SIZE;
    let totalRecordsFound = 0;
    let validRecords = 0;
    let invalidRecords = 0;
    let skippedRecords = 0;
    let diagnosticBlocksSkipped = 0;
    let checksumErrors = 0;
    let truncatedTailBytes = 0;

    const currentRows: any[] = [];
    const seenTimestamps = new Set<string>();

    while (pos < len - 1) {
      if (
        bytes[pos] === ArgParserService.SYNC_BYTE_0 &&
        bytes[pos + 1] === expectedNbytes
      ) {
        if (pos + recLen > len) {
          truncatedTailBytes = len - pos;
          warnings.push(
            `Truncated final Argonaut record at byte ${pos} (${truncatedTailBytes} bytes remaining; expected ${recLen}).`
          );
          break;
        }

        totalRecordsFound++;
        let sum = ArgParserService.CHECKSUM_SEED;
        for (let i = 0; i < recLen - 1; i++) {
          sum = (sum + bytes[pos + i]) & 0xff;
        }

        if (sum !== bytes[pos + recLen - 1]) {
          checksumErrors++;
          invalidRecords++;
          skippedRecords++;
          if (warnings.length < 15) {
            warnings.push(
              `Checksum mismatch at offset ${pos} (expected 0x${sum.toString(16)}, got 0x${bytes[pos + recLen - 1].toString(16)}).`
            );
          }
          pos += 2;
          continue;
        }

        const timeSec = view.getUint32(pos + 2, true);
        const utcMs = ArgParserService.SONTEK_EPOCH_MS + timeSec * 1000;
        if (
          utcMs < ArgParserService.MIN_VALID_UTC_MS ||
          utcMs > ArgParserService.MAX_VALID_UTC_MS
        ) {
          invalidRecords++;
          skippedRecords++;
          if (warnings.length < 15) {
            warnings.push(`Invalid timestamp (${timeSec}) at offset ${pos}.`);
          }
          pos += recLen;
          continue;
        }

        const isoTs = new Date(utcMs).toISOString();
        if (seenTimestamps.has(isoTs) && warnings.length < 15) {
          warnings.push(`Duplicate timestamp ${isoTs} at offset ${pos}.`);
        }
        seenTimestamps.add(isoTs);

        const row = this.decodeSingleSample(view, bytes, pos, isoTs, metadata, fileName);
        currentRows.push(row);
        validRecords++;
        pos += recLen;
        continue;
      }

      // Track non-sync gaps (e.g., 165-byte header block or 2,435-byte diagnostic blocks)
      const gapStart = pos;
      while (
        pos < len - 1 &&
        !(
          bytes[pos] === ArgParserService.SYNC_BYTE_0 &&
          bytes[pos + 1] === expectedNbytes
        )
      ) {
        pos++;
      }
      if (pos - gapStart > 200) {
        diagnosticBlocksSkipped++;
      }
    }

    if (validRecords === 0) {
      throw new Error(
        `No valid SonTek Argonaut sample records decoded in "${fileName}" (checksumErrors=${checksumErrors}).`
      );
    }

    const availableColumns = Object.keys(currentRows[0] || {});
    return {
      metadata,
      summary: {
        totalBytes: len,
        headerBytes: ArgParserService.FILE_HEADER_SIZE,
        totalRecordsFound,
        validRecords,
        invalidRecords,
        skippedRecords,
        diagnosticBlocksSkipped,
        checksumErrors,
        truncatedTailBytes,
        warnings,
      },
      currentRows,
      availableColumns,
    };
  }

  private decodeSingleSample(
    view: DataView,
    bytes: Uint8Array,
    pos: number,
    isoTs: string,
    meta: ArgDeploymentInfo,
    fileName: string
  ): any {
    const cleanVelMmToMs = (raw: number): number | null => {
      if (
        raw === ArgParserService.INVALID_INT16_POS ||
        raw === ArgParserService.INVALID_INT16_NEG
      ) {
        return null;
      }
      return Number((raw * 0.001).toFixed(4));
    };

    const vx = cleanVelMmToMs(view.getInt16(pos + 6, true));
    const vy = cleanVelMmToMs(view.getInt16(pos + 8, true));
    const vz = cleanVelMmToMs(view.getInt16(pos + 10, true));

    let speed: number | null = null;
    let direction: number | null = null;
    if (vx !== null && vy !== null) {
      speed = Number(Math.hypot(vx, vy).toFixed(4));
      let dir = (Math.atan2(vx, vy) * 180) / Math.PI;
      if (dir < 0) dir += 360;
      direction = Number(dir.toFixed(2));
    }

    const heading = Number((view.getInt16(pos + 19, true) * 0.1).toFixed(1));
    const pitch = Number((view.getInt8(pos + 21) * 0.4).toFixed(1));
    const roll = Number((view.getInt8(pos + 22) * 0.4).toFixed(1));
    const temperature = Number((view.getInt16(pos + 23, true) * 0.01).toFixed(2));

    const pressCounts = view.getInt32(pos + 25, true);
    const pressureDbar = Number(
      (
        meta.pressOffsetDbar +
        meta.pressScaleDbarPerCount * pressCounts +
        meta.pressScale2 * pressCounts * pressCounts
      ).toFixed(4)
    );
    const waterLevelM = Number(
      ((pressureDbar * 10000) / (1025.0 * 9.81)).toFixed(4)
    );

    const pressStDevCounts = view.getUint16(pos + 29, true);
    const pressStDev = Number(
      (pressStDevCounts * meta.pressScaleDbarPerCount).toFixed(4)
    );
    const battery = Number((bytes[pos + 31] * 0.2).toFixed(2));
    const cellBegin = Number((bytes[pos + 32] * 0.1).toFixed(2));
    const cellEnd = Number((bytes[pos + 33] * 0.1).toFixed(2));

    const meanAmpB1 = bytes[pos + 15];
    const meanAmpB2 = bytes[pos + 16];
    const meanAmpB3 = bytes[pos + 17];
    const noiseB1 = bytes[pos + 37];
    const noiseB2 = bytes[pos + 38];
    const noiseB3 = bytes[pos + 39];

    const row: any = {
      fileName,
      type: 'arg',
      datetime: isoTs,
      date: isoTs,
      u: vx,
      v: vy,
      w: vz,
      speed,
      direction,
      pressure: pressureDbar,
      water_level: waterLevelM,
      temperature,
      battery,
      heading,
      pitch,
      roll,
      press_stdev: pressStDev,
      cell_begin: cellBegin,
      cell_end: cellEnd,
      mean_amp_b1: meanAmpB1,
      mean_amp_b2: meanAmpB2,
      mean_amp_b3: meanAmpB3,
      noise_b1: noiseB1,
      noise_b2: noiseB2,
      noise_b3: noiseB3,
      amplitude_unit: 'counts',
    };

    const nBins = meta.nBins;
    const cellVelBase = pos + 40;
    const cellMetaBase = cellVelBase + nBins * 6;

    for (let b = 0; b < nBins; b++) {
      const binNum = b + 1;
      const cu = cleanVelMmToMs(view.getInt16(cellVelBase + b * 2, true));
      const cv = cleanVelMmToMs(view.getInt16(cellVelBase + nBins * 2 + b * 2, true));
      const cw = cleanVelMmToMs(view.getInt16(cellVelBase + nBins * 4 + b * 2, true));

      let cSpd: number | null = null;
      let cDir: number | null = null;
      if (cu !== null && cv !== null) {
        cSpd = Number(Math.hypot(cu, cv).toFixed(4));
        let d = (Math.atan2(cu, cv) * 180) / Math.PI;
        if (d < 0) d += 360;
        cDir = Number(d.toFixed(2));
      }

      const std1 = Number((bytes[cellMetaBase + b] * 0.001).toFixed(3));
      const std2 = Number((bytes[cellMetaBase + nBins + b] * 0.001).toFixed(3));
      const std3 = Number((bytes[cellMetaBase + nBins * 2 + b] * 0.001).toFixed(3));
      const amp1 = bytes[cellMetaBase + nBins * 3 + b];
      const amp2 = bytes[cellMetaBase + nBins * 4 + b];
      const amp3 = bytes[cellMetaBase + nBins * 5 + b];
      const ampMean = Number(((amp1 + amp2 + amp3) / 3).toFixed(2));

      row[`bin_${binNum}_u`] = cu;
      row[`bin_${binNum}_v`] = cv;
      row[`bin_${binNum}_w`] = cw;
      row[`bin_${binNum}_speed`] = cSpd;
      row[`bin_${binNum}_direction`] = cDir;
      row[`bin_${binNum}_std_b1`] = std1;
      row[`bin_${binNum}_std_b2`] = std2;
      row[`bin_${binNum}_std_b3`] = std3;
      row[`bin_${binNum}_amp_b1`] = amp1;
      row[`bin_${binNum}_amp_b2`] = amp2;
      row[`bin_${binNum}_amp_b3`] = amp3;
      row[`bin_${binNum}_amplitude`] = ampMean;

      if (meta.binInterval > 0) {
        row[`bin_${binNum}_depth`] = Number(
          (meta.blankSpace + (b + 0.5) * meta.binInterval).toFixed(2)
        );
      }
    }

    return row;
  }
}
