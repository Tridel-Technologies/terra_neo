import { CommonModule } from '@angular/common';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { Component, OnInit, Input } from '@angular/core';
import { BatteryComponent } from './battery/battery.component';
import { tap } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { FormsModule } from '@angular/forms';
import { UnitService, UnitSettings } from '../settings/unit.service';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { TooltipModule } from 'primeng/tooltip';
import { Direction1Component } from '../widget/direction1/direction1.component';
import { GlobalConfig } from '../global/app.global';
import { BaseComponent } from '../base/base.component';
import { ChangeDetectorRef } from '@angular/core';
import { AwacDataModel } from './dash_model.model';
import { LoaderComponent } from '../widget/loader/loader.component';
import {
  evaluateTilt,
  applyTiltCorrectionToVector,
  TiltEvaluation,
} from '../shared/tilt-correction.util';

interface Files {
  folder_id: number;
  files: fileData[];
  folder_name: string;
  timestamp: string;
}
interface fileData {
  file_id: number;
  file_name: string;
  is_processed: boolean;
  battery_unit_to: string;
  coord_unit_to: string;
  current_direction_unit_to: string;
  current_speed_unit_to: string;
  depth_unit_to: string;
  water_level_unit_to: string;
  type: string;
  orientation?: string;
  depth?: string | number | null;
  blank_space?: string | number | null;
  bin_interval?: string | number | null;
  has_wave_data?: boolean;
  wave_burst_count?: number;
  wave_height_unit_to?: string;
  wave_period_unit_to?: string;
  wave_direction_unit_to?: string;
  instrument_meta?: any;
}
interface dashdata {
  id: string;
  tide: string;
  dateTime: string;
  depth: string;
  battery: string;
  current_speed: string;
  current_direction: string;
  current_speed_b_6: string;
  current_dir_b_6: string;
  current_speed_after_6: string;
  current_dir_after_6: string;
  lat: string;
  lon: string;
  pitch?: string | number | null;
  roll?: string | number | null;
  temperature?: string | number | null;
  heading?: string | number | null;
}

export interface HighWaterTime {
  rank: number;
  datetime: string;
  water_level: number;
  dateFormatted: string;
}

