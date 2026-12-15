import {
  Component,
  OnInit,
  OnDestroy,
  OnChanges,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { MultiSelectModule } from 'primeng/multiselect';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ToastrService } from 'ngx-toastr';
import { Toast } from 'ngx-toastr';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { InputSwitchModule } from 'primeng/inputswitch';
import { DropdownModule } from 'primeng/dropdown';
import { SelectModule } from 'primeng/select';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import * as FileSaver from 'file-saver';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { GlobalConfig } from '../global/app.global';
import { UnitSettings } from '../settings/unit.service';
import { formatDate } from '@angular/common';
import { BaseComponent } from '../base/base.component';
import { Input } from '@angular/core';
import { LoaderComponent } from '../widget/loader/loader.component';
import { ScientificExportService } from './scientific-export.service';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { OverallReportComponent } from './overall-report/overall-report.component';

export interface CustomReportTemplate {
  name: string;
  format: 'csv' | 'excel' | 'pdf' | 'netcdf' | 'matlab';
  fields: string[];
  includeSerial: boolean;
  reportTitle?: string;
}

interface Column {
  field: string;
  header: string;
  type: string;
  // customExportHeader?: string;
}

interface Files {
  id: number;
  files: string[];
  folder_name: string;
  timestamp: string;
}

interface ApiData {
  id: number;
  battery: string;
  date: string;
  depth: string;
  direction: string;
  file_id: number;
  file_name: string;
  high_water_level: number;
  lat: string;
  lon: string;
  pressure: string;
  speed: string;
  station_id: string;
  time: string;
  water_level_unit: string;
  current_speed_unit: string;
  current_direction_unit: string;
  battery_unit: string;
  depth_unit: string;
  coord_unit: string;
  water_level_unit_to: string;
  current_speed_unit_to: string;
  current_direction_unit_to: string;
  battery_unit_to: string;
  depth_unit_to: string;
  coord_unit_to: string;
  [key: string]: any;
}

interface SelectedData {
  id: string;
  pressure: string;
  dateTime: string;
  // time:string,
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
}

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
  blank_space?: string | number | null;
  bin_interval?: string | number | null;
  has_wave_data?: boolean;
  wave_burst_count?: number;
  wave_height_unit_to?: string;
  wave_period_unit_to?: string;
  wave_direction_unit_to?: string;
}

export interface HighWaterTime {
  rank: number;
  datetime: string;
  water_level: number;
  dateFormatted: string;
}

@Component({
  selector: 'app-reports',
  imports: [
    CommonModule,
    FormsModule,
    TableModule,
    ButtonModule,
    MultiSelectModule,
    ToggleSwitchModule,
    InputSwitchModule,
    DropdownModule,
    SelectModule,
    DialogModule,
    InputTextModule,
    LoaderComponent,
    OverallReportComponent,
  ],
  templateUrl: './reports.component.html',
  styleUrl: './reports.component.css',
  providers: [Toast],
})
export class ReportsComponent implements OnInit, OnChanges {
  @Input() timezone!: string;
  expandedFolders: boolean[] = [];
  opened_file!: string;
  openedFolder!: number;
  selectedFiles: any[] = []; // Array to track selected files
  isMulti: boolean = true;
  main_table: ApiData[] = [];
  files_list: Folders[] = [];
  selected_folder_name!: string;
  selected_data!: SelectedData;
  isLive: boolean = true;
  loading: boolean = false;
  isFilesLoading: boolean = false;
  totalRecords: number = 0;
  unitSettings: { key: string }[] = [];
  dateFormat!: string;

  before_data: any[] = [];
  after_data: any[] = [];
  current_hours_data: any[] = [];

  showToggleTable: boolean = false;
  toggleTableData: any[] = [];
  showWaveTable: boolean = false;
  waveDataRows: any[] = [];
  waveColumns: Column[] = [
    { field: 'datetime', header: 'Time Stamp', type: 'text' },
    { field: 'hm0', header: 'Hm0', type: 'text' },
    { field: 'h3', header: 'H1/3', type: 'text' },
    { field: 'h10', header: 'H1/10', type: 'text' },
    { field: 'hmax', header: 'Hmax', type: 'text' },
    { field: 'hmean', header: 'Hmean', type: 'text' },
    { field: 'tp', header: 'Tp', type: 'text' },
    { field: 'tm01', header: 'Tm01', type: 'text' },
    { field: 'tm02', header: 'Tm02', type: 'text' },
    { field: 'tz', header: 'Tz', type: 'text' },
    { field: 'peak_direction', header: 'Peak Dir', type: 'text' },
    { field: 'mean_direction', header: 'Mean Dir', type: 'text' },
    { field: 'directional_spread', header: 'Spread', type: 'text' },
    { field: 'mean_pressure', header: 'Mean Pressure (dbar)', type: 'text' },
    { field: 'water_depth', header: 'Water Depth', type: 'text' },
    { field: 'sample_count', header: 'Samples', type: 'text' },
    { field: 'status_label', header: 'Status', type: 'text' },
  ];

  last_row: ApiData | null = null;

  cols!: Column[];
  selectedColumns!: Column[];
  globalFilterFields!: string[];
  searchQuery: string = '';
  exportSelectedOption: any = null;
  customReportMode: 'single' | 'overall' = 'single';
  @ViewChild(OverallReportComponent) overallReportComp?: OverallReportComponent;


  private baseUrl: string;
  private convertValues;

  units: UnitSettings = {
    waterLevel: '',
    currentSpeed: '',
    currentDirection: '',
    battery: '',
    depth: '',
    latandlong: '',
    datetime: '',
  };

  summaryColumns!: Column[];
  tableMinWidth: string = '50rem';

  constructor(
    private http: HttpClient,
    private toast: ToastrService,
    private base: BaseComponent,
    private scientificExport: ScientificExportService
  ) {
    this.baseUrl = new GlobalConfig().baseUrl;
    this.convertValues = new GlobalConfig().convertValue;
  }

