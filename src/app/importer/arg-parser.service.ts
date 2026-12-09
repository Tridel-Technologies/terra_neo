import { Injectable } from '@angular/core';

export interface ArgDeploymentInfo {
  serialNumber: string;
  instrumentModel: string;
  firmwareVersion: string;
  dspVersion: string;
  boardRev: string;
  configDate: string;
  deploymentName: string;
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
  private static readonly SYNC_BYTE_1 = 0xa1;
  private static readonly CHECKSUM_SEED = 0xa5;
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

    // Pressure calibration constants stored in AdcmConf
    const pressOffsetDbar = view.getInt32(74, true) * 1e-5;
    const pressScaleDbarPerCount = view.getInt32(78, true) * 1e-10;
    const pressScale2 = view.getInt16(84, true) * 1e-12;

    // AdcmOper (offset 96..159)
    const coordRaw = view.getUint16(96 + 16, true);
    const coordSystem: 'ENU' | 'XYZ' | 'BEAM' =
      coordRaw === 0 ? 'BEAM' : coordRaw === 2 ? 'XYZ' : 'ENU';
    const blankSpace = Number((view.getUint16(96 + 18, true) / 100).toFixed(3));
    const binInterval = Number((view.getUint16(96 + 22, true) / 10).toFixed(3));
    const nBins = Math.max(0, Math.min(128, view.getUint16(96 + 24, true)));
    const nPings = view.getUint16(96 + 54, true);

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

  /**
   * Scans records starting after the 418-byte header, verifying 0xB0 0xA1 sync
   * and 8-bit checksum (0xA5 + sum(bytes[0..len-2])) & 0xFF.
   */
  private decodeRecords(
    view: DataView,
    bytes: Uint8Array,
    metadata: ArgDeploymentInfo,
    fileName: string
  ): ArgParseResult {
    const recLen = metadata.recordLengthBytes;
    const nBins = metadata.nBins;
    const len = bytes.length;
    const warnings: string[] = [];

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
        bytes[pos + 1] === ArgParserService.SYNC_BYTE_1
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
        if (timeSec < 631152000 || timeSec > 4102444800) {
          invalidRecords++;
          skippedRecords++;
          if (warnings.length < 15) {
            warnings.push(`Invalid timestamp (${timeSec}) at offset ${pos}.`);
          }
          pos += recLen;
          continue;
        }

        const isoTs = new Date(timeSec * 1000).toISOString();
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
          bytes[pos + 1] === ArgParserService.SYNC_BYTE_1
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
    const pitch = Number((view.getInt8(pos + 21) * 0.1).toFixed(1));
    const roll = Number((view.getInt8(pos + 22) * 0.1).toFixed(1));
    const temperature = Number((view.getInt16(pos + 23, true) * 0.01).toFixed(2));

    const pressCounts = view.getUint16(pos + 25, true);
    const pressureDbar = Number(
      (
        meta.pressOffsetDbar +
        meta.pressScaleDbarPerCount * pressCounts +
        meta.pressScale2 * pressCounts * pressCounts
      ).toFixed(3)
    );

    const goodPings = view.getUint16(pos + 29, true);
    const battery = Number((view.getUint16(pos + 31, true) * 0.01).toFixed(2));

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
      vertical_velocity: vz,
      speed,
      current_speed: speed,
      direction,
      current_direction: direction,
      pressure: pressureDbar,
      water_level: pressureDbar,
      depth: pressureDbar,
      temperature,
      battery,
      heading,
      pitch,
      roll,
      good_pings: goodPings,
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

      const std1 = bytes[cellMetaBase + b];
      const std2 = bytes[cellMetaBase + nBins + b];
      const std3 = bytes[cellMetaBase + nBins * 2 + b];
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
