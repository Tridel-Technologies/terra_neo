import { Injectable } from '@angular/core';
import * as FileSaver from 'file-saver';

export interface ExportColumnDef {
  field: string;
  header: string;
  type?: string;
}

export interface ScientificExportOptions {
  fileName: string;
  dataType?: string;
  units?: Record<string, string>;
  stationId?: string;
}

// NetCDF-3 Classic Constants
const NC_CHAR = 2;
const NC_DOUBLE = 6;
const NC_DIMENSION = 10;
const NC_VARIABLE = 11;
const NC_ATTRIBUTE = 12;
const NC_FILL_DOUBLE = 9.969209968386869e36;

// MATLAB Level 5 Constants
const MI_INT8 = 1;
const MI_INT32 = 5;
const MI_UINT32 = 6;
const MI_DOUBLE = 9;
const MI_MATRIX = 14;
const MI_UTF16 = 17;
const MX_CHAR_CLASS = 4;
const MX_DOUBLE_CLASS = 6;

interface ExtractedVar {
  name: string;
  longName: string;
  units: string;
  isTime?: boolean;
  values: Float64Array;
}

@Injectable({
  providedIn: 'root',
})
export class ScientificExportService {
  /**
   * Exports dataset to a CF-1.8 compliant NetCDF-3 Classic (.nc) binary file.
   */
  exportNetCDF(
    data: any[],
    columns: ExportColumnDef[],
    options: ScientificExportOptions
  ): void {
    if (!data || data.length === 0) return;

    const { timeSeconds, timeIsoStrings, numericVars, globalAttrs } =
      this.prepareDataset(data, columns, options);

    const buffer = this.buildNetCdf3Buffer(
      data.length,
      timeSeconds,
      timeIsoStrings,
      numericVars,
      globalAttrs
    );

    const baseName = this.sanitizeFileName(options.fileName || 'terra_neo_export');
    const blob = new Blob([buffer], { type: 'application/x-netcdf' });
    FileSaver.saveAs(blob, `${baseName}.nc`);
  }

  /**
   * Exports dataset to a MATLAB Level 5 (.mat) binary file.
   */
  exportMATLAB(
    data: any[],
    columns: ExportColumnDef[],
    options: ScientificExportOptions
  ): void {
    if (!data || data.length === 0) return;

    const { timeSeconds, timeIsoStrings, numericVars, globalAttrs } =
      this.prepareDataset(data, columns, options);

    const buffer = this.buildMatlabV5Buffer(
      data.length,
      timeSeconds,
      timeIsoStrings,
      numericVars,
      globalAttrs
    );

    const baseName = this.sanitizeFileName(options.fileName || 'terra_neo_export');
    const blob = new Blob([buffer], { type: 'application/x-matlab-data' });
    FileSaver.saveAs(blob, `${baseName}.mat`);
  }