  unitssTo!: UnitSettings;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['timezone']) {
      this.timezone = changes['timezone'].currentValue;
    }
  }

  ngOnInit(): void {
    this.files_list = [];
    this.isFilesLoading = true;
    this.http.get(`${this.baseUrl}files`).subscribe({
      next: (response: any) => {
        this.files_list = response['data'] || [];
        this.expandedFolders = this.files_list.map(() => false);
        this.fileID = this.base.fileId!;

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

        // If no matching file found, fallback to first folder with files
        if (folderIndex === -1) {
          folderIndex = this.files_list.findIndex(
            (folder) => folder.files && folder.files.length > 0
          );
          if (folderIndex !== -1) {
            selectedFolder = this.files_list[folderIndex];
            selectedFile = selectedFolder.files[0];
          }
        }
        this.nameOffile = selectedFolder?.files[0]?.file_name ?? '';

        // Expand the matched folder
        this.expandedFolders = this.files_list.map(
          (_, index) => index === folderIndex
        );

        // Set folder and file details if found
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

          // Fetch data for the file
          this.open_file(selectedFile.file_id);
        } else {
          this.isFilesLoading = false;
        }
      },
      error: (err) => {
        console.error('Error fetching files:', err);
        this.isFilesLoading = false;
      },
    });

    this.setupColumns();

    // check date format from settings
    const unitss: any =
      localStorage.getItem('unitSettings') ??
      '{"datetime": "01-Jan-2025 12:00:00"}';
    this.unitssTo = JSON.parse(unitss);

    if (this.unitssTo.datetime === '30-03-2025 12:00:00') {
      this.dateFormat = 'dd-MM-Y HH:mm:ss';
    } else if (this.unitssTo.datetime === '03-30-2025 12:00:00') {
      this.dateFormat = 'MM-dd-Y HH:mm:ss';
    } else {
      this.dateFormat = 'dd MMM yyyy HH:mm:ss';
    }
  }

  isValidColumnValue(value: any): boolean {
    if (value === null || value === undefined) return false;
    if (typeof value === 'number') {
      return !isNaN(value);
    }
    const str = String(value).trim();
    if (
      str === '' ||
      str.toLowerCase() === 'null' ||
      str.toLowerCase() === 'undefined' ||
      str.toLowerCase() === 'nan' ||
      str === '-' ||
      str === '-999' ||
      str === '-9999' ||
      str === '-9'
    ) {
      return false;
    }
    return true;
  }

  getAvailableBinsFromData(): number[] {
    const binSet = new Set<number>();
    if (!this.main_table || this.main_table.length === 0) return [];

    const sampleLimit = Math.min(this.main_table.length, 100);
    for (let i = 0; i < sampleLimit; i++) {
      const row = this.main_table[i];
      if (!row) continue;
      const rAny = row as any;
      const bVal =
        rAny['bin'] ??
        rAny['bin_number'] ??
        rAny['bin_no'] ??
        rAny['bin_id'] ??
        rAny['bin#'];
      if (bVal != null && bVal !== '') {
        const num = parseInt(bVal, 10);
        if (!isNaN(num) && num > 0) {
          binSet.add(num);
        }
      }
      Object.keys(row).forEach((k) => {
        const match = k.match(
          /^(?:bin_?(\d+)(?:_(?:speed|direction|spd|dir))?|(?:speed|direction|spd|dir)_?bin_?(\d+)|(?:speed|direction)#(\d+)|(?:speed|direction|spd|dir)_?(\d+))$/i
        );
        if (match) {
          const num = parseInt(match[1] || match[2] || match[3] || match[4], 10);
          if (!isNaN(num) && num > 0) {
            binSet.add(num);
          }
        }
      });
    }
    return Array.from(binSet).sort((a, b) => a - b);
  }

  formatHeaderLabel(key: string): string {
    if (key === 'lat' || key === 'lon') return key.toUpperCase();
    const label = key
      .replace(/[_\s]+/g, ' ')
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase());
    if (/^bin_\d+_std_b[123]$/i.test(key)) {
      return `${label} (${this.units.currentSpeed || 'm/s'})`;
    }
    if (/^bin_\d+_depth$/i.test(key)) {
      return `${label} (${this.units.depth || 'm'})`;
    }
    if (/^bin_\d+_[uvw]$/i.test(key) || /^[uvw]$/i.test(key)) {
      return `${label} (${this.units.currentSpeed || 'm/s'})`;
    }
    if (key === 'cell_begin' || key === 'cell_end') {
      return `${label} (${this.units.depth || 'm'})`;
    }
    if (key === 'press_stdev') {
      return 'Press Stdev (dbar)';
    }
    return label;
  }

  buildDynamicColumns(data: ApiData[]): Column[] {
    if (!data || data.length === 0) {
      return [
        { field: 'station_id', header: 'Station ID', type: 'text' },
        { field: 'date', header: 'Time Stamp', type: 'text' },
      ];
    }

    const internalKeys = new Set([
      'id',
      'file_id',
      'file_name',
      'fileName',
      'high_water_level',
      'tide_rank',
      'tide_type',
      'highlight',
      'isNewRow',
      'type',
      'time',
      'Time',
      'water_level_unit',
      'current_speed_unit',
      'current_direction_unit',
      'battery_unit',
      'depth_unit',
      'coord_unit',
      'water_level_unit_to',
      'current_speed_unit_to',
      'current_direction_unit_to',
      'battery_unit_to',
      'depth_unit_to',
      'coord_unit_to',
    ]);

    // Check if at least one row in the dataset has valid (non-null/empty) data for this key
    const hasColumnData = (key: string): boolean => {
      return data.some((row) => this.isValidColumnValue(row[key]));
    };

    const allKeys = new Set<string>();
    const fileAllKeys = new Set<string>();
    for (let i = 0; i < data.length; i++) {
      const row = data[i];
      if (row && typeof row === 'object') {
        Object.keys(row).forEach((k) => {
          if (
            !internalKeys.has(k) &&
            !k.startsWith('_') &&
            !k.endsWith('_unit') &&
            !k.endsWith('_unit_to')
          ) {
            fileAllKeys.add(k);
            if (this.isValidColumnValue(row[k])) {
              allKeys.add(k);
            }
          }
        });
      }
    }

    const cols: Column[] = [];
    const addedKeys = new Set<string>();

    // 1. Station ID — only show if file has station_id data
    if (allKeys.has('station_id') && hasColumnData('station_id')) {
      cols.push({ field: 'station_id', header: 'Station ID', type: 'text' });
      addedKeys.add('station_id');
    }

    // 2. Timestamp (date or datetime) — only show if file has timestamp data
    if (allKeys.has('date') && hasColumnData('date')) {
      cols.push({ field: 'date', header: 'Time Stamp', type: 'text' });
      addedKeys.add('date');
      addedKeys.add('datetime');
    } else if (allKeys.has('datetime') && hasColumnData('datetime')) {
      cols.push({ field: 'datetime', header: 'Time Stamp', type: 'text' });
      addedKeys.add('datetime');
    }

    // 3. Coordinates — only show if file has coordinates
    if (allKeys.has('lat') && hasColumnData('lat')) {
      cols.push({
        field: 'lat',
        header: `Lat (${this.units.latandlong || 'dd'})`,
        type: 'text',
      });
      addedKeys.add('lat');
    }
    if (allKeys.has('lon') && hasColumnData('lon')) {
      cols.push({
        field: 'lon',
        header: `Long (${this.units.latandlong || 'dd'})`,
        type: 'text',
      });
      addedKeys.add('lon');
    }

    // 4. Depth — only show if file has depth
    if (allKeys.has('depth') && hasColumnData('depth')) {
      cols.push({
        field: 'depth',
        header: `Depth (${this.units.depth || 'm'})`,
        type: 'text',
      });
      addedKeys.add('depth');
    }

    // 5. Water level (m) & Pressure (dbar)
    if (allKeys.has('water_level') && hasColumnData('water_level')) {
      cols.push({
        field: 'water_level',
        header: `Water Level (${this.units.waterLevel || 'm'})`,
        type: 'text',
      });
      addedKeys.add('water_level');
      if (allKeys.has('pressure') && hasColumnData('pressure')) {
        cols.push({
          field: 'pressure',
          header: 'Pressure (dbar)',
          type: 'text',
        });
        addedKeys.add('pressure');
      }
    } else if (allKeys.has('pressure') && hasColumnData('pressure')) {
      cols.push({
        field: 'pressure',
        header: `Water Level (${this.units.waterLevel || 'm'})`,
        type: 'text',
      });
      addedKeys.add('pressure');
    }

    // 6. Single Speed & Direction — only show if file has speed / direction
    if (allKeys.has('speed') && hasColumnData('speed')) {
      cols.push({
        field: 'speed',
        header: `Current Speed (${this.units.currentSpeed || 'm/s'})`,
        type: 'text',
      });
      addedKeys.add('speed');
    }
    if (allKeys.has('direction') && hasColumnData('direction')) {
      cols.push({
        field: 'direction',
        header: `Current Direction (${this.units.currentDirection || '°'})`,
        type: 'text',
      });
      addedKeys.add('direction');
    }

    // 7. All Bins (Bin 1 to Bin N) — show all bins of the file even if they have null values
    const binSet = new Set<number>();
    const binKeyMap = new Map<
      number,
      { speedKey?: string; dirKey?: string }
    >();

    // Also check row-based bin columns if any (e.g. bin, bin_number)
    const binSampleLimit = Math.min(data.length, 100);
    for (let i = 0; i < binSampleLimit; i++) {
      const row = data[i];
      if (!row) continue;
      const rAny = row as any;
      const bVal =
        rAny['bin'] ??
        rAny['bin_number'] ??
        rAny['bin_no'] ??
        rAny['bin_id'] ??
        rAny['bin#'];
      if (bVal != null && bVal !== '') {
        const num = parseInt(bVal, 10);
        if (!isNaN(num) && num > 0) {
          binSet.add(num);
        }
      }
    }

    fileAllKeys.forEach((k) => {
      const match = k.match(
        /^(?:bin_?(\d+)(?:_(?:speed|direction|spd|dir))?|(?:speed|direction|spd|dir)_?bin_?(\d+)|(?:speed|direction)#(\d+)|(?:speed|direction|spd|dir)_?(\d+))$/i
      );
      if (match) {
        const binNum = parseInt(match[1] || match[2] || match[3] || match[4], 10);
        if (!isNaN(binNum) && binNum > 0) {
          binSet.add(binNum);
          if (!binKeyMap.has(binNum)) {
            binKeyMap.set(binNum, {});
          }
          const entry = binKeyMap.get(binNum)!;
          if (
            k.toLowerCase().includes('speed') ||
            k.toLowerCase().includes('spd')
          ) {
            entry.speedKey = k;
          } else if (
            k.toLowerCase().includes('direction') ||
            k.toLowerCase().includes('dir')
          ) {
            entry.dirKey = k;
          }
        }
      }
    });

    const sortedBins = Array.from(binSet).sort((a, b) => a - b);
    sortedBins.forEach((b) => {
      const entry = binKeyMap.get(b);
      const speedField = entry?.speedKey || `bin_${b}_speed`;
      const dirField = entry?.dirKey || `bin_${b}_direction`;

      if (!addedKeys.has(speedField)) {
        cols.push({
          field: speedField,
          header: `Bin ${b} Speed (${this.units.currentSpeed || 'm/s'})`,
          type: 'text',
        });
        addedKeys.add(speedField);
      }
      if (!addedKeys.has(dirField)) {
        cols.push({
          field: dirField,
          header: `Bin ${b} Direction (${this.units.currentDirection || '°'
            })`,
          type: 'text',
        });
        addedKeys.add(dirField);
      }
    });

    // 8. Motion / Attitude Sensors — only show if file has heading, pitch, roll
    const motionFields = [
      { key: 'heading', label: 'Heading (°)' },
      { key: 'pitch', label: 'Pitch (°)' },
      { key: 'roll', label: 'Roll (°)' },
    ];
    motionFields.forEach(({ key, label }) => {
      if (allKeys.has(key) && hasColumnData(key) && !addedKeys.has(key)) {
        cols.push({ field: key, header: label, type: 'text' });
        addedKeys.add(key);
      }
    });

    // 9. Environmental / CTD Sensors — only show if file has them
    const envFields = [
      { key: 'temperature', label: 'Temperature (°C)' },
      { key: 'water_temp', label: 'Water Temp (°C)' },
      { key: 'air_temp', label: 'Air Temp (°C)' },
      { key: 'battery', label: `Battery (${this.units.battery || 'V'})` },
      { key: 'voltage', label: 'Voltage (V)' },
      { key: 'salinity', label: 'Salinity (PSU)' },
      { key: 'conductivity', label: 'Conductivity (mS/cm)' },
      { key: 'turbidity', label: 'Turbidity (NTU)' },
      { key: 'do', label: 'Dissolved Oxygen (mg/L)' },
      { key: 'ph', label: 'pH' },
    ];
    envFields.forEach(({ key, label }) => {
      if (allKeys.has(key) && hasColumnData(key) && !addedKeys.has(key)) {
        cols.push({ field: key, header: label, type: 'text' });
        addedKeys.add(key);
      }
    });

    // 10. Meteorological / AWS Sensors — only show if file has them
    const metFields = [
      { key: 'wind_speed', label: 'Wind Speed (m/s)' },
      { key: 'wind_direction', label: 'Wind Direction (°)' },
      { key: 'gust_speed', label: 'Gust Speed (m/s)' },
      { key: 'air_pressure', label: 'Air Pressure (hPa)' },
      { key: 'humidity', label: 'Humidity (%)' },
      { key: 'relative_humidity', label: 'Rel Humidity (%)' },
      { key: 'solar_radiation', label: 'Solar Rad (W/m²)' },
      { key: 'rain', label: 'Rain (mm)' },
      { key: 'rainfall', label: 'Rainfall (mm)' },
    ];
    metFields.forEach(({ key, label }) => {
      if (allKeys.has(key) && hasColumnData(key) && !addedKeys.has(key)) {
        cols.push({ field: key, header: label, type: 'text' });
        addedKeys.add(key);
      }
    });

    // 11. Analog Channels — only show if file has them
    const analogKeys = Array.from(allKeys)
      .filter(
        (k) =>
          !addedKeys.has(k) &&
          (k.toLowerCase().includes('analog') ||
            k.toLowerCase().includes('analogue')) &&
          hasColumnData(k)
      )
      .sort();
    analogKeys.forEach((k) => {
      cols.push({ field: k, header: this.formatHeaderLabel(k), type: 'text' });
      addedKeys.add(k);
    });

    // 12. Remaining unhandled keys — only show if file has them (exclude duplicate aliases)
    const redundantAliases = new Set<string>();
    if (addedKeys.has('speed')) redundantAliases.add('current_speed');
    if (addedKeys.has('direction')) redundantAliases.add('current_direction');
    if (allKeys.has('w')) redundantAliases.add('vertical_velocity');

    const remainingKeys = Array.from(allKeys)
      .filter((k) => !addedKeys.has(k) && !redundantAliases.has(k) && hasColumnData(k))
      .sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
      );
    remainingKeys.forEach((k) => {
      cols.push({ field: k, header: this.formatHeaderLabel(k), type: 'text' });
      addedKeys.add(k);
    });

    return cols;
  }

  setupSummaryColumns(): void {
    this.summaryColumns = [
      { field: 'timestamp', header: 'Time Stamp', type: 'text' },
      { field: 'name', header: 'Sequence', type: 'text' },
    ];

    const hasWaterLevelCol = this.main_table.some((r) =>
      this.isValidColumnValue(r['water_level'])
    );
    const hasPressure = this.main_table.some((r) =>
      this.isValidColumnValue(r.pressure)
    );
    if (hasWaterLevelCol || hasPressure) {
      this.summaryColumns.push({
        field: 'pressure',
        header: `Water Level (${this.units.waterLevel || 'm'})`,
        type: 'text',
      });
    }

    if (this.selectedHighWaterLevel?.value !== '0') {
      const hasSpeed = this.main_table.some((r) =>
        this.isValidColumnValue(r.speed)
      );
      const hasDirection = this.main_table.some((r) =>
        this.isValidColumnValue(r.direction)
      );

      if (hasSpeed) {
        this.summaryColumns.push({
          field: 'speed',
          header: `Speed (${this.units.currentSpeed || 'm/s'})`,
          type: 'text',
        });
      }
      if (hasDirection) {
        this.summaryColumns.push({
          field: 'direction',
          header: `Direction (${this.units.currentDirection || '°'})`,
          type: 'text',
        });
      }

      const sortedBins = this.getAvailableBinsFromData();
      sortedBins.forEach((b) => {
        this.summaryColumns.push({
          field: `bin_${b}_speed`,
          header: `Bin ${b} Speed (${this.units.currentSpeed || 'm/s'})`,
          type: 'text',
        });
        this.summaryColumns.push({
          field: `bin_${b}_direction`,
          header: `Bin ${b} Dir (${this.units.currentDirection || '°'})`,
          type: 'text',
        });
      });
    }

    this.tableMinWidth = Math.max(50, this.summaryColumns.length * 8.5) + 'rem';
  }

  setupColumns(preserveSelection: boolean = false) {
    if (!this.showToggleTable) {
      this.cols = this.buildDynamicColumns(this.main_table);
      if (
        preserveSelection &&
        this.selectedColumns &&
        this.selectedColumns.length > 0
      ) {
        const availableFields = new Set(this.cols.map((c) => c.field));
        const retained = this.selectedColumns.filter((c) =>
          availableFields.has(c.field)
        );
        this.selectedColumns = retained.length > 0 ? retained : [...this.cols];
      } else {
        this.selectedColumns = [...this.cols];
      }
      this.tableMinWidth = Math.max(50, this.cols.length * 8.5) + 'rem';
    } else {
      this.setupSummaryColumns();
    }
    this.globalFilterFields = (
      !this.showToggleTable ? this.cols : this.summaryColumns
    ).map((col) => col.field);
  }

  onColumnsSelectAllChange(event: any): void {
    if (event?.checked) {
      this.selectedColumns = [...this.cols];
    } else {
      this.selectedColumns = [];
    }
  }

  selectedData: { name: string; value: string } = {
    name: 'Raw Data',
    value: 'raw',
  };
  dataTypeOptions = [
    { name: 'Raw Data', value: 'raw' },
    { name: 'Processed Data', value: 'processed' },
  ];
  selectedHighWaterLevel: { name: string; value: string } = {
    name: '1st High Water Level',
    value: '1',
  };
  highWaterLevelOptions = [
    { name: '1st High Water Level', value: '1' },
    { name: '2nd High Water Level', value: '2' },
    { name: '3rd High Water Level', value: '3' },
    { name: 'High & Low Water Level', value: '0' },
  ];

  exportOptions = [
    { label: 'Export to CSV', value: 'csv' },
    { label: 'Export to Excel', value: 'excel' },
    { label: 'Export to PDF', value: 'pdf' },
    { label: 'Export to NetCDF (.nc)', value: 'netcdf' },
    { label: 'Export to MATLAB (.mat)', value: 'matlab' },
    { label: 'Custom Report...', value: 'custom' },
  ];

  // Custom Report Template State
  showCustomReportDialog: boolean = false;
  customReportFormat: 'csv' | 'excel' | 'pdf' | 'netcdf' | 'matlab' = 'csv';
  customReportFileName: string = '';
  customReportTitle: string = '';
  customReportIncludeSerial: boolean = true;
  customReportSelectedFields: string[] = [];
  customReportFieldSearch: string = '';
  customReportTemplates: CustomReportTemplate[] = [];
  selectedTemplateName: string | null = null;
  newTemplateName: string = '';
  readonly CUSTOM_TEMPLATE_STORAGE_KEY = 'terra_neo_custom_report_templates';
  customReportFormats: { label: string; value: 'csv' | 'excel' | 'pdf' | 'netcdf' | 'matlab'; icon: string; ext: string }[] = [
    { label: 'CSV', value: 'csv', icon: 'pi pi-file', ext: '.csv' },
    { label: 'Excel', value: 'excel', icon: 'pi pi-file-excel', ext: '.xlsx' },
    { label: 'PDF', value: 'pdf', icon: 'pi pi-file-pdf', ext: '.pdf' },
    { label: 'NetCDF', value: 'netcdf', icon: 'pi pi-database', ext: '.nc' },
    { label: 'MATLAB', value: 'matlab', icon: 'pi pi-code', ext: '.mat' },
  ];
  nameOffile!: string;

  fileID!: number;

  // Decimal conversion
  formatValue(value: any): string {
    if (
      value === null ||
      value === undefined ||
      value === '' ||
      value === 'NaN'
    ) {
      return '';
    }
    const num = parseFloat(value);
    if (isNaN(num)) return String(value);
    return Number.isInteger(num) ? num.toString() : num.toFixed(3);
  }

  onSearch(query: string, dt: any): void {
    this.searchQuery = query;
    // Remove the global filter since we're using custom filtering
    dt.filterGlobal(query, 'contains');
  }

  highlightSearchText(value: any): string {
    if (value === null || value === undefined || value === '') {
      return '-';
    }

    if (typeof value === 'number' && isNaN(value)) {
      return this.showToggleTable ? 'NaN' : '-';
    }

    const stringValue = String(value);
    if (!this.searchQuery) return stringValue;

    const escapedSearchQuery = this.searchQuery.replace(
      /[-\/\\^$*+?.()|[\]{}]/g,
      '\\$&'
    );
    const regex = new RegExp(`(${escapedSearchQuery})`, 'gi');
    return stringValue.replace(regex, '<span class="highlight">$1</span>');
  }

  rowMatchesSearch(rowData: any, columns: any[]): boolean {
    if (!this.searchQuery) return false;

    const search = this.searchQuery.toLowerCase().trim();

    if (rowData.name && rowData.name.toLowerCase().includes(search)) {
      return true;
    }

    return columns.some((col) => {
      const value = rowData[col.field];
      if (value === null || value === undefined) return false;

      const stringValue = String(value).toLowerCase().trim();
      return stringValue.includes(search);
    });
  }

  toggleFolder(index: number, folder_id: number) {
    this.openedFolder = folder_id;
    this.expandedFolders[index] = !this.expandedFolders[index];
  }
  getSelectedFileMeta(): fileData | undefined {
    const selectedId = this.selectedFiles?.[0]?.file_id;
    if (selectedId && Array.isArray(this.files_list)) {
      for (const folder of this.files_list) {
        const match = folder.files?.find((f: any) => f.file_id === selectedId);
        if (match) return match;
      }
    }
    return undefined;
  }

  getSelectedFileOrientation(): string {
    return this.getSelectedFileMeta()?.orientation || 'downward';
  }

  toggleWaveTable(): void {
    this.showWaveTable = !this.showWaveTable;
    if (this.showWaveTable) {
      this.showToggleTable = false;
      this.tableMinWidth =
        Math.max(50, this.waveColumns.length * 6.5) + 'rem';
      this.globalFilterFields = this.waveColumns.map((c) => c.field);
    } else {
      this.tableMinWidth =
        Math.max(50, (this.cols?.length || 6) * 8.5) + 'rem';
      this.globalFilterFields = (this.cols || []).map((c) => c.field);
    }
  }

  toggleFileSelection(
    fileName: string,
    event: MouseEvent,
    file_id: number,
    folder_name: string
  ) {
    // this.dir = false;
    this.base.fileId = file_id;
    this.selected_folder_name = folder_name;
    this.nameOffile = fileName;
    this.isLive = true;
    // const isCtrlPressed = event.ctrlKey || event.metaKey; // Detect if Ctrl (Windows/Linux) or Cmd (Mac) is pressed

    // if (isCtrlPressed) {
    //   this.isMulti = true;
    //   // If Ctrl/Cmd is pressed, toggle file selection
    //   const index = this.selectedFiles.indexOf(fileName);
    //   if (index === -1) {
    //     this.selectedFiles.push({
    //       file_name: fileName,
    //       file_id:file_id
    //     });  // Add file to selection
    //     console.log(this.selectedFiles)
    //     this.open_file(fileName, file_id)
    //   } else {
    //     this.selectedFiles.splice(index, 1);  // Remove file from selection
    //   }
    // } else {
    this.isMulti = false;
    // If Ctrl/Cmd is not pressed, select this file and deselect all others
    this.selectedFiles = [
      {
        file_name: fileName,
        file_id: file_id,
      },
    ]; // Only keep the clicked file selected
    this.open_file(file_id);
    // }
  }

  getFileImage(fileName: string): string {
    const extension = fileName.split('.').pop()?.toLowerCase();

    switch (extension) {
      case 'csv':
        return '../../assets/csv.png'; // Path to CSV image
      case 'xlsx':
        return '../../assets/xl.png'; // Path to Excel image
      default:
        return 'assets/file.png'; // Default file image
    }
  }
  private fileDataCache = new Map<string, { rows: any[]; lastRow: any }>();

  open_file(file_id: number) {
    const data = {
      folder_id: file_id,
    };

    // Reset UI/state before fetching
    this.loading = true;
    this.main_table = [];
    this.totalRecords = 0;
    this.last_row = null;
    this.before_data = [];
    this.after_data = [];
    this.current_hours_data = [];
    this.toggleTableData = [];
    this.showToggleTable = false;
    this.showWaveTable = false;
    this.waveDataRows = [];

    const selectedMeta = this.getSelectedFileMeta();
    if (selectedMeta?.has_wave_data) {
      this.http.get(`${this.baseUrl}get_wave_data/${file_id}`).subscribe({
        next: (waveRes: any) => {
          const rows = Array.isArray(waveRes?.data) ? waveRes.data : [];
          const hU = waveRes?.meta?.wave_height_unit_to || 'm';
          const pU = waveRes?.meta?.wave_period_unit_to || 's';
          const dU = waveRes?.meta?.wave_direction_unit_to || '°';
          this.waveColumns = [
            { field: 'datetime', header: 'Time Stamp', type: 'text' },
            { field: 'hm0', header: `Hm0 (${hU})`, type: 'text' },
            { field: 'h3', header: `H1/3 (${hU})`, type: 'text' },
            { field: 'h10', header: `H1/10 (${hU})`, type: 'text' },
            { field: 'hmax', header: `Hmax (${hU})`, type: 'text' },
            { field: 'hmean', header: `Hmean (${hU})`, type: 'text' },
            { field: 'tp', header: `Tp (${pU})`, type: 'text' },
            { field: 'tm01', header: `Tm01 (${pU})`, type: 'text' },
            { field: 'tm02', header: `Tm02 (${pU})`, type: 'text' },
            { field: 'tz', header: `Tz (${pU})`, type: 'text' },
            { field: 'peak_direction', header: `Peak Dir (${dU})`, type: 'text' },
            { field: 'mean_direction', header: `Mean Dir (${dU})`, type: 'text' },
            { field: 'directional_spread', header: `Spread (${dU})`, type: 'text' },
            { field: 'mean_pressure', header: 'Mean Pressure (dbar)', type: 'text' },
            { field: 'water_depth', header: `Water Depth (${hU})`, type: 'text' },
            { field: 'sample_count', header: 'Samples', type: 'text' },
            { field: 'status_label', header: 'Status', type: 'text' },
          ];
          this.waveDataRows = rows.map((w: any) => {
            let dt = w.datetime || '';
            try {
              if (dt) {
                dt = formatDate(new Date(dt), this.dateFormat, 'en-US', this.timezone);
              }
            } catch { }
            return {
              ...w,
              datetime: dt,
              status_label: w.is_valid !== false ? 'Valid' : 'Dry/Incomplete',
            };
          });
        },
        error: () => {
          this.waveDataRows = [];
        },
      });
    }
    this.selectedHighWaterLevel = {
      name: '1st High Water Level',
      value: '1',
    };
    this.searchQuery = '';
    this.exportSelectedOption = null;

    // Reset units and refresh columns to avoid stale headers
    this.units = {
      waterLevel: '',
      currentSpeed: '',
      currentDirection: '',
      battery: '',
      depth: '',
      latandlong: '',
      datetime: '',
    };
    this.setupColumns();

    const dataMode = this.selectedData?.value || 'raw';
    const cacheKey = `${file_id}_${dataMode}`;
    const cached = this.fileDataCache.get(cacheKey);
    if (cached) {
      this.last_row = cached.lastRow;
      this.main_table = cached.rows;
      this.totalRecords = this.main_table.length;
      this.checkForConversion();
      const { high, low } = this.getTop6HighAndLowWaterTimes();
      this.loading = false;
      this.isFilesLoading = false;
      return;
    }

    this.http
      .get(
        `${this.baseUrl}${this.selectedData.value === 'processed'
          ? 'get_processed_data'
          : 'fetch_data_by_file'
        }/${file_id}`
      )
      .subscribe({
        next: (response: any) => {
          this.last_row =
            response.length > 0 ? response[response.length - 1] : null;
          const sample = response[0] || {};
          const numericKeys: string[] = [];
          Object.keys(sample).forEach((k) => {
            if (
              /^(?:bin_?(\d+)(?:_(?:speed|direction|spd|dir))?|(?:speed|direction|spd|dir)_?bin_?(\d+)|(?:speed|direction)#(\d+)|(?:speed|direction|spd|dir)_?(\d+))$/i.test(
                k
              ) ||
              /^(?:pressure|water_level|depth|speed|direction|heading|pitch|roll|temperature|water_temp|air_temp|battery|voltage|salinity|conductivity|wind_speed|wind_direction|air_pressure|humidity|rainfall|rain|solar_radiation)$/i.test(
                k
              ) ||
              k.toLowerCase().startsWith('analog')
            ) {
              numericKeys.push(k);
            }
          });

          const formattedRows: any[] = new Array(response.length);
          const numKeyLen = numericKeys.length;
          for (let index = 0; index < response.length; index++) {
            const row = { ...response[index] };

            const rawDate = row.date || row.datetime;
            if (rawDate) {
              const date = new Date(rawDate);
              if (!isNaN(date.getTime())) {
                const formatted = formatDate(
                  date,
                  this.dateFormat,
                  'en-US',
                  this.timezone
                );
                row.date = formatted;
                if (row.datetime) row.datetime = formatted;
              }
            }

            for (let kIdx = 0; kIdx < numKeyLen; kIdx++) {
              const key = numericKeys[kIdx];
              const val = row[key];
              if (val != null && val !== '') {
                row[key] = this.formatValue(val);
              }
            }

            formattedRows[index] = row;
          }

          this.main_table = formattedRows;
          this.totalRecords = this.main_table.length;
          this.checkForConversion();

          // Annotate rows with top 6 high/low tide information
          const { high, low } = this.getTop6HighAndLowWaterTimes();
          const tideMap = new Map<
            string,
            { rank: number; type: 'high' | 'low' }
          >();
          high.forEach((h) =>
            tideMap.set(h.datetime, { rank: h.rank, type: 'high' })
          );
          low.forEach((l) =>
            tideMap.set(l.datetime, { rank: l.rank, type: 'low' })
          );

          this.main_table = this.main_table.map((r) => {
            const ann = tideMap.get(r.date);
            if (ann) {
              return { ...r, tide_rank: ann.rank, tide_type: ann.type };
            }
            return r;
          });

          this.fileDataCache.set(cacheKey, {
            rows: this.main_table,
            lastRow: this.last_row,
          });
          this.loading = false;
          this.isFilesLoading = false;
        },
        error: (err) => {
          console.error('Failed to load report data', err);
          this.toast.error('Failed to load data');
          this.loading = false;
          this.isFilesLoading = false;
        },
      });
  }

  checkForConversion() {
    if (!this.main_table || this.main_table.length === 0) {
      this.setupColumns();
      return;
    }

    this.units.battery =
      this.main_table[0].battery_unit_to || this.units.battery;
    this.units.currentDirection =
      this.main_table[0].current_direction_unit_to ||
      this.units.currentDirection;
    this.units.currentSpeed =
      this.main_table[0].current_speed_unit_to || this.units.currentSpeed;
    this.units.depth = this.main_table[0].depth_unit_to || this.units.depth;
    this.units.waterLevel =
      this.main_table[0].water_level_unit_to || this.units.waterLevel;
    this.units.latandlong =
      this.main_table[0].coord_unit_to || this.units.latandlong;

    this.setupColumns();

    const sourceUnits: { [key: string]: string } = {
      waterLevel: this.main_table[0].water_level_unit,
      currentSpeed: this.main_table[0].current_speed_unit,
      currentDirection: this.main_table[0].current_direction_unit,
      battery: this.main_table[0].battery_unit,
      depth: this.main_table[0].depth_unit,
      latandlong: this.main_table[0].coord_unit,
    };

    const sample = this.main_table[0] || {};
    const binSpeedKeys: string[] = [];
    const binDirKeys: string[] = [];
    Object.keys(sample).forEach((k) => {
      if (
        /^(?:bin_?\d+_speed|speed_?bin_?\d+|speed#\d+|speed_\d+)$/i.test(k)
      ) {
        binSpeedKeys.push(k);
      }
      if (
        /^(?:bin_?\d+_direction|direction_?bin_?\d+|direction#\d+|direction_\d+)$/i.test(k)
      ) {
        binDirKeys.push(k);
      }
    });

    const unitsMatch = Object.keys(this.units).every((key) => {
      if (key === 'datetime') {
        return true;
      }
      return this.units[key] === sourceUnits[key];
    });

    if (!unitsMatch) {
      this.main_table = this.main_table.map((item, index) => {
        const newItem = { ...item } as ApiData;

        // if waterLevel unit mismatches → convert water_level (if separate) or pressure
        if (
          sourceUnits['waterLevel'] &&
          this.units['waterLevel'] &&
          sourceUnits['waterLevel'] !== this.units['waterLevel']
        ) {
          const hasSeparateWl =
            newItem['water_level'] !== null &&
            newItem['water_level'] !== undefined &&
            newItem['water_level'] !== '';
          const wlTargetKey = hasSeparateWl ? 'water_level' : 'pressure';
          if (
            newItem[wlTargetKey] !== null &&
            newItem[wlTargetKey] !== undefined &&
            newItem[wlTargetKey] !== ''
          ) {
            const converted = this.convertValues(
              +newItem[wlTargetKey],
              sourceUnits['waterLevel'],
              this.units['waterLevel']
            );
            newItem[wlTargetKey] = this.formatValue(converted);
            this.main_table[index][wlTargetKey] = newItem[wlTargetKey];
          }
        }

        // if currentSpeed unit mismatches → convert speed + all bin speeds
        if (
          sourceUnits['currentSpeed'] &&
          this.units['currentSpeed'] &&
          sourceUnits['currentSpeed'] !== this.units['currentSpeed']
        ) {
          if (
            newItem.speed !== null &&
            newItem.speed !== undefined &&
            newItem.speed !== ''
          ) {
            const converted = this.convertValues(
              +newItem.speed,
              sourceUnits['currentSpeed'],
              this.units['currentSpeed']
            );
            newItem.speed = this.formatValue(converted);
            this.main_table[index].speed = newItem.speed;
          }
          binSpeedKeys.forEach((key) => {
            if (
              newItem[key] != null &&
              newItem[key] !== '' &&
              !isNaN(+newItem[key])
            ) {
              const converted = this.convertValues(
                +newItem[key],
                sourceUnits['currentSpeed'],
                this.units['currentSpeed']
              );
              newItem[key] = this.formatValue(converted);
              this.main_table[index][key] = newItem[key];
            }
          });
        }

        // if currentDirection unit mismatches → convert direction + all bin directions
        if (
          sourceUnits['currentDirection'] &&
          this.units['currentDirection'] &&
          sourceUnits['currentDirection'] !== this.units['currentDirection']
        ) {
          if (
            newItem.direction !== null &&
            newItem.direction !== undefined &&
            newItem.direction !== ''
          ) {
            const converted = this.convertValues(
              +newItem.direction,
              sourceUnits['currentDirection'],
              this.units['currentDirection']
            );
            newItem.direction = this.formatValue(converted);
            this.main_table[index].direction = newItem.direction;
          }
          binDirKeys.forEach((key) => {
            if (
              newItem[key] != null &&
              newItem[key] !== '' &&
              !isNaN(+newItem[key])
            ) {
              const converted = this.convertValues(
                +newItem[key],
                sourceUnits['currentDirection'],
                this.units['currentDirection']
              );
              newItem[key] = this.formatValue(converted);
              this.main_table[index][key] = newItem[key];
            }
          });
        }

        // depth
        if (
          sourceUnits['depth'] &&
          this.units['depth'] &&
          sourceUnits['depth'] !== this.units['depth']
        ) {
          if (
            newItem.depth !== null &&
            newItem.depth !== undefined &&
            newItem.depth !== ''
          ) {
            const converted = this.convertValues(
              +newItem.depth,
              sourceUnits['depth'],
              this.units['depth']
            );
            newItem.depth = this.formatValue(converted);
            this.main_table[index].depth = newItem.depth;
          }
        }

        // lat conversion
        if (
          sourceUnits['latandlong'] &&
          this.units['latandlong'] &&
          sourceUnits['latandlong'] !== this.units['latandlong']
        ) {
          if (newItem.lat !== null && newItem.lat !== undefined && newItem.lat !== '') {
            let lat: number | string;
            if (
              this.units['latandlong'] === 'dd' &&
              typeof newItem.lat === 'string' &&
              newItem.lat.includes(',')
            ) {
              const latDms = newItem.lat.split(',').map(Number);
              lat = `${latDms[0]}°${latDms[1]}'${latDms[2]}''`;
            } else {
              lat = +newItem.lat;
            }

            const converted = this.convertValues(
              lat,
              sourceUnits['latandlong'],
              this.units['latandlong']
            );
            newItem.lat = converted.toString();
            this.main_table[index].lat = converted.toString();
          }
        }

        // long conversion
        if (
          sourceUnits['latandlong'] &&
          this.units['latandlong'] &&
          sourceUnits['latandlong'] !== this.units['latandlong']
        ) {
          if (newItem.lon !== null && newItem.lon !== undefined && newItem.lon !== '') {
            let lon: number | string;
            if (
              this.units['latandlong'] === 'dd' &&
              typeof newItem.lon === 'string' &&
              newItem.lon.includes(',')
            ) {
              const lonDms = newItem.lon.split(',').map(Number);
              lon = `${lonDms[0]}°${lonDms[1]}'${lonDms[2]}''`;
            } else {
              lon = +newItem.lon;
            }
            const converted = this.convertValues(
              lon,
              sourceUnits['latandlong'],
              this.units['latandlong']
            );
            newItem.lon = converted.toString();
            this.main_table[index].lon = converted.toString();
          }
        }

        return newItem;
      });
    } else {
      this.main_table = this.main_table.map((item, index) => {
        const newItem = { ...item } as ApiData;

        // lat conversion
        if (sourceUnits['latandlong'] === this.units['latandlong']) {
          if (newItem.lat !== null && newItem.lat !== undefined && newItem.lat !== '') {
            if (sourceUnits['latandlong'] === 'dms') {
              if (
                typeof newItem.lat === 'string' &&
                newItem.lat.includes(',')
              ) {
                const latDms = newItem.lat.split(',').map(Number);
                const lonDms = newItem.lon
                  ? newItem.lon.split(',').map(Number)
                  : [0, 0, 0];

                newItem.lat = `${latDms[0]}°${latDms[1]}'${latDms[2]}''`;
                newItem.lon = `${lonDms[0]}°${lonDms[1]}'${lonDms[2]}''`;
              }
            }
          }
        }

        return newItem;
      });
    }

    this.setupColumns(true);
  }

  getFileClass(fileName: string, file_id: number): string {
    // Check if file is selected based on both file_name and file_id
    const isSelected = this.selectedFiles.some(
      (file) => file.file_name === fileName && file.file_id === file_id
    );
    return isSelected ? 'file-item_active' : 'file-item';
    // }
  }

  get_value_for_widget(index: number, param: string, period: string): number {
    const bfMatches =
      period === 'after'
        ? this.filterByHour(this.after_data[index])
        : this.filterByHour(this.before_data[index]);
    return this.getAverageSpeed(bfMatches, param);
  }
  getAverageSpeed(dataArray: any[], key: string): number {
    if (!dataArray || !dataArray.length) return NaN;

    const speeds = dataArray
      .map((item) => parseFloat(item[key]))
      .filter((val) => !isNaN(val));

    if (!speeds.length) return NaN;
    const total = speeds.reduce((acc, val) => acc + val, 0);
    const average = total / speeds.length;

    return parseFloat(average.toFixed(3)); // Rounded to 3 decimal places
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

  getOrdinalSuffix(n: number): string {
    if (n % 100 >= 11 && n % 100 <= 13) {
      return 'th';
    }
    switch (n % 10) {
      case 1:
        return 'st';
      case 2:
        return 'nd';
      case 3:
        return 'rd';
      default:
        return 'th';
    }
  }

  getTop6HighAndLowWaterTimes(): {
    high: HighWaterTime[];
    low: HighWaterTime[];
  } {
    if (!this.main_table || this.main_table.length === 0) {
      return { high: [], low: [] };
    }

    const validData = this.main_table
      .map((d) => ({
        datetime: d.date,
        water_level: parseFloat(d['water_level'] ?? d.pressure),
      }))
      .filter((d) => !isNaN(d.water_level));

    if (validData.length < 6) {
      console.warn('Not enough valid tide data to find 6 highs and 6 lows');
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

    // Pick top 6 highs and lows by water level
    const topHighs = highs
      .sort((a, b) => b.water_level - a.water_level)
      .slice(0, 6)
      .map((d, i) => ({ ...d, rank: i + 1 }));

    const topLows = lows
      .sort((a, b) => a.water_level - b.water_level)
      .slice(0, 6)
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

  toggle_tap(highWaterLevelNumber: string | number) {
    highWaterLevelNumber = Number(highWaterLevelNumber);
    this.setupColumns();

    // Use pre-annotated ranks/types from main_table
    let topHighs: HighWaterTime[] = this.main_table
      .filter(
        (r: any) => r.tide_type === 'high' && typeof r.tide_rank === 'number'
      )
      .map((r: any) => ({
        rank: r.tide_rank,
        datetime: r.date,
        water_level: parseFloat(r.water_level ?? r.pressure),
        dateFormatted: this.formatHighWaterTimeDisplay(r.date),
      }))
      .filter((h) => !isNaN(h.water_level))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 6);

    let topLows: HighWaterTime[] = this.main_table
      .filter(
        (r: any) => r.tide_type === 'low' && typeof r.tide_rank === 'number'
      )
      .map((r: any) => ({
        rank: r.tide_rank,
        datetime: r.date,
        water_level: parseFloat(r.water_level ?? r.pressure),
        dateFormatted: this.formatHighWaterTimeDisplay(r.date),
      }))
      .filter((l) => !isNaN(l.water_level))
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 6);

    if (topHighs.length === 0 || topLows.length === 0) {
      const computed = this.getTop6HighAndLowWaterTimes();
      if (topHighs.length === 0) topHighs = computed.high;
      if (topLows.length === 0) topLows = computed.low;
    }

    // If input is 0, return all 6 highs and 6 lows with value and timestamp
    if (highWaterLevelNumber === 0) {
      this.toggleTableData = [];

      topHighs.forEach((h) => {
        const ts = formatDate(new Date(h.datetime), this.dateFormat, 'en-US');
        const suffix = this.getOrdinalSuffix(h.rank);
        this.toggleTableData.push({
          name: `${h.rank}${suffix} High`,
          timestamp: ts,
          pressure: h.water_level,
          speed: NaN,
          direction: NaN,
          rowType: 'high',
          highlight: true,
          tide_type: 'high',
        });
      });

      topLows.forEach((l) => {
        const ts = formatDate(new Date(l.datetime), this.dateFormat, 'en-US');
        const suffix = this.getOrdinalSuffix(l.rank);
        this.toggleTableData.push({
          name: `${l.rank}${suffix} Low`,
          timestamp: ts,
          pressure: l.water_level,
          speed: NaN,
          direction: NaN,
          rowType: 'after',
          tide_type: 'low',
        });
      });

      return;
    }

    if (topHighs.length < highWaterLevelNumber) {
      console.warn(
        `No ${highWaterLevelNumber}${this.getOrdinalSuffix(
          highWaterLevelNumber
        )} high water level found. Only ${topHighs.length} available.`
      );
      this.toast.warning(
        `Insufficient high water level data found for this file.`,
        'Notice'
      );
      this.toggleTableData = [];
      return;
    }

    // Find the high water level with the specified rank
    const targetHighWater = topHighs.find(
      (h) => h.rank === highWaterLevelNumber
    );

    if (!targetHighWater) {
      console.warn(
        `High water level with rank ${highWaterLevelNumber} not found`
      );
      this.toast.warning(
        `High water level ${highWaterLevelNumber} not found in this dataset.`,
        'Notice'
      );
      this.toggleTableData = [];
      return;
    }

    try {
      const targetDateTime = new Date(targetHighWater.datetime);

      // We'll collect arrays of data per hour for before and after 6 hours
      const bf: any[][] = [];
      const af: any[][] = [];

      // Calculate before times
      for (let i = 6; i >= 1; i--) {
        const beforeHour = new Date(targetDateTime);
        beforeHour.setHours(beforeHour.getHours() - i);
        const windowStart = new Date(beforeHour);
        windowStart.setMinutes(windowStart.getMinutes() - 30);
        const windowEnd = new Date(beforeHour);
        windowEnd.setMinutes(windowEnd.getMinutes() + 30);

        // Filter all data for that hour window
        const beforeDataArray = this.main_table.filter((item) => {
          const d = new Date(item.date);
          return d >= windowStart && d <= windowEnd;
        });
        bf.push(beforeDataArray);
      }

      // Calculate after times
      for (let i = 1; i <= 6; i++) {
        const afterHour = new Date(targetDateTime);
        afterHour.setHours(afterHour.getHours() + i);
        const windowStart = new Date(afterHour);
        windowStart.setMinutes(windowStart.getMinutes() - 30);
        const windowEnd = new Date(afterHour);
        windowEnd.setMinutes(windowEnd.getMinutes() + 30);

        // Filter all data for that hour window
        const afterDataArray = this.main_table.filter((item) => {
          const d = new Date(item.date);
          return d >= windowStart && d <= windowEnd;
        });
        af.push(afterDataArray);
      }

      // Find the exact record in main_table for the target high water time
      let currentData: any = this.main_table.find(
        (item) => new Date(item.date).getTime() === targetDateTime.getTime()
      );
      if (!currentData) {
        currentData = this.main_table.find(
          (item) => item.date === targetHighWater.datetime
        );
      }
      if (!currentData) {
        currentData = {
          date: targetHighWater.datetime,
          pressure: String(targetHighWater.water_level),
        };
      }

      // Prepare toggleTableData with averaged values
      this.toggleTableData = [];
      const sortedBins = this.getAvailableBinsFromData();
      const hasSpeed = this.main_table.some(
        (r) => r.speed !== null && r.speed !== undefined && r.speed !== ''
      );
      const hasDirection = this.main_table.some(
        (r) =>
          r.direction !== null &&
          r.direction !== undefined &&
          r.direction !== ''
      );

      const wlKey = this.main_table.some((r: any) =>
        this.isValidColumnValue(r['water_level'])
      )
        ? 'water_level'
        : 'pressure';

      for (let i = 0; i < 6; i++) {
        const timestamp = new Date(targetDateTime);
        timestamp.setHours(timestamp.getHours() - (6 - i));
        const formattedDate = formatDate(timestamp, this.dateFormat, 'en-US');

        const suffix = this.getOrdinalSuffix(i + 1);
        const rowItem: any = {
          name: `${i + 1}${suffix}`,
          timestamp: formattedDate,
          rowType: 'before',
          pressure: bf[i].length
            ? this.getAverageSpeed(bf[i], wlKey)
            : NaN,
        };

        if (hasSpeed) {
          rowItem.speed = bf[i].length
            ? this.getAverageSpeed(bf[i], 'speed')
            : NaN;
        }
        if (hasDirection) {
          rowItem.direction = bf[i].length
            ? this.getAverageSpeed(bf[i], 'direction')
            : NaN;
        }

        sortedBins.forEach((b) => {
          rowItem[`bin_${b}_speed`] = bf[i].length
            ? this.getAverageSpeed(bf[i], `bin_${b}_speed`)
            : NaN;
          rowItem[`bin_${b}_direction`] = bf[i].length
            ? this.getAverageSpeed(bf[i], `bin_${b}_direction`)
            : NaN;
        });

        this.toggleTableData.push(rowItem);
      }

      const currentTimestamp = new Date(currentData.date);
      const currentFormattedDate = formatDate(
        currentTimestamp,
        this.dateFormat,
        'en-US'
      );

      // Create appropriate label based on high water level number and rank
      const highWaterLabel = this.getHighWaterLevelLabel(highWaterLevelNumber);

      const highWaterRow: any = {
        name: highWaterLabel,
        timestamp: currentFormattedDate,
        pressure: currentData[wlKey] ?? currentData.pressure ?? NaN,
        highlight: true,
        rowType: 'high',
      };

      if (hasSpeed) {
        highWaterRow.speed = currentData.speed ?? NaN;
      }
      if (hasDirection) {
        highWaterRow.direction = currentData.direction ?? NaN;
      }

      sortedBins.forEach((b) => {
        highWaterRow[`bin_${b}_speed`] = currentData[`bin_${b}_speed`] ?? NaN;
        highWaterRow[`bin_${b}_direction`] =
          currentData[`bin_${b}_direction`] ?? NaN;
      });

      this.toggleTableData.push(highWaterRow);

      // After hours — average pressure, speed, direction, and all bins
      for (let i = 0; i < 6; i++) {
        const timestamp = new Date(targetDateTime);
        timestamp.setHours(timestamp.getHours() + (i + 1));
        const formattedDate = formatDate(timestamp, this.dateFormat, 'en-US');

        const suffix = this.getOrdinalSuffix(i + 1);
        const rowItem: any = {
          name: `${i + 1}${suffix}`,
          timestamp: formattedDate,
          rowType: 'after',
          pressure: af[i].length
            ? this.getAverageSpeed(af[i], wlKey)
            : NaN,
        };

        if (hasSpeed) {
          rowItem.speed = af[i].length
            ? this.getAverageSpeed(af[i], 'speed')
            : NaN;
        }
        if (hasDirection) {
          rowItem.direction = af[i].length
            ? this.getAverageSpeed(af[i], 'direction')
            : NaN;
        }

        sortedBins.forEach((b) => {
          rowItem[`bin_${b}_speed`] = af[i].length
            ? this.getAverageSpeed(af[i], `bin_${b}_speed`)
            : NaN;
          rowItem[`bin_${b}_direction`] = af[i].length
            ? this.getAverageSpeed(af[i], `bin_${b}_direction`)
            : NaN;
        });

        this.toggleTableData.push(rowItem);
      }
    } catch (error) {
      this.toast.error(
        `Error processing ${highWaterLevelNumber}${this.getOrdinalSuffix(
          highWaterLevelNumber
        )} high water level data. Please check the data.`,
        'Error'
      );
    }
  }

  // Updated helper method to support up to 6 high water levels
  getHighWaterLevelLabel(level: number): string {
    switch (level) {
      case 1:
        return 'High Water Time';
      case 2:
        return '2nd High Water Time';
      case 3:
        return '3rd High Water Time';
      case 4:
        return '4th High Water Time';
      case 5:
        return '5th High Water Time';
      case 6:
        return '6th High Water Time';
      default:
        return 'High Water Time';
    }
  }

  onDataTypeChange() {
    if (this.selectedFiles.length > 0) {
      const fileId = this.selectedFiles[0].file_id;
      this.open_file(fileId);
    }
  }

  onHighWaterLevelChange(highWaterLevelNumber: string | number) {
    this.setupColumns();
    this.toggle_tap(highWaterLevelNumber);
  }

  getRowStyle(row: any): { [key: string]: string } {
    const cls = this.getRowClass(row);
    if (cls === 'highlight-row') {
      return {
        'background-color': '#fdeb3d',
        color: '#000000',
        'font-weight': 'bold',
      };
    }
    if (cls === 'before-row') {
      return { 'background-color': '#e0f6f9', color: '#212529' };
    }
    if (cls === 'after-row') {
      return { 'background-color': '#fdf3e2', color: '#212529' };
    }
    if (cls === 'peak-row') {
      return {
        'background-color': '#c5e1ff',
        color: '#212529',
        'font-weight': 'bold',
      };
    }
    return {};
  }

  getRowClass(row: any): string {
    if (!row) return '';

    if (row.rowType === 'high' || row.highlight) {
      return 'highlight-row';
    }
    if (row.rowType === 'before') {
      return 'before-row';
    }
    if (row.rowType === 'after') {
      return 'after-row';
    }

    // Apply classes based on tide_type when available on raw data rows
    if (row.tide_type === 'high') {
      return 'peak-row';
    }
    if (row.tide_type === 'low') {
      return 'before-row';
    }

    if (typeof row.name === 'string') {
      if (row.name.includes('High Water') || row.name.endsWith('High')) {
        return 'highlight-row';
      }
      if (row.name.endsWith('Low')) {
        return 'after-row';
      }

      const match = row.name.match(/^(\d+)(?:st|nd|rd|th)$/);
      if (match) {
        const highIndex = this.toggleTableData.findIndex(
          (r) =>
            r.rowType === 'high' ||
            r.highlight ||
            (typeof r.name === 'string' && r.name.includes('High Water'))
        );
        const index = this.toggleTableData.indexOf(row);
        if (highIndex !== -1 && index !== -1) {
          if (index < highIndex) return 'before-row';
          if (index > highIndex) return 'after-row';
        }
      }
    }

    return '';
  }

  onExportOptionSelect(selectedOption: string, dt2: any) {
    // const selectedOption = event.value;
    switch (selectedOption) {
      case 'csv':
        this.exportCSV(dt2);
        break;
      case 'excel':
        this.exportExcel(dt2);
        break;
      case 'pdf':
        this.exportPDF(dt2);
        break;
      case 'netcdf':
        this.exportNetCDF(dt2);
        break;
      case 'matlab':
        this.exportMATLAB(dt2);
        break;
      case 'custom':
        this.openCustomReportModal();
        break;
      default:
        break;
    }

    setTimeout(() => {
      this.exportSelectedOption = null;
    });
  }

  openCustomReportModal() {
    this.loadCustomTemplates();
    const availableCols = this.getAvailableCustomReportColumns();
    if (availableCols.length === 0) {
      this.toast.warning('Please load a file before configuring a custom report.');
      return;
    }
    const baseCols = this.showToggleTable
      ? this.summaryColumns
      : this.selectedColumns && this.selectedColumns.length > 0
        ? this.selectedColumns
        : availableCols;
    this.customReportSelectedFields = baseCols.map((c) => c.field);
    const cleanName = (this.nameOffile || 'terra_neo').replace(/\.[^/.]+$/, '');
    this.customReportFileName = `${cleanName}_custom_report`;
    this.customReportTitle = `${cleanName} - Custom Report`;
    this.customReportFieldSearch = '';
    this.selectedTemplateName = null;
    this.showCustomReportDialog = true;
  }

  getAvailableCustomReportColumns(): Column[] {
    return this.showToggleTable ? this.summaryColumns || [] : this.cols || [];
  }

  getFilteredCustomReportColumns(): Column[] {
    const all = this.getAvailableCustomReportColumns();
    const q = (this.customReportFieldSearch || '').trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (c) =>
        c.header.toLowerCase().includes(q) || c.field.toLowerCase().includes(q)
    );
  }

  isCustomFieldSelected(field: string): boolean {
    return this.customReportSelectedFields.includes(field);
  }

  toggleCustomField(field: string): void {
    const idx = this.customReportSelectedFields.indexOf(field);
    if (idx > -1) {
      this.customReportSelectedFields.splice(idx, 1);
    } else {
      this.customReportSelectedFields.push(field);
    }
  }

  selectAllCustomFields(): void {
    this.customReportSelectedFields = this.getAvailableCustomReportColumns().map(
      (c) => c.field
    );
  }

  clearAllCustomFields(): void {
    this.customReportSelectedFields = [];
  }

  syncCustomFieldsWithTable(): void {
    const baseCols = this.showToggleTable
      ? this.summaryColumns
      : this.selectedColumns;
    this.customReportSelectedFields = (baseCols || []).map((c) => c.field);
  }

  loadCustomTemplates(): void {
    try {
      const raw = localStorage.getItem(this.CUSTOM_TEMPLATE_STORAGE_KEY);
      this.customReportTemplates = raw ? JSON.parse(raw) : [];
    } catch {
      this.customReportTemplates = [];
    }
  }

  saveCustomTemplate(): void {
    const name = (this.newTemplateName || '').trim();
    if (!name) {
      this.toast.warning('Please enter a template name.');
      return;
    }
    if (this.customReportSelectedFields.length === 0) {
      this.toast.warning('Select at least one field to save a template.');
      return;
    }
    const template: CustomReportTemplate = {
      name,
      format: this.customReportFormat,
      fields: [...this.customReportSelectedFields],
      includeSerial: this.customReportIncludeSerial,
      reportTitle: this.customReportTitle,
    };
    const existingIdx = this.customReportTemplates.findIndex(
      (t) => t.name.toLowerCase() === name.toLowerCase()
    );
    if (existingIdx > -1) {
      this.customReportTemplates[existingIdx] = template;
    } else {
      this.customReportTemplates = [...this.customReportTemplates, template];
    }
    localStorage.setItem(
      this.CUSTOM_TEMPLATE_STORAGE_KEY,
      JSON.stringify(this.customReportTemplates)
    );
    this.selectedTemplateName = template.name;
    this.newTemplateName = '';
    this.toast.success(`Template "${template.name}" saved.`);
  }

  applyCustomTemplate(templateName: string | null): void {
    if (!templateName) return;
    const tpl = this.customReportTemplates.find((t) => t.name === templateName);
    if (!tpl) return;
    this.customReportFormat = tpl.format;
    this.customReportIncludeSerial = tpl.includeSerial;
    if (tpl.reportTitle) {
      this.customReportTitle = tpl.reportTitle;
    }
    const availableSet = new Set(
      this.getAvailableCustomReportColumns().map((c) => c.field)
    );
    this.customReportSelectedFields = tpl.fields.filter((f) =>
      availableSet.has(f)
    );
    this.toast.info(`Loaded template "${tpl.name}" (${this.customReportSelectedFields.length} matching fields).`);
  }

  deleteCustomTemplate(templateName: string | null): void {
    if (!templateName) return;
    this.customReportTemplates = this.customReportTemplates.filter(
      (t) => t.name !== templateName
    );
    localStorage.setItem(
      this.CUSTOM_TEMPLATE_STORAGE_KEY,
      JSON.stringify(this.customReportTemplates)
    );
    this.selectedTemplateName = null;
    this.toast.info(`Template "${templateName}" deleted.`);
  }

  onOverallReportGenerated(): void {
    this.showCustomReportDialog = false;
    this.onCustomReportDialogHide();
  }

  onCustomReportDialogHide(): void {
    this.overallReportComp?.resetForm();
    this.customReportMode = 'single';
    this.customReportFormat = 'csv';
    this.customReportFileName = '';
    this.customReportTitle = '';
    this.customReportIncludeSerial = true;
    this.customReportSelectedFields = [];
    this.customReportFieldSearch = '';
    this.selectedTemplateName = '';
    this.newTemplateName = '';
  }

  generateCustomReport(dt: any): void {
    if (this.customReportSelectedFields.length === 0) {
      this.toast.warning('Please select at least one field to export.');
      return;
    }
    const availableCols = this.getAvailableCustomReportColumns();
    const chosenCols = availableCols.filter((c) =>
      this.customReportSelectedFields.includes(c.field)
    );
    if (chosenCols.length === 0) {
      this.toast.warning('No matching fields found in the current dataset.');
      return;
    }
    const fileName =
      (this.customReportFileName || '').trim() ||
      `${this.nameOffile || 'terra_neo'}_custom_report`;
    const title = (this.customReportTitle || '').trim();
    const includeSerial = this.customReportIncludeSerial;

    switch (this.customReportFormat) {
      case 'csv':
        this.exportCSV(dt, chosenCols, fileName, includeSerial);
        break;
      case 'excel':
        this.exportExcel(dt, chosenCols, fileName, includeSerial);
        break;
      case 'pdf':
        this.exportPDF(dt, chosenCols, fileName, includeSerial, title);
        break;
      case 'netcdf':
        this.exportNetCDF(dt, chosenCols, fileName);
        break;
      case 'matlab':
        this.exportMATLAB(dt, chosenCols, fileName);
        break;
    }
    this.showCustomReportDialog = false;
  }

  exportNetCDF(dt: any, customColumns?: Column[], customFileName?: string) {
    const filteredData = dt?.filteredValue || dt?.value;
    if (!filteredData || filteredData.length === 0) {
      this.toast.warning('No data available for NetCDF export');
      return;
    }
    const activeColumns =
      customColumns && customColumns.length > 0
        ? customColumns
        : this.showToggleTable
          ? this.summaryColumns
          : this.selectedColumns;
    this.scientificExport.exportNetCDF(filteredData, activeColumns, {
      fileName: customFileName || this.nameOffile || 'terra_neo_report',
      dataType: this.selectedData?.name || (this.showToggleTable ? 'Tidal Summary' : 'Raw'),
      units: this.units as any,
      stationId: filteredData[0]?.station_id,
    });
    this.toast.success('NetCDF (.nc) file exported successfully');
  }

  exportMATLAB(dt: any, customColumns?: Column[], customFileName?: string) {
    const filteredData = dt?.filteredValue || dt?.value;
    if (!filteredData || filteredData.length === 0) {
      this.toast.warning('No data available for MATLAB export');
      return;
    }
    const activeColumns =
      customColumns && customColumns.length > 0
        ? customColumns
        : this.showToggleTable
          ? this.summaryColumns
          : this.selectedColumns;
    this.scientificExport.exportMATLAB(filteredData, activeColumns, {
      fileName: customFileName || this.nameOffile || 'terra_neo_report',
      dataType: this.selectedData?.name || (this.showToggleTable ? 'Tidal Summary' : 'Raw'),
      units: this.units as any,
      stationId: filteredData[0]?.station_id,
    });
    this.toast.success('MATLAB (.mat) file exported successfully');
  }

  exportCSV(
    dt: any,
    customColumns?: Column[],
    customFileName?: string,
    includeSerial: boolean = true
  ) {
    const filteredData = dt.filteredValue || dt.value;

    if (filteredData && filteredData.length > 0) {
      const csv = this.convertToCSV(filteredData, customColumns, includeSerial);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const outName = customFileName
        ? `${customFileName}.csv`
        : `${this.nameOffile}_download.csv`;
      FileSaver.saveAs(blob, outName);
    } else {
      // Handle case where no data is available
      //console.warn('No data available for CSV export');
    }
  }

  convertToCSV(
    data: any[],
    customColumns?: Column[],
    includeSerial: boolean = true
  ): string {
    const fixedHeaders = includeSerial ? ['S No'] : [];

    const activeColumns =
      customColumns && customColumns.length > 0
        ? customColumns
        : this.showToggleTable
          ? this.summaryColumns
          : this.selectedColumns;

    const dynamicHeaders = activeColumns.map((col) => col.header);
    const dynamicFields = activeColumns.map((col) => col.field);

    const headers = [...fixedHeaders, ...dynamicHeaders];
    const fields = [...dynamicFields];

    const csvRows = [
      headers.join(','), // Header row
      ...data.map((row, index) => {
        const rowCells = fields.map((field) => {
          let value = row[field];
          if (
            value === null ||
            value === undefined ||
            value === 'NaN' ||
            (typeof value === 'number' && isNaN(value))
          ) {
            return '';
          }
          if (field === 'date' || field === 'datetime') {
            return `'${value}`;
          }
          return value;
        });
        const values = includeSerial ? [index + 1, ...rowCells] : rowCells;
        return values
          .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
          .join(',');
      }),
    ];

    // Add UTF-8 BOM
    return '\uFEFF' + csvRows.join('\r\n');
  }

  exportExcel(
    dt: any,
    customColumns?: Column[],
    customFileName?: string,
    includeSerial: boolean = true
  ) {
    const filteredData = dt.filteredValue || dt.value;

    if (filteredData && filteredData.length > 0) {
      const activeColumns =
        customColumns && customColumns.length > 0
          ? customColumns
          : this.showToggleTable
            ? this.summaryColumns
            : this.selectedColumns;

      const fixedHeaders = includeSerial ? ['S No'] : [];

      const dynamicHeaders = activeColumns.map((col) => col.header);
      const dynamicFields = activeColumns.map((col) => col.field);

      const headers = [...fixedHeaders, ...dynamicHeaders];
      const fields = [...dynamicFields];

      // ⛳ Use array of arrays instead of CSV rows for Excel
      const dataToExport: (string | number)[][] = [
        headers, // header row as an array
        ...filteredData.map((row: any, index: number) => {
          const rowCells = fields.map((field: string) => {
            const value = row[field];
            if (
              value === null ||
              value === undefined ||
              value === 'NaN' ||
              (typeof value === 'number' && isNaN(value))
            ) {
              return '';
            }
            return value;
          });
          return includeSerial ? [index + 1, ...rowCells] : rowCells;
        }),
      ];

      const worksheet: XLSX.WorkSheet = XLSX.utils.aoa_to_sheet(dataToExport);
      const workbook: XLSX.WorkBook = {
        Sheets: { data: worksheet },
        SheetNames: ['data'],
      };

      const excelBuffer: any = XLSX.write(workbook, {
        bookType: 'xlsx',
        type: 'array',
      });

      this.saveAsExcelFile(
        excelBuffer,
        customFileName || `${this.nameOffile}_download`
      );
    }
  }

  saveAsExcelFile(buffer: any, fileName: string): void {
    const EXCEL_TYPE =
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8';
    const data: Blob = new Blob([buffer], { type: EXCEL_TYPE });
    saveAs(data, `${fileName}.xlsx`);
  }

  exportPDF(
    dt: any,
    customColumns?: Column[],
    customFileName?: string,
    includeSerial: boolean = true,
    customTitle?: string
  ) {
    const hexToRgb = (hex: string): [number, number, number] => {
      hex = hex.replace('#', '');
      if (hex.length === 3) {
        hex = hex
          .split('')
          .map((c) => c + c)
          .join('');
      }
      const bigint = parseInt(hex, 16);
      return [(bigint >> 16) & 255, (bigint >> 8) & 255, bigint & 255];
    };

    const filteredData = dt.filteredValue || dt.value;

    if (filteredData && filteredData.length > 0) {
      const activeColumns =
        customColumns && customColumns.length > 0
          ? customColumns
          : this.showToggleTable
            ? this.summaryColumns
            : this.selectedColumns;

      const fixedHeaders = includeSerial ? ['S No'] : [];

      const dynamicHeaders = activeColumns.map((col) => col.header);
      const dynamicFields = activeColumns.map((col) => col.field);

      const headers = [...fixedHeaders, ...dynamicHeaders];
      const fields = [...dynamicFields];

      const data = filteredData.map((row: any, index: number) => {
        const rowData: (string | number)[] = includeSerial ? [index + 1] : [];
        fields.forEach((field) => {
          const value = row[field];
          if (
            value === null ||
            value === undefined ||
            value === 'NaN' ||
            (typeof value === 'number' && isNaN(value))
          ) {
            rowData.push('-');
          } else {
            rowData.push(value);
          }
        });
        return rowData;
      });

      // Get theme-based CSS variable values
      const tableBgColor =
        this.getCSSVariableValue('--tablebgcolor') || '#ffffff';
      const rowStripeColor =
        this.getCSSVariableValue('--row-stripe-color') || '#f9f9f9';
      const fontColor = this.getCSSVariableValue('--font-color') || '#000000';

      const highlightRowColor =
        this.getCSSVariableValue('--highlight-row-color') || '#fdeb3d';
      const highlightFontColor =
        this.getCSSVariableValue('--highlight-font-color') || '#000000';

      const peakRowColor =
        this.getCSSVariableValue('--peak-row-color') || '#c5e1ff';
      const peakFontColor =
        this.getCSSVariableValue('--peak-font-color') || '#212529';

      const beforeRowColor =
        this.getCSSVariableValue('--before-row-color') || '#e0f6f9';
      const beforeFontColor =
        this.getCSSVariableValue('--before-font-color') || '#212529';

      const afterRowColor =
        this.getCSSVariableValue('--after-row-color') || '#fdf3e2';
      const afterFontColor =
        this.getCSSVariableValue('--after-font-color') || '#212529';

      const isWideTable = headers.length > 15;
      const doc = new jsPDF({
        orientation: 'landscape',
        format: isWideTable ? 'a3' : 'a4',
      });
      let startYPos: number | undefined = undefined;
      if (customTitle) {
        doc.setFontSize(13);
        doc.setTextColor(41, 128, 185);
        doc.text(customTitle, 14, 14);
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `Generated: ${new Date().toLocaleString()} | Records: ${filteredData.length} | Fields: ${fields.length}`,
          14,
          20
        );
        startYPos = 25;
      }

      // Repeat key identifying columns (S No, Station ID, Date/TimeStamp) on horizontal page breaks
      const repeatColumnIndices: number[] = [];
      if (includeSerial) {
        repeatColumnIndices.push(0);
      }
      const colOffset = includeSerial ? 1 : 0;
      const columnStyles: { [key: number]: any } = {};
      if (includeSerial) {
        columnStyles[0] = { cellWidth: isWideTable ? 11 : 15 };
      }
      fields.forEach((field, idx) => {
        const colIdx = idx + colOffset;
        const lower = field.toLowerCase();
        if (
          lower === 'station_id' ||
          lower === 'date' ||
          lower === 'datetime' ||
          lower === 'timestamp'
        ) {
          if (repeatColumnIndices.length < 3) {
            repeatColumnIndices.push(colIdx);
          }
          if (isWideTable) {
            columnStyles[colIdx] = {
              minCellWidth: lower === 'station_id' ? 20 : 28,
            };
          }
        }
      });

      autoTable(doc, {
        startY: startYPos,
        margin: isWideTable
          ? { top: 10, right: 8, bottom: 10, left: 8 }
          : undefined,
        head: [headers],
        body: data,
        styles: {
          fontSize: isWideTable ? 7 : 8,
          cellPadding: isWideTable ? 1.5 : 1,
          minCellWidth: isWideTable ? 16 : undefined,
          overflow: 'linebreak',
          valign: 'middle',
          textColor: hexToRgb(fontColor),
        },
        headStyles: {
          fillColor: [41, 128, 185],
          textColor: [255, 255, 255],
          halign: 'center',
          fontSize: isWideTable ? 7.5 : 9,
        },
        bodyStyles: {
          halign: 'center',
        },
        columnStyles,
        horizontalPageBreak: isWideTable,
        horizontalPageBreakBehaviour: 'afterAllRows',
        horizontalPageBreakRepeat:
          isWideTable && repeatColumnIndices.length > 0
            ? repeatColumnIndices
            : undefined,
        didParseCell: (data) => {
          if (data.section === 'body') {
            const rowIndex = data.row.index;
            const rowData = filteredData[rowIndex];
            const rowClass = this.getRowClass(rowData);

            switch (rowClass) {
              case 'highlight-row':
                data.cell.styles.fillColor = hexToRgb(highlightRowColor);
                data.cell.styles.textColor = hexToRgb(highlightFontColor);
                data.cell.styles.fontStyle = 'bold';
                break;
              case 'peak-row':
                data.cell.styles.fillColor = hexToRgb(peakRowColor);
                data.cell.styles.textColor = hexToRgb(peakFontColor);
                data.cell.styles.fontStyle = 'bold';
                break;
              case 'before-row':
                data.cell.styles.fillColor = hexToRgb(beforeRowColor);
                data.cell.styles.textColor = hexToRgb(beforeFontColor);
                break;
              case 'after-row':
                data.cell.styles.fillColor = hexToRgb(afterRowColor);
                data.cell.styles.textColor = hexToRgb(afterFontColor);
                break;
              default:
                data.cell.styles.fillColor =
                  rowIndex % 2 === 0
                    ? hexToRgb(rowStripeColor)
                    : hexToRgb(tableBgColor);
                data.cell.styles.textColor = hexToRgb(fontColor);
                break;
            }
          }
        },
        pageBreak: 'auto',
        showHead: 'everyPage',
      });

      doc.save(`${customFileName || this.nameOffile}.pdf`);
    } else {
      console.warn('No data available for PDF export');
    }
  }

  getCSSVariableValue(variableName: string): string {
    return getComputedStyle(document.body)
      .getPropertyValue(variableName)
      .trim();
  }
}