@Component({
  selector: 'app-dashboard',
  imports: [
    HttpClientModule,
    CommonModule,
    BatteryComponent,
    FormsModule,
    ToggleSwitchModule,
    TooltipModule,
    Direction1Component,
    LoaderComponent,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
  providers: [GlobalConfig],
})
export class DashboardComponent implements OnInit {
  isFilesLoading: boolean = false;
  loading: boolean = false;
  @Input() timezone!: string;
  @Input() dir: boolean = false;
  expandedFolders: boolean[] = [];
  opened_file!: string;
  openedFolder!: number;
  selectedFiles: any[] = [];
  isMulti: boolean = false;
  main_table: any[] = [];
  uniqueTimestamps: any[] = [];
  visibleTimestamps: any[] = [];
  private timestampPageSize: number = 150;
  private rowByDateMap = new Map<string, any>();
  private fileDataCache = new Map<number, any[]>();
  private waveDataCache = new Map<number, any>();
  cachedFileMeta: fileData | undefined = undefined;
  current_hours_data: any[] = [];
  files_list: Files[] = [];
  selected_folder_name!: string;
  selected_data: dashdata = {
    id: '',
    tide: '',
    dateTime: '',
    depth: '',
    battery: '',
    current_speed: '',
    current_direction: '',
    lat: '',
    lon: '',
    pitch: null,
    roll: null,
    temperature: null,
    heading: null,
    current_speed_b_6: '',
    current_dir_b_6: '',
    current_speed_after_6: '',
    current_dir_after_6: '',
  };
  before_data!: any[];
  after_data!: any[];
  isLive: boolean = true;
  isWaveView: boolean = false;
  bf_tide!: number;
  af_tide!: number;
  bf_c_speed!: number;
  af_c_speed!: number;
  bf_c_dir!: number;
  af_c_dir!: number;
  high_watel_level: any[] = [];
  isbefore: boolean = true;
  currentData!: any;
  @Input() enableDir: boolean = false;
  latutude!: string;
  longitude!: string;
  private baseUrl: string;
  dateFormat!: string;

  // High Water Times properties
  highWaterTimes: HighWaterTime[] = [];
  selectedHighWaterTime: HighWaterTime | null = null;

  // awac variables
  isAwac: boolean = false;
  isVrs: boolean = false;
  fileType: string = '';
  selected_hour_name: string = 'Current';

  get hasSensorParams(): boolean {
    const d = this.selected_data;
    if (!d) return false;
    return (
      (d.pitch != null && d.pitch !== '' && d.pitch !== 'N/A') ||
      (d.roll != null && d.roll !== '' && d.roll !== 'N/A') ||
      (d.temperature != null && d.temperature !== '' && d.temperature !== 'N/A') ||
      (d.heading != null && d.heading !== '' && d.heading !== 'N/A')
    );
  }

  get selectedTiltEval(): TiltEvaluation {
    return evaluateTilt(this.selected_data?.pitch, this.selected_data?.roll);
  }

  get tiltCorrectedSpeedDisplay(): string | null {
    const evalRes = this.selectedTiltEval;
    if (!evalRes.hasTilt || this.selected_data?.current_speed == null) return null;
    const rawSpeed = this.parseFloat(this.selected_data.current_speed);
    if (!Number.isFinite(rawSpeed)) return null;
    const corr = applyTiltCorrectionToVector(
      rawSpeed,
      this.selected_data.current_direction,
      this.selected_data.pitch,
      this.selected_data.roll
    );
    return String(
      this.convertcoored(corr.speed, this.speed_unit, this.unitssTo?.currentSpeed || this.speed_unit)
    );
  }

  get tiltDatasetSummary(): { warnCount: number; critCount: number; total: number } {
    const rows = Array.isArray(this.uniqueTimestamps) ? this.uniqueTimestamps : [];
    let warnCount = 0;
    let critCount = 0;
    let total = 0;
    for (const r of rows) {
      const ev = evaluateTilt(r?.pitch, r?.roll);
      if (!ev.hasTilt) continue;
      total++;
      if (ev.status === 'critical') critCount++;
      else if (ev.status === 'warning') warnCount++;
    }
    return { warnCount, critCount, total };
  }

  constructor(
    private http: HttpClient,
    private toast: ToastrService,
    private unitSerive: UnitService,
    private globe: BaseComponent,
    private globall: GlobalConfig,
    private cdr: ChangeDetectorRef
  ) {
    this.baseUrl = new GlobalConfig().baseUrl;
  }

  units: UnitSettings = {
    waterLevel: '',
    currentSpeed: '',
    currentDirection: '',
    battery: '',
    depth: '',
    latandlong: '',
    datetime: '',
  };

  truncate(value: string | number): number {
    return Math.floor(parseFloat(value as string));
  }
  parseFloat(value: any): number {
    return parseFloat(value);
  }

  /**
   * Find top 6 high water times from tide data
   * Ensures they are at least 6 hours apart
   */
  /**
   * Find top 6 high water times (local maxima)
   * from the full dataset across all dates
   */
  getTop3HighAndLowWaterTimes(): {
    high: HighWaterTime[];
    low: HighWaterTime[];
  } {
    if (!this.main_table || this.main_table.length === 0) {
      return { high: [], low: [] };
    }

    const validData = this.main_table
      .map((d) => ({
        datetime: d.date,
        water_level: parseFloat(d.water_level ?? d.pressure),
      }))
      .filter((d) => !isNaN(d.water_level));

    if (validData.length < 3) {
      console.warn('Not enough valid tide data to find 3 highs and 3 lows');
      return { high: [], low: [] };
    }

    const highs: HighWaterTime[] = [];
    const lows: HighWaterTime[] = [];
    const neighborhood = 4; // check 4 points before and after

    for (let i = neighborhood; i < validData.length - neighborhood; i++) {
      const curr = validData[i].water_level;

      // Check if this is a high tide
      let isHigh = true;
      for (let j = i - neighborhood; j <= i + neighborhood; j++) {
        if (j === i) continue;
        if (validData[j].water_level >= curr) {
          isHigh = false;
          break;
        }
      }
      if (isHigh) {
        highs.push({
          rank: 0,
          datetime: validData[i].datetime,
          water_level: curr,
          dateFormatted: this.formatHighWaterTimeDisplay(validData[i].datetime),
        });
      }

      // Check if this is a low tide
      let isLow = true;
      for (let j = i - neighborhood; j <= i + neighborhood; j++) {
        if (j === i) continue;
        if (validData[j].water_level <= curr) {
          isLow = false;
          break;
        }
      }
      if (isLow) {
        lows.push({
          rank: 0,
          datetime: validData[i].datetime,
          water_level: curr,
          dateFormatted: this.formatHighWaterTimeDisplay(validData[i].datetime),
        });
      }
    }

    // Pick top 3 highs and lows by water level
    const topHighs = highs
      .sort((a, b) => b.water_level - a.water_level)
      .slice(0, 3)
      .map((d, i) => ({ ...d, rank: i + 1 }));

    const topLows = lows
      .sort((a, b) => a.water_level - b.water_level)
      .slice(0, 3)
      .map((d, i) => ({ ...d, rank: i + 1 }));

    return { high: topHighs, low: topLows };
  }

  /**
   * Format high water time for dropdown display
   */
  formatHighWaterTimeDisplay(datetime: string): string {
    const date = new Date(datetime);
    const day = date.getDate();
    const month = date.toLocaleDateString('en-US', { month: 'short' });
    const time = date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    return `${day} ${month} at ${time}`;
  }

  /**
   * Handle high water time selection change
   */
  onHighWaterTimeChange() {
    if (this.selectedHighWaterTime) {
      this.processHighWaterTimeData(this.selectedHighWaterTime);
    }
  }

  /**
   * Process data for selected high water time (±6 hours)
   */
  processHighWaterTimeData(highWaterTime: HighWaterTime) {
    const targetDateTime = new Date(highWaterTime.datetime);
    let bf: any[] = [];
    let af: any[] = [];

    const matchingEntry = this.main_table.find(
      (item) =>
        new Date(item.date).getTime() ===
        new Date(highWaterTime.datetime).getTime()
    );

    if (matchingEntry) {
      this.currentData = matchingEntry;

      for (let i = 1; i <= 6; i++) {
        const beforeHour = new Date(
          targetDateTime.getTime() - i * 60 * 60 * 1000
        );
        const afterHour = new Date(
          targetDateTime.getTime() + i * 60 * 60 * 1000
        );

        const beforeHourData = this.main_table.filter((item) => {
          const itemDate = new Date(item.date);
          return (
            itemDate.getFullYear() === beforeHour.getFullYear() &&
            itemDate.getMonth() === beforeHour.getMonth() &&
            itemDate.getDate() === beforeHour.getDate() &&
            itemDate.getHours() === beforeHour.getHours()
          );
        });

        const afterHourData = this.main_table.filter((item) => {
          const itemDate = new Date(item.date);
          return (
            itemDate.getFullYear() === afterHour.getFullYear() &&
            itemDate.getMonth() === afterHour.getMonth() &&
            itemDate.getDate() === afterHour.getDate() &&
            itemDate.getHours() === afterHour.getHours()
          );
        });

        bf.push([...beforeHourData]);
        af.push([...afterHourData]);
      }

      this.current_hours_data = [];
      this.current_hours_data.push(bf);
      this.current_hours_data.push(af);

      const stationId =
        matchingEntry.station_id ||
        matchingEntry.file_name ||
        matchingEntry.fileName ||
        this.opened_file ||
        this.selectedFiles[0]?.file_name ||
        '';

      const data: dashdata = {
        id: stationId,
        tide: matchingEntry.water_level ?? matchingEntry.pressure,
        dateTime: matchingEntry.date,
        battery: matchingEntry.battery,
        depth: matchingEntry.depth,
        current_speed: matchingEntry.speed,
        current_direction: matchingEntry.direction,
        lat: matchingEntry.lat != null && matchingEntry.lat !== '' ? matchingEntry.lat : this.latutude,
        lon: matchingEntry.lon != null && matchingEntry.lon !== '' ? matchingEntry.lon : this.longitude,
        pitch: matchingEntry.pitch ?? null,
        roll: matchingEntry.roll ?? null,
        temperature: matchingEntry.temperature ?? null,
        heading: matchingEntry.heading ?? null,
        current_speed_b_6: bf[0]?.[0]?.speed || '',
        current_dir_b_6: bf[0]?.[0]?.direction || '',
        current_speed_after_6: af[0]?.[0]?.speed || '',
        current_dir_after_6: af[0]?.[0]?.direction || '',
      };

      this.selected_data = data;
      this.before_data = bf.reverse();
      this.after_data = af;
      this.__assign();
      if (this.isVrs) {
        this.current_bins = this.extractBinsFromRow(matchingEntry);
      }
      this.cdr.detectChanges();
    } else {
      console.error(
        'No matching entry found for datetime:',
        highWaterTime.datetime
      );
      this.toast.error(
        'No data found for the selected high water time.',
        'Error'
      );
    }
  }

  toggle_tap() {
    // Find all high water times
    // this.highWaterTimes = this.getTop6HighWaterTimes();
    const { high, low } = this.getTop3HighAndLowWaterTimes();
    this.highWaterTimes = [...high, ...low];

    if (this.highWaterTimes.length === 0) {
      this.toast.error('No high water level data found in this file.', 'Error');
      return;
    }

    // Select the first (highest) high water time by default
    this.selectedHighWaterTime = this.highWaterTimes[0];

    this.isLive = !this.isLive;

    if (this.isLive) {
      this.tap_date(this.main_table[0].date, this.main_table[0].time);
    } else {
      // Process the selected high water time
      this.processHighWaterTimeData(this.selectedHighWaterTime);
    }
  }

  timee: number = 6;
  changeTime(index: number) {
    this.hours = index;
    const prevHourName = this.selected_hour_name;
    this.__assign();
    const stillVisible = this.filteredAvgData.find((d) => d.name === prevHourName);
    if (stillVisible) {
      this.selectAvgHour(stillVisible);
    }
  }

  hours: number = 6;

  onBeforeToggleChange() {
    const isStillVisible = this.filteredAvgData.some(
      (item) => item.name === this.selected_hour_name
    );
    if (!isStillVisible) {
      const currentItem = this.avgData.find((d) => d.name === 'Current');
      if (currentItem) {
        this.selectAvgHour(currentItem);
      }
    }
  }

  getAvailableBins(): number[] {
    const binNumbers = new Set<number>();
    const sample = this.main_table?.[0] || {};
    Object.keys(sample).forEach((k) => {
      const match = k.match(
        /^(?:bin_(\d+)_(?:speed|direction)|(?:speed|direction)_bin_?(\d+)|(?:speed|direction)#(\d+))$/i
      );
      if (match) {
        const num = parseInt(match[1] || match[2] || match[3], 10);
        if (!isNaN(num)) binNumbers.add(num);
      }
    });

    let sortedBins = Array.from(binNumbers).sort((a, b) => a - b);
    if (sortedBins.length === 0 && this.isVrs) {
      for (let i = 1; i <= 38; i++) {
        if (
          sample[`bin_${i}_speed`] !== undefined ||
          sample[`speed_bin${i}`] !== undefined ||
          sample[`bin_${i}_direction`] !== undefined ||
          sample[`direction_bin${i}`] !== undefined
        ) {
          sortedBins.push(i);
        }
      }
    }

    if (sortedBins.length === 0 && this.isVrs) {
      sortedBins = Array.from({ length: 38 }, (_, i) => i + 1);
    }

    return sortedBins;
  }

  extractBinsFromRow(row: any): any[] {
    if (!row || typeof row !== 'object') {
      return [];
    }
    const sortedBins = this.getAvailableBins();
    if (sortedBins.length === 0) return [];

    return sortedBins.map((b) => {
      const speedRaw =
        row[`bin_${b}_speed`] ??
        row[`speed_bin${b}`] ??
        row[`speed_bin_${b}`] ??
        row[`speed#${b}`] ??
        null;
      const dirRaw =
        row[`bin_${b}_direction`] ??
        row[`direction_bin${b}`] ??
        row[`direction_bin_${b}`] ??
        row[`direction#${b}`] ??
        null;

      const speedVal =
        speedRaw != null && speedRaw !== '' && !isNaN(parseFloat(speedRaw))
          ? parseFloat(speedRaw).toFixed(2)
          : speedRaw;
      const dirVal =
        dirRaw != null && dirRaw !== '' && !isNaN(parseFloat(dirRaw))
          ? parseFloat(dirRaw).toFixed(2)
          : dirRaw;

      return {
        binNumber: b,
        speed: speedVal,
        direction: dirVal,
        [`speed_bin${b}`]: speedVal,
        [`direction_bin${b}`]: dirVal,
        [`bin_${b}_speed`]: speedVal,
        [`bin_${b}_direction`]: dirVal,
      };
    });
  }

  calculateAverageBins(entries: any[], targetDate?: Date): any[] {
    const sortedBins = this.getAvailableBins();
    if (sortedBins.length === 0) return [];

    if (!Array.isArray(entries) || entries.length === 0) {
      if (targetDate && this.main_table && this.main_table.length > 0) {
        const targetTime = targetDate.getTime();
        let closestEntry = this.main_table[0];
        let minDiff = Math.abs(new Date(closestEntry.date).getTime() - targetTime);
        for (let i = 1; i < this.main_table.length; i++) {
          const itemTime = new Date(this.main_table[i].date).getTime();
          if (!isNaN(itemTime)) {
            const diff = Math.abs(itemTime - targetTime);
            if (diff < minDiff) {
              minDiff = diff;
              closestEntry = this.main_table[i];
            }
          }
        }
        return this.extractBinsFromRow(closestEntry);
      }
      return sortedBins.map((b) => ({
        binNumber: b,
        speed: null,
        direction: null,
        [`speed_bin${b}`]: null,
        [`direction_bin${b}`]: null,
        [`bin_${b}_speed`]: null,
        [`bin_${b}_direction`]: null,
      }));
    }

    return sortedBins.map((b) => {
      let totalSpeed = 0, countSpeed = 0;
      let totalDir = 0, countDir = 0;

      for (const entry of entries) {
        const s =
          entry[`bin_${b}_speed`] ??
          entry[`speed_bin${b}`] ??
          entry[`speed_bin_${b}`] ??
          entry[`speed#${b}`];
        if (s != null && s !== '') {
          const num = parseFloat(s);
          if (!isNaN(num)) {
            totalSpeed += num;
            countSpeed++;
          }
        }

        const d =
          entry[`bin_${b}_direction`] ??
          entry[`direction_bin${b}`] ??
          entry[`direction_bin_${b}`] ??
          entry[`direction#${b}`];
        if (d != null && d !== '') {
          const num = parseFloat(d);
          if (!isNaN(num)) {
            totalDir += num;
            countDir++;
          }
        }
      }

      const avgSpeed = countSpeed > 0 ? (totalSpeed / countSpeed).toFixed(2) : null;
      const avgDir = countDir > 0 ? (totalDir / countDir).toFixed(2) : null;

      return {
        binNumber: b,
        speed: avgSpeed,
        direction: avgDir,
        [`speed_bin${b}`]: avgSpeed,
        [`direction_bin${b}`]: avgDir,
        [`bin_${b}_speed`]: avgSpeed,
        [`bin_${b}_direction`]: avgDir,
      };
    });
  }

  selectAvgHour(item: any) {
    if (!item) return;
    this.selected_hour_name = item.name;
    this.selected_data = {
      ...this.selected_data,
      dateTime: item.date,
      tide: item.tide !== 'N/A' ? item.tide : this.selected_data.tide,
      current_speed: item.speed !== 'N/A' ? item.speed : this.selected_data.current_speed,
      current_direction: item.direction !== 'N/A' ? item.direction : this.selected_data.current_direction,
      pitch: item.pitch !== 'N/A' ? item.pitch : this.selected_data.pitch,
      roll: item.roll !== 'N/A' ? item.roll : this.selected_data.roll,
      temperature: item.temperature !== 'N/A' ? item.temperature : this.selected_data.temperature,
      heading: item.heading !== 'N/A' ? item.heading : this.selected_data.heading,
    };
    if (this.isVrs || this.getAvailableBins().length > 0) {
      if (item.bins && item.bins.length > 0) {
        this.current_bins = [...item.bins];
      } else if (item.date) {
        this.current_bins = this.calculateAverageBins([], new Date(item.date));
      }
    }
    this.syncClosestWaveBurst(item.date);
    this.dir = false;
    this.directionTo = this.directionValue(
      parseFloat(this.selected_data.current_direction) || 0
    );
    setTimeout(() => {
      this.dir = true;
    }, 100);
    this.cdr.detectChanges();
  }

  __assign() {
    this.avgData = [];
    this.selected_hour_name = 'Current';
    const baseDate = new Date(this.currentData.date);

    for (let i = 6; i >= 1; i--) {
      const entries = this.before_data[6 - i] || [];
      const avg = this.ccalculateAverage(entries);
      const targetDate = new Date(baseDate.getTime() - i * 60 * 60 * 1000);
      const bins =
        this.isVrs || this.getAvailableBins().length > 0
          ? this.calculateAverageBins(entries, targetDate)
          : [];

      this.avgData.push({
        name: `${i} hour${i > 1 ? 's' : ''} before`,
        tide: avg.pressure.toFixed(2),
        speed: avg.speed.toFixed(2),
        direction: avg.direction.toFixed(2),
        pitch: avg.pitch != null ? avg.pitch.toFixed(2) : 'N/A',
        roll: avg.roll != null ? avg.roll.toFixed(2) : 'N/A',
        temperature: avg.temperature != null ? avg.temperature.toFixed(2) : 'N/A',
        heading: avg.heading != null ? avg.heading.toFixed(2) : 'N/A',
        date: targetDate,
        bins: bins,
      });
    }

    const currentBins = this.isVrs ? this.extractBinsFromRow(this.currentData) : [];
    const currentWl = this.currentData.water_level ?? this.currentData.pressure;
    this.avgData.push({
      name: 'Current',
      tide: currentWl?.toString() || 'N/A',
      speed: this.currentData.speed?.toString() || 'N/A',
      direction: this.currentData.direction?.toString() || 'N/A',
      pitch: this.currentData.pitch != null && this.currentData.pitch !== '' ? parseFloat(this.currentData.pitch).toFixed(2) : 'N/A',
      roll: this.currentData.roll != null && this.currentData.roll !== '' ? parseFloat(this.currentData.roll).toFixed(2) : 'N/A',
      temperature: this.currentData.temperature != null && this.currentData.temperature !== '' ? parseFloat(this.currentData.temperature).toFixed(2) : 'N/A',
      heading: this.currentData.heading != null && this.currentData.heading !== '' ? parseFloat(this.currentData.heading).toFixed(2) : 'N/A',
      date: this.currentData.date,
      bins: currentBins,
    });

    for (let i = 1; i <= 6; i++) {
      const entries = this.after_data[i - 1] || [];
      const avg = this.ccalculateAverage(entries);
      const targetDate = new Date(baseDate.getTime() + i * 60 * 60 * 1000);
      const bins =
        this.isVrs || this.getAvailableBins().length > 0
          ? this.calculateAverageBins(entries, targetDate)
          : [];

      this.avgData.push({
        name: `${i} hour${i > 1 ? 's' : ''} after`,
        tide: avg.pressure.toFixed(2),
        speed: avg.speed.toFixed(2),
        direction: avg.direction.toFixed(2),
        pitch: avg.pitch != null ? avg.pitch.toFixed(2) : 'N/A',
        roll: avg.roll != null ? avg.roll.toFixed(2) : 'N/A',
        temperature: avg.temperature != null ? avg.temperature.toFixed(2) : 'N/A',
        heading: avg.heading != null ? avg.heading.toFixed(2) : 'N/A',
        date: targetDate,
        bins: bins,
      });
    }

    if (this.isVrs) {
      const activeItem =
        this.avgData.find((d) => d.name === this.selected_hour_name) ||
        this.avgData.find((d) => d.name === 'Current');
      if (activeItem && activeItem.bins && activeItem.bins.length > 0) {
        this.current_bins = [...activeItem.bins];
      } else if (this.currentData) {
        this.current_bins = this.extractBinsFromRow(this.currentData);
      }
    }
  }

  get dynamicHeight(): number {
    const items = this.filteredAvgData.length;
    return items > 0 ? 95 / items : 13;
  }

  get filteredAvgData() {
    const total = 6 + Number(this.hours) + 1;
    const data = this.isbefore
      ? this.avgData.slice(6 - this.hours, 7)
      : this.avgData.slice(6, total);

    return data;
  }

  get slicedAvgData() {
    return this.isbefore
      ? this.avgData.slice(0, this.hours + 1)
      : this.avgData.slice(6, 6 + this.hours + 1);
  }

  ccalculateAverage(entries: any[] = []): {
    pressure: number;
    speed: number;
    direction: number;
    pitch: number | null;
    roll: number | null;
    temperature: number | null;
    heading: number | null;
  } {
    if (!Array.isArray(entries)) {
      entries = [];
    }
    let totalPressure = 0,
      totalSpeed = 0,
      totalDirection = 0;
    let count = entries.length;

    let totalPitch = 0, countPitch = 0;
    let totalRoll = 0, countRoll = 0;
    let totalTemp = 0, countTemp = 0;
    let totalHeading = 0, countHeading = 0;

    for (let entry of entries) {
      totalPressure += parseFloat(entry?.water_level ?? entry?.pressure) || 0;
      totalSpeed += parseFloat(entry?.speed) || 0;
      totalDirection += parseFloat(entry?.direction) || 0;

      if (entry?.pitch != null && entry?.pitch !== '') {
        const v = parseFloat(entry.pitch);
        if (!isNaN(v)) { totalPitch += v; countPitch++; }
      }
      if (entry?.roll != null && entry?.roll !== '') {
        const v = parseFloat(entry.roll);
        if (!isNaN(v)) { totalRoll += v; countRoll++; }
      }
      if (entry?.temperature != null && entry?.temperature !== '') {
        const v = parseFloat(entry.temperature);
        if (!isNaN(v)) { totalTemp += v; countTemp++; }
      }
      if (entry?.heading != null && entry?.heading !== '') {
        const v = parseFloat(entry.heading);
        if (!isNaN(v)) { totalHeading += v; countHeading++; }
      }
    }

    return {
      pressure: count ? totalPressure / count : 0,
      speed: count ? totalSpeed / count : 0,
      direction: count ? totalDirection / count : 0,
      pitch: countPitch ? totalPitch / countPitch : null,
      roll: countRoll ? totalRoll / countRoll : null,
      temperature: countTemp ? totalTemp / countTemp : null,
      heading: countHeading ? totalHeading / countHeading : null,
    };
  }

  filterByHour(dataArray: any[]): any[] {
    const date = dataArray[0].date;
    const targetDate = new Date(date);

    return dataArray.filter((item) => {
      const itemDate = new Date(item.date);
      return (
        itemDate.getFullYear() === targetDate.getFullYear() &&
        itemDate.getMonth() === targetDate.getMonth() &&
        itemDate.getDate() === targetDate.getDate() &&
        itemDate.getHours() === targetDate.getHours()
      );
    });
  }
  current_bins: any[] = [];
  waveDataList: any[] = [];
  selectedWaveBurst: any = null;
  waveUnitMeta: { height: string; period: string; direction: string } = {
    height: 'm',
    period: 's',
    direction: '°',
  };

  private syncClosestWaveBurst(refDateStr?: string): void {
    const validBursts = this.waveDataList.filter((w) => w && w.is_valid !== false);
    const pool = validBursts.length > 0 ? validBursts : this.waveDataList;
    if (pool.length === 0) {
      this.selectedWaveBurst = null;
      return;
    }
    if (!refDateStr) {
      this.selectedWaveBurst = pool[0];
      return;
    }
    const target = new Date(refDateStr).getTime();
    if (isNaN(target)) {
      this.selectedWaveBurst = pool[0];
      return;
    }
    let best = pool[0];
    let minDiff = Math.abs(new Date(best.datetime).getTime() - target);
    for (let i = 1; i < pool.length; i++) {
      const diff = Math.abs(new Date(pool[i].datetime).getTime() - target);
      if (diff < minDiff) {
        minDiff = diff;
        best = pool[i];
      }
    }
    this.selectedWaveBurst = best;
  }

  toggleWaveView(): void {
    if (!this.waveDataList || this.waveDataList.length === 0) {
      this.toast.info('No wave burst data available in the selected file.');
      return;
    }
    this.isWaveView = !this.isWaveView;
    if (this.isWaveView && !this.selectedWaveBurst && this.waveDataList.length > 0) {
      this.selectedWaveBurst = this.waveDataList[0];
    }
  }

  selectWaveBurst(burst: any): void {
    this.selectedWaveBurst = burst;
  }

  trackByWaveBurst(index: number, item: any): string {
    return `${item?.id ?? index}_${item?.datetime ?? ''}`;
  }

  getWaveArcDash(value: any, maxVal: number, arcLen: number): string {
    const num = parseFloat(value);
    if (isNaN(num) || num <= 0 || maxVal <= 0) return `0 ${arcLen}`;
    const ratio = Math.min(1, Math.max(0, num / maxVal));
    const filled = ratio * arcLen;
    return `${filled.toFixed(1)} ${arcLen}`;
  }

  getWaveHeightMax(): number {
    const hmax = parseFloat(this.selectedWaveBurst?.hmax);
    const hm0 = parseFloat(this.selectedWaveBurst?.hm0);
    const ref = Math.max(isNaN(hmax) ? 0 : hmax, isNaN(hm0) ? 0 : hm0, 2);
    return Math.ceil(ref * 1.25);
  }

  getWaveSeverityColor(hm0Val: any): string {
    const h = parseFloat(hm0Val);
    if (isNaN(h)) return '#0ea5e9';
    if (h < 0.5) return '#06b6d4'; // Calm / Smooth
    if (h < 1.25) return '#10b981'; // Slight
    if (h < 2.5) return '#f59e0b'; // Moderate
    return '#ef4444'; // Rough+
  }

  getDouglasSeaState(hm0Val: any): string {
    const h = parseFloat(hm0Val);
    if (isNaN(h)) return 'No Data';
    if (h === 0) return 'Calm (Glassy)';
    if (h < 0.1) return 'Calm (Rippled)';
    if (h < 0.5) return 'Smooth';
    if (h < 1.25) return 'Slight';
    if (h < 2.5) return 'Moderate';
    if (h < 4.0) return 'Rough';
    if (h < 6.0) return 'Very Rough';
    return 'High';
  }

  getWaveSpreadSectorPath(meanDirVal: any, spreadVal: any): string {
    const dir = parseFloat(meanDirVal);
    const spread = parseFloat(spreadVal);
    if (isNaN(dir)) return '';
    const halfSpread = !isNaN(spread) && spread > 0 ? Math.min(90, spread / 2) : 15;
    const cx = 100;
    const cy = 100;
    const r = 74;
    // Compass angle: 0 deg = North (top, -90 deg in SVG math)
    const startRad = ((dir - halfSpread - 90) * Math.PI) / 180;
    const endRad = ((dir + halfSpread - 90) * Math.PI) / 180;
    const x1 = cx + r * Math.cos(startRad);
    const y1 = cy + r * Math.sin(startRad);
    const x2 = cx + r * Math.cos(endRad);
    const y2 = cy + r * Math.sin(endRad);
    const largeArc = halfSpread * 2 > 180 ? 1 : 0;
    return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
  }

  getWaveSpectrumSparkline(burst: any): {
    linePath: string;
    areaPath: string;
    peakX: number;
    peakY: number;
    maxE: number;
    minF: number;
    maxF: number;
  } | null {
    if (!burst) return null;
    let freqs = burst.frequency_bins;
    let energy = burst.energy_spectrum;
    try {
      if (typeof freqs === 'string') freqs = JSON.parse(freqs);
      if (typeof energy === 'string') energy = JSON.parse(energy);
    } catch {
      return null;
    }
    if (!Array.isArray(freqs) || !Array.isArray(energy) || freqs.length < 2 || energy.length < 2) {
      return null;
    }
    const len = Math.min(freqs.length, energy.length);
    const minF = Number(freqs[0]) || 0;
    const maxF = Number(freqs[len - 1]) || 1;
    const spanF = Math.max(maxF - minF, 0.001);
    let maxE = 0;
    let peakIdx = 0;
    for (let i = 0; i < len; i++) {
      const e = Number(energy[i]) || 0;
      if (e > maxE) {
        maxE = e;
        peakIdx = i;
      }
    }
    if (maxE <= 0) maxE = 1;

    const w = 280;
    const h = 110;
    const padX = 8;
    const padY = 10;
    const plotW = w - padX * 2;
    const plotH = h - padY * 2;

    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < len; i++) {
      const f = Number(freqs[i]) || 0;
      const e = Number(energy[i]) || 0;
      const x = padX + ((f - minF) / spanF) * plotW;
      const y = h - padY - (e / maxE) * plotH;
      pts.push({ x, y });
    }

    const linePath = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(h - padY).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(h - padY).toFixed(1)} Z`;

    return {
      linePath,
      areaPath,
      peakX: pts[peakIdx].x,
      peakY: pts[peakIdx].y,
      maxE,
      minF,
      maxF,
    };
  }

  toNum(val: any): number {
    const n = parseFloat(val);
    return isNaN(n) ? 0 : n;
  }

  tap_date(date: string, time: string, directRow?: any) {
    const row =
      directRow ||
      this.rowByDateMap.get(date) ||
      this.main_table[0] ||
      ({} as any);

    if (this.isVrs || this.getAvailableBins().length > 0) {
      this.current_bins = this.extractBinsFromRow(row);
    } else {
      this.current_bins = [];
    }
    this.syncClosestWaveBurst(row?.date || row?.datetime);

    const wlVal = row.water_level ?? row.pressure;
    const data: dashdata = {
      id: row.station_id || row.fileName || row.file_name || this.opened_file || this.selectedFiles[0]?.file_name || '',
      tide: wlVal != null ? wlVal : '',
      dateTime: row.date,
      depth: (row.depth != null && row.depth !== '') ? row.depth : (this.cachedFileMeta?.depth ?? wlVal ?? 0),
      battery: row.battery != null ? row.battery : '',
      current_speed: row.speed ?? row.bin_1_speed ?? row.speed_bin1 ?? '',
      current_direction: row.direction ?? row.bin_1_direction ?? row.direction_bin1 ?? '',
      lat: row.lat != null && row.lat !== '' ? row.lat : this.latutude,
      lon: row.lon != null && row.lon !== '' ? row.lon : this.longitude,
      pitch: row.pitch ?? null,
      roll: row.roll ?? null,
      temperature: row.temperature ?? null,
      heading: row.heading ?? null,
      current_speed_b_6: '',
      current_dir_b_6: '',
      current_speed_after_6: '',
      current_dir_after_6: '',
    };
    this.selected_data = data;
    this.latutude = this.selected_data.lat;
    this.longitude = this.selected_data.lon;
    this.dir = true;
    this.directionTo = this.directionValue(
      parseFloat(this.selected_data.current_direction) || 0
    );
  }

  directionTo!: string;

  directionValue(degrees: number): string {
    if (isNaN(degrees) || degrees === null || degrees === undefined) return '';
    degrees = degrees % 360;
    if (degrees < 0) degrees += 360;
    if (degrees >= 348.75 || degrees < 11.25) return 'N';
    else if (degrees >= 11.25 && degrees < 33.75) return 'NNE';
    else if (degrees >= 33.75 && degrees < 56.25) return 'NE';
    else if (degrees >= 56.25 && degrees < 78.75) return 'ENE';
    else if (degrees >= 78.75 && degrees < 101.25) return 'E';
    else if (degrees >= 101.25 && degrees < 123.75) return 'ESE';
    else if (degrees >= 123.75 && degrees < 146.25) return 'SE';
    else if (degrees >= 146.25 && degrees < 168.75) return 'SSE';
    else if (degrees >= 168.75 && degrees < 191.25) return 'S';
    else if (degrees >= 191.25 && degrees < 213.75) return 'SSW';
    else if (degrees >= 213.75 && degrees < 236.25) return 'SW';
    else if (degrees >= 236.25 && degrees < 258.75) return 'WSW';
    else if (degrees >= 258.75 && degrees < 281.25) return 'W';
    else if (degrees >= 281.25 && degrees < 303.75) return 'WNW';
    else if (degrees >= 303.75 && degrees < 326.25) return 'NW';
    else return 'NNW';
  }

  fileID: number | undefined;
  Array_item: number[] = [1, 2, 3, 4, 5, 3, 6, 7, 8, 8, 9, 9, 10];
  unitssTo: UnitSettings = {
    battery: 'volts',
    currentDirection: '°',
    currentSpeed: 'm/s',
    depth: 'm',
    latandlong: 'dd',
    waterLevel: 'm',
    datetime: 'dd MMM yyyy HH:mm:ss',
  };

  ngOnInit(): void {
    const datetimeValue = JSON.parse(
      localStorage.getItem('unitSettings') ?? '{}'
    ).datetime;
    if (datetimeValue == '30-03-2025 12:00:00') {
      this.dateFormat = 'dd-MM-Y HH:mm:ss';
    } else if (datetimeValue == '03-30-2025 12:00:00') {
      this.dateFormat = 'MM-dd-Y HH:mm:ss';
    } else {
      this.dateFormat = 'dd MMM yyyy HH:mm:ss';
    }

    this.isFilesLoading = true;
    this.http.get(`${this.baseUrl}files`).subscribe({
      next: (response: any) => {
        this.files_list = response['data'] || [];

        const folderWithFiles = this.files_list.find(
          (folder) => folder.files && folder.files.length > 0
        );

        this.fileID = this.globe.fileId;

        let folderIndex = -1;
        let selectedFile = null;
        let selectedFolder = null;

        if (this.fileID) {
          folderIndex = this.files_list.findIndex((folder) =>
            folder.files.some((file) => file.file_id === this.fileID)
          );
          if (folderIndex !== -1) {
            selectedFolder = this.files_list[folderIndex];
            selectedFile = selectedFolder.files.find(
              (file) => file.file_id === this.fileID
            );
          }
        }

        if (folderIndex === -1) {
          folderIndex = this.files_list.findIndex(
            (folder) => folder.files && folder.files.length > 0
          );
          if (folderIndex !== -1) {
            selectedFolder = this.files_list[folderIndex];
            selectedFile = selectedFolder.files[0];
          }
        }

        this.expandedFolders = this.files_list.map(
          (_, index) => index === folderIndex
        );

        if (selectedFolder && selectedFile) {
          this.openedFolder = selectedFolder.folder_id;
          this.selected_folder_name = selectedFolder.folder_name;

          this.selectedFiles = [
            {
              file_name: selectedFile.file_name,
              file_id: selectedFile.file_id,
            },
          ];
          this.opened_file = selectedFile.file_name;

          this.fileType = (selectedFile.type || '').toLowerCase();
          this.isVrs = this.fileType === 'vrs';
          this.isAwac = this.fileType === 'awac';

          this.open_file(selectedFile.file_name, selectedFile.file_id);
        } else {
          this.isFilesLoading = false;
        }
      },
      error: (err) => {
        console.error('Error fetching files:', err);
        this.isFilesLoading = false;
      },
    });
  }

  toggleFolder(index: number, folder_id: number) {
    this.openedFolder = folder_id;
    this.expandedFolders[index] = !this.expandedFolders[index];
  }

  private refreshSelectedFileMeta(): void {
    const selectedId = this.selectedFiles?.[0]?.file_id;
    if (selectedId && Array.isArray(this.files_list)) {
      for (const folder of this.files_list) {
        const match = folder.files?.find((f: any) => f.file_id === selectedId);
        if (match) {
          this.cachedFileMeta = match;
          return;
        }
      }
    }
    this.cachedFileMeta = undefined;
  }

  getSelectedFileMeta(): fileData | undefined {
    if (!this.cachedFileMeta) {
      this.refreshSelectedFileMeta();
    }
    return this.cachedFileMeta;
  }

  getSelectedFileOrientation(): string {
    return this.getSelectedFileMeta()?.orientation || 'downward';
  }

  toggleFileSelection(
    fileName: string,
    event: MouseEvent,
    file_id: number,
    folder_name: string,
    type: string
  ) {
    this.globe.fileId = file_id;
    this.selected_folder_name = folder_name;
    this.isLive = true;
    this.isMulti = false;
    this.selectedFiles = [
      {
        file_name: fileName,
        file_id: file_id,
      },
    ];

    this.fileType = (type || '').toLowerCase();
    this.isVrs = this.fileType === 'vrs';
    this.isAwac = this.fileType === 'awac';
    this.open_file(fileName, file_id);
  }

  getFileImage(fileName: string): string {
    const extension = (fileName || '').split('.').pop()?.toLowerCase();

    switch (extension) {
      case 'csv':
        return '../../assets/csv.png';
      case 'xlsx':
        return '../../assets/xl.png';
      case 'nmea':
        return '../../assets/nmea.png';
      default:
        return 'assets/file.png';
    }
  }

  formatDms(coordinate: string | number): string {
    if (typeof coordinate === 'string' && coordinate.includes(',')) {
      const parts = coordinate.split(',').map(Number);
      return `${parts[0]}°${parts[1]}'${parts[2]}''`;
    }

    const value =
      typeof coordinate === 'string' ? parseFloat(coordinate) : coordinate;
    const deg = Math.floor(value);
    const minFloat = (value - deg) * 60;
    const min = Math.floor(minFloat);
    const sec = (minFloat - min) * 60;

    return `${deg}°${min}'${sec.toFixed(2)}''`;
  }

  convertcoored(
    value: any,
    fromUnit: string,
    toUnit: string,
    isLatitude = false,
    isLongitude = false
  ): any {
    const maxVolt = 32;
    const dbarToMeters = (p: number) => (Number(p) * 10000) / (1025.0 * 9.81);
    const metersToDbar = (h: number) => (Number(h) * 1025.0 * 9.81) / 10000;

    const conversions: { [key: string]: (v: any) => any } = {
      'm-ft': (v) => v * 3.28084,
      'ft-m': (v) => v / 3.28084,
      'm-cm': (v) => v * 100,
      'cm-m': (v) => v / 100,
      'ft-cm': (v) => (v / 3.28084) * 100,
      'cm-ft': (v) => (v / 100) * 3.28084,
      'dbar-m': (v) => dbarToMeters(v),
      'm-dbar': (v) => metersToDbar(v),
      'dbar-ft': (v) => dbarToMeters(v) * 3.28084,
      'ft-dbar': (v) => metersToDbar(Number(v) / 3.28084),
      'dbar-cm': (v) => dbarToMeters(v) * 100,
      'cm-dbar': (v) => metersToDbar(Number(v) / 100),
      'm/s-knots': (v) => v * 1.94384,
      'knots-m/s': (v) => v / 1.94384,
      'radians-°': (v) => v * (180 / Math.PI),
      '°-radians': (v) => v * (Math.PI / 180),
      'volts-%': (v) => (v / maxVolt) * 100,
      '%-volts': (v) => (v * maxVolt) / 100,

      'dd-dms': (v) => {
        const deg = Math.floor(Math.abs(v));
        const minFloat = (Math.abs(v) - deg) * 60;
        const min = Math.floor(minFloat);
        const sec = (minFloat - min) * 60;
        return `${deg}°${min}'${sec.toFixed(2)}"`;
      },

      'dms-dd': (v) => {
        const regex = /(\d+)°(\d+)'([\d.]+)(?:'|")/;
        const match = v.match(regex);
        if (!match) return 0;
        const deg = parseInt(match[1]);
        const min = parseInt(match[2]);
        const sec = parseFloat(match[3]);
        return parseFloat((deg + min / 60 + sec / 3600).toFixed(6)) + '°';
      },
    };

    let result: any = value;
    const key = `${fromUnit}-${toUnit}`;

    // Perform conversion only if units differ and conversion exists
    if (fromUnit !== toUnit && conversions[key]) {
      result = conversions[key](value);
    }

    // Determine N/S/E/W direction
    let direction = '';
    if (isLatitude) direction = value >= 0 ? 'N' : 'S';
    else if (isLongitude) direction = value >= 0 ? 'E' : 'W';

    // Format coordinate outputs with direction
    if (
      fromUnit === 'dd' ||
      toUnit === 'dd' ||
      fromUnit === 'dms' ||
      toUnit === 'dms'
    ) {
      if (typeof result === 'number') result = result.toFixed(6);
      if (fromUnit === 'dd' && toUnit === 'dd') {
        result = `${result}° ${direction}`;
      } else {
        result = `${result} ${direction}`;
      }
    } else if (typeof result === 'number') {
      result = result.toFixed(2);
    }

    return result;
  }

  bet_unit!: string;
  wat_unit!: string;
  coor_unit!: string;
  depth_unit!: string;
  speed_unit!: string;
  directtion_unit!: string;
  awacData: AwacDataModel[] = [];
  open_file(file_name: string, file_id: number) {
    this.opened_file = file_name;
    this.isWaveView = false;
    this.refreshSelectedFileMeta();
    this.waveDataList = [];
    this.selectedWaveBurst = null;
    const meta = this.getSelectedFileMeta();

    if (meta?.has_wave_data) {
      const cachedWave = this.waveDataCache.get(file_id);
      if (cachedWave) {
        this.applyWaveResponse(cachedWave);
      } else {
        this.http.get(`${this.baseUrl}get_wave_data/${file_id}`).subscribe({
          next: (waveRes: any) => {
            this.waveDataCache.set(file_id, waveRes);
            this.applyWaveResponse(waveRes);
          },
          error: () => {
            this.waveDataList = [];
            this.selectedWaveBurst = null;
          },
        });
      }
    }

    const cachedRows = this.fileDataCache.get(file_id);
    if (cachedRows) {
      this.isFilesLoading = false;
      this.loading = false;
      this.applyLoadedFileData(cachedRows);
      return;
    }

    this.loading = true;
    this.http
      .get(`${this.baseUrl}fetch_data_by_file/${file_id}`)
      .subscribe({
        next: (response: any) => {
          this.isFilesLoading = false;
          this.loading = false;
          if (!response || !response.length) return;
          this.fileDataCache.set(file_id, response);
          this.applyLoadedFileData(response);
        },
        error: (err) => {
          console.error('Error fetching file data:', err);
          this.isFilesLoading = false;
          this.loading = false;
        },
      });
  }

  private applyWaveResponse(waveRes: any): void {
    this.waveDataList = Array.isArray(waveRes?.data) ? waveRes.data : [];
    if (waveRes?.meta) {
      this.waveUnitMeta = {
        height: waveRes.meta.wave_height_unit_to || 'm',
        period: waveRes.meta.wave_period_unit_to || 's',
        direction: waveRes.meta.wave_direction_unit_to || '°',
      };
    }
    this.syncClosestWaveBurst(this.selected_data?.dateTime);
  }

  private applyLoadedFileData(response: any[]): void {
    this.main_table = response;
    const first = response[0];
    const rowType = (first.type || this.fileType || '').toLowerCase();
    if (rowType) {
      this.fileType = rowType;
      this.isVrs = rowType === 'vrs' || this.getAvailableBins().length > 1;
      this.isAwac = rowType === 'awac';
    } else {
      const keys = Object.keys(first);
      const hasVrsBin = keys.some((k) => /^bin_\d+_speed$/i.test(k) || /^speed#\d+/i.test(k));
      const hasAnalog = keys.some((k) => k.toLowerCase().includes('analog'));
      if (hasAnalog || (hasVrsBin && keys.length > 30)) {
        this.isVrs = true;
        this.fileType = 'vrs';
        this.isAwac = false;
      }
    }

    this.awacData = response;
    this.latutude = first.lat != null && first.lat !== '' ? String(first.lat) : '';
    this.longitude = first.lon != null && first.lon !== '' ? String(first.lon) : '';

    this.bet_unit = first.battery_unit || 'volts';
    this.wat_unit = (first.water_level_unit as string) || 'm';
    this.coor_unit = (first.coord_unit as string) || 'dd';
    this.depth_unit = (first.depth_unit as string) || 'm';
    this.speed_unit = (first.current_speed_unit as string) || 'm/s';
    this.directtion_unit = (first.current_direction_unit as string) || '°';

    this.unitssTo = {
      battery: first.battery_unit_to || '',
      currentDirection: first.current_direction_unit_to || '',
      currentSpeed: first.current_speed_unit_to || '',
      depth: first.depth_unit_to || '',
      latandlong: first.coord_unit_to || '',
      waterLevel: first.water_level_unit_to || '',
      datetime: this.dateFormat,
    };

    this.buildTimestampIndex(response);
    this.tap_date(first.date, first.time, first);
  }

  private buildTimestampIndex(rows: any[]): void {
    this.rowByDateMap.clear();
    const unique: any[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const dKey = r.date;
      if (dKey && !this.rowByDateMap.has(dKey)) {
        this.rowByDateMap.set(dKey, r);
        unique.push(r);
      }
    }
    this.uniqueTimestamps = unique;
    this.visibleTimestamps = unique.slice(0, this.timestampPageSize);
  }

  onTimestampScroll(event: Event): void {
    const el = event.target as HTMLElement;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
      const currLen = this.visibleTimestamps.length;
      if (currLen < this.uniqueTimestamps.length) {
        this.visibleTimestamps = this.uniqueTimestamps.slice(
          0,
          currLen + this.timestampPageSize
        );
      }
    }
  }

  trackByFolder(index: number, folder: any): any {
    return folder?.folder_id ?? index;
  }

  trackByDate(index: number, item: any): string {
    return item?.date || String(index);
  }

  getFileClass(fileName: string, file_id: number): string {
    const isSelected = this.selectedFiles.some(
      (file) => file.file_name === fileName && file.file_id === file_id
    );
    return isSelected ? 'file-item_active' : 'file-item';
  }

  avgData: any[] = [];
}