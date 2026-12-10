import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import * as XLSX from 'xlsx';
import { PrfParserService } from '../../importer/prf-parser.service';
import { ArgParserService } from '../../importer/arg-parser.service';
import {
  JointDistributionCell,
  JointDistributionTable,
  LayerFlowStats,
  LocationProcessedData,
  NormalizedSamplePoint,
  OverallReportConfig,
  OverallReportData,
  OverallReportDbFileItem,
  OverallReportFileItem,
  SupportedOverallExt,
  TidalStreamHWRow,
} from './overall-report.model';

const KNOTS_PER_MPS = 1.94384449;
const SUPPORTED_EXTENSIONS: SupportedOverallExt[] = ['csv', 'xlsx', 'xls', 'nmea', 'prf', 'arg'];
const SPEED_BIN_LABELS = ['0.0 - 0.2', '0.2 - 0.4', '0.4 - 0.6', '0.6 - 0.8', '> 0.8'];

@Injectable({
  providedIn: 'root',
})
export class OverallReportService {
  private dbRowCache = new Map<string, any[]>();

  constructor(
    private prfParser: PrfParserService,
    private argParser: ArgParserService,
    private http: HttpClient
  ) { }

  private isValidCoordValue(val: unknown): boolean {
    if (val === null || val === undefined) return false;
    const s = String(val).trim();
    if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined' || s.toLowerCase() === 'nan') {
      return false;
    }
    return true;
  }

  extractLatLonFromRows(rows: any[], instrumentMeta?: any): { lat: string; lon: string } {
    let lat = '';
    let lon = '';

    if (instrumentMeta && typeof instrumentMeta === 'object') {
      const mLat = instrumentMeta.latitude ?? instrumentMeta.lat;
      const mLon = instrumentMeta.longitude ?? instrumentMeta.lon ?? instrumentMeta.lng;
      if (this.isValidCoordValue(mLat)) lat = String(mLat).trim();
      if (this.isValidCoordValue(mLon)) lon = String(mLon).trim();
    }

    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (!r || typeof r !== 'object') continue;
        if (!lat) {
          const rLat = r.lat ?? r.latitude ?? r.Lat ?? r.LAT;
          if (this.isValidCoordValue(rLat)) lat = String(rLat).trim();
        }
        if (!lon) {
          const rLon = r.lon ?? r.longitude ?? r.lng ?? r.Lon ?? r.LON;
          if (this.isValidCoordValue(rLon)) lon = String(rLon).trim();
        }
        if (lat && lon) break;
      }
    }

    return { lat, lon };
  }

  async fetchDbFileRows(
    fileId: number,
    _isProcessed: boolean,
    useProcessed: boolean,
    baseUrl: string
  ): Promise<any[]> {
    const endpoint = useProcessed ? 'get_processed_data' : 'fetch_data_by_file';
    const cacheKey = `${fileId}_${endpoint}`;
    const cached = this.dbRowCache.get(cacheKey);
    if (cached) return cached;

    const rows = await firstValueFrom(this.http.get<any[]>(`${baseUrl}${endpoint}/${fileId}`));
    const arr = Array.isArray(rows) ? rows : [];
    this.dbRowCache.set(cacheKey, arr);
    return arr;
  }

  resolveDbFileFormat(file: { file_name?: string; type?: string | null }): string {
    const ext = (file.file_name?.split('.').pop() || '').toLowerCase();
    if (ext && ['arg', 'prf', 'nmea', 'csv', 'xlsx', 'xls'].includes(ext)) {
      return ext;
    }
    if (file.type && String(file.type).trim()) {
      return String(file.type).trim().toLowerCase();
    }
    return ext || 'unknown';
  }

  async aggregateDatabaseFiles(
    items: OverallReportDbFileItem[],
    useProcessed: boolean,
    baseUrl: string,
    config: OverallReportConfig,
    onProgress?: (msg: string) => void
  ): Promise<OverallReportData> {
    if (!items || items.length === 0) {
      throw new Error('Please select at least one file from the database.');
    }

    const firstFmt = items[0].format;
    if (items.some((it) => it.format !== firstFmt)) {
      throw new Error(`All selected files must be in the same format (.${firstFmt}).`);
    }

    const locations: LocationProcessedData[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      onProgress?.(`Fetching ${item.fileName} (${i + 1}/${items.length}) from database...`);
      const rows = await this.fetchDbFileRows(item.file_id, item.is_processed, useProcessed, baseUrl);

      onProgress?.(`Aggregating tidal & current statistics for ${item.locationName}...`);
      const fileItemShim: OverallReportFileItem = {
        id: item.id,
        file: new File([], item.fileName),
        fileName: item.fileName,
        extension: (this.isSupportedExtension(item.format) ? item.format : 'csv') as SupportedOverallExt,
        locationName: item.locationName,
        latitude: item.latitude,
        longitude: item.longitude,
        sizeBytes: 0,
      };
      const binSize = item.bin_interval != null && item.bin_interval !== '' ? Number(item.bin_interval) : null;
      const blank = item.blank_space != null && item.blank_space !== '' ? Number(item.blank_space) : null;
      locations.push(
        this.aggregateLocation(fileItemShim, Array.isArray(rows) ? rows : [], {
          model: `ADCP (${item.format.toUpperCase()})`,
          binSize: Number.isFinite(binSize as number) ? binSize : null,
          blank: Number.isFinite(blank as number) ? blank : null,
        })
      );
    }

    const minStart = Math.min(...locations.map((l) => l.startMs));
    const maxEnd = Math.max(...locations.map((l) => l.endMs));
    const totalDurationDays = Math.max(1, Math.round((maxEnd - minStart) / 86400000));
    const globalSpringDate = locations[0]?.springPeakDate || this.formatDateDdMmmYy(minStart);
    const globalNeapDate = locations[0]?.neapMinDate || this.formatDateDdMmmYy(minStart);

    return {
      config,
      generatedDateStr: this.formatDateDdMmmYy(Date.now()),
      overallStartStr: this.formatDateDdMmmYy(minStart),
      overallEndStr: this.formatDateDdMmmYy(maxEnd),
      overallYear: String(new Date(maxEnd).getUTCFullYear()),
      totalDurationDays,
      globalSpringDate,
      globalNeapDate,
      locations,
    };
  }

  isSupportedExtension(ext: string): ext is SupportedOverallExt {
    return SUPPORTED_EXTENSIONS.includes(ext.toLowerCase() as SupportedOverallExt);
  }

  formatDateDdMmmYy(ms: number): string {
    const d = new Date(ms);
    if (isNaN(d.getTime())) return 'N/A';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mmm = months[d.getUTCMonth()];
    const yy = String(d.getUTCFullYear()).slice(-2);
    return `${dd}-${mmm}-${yy}`;
  }

  compassFromDeg(deg: number): string {
    const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    const norm = ((deg % 360) + 360) % 360;
    return dirs[Math.round(norm / 22.5) % 16];
  }

  async parseAndAggregateFiles(
    items: OverallReportFileItem[],
    config: OverallReportConfig,
    onProgress?: (msg: string) => void
  ): Promise<OverallReportData> {
    if (!items || items.length === 0) {
      throw new Error('Please select at least one ADCP file.');
    }

    const firstExt = items[0].extension;
    if (items.some((it) => it.extension !== firstExt)) {
      throw new Error(`All files must share the exact same format (.${firstExt}).`);
    }

    const locations: LocationProcessedData[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      onProgress?.(`Parsing ${item.fileName} (${i + 1}/${items.length})...`);
      const parsed = await this.parseSingleFile(item);
      onProgress?.(`Aggregating tidal & current statistics for ${item.locationName}...`);
      locations.push(this.aggregateLocation(item, parsed.rows, parsed.meta));
    }

    const minStart = Math.min(...locations.map((l) => l.startMs));
    const maxEnd = Math.max(...locations.map((l) => l.endMs));
    const totalDurationDays = Math.max(1, Math.round((maxEnd - minStart) / 86400000));
    const globalSpringDate = locations[0]?.springPeakDate || this.formatDateDdMmmYy(minStart);
    const globalNeapDate = locations[0]?.neapMinDate || this.formatDateDdMmmYy(minStart);

    return {
      config,
      generatedDateStr: this.formatDateDdMmmYy(Date.now()),
      overallStartStr: this.formatDateDdMmmYy(minStart),
      overallEndStr: this.formatDateDdMmmYy(maxEnd),
      overallYear: String(new Date(maxEnd).getUTCFullYear()),
      totalDurationDays,
      globalSpringDate,
      globalNeapDate,
      locations,
    };
  }

  private async parseSingleFile(
    item: OverallReportFileItem
  ): Promise<{ rows: any[]; meta: { model: string; binSize: number | null; blank: number | null } }> {
    const ext = item.extension;
    const buffer = await item.file.arrayBuffer();

    if (ext === 'arg') {
      const res = this.argParser.parseArgBuffer(buffer, item.fileName);
      return {
        rows: res.currentRows,
        meta: {
          model: res.metadata.instrumentModel || 'SonTek Argonaut ADCP',
          binSize: res.metadata.binInterval || null,
          blank: res.metadata.blankSpace || null,
        },
      };
    }

    if (ext === 'prf') {
      const res = this.prfParser.parsePrfBuffer(buffer, item.fileName);
      return {
        rows: res.currentRows,
        meta: {
          model: `Nortek Aquadopp Profiler (${res.metadata.headFrequencyKhz || ''} kHz)`.trim(),
          binSize: res.metadata.binInterval || null,
          blank: res.metadata.blankSpace || null,
        },
      };
    }

    if (ext === 'nmea') {
      const text = new TextDecoder().decode(buffer);
      const rows = this.parseNmeaText(text);
      return {
        rows,
        meta: { model: 'Nortek AWAC (.nmea)', binSize: null, blank: null },
      };
    }

    if (ext === 'csv') {
      const text = new TextDecoder().decode(buffer);
      const wb = XLSX.read(text, { type: 'string', raw: false });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<any>(sheet, { defval: null });
      return {
        rows: this.normalizeTabularRows(rows),
        meta: { model: 'ADCP / Current Meter (CSV)', binSize: null, blank: null },
      };
    }

    // xlsx / xls
    const wb = XLSX.read(buffer, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<any>(sheet, { defval: null });
    return {
      rows: this.normalizeTabularRows(rows),
      meta: { model: 'ADCP / Current Meter (Excel)', binSize: null, blank: null },
    };
  }

  private parseNmeaText(text: string): any[] {
    const lines = text.split(/\r?\n/);
    const rows: any[] = [];
    let currentRow: any = null;

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('$PNORS')) {
        const parts = trimmed.split(',');
        if (parts.length >= 13) {
          const dStr = parts[1]; // mmddyy
          const tStr = parts[2]; // hhmmss
          if (dStr?.length === 6 && tStr?.length >= 6) {
            const yr = 2000 + parseInt(dStr.slice(4, 6), 10);
            const mo = dStr.slice(0, 2);
            const da = dStr.slice(2, 4);
            const hr = tStr.slice(0, 2);
            const mi = tStr.slice(2, 4);
            const sc = tStr.slice(4, 6);
            const iso = `${yr}-${mo}-${da}T${hr}:${mi}:${sc}Z`;
            currentRow = {
              date: iso,
              datetime: iso,
              pressure: parseFloat(parts[11]) || 0,
              water_level: parseFloat(parts[11]) || 0,
              heading: parseFloat(parts[8]),
              pitch: parseFloat(parts[9]),
              roll: parseFloat(parts[10]),
              temperature: parseFloat(parts[12]),
            };
            rows.push(currentRow);
          }
        }
      } else if (trimmed.startsWith('$PNORC') && currentRow) {
        const parts = trimmed.split(',');
        const cell = parseInt(parts[3], 10);
        const spd = parseFloat(parts[8]);
        const dir = parseFloat(parts[9]);
        if (!isNaN(cell) && !isNaN(spd) && !isNaN(dir)) {
          currentRow[`bin_${cell}_speed`] = spd;
          currentRow[`bin_${cell}_direction`] = dir;
          if (cell === 1) {
            currentRow.speed = spd;
            currentRow.direction = dir;
          }
        }
      }
    }
    return rows;
  }

  private normalizeTabularRows(rawRows: any[]): any[] {
    return rawRows
      .map((r) => {
        const out: any = {};
        for (const [k, v] of Object.entries(r)) {
          const clean = k.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
          out[clean] = v;
        }
        const rawDate =
          out.datetime ?? out.date ?? out.date_time ?? out.timestamp ?? out.time ?? null;
        if (rawDate !== null && rawDate !== undefined) {
          const parsed = this.parseFlexibleDate(rawDate);
          if (parsed) {
            out.date = parsed.toISOString();
            out.datetime = out.date;
          }
        }
        return out;
      })
      .filter((r) => Boolean(r.date));
  }

  private parseFlexibleDate(val: unknown): Date | null {
    if (val instanceof Date && !isNaN(val.getTime())) return val;
    if (typeof val === 'number' && val > 25000 && val < 80000) {
      // Excel serial date
      const utcMs = (val - 25569) * 86400 * 1000;
      return new Date(utcMs);
    }
    const d = new Date(String(val));
    return !isNaN(d.getTime()) ? d : null;
  }

  private detectBins(rows: any[]): number[] {
    const bins = new Set<number>();
    const sample = rows.slice(0, Math.min(rows.length, 30));
    for (const r of sample) {
      for (const k of Object.keys(r)) {
        const m = k.match(/^bin_?(\d+)_(?:speed|u|vel)/i);
        if (m) bins.add(parseInt(m[1], 10));
      }
    }
    return Array.from(bins).sort((a, b) => a - b);
  }

  private toFinite(v: unknown): number | null {
    if (v === null || v === undefined || v === '' || v === 'N/A') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  private extractBinSpeedDir(
    row: any,
    bin: number,
    speedFactorToKnots: number
  ): { speed: number | null; dir: number | null } {
    let spd = this.toFinite(row[`bin_${bin}_speed`] ?? row[`bin${bin}_speed`]);
    let dir = this.toFinite(row[`bin_${bin}_direction`] ?? row[`bin${bin}_direction`]);

    if (spd === null) {
      const u = this.toFinite(row[`bin_${bin}_u`]);
      const v = this.toFinite(row[`bin_${bin}_v`]);
      if (u !== null && v !== null) {
        spd = Math.hypot(u, v);
        if (dir === null) {
          dir = ((Math.atan2(u, v) * 180) / Math.PI + 360) % 360;
        }
      }
    }

    if (spd === null) {
      spd = this.toFinite(row.speed ?? row.current_speed ?? row.velocity);
    }
    if (dir === null) {
      dir = this.toFinite(row.direction ?? row.current_direction ?? row.dir);
    }

    if (spd !== null) spd = Number((spd * speedFactorToKnots).toFixed(4));
    if (dir !== null) dir = Number((((dir % 360) + 360) % 360).toFixed(2));
    return { speed: spd, dir };
  }

  private resolveSpeedFactorToKnots(rows: any[], bottomBin: number): number {
    const unitRaw = String(
      rows[0]?.current_speed_unit_to || rows[0]?.current_speed_unit || ''
    )
      .trim()
      .toLowerCase();
    if (unitRaw === 'knots' || unitRaw === 'kt' || unitRaw === 'kts') return 1;
    if (unitRaw === 'cm/s') return 0.01 * KNOTS_PER_MPS;
    if (unitRaw === 'km/h' || unitRaw === 'kph') return 0.5399568;
    if (unitRaw === 'ft/s' || unitRaw === 'fps') return 0.5924838;
    if (unitRaw === 'm/s') return KNOTS_PER_MPS;

    // Fallback heuristic if unit metadata is absent
    const rawSampleSpeeds = rows
      .slice(0, 40)
      .map((r) => this.toFinite(r[`bin_${bottomBin}_speed`] ?? r.speed ?? r.current_speed))
      .filter((v): v is number => v !== null);
    const medRaw =
      rawSampleSpeeds.length > 0
        ? [...rawSampleSpeeds].sort((a, b) => a - b)[Math.floor(rawSampleSpeeds.length / 2)]
        : 0;
    return medRaw > 15 ? 0.01 * KNOTS_PER_MPS : KNOTS_PER_MPS;
  }

  private normalizeRowBasedToColumnBased(rows: any[]): any[] {
    const isRowBased = rows.some(
      (r) => r && (r.bin != null || r.bin_number != null || r.bin_no != null)
    );
    if (!isRowBased) return rows;

    const grouped = new Map<string, any>();
    for (const r of rows) {
      const key = String(r.date || r.datetime || '');
      if (!key) continue;
      if (!grouped.has(key)) {
        grouped.set(key, { ...r });
      }
      const target = grouped.get(key)!;
      const b = parseInt(r.bin ?? r.bin_number ?? r.bin_no ?? 1, 10);
      if (Number.isFinite(b) && b > 0) {
        if (r.speed != null) target[`bin_${b}_speed`] = r.speed;
        if (r.direction != null) target[`bin_${b}_direction`] = r.direction;
        if (r.u != null) target[`bin_${b}_u`] = r.u;
        if (r.v != null) target[`bin_${b}_v`] = r.v;
      }
    }
    return Array.from(grouped.values());
  }

  private aggregateLocation(
    item: OverallReportFileItem,
    rows: any[],
    meta: { model: string; binSize: number | null; blank: number | null }
  ): LocationProcessedData {
    if (!rows || rows.length === 0) {
      throw new Error(`No valid ADCP records found in "${item.fileName}".`);
    }

    const normalizedRows = this.normalizeRowBasedToColumnBased(rows);
    const sorted = [...normalizedRows]
      .filter((r) => r.date && !isNaN(new Date(r.date).getTime()))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    if (sorted.length < 3) {
      throw new Error(`Insufficient timestamped records in "${item.fileName}".`);
    }

    const bins = this.detectBins(sorted);
    const totalBins = bins.length > 0 ? bins.length : 1;
    const bottomBin = bins.length > 0 ? bins[0] : 1;
    const midBin = bins.length > 0 ? bins[Math.floor(bins.length / 2)] : 1;
    const surfaceBin = bins.length > 0 ? bins[bins.length - 1] : 1;

    const speedFactorToKnots = this.resolveSpeedFactorToKnots(sorted, bottomBin);

    const samples: NormalizedSamplePoint[] = sorted.map((r) => {
      const ms = new Date(r.date).getTime();
      const wl = this.toFinite(r.water_level ?? r.pressure ?? r.depth ?? r.wl) ?? 0;
      const bot = this.extractBinSpeedDir(r, bottomBin, speedFactorToKnots);
      const mid = this.extractBinSpeedDir(r, midBin, speedFactorToKnots);
      const sur = this.extractBinSpeedDir(r, surfaceBin, speedFactorToKnots);
      return {
        timeMs: ms,
        isoDate: r.date,
        waterLevelM: Number(wl.toFixed(3)),
        bottomSpeedKnots: bot.speed,
        bottomDirDeg: bot.dir,
        midSpeedKnots: mid.speed,
        midDirDeg: mid.dir,
        surfaceSpeedKnots: sur.speed,
        surfaceDirDeg: sur.dir,
      };
    });

    const startMs = samples[0].timeMs;
    const endMs = samples[samples.length - 1].timeMs;
    const durationDays = Math.max(1, Math.round((endMs - startMs) / 86400000));

    const deltas: number[] = [];
    for (let i = 1; i < samples.length; i++) {
      const d = (samples[i].timeMs - samples[i - 1].timeMs) / 1000;
      if (d > 0) deltas.push(d);
    }
    deltas.sort((a, b) => a - b);
    const samplingIntervalSec = deltas.length > 0 ? Math.round(deltas[Math.floor(deltas.length / 2)]) : 600;
    const expectedRecords = Math.max(samples.length, Math.round((endMs - startMs) / (samplingIntervalSec * 1000)) + 1);
    const completenessPct = Math.min(100, Number(((samples.length / expectedRecords) * 100).toFixed(2)));

    // Spring vs Neap Tide detection via daily tidal range (ignoring partial first/last days when full days exist)
    const dailyMap = new Map<string, { min: number; max: number; firstMs: number; lastMs: number; count: number }>();
    for (const s of samples) {
      const dayKey = s.isoDate.slice(0, 10);
      const entry = dailyMap.get(dayKey);
      if (!entry) {
        dailyMap.set(dayKey, {
          min: s.waterLevelM,
          max: s.waterLevelM,
          firstMs: s.timeMs,
          lastMs: s.timeMs,
          count: 1,
        });
      } else {
        if (s.waterLevelM < entry.min) entry.min = s.waterLevelM;
        if (s.waterLevelM > entry.max) entry.max = s.waterLevelM;
        if (s.timeMs < entry.firstMs) entry.firstMs = s.timeMs;
        if (s.timeMs > entry.lastMs) entry.lastMs = s.timeMs;
        entry.count++;
      }
    }

    const allDays = Array.from(dailyMap.values());
    const fullDays = allDays.filter((d) => d.lastMs - d.firstMs >= 18 * 3600 * 1000);
    const candidateDays = fullDays.length > 0 ? fullDays : allDays;

    let springDay = { midMs: (startMs + endMs) / 2, range: -1 };
    let neapDay = { midMs: (startMs + endMs) / 2, range: Infinity };
    for (const d of candidateDays) {
      const rng = d.max - d.min;
      const midMs = (d.firstMs + d.lastMs) / 2;
      if (rng > springDay.range) springDay = { midMs, range: rng };
      if (rng < neapDay.range) neapDay = { midMs, range: rng };
    }

    const halfWinMs = 12.5 * 3600 * 1000;
    const springStartMs = springDay.midMs - halfWinMs;
    const springEndMs = springDay.midMs + halfWinMs;
    const neapStartMs = neapDay.midMs - halfWinMs;
    const neapEndMs = neapDay.midMs + halfWinMs;

    const springSamples = samples.filter((s) => s.timeMs >= springStartMs && s.timeMs <= springEndMs);
    const neapSamples = samples.filter((s) => s.timeMs >= neapStartMs && s.timeMs <= neapEndMs);

    const wls = samples.map((s) => s.waterLevelM);
    const minWaterLevel = Math.min(...wls);
    const maxWaterLevel = Math.max(...wls);

    const extractedCoords = this.extractLatLonFromRows(sorted);
    const lat = item.latitude?.trim() || extractedCoords.lat || 'N/A';
    const lon = item.longitude?.trim() || extractedCoords.lon || 'N/A';

    return {
      locationName: item.locationName,
      fileName: item.fileName,
      instrumentModel: meta.model,
      deploymentDate: this.formatDateDdMmmYy(startMs),
      recoveryDate: this.formatDateDdMmmYy(endMs),
      startMs,
      endMs,
      durationDays,
      samplingIntervalSec,
      latitude: lat,
      longitude: lon,
      totalBins,
      binSizeM: meta.binSize,
      blankSpaceM: meta.blank,
      bottomBin,
      midBin,
      surfaceBin,
      totalRecords: samples.length,
      expectedRecords,
      completenessPct,
      springPeakDate: this.formatDateDdMmmYy(springDay.midMs),
      springStartMs,
      springEndMs,
      neapMinDate: this.formatDateDdMmmYy(neapDay.midMs),
      neapStartMs,
      neapEndMs,
      minWaterLevel: Number(minWaterLevel.toFixed(2)),
      maxWaterLevel: Number(maxWaterLevel.toFixed(2)),
      maxTidalRange: Number((maxWaterLevel - minWaterLevel).toFixed(2)),
      samples,
      bottomStats: this.computeLayerStats(samples, 'Bottom', bottomBin),
      midStats: this.computeLayerStats(samples, 'Mid', midBin),
      surfaceStats: this.computeLayerStats(samples, 'Surface', surfaceBin),
      springDistributions: {
        bottom: this.computeJointDistribution(springSamples, item.locationName, 'Bottom', bottomBin),
        mid: this.computeJointDistribution(springSamples, item.locationName, 'Mid', midBin),
        surface: this.computeJointDistribution(springSamples, item.locationName, 'Surface', surfaceBin),
      },
      neapDistributions: {
        bottom: this.computeJointDistribution(neapSamples, item.locationName, 'Bottom', bottomBin),
        mid: this.computeJointDistribution(neapSamples, item.locationName, 'Mid', midBin),
        surface: this.computeJointDistribution(neapSamples, item.locationName, 'Surface', surfaceBin),
      },
      fullDistributions: {
        bottom: this.computeJointDistribution(samples, item.locationName, 'Bottom', bottomBin),
        mid: this.computeJointDistribution(samples, item.locationName, 'Mid', midBin),
        surface: this.computeJointDistribution(samples, item.locationName, 'Surface', surfaceBin),
      },
      tidalStreamHW: this.computeTidalStreamHW(samples, springDay.midMs, neapDay.midMs),
    };
  }

  private computeLayerStats(
    samples: NormalizedSamplePoint[],
    layerName: 'Bottom' | 'Mid' | 'Surface',
    binNumber: number
  ): LayerFlowStats {
    const getSpd = (s: NormalizedSamplePoint) =>
      layerName === 'Bottom' ? s.bottomSpeedKnots : layerName === 'Mid' ? s.midSpeedKnots : s.surfaceSpeedKnots;
    const getDir = (s: NormalizedSamplePoint) =>
      layerName === 'Bottom' ? s.bottomDirDeg : layerName === 'Mid' ? s.midDirDeg : s.surfaceDirDeg;

    let maxSpd = 0;
    let sumSpd = 0;
    let cnt = 0;
    let floodMax = 0;
    let ebbMax = 0;
    let fU = 0;
    let fV = 0;
    let eU = 0;
    let eV = 0;

    for (let i = 0; i < samples.length; i++) {
      const spd = getSpd(samples[i]);
      const dir = getDir(samples[i]);
      if (spd === null || dir === null) continue;

      cnt++;
      sumSpd += spd;
      if (spd > maxSpd) maxSpd = spd;

      const prevWl = i > 0 ? samples[i - 1].waterLevelM : samples[i].waterLevelM;
      const nextWl = i < samples.length - 1 ? samples[i + 1].waterLevelM : samples[i].waterLevelM;
      const isFlood = nextWl - prevWl >= 0;

      const rad = (dir * Math.PI) / 180;
      const u = spd * Math.sin(rad);
      const v = spd * Math.cos(rad);

      if (isFlood) {
        if (spd > floodMax) floodMax = spd;
        fU += u;
        fV += v;
      } else {
        if (spd > ebbMax) ebbMax = spd;
        eU += u;
        eV += v;
      }
    }

    const floodDir = ((Math.atan2(fU, fV) * 180) / Math.PI + 360) % 360;
    const ebbDir = ((Math.atan2(eU, eV) * 180) / Math.PI + 360) % 360;

    return {
      layerName,
      binNumber,
      maxSpeedKnots: Number(maxSpd.toFixed(2)),
      meanSpeedKnots: cnt > 0 ? Number((sumSpd / cnt).toFixed(2)) : 0,
      floodMaxSpeedKnots: Number(floodMax.toFixed(2)),
      floodDominantDirDeg: Number(floodDir.toFixed(1)),
      floodDominantCompass: this.compassFromDeg(floodDir),
      ebbMaxSpeedKnots: Number(ebbMax.toFixed(2)),
      ebbDominantDirDeg: Number(ebbDir.toFixed(1)),
      ebbDominantCompass: this.compassFromDeg(ebbDir),
    };
  }

  private computeJointDistribution(
    samples: NormalizedSamplePoint[],
    locationName: string,
    layerName: 'Bottom' | 'Mid' | 'Surface',
    binNumber: number
  ): JointDistributionTable {
    const counts: number[][] = Array.from({ length: 24 }, () => [0, 0, 0, 0, 0]);
    let totalValid = 0;

    for (const s of samples) {
      const spd =
        layerName === 'Bottom' ? s.bottomSpeedKnots : layerName === 'Mid' ? s.midSpeedKnots : s.surfaceSpeedKnots;
      const dir =
        layerName === 'Bottom' ? s.bottomDirDeg : layerName === 'Mid' ? s.midDirDeg : s.surfaceDirDeg;
      if (spd === null || dir === null) continue;

      const dirIdx = Math.min(23, Math.max(0, Math.floor((((dir % 360) + 360) % 360) / 15)));
      const spdIdx = spd < 0.2 ? 0 : spd < 0.4 ? 1 : spd < 0.6 ? 2 : spd < 0.8 ? 3 : 4;
      counts[dirIdx][spdIdx]++;
      totalValid++;
    }

    const colTotalsPct = [0, 0, 0, 0, 0];
    const rows: JointDistributionCell[] = counts.map((rowCounts, idx) => {
      const binsPct = rowCounts.map((c, cIdx) => {
        const pct = totalValid > 0 ? Number(((c / totalValid) * 100).toFixed(2)) : 0;
        colTotalsPct[cIdx] += pct;
        return pct;
      });
      const rowTotalPct = Number(binsPct.reduce((a, b) => a + b, 0).toFixed(2));
      return {
        dirLabel: `${idx * 15} - ${(idx + 1) * 15}`,
        binsPct,
        rowTotalPct,
      };
    });

    const roundedCols = colTotalsPct.map((c) => Number(c.toFixed(2)));
    const grandTotalPct = Number(roundedCols.reduce((a, b) => a + b, 0).toFixed(2));

    return {
      locationName,
      layerName,
      binNumber,
      rows,
      colTotalsPct: roundedCols,
      grandTotalPct,
    };
  }

  private computeTidalStreamHW(
    samples: NormalizedSamplePoint[],
    springMidMs: number,
    neapMidMs: number
  ): TidalStreamHWRow[] {
    const minDataMs = samples[0]?.timeMs ?? springMidMs;
    const maxDataMs = samples[samples.length - 1]?.timeMs ?? springMidMs;
    const hasMargin = maxDataMs - minDataMs > 13 * 3600 * 1000;
    const safeMinMs = hasMargin ? minDataMs + 6 * 3600 * 1000 : minDataMs;
    const safeMaxMs = hasMargin ? maxDataMs - 6 * 3600 * 1000 : maxDataMs;

    const findPeakHW = (centerMs: number): number => {
      const clampedCenter = Math.min(safeMaxMs, Math.max(safeMinMs, centerMs));
      let win = samples.filter(
        (s) =>
          Math.abs(s.timeMs - clampedCenter) <= 12 * 3600 * 1000 &&
          s.timeMs >= safeMinMs &&
          s.timeMs <= safeMaxMs
      );
      if (win.length === 0) {
        win = samples.filter((s) => s.timeMs >= safeMinMs && s.timeMs <= safeMaxMs);
      }
      if (win.length === 0) {
        win = samples.filter((s) => Math.abs(s.timeMs - centerMs) <= 12 * 3600 * 1000);
      }
      if (win.length === 0) return clampedCenter;
      return win.reduce((best, cur) => (cur.waterLevelM > best.waterLevelM ? cur : best), win[0]).timeMs;
    };

    const springHW = findPeakHW(springMidMs);
    const neapHW = findPeakHW(neapMidMs);

    const sampleAtOffset = (hwMs: number, hrOffset: number) => {
      const target = hwMs + hrOffset * 3600 * 1000;
      let closest: NormalizedSamplePoint | null = null;
      let minDiff = Infinity;
      for (const s of samples) {
        const diff = Math.abs(s.timeMs - target);
        if (diff < minDiff) {
          minDiff = diff;
          closest = s;
        }
      }
      if (!closest || minDiff > 45 * 60 * 1000) return { speed: null, dir: null };
      return {
        speed: closest.midSpeedKnots !== null ? Number(closest.midSpeedKnots.toFixed(2)) : null,
        dir: closest.midDirDeg !== null ? Number(closest.midDirDeg.toFixed(0)) : null,
      };
    };

    const rows: TidalStreamHWRow[] = [];
    for (let h = -6; h <= 6; h++) {
      const sp = sampleAtOffset(springHW, h);
      const np = sampleAtOffset(neapHW, h);
      rows.push({
        hourOffset: h,
        hourLabel: h === 0 ? 'HW' : h > 0 ? `+${h}h` : `${h}h`,
        springSpeedKnots: sp.speed,
        springDirDeg: sp.dir,
        neapSpeedKnots: np.speed,
        neapDirDeg: np.dir,
      });
    }
    return rows;
  }

  static get SpeedBinLabels(): string[] {
    return SPEED_BIN_LABELS;
  }
}
