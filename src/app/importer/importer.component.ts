import { CommonModule, DatePipe } from '@angular/common';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import * as XLSX from 'xlsx';
import { GlobalConfig } from '../global/app.global';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import { LandingComponent } from './landing/landing.component';
import { BaseComponent } from '../base/base.component';
import { UnitService, UnitSettings } from '../settings/unit.service';
import { LoaderComponent } from '../widget/loader/loader.component';
import { DataQualityReportComponent } from './data-quality/data-quality-report.component';
import { DataQualityService } from './data-quality/data-quality.service';
import { QualityIssue, QualitySummary } from './data-quality/data-quality.model';
import {
  PrfDeploymentInfo,
  PrfParserService,
  PrfWaveRecord,
} from './prf-parser.service';
import {
  ArgDeploymentInfo,
  ArgParserService,
  ArgParseSummary,
} from './arg-parser.service';
import {
  DatasetCapabilitySummary,
  computeDatasetCapabilitySummary,
} from '../shared/scientific-stats.util';

interface Folders {
  folder_id: number;
  folder_name: string;
  files: fileData[];
  timestamp: string;
}
interface fileData {
  file_id: number;
  file_name: string;
  is_processed: boolean;
  orientation?: string;
  depth?: string | number | null;
  blank_space?: string | number | null;
  bin_interval?: string | number | null;
  has_wave_data?: boolean;
  wave_burst_count?: number;
  wave_height_unit_to?: string;
  wave_period_unit_to?: string;
  wave_direction_unit_to?: string;
  instrument_meta?: PrfDeploymentInfo | null;
}

@Component({
  selector: 'app-importer',
  imports: [
    CommonModule,
    HttpClientModule,
    FormsModule,
    LandingComponent,
    LoaderComponent,
    DataQualityReportComponent,
  ],
  templateUrl: './importer.component.html',
  styleUrl: './importer.component.css',
  providers: [DatePipe, GlobalConfig],
})
export class ImporterComponent implements OnChanges {
  @Input() timezone!: string;
  showImport: boolean = false;
  errorMessage: string = '';
  maxFileSizeMB = 100;
  tableData: any[] = [];
  displayedColumns: string[] = [];
  historyData: any = [];
  FileName!: string;
  is_show_import: boolean = false;
  files_list: Folders[] = [];
  allowFolderUpload: boolean = false;
  adcpOrientation: 'downward' | 'upward' = 'downward';
  magneticVariation: number = 0;
  adcpDepth: string | number | null = null;
  adcpBlankSpace: string | number | null = null;
  adcpBinInterval: string | number | null = null;
  hasWaveData: boolean = false;
  fileWiseWaveData: { [fileName: string]: PrfWaveRecord[] } = {};
  prfMetadataByFile: { [fileName: string]: PrfDeploymentInfo } = {};
  argMetadataByFile: {
    [fileName: string]: {
      metadata: ArgDeploymentInfo;
      summary: ArgParseSummary;
      columns: string[];
      capabilities: DatasetCapabilitySummary;
    };
  } = {};
  showArgAnalysisSummary: boolean = false;
  uploadViewMode: 'current' | 'wave' = 'current';
  uploaded_files: string[] = [];

  // Data Quality System State
  isDataQualityVisible: boolean = false;
  qualityIssues: QualityIssue[] = [];
  qualitySummary: QualitySummary | null = null;
  rawPristineFileWiseData: { [fileName: string]: any[] } = {};
  expandedFolders: boolean[] = [];
  opened_file!: string;
  openedFolder!: number;
  selectedFiles: any[] = []; // Array to track selected files
  isMulti: boolean = false;
  main_table: any[] = [];
  mainCurrentPage: number = 1;
  mainPageSize: number | 'all' = 'all';
  private fileDataCache = new Map<number, any>();

  get isAllRowsShown(): boolean {
    return (
      this.mainPageSize === 'all' ||
      (typeof this.mainPageSize === 'number' &&
        this.mainPageSize >= (this.main_table?.length || 0))
    );
  }

  get mainTotalPages(): number {
    if (
      !this.main_table ||
      this.main_table.length === 0 ||
      this.isAllRowsShown
    ) {
      return 1;
    }
    const size =
      typeof this.mainPageSize === 'number' ? this.mainPageSize : 100;
    return Math.max(1, Math.ceil(this.main_table.length / size));
  }

  get mainVisibleRows(): any[] {
    if (!this.main_table || this.main_table.length === 0) return [];
    if (this.isAllRowsShown) {
      return this.main_table;
    }
    const size =
      typeof this.mainPageSize === 'number' ? this.mainPageSize : 100;
    const start = (this.mainCurrentPage - 1) * size;
    return this.main_table.slice(start, start + size);
  }

  getGlobalRowIndex(pageIdx: number): number {
    if (this.isAllRowsShown) {
      return pageIdx;
    }
    const size =
      typeof this.mainPageSize === 'number' ? this.mainPageSize : 100;
    return (this.mainCurrentPage - 1) * size + pageIdx;
  }

  previousMainPage() {
    if (this.mainCurrentPage > 1) {
      this.mainCurrentPage--;
    }
  }

  nextMainPage() {
    if (this.mainCurrentPage < this.mainTotalPages) {
      this.mainCurrentPage++;
    }
  }

  setMainPage(page: number) {
    if (page >= 1 && page <= this.mainTotalPages) {
      this.mainCurrentPage = page;
    }
  }

  setMainPageSize(size: any) {
    if (size === 'all' || size === -1 || size === '-1') {
      this.mainPageSize = 'all';
      this.mainCurrentPage = 1;
      setTimeout(() => this.scrollToHighWaterRow(), 150);
      return;
    }
    const s = parseInt(size, 10);
    if (!isNaN(s) && s > 0) {
      this.mainPageSize = s;
      if (this.selectedRowIndex !== null && this.selectedRowIndex >= 0) {
        this.mainCurrentPage = Math.floor(this.selectedRowIndex / s) + 1;
      } else {
        this.mainCurrentPage = 1;
      }
      setTimeout(() => this.scrollToHighWaterRow(), 150);
    }
  }