  private prepareDataset(
    data: any[],
    columns: ExportColumnDef[],
    options: ScientificExportOptions
  ) {
    const n = data.length;
    const timeSeconds = new Float64Array(n);
    const timeIsoStrings: string[] = new Array(n);

    // Extract timestamps
    for (let i = 0; i < n; i++) {
      const rawDate = data[i]?.date ?? data[i]?.datetime ?? data[i]?.timestamp;
      if (rawDate != null && rawDate !== '') {
        const d = new Date(rawDate);
        if (!isNaN(d.getTime())) {
          timeSeconds[i] = d.getTime() / 1000;
          timeIsoStrings[i] = d.toISOString();
          continue;
        }
      }
      timeSeconds[i] = NaN;
      timeIsoStrings[i] = '';
    }

    const usedNames = new Set<string>(['time', 'time_iso']);
    const numericVars: ExtractedVar[] = [];

    for (const col of columns) {
      if (
        col.field === 'date' ||
        col.field === 'datetime' ||
        col.field === 'timestamp' ||
        col.field === 'time'
      ) {
        continue;
      }

      let varName = this.sanitizeIdentifier(col.field);
      while (usedNames.has(varName)) {
        varName = `${varName}_col`;
      }
      usedNames.add(varName);

      const values = new Float64Array(n);
      let hasNumeric = false;
      for (let i = 0; i < n; i++) {
        const raw = data[i]?.[col.field];
        if (
          raw === null ||
          raw === undefined ||
          raw === '' ||
          raw === 'NaN'
        ) {
          values[i] = NaN;
        } else {
          const num = typeof raw === 'number' ? raw : parseFloat(String(raw));
          if (!isNaN(num) && isFinite(num)) {
            values[i] = num;
            hasNumeric = true;
          } else {
            values[i] = NaN;
          }
        }
      }

      if (hasNumeric) {
        numericVars.push({
          name: varName,
          longName: col.header || col.field,
          units: this.inferUnits(col.field, options.units),
          values,
        });
      }
    }

    const globalAttrs: Record<string, string> = {
      Conventions: 'CF-1.8',
      title: 'TERRA NEO Oceanographic / ADCP Dataset Export',
      institution: 'TERRA NEO (INHO)',
      source_file: options.fileName || 'unknown',
      data_type: options.dataType || 'Dataset',
      history: `Exported on ${new Date().toISOString()}`,
    };
    if (options.stationId) {
      globalAttrs['station_id'] = String(options.stationId);
    }

    return { timeSeconds, timeIsoStrings, numericVars, globalAttrs };
  }

  private inferUnits(field: string, units?: Record<string, string>): string {
    const f = field.toLowerCase();
    if (f.includes('speed') || f.includes('spd') || f === 'u' || f === 'v' || f === 'w') {
      return units?.['currentSpeed'] || 'm/s';
    }
    if (f.includes('direction') || f.includes('dir') || f.includes('heading') || f.includes('pitch') || f.includes('roll')) {
      return units?.['currentDirection'] || 'degrees';
    }
    if (f.includes('pressure') || f.includes('water_level') || f.includes('tide')) {
      return units?.['waterLevel'] || 'm';
    }
    if (f.includes('depth') || f === 'dept') {
      return units?.['depth'] || 'm';
    }
    if (f.includes('battery')) {
      return units?.['battery'] || 'volts';
    }
    if (f === 'lat' || f === 'latitude') return 'degrees_north';
    if (f === 'lon' || f === 'longitude') return 'degrees_east';
    if (f.includes('percent_good')) return '%';
    if (f.includes('amplitude') || f.includes('correlation')) return 'counts';
    return '1';
  }

  private sanitizeIdentifier(raw: string): string {
    let s = raw.replace(/[^a-zA-Z0-9_]/g, '_');
    if (!/^[a-zA-Z]/.test(s)) {
      s = `v_${s}`;
    }
    return s.slice(0, 63);
  }