  scrollToHighWaterRow() {
    if (this.selectedRowIndex !== null && this.selectedRowIndex >= 0) {
      if (!this.isAllRowsShown) {
        const size =
          typeof this.mainPageSize === 'number' ? this.mainPageSize : 100;
        this.mainCurrentPage = Math.floor(this.selectedRowIndex / size) + 1;
      }
      setTimeout(() => {
        const rowEl = document.getElementById(`row-${this.selectedRowIndex}`);
        if (rowEl) {
          rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
    }
  }

  goToSelectedRowPage() {
    this.scrollToHighWaterRow();
  }

  trackByRowId(index: number, item: any): any {
    return item?.id ?? item?.date ?? index;
  }
  fileWiseUploadData: { [fileName: string]: any[] } = {};
  isFilesLoading: boolean = false;
  loadingMessage: string = 'Loading Oceanographic Data...';
  loadingSubMessage: string = 'Processing acoustic ensembles & profile bins...';
  latitude: number | string | null = null;
  lon: number | string | null = null;
  high_water_level!: string;
  selectedRowIndex: number | null = null;
  selectedRowData: any = null;
  lonDeg!: number | null;
  lonMin!: number | null;
  lonSec!: number | null;
  latDeg!: number | null;
  latMin!: number | null;
  latSec!: number | null;
  row_isempty: boolean = false;
  dateFormat!: string;
  Math = Math;

  latlongType: 'dd' | 'dms' = 'dd';

  unitSettings = [
    {
      key: 'waterLevel',
      label: 'Water Level',
      iconClass: 'fas fa-water', // or use another icon library
      units: ['m', 'ft', 'cm', 'dbar'],
      unitslabels: ['m', 'ft', 'cm', 'dbar'],
    },
    {
      key: 'currentSpeed',
      label: 'Current Speed',
      iconClass: 'fas fa-tachometer-alt',
      units: ['m/s', 'knots'],
      unitslabels: ['m/s', 'kn'],
    },
    {
      key: 'currentDirection',
      label: 'Current Direction',
      iconClass: 'fas fa-compass',
      units: ['°', 'radians'],
      unitslabels: ['deg', 'rad'],
    },
    {
      key: 'battery',
      label: 'Battery',
      iconClass: 'fas fa-battery-full',
      units: ['volts', '%'],
      unitslabels: ['volt', 'per'],
    },
    {
      key: 'depth',
      label: 'Depth',
      iconClass: 'fas fa-arrows-down-to-line',
      units: ['m', 'ft'],
      unitslabels: ['m', 'ft'],
    },
    // {
    //   key: 'temperature',
    //   label: 'Temperature',
    //   iconClass: 'fas fa-temperature-half',
    //   units: ['°C', '°F'],
    //   unitslabels: ['°C', '°F'],
    // },
    // {
    //   key: 'latandlong',
    //   label: 'Latitude and Longitude',
    //   iconClass: 'fas fa-map-marker-alt',
    //   units: ['DD', 'DMS'],
    // },
  ];

  main_table_headers_spc = [
    { name: 'Station', unit: '' },
    { name: 'Date', unit: '' },
    { name: 'Speed', unit: '' },
    { name: 'Direction', unit: '' },
    { name: 'Depth', unit: '' },
    { name: 'Water Level', unit: '' },
    { name: 'Battery', unit: '' },
  ];

  main_table_headers_awac = [
    { name: 'Date', unit: '' },
    { name: 'Battery', unit: '' },
    { name: 'Water Level', unit: '' },
    // { name: 'Temperature', unit: '' },
    { name: 'Pitch', unit: '' },
    { name: 'Roll', unit: '' },
    { name: 'Heading', unit: '' },
    { name: 'Speed Bin1', unit: '' },
    { name: 'Direction Bin1', unit: '' },
    { name: 'Speed Bin2', unit: '' },
    { name: 'Direction Bin2', unit: '' },
    { name: 'Speed Bin3', unit: '' },
    { name: 'Direction Bin3', unit: '' },
    { name: 'Speed Bin4', unit: '' },
    { name: 'Direction Bin4', unit: '' },
    { name: 'Speed Bin5', unit: '' },
    { name: 'Direction Bin5', unit: '' },
    { name: 'Speed Bin6', unit: '' },
    { name: 'Direction Bin6', unit: '' },
    { name: 'Speed Bin7', unit: '' },
    { name: 'Direction Bin7', unit: '' },
    { name: 'Speed Bin8', unit: '' },
    { name: 'Direction Bin8', unit: '' },
    { name: 'Speed Bin9', unit: '' },
    { name: 'Direction Bin9', unit: '' },
    { name: 'Speed Bin10', unit: '' },
    { name: 'Direction Bin10', unit: '' },
    { name: 'Speed Bin11', unit: '' },
    { name: 'Direction Bin11', unit: '' },
    { name: 'Speed Bin12', unit: '' },
    { name: 'Direction Bin12', unit: '' },
    { name: 'Speed Bin13', unit: '' },
    { name: 'Direction Bin13', unit: '' },
    { name: 'Speed Bin14', unit: '' },
    { name: 'Direction Bin14', unit: '' },
    { name: 'Speed Bin15', unit: '' },
    { name: 'Direction Bin15', unit: '' },
    { name: 'Speed Bin16', unit: '' },
    { name: 'Direction Bin16', unit: '' },
    { name: 'Speed Bin17', unit: '' },
    { name: 'Direction Bin17', unit: '' },
    { name: 'Speed Bin18', unit: '' },
    { name: 'Direction Bin18', unit: '' },
    { name: 'Speed Bin19', unit: '' },
    { name: 'Direction Bin19', unit: '' },
    { name: 'Speed Bin20', unit: '' },
    { name: 'Direction Bin20', unit: '' },
  ];

  isAnalogOrBin(colName: string): boolean {
    if (!colName) return false;
    const col = String(colName).toLowerCase().trim();
    return (
      col.includes('analog') ||
      col.includes('analogue') ||
      col === 'bin' ||
      /^bin(_|\d|$)/i.test(col)
    );
  }

  cleanPlaceholderMinusNine(val: any, colName: string): any {
    if (
      this.isAnalogOrBin(colName) &&
      (val === -9 || val === '-9' || (typeof val === 'string' && val.trim() === '-9'))
    ) {
      return null;
    }
    return val;
  }

  detectCoordinateColumns(headers: string[]): {
    latCol: string | null;
    lonCol: string | null;
    latIndex: number;
    lonIndex: number;
  } {
    let latCol: string | null = null;
    let lonCol: string | null = null;
    let latIndex = -1;
    let lonIndex = -1;

    const latPatterns = [/^(lat|latitude|lat_deg|lat_dd|latdms)$/i, /^latitude/i, /^lat$/i];
    const lonPatterns = [/^(lon|long|longitude|lng|lon_deg|lon_dd|londms)$/i, /^longitude/i, /^lon$/i, /^long$/i];

    headers.forEach((h, idx) => {
      const clean = String(h || '').trim();
      const norm = clean.toLowerCase().replace(/[\s\-_()]+/g, '');
      if (
        latIndex === -1 &&
        (/^(lat|latitude|latdeg|latdd|latdms)$/i.test(norm) ||
          /^lat(\b|_|\(|$)/i.test(clean) ||
          latPatterns.some((p) => p.test(clean)))
      ) {
        latCol = clean;
        latIndex = idx;
      } else if (
        lonIndex === -1 &&
        (/^(lon|long|longitude|lng|londeg|londd|londms)$/i.test(norm) ||
          /^(lon|long)(\b|_|\(|$)/i.test(clean) ||
          lonPatterns.some((p) => p.test(clean)))
      ) {
        lonCol = clean;
        lonIndex = idx;
      }
    });

    return { latCol, lonCol, latIndex, lonIndex };
  }

  formatHeaderLabel(key: string): string {
    if (key === 'lat' || key === 'lon') return key;
    return key
      .replace(/[_\s]+/g, ' ')
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  buildDynamicUploadHeaders(
    rows: any[],
  ): { name: string; key?: string; unit: string }[] {
    if (!rows || !rows.length) {
      return this.main_table_headers_spc;
    }

    const allKeys = new Set<string>();
    rows.forEach((row) => {
      if (row && typeof row === 'object') {
        Object.keys(row).forEach((k) => {
          if (
            k !== 'fileName' &&
            k !== 'file_id' &&
            k !== 'id' &&
            k !== 'type' &&
            k !== 'time' &&
            k !== 'Time' &&
            k !== 'high_water_level' &&
            !k.startsWith('_') &&
            !k.endsWith('_unit') &&
            !k.endsWith('_unit_to')
          ) {
            const v = row[k];
            if (v !== null && v !== undefined && String(v).trim() !== '') {
              allKeys.add(k);
            }
          }
        });
      }
    });

    const hasSeparateWaterLevel = allKeys.has('water_level');
    const standardOrder = [
      { key: 'station_id', name: 'Station' },
      { key: 'datetime', name: 'Date' },
      { key: 'date', name: 'Date' },
      { key: 'speed', name: 'Speed' },
      { key: 'direction', name: 'Direction' },
      { key: 'depth', name: 'Depth' },
      ...(hasSeparateWaterLevel
        ? [
            { key: 'water_level', name: 'Water Level' },
            { key: 'pressure', name: 'Pressure' },
          ]
        : [{ key: 'pressure', name: 'Water Level' }]),
      { key: 'battery', name: 'Battery' },
      { key: 'pitch', name: 'Pitch' },
      { key: 'roll', name: 'Roll' },
      { key: 'heading', name: 'Heading' },
      { key: 'temperature', name: 'Temperature' },
      { key: 'lat', name: 'lat' },
      { key: 'lon', name: 'lon' },
    ];

    const headers: { name: string; key: string; unit: string }[] = [];
    const addedKeys = new Set<string>();

    standardOrder.forEach((item) => {
      if (item.name === 'Date') {
        if (!addedKeys.has('Date')) {
          if (allKeys.has('datetime')) {
            headers.push({ name: 'Date', key: 'datetime', unit: '' });
            addedKeys.add('Date');
            addedKeys.add('datetime');
            addedKeys.add('date');
          } else if (allKeys.has('date')) {
            headers.push({ name: 'Date', key: 'date', unit: '' });
            addedKeys.add('Date');
            addedKeys.add('date');
          }
        }
        return;
      }
      if (allKeys.has(item.key) && !addedKeys.has(item.key)) {
        headers.push({ name: item.name, key: item.key, unit: '' });
        addedKeys.add(item.key);
      }
    });

    const binKeys = Array.from(allKeys).filter((k) =>
      /^bin_(\d+)_(speed|direction)$/i.test(k),
    );
    binKeys.sort((a, b) => {
      const matchA = a.match(/^bin_(\d+)_(speed|direction)$/i);
      const matchB = b.match(/^bin_(\d+)_(speed|direction)$/i);
      if (matchA && matchB) {
        const numA = parseInt(matchA[1], 10);
        const numB = parseInt(matchB[1], 10);
        if (numA !== numB) return numA - numB;
        return matchA[2].toLowerCase() === 'speed' ? -1 : 1;
      }
      return a.localeCompare(b);
    });

    binKeys.forEach((k) => {
      if (!addedKeys.has(k)) {
        const match = k.match(/^bin_(\d+)_(speed|direction)$/i);
        const binNum = match ? match[1] : '';
        const binType =
          match && match[2].toLowerCase() === 'speed' ? 'Speed' : 'Direction';
        headers.push({
          name: `${binType} Bin${binNum}`,
          key: k,
          unit: '',
        });
        addedKeys.add(k);
      }
    });

    const analogKeys = Array.from(allKeys).filter(
      (k) =>
        !addedKeys.has(k) &&
        (k.toLowerCase().includes('analog') ||
          k.toLowerCase().includes('analogue')),
    );
    analogKeys.sort();
    analogKeys.forEach((k) => {
      headers.push({
        name: this.formatHeaderLabel(k),
        key: k,
        unit: '',
      });
      addedKeys.add(k);
    });

    const remainingKeys = Array.from(allKeys).filter((k) => !addedKeys.has(k));
    remainingKeys.sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
    );
    remainingKeys.forEach((k) => {
      headers.push({
        name: this.formatHeaderLabel(k),
        key: k,
        unit: '',
      });
      addedKeys.add(k);
    });

    return headers;
  }

  buildAwacHeaders(binCount: number) {
    const headers: any[] = [
      { name: 'Date', unit: '' },
      { name: 'Battery', unit: '' },
      { name: 'Water Level', unit: '' },
      { name: 'Pitch', unit: '' },
      { name: 'Roll', unit: '' },
      { name: 'Heading', unit: '' },
    ];

    for (let i = 1; i <= binCount; i++) {
      headers.push({
        name: `Speed Bin${i}`,
        unit: '',
      });

      headers.push({
        name: `Direction Bin${i}`,
        unit: '',
      });
    }

    return headers;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['timezone']) {
      this.timezone = changes['timezone'].currentValue;
    }
  }
  active_headers: { name: string; unit: string; key?: string }[] = this.main_table_headers_spc;

  // Upload table headers (used in import popup)
  upload_active_headers: { name: string; unit: string; key?: string }[] = this.main_table_headers_spc;

  getTooltip(paramKey: string, unit: string): string {
    const isNmea =
      this.active_headers === this.main_table_headers_awac ||
      this.upload_active_headers === this.main_table_headers_awac;

    // For .nmea (AWAC), there is no Depth; suppress its tooltip
    if (isNmea && paramKey === 'depth') return '';

    const tooltips: any = {
      waterLevel: {
        m: 'Meter',
        ft: 'Feet',
        cm: 'Centimeter',
        dbar: 'Decibar',
      },
      currentSpeed: {
        'm/s': 'Meters per second',
        knots: 'Knots',
      },
      currentDirection: {
        '°': 'Degree',
        radians: 'Radian',
      },
      battery: {
        volts: 'Volt',
        '%': 'Percentage',
      },
      depth: {
        m: 'Meters',
        ft: 'Feet',
      },
      waveHeight: {
        m: 'Meters',
        ft: 'Feet',
        cm: 'Centimeter',
      },
      wavePeriod: {
        s: 'Seconds',
        Hz: 'Hertz',
      },
      waveDirection: {
        '°': 'Degree',
        radians: 'Radian',
      },
      // Temperature tooltip (relevant for .nmea/AWAC)
      // temperature: {
      //   '°C': 'Celsius',
      //   C: 'Celsius',
      //   '°F': 'Fahrenheit',
      //   F: 'Fahrenheit',
      // },
      latandlong: {
        DD: 'Decimal Degree',
        DMS: 'Degree, Minute, Second',
      },
    };

    // If not .nmea, hide temperature tooltip by default
    if (!isNmea && paramKey === 'temperature') return '';

    return tooltips[paramKey]?.[unit] || '';
  }

  // Tab logic for unit selection
  activeUnitTab: 'from' | 'to' = 'from';
  selectedUnitsFrom: any = {};
  selectedUnitsTo: any = {};

  // Update selectUnit to work with tabs
  selectUnit(paramKey: string, unit: string, type: 'from' | 'to') {
    if (type === 'from') {
      this.selectedUnitsFrom[paramKey] = unit;
    } else {
      this.selectedUnitsTo[paramKey] = unit;
    }
  }

  // Helper for template to get selected unit for current tab
  getSelectedUnit(paramKey: string): string {
    if (this.activeUnitTab === 'from') {
      return this.selectedUnitsFrom[paramKey];
    } else {
      return this.selectedUnitsTo[paramKey];
    }
  }

  waveUnitSettings = [
    {
      key: 'waveHeight',
      label: 'Wave Height',
      iconClass: 'fas fa-water',
      units: ['m', 'ft', 'cm'],
      unitslabels: ['m', 'ft', 'cm'],
    },
    {
      key: 'wavePeriod',
      label: 'Wave Period',
      iconClass: 'fas fa-clock',
      units: ['s', 'Hz'],
      unitslabels: ['s', 'Hz'],
    },
    {
      key: 'waveDirection',
      label: 'Wave Direction',
      iconClass: 'fas fa-compass',
      units: ['°', 'radians'],
      unitslabels: ['deg', 'rad'],
    },
  ];

  get activePrfMetadata(): PrfDeploymentInfo | null {
    const key = this.selected_filelist?.toString();
    if (key && this.prfMetadataByFile[key]) {
      return this.prfMetadataByFile[key];
    }
    const firstKey = Object.keys(this.prfMetadataByFile)[0];
    return firstKey ? this.prfMetadataByFile[firstKey] : null;
  }

  get activeArgMetadata(): {
    metadata: ArgDeploymentInfo;
    summary: ArgParseSummary;
    columns: string[];
    capabilities: DatasetCapabilitySummary;
  } | null {
    const key = this.selected_filelist?.toString();
    if (key && this.argMetadataByFile[key]) {
      return this.argMetadataByFile[key];
    }
    const firstKey = Object.keys(this.argMetadataByFile)[0];
    return firstKey ? this.argMetadataByFile[firstKey] : null;
  }

  get activeUploadWaveRows(): PrfWaveRecord[] {
    const key = this.selected_filelist?.toString();
    if (key && this.fileWiseWaveData[key]) {
      return this.fileWiseWaveData[key];
    }
    return Object.values(this.fileWiseWaveData).flat();
  }

  // Computed unit settings for UI: for AWAC (.nmea) hide Depth; when wave data is available add Wave units
  get activeUnitSettings() {
    const isNmea =
      this.active_headers === this.main_table_headers_awac ||
      this.upload_active_headers === this.main_table_headers_awac;
    const base = isNmea
      ? this.unitSettings.filter((p) => p.key !== 'depth')
      : [...this.unitSettings];

    if (this.hasWaveData) {
      return [...base, ...this.waveUnitSettings];
    }
    return base;
  }

  onRowClick(row: any, index: number) {
    this.selectedRowIndex = index;
    this.selectedRowData = row;
    const date = new Date(row.date);
    const formattedDate = this.datePipe.transform(date, 'yyyy-MM-dd HH:mm:ss');
    this.high_water_level = `${formattedDate}`;
  }

  showCoordinates = true;

  toggleCoordinates() {
    this.showCoordinates = !this.showCoordinates;
  }

  private adjustHighWaterLevel(highWaterLevel: any): any {
    if (!highWaterLevel) return highWaterLevel;

    try {
      // If it's a Date object
      if (highWaterLevel instanceof Date) {
        return new Date(highWaterLevel.getTime() - 5.5 * 60 * 60 * 1000);
      }
      // If it's a string that can be parsed as Date
      else if (typeof highWaterLevel === 'string') {
        const date = new Date(highWaterLevel);
        if (!isNaN(date.getTime())) {
          return new Date(date.getTime() - 5.5 * 60 * 60 * 1000).toISOString();
        }
      }
      // If it's a timestamp number
      else if (typeof highWaterLevel === 'number') {
        return highWaterLevel - 5.5 * 60 * 60 * 1000;
      }

      // Return original if we can't parse it
      return highWaterLevel;
    } catch (error) {
      console.error('Error adjusting high water level timestamp:', error);
      return highWaterLevel;
    }
  }

  update_Values() {
    if (this.latlongType === 'dd') {
      if (this.latitude === null && this.lon === null) {
        this.toast.warning('Please enter coordinates', 'Error', {
          timeOut: 1000,
        });
        return;
      }
    } else {
      if (
        this.latDeg === null ||
        this.latMin === null ||
        this.latSec === null ||
        this.lonDeg === null ||
        this.lonMin === null ||
        this.lonSec === null
      ) {
        this.toast.warning('Please enter coordinates', 'Error', {
          timeOut: 1000,
        });
        return;
      }
    }
    const files = [];
    for (let index = 0; index < this.selectedFiles.length; index++) {
      files.push(this.selectedFiles[index]);
    }

    let parsedHighWater: string | null = null;
    if (this.high_water_level) {
      const hwlDate = new Date(this.high_water_level);
      if (!isNaN(hwlDate.getTime())) {
        parsedHighWater = hwlDate.toISOString();
      }
    }

    let data = {};
    if (this.latlongType === 'dd') {
      data = {
        file_name: files,
        lat: this.latitude,
        lon: this.lon,
        high_water_level: parsedHighWater,
        unit: this.latlongType,
        depth: this.adcpDepth,
        blank_space: this.adcpBlankSpace,
        bin_interval: this.adcpBinInterval,
      };
    } else {
      const lat = `${this.latDeg},${this.latMin},${this.latSec}`;
      const lon = `${this.lonDeg},${this.lonMin},${this.lonSec}`;
      data = {
        file_name: files,
        lat: lat,
        lon: lon,
        high_water_level: parsedHighWater,
        unit: this.latlongType,
        depth: this.adcpDepth,
        blank_space: this.adcpBlankSpace,
        bin_interval: this.adcpBinInterval,
      };
    }
    this.update(data);
  }
  showoption: boolean = false;
  update(data: any) {
    this.isFilesLoading = true;
    this.loadingMessage = 'Updating File Parameters...';
    this.loadingSubMessage = 'Saving coordinates, ADCP parameters, and high water time...';
    this.http
      .post(`${this.baseUrl}update_values`, data)
      .subscribe({
        next: (response: any) => {
          this.fileDataCache.clear();
          // Sync saved ADCP metadata into local files_list
          for (const folder of this.files_list || []) {
            for (const f of folder.files || []) {
              if (this.selectedFiles.some((sf: any) => sf.file_id === f.file_id)) {
                f.depth = data.depth ?? f.depth;
                f.blank_space = data.blank_space ?? f.blank_space;
                f.bin_interval = data.bin_interval ?? f.bin_interval;
              }
            }
          }
          this.isFilesLoading = false;
          this.toast.success('Update successful', 'Success');
          this.showoption = true;
        },
        error: (err: any) => {
          console.error('Error updating values:', err);
          this.isFilesLoading = false;
          this.toast.error('Update failed', 'Error');
        },
      });
  }
  FileID!: number;
  // this.globe.fileId=this.FileID
  onCancel() {
    this.showoption = false;
  }
  onYes() {
    this.globe.fileId = this.FileID;
    setTimeout(() => {
      this.globe.index = 1;
    }, 100);
  }

  private baseUrl: string;
  private convertValues;

  constructor(
    private http: HttpClient,
    private toast: ToastrService,
    private datePipe: DatePipe,
    private globe: BaseComponent,
    private unitService: UnitService,
    private qualityService: DataQualityService,
    private prfParser: PrfParserService,
    private argParser: ArgParserService,
  ) {
    this.baseUrl = new GlobalConfig().baseUrl;
    this.convertValues = new GlobalConfig().convertValue;
    this.selectedUnitsFrom = { ...this.unitService.getCurrentUnits() };
    this.selectedUnitsTo = { ...this.unitService.getCurrentUnits() };
  }

  main_table_headers = [
    { name: 'Station', unit: '' },
    { name: 'Date', unit: '' },
    { name: 'Speed', unit: '' },
    { name: 'Direction', unit: '' },
    { name: 'Depth', unit: '' },
    { name: 'Water Level', unit: '' },
    { name: 'Battery', unit: '' },
  ];

  open_file(file_name: string, file_id: number) {
    this.isFilesLoading = true;
    this.loadingMessage = 'Loading File Data...';
    this.loadingSubMessage = 'Retrieving records and telemetry parameters...';
    this.opened_file = file_name;
    const data = {
      folder_id: file_id,
      file_name: file_name,
    };
    // Switch headers based on file extension
    const ext = (this.opened_file?.split('.').pop() || '').toLowerCase();
    this.active_headers =
      ext === 'nmea'
        ? this.main_table_headers_awac
        : this.main_table_headers_spc;
    const processOpenedData = (response: any) => {
      if (!Array.isArray(response) || response.length === 0) {
        this.isFilesLoading = false;
        return;
      }
      this.active_headers = this.buildDynamicUploadHeaders(response);

      // Pre-format dates for smooth change detection with timezone support
      for (let idx = 0; idx < response.length; idx++) {
        const r = response[idx];
        const rawDt = r.date || r.datetime;
        if (rawDt && !r._formattedDate) {
          const d = this.parseAnyDate(rawDt);
          r._formattedDate = d
            ? this.datePipe.transform(d, this.dateFormat, this.timezone) ?? rawDt
            : rawDt;
        }
      }

      if (this.isMulti) {
        let data = this.main_table;
        this.main_table = [];
        setTimeout(() => {
          this.main_table = data;
          let maxPressureRow = this.main_table.reduce((max, item) => {
            return parseFloat(item.pressure) > parseFloat(max.pressure)
              ? item
              : max;
          });

          // Set units to header
          this.active_headers.forEach((header) => {
            switch (header.name.toLowerCase()) {
              case 'speed':
                header.unit = this.main_table[0].current_speed_unit || '';
                break;
              case 'direction':
                header.unit = this.main_table[0].current_direction_unit || '';
                break;
              case 'depth':
                header.unit = this.main_table[0].depth_unit || '';
                break;
              case 'battery':
                header.unit = this.main_table[0].battery_unit || '';
                break;
              case 'water level':
                header.unit = this.main_table[0].water_level_unit || '';
                break;
              default:
                break;
            }
          });

          const { coord_unit, coord_unit_to, lat, lon } = this.main_table[0];
          // Set default latlongType
          this.latlongType = coord_unit_to?.length ? coord_unit_to : 'dd';

          // Handle coordinate conversion if units differ
          if (coord_unit != null && coord_unit_to != null) {
            if (coord_unit !== coord_unit_to) {
              const convert = (value: any) =>
                this.ddtoDms(parseFloat(value), coord_unit, coord_unit_to);

              if (coord_unit_to === 'dd') {
                const latDms = lat.split(',').map(Number);
                const lonDms = lon.split(',').map(Number);

                const latDms1 = `${latDms[0]}°${latDms[1]}'${latDms[2]}''`;
                const lonDms1 = `${lonDms[0]}°${lonDms[1]}'${lonDms[2]}''`;
                this.latitude = this.ddtoDms(
                  latDms1,
                  coord_unit,
                  coord_unit_to,
                );
                this.lon = this.ddtoDms(lonDms1, coord_unit, coord_unit_to);
              } else {
                const latDms = convert(lat);
                const lonDms = convert(lon);

                Object.assign(this, {
                  latDeg: latDms.deg,
                  latMin: latDms.min,
                  latSec: latDms.sec,
                  lonDeg: lonDms.deg,
                  lonMin: lonDms.min,
                  lonSec: lonDms.sec,
                });
              }
            } else {
              if (coord_unit_to === 'dd') {
                this.latitude = lat;
                this.lon = lon;
              } else {
                const latDms = lat.split(',').map(Number);
                const lonDms = lon.split(',').map(Number);

                Object.assign(this, {
                  latDeg: latDms[0],
                  latMin: latDms[1],
                  latSec: latDms[2],
                  lonDeg: lonDms[0],
                  lonMin: lonDms[1],
                  lonSec: lonDms[2],
                });
              }
            }
          }
          this.isFilesLoading = false;
        }, 50);
      } else {
        this.main_table = [];
        setTimeout(() => {
          this.main_table = response;
          // By default, show all rows if dataset <= 2500 rows (like Book1.xlsx) so it scrolls seamlessly to high water time
          if (this.main_table.length <= 2500) {
            this.mainPageSize = 'all';
            this.mainCurrentPage = 1;
          } else {
            this.mainPageSize = 1000;
          }

          let maxPressureIndex = -1;
          let maxPressureValue = -Infinity;

          for (let i = 0; i < this.main_table.length; i++) {
            let currentPressure = parseFloat(this.main_table[i].pressure);
            if (!isNaN(currentPressure) && currentPressure > maxPressureValue) {
              maxPressureValue = currentPressure;
              maxPressureIndex = i;
            }
          }

          let maxPressureRow =
            maxPressureIndex >= 0 ? this.main_table[maxPressureIndex] : null;
          this.selectedRowIndex = maxPressureIndex >= 0 ? maxPressureIndex : 0;

          const high = this.main_table.filter(
            (item) => item.high_water_level === 1,
          );
          this.high_water_level = high[0]?.date || high[0]?.datetime || '';
          if (this.high_water_level) {
            const highIdx = this.main_table.findIndex(
              (item) => item.date === this.high_water_level,
            );
            if (highIdx !== -1) {
              this.selectedRowIndex = highIdx;
            }
          } else {
            this.high_water_level =
              maxPressureRow?.date || maxPressureRow?.datetime || '';
          }

          // Populate ADCP metadata (depth, blank_space, bin_interval) from tb_file or uploaded rows
          let matchedFileMeta: fileData | undefined;
          for (const folder of this.files_list || []) {
            const found = folder.files?.find((f) => f.file_id === file_id);
            if (found) {
              matchedFileMeta = found;
              break;
            }
          }
          const fileRowDepth = this.main_table.find(
            (r: any) =>
              r?.depth !== null &&
              r?.depth !== undefined &&
              r?.depth !== '' &&
              !isNaN(Number(r.depth)),
          )?.depth;
          this.adcpDepth =
            matchedFileMeta?.depth !== null &&
              matchedFileMeta?.depth !== undefined &&
              matchedFileMeta?.depth !== ''
              ? matchedFileMeta.depth
              : (fileRowDepth ?? null);
          this.adcpBlankSpace = matchedFileMeta?.blank_space ?? null;
          this.adcpBinInterval = matchedFileMeta?.bin_interval ?? null;

          if (!this.isAllRowsShown) {
            const size =
              typeof this.mainPageSize === 'number'
                ? this.mainPageSize
                : 1000;
            this.mainCurrentPage =
              Math.floor(this.selectedRowIndex / size) + 1;
          } else {
            this.mainCurrentPage = 1;
          }

          // Auto-scroll so high water row is centered in viewport, exactly like the old process
          setTimeout(() => {
            const rowElement = document.getElementById(
              `row-${this.selectedRowIndex}`,
            );
            if (rowElement) {
              rowElement.scrollIntoView({
                behavior: 'smooth',
                block: 'center',
              });
            }
          }, 150);

          // Set units to header
          this.active_headers.forEach((header) => {
            switch (header.name.toLowerCase()) {
              case 'speed':
                header.unit = this.main_table[0].current_speed_unit || '';
                break;
              case 'direction':
                header.unit = this.main_table[0].current_direction_unit || '';
                break;
              case 'depth':
                header.unit = this.main_table[0].depth_unit || '';
                break;
              case 'battery':
                header.unit = this.main_table[0].battery_unit || '';
                break;
              case 'water level':
                header.unit = this.main_table[0].water_level_unit || '';
                break;
              default:
                break;
            }
          });

          const { coord_unit, coord_unit_to, lat, lon } = this.main_table[0];
          // Set default latlongType
          this.latlongType = coord_unit_to?.length ? coord_unit_to : 'dd';

          // Handle coordinate conversion if units differ
          if (coord_unit != null && coord_unit_to != null) {
            if (coord_unit !== coord_unit_to) {
              const convert = (value: any) =>
                this.ddtoDms(parseFloat(value), coord_unit, coord_unit_to);

              if (coord_unit_to === 'dd') {
                const latDms = lat.split(',').map(Number);
                const lonDms = lon.split(',').map(Number);

                const latDms1 = `${latDms[0]}°${latDms[1]}'${latDms[2]}''`;
                const lonDms1 = `${lonDms[0]}°${lonDms[1]}'${lonDms[2]}''`;

                this.latitude = this.ddtoDms(
                  latDms1,
                  coord_unit,
                  coord_unit_to,
                );
                this.lon = this.ddtoDms(lonDms1, coord_unit, coord_unit_to);
              } else {
                const latDms = convert(lat);
                const lonDms = convert(lon);

                Object.assign(this, {
                  latDeg: latDms.deg,
                  latMin: latDms.min,
                  latSec: latDms.sec,
                  lonDeg: lonDms.deg,
                  lonMin: lonDms.min,
                  lonSec: lonDms.sec,
                });
              }
            } else {
              if (coord_unit_to === 'dd') {
                this.latitude = lat;
                this.lon = lon;
              } else {
                const latDms = lat.split(',').map(Number);
                const lonDms = lon.split(',').map(Number);

                Object.assign(this, {
                  latDeg: latDms[0],
                  latMin: latDms[1],
                  latSec: latDms[2],
                  lonDeg: lonDms[0],
                  lonMin: lonDms[1],
                  lonSec: lonDms[2],
                });
              }
            }
          }
          this.isFilesLoading = false;
        }, 50);
      }
    };

    if (this.fileDataCache.has(file_id)) {
      processOpenedData(this.fileDataCache.get(file_id));
      return;
    }

    this.http
      .get(`${this.baseUrl}fetch_data_by_file/${file_id}`)
      .subscribe({
        next: (response: any) => {
          if (Array.isArray(response) && response.length > 0) {
            this.fileDataCache.set(file_id, response);
          }
          processOpenedData(response);
        },
        error: (err: any) => {
          console.error('Error fetching file data:', err);
          this.toast.error('Failed to load file data', 'Error');
          this.isFilesLoading = false;
        },
      });
  }

  // Map a row value to a column header name for the main table (supports SPC and AWAC)
  formatMainCell(row: any, header: any): any {
    if (!row || !header) return '';
    const headerName = typeof header === 'string' ? header : (header.name || header.key || '');
    const key = typeof header === 'object' ? header.key : undefined;

    // Direct check by key
    if (key && key in row && row[key] !== null && row[key] !== undefined) {
      if (key === 'date' || key === 'datetime') {
        if (row._formattedDate) return row._formattedDate;
        const d = this.parseAnyDate(row[key]);
        const formatted = d ? (this.datePipe.transform(d, this.dateFormat, this.timezone) ?? '') : row[key];
        row._formattedDate = formatted;
        return formatted;
      }
      return row[key];
    }

    // Direct check by headerName
    if (headerName in row && row[headerName] !== null && row[headerName] !== undefined) {
      if (headerName === 'date' || headerName === 'datetime') {
        if (row._formattedDate) return row._formattedDate;
        const d = this.parseAnyDate(row[headerName]);
        const formatted = d ? (this.datePipe.transform(d, this.dateFormat, this.timezone) ?? '') : row[headerName];
        row._formattedDate = formatted;
        return formatted;
      }
      return row[headerName];
    }

    const name = headerName.toLowerCase();
    // Case-insensitive match on keys of row
    for (const k of Object.keys(row)) {
      if (k.toLowerCase() === name) {
        const val = row[k];
        if (val === null || val === undefined) return '';
        if (name === 'date' || name === 'datetime') {
          if (row._formattedDate) return row._formattedDate;
          const d = this.parseAnyDate(val);
          const formatted = d ? (this.datePipe.transform(d, this.dateFormat, this.timezone) ?? '') : val;
          row._formattedDate = formatted;
          return formatted;
        }
        return val;
      }
    }

    switch (name) {
      case 'station':
        return row.station_id ?? '';
      case 'lat':
        return row.lat ?? '';
      case 'lon':
        return row.lon ?? '';
      case 'date': {
        if (row._formattedDate) return row._formattedDate;
        const dt = row.date || row.datetime;
        if (!dt) return '';
        const d = this.parseAnyDate(dt);
        if (!d) return '';
        const formatted = this.datePipe.transform(d, this.dateFormat, this.timezone) ?? '';
        row._formattedDate = formatted;
        return formatted;
      }
      case 'pitch':
        return row.pitch ?? '';
      case 'roll':
        return row.roll ?? '';
      case 'heading':
        return row.heading ?? '';
      case 'speed':
        return row.speed ?? '';
      case 'direction':
        return row.direction ?? '';
      case 'depth':
        return row.depth ?? '';
      case 'battery':
        return row.battery ?? '';
      case 'pressure':
        return row.pressure ?? '';
      case 'water level':
        return row.water_level ?? row.pressure ?? '';
      case 'temperature':
        return row.temperature ?? '';
      default: {
        const m = headerName.match(/(Speed|Direction)\s+Bin(\d+)/i);
        if (m) {
          const kind = m[1].toLowerCase();
          const idx = m[2];
          const candidates =
            kind === 'speed'
              ? [`bin_${idx}_speed`, `speed_bin${idx}`]
              : [`bin_${idx}_direction`, `direction_bin${idx}`];
          for (const k of candidates) {
            if (k in row && row[k] !== null && row[k] !== undefined)
              return row[k];
          }
          return '';
        }
        return '';
      }
    }
  }

  parseAnyDate(value: any): Date | null {
    if (value === null || value === undefined) return null;

    if (value instanceof Date) {
      if (isNaN(value.getTime())) return null;
      const y = value.getUTCFullYear();
      return y >= 1970 && y <= 2100 ? value : null;
    }

    if (typeof value === 'number') {
      const str = value.toString();
      if (str.length === 8) {
        const y = parseInt(str.substring(0, 4), 10);
        const m = parseInt(str.substring(4, 6), 10) - 1;
        const d = parseInt(str.substring(6, 8), 10);
        if (y >= 1970 && y <= 2100 && m >= 0 && m <= 11 && d >= 1 && d <= 31) {
          const dt = new Date(Date.UTC(y, m, d));
          return isNaN(dt.getTime()) ? null : dt;
        }
      }
      if (value > 1e11) {
        const dt = new Date(value);
        if (!isNaN(dt.getTime())) {
          const y = dt.getUTCFullYear();
          return y >= 1970 && y <= 2100 ? dt : null;
        }
      }
      return null;
    }

    const str = String(value).replace(/^['"]+|['"]+$/g, '').trim();
    if (!str) return null;

    // Never parse pure integers (e.g. 10001, serial numbers, IDs) as dates
    if (/^\d{1,7}$/.test(str)) {
      return null;
    }

    // 8-digit pure integer YYYYMMDD
    if (/^\d{8}$/.test(str)) {
      const y = parseInt(str.substring(0, 4), 10);
      const m = parseInt(str.substring(4, 6), 10) - 1;
      const d = parseInt(str.substring(6, 8), 10);
      if (y >= 1970 && y <= 2100 && m >= 0 && m <= 11 && d >= 1 && d <= 31) {
        const dt = new Date(Date.UTC(y, m, d));
        return isNaN(dt.getTime()) ? null : dt;
      }
      return null;
    }

    // dd MMM yyyy (e.g. 03 Jan 2024 18:30:00 or 31 Mar 2024 10:26:00)
    const ddMmmPattern =
      /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
    const mMatch = str.match(ddMmmPattern);
    if (mMatch) {
      const day = parseInt(mMatch[1], 10);
      const monthNames: { [key: string]: number } = {
        jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
        jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
      };
      const monthStr = mMatch[2].substring(0, 3).toLowerCase();
      const month = monthNames[monthStr];
      const year = parseInt(mMatch[3], 10);
      const hours = mMatch[4] ? parseInt(mMatch[4], 10) : 0;
      const minutes = mMatch[5] ? parseInt(mMatch[5], 10) : 0;
      const seconds = mMatch[6] ? parseInt(mMatch[6], 10) : 0;

      if (month !== undefined && year >= 1970 && year <= 2100) {
        const parsed = new Date(
          Date.UTC(year, month, day, hours, minutes, seconds),
        );
        if (!isNaN(parsed.getTime())) return parsed;
      }
    }

    const ddMMyyyyPattern =
      /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
    const match = str.match(ddMMyyyyPattern);
    if (match) {
      const day = parseInt(match[1], 10);
      const month = parseInt(match[2], 10) - 1;
      const year = parseInt(match[3], 10);
      const hours = match[4] ? parseInt(match[4], 10) : 0;
      const minutes = match[5] ? parseInt(match[5], 10) : 0;
      const seconds = match[6] ? parseInt(match[6], 10) : 0;

      if (year >= 1970 && year <= 2100 && month >= 0 && month <= 11 && day >= 1 && day <= 31) {
        const parsed = new Date(
          Date.UTC(year, month, day, hours, minutes, seconds),
        );
        if (!isNaN(parsed.getTime())) {
          return parsed;
        }
      }
    }

    const yyyyMMddPattern =
      /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
    const matchYyyy = str.match(yyyyMMddPattern);
    if (matchYyyy) {
      const year = parseInt(matchYyyy[1], 10);
      const month = parseInt(matchYyyy[2], 10) - 1;
      const day = parseInt(matchYyyy[3], 10);
      const hours = matchYyyy[4] ? parseInt(matchYyyy[4], 10) : 0;
      const minutes = matchYyyy[5] ? parseInt(matchYyyy[5], 10) : 0;
      const seconds = matchYyyy[6] ? parseInt(matchYyyy[6], 10) : 0;

      if (year >= 1970 && year <= 2100 && month >= 0 && month <= 11 && day >= 1 && day <= 31) {
        const parsed = new Date(
          Date.UTC(year, month, day, hours, minutes, seconds),
        );
        if (!isNaN(parsed.getTime())) {
          return parsed;
        }
      }
    }

    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const y = d.getUTCFullYear();
      if (y >= 1970 && y <= 2100) {
        return d;
      }
    }

    return null;
  }

  toggleFolder(index: number, folder_id: number) {
    this.openedFolder = folder_id;
    this.expandedFolders[index] = !this.expandedFolders[index];
  }
  ddtoDms(value: any, fromUnit: string, toUnit: string): any {
    if (fromUnit === toUnit) return value;

    const conversions: { [key: string]: (v: any) => any } = {
      'dd-dms': (v: number) => {
        const deg = Math.floor(v);
        const minFloat = (v - deg) * 60;
        const min = Math.floor(minFloat);
        const sec = parseFloat(((minFloat - min) * 60).toFixed(3));
        return { deg, min, sec };
      },
      'dms-dd': (v: string) => {
        const regex = /(\d+)°(\d+)'([\d.]+)(?:'|")/;
        const match = v.match(regex);
        if (!match) return 0;
        const deg = parseInt(match[1]);
        const min = parseInt(match[2]);
        const sec = parseFloat(match[3]);
        return parseFloat((deg + min / 60 + sec / 3600).toFixed(6));
      },
    };

    const key = `${fromUnit}-${toUnit}`;
    if (conversions[key]) {
      return conversions[key](value);
    }

    return value;
  }

  toggleFileSelection(fileName: string, event: MouseEvent, file_id: number) {
    // Clear DD and DMS fields
    this.latitude = null;
    this.lon = null;
    this.latDeg = null;
    this.latMin = null;
    this.latSec = null;
    this.lonDeg = null;
    this.lonMin = null;
    this.lonSec = null;
    this.FileID = file_id;
    this.FileID = file_id;

    this.globe.fileId = file_id;
    const isCtrlPressed = event.ctrlKey || event.metaKey; // Detect if Ctrl (Windows/Linux) or Cmd (Mac) is pressed

    if (isCtrlPressed) {
      this.isMulti = true;
      // If Ctrl/Cmd is pressed, toggle file selection
      const index = this.selectedFiles.indexOf(fileName);
      if (index === -1) {
        this.selectedFiles.push({
          file_name: fileName,
          file_id: file_id,
        }); // Add file to selection
        this.open_file(fileName, file_id);
      } else {
        this.selectedFiles.splice(index, 1); // Remove file from selection
      }
    } else {
      this.isMulti = false;
      // If Ctrl/Cmd is not pressed, select this file and deselect all others
      this.selectedFiles = [
        {
          file_name: fileName,
          file_id: file_id,
        },
      ]; // Only keep the clicked file selected
      this.open_file(fileName, file_id);
    }
  }

  // Get the class for a selected file to highlight it
  // getFileClass(fileName: string): string {
  getFileClass(fileName: string, file_id: number): string {
    // Check if file is selected based on both file_name and file_id
    const isSelected = this.selectedFiles.some(
      (file) => file.file_name === fileName && file.file_id === file_id,
    );
    return isSelected ? 'file-item_active' : 'file-item';
    // }
  }

  ngOnInit(): void {
    const lastFolder = localStorage.getItem('lastUploadFolder');
    if (lastFolder) {
      this.FileName = lastFolder;
    }

    this.isFilesLoading = true;
    this.loadingMessage = 'Loading Survey Files...';
    this.loadingSubMessage = 'Retrieving files from storage...';
    window.addEventListener('storage', (e) => { });
    this.files_list = [];
    this.http.get(`${this.baseUrl}files`).subscribe({
      next: (response: any) => {
        this.files_list = response['data'] || [];
        this.isFilesLoading = false;
        this.expandedFolders = [false, false, false, false, false, false, false];
      },
      error: (err: any) => {
        console.error('Error fetching files:', err);
        this.isFilesLoading = false;
      },
    });

    // Initialize both unit selections with defaults if needed
    [...this.unitSettings, ...this.waveUnitSettings].forEach((param) => {
      this.selectedUnitsFrom[param.key] = param.units[0];
      this.selectedUnitsTo[param.key] = param.units[0];
    });

    const datetimeValue = JSON.parse(
      localStorage.getItem('unitSettings') ?? '{}',
    ).datetime;
    if (datetimeValue == '30-03-2025 12:00:00') {
      this.dateFormat = 'dd-MM-Y HH:mm:ss';
    } else if (datetimeValue == '03-30-2025 12:00:00') {
      this.dateFormat = 'MM-dd-Y HH:mm:ss';
    } else {
      this.dateFormat = 'dd MMM yyyy HH:mm:ss';
    }
  }

  getFileImage(fileName: string): string {
    const extension = fileName.split('.').pop()?.toLowerCase();
    switch (extension) {
      case 'csv':
        return '../../assets/csv.png';
      case 'xlsx':
        return '../../assets/xl.png';
      case 'nmea':
      case 'txt':
        return '../../assets/txt.png';
      default:
        return 'assets/file.png';
    }
  }

  on_openImport() {
    this.is_show_import = !this.is_show_import;
    this.historyData = [];
    this.FileName = '';
    this.adcpOrientation = 'downward';
    this.magneticVariation = 0;
    this.adcpDepth = null;
    this.adcpBlankSpace = null;
    this.adcpBinInterval = null;
    this.hasWaveData = false;
    this.fileWiseWaveData = {};
    this.prfMetadataByFile = {};
    this.argMetadataByFile = {};
    this.uploadViewMode = 'current';
    this.uploaded_files = [];
    this.fileWiseUploadData = {};
    this.rawPristineFileWiseData = {};
    this.qualityIssues = [];
    this.qualitySummary = null;
    this.isDataQualityVisible = false;
    [...this.unitSettings, ...this.waveUnitSettings].forEach((param) => {
      this.selectedUnitsFrom[param.key] = param.units[0];
      this.selectedUnitsTo[param.key] = param.units[0];
    });
  }

  expectedHeaders = [
    'STRING',
    'Date',
    'Time',
    'speedms',
    'direction',
    'bin_depth',
    'pressure_in_bar',
    'battery',
  ];
  tableHeaders = [
    'String',
    'Date',
    'Speed',
    'Direction',
    'Bin_depth',
    'Pressure_in_bar',
    'Battery',
  ];

  onFilesSelected(event: any) {
    const files: FileList = event.target.files;
    if (!files || files.length === 0) return;

    this.isFilesLoading = true;
    this.loadingMessage = 'Processing Selected Files...';
    this.loadingSubMessage = 'Parsing data rows and validating columns...';

    this.errorMessage = '';
    this.tableData = [];
    const promises: Promise<any>[] = [];
    const fileWiseData: { [key: string]: any[] } = {};
    this.toast.warning(
      'The rows will be skipped if there are any null, empty, or non-numeric string values.',
      'Warning',
      {
        timeOut: 3500,
      },
    );

    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      const maxSizeBytes = this.maxFileSizeMB * 1024 * 1024;
      if (file.size > maxSizeBytes) {
        this.toast.error(
          `❌ File "${file.name}" exceeds ${this.maxFileSizeMB}MB`,
          'Error',
        );
        continue;
      }

      const promise = this.processFile(file)
        .then(({ fileName, data }) => {
          fileWiseData[fileName] = data;
        })
        .catch((err) => {
          this.toast.warning(
            `❌ Skipping file "${file.name}" due to error: ${err}`,
            'Error',
          );
        });

      promises.push(promise);
    }

    Promise.all(promises)
      .then(() => {
        const allRows = Object.values(fileWiseData).flat();
        if (allRows.length === 0) {
          this.errorMessage = 'No valid files processed.';
        } else {
          this.historyData = allRows;
          this.tableData = [...allRows];
          this.displayedColumns = this.expectedHeaders;
          this.rawPristineFileWiseData = structuredClone(fileWiseData); // <- preserve full original raw dataset
          this.fileWiseUploadData = fileWiseData; // <- store for import step
          this.uploaded_files.forEach((fileName) => {
            this.getHighWaterLevel(fileName);
          });
          this.onFileClick(this.uploaded_files[0]);

          // Automatically analyze data quality across all uploaded files
          this.runDataQualityAnalysis();
        }
        this.isFilesLoading = false;
      })
      .catch((err) => {
        console.error('Error processing files:', err);
        this.isFilesLoading = false;
      });
  }

  filterhistorydata: any[] = [];
  selected_filelist: String = '';

  // ============================================================
  // Upload table pagination
  // ============================================================

  uploadPageSize = 100;
  uploadCurrentPage = 1;

  get uploadTotalPages(): number {
    return Math.max(
      1,
      Math.ceil(this.filterhistorydata.length / this.uploadPageSize),
    );
  }

  get uploadVisibleRows(): any[] {
    const start = (this.uploadCurrentPage - 1) * this.uploadPageSize;

    return this.filterhistorydata.slice(start, start + this.uploadPageSize);
  }

  goToUploadPage(page: number): void {
    if (page < 1 || page > this.uploadTotalPages) {
      return;
    }

    this.uploadCurrentPage = page;

    // Scroll the upload table back to the top
    setTimeout(() => {
      const table = document.querySelector('.upload-data-table');

      if (table) {
        table.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }
    });
  }

  nextUploadPage(): void {
    this.goToUploadPage(this.uploadCurrentPage + 1);
  }

  previousUploadPage(): void {
    this.goToUploadPage(this.uploadCurrentPage - 1);
  }

  onFileClick(file_Name: string): void {
    if (!file_Name) {
      console.warn('onFileClick called without a file name');
      return;
    }

    this.uploadCurrentPage = 1;
    this.filterhistorydata = [];
    this.selected_filelist = file_Name;

    setTimeout(() => {
      this.filterhistorydata = this.historyData.filter(
        (item: any) => item.fileName === file_Name,
      );

      if (!this.filterhistorydata.length) {
        console.warn(`No data found for file: ${file_Name}`);
        this.toast.warning(`No data found for file: ${file_Name}`, 'Warning', {
          timeOut: 1500,
        });
        return;
      }

      // Dynamically generate table headers based on actual detected file columns
      this.upload_active_headers = this.buildDynamicUploadHeaders(
        this.filterhistorydata,
      );

      const firstUploadRow = this.filterhistorydata[0] || {};
      const typeStr = (firstUploadRow.type || '').toString().toLowerCase();

      // Remove rows with NaN numeric values only for SPC uploads
      if (typeStr === 'spc') {
        this.filterhistorydata = this.filterhistorydata.filter((row: any) => {
          const keys = ['speed', 'direction', 'depth', 'battery', 'pressure'];
          return keys.every(
            (k) =>
              row[k] !== null && row[k] !== undefined && !Number.isNaN(row[k]),
          );
        });
      }

      // ✅ Find row with max water level / pressure
      let maxPressureIndex = 0;
      let maxPressureValue = parseFloat(
        this.filterhistorydata[0]?.water_level ??
          this.filterhistorydata[0]?.pressure ??
          0,
      );

      for (let i = 1; i < this.filterhistorydata.length; i++) {
        let currentPressure = parseFloat(
          this.filterhistorydata[i]?.water_level ??
            this.filterhistorydata[i]?.pressure ??
            0,
        );
        if (currentPressure > maxPressureValue) {
          maxPressureValue = currentPressure;
          maxPressureIndex = i;
        }
      }

      const maxPressureRow = this.filterhistorydata[maxPressureIndex];
      if (
        !maxPressureRow ||
        (!maxPressureRow.date && !maxPressureRow.datetime)
      ) {
        console.warn(`Invalid pressure row for file: ${file_Name}`);
        return;
      }

      this.selectedRowIndex = maxPressureIndex;

      // ✅ Scroll to that row
      setTimeout(() => {
        const rowElement = document.getElementById(
          `row-${this.selectedRowIndex}`,
        );
        if (rowElement) {
          rowElement.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }
      }, 100);

      const rawDateVal = maxPressureRow.date || maxPressureRow.datetime;
      if (rawDateVal) {
        const parsedDate = new Date(rawDateVal);
        this.high_water_level = !isNaN(parsedDate.getTime()) ? rawDateVal : '';
      } else {
        this.high_water_level = '';
      }
    }, 50);
  }

  async processFile(file: File): Promise<{ fileName: string; data: any[] }> {
    return new Promise((resolve, reject) => {
      const fileExtension = file.name.split('.').pop()?.toLowerCase();

      // ✅ Handle SonTek Argonaut (.arg) binary files
      if (fileExtension === 'arg') {
        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const buffer = e.target?.result as ArrayBuffer;
            const parsed = this.argParser.parseArgBuffer(buffer, file.name);
            this.argMetadataByFile[file.name] = {
              metadata: parsed.metadata,
              summary: parsed.summary,
              columns: parsed.availableColumns,
              capabilities: computeDatasetCapabilitySummary(parsed.currentRows, {
                hasWaveData: false,
                binCount: parsed.metadata.nBins,
              }),
            };
            this.adcpOrientation = parsed.metadata.orientation;
            if (parsed.metadata.blankSpace > 0) {
              this.adcpBlankSpace = parsed.metadata.blankSpace;
            }
            if (parsed.metadata.binInterval > 0) {
              this.adcpBinInterval = parsed.metadata.binInterval;
            }
            this.selectedUnitsFrom['waterLevel'] = 'm';
            this.selectedUnitsFrom['currentSpeed'] = 'm/s';
            this.selectedUnitsFrom['currentDirection'] = '°';
            this.selectedUnitsFrom['battery'] = 'volts';
            this.selectedUnitsFrom['depth'] = 'm';
            if (!this.uploaded_files.includes(file.name)) {
              this.uploaded_files.push(file.name);
            }
            if (parsed.summary.warnings.length > 0) {
              this.toast.warning(
                `Decoded ${parsed.summary.validRecords} records (${parsed.summary.skippedRecords} skipped).`,
                `Argonaut Import: ${file.name}`,
                { timeOut: 4000 },
              );
            }
            resolve({ fileName: file.name, data: parsed.currentRows });
          } catch (err: any) {
            reject(err?.message || `Error parsing Argonaut (.arg) file: ${file.name}`);
          }
        };
        reader.onerror = () => reject(`Failed to read file: ${file.name}`);
        reader.readAsArrayBuffer(file);
        return;
      }

      // ✅ Handle Nortek Aquadopp Profiler (.prf) binary files
      if (fileExtension === 'prf') {
        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const buffer = e.target?.result as ArrayBuffer;
            if (!buffer || buffer.byteLength === 0) {
              return reject(`File "${file.name}" is empty.`);
            }
            const parsed = this.prfParser.parsePrfBuffer(buffer, file.name, {
              orientation: this.adcpOrientation,
            });
            if (parsed.currentRows.length === 0) {
              return reject(
                `No valid Aquadopp velocity records found in "${file.name}".`,
              );
            }
            this.prfMetadataByFile[file.name] = parsed.metadata;
            this.fileWiseWaveData[file.name] = parsed.waveData;
            this.hasWaveData = Object.values(this.fileWiseWaveData).some(
              (arr) => Array.isArray(arr) && arr.length > 0,
            );
            if (parsed.metadata.blankSpace > 0) {
              this.adcpBlankSpace = parsed.metadata.blankSpace;
            }
            if (parsed.metadata.binInterval > 0) {
              this.adcpBinInterval = parsed.metadata.binInterval;
            }
            this.selectedUnitsFrom['waterLevel'] = 'dbar';
            if (!this.uploaded_files.includes(file.name)) {
              this.uploaded_files.push(file.name);
            }
            resolve({ fileName: file.name, data: parsed.currentRows });
          } catch (err: any) {
            reject(err?.message || `Error parsing PRF file: ${file.name}`);
          }
        };
        reader.onerror = () => reject(`Failed to read file: ${file.name}`);
        reader.readAsArrayBuffer(file);
        return;
      }

      // ✅ Handle NMEA files separately
      if (fileExtension === 'nmea') {
        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const text = e.target?.result as string;
            const lines = text
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => l.startsWith('$PNORS') || l.startsWith('$PNORC'));

            const grouped: Record<string, any[]> = {};
            let groupIndex = 0;
            // Parse each line and group by date+time
            lines.forEach((line) => {
              const parts = line.split(',');
              const type = parts[0];
              const date = parts[1];
              const time = parts[2];

              if (type.startsWith('$PNORS')) groupIndex++;
              const key = `${date}_${time}_${groupIndex}`;

              if (!grouped[key]) grouped[key] = [];

              if (type.startsWith('$PNORS')) {
                grouped[key].push({
                  type: 'status',
                  date,
                  time,
                  pressure: parseFloat(parts[7]) || null,
                  battery: parseFloat(parts[5]) || null,
                  temperature: parseFloat(parts[11]) || null,
                  heading: parseFloat(parts[10]) || null,
                  pitch: parseFloat(parts[8]) || null,
                  roll: parseFloat(parts[9]) || null,
                });
              } else if (type.startsWith('$PNORC')) {
                grouped[key].push({
                  type: 'current',
                  date,
                  time,
                  speed: parseFloat(parts[7]) || null,
                  direction: parseFloat(parts[8]) || null,
                });
              }
            });

            // Combine grouped data into final structured format
            const finalData: any[] = [];

            Object.keys(grouped).forEach((key) => {
              const entries = grouped[key];
              const first = entries.find((e) => e.type === 'status');
              const currents = entries.filter((e) => e.type === 'current');

              // Convert mmddyy + hhmmss to ISO timestamp
              const rawDate = first?.date || key.split('_')[0];
              const rawTime = first?.time || key.split('_')[1];
              const isoDate = `20${rawDate.slice(4, 6)}-${rawDate.slice(
                0,
                2,
              )}-${rawDate.slice(2, 4)}`;
              const isoTime = `${rawTime.slice(0, 2)}:${rawTime.slice(
                2,
                4,
              )}:${rawTime.slice(4, 6)}`;
              const isoTimestamp = `${isoDate}T${isoTime}Z`;

              const combined: any = {
                fileName: file.name,
                type: 'awac',
                datetime: isoTimestamp,
                date: isoTimestamp,
                pressure: first?.pressure ?? null,
                battery: first?.battery ?? null,
                temperature: first?.temperature ?? null,
                heading: first?.heading ?? null,
                pitch: first?.pitch ?? null,
                roll: first?.roll ?? null,
                lat: null,
                lon: null,
                high_water_level: 0,
              };

              currents.forEach((cur, i) => {
                const spd = cur.speed ?? null;
                const dir = cur.direction ?? null;
                combined[`bin_${i + 1}_speed`] = this.cleanPlaceholderMinusNine(
                  spd,
                  `bin_${i + 1}_speed`,
                );
                combined[`bin_${i + 1}_direction`] = this.cleanPlaceholderMinusNine(
                  dir,
                  `bin_${i + 1}_direction`,
                );
              });

              finalData.push(combined);
            });

            // Ensure NMEA file is tracked for selection
            if (!this.uploaded_files.includes(file.name)) {
              this.uploaded_files.push(file.name);
            }
            resolve({ fileName: file.name, data: finalData });
          } catch (err: any) {
            reject(err.message || `Error parsing NMEA file: ${file.name}`);
          }
        };
        reader.readAsText(file);
        return;
      }

      // Excel / CSV / ADCP export
      const reader = new FileReader();

      reader.onload = (e) => {
        try {
          let rawData: any[][];

          /*
           * ---------------------------------------------------------
           * CSV
           * ---------------------------------------------------------
           */
          if (fileExtension === 'csv') {
            const text = (e.target?.result as string) || '';

            if (!text.trim()) {
              return reject(`File "${file.name}" is empty.`);
            }

            const firstLine =
              text.split(/\r?\n/).find((line) => line.trim()) || '';

            const firstHeaders = firstLine
              .split(';')
              .map((v) => v.trim().toLowerCase());

            const isVrsAdcpFile =
              firstHeaders.includes('datetime') &&
              firstHeaders.includes('battery') &&
              firstHeaders.includes('heading') &&
              firstHeaders.includes('pitch') &&
              firstHeaders.includes('roll') &&
              firstHeaders.includes('pressure') &&
              firstHeaders.some((h) => /^speed#\d+\(/.test(h));

            /*
             * =========================================================
             * VRS ADCP CSV
             * =========================================================
             */
            if (isVrsAdcpFile) {
              const rawLines = text.split(/\r?\n/);

              const headerRow = rawLines[0]
                .split(';')
                .map((value) => value.trim());

              const normalizedHeaders = headerRow.map((h) => h.toLowerCase());

              const analogColumns: { index: number; key: string }[] = [];
              normalizedHeaders.forEach((header, index) => {
                if (header.includes('analog') || header.includes('analogue')) {
                  const rawName = headerRow[index] || header;
                  const cleanKey = rawName
                    .toLowerCase()
                    .replace(/[^a-z0-9_]+/g, '_')
                    .replace(/^_+|_+$/g, '');
                  analogColumns.push({
                    index,
                    key: cleanKey || `analog_${index}`,
                  });
                }
              });
              const hasAnalog = analogColumns.length > 0;
              const fileType = hasAnalog ? 'vrs' : 'awac';

              const dateTimeIndex = normalizedHeaders.indexOf('datetime');
              const batteryIndex = normalizedHeaders.indexOf('battery');
              const headingIndex = normalizedHeaders.indexOf('heading');
              const pitchIndex = normalizedHeaders.indexOf('pitch');
              const rollIndex = normalizedHeaders.indexOf('roll');
              const pressureIndex = normalizedHeaders.indexOf('pressure');
              const temperatureIndex = normalizedHeaders.indexOf('temperature');

              const coordCols = this.detectCoordinateColumns(headerRow);

              const speedColumns: { index: number; bin: number }[] = [];
              const directionColumns: { index: number; bin: number }[] = [];

              normalizedHeaders.forEach((header, index) => {
                const speedMatch = header.match(/^speed#(\d+)\(/);
                const directionMatch = header.match(/^dir#(\d+)\(/);

                if (speedMatch) {
                  speedColumns.push({
                    index,
                    bin: Number(speedMatch[1]),
                  });
                }

                if (directionMatch) {
                  directionColumns.push({
                    index,
                    bin: Number(directionMatch[1]),
                  });
                }
              });

              const directionByBin = new Map<number, number>();
              directionColumns.forEach(({ bin, index }) => {
                directionByBin.set(bin, index);
              });

              const toNumber = (value: any): number | null => {
                if (value === null || value === undefined) return null;
                const valueStr = String(value).trim();
                if (!valueStr) return null;
                const number = Number(valueStr);
                return Number.isFinite(number) ? number : null;
              };

              const formattedData: any[] = [];

              const knownIndices = new Set([
                dateTimeIndex,
                batteryIndex,
                headingIndex,
                pitchIndex,
                rollIndex,
                pressureIndex,
                temperatureIndex,
                coordCols.latIndex,
                coordCols.lonIndex,
                ...speedColumns.map((c) => c.index),
                ...directionColumns.map((c) => c.index),
                ...analogColumns.map((c) => c.index),
              ]);

              for (let rowIndex = 1; rowIndex < rawLines.length; rowIndex++) {
                const line = rawLines[rowIndex];
                if (!line || !line.trim()) continue;

                const row = line.split(';');
                const rawDateTime = row[dateTimeIndex];
                if (rawDateTime === undefined || !String(rawDateTime).trim()) {
                  continue;
                }

                const parsedDt = this.parseAnyDate(rawDateTime);
                const isoDtStr = parsedDt
                  ? parsedDt.toISOString()
                  : String(rawDateTime).trim();

                const combined: any = {
                  fileName: file.name,
                  type: fileType,
                  datetime: isoDtStr,
                  date: isoDtStr,
                  battery: toNumber(row[batteryIndex]),
                  heading: toNumber(row[headingIndex]),
                  pitch: toNumber(row[pitchIndex]),
                  roll: toNumber(row[rollIndex]),
                  pressure: toNumber(row[pressureIndex]),
                  temperature:
                    temperatureIndex >= 0
                      ? toNumber(row[temperatureIndex])
                      : null,
                  lat:
                    coordCols.latIndex >= 0
                      ? (row[coordCols.latIndex] ?? null)
                      : null,
                  lon:
                    coordCols.lonIndex >= 0
                      ? (row[coordCols.lonIndex] ?? null)
                      : null,
                  high_water_level: 0,
                };

                for (let i = 0; i < speedColumns.length; i++) {
                  const { index, bin } = speedColumns[i];
                  const directionIndex = directionByBin.get(bin);
                  combined[`bin_${bin}_speed`] = this.cleanPlaceholderMinusNine(
                    toNumber(row[index]),
                    `bin_${bin}_speed`,
                  );
                  combined[`bin_${bin}_direction`] =
                    directionIndex !== undefined
                      ? this.cleanPlaceholderMinusNine(
                        toNumber(row[directionIndex]),
                        `bin_${bin}_direction`,
                      )
                      : null;
                }

                analogColumns.forEach(({ index, key }) => {
                  combined[key] = this.cleanPlaceholderMinusNine(
                    toNumber(row[index]),
                    key,
                  );
                });

                // Capture all additional columns detected from the uploaded file
                headerRow.forEach((colName, idx) => {
                  if (!knownIndices.has(idx) && colName) {
                    const cleanKey = colName
                      .toLowerCase()
                      .replace(/[\s\-\.]+/g, '_')
                      .replace(/[^a-z0-9_]/g, '')
                      .replace(/^_+|_+$/g, '');
                    if (cleanKey && !(cleanKey in combined)) {
                      const rawVal = row[idx];
                      const numVal = toNumber(rawVal);
                      const val =
                        numVal !== null
                          ? numVal
                          : rawVal !== undefined &&
                            rawVal !== null &&
                            String(rawVal).trim() !== ''
                            ? String(rawVal).trim()
                            : null;
                      combined[cleanKey] = this.cleanPlaceholderMinusNine(
                        val,
                        cleanKey,
                      );
                    }
                  }
                });

                const hasValidValue =
                  (combined.battery !== null && combined.battery !== 0) ||
                  (combined.heading !== null && combined.heading !== 0) ||
                  (combined.pitch !== null && combined.pitch !== 0) ||
                  (combined.roll !== null && combined.roll !== 0) ||
                  (combined.pressure !== null && combined.pressure !== 0) ||
                  (combined.temperature !== null && combined.temperature !== 0);

                const hasValidBinValue = speedColumns.some(({ bin }) => {
                  const speed = combined[`bin_${bin}_speed`];
                  const direction = combined[`bin_${bin}_direction`];
                  return (
                    (speed !== null && speed !== 0) ||
                    (direction !== null && direction !== 0)
                  );
                });

                if (
                  hasValidValue ||
                  hasValidBinValue ||
                  combined.lat !== null ||
                  combined.lon !== null
                ) {
                  formattedData.push(combined);
                }
              }

              if (!formattedData.length) {
                return reject(
                  `No valid ADCP rows found in file "${file.name}".`,
                );
              }

              let maxPressureIndex = 0;
              let maxPressureValue = -Infinity;

              for (let i = 0; i < formattedData.length; i++) {
                const pressure = formattedData[i].pressure;
                if (
                  pressure !== null &&
                  Number.isFinite(pressure) &&
                  pressure > maxPressureValue
                ) {
                  maxPressureValue = pressure;
                  maxPressureIndex = i;
                }
              }

              if (maxPressureValue !== -Infinity) {
                formattedData[maxPressureIndex].high_water_level = 1;
              }

              if (!this.uploaded_files.includes(file.name)) {
                this.uploaded_files.push(file.name);
              }

              return resolve({
                fileName: file.name,
                data: formattedData,
              });
            }

            const delimiters = [';', ',', '\t'];
            const delimiter = delimiters.reduce(
              (best, current) =>
                firstLine.split(current).length > firstLine.split(best).length
                  ? current
                  : best,
              ',',
            );

            const workbook = XLSX.read(text, {
              type: 'string',
              FS: delimiter,
              raw: true,
            });

            const sheetName = workbook.SheetNames[0];
            rawData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
              header: 1,
              raw: true,
              defval: null,
            }) as any[][];
          } else {
            /*
             * ---------------------------------------------------------
             * XLS / XLSX
             * ---------------------------------------------------------
             */
            const data = new Uint8Array(e.target?.result as ArrayBuffer);
            const workbook = XLSX.read(data, {
              type: 'array',
              raw: true,
            });

            const sheetName = workbook.SheetNames[0];
            rawData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
              header: 1,
              raw: true,
              defval: null,
            }) as any[][];
          }

          if (!rawData.length) {
            return reject(`File "${file.name}" is empty.`);
          }

          const headerRow = (rawData[0] || []).map((value: any) =>
            String(value ?? '').trim(),
          );
          const normalizedHeaders = headerRow.map((h) => h.toLowerCase());

          const analogColumns: { index: number; key: string }[] = [];
          normalizedHeaders.forEach((header, index) => {
            if (header.includes('analog') || header.includes('analogue')) {
              const rawName = headerRow[index] || header;
              const cleanKey = rawName
                .toLowerCase()
                .replace(/[^a-z0-9_]+/g, '_')
                .replace(/^_+|_+$/g, '');
              analogColumns.push({
                index,
                key: cleanKey || `analog_${index}`,
              });
            }
          });
          const hasAnalog = analogColumns.length > 0;
          const fileType = hasAnalog ? 'vrs' : 'awac';

          const dateTimeIndex = normalizedHeaders.indexOf('datetime');
          const batteryIndex = normalizedHeaders.indexOf('battery');
          const headingIndex = normalizedHeaders.indexOf('heading');
          const pitchIndex = normalizedHeaders.indexOf('pitch');
          const rollIndex = normalizedHeaders.indexOf('roll');
          const pressureIndex = normalizedHeaders.indexOf('pressure');
          const temperatureIndex = normalizedHeaders.indexOf('temperature');

          const isVrsAdcp =
            dateTimeIndex >= 0 &&
            batteryIndex >= 0 &&
            headingIndex >= 0 &&
            pitchIndex >= 0 &&
            rollIndex >= 0 &&
            pressureIndex >= 0 &&
            normalizedHeaders.some((h) => /^speed#\d+\(/.test(h));

          if (!this.uploaded_files.includes(file.name)) {
            this.uploaded_files.push(file.name);
          }

          /*
           * =========================================================
           * VRS ADCP XLSX FORMAT
           * =========================================================
           */
          if (isVrsAdcp) {
            const coordCols = this.detectCoordinateColumns(headerRow);
            const speedColumns: { index: number; bin: number }[] = [];
            const directionColumns: { index: number; bin: number }[] = [];

            normalizedHeaders.forEach((header, index) => {
              const speedMatch = header.match(/^speed#(\d+)\(/);
              const directionMatch = header.match(/^dir#(\d+)\(/);

              if (speedMatch) {
                speedColumns.push({
                  index,
                  bin: Number(speedMatch[1]),
                });
              }

              if (directionMatch) {
                directionColumns.push({
                  index,
                  bin: Number(directionMatch[1]),
                });
              }
            });

            const directionByBin = new Map(
              directionColumns.map((x) => [x.bin, x.index]),
            );

            const toNumber = (value: any): number | null => {
              if (
                value === null ||
                value === undefined ||
                String(value).trim() === ''
              ) {
                return null;
              }
              const number = Number(String(value).trim());
              return Number.isFinite(number) ? number : null;
            };

            const knownIndices = new Set([
              dateTimeIndex,
              batteryIndex,
              headingIndex,
              pitchIndex,
              rollIndex,
              pressureIndex,
              temperatureIndex,
              coordCols.latIndex,
              coordCols.lonIndex,
              ...speedColumns.map((c) => c.index),
              ...directionColumns.map((c) => c.index),
              ...analogColumns.map((c) => c.index),
            ]);

            const formattedData = rawData
              .slice(1)
              .map((row: any[]) => {
                const get = (index: number) => row[index];
                const rawDateTime = get(dateTimeIndex);
                if (
                  rawDateTime === null ||
                  rawDateTime === undefined ||
                  String(rawDateTime).trim() === ''
                ) {
                  return null;
                }

                const combined: any = {
                  fileName: file.name,
                  type: fileType,
                  datetime: String(rawDateTime).trim(),
                  date: String(rawDateTime).trim(),
                  pressure: toNumber(get(pressureIndex)),
                  battery: toNumber(get(batteryIndex)),
                  heading: toNumber(get(headingIndex)),
                  pitch: toNumber(get(pitchIndex)),
                  roll: toNumber(get(rollIndex)),
                  temperature:
                    temperatureIndex >= 0
                      ? toNumber(get(temperatureIndex))
                      : null,
                  lat:
                    coordCols.latIndex >= 0
                      ? (get(coordCols.latIndex) ?? null)
                      : null,
                  lon:
                    coordCols.lonIndex >= 0
                      ? (get(coordCols.lonIndex) ?? null)
                      : null,
                  high_water_level: 0,
                };

                speedColumns.forEach(({ index, bin }) => {
                  combined[`bin_${bin}_speed`] = this.cleanPlaceholderMinusNine(
                    toNumber(get(index)),
                    `bin_${bin}_speed`,
                  );
                  const directionIndex = directionByBin.get(bin);
                  combined[`bin_${bin}_direction`] =
                    directionIndex !== undefined
                      ? this.cleanPlaceholderMinusNine(
                        toNumber(get(directionIndex)),
                        `bin_${bin}_direction`,
                      )
                      : null;
                });

                analogColumns.forEach(({ index, key }) => {
                  combined[key] = this.cleanPlaceholderMinusNine(
                    toNumber(get(index)),
                    key,
                  );
                });

                // Map any additional columns
                headerRow.forEach((colName, idx) => {
                  if (!knownIndices.has(idx) && colName) {
                    const cleanKey = colName
                      .toLowerCase()
                      .replace(/[\s\-\.]+/g, '_')
                      .replace(/[^a-z0-9_]/g, '')
                      .replace(/^_+|_+$/g, '');
                    if (cleanKey && !(cleanKey in combined)) {
                      const rawVal = get(idx);
                      const numVal = toNumber(rawVal);
                      const val =
                        numVal !== null
                          ? numVal
                          : rawVal !== undefined &&
                            rawVal !== null &&
                            String(rawVal).trim() !== ''
                            ? String(rawVal).trim()
                            : null;
                      combined[cleanKey] = this.cleanPlaceholderMinusNine(
                        val,
                        cleanKey,
                      );
                    }
                  }
                });

                return combined;
              })
              .filter((row) => row !== null);

            if (!formattedData.length) {
              return reject(`No valid ADCP rows found in file "${file.name}".`);
            }

            const pressureRows = formattedData.filter(
              (row) => row.pressure !== null,
            );

            if (pressureRows.length) {
              const maxRow = pressureRows.reduce(
                (max, row) => (row.pressure > max.pressure ? row : max),
                pressureRows[0],
              );
              maxRow.high_water_level = 1;
            }

            resolve({
              fileName: file.name,
              data: formattedData,
            });
            return;
          }

          /*
           * =========================================================
           * GENERIC CSV / SPC / AWAC FORMAT (DYNAMIC COLUMN EXTRACTION)
           * =========================================================
           */
          const toNumber = (val: any): number | null => {
            if (val === null || val === undefined || String(val).trim() === '')
              return null;
            const num = Number(String(val).trim());
            return Number.isFinite(num) ? num : null;
          };

          const isSpcFormat =
            normalizedHeaders.some(
              (h) => h.replace(/[\u00A0\s_\-]+/g, '') === 'speedms',
            ) ||
            (headerRow.length >= 8 &&
              normalizedHeaders.some(
                (h) => h.replace(/[\u00A0\s_\-]+/g, '') === 'string',
              ) &&
              normalizedHeaders.some((h) =>
                h.replace(/[\u00A0\s_\-]+/g, '').includes('date'),
              ));

          const firstRowHasDate =
            rawData.length > 0 &&
            (this.parseAnyDate(rawData[0][0]) !== null ||
              this.parseAnyDate(rawData[0][1]) !== null);

          const hasTextHeaders =
            headerRow.some((h) => /[a-zA-Z]/.test(h)) && !firstRowHasDate;

          let formattedData: any[] = [];

          if (hasTextHeaders && !isSpcFormat) {
            // Dynamic column detection for all generic CSV/XLSX/TXT files
            const coordCols = this.detectCoordinateColumns(headerRow);

            let dateIndex = normalizedHeaders.findIndex((h) => {
              const clean = h.toLowerCase().replace(/[\u00A0\s_\-]+/g, '');
              return (
                clean === 'date' ||
                clean === 'datetime' ||
                clean === 'timestamp' ||
                clean.includes('timestamp') ||
                clean.includes('datetime') ||
                clean.includes('date')
              );
            });

            const timeIndex = normalizedHeaders.findIndex((h, idx) => {
              if (idx === dateIndex) return false;
              const clean = h.toLowerCase().replace(/[\u00A0\s_\-]+/g, '');
              return (
                clean === 'time' ||
                clean.startsWith('time(') ||
                (clean.includes('time') && !clean.includes('stamp') && !clean.includes('date'))
              );
            });
            const dateTimeIndex = dateIndex >= 0 ? dateIndex : timeIndex;

            for (let r = 1; r < rawData.length; r++) {
              const row = rawData[r];
              if (!row || !row.length) continue;

              const rowObj: any = {
                fileName: file.name,
                high_water_level: 0,
                lat:
                  coordCols.latIndex >= 0
                    ? (row[coordCols.latIndex] ?? null)
                    : null,
                lon:
                  coordCols.lonIndex >= 0
                    ? (row[coordCols.lonIndex] ?? null)
                    : null,
              };

              const rawDateVal = dateIndex >= 0 ? row[dateIndex] : null;
              const rawTimeVal = timeIndex >= 0 ? row[timeIndex] : null;

              let combinedIso: string | null = null;
              if (rawDateVal != null) {
                combinedIso = this.combineDateAndTime(rawDateVal, rawTimeVal);
              }

              if (!combinedIso) {
                for (let c = 0; c < row.length; c++) {
                  if (c === 0 || c === coordCols.latIndex || c === coordCols.lonIndex) continue;
                  if (row[c]) {
                    const d = this.parseAnyDate(row[c]);
                    if (d) {
                      combinedIso = d.toISOString();
                      break;
                    }
                  }
                }
              }

              if (combinedIso) {
                rowObj.datetime = combinedIso;
                rowObj.date = combinedIso;
              } else if (dateTimeIndex >= 0 && row[dateTimeIndex]) {
                const parsed = this.parseAnyDate(row[dateTimeIndex]);
                const iso = parsed ? parsed.toISOString() : null;
                rowObj.datetime = iso;
                rowObj.date = iso;
              }

              let hasAnalogInRow = false;

              headerRow.forEach((colName, c) => {
                if (
                  !colName ||
                  c === coordCols.latIndex ||
                  c === coordCols.lonIndex ||
                  c === dateIndex ||
                  c === timeIndex
                )
                  return;

                const normCol = colName.toLowerCase().trim();
                const cleanKey = normCol
                  .replace(/[\s\-\.]+/g, '_')
                  .replace(/[^a-z0-9_]/g, '')
                  .replace(/^_+|_+$/g, '');

                if (!cleanKey) return;

                const rawVal = row[c];
                let val: any = null;
                if (
                  rawVal !== null &&
                  rawVal !== undefined &&
                  String(rawVal).trim() !== ''
                ) {
                  const num = toNumber(rawVal);
                  val = num !== null ? num : String(rawVal).trim();
                }

                // Default placeholder -9 to NULL for analog and bin columns
                val = this.cleanPlaceholderMinusNine(val, cleanKey);

                if (
                  cleanKey.includes('analog') ||
                  cleanKey.includes('analogue')
                ) {
                  hasAnalogInRow = true;
                }

                const binSpeedMatch =
                  colName.match(/bin\s*(\d+)\s*speed/i) ||
                  colName.match(/speed#?(\d+)/i) ||
                  colName.match(/speed_?bin_?(\d+)/i) ||
                  colName.match(/bin_?(\d+)_?speed/i);
                const binDirMatch =
                  colName.match(/bin\s*(\d+)\s*dir/i) ||
                  colName.match(/dir#?(\d+)/i) ||
                  colName.match(/dir(ection)?_?bin_?(\d+)/i) ||
                  colName.match(/bin_?(\d+)_?dir/i);

                if (binSpeedMatch) {
                  rowObj[`bin_${binSpeedMatch[1]}_speed`] = val;
                } else if (binDirMatch) {
                  rowObj[`bin_${binDirMatch[1]}_direction`] = val;
                } else if (
                  cleanKey === 'water_level' ||
                  cleanKey === 'waterlevel' ||
                  cleanKey.startsWith('water_level') ||
                  cleanKey.startsWith('waterlevel') ||
                  cleanKey === 'pressure_in_bar' ||
                  cleanKey === 'pressure' ||
                  cleanKey.startsWith('pressure_')
                ) {
                  rowObj.pressure = val;
                } else if (
                  cleanKey === 'temp' ||
                  cleanKey === 'temperature' ||
                  cleanKey.startsWith('temp_') ||
                  cleanKey.startsWith('temperature_')
                ) {
                  rowObj.temperature = val;
                } else if (
                  cleanKey === 'dir' ||
                  cleanKey === 'direction' ||
                  cleanKey.startsWith('direction_') ||
                  cleanKey.startsWith('current_dir')
                ) {
                  rowObj.direction = val;
                } else if (
                  cleanKey === 'speedms' ||
                  cleanKey === 'speed' ||
                  cleanKey.startsWith('speed_') ||
                  cleanKey.startsWith('current_speed')
                ) {
                  rowObj.speed = val;
                } else if (
                  cleanKey === 'battery' ||
                  cleanKey === 'batt' ||
                  cleanKey.startsWith('battery_') ||
                  cleanKey.startsWith('batt_')
                ) {
                  rowObj.battery = val;
                } else if (
                  cleanKey === 'heading' ||
                  cleanKey.startsWith('heading_')
                ) {
                  rowObj.heading = val;
                } else if (
                  cleanKey === 'pitch' ||
                  cleanKey.startsWith('pitch_')
                ) {
                  rowObj.pitch = val;
                } else if (
                  cleanKey === 'roll' ||
                  cleanKey.startsWith('roll_')
                ) {
                  rowObj.roll = val;
                } else if (
                  cleanKey === 'depth' ||
                  cleanKey.startsWith('depth_') ||
                  cleanKey === 'bindepth'
                ) {
                  rowObj.depth = val;
                } else if (
                  cleanKey === 'station_id' ||
                  cleanKey === 'station' ||
                  cleanKey.startsWith('station_')
                ) {
                  rowObj.station_id = val;
                } else {
                  rowObj[cleanKey] = val;
                }
              });

              rowObj.type = hasAnalogInRow ? 'vrs' : 'awac';

              formattedData.push(rowObj);
            }
          } else if (isSpcFormat) {
            // Standard SPC format
            const colMap: { [key: string]: number } = {};
            headerRow.forEach((colName, idx) => {
              const norm = colName
                .toLowerCase()
                .replace(/[\u00A0\s_]+/g, '')
                .replace(/[^a-z0-9]/g, '');
              if (norm.includes('string') || norm.includes('station')) colMap['station'] = idx;
              else if (norm === 'date') colMap['date'] = idx;
              else if (norm === 'time') colMap['time'] = idx;
              else if (norm.includes('speed') || norm === 'speedms') colMap['speed'] = idx;
              else if (norm.includes('direct') || norm === 'dir') colMap['direction'] = idx;
              else if (norm.includes('depth') || norm === 'bindepth') colMap['depth'] = idx;
              else if (norm.includes('pressure') || norm.includes('bar') || norm.includes('waterlevel')) colMap['pressure'] = idx;
              else if (norm.includes('battery') || norm === 'bat') colMap['battery'] = idx;
            });

            const coordCols = this.detectCoordinateColumns(headerRow);

            for (let r = 0; r < rawData.length; r++) {
              const row = rawData[r];
              if (!row || !row.length) continue;

              if (r === 0 && (normalizedHeaders.includes('date') || normalizedHeaders.includes('string'))) {
                continue;
              }

              const stationVal = colMap['station'] !== undefined ? row[colMap['station']] : row[0];
              const dateVal = colMap['date'] !== undefined ? row[colMap['date']] : row[1];
              const timeVal = colMap['time'] !== undefined ? row[colMap['time']] : row[2];
              const speedVal = colMap['speed'] !== undefined ? row[colMap['speed']] : row[3];
              const dirVal = colMap['direction'] !== undefined ? row[colMap['direction']] : row[4];
              const binDepthVal = colMap['depth'] !== undefined ? row[colMap['depth']] : row[5];
              const pressVal = colMap['pressure'] !== undefined ? row[colMap['pressure']] : row[6];
              const battVal = colMap['battery'] !== undefined ? row[colMap['battery']] : row[7];

              const dateTime =
                this.combineDateAndTime(dateVal, timeVal) ||
                (this.parseAnyDate(dateVal)?.toISOString() ?? new Date().toISOString());

              const speed = parseFloat(speedVal);
              const direction = parseFloat(dirVal);
              const bDepth = parseFloat(binDepthVal) || 0;
              const pBar = parseFloat(pressVal) || 0;
              const depth = +(bDepth + pBar).toFixed(4);
              const battery = parseFloat(battVal);
              const pressure = pBar;

              if (
                [speed, direction, depth, battery, pressure].some((n) =>
                  Number.isNaN(n),
                )
              ) {
                continue;
              }

              const rowObj: any = {
                fileName: file.name,
                station_id: stationVal != null ? String(stationVal).trim() : '',
                date: dateTime,
                datetime: dateTime,
                speed: this.cleanPlaceholderMinusNine(speed, 'speed'),
                direction: this.cleanPlaceholderMinusNine(
                  direction,
                  'direction',
                ),
                depth,
                battery,
                pressure,
                lat: coordCols.latIndex >= 0 ? (row[coordCols.latIndex] ?? null) : null,
                lon: coordCols.lonIndex >= 0 ? (row[coordCols.lonIndex] ?? null) : null,
                high_water_level: 0,
                type: hasAnalog ? 'vrs' : 'spc',
              };

              if (hasAnalog) {
                analogColumns.forEach(({ index, key }) => {
                  rowObj[key] = this.cleanPlaceholderMinusNine(
                    toNumber(row[index]),
                    key,
                  );
                });
              }

              formattedData.push(rowObj);
            }
          } else {
            // Headless format
            for (let r = 0; r < rawData.length; r++) {
              const row = rawData[r];
              if (!row || !row.length) continue;

              const rawDtVal =
                row[0] !== null && row[0] !== undefined ? row[0] : row[1];
              const parsedDate = this.parseAnyDate(rawDtVal);
              if (!parsedDate) continue;

              const isoTimestamp = parsedDate.toISOString();
              const combined: any = {
                fileName: file.name,
                type: hasAnalog ? 'vrs' : 'awac',
                datetime: isoTimestamp,
                date: isoTimestamp,
                pressure: null,
                battery: null,
                heading: null,
                pitch: null,
                roll: null,
                temperature: null,
                lat: null,
                lon: null,
                high_water_level: 0,
              };

              let binIdx = 1;
              for (let c = 1; c < row.length - 1; c += 2) {
                const spd = toNumber(row[c]);
                const dir = toNumber(row[c + 1]);
                if (spd !== null || dir !== null) {
                  combined[`bin_${binIdx}_speed`] = this.cleanPlaceholderMinusNine(
                    spd,
                    `bin_${binIdx}_speed`,
                  );
                  combined[`bin_${binIdx}_direction`] = this.cleanPlaceholderMinusNine(
                    dir,
                    `bin_${binIdx}_direction`,
                  );
                  binIdx++;
                }
              }

              if (hasAnalog) {
                analogColumns.forEach(({ index, key }) => {
                  combined[key] = this.cleanPlaceholderMinusNine(
                    toNumber(row[index]),
                    key,
                  );
                });
              }

              formattedData.push(combined);
            }
          }

          if (!formattedData.length) {
            return reject(`No valid rows found in file "${file.name}".`);
          }

          let maxPressureIndex = 0;
          let maxPressureValue = formattedData[0].pressure ?? 0;

          for (let i = 1; i < formattedData.length; i++) {
            const press = formattedData[i].pressure ?? 0;
            if (press > maxPressureValue) {
              maxPressureValue = press;
              maxPressureIndex = i;
            }
          }

          formattedData[maxPressureIndex].high_water_level = 1;

          resolve({
            fileName: file.name,
            data: formattedData,
          });
        } catch (err: any) {
          reject(err?.message || `Error processing file: ${file.name}`);
        }
      };

      if (fileExtension === 'csv') {
        reader.readAsText(file);
      } else {
        reader.readAsArrayBuffer(file);
      }
    });
  }

  fileHighWaterLevels: { [key: string]: any } = {};

  getHighWaterLevel(fileName: string): void {
    const filteredData = this.historyData.filter(
      (item: any) => item.fileName === fileName,
    );

    if (filteredData.length === 0) {
      console.warn(`No data found for file: ${fileName}`);
      return;
    }

    let maxPressureIndex = 0;
    let maxPressureValue =
      filteredData[0].water_level ?? filteredData[0].pressure;

    for (let i = 1; i < filteredData.length; i++) {
      let currentPressure =
        filteredData[i].water_level ?? filteredData[i].pressure;
      if (currentPressure > maxPressureValue) {
        maxPressureValue = currentPressure;
        maxPressureIndex = i;
      }
    }

    const maxPressureRow = filteredData[maxPressureIndex];
    const rawDt: any = maxPressureRow.date || maxPressureRow.datetime;
    const parsedDate = rawDt ? new Date(rawDt) : null;
    const formattedDate =
      parsedDate && !isNaN(parsedDate.getTime())
        ? this.datePipe.transform(parsedDate, 'yyyy-MM-dd HH:mm:ss')
        : '';

    // Store per file's high water level
    this.fileHighWaterLevels[fileName] = {
      index: maxPressureIndex,
      date: formattedDate,
      row: maxPressureRow,
    };
  }

  convertcoored(value: any, fromUnit: string, toUnit: string): any {
    if (fromUnit === toUnit) return value;

    const maxVolt = 32; // for battery conversion

    const conversions: { [key: string]: (v: any) => any } = {
      'm-ft': (v) => v * 3.28084,
      'ft-m': (v) => v / 3.28084,
      'm-cm': (v) => v * 100,
      'cm-m': (v) => v / 100,
      'ft-cm': (v) => (v / 3.28084) * 100,
      'cm-ft': (v) => (v / 100) * 3.28084,
      'm/s-knots': (v) => v * 1.94384,
      'knots-m/s': (v) => v / 1.94384,
      'radians-°': (v) => v * (180 / Math.PI),
      '°-radians': (v) => v * (Math.PI / 180),
      'volts-%': (v) => (v / maxVolt) * 100,
      '%-volts': (v) => (v * maxVolt) / 100,

      // DD to DMS
      'dd-dms': (v) => {
        const deg = Math.floor(v);
        const minFloat = (v - deg) * 60;
        const min = Math.floor(minFloat);
        const sec = (minFloat - min) * 60;
        return `${deg}°${min}'${sec.toFixed(2)}"`;
      },

      // DMS to DD
      'dms-dd': (v) => {
        const regex = /(\d+)°(\d+)'([\d.]+)"/;
        const match = v.match(regex);
        if (!match) return 0;
        const deg = parseInt(match[1]);
        const min = parseInt(match[2]);
        const sec = parseFloat(match[3]);
        return parseFloat((deg + min / 60 + sec / 3600).toFixed(6));
      },
    };
  }
  excelSerialDateToJSDate(serial: number): string {
    const excelEpoch = new Date(1899, 11, 30); // Excel epoch starts from 1900-01-01 but needs an offset
    const days = Math.floor(serial);
    const msPerDay = 86400000; // 24 * 60 * 60 * 1000
    const date = new Date(excelEpoch.getTime() + days * msPerDay);

    return date.toISOString().split('T')[0]; // Returns YYYY-MM-DD format
  }
  isMultiDelete: boolean = false;
  selectedRowsforDelete: number[] = [];

  addDeleteRows(event: any, index: number) {
    if (event.target.checked) {
      // add only if not already added
      if (!this.selectedRowsforDelete.includes(index)) {
        this.selectedRowsforDelete.push(index);
      }
    } else {
      // remove when unchecked
      this.selectedRowsforDelete = this.selectedRowsforDelete.filter(
        (i) => i !== index,
      );
    }
  }
  private removeItemsFromDataset(
    dataset: { [fileName: string]: any[] },
    fileKey: string,
    itemsToDelete: any[],
  ): void {
    if (
      !fileKey ||
      !dataset[fileKey] ||
      !Array.isArray(dataset[fileKey]) ||
      itemsToDelete.length === 0
    ) {
      return;
    }
    const serializedTargets = new Set(
      itemsToDelete.map((item) => JSON.stringify(item)),
    );
    dataset[fileKey] = dataset[fileKey].filter(
      (fItem: any) => !serializedTargets.has(JSON.stringify(fItem)),
    );
  }

  private applyMagneticVariation(dataset: { [fileName: string]: any[] }): void {
    const magVar = Number(this.magneticVariation);
    if (!Number.isFinite(magVar) || magVar === 0) {
      return;
    }

    const dirFrom = this.selectedUnitsFrom['currentDirection'];
    const isRadiansInput = dirFrom === 'radians';

    const adjustDirection = (val: any): any => {
      if (val === null || val === undefined || val === '') return val;
      const num = Number(val);
      if (!Number.isFinite(num)) return val;

      const deg = isRadiansInput ? (num * 180) / Math.PI : num;
      let normalized = (((deg + magVar) % 360) + 360) % 360;
      normalized = Number(normalized.toFixed(6));
      if (normalized >= 360) {
        normalized = 0;
      }

      return isRadiansInput ? (normalized * Math.PI) / 180 : normalized;
    };

    Object.keys(dataset).forEach((fileName) => {
      const rows = dataset[fileName];
      if (!Array.isArray(rows)) return;
      rows.forEach((row: any) => {
        if (!row || typeof row !== 'object') return;
        Object.keys(row).forEach((key) => {
          const lower = key.toLowerCase();
          if (
            lower === 'direction' ||
            lower === 'current_direction' ||
            /^bin_\d+_(direction|dir)$/i.test(key)
          ) {
            row[key] = adjustDirection(row[key]);
          }
        });
      });
    });
  }

  private applyUnitConversions(dataset: { [fileName: string]: any[] }): void {
    const simpleFieldMap = {
      speed: 'currentSpeed',
      current_speed: 'currentSpeed',
      direction: 'currentDirection',
      current_direction: 'currentDirection',
      battery: 'battery',
      depth: 'depth',
    };
    Object.keys(dataset).forEach((fileName) => {
      const rows = dataset[fileName];
      if (!Array.isArray(rows)) return;
      rows.forEach((row: any) => {
        const wlFrom = this.selectedUnitsFrom['waterLevel'];
        const wlTo = this.selectedUnitsTo['waterLevel'];
        if (wlFrom !== undefined && wlTo !== undefined && wlFrom !== wlTo) {
          // If row has separate water_level (m) and pressure (dbar), convert water_level and keep pressure in dbar
          const wlField =
            row.water_level !== undefined &&
            row.water_level !== null &&
            row.water_level !== ''
              ? 'water_level'
              : 'pressure';
          if (
            row[wlField] !== null &&
            row[wlField] !== undefined &&
            row[wlField] !== ''
          ) {
            row[wlField] = this.convertValues(Number(row[wlField]), wlFrom, wlTo);
          }
        }

        Object.entries(simpleFieldMap).forEach(([field, unitKey]) => {
          if (
            this.selectedUnitsFrom[unitKey] !== undefined &&
            this.selectedUnitsTo[unitKey] !== undefined &&
            this.selectedUnitsFrom[unitKey] !== this.selectedUnitsTo[unitKey]
          ) {
            if (
              row[field] !== null &&
              row[field] !== undefined &&
              row[field] !== ''
            ) {
              row[field] = this.convertValues(
                Number(row[field]),
                this.selectedUnitsFrom[unitKey],
                this.selectedUnitsTo[unitKey],
              );
            }
          }
        });

        const spdFrom = this.selectedUnitsFrom['currentSpeed'];
        const spdTo = this.selectedUnitsTo['currentSpeed'];
        const dirFrom = this.selectedUnitsFrom['currentDirection'];
        const dirTo = this.selectedUnitsTo['currentDirection'];
        Object.keys(row).forEach((k) => {
          if (
            spdFrom !== undefined &&
            spdTo !== undefined &&
            spdFrom !== spdTo &&
            /^bin_\d+_(speed|u|v|w|std_b[123])$/i.test(k) &&
            row[k] !== null &&
            row[k] !== undefined &&
            row[k] !== ''
          ) {
            row[k] = this.convertValues(Number(row[k]), spdFrom, spdTo);
          }
          if (
            dirFrom !== undefined &&
            dirTo !== undefined &&
            dirFrom !== dirTo &&
            /^bin_\d+_direction$/i.test(k) &&
            row[k] !== null &&
            row[k] !== undefined &&
            row[k] !== ''
          ) {
            row[k] = this.convertValues(Number(row[k]), dirFrom, dirTo);
          }
        });
      });
    });
  }

  deleteMulti() {
    const confirmed = confirm(
      'Are you sure you want to delete the selected rows?',
    );
    if (!confirmed) return;

    // 1. Build the filtered view once (rows shown in the UI)
    const filtered = this.historyData.filter(
      (item: any) => item.fileName === this.selected_filelist,
    );

    // 2. Map the selected indexes (relative to filtered) to actual items
    const itemsToDelete = this.selectedRowsforDelete
      .map((i) => filtered[i])
      .filter(Boolean); // remove any undefined if index was stale

    if (itemsToDelete.length === 0) {
      this.selectedRowsforDelete = [];
      return;
    }

    // 3. Map each item to its index in the original historyData
    const originalIndexes = itemsToDelete
      .map((item) =>
        this.historyData.findIndex(
          (h: any) =>
            h.fileName === item.fileName &&
            JSON.stringify(h) === JSON.stringify(item),
        ),
      )
      .filter((idx) => idx > -1); // only keep found ones

    // 4. Remove duplicates and sort DESC so splices don't shift remaining targets
    const uniqueDesc = Array.from(new Set(originalIndexes)).sort(
      (a, b) => b - a,
    );

    // 5. Delete from historyData using original indexes (safe)
    for (const idx of uniqueDesc) {
      this.historyData.splice(idx, 1);
    }

    // 6. Also remove these items from fileWiseUploadData[fileKey] and rawPristineFileWiseData[fileKey]
    const fileKey = this.selected_filelist?.toString();
    if (fileKey) {
      this.removeItemsFromDataset(this.fileWiseUploadData, fileKey, itemsToDelete);
      this.removeItemsFromDataset(
        this.rawPristineFileWiseData,
        fileKey,
        itemsToDelete,
      );
    }

    // 7. Refresh filtered view shown to user
    this.filterhistorydata = this.historyData.filter(
      (item: any) => item.fileName === this.selected_filelist,
    );

    // 8. Clear selection
    this.selectedRowsforDelete = [];
    this.toast.success('Rows deleted successfully', 'Success');
  }

  deleteRow(index: number) {
    const confirmed = confirm('Are you sure you want to delete this row?');
    if (!confirmed) return;
    // Get all items related to selected file
    const filtered = this.historyData.filter(
      (item: any) => item.fileName === this.selected_filelist,
    );

    // Get the actual item to delete using the index from filtered list
    const itemToDelete = filtered[index];

    if (itemToDelete) {
      // Find index of this item in original historyData
      const originalIndex = this.historyData.findIndex(
        (item: any) =>
          item.fileName === itemToDelete.fileName &&
          JSON.stringify(item) === JSON.stringify(itemToDelete),
      );

      if (originalIndex > -1) {
        this.historyData.splice(originalIndex, 1);
      }

      // Remove from fileWiseUploadData and rawPristineFileWiseData as well
      const fileKey = this.selected_filelist.toString();
      this.removeItemsFromDataset(this.fileWiseUploadData, fileKey, [
        itemToDelete,
      ]);
      this.removeItemsFromDataset(this.rawPristineFileWiseData, fileKey, [
        itemToDelete,
      ]);

      // Now update the filtered list
      this.filterhistorydata = this.historyData.filter(
        (item: any) => item.fileName === this.selected_filelist,
      );
    }
    this.toast.success('Row deleted successfully', 'Success');
  }

  combineDateAndTime(dateVal: any, timeVal: any): string | null {
    if (
      dateVal === null ||
      dateVal === undefined ||
      String(dateVal).trim() === ''
    ) {
      return null;
    }

    const cleanDateStr = String(dateVal).replace(/^['"]+|['"]+$/g, '').trim();

    // If timeVal is empty or null, but dateVal already has the complete datetime
    if (timeVal === null || timeVal === undefined || String(timeVal).trim() === '') {
      if (dateVal instanceof Date && !isNaN(dateVal.getTime())) {
        const y = dateVal.getUTCFullYear();
        return y >= 1970 && y <= 2100 ? dateVal.toISOString() : null;
      }
      const parsed = this.parseAnyDate(cleanDateStr);
      if (parsed) {
        return parsed.toISOString();
      }
    }

    let year = 0,
      month = 0,
      day = 0;

    if (dateVal instanceof Date) {
      if (isNaN(dateVal.getTime())) return null;
      year = dateVal.getUTCFullYear();
      month = dateVal.getUTCMonth();
      day = dateVal.getUTCDate();
    } else {
      if (/^\d{8}$/.test(cleanDateStr)) {
        year = parseInt(cleanDateStr.substring(0, 4), 10);
        month = parseInt(cleanDateStr.substring(4, 6), 10) - 1;
        day = parseInt(cleanDateStr.substring(6, 8), 10);
      } else {
        const d = this.parseAnyDate(cleanDateStr);
        if (d && !isNaN(d.getTime())) {
          year = d.getUTCFullYear();
          month = d.getUTCMonth();
          day = d.getUTCDate();
        } else {
          return null;
        }
      }
    }

    let hours = 0,
      minutes = 0,
      seconds = 0;

    if (
      timeVal !== null &&
      timeVal !== undefined &&
      String(timeVal).trim() !== ''
    ) {
      if (typeof timeVal === 'number' && timeVal >= 0 && timeVal < 1) {
        const totalSecs = Math.round(timeVal * 86400);
        hours = Math.floor(totalSecs / 3600) % 24;
        minutes = Math.floor((totalSecs % 3600) / 60);
        seconds = totalSecs % 60;
      } else {
        const timeStr = String(timeVal).replace(/^['"]+|['"]+$/g, '').trim();
        const colonMatch = timeStr.match(
          /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/,
        );
        if (colonMatch) {
          hours = parseInt(colonMatch[1], 10);
          minutes = parseInt(colonMatch[2], 10);
          seconds = colonMatch[3] ? parseInt(colonMatch[3], 10) : 0;
        } else {
          const numTime = Math.floor(Number(timeStr));
          if (!isNaN(numTime)) {
            hours = Math.floor(numTime / 10000);
            minutes = Math.floor((numTime % 10000) / 100);
            seconds = Math.floor(numTime % 100);
          }
        }
      }
    }

    if (year < 1970 || year > 2100) return null;

    const resultDate = new Date(
      Date.UTC(year, month, day, hours, minutes, seconds),
    );
    return isNaN(resultDate.getTime()) ? null : resultDate.toISOString();
  }

  convertToTimeFormat(value: number): string {
    const intPart = Math.floor(value); // 155323
    const decimalPart = value - intPart; // 0.99

    const hours = Math.floor(intPart / 10000); // 15
    const minutes = Math.floor((intPart % 10000) / 100); // 53
    const seconds = Math.floor(intPart % 100); // 23

    // Optionally round seconds using the decimal part
    const roundedSeconds = Math.round(seconds + decimalPart);

    // Handle overflow (e.g., 60 seconds)
    const finalSeconds = roundedSeconds % 60;
    const extraMinute = Math.floor(roundedSeconds / 60);

    const finalMinutes = (minutes + extraMinute) % 60;
    const extraHour = Math.floor((minutes + extraMinute) / 60);

    const finalHours = (hours + extraHour) % 24;

    // Format with leading zeros
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${pad(finalHours)}:${pad(finalMinutes)}:${pad(finalSeconds)}`;
  }

  convertToDateFormat(value: number | string | undefined): string {
    if (!value) {
      console.warn('Invalid date value:', value);
      return ''; // or return a fallback like 'Invalid Date'
    }

    const str = value.toString();
    if (str.length !== 8) {
      console.warn('Date string must be 8 characters:', str);
      return '';
    }

    const year = str.substring(0, 4);
    const month = str.substring(4, 6);
    const day = str.substring(6, 8);

    return `${year}-${month}-${day}`;
  }

  import() {
    // If any quality issues are still pending, proceed with them as 'keep' (or 'acknowledged' for gaps)
    if (
      this.qualityIssues.length > 0 &&
      this.qualityIssues.some((i) => i.userDecision === 'pending')
    ) {
      for (const issue of this.qualityIssues) {
        if (issue.userDecision === 'pending') {
          issue.userDecision =
            issue.primaryType === 'gap' || !!issue.gapIssue
              ? 'acknowledged'
              : 'keep';
        }
      }
      this.fileWiseUploadData = this.qualityService.generateReviewedDataset(
        this.rawPristineFileWiseData,
        this.qualityIssues
      );
      this.historyData = Object.values(this.fileWiseUploadData).flat();
      this.tableData = [...this.historyData];
      this.qualitySummary = this.qualityService.computeSummary(
        this.qualitySummary
          ? this.qualitySummary.totalRecordsAnalyzed
          : this.historyData.length,
        this.qualityIssues
      );
      this.isDataQualityVisible = false;
    }

    this.isFilesLoading = true;
    this.loadingMessage = 'Importing & Storing File...';
    this.loadingSubMessage = 'Saving survey records, computing depth cells and units...';
    if (!this.FileName) {
      this.toast.warning('Please Enter Folder name', 'Warning');
      this.isFilesLoading = false;
      return;
    }
    this.files_list = [];
    // Apply magnetic variation only to the processed dataset (not rawPristineFileWiseData)
    this.applyMagneticVariation(this.fileWiseUploadData);
    // Conversion logic before API call (applied to both processed and raw datasets)
    this.applyUnitConversions(this.fileWiseUploadData);
    this.applyUnitConversions(this.rawPristineFileWiseData);

    const fileNames =
      Object.keys(this.rawPristineFileWiseData).length > 0
        ? Object.keys(this.rawPristineFileWiseData)
        : Object.keys(this.fileWiseUploadData);

    // Apply wave unit conversions if wave data was detected
    const waveSnapshot: { [fileName: string]: PrfWaveRecord[] } = {};
    Object.keys(this.fileWiseWaveData).forEach((fname) => {
      const rows = this.fileWiseWaveData[fname] || [];
      waveSnapshot[fname] = rows.map((r) => {
        const copy: any = { ...r };
        const convertWaveField = (field: string, unitKey: string) => {
          const from = this.selectedUnitsFrom[unitKey];
          const to = this.selectedUnitsTo[unitKey];
          if (
            from !== undefined &&
            to !== undefined &&
            from !== to &&
            copy[field] !== null &&
            copy[field] !== undefined &&
            copy[field] !== ''
          ) {
            copy[field] = this.convertValues(Number(copy[field]), from, to);
          }
        };
        ['hm0', 'h3', 'h10', 'hmax', 'hmean', 'water_depth'].forEach((f) =>
          convertWaveField(f, 'waveHeight'),
        );
        ['tp', 'tm01', 'tm02', 'tz'].forEach((f) =>
          convertWaveField(f, 'wavePeriod'),
        );
        ['peak_direction', 'mean_direction', 'directional_spread'].forEach((f) =>
          convertWaveField(f, 'waveDirection'),
        );
        return copy;
      });
    });

    const mergedMetadata: { [fname: string]: any } = { ...this.prfMetadataByFile };
    Object.keys(this.argMetadataByFile).forEach((fname) => {
      if (!mergedMetadata[fname]) {
        mergedMetadata[fname] = this.argMetadataByFile[fname].metadata;
      }
    });

    const file = {
      folder_name: this.FileName,
      file_name: fileNames,
      data: this.fileWiseUploadData,
      raw_data: this.rawPristineFileWiseData,
      orientation: this.adcpOrientation,
      depth: this.adcpDepth,
      blank_space: this.adcpBlankSpace,
      bin_interval: this.adcpBinInterval,
      metadata: mergedMetadata,
      unitsFrom: this.selectedUnitsFrom,
      unitsTo: this.selectedUnitsTo,
    };

    this.http.post(`${this.baseUrl}createFile`, file).subscribe(
      (response: any) => {
        this.fileDataCache.clear();
        const createdFiles: { file_name: string; file_id: number }[] =
          Array.isArray(response?.files) ? response.files : [];
        const wavePayload = createdFiles
          .filter((cf) => (waveSnapshot[cf.file_name] || []).length > 0)
          .map((cf) => ({
            file_id: cf.file_id,
            wave_data: waveSnapshot[cf.file_name],
          }));

        const finalizeImport = () => {
          this.toast.success(response.message, 'Success');
          this.historyData = [];
          this.FileName = '';
          this.adcpOrientation = 'downward';
    this.magneticVariation = 0;
          this.adcpDepth = null;
          this.adcpBlankSpace = null;
          this.adcpBinInterval = null;
          this.hasWaveData = false;
          this.fileWiseWaveData = {};
          this.prfMetadataByFile = {};
    this.argMetadataByFile = {};
          this.uploadViewMode = 'current';
          this.uploaded_files = [];
          this.fileWiseUploadData = {};
          this.rawPristineFileWiseData = {};
          this.qualityIssues = [];
          this.qualitySummary = null;
          this.isDataQualityVisible = false;

          setTimeout(() => {
            this.http.get(`${this.baseUrl}files`).subscribe((resFiles: any) => {
              this.files_list = resFiles['data'];
              this.expandedFolders = this.files_list.map(() => false);
              setTimeout(() => {
                this.isFilesLoading = false;
                this.is_show_import = false;
              }, 200);
            });
          }, 900);
        };

        if (wavePayload.length > 0) {
          this.loadingMessage = 'Saving Wave Spectra & Parameters...';
          this.loadingSubMessage = `Storing ${wavePayload.reduce((a, b) => a + b.wave_data.length, 0)} wave bursts...`;
          this.http
            .post(`${this.baseUrl}save_wave_data`, { files: wavePayload })
            .subscribe({
              next: () => finalizeImport(),
              error: (err) => {
                console.error('Wave save warning:', err);
                this.toast.warning(
                  'Current data saved, but wave data failed to save.',
                  'Wave Save Warning',
                );
                finalizeImport();
              },
            });
        } else {
          finalizeImport();
        }
      },
      (error) => {
        this.isFilesLoading = false;
      },
    );
  }

  runDataQualityAnalysis(): void {
    if (
      !this.fileWiseUploadData ||
      Object.keys(this.fileWiseUploadData).length === 0
    ) {
      return;
    }
    const result = this.qualityService.analyzeDataset(this.fileWiseUploadData);
    this.qualityIssues = result.issues;
    this.qualitySummary = result.summary;

    if (this.qualityIssues.length > 0) {
      this.isDataQualityVisible = true;
      this.toast.warning(
        `Data Quality Analysis: Flagged ${this.qualityIssues.length} suspicious or abnormal records.`,
        'Quality Review Required',
        { timeOut: 4000 }
      );
    } else {
      this.toast.success(
        `✅ All ${this.qualitySummary.totalRecordsAnalyzed} records verified with zero quality anomalies.`,
        'Quality Verified'
      );
    }
  }

  onQualityReviewContinue(event: {
    reviewedData: { [fileName: string]: any[] };
    summary: QualitySummary;
  }): void {
    this.fileWiseUploadData = event.reviewedData;
    this.historyData = Object.values(event.reviewedData).flat();
    this.tableData = [...this.historyData];
    this.qualitySummary = event.summary;
    this.isDataQualityVisible = false;

    if (this.selected_filelist) {
      this.onFileClick(this.selected_filelist.toString());
    }

    this.toast.success(
      `Reviewed dataset generated: ${event.summary.recordsToKeep} records retained, ${event.summary.recordsToRemove} removed.`,
      'Review Applied'
    );
  }

  onQualityReviewCancel(): void {
    this.isDataQualityVisible = false;
  }

  getUploadCellValue(row: any, column: any): any {
    if (!row || !column) return '';
    const key = column.key;
    const name = column.name;

    let val = undefined;
    if (key && key in row && row[key] !== undefined) {
      val = row[key];
    } else if (name && name in row && row[name] !== undefined) {
      val = row[name];
    } else {
      const lowerKey = (key || name || '').toString().toLowerCase().trim();
      for (const k of Object.keys(row)) {
        if (k.toLowerCase().trim() === lowerKey) {
          val = row[k];
          break;
        }
      }
    }

    if (val === undefined) {
      const lowerName = (name || '').toString().toLowerCase();
      if (lowerName === 'date' || lowerName === 'datetime') {
        val = row.datetime ?? row.date;
      } else if (lowerName === 'battery') {
        val = row.battery;
      } else if (lowerName === 'pressure') {
        val = row.pressure;
      } else if (lowerName === 'water level') {
        val = row.water_level ?? row.pressure;
      } else if (lowerName === 'pitch') {
        val = row.pitch;
      } else if (lowerName === 'roll') {
        val = row.roll;
      } else if (lowerName === 'heading') {
        val = row.heading;
      } else if (lowerName === 'temperature') {
        val = row.temperature;
      } else if (lowerName === 'station') {
        val = row.station_id;
      } else if (lowerName === 'lat') {
        val = row.lat;
      } else if (lowerName === 'lon') {
        val = row.lon;
      } else if (lowerName === 'speed') {
        val = row.speed;
      } else if (lowerName === 'direction') {
        val = row.direction;
      } else if (lowerName === 'depth') {
        val = row.depth;
      } else {
        const speedMatch = name?.match(/^Speed Bin(\d+)$/i);
        if (speedMatch) {
          val = row[`bin_${speedMatch[1]}_speed`];
        }
        const dirMatch = name?.match(/^Direction Bin(\d+)$/i);
        if (dirMatch) {
          val = row[`bin_${dirMatch[1]}_direction`];
        }
      }
    }

    if (val === null || val === undefined) return '';

    const colKeyLower = (column.key || column.name || '')
      .toString()
      .toLowerCase();
    if (colKeyLower === 'date' || colKeyLower === 'datetime') {
      const parsed = this.parseAnyDate(val);
      return parsed ? parsed : val;
    }

    if (colKeyLower === 'depth' && typeof val === 'number') {
      return val.toFixed(4);
    }

    return val;
  }
}