  private sanitizeFileName(raw: string): string {
    return raw.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  // =========================================================================
  // NetCDF-3 Classic Binary Builder (Big-Endian)
  // =========================================================================
  private buildNetCdf3Buffer(
    nRecords: number,
    timeSeconds: Float64Array,
    timeIsoStrings: string[],
    numericVars: ExtractedVar[],
    globalAttrs: Record<string, string>
  ): ArrayBuffer {
    const encoder = new TextEncoder();
    const ISO_STR_LEN = 24;

    const pad4 = (len: number) => (4 - (len % 4)) % 4;
    const strChunkSize = (s: string) => {
      const b = encoder.encode(s);
      return 4 + b.length + pad4(b.length);
    };
    const attrChunkSize = (name: string, val: string | number, isDouble = false) => {
      if (isDouble) {
        return strChunkSize(name) + 4 + 4 + 8;
      }
      const b = encoder.encode(String(val));
      return strChunkSize(name) + 4 + 4 + b.length + pad4(b.length);
    };

    // Dimensions: time (dim 0), strlen (dim 1)
    const dims = [
      { name: 'time', len: nRecords },
      { name: 'strlen', len: ISO_STR_LEN },
    ];

    interface NcVarSpec {
      name: string;
      dimIds: number[];
      ncType: number;
      vsize: number;
      attrs: { name: string; val: string | number; isDouble?: boolean }[];
      writeData: (view: DataView, offset: number) => void;
    }

    const vars: NcVarSpec[] = [
      {
        name: 'time',
        dimIds: [0],
        ncType: NC_DOUBLE,
        vsize: nRecords * 8,
        attrs: [
          { name: 'standard_name', val: 'time' },
          { name: 'long_name', val: 'Observation Timestamp' },
          { name: 'units', val: 'seconds since 1970-01-01 00:00:00 UTC' },
          { name: 'calendar', val: 'standard' },
          { name: '_FillValue', val: NC_FILL_DOUBLE, isDouble: true },
        ],
        writeData: (view, offset) => {
          for (let i = 0; i < nRecords; i++) {
            const v = timeSeconds[i];
            view.setFloat64(offset + i * 8, isNaN(v) ? NC_FILL_DOUBLE : v, false);
          }
        },
      },
      {
        name: 'time_iso',
        dimIds: [0, 1],
        ncType: NC_CHAR,
        vsize: nRecords * ISO_STR_LEN + pad4(nRecords * ISO_STR_LEN),
        attrs: [
          { name: 'long_name', val: 'ISO-8601 UTC Timestamp' },
        ],
        writeData: (view, offset) => {
          for (let i = 0; i < nRecords; i++) {
            const str = (timeIsoStrings[i] || '').padEnd(ISO_STR_LEN, ' ').slice(0, ISO_STR_LEN);
            for (let c = 0; c < ISO_STR_LEN; c++) {
              view.setUint8(offset + i * ISO_STR_LEN + c, str.charCodeAt(c));
            }
          }
        },
      },
    ];

    for (const nv of numericVars) {
      vars.push({
        name: nv.name,
        dimIds: [0],
        ncType: NC_DOUBLE,
        vsize: nRecords * 8,
        attrs: [
          { name: 'long_name', val: nv.longName },
          { name: 'units', val: nv.units },
          { name: '_FillValue', val: NC_FILL_DOUBLE, isDouble: true },
        ],
        writeData: (view, offset) => {
          for (let i = 0; i < nRecords; i++) {
            const v = nv.values[i];
            view.setFloat64(offset + i * 8, isNaN(v) ? NC_FILL_DOUBLE : v, false);
          }
        },
      });
    }

    // Compute exact header size
    let headerSize = 8; // 'CDF\x01' + numrecs (0)
    // dim_list
    headerSize += 8;
    for (const d of dims) {
      headerSize += strChunkSize(d.name) + 4;
    }
    // global gatt_list
    const gKeys = Object.keys(globalAttrs);
    headerSize += 8;
    for (const k of gKeys) {
      headerSize += attrChunkSize(k, globalAttrs[k], false);
    }
    // var_list
    headerSize += 8;
    for (const v of vars) {
      headerSize += strChunkSize(v.name) + 4 + v.dimIds.length * 4;
      headerSize += 8; // vatt_list header
      for (const a of v.attrs) {
        headerSize += attrChunkSize(a.name, a.val, a.isDouble);
      }
      headerSize += 4 + 4 + 4; // nc_type, vsize, begin
    }

    // Compute data offsets
    let currentOffset = headerSize;
    const varOffsets: number[] = [];
    for (const v of vars) {
      varOffsets.push(currentOffset);
      currentOffset += v.vsize;
    }

    const totalSize = currentOffset;
    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);
    let pos = 0;

    const writeUint32 = (val: number) => {
      view.setUint32(pos, val, false);
      pos += 4;
    };
    const writeString = (s: string) => {
      const b = encoder.encode(s);
      writeUint32(b.length);
      for (let i = 0; i < b.length; i++) {
        view.setUint8(pos++, b[i]);
      }
      pos += pad4(b.length);
    };
    const writeAttr = (name: string, val: string | number, isDouble = false) => {
      writeString(name);
      if (isDouble) {
        writeUint32(NC_DOUBLE);
        writeUint32(1);
        view.setFloat64(pos, Number(val), false);
        pos += 8;
      } else {
        const b = encoder.encode(String(val));
        writeUint32(NC_CHAR);
        writeUint32(b.length);
        for (let i = 0; i < b.length; i++) {
          view.setUint8(pos++, b[i]);
        }
        pos += pad4(b.length);
      }
    };

    // Magic + numrecs
    view.setUint8(pos++, 0x43); // C
    view.setUint8(pos++, 0x44); // D
    view.setUint8(pos++, 0x46); // F
    view.setUint8(pos++, 0x01); // Version 1 (Classic)
    writeUint32(0); // numrecs = 0 (fixed dimensions)

    // dim_list
    writeUint32(NC_DIMENSION);
    writeUint32(dims.length);
    for (const d of dims) {
      writeString(d.name);
      writeUint32(d.len);
    }

    // global gatt_list
    writeUint32(NC_ATTRIBUTE);
    writeUint32(gKeys.length);
    for (const k of gKeys) {
      writeAttr(k, globalAttrs[k], false);
    }

    // var_list
    writeUint32(NC_VARIABLE);
    writeUint32(vars.length);
    vars.forEach((v, idx) => {
      writeString(v.name);
      writeUint32(v.dimIds.length);
      for (const did of v.dimIds) {
        writeUint32(did);
      }
      writeUint32(NC_ATTRIBUTE);
      writeUint32(v.attrs.length);
      for (const a of v.attrs) {
        writeAttr(a.name, a.val, a.isDouble);
      }
      writeUint32(v.ncType);
      writeUint32(v.vsize);
      writeUint32(varOffsets[idx]);
    });

    // Write data payloads at exact offsets
    vars.forEach((v, idx) => {
      v.writeData(view, varOffsets[idx]);
    });

    return buffer;
  }

  // =========================================================================
  // MATLAB Level 5 MAT-File Binary Builder (Little-Endian)
  // =========================================================================
  private buildMatlabV5Buffer(
    nRecords: number,
    timeSeconds: Float64Array,
    timeIsoStrings: string[],
    numericVars: ExtractedVar[],
    globalAttrs: Record<string, string>
  ): ArrayBuffer {
    const encoder = new TextEncoder();
    const pad8 = (len: number) => (8 - (len % 8)) % 8;

    const matrixBlocks: ArrayBuffer[] = [];

    const createDoubleVectorMatrix = (name: string, values: Float64Array): ArrayBuffer => {
      const nameBytes = encoder.encode(name);
      const namePaddedLen = nameBytes.length + pad8(nameBytes.length);
      const dataByteLen = values.length * 8;
      const innerLen =
        16 + // Array flags (8 tag + 8 data)
        16 + // Dimensions (8 tag + 8 data)
        (8 + namePaddedLen) + // Array name
        (8 + dataByteLen); // Real data

      const buf = new ArrayBuffer(8 + innerLen);
      const view = new DataView(buf);
      let pos = 0;

      // Outer miMATRIX tag
      view.setUint32(pos, MI_MATRIX, true); pos += 4;
      view.setUint32(pos, innerLen, true); pos += 4;

      // 1. Array Flags
      view.setUint32(pos, MI_UINT32, true); pos += 4;
      view.setUint32(pos, 8, true); pos += 4;
      view.setUint32(pos, MX_DOUBLE_CLASS, true); pos += 4;
      view.setUint32(pos, 0, true); pos += 4;

      // 2. Dimensions [nRecords, 1]
      view.setUint32(pos, MI_INT32, true); pos += 4;
      view.setUint32(pos, 8, true); pos += 4;
      view.setInt32(pos, nRecords, true); pos += 4;
      view.setInt32(pos, 1, true); pos += 4;

      // 3. Array Name
      view.setUint32(pos, MI_INT8, true); pos += 4;
      view.setUint32(pos, nameBytes.length, true); pos += 4;
      for (let i = 0; i < nameBytes.length; i++) {
        view.setUint8(pos++, nameBytes[i]);
      }
      pos += pad8(nameBytes.length);

      // 4. Real Data (pr)
      view.setUint32(pos, MI_DOUBLE, true); pos += 4;
      view.setUint32(pos, dataByteLen, true); pos += 4;
      for (let i = 0; i < values.length; i++) {
        view.setFloat64(pos, values[i], true);
        pos += 8;
      }

      return buf;
    };

    const createCharMatrix = (name: string, rows: string[]): ArrayBuffer => {
      const nRows = rows.length;
      const nCols = rows.reduce((max, s) => Math.max(max, s.length), 1);
      const nameBytes = encoder.encode(name);
      const namePaddedLen = nameBytes.length + pad8(nameBytes.length);
      const charByteLen = nRows * nCols * 2;
      const charPaddedLen = charByteLen + pad8(charByteLen);

      const innerLen =
        16 + // Array flags
        16 + // Dimensions
        (8 + namePaddedLen) +
        (8 + charPaddedLen);

      const buf = new ArrayBuffer(8 + innerLen);
      const view = new DataView(buf);
      let pos = 0;

      view.setUint32(pos, MI_MATRIX, true); pos += 4;
      view.setUint32(pos, innerLen, true); pos += 4;

      // 1. Array Flags
      view.setUint32(pos, MI_UINT32, true); pos += 4;
      view.setUint32(pos, 8, true); pos += 4;
      view.setUint32(pos, MX_CHAR_CLASS, true); pos += 4;
      view.setUint32(pos, 0, true); pos += 4;

      // 2. Dimensions [nRows, nCols]
      view.setUint32(pos, MI_INT32, true); pos += 4;
      view.setUint32(pos, 8, true); pos += 4;
      view.setInt32(pos, nRows, true); pos += 4;
      view.setInt32(pos, nCols, true); pos += 4;

      // 3. Array Name
      view.setUint32(pos, MI_INT8, true); pos += 4;
      view.setUint32(pos, nameBytes.length, true); pos += 4;
      for (let i = 0; i < nameBytes.length; i++) {
        view.setUint8(pos++, nameBytes[i]);
      }
      pos += pad8(nameBytes.length);

      // 4. Char Data (column-major order in MATLAB!)
      view.setUint32(pos, MI_UTF16, true); pos += 4;
      view.setUint32(pos, charByteLen, true); pos += 4;
      for (let c = 0; c < nCols; c++) {
        for (let r = 0; r < nRows; r++) {
          const ch = c < rows[r].length ? rows[r].charCodeAt(c) : 32; // space-pad
          view.setUint16(pos, ch, true);
          pos += 2;
        }
      }

      return buf;
    };

    // Add time & metadata variables
    matrixBlocks.push(createDoubleVectorMatrix('time_unix', timeSeconds));
    matrixBlocks.push(createCharMatrix('time_iso', timeIsoStrings));
    matrixBlocks.push(
      createCharMatrix('export_metadata', [
        `file=${globalAttrs['source_file']}`,
        `type=${globalAttrs['data_type']}`,
        `exported=${globalAttrs['history']}`,
      ])
    );

    // Add all numeric variables
    for (const nv of numericVars) {
      matrixBlocks.push(createDoubleVectorMatrix(nv.name, nv.values));
    }

    const payloadSize = matrixBlocks.reduce((sum, b) => sum + b.byteLength, 0);
    const totalSize = 128 + payloadSize;
    const outBuffer = new ArrayBuffer(totalSize);
    const outBytes = new Uint8Array(outBuffer);
    const outView = new DataView(outBuffer);

    // 128-byte MATLAB v5 Header
    const headerText = `MATLAB 5.0 MAT-file, Platform: TERRA-NEO, Created on: ${new Date().toUTCString()}`;
    const hdrEncoded = encoder.encode(headerText.slice(0, 116));
    outBytes.fill(0x20, 0, 116); // Space-pad descriptive text
    outBytes.set(hdrEncoded, 0);
    // Subsystem offset (bytes 116..123 = 0)
    outView.setUint16(124, 0x0100, true); // Version
    outView.setUint8(126, 0x49); // 'I'
    outView.setUint8(127, 0x4d); // 'M' -> Little-endian

    let offset = 128;
    for (const block of matrixBlocks) {
      outBytes.set(new Uint8Array(block), offset);
      offset += block.byteLength;
    }

    return outBuffer;
  }
}

