import { CommonModule, formatDate } from '@angular/common';
import {
  Component,
  OnInit,
  ViewChild,
  ElementRef,
  AfterViewInit,
  HostBinding,
  HostListener,
  ChangeDetectorRef,
  OnDestroy,
  NgZone,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import * as echarts from 'echarts';
import { EChartsOption, EChartsType } from 'echarts';
import { DialogModule } from 'primeng/dialog';
import { TableModule } from 'primeng/table';
import { trigger, transition, style, animate } from '@angular/animations';
import { InputTextModule } from 'primeng/inputtext';
import { ButtonModule } from 'primeng/button';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { ToastrService } from 'ngx-toastr';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { ColorPickerModule } from 'primeng/colorpicker';
import { CalendarModule } from 'primeng/calendar';
import { DatePickerModule } from 'primeng/datepicker';
import { BehaviorSubject, skip } from 'rxjs';
import { BaseComponent } from '../base/base.component';
import { CascadeSelectModule } from 'primeng/cascadeselect';
import { ThemeService } from '../theme_service/theme.service';
import { UnitSettings } from '../settings/unit.service';
import { GlobalConfig } from '../global/app.global';
import { Input } from '@angular/core';
import { LoaderComponent } from '../widget/loader/loader.component';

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
  dept: string;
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
  isNewRow?: boolean;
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
  id: number;
  tide: string;
  datetime: string;
  current_speed: string;
  current_direction: string;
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

export interface PvdDataPoint {
  index: number;
  dateStr: string;
  timeMs: number;
  speed: number;
  speedKnots: number;
  directionOrig: number;
  directionTo: number;
  compassTo: string;
  u: number;
  v: number;
  deltaT: number;
  deltaX: number;
  deltaY: number;
  cumX_m: number;
  cumY_m: number;
  cumX: number;
  cumY: number;
  netDist: number;
  netBearing: number;
  isGap: boolean;
}

export interface PvdSummary {
  totalObs: number;
  startTime: string;
  endTime: string;
  durationStr: string;
  minSpeed: number;
  meanSpeed: number;
  maxSpeed: number;
  netX: number;
  netY: number;
  netMagnitude: number;
  netBearing: number;
  compassBearing: string;
  unit: string;
}

@Component({
  selector: 'app-analytics',
  imports: [
    CommonModule,
    FormsModule,
    ToggleSwitchModule,
    DialogModule,
    TableModule,
    InputTextModule,
    ButtonModule,
    HttpClientModule,
    SelectModule,
    MultiSelectModule,
    ColorPickerModule,
    CalendarModule,
    CascadeSelectModule,
    DatePickerModule,
    LoaderComponent,
  ],
  templateUrl: './analytics.component.html',
  styleUrl: './analytics.component.css',
  animations: [
    trigger('dialogAnimation', [
      transition(':enter', [
        style({ transform: 'translateX(100%)' }),
        animate('300ms ease-out', style({ transform: 'translateX(0)' })),
      ]),
      transition(':leave', [
        animate('300ms ease-in', style({ transform: 'translateX(100%)' })),
      ]),
    ]),
  ],
})
export class AnalyticsComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input() timezone!: string;
  expandedFolders: boolean[] = [];
  opened_file!: string;
  openedFolder!: number;
  selectedFiles: any[] = [];
  isMulti: boolean = true;
  main_table: ApiData[] = [];
  files_list: Folders[] = [];
  selected_folder_name!: string;
  selected_data!: SelectedData;
  isLive: boolean = true;
  changedRows: Set<number> = new Set();
  isProcessedData: boolean = false;
  unitSettings: { key: string }[] = [];
  isFilesLoading: boolean = false;
  dateFormat!: string;

  @ViewChild('table') table: any;
  @ViewChild('tableWrapper') tableWrapper!: ElementRef;
  @ViewChild('tideChart') tideChart!: ElementRef;
  @ViewChild('midChart') midChart!: ElementRef;
  @HostBinding('class.modal-open') get isModalOpen() {
    return this.visible;
  }
  number: number = 4;
  loading: boolean = false;
  // chartOption: any;
  // isCompareView: boolean = false;

  visible: boolean = false;
  selectedPointId: number | null = null;
  private tideChartInstance?: EChartsType;
  private midChartInstance?: EChartsType;

  selectedChart: string = 'line';

  // Dynamic Bin & Percentage Flow Properties
  availableBins: number[] = [];
  availableBinOptions: { label: string; value: number }[] = [];
  availableRoseBins: number[] = [];
  availableRoseBinOptions: { label: string; value: number }[] = [];
  selectedBins: number[] = [];
  selectedRoseBins: number[] = [];
  validRoseBinsForRange: number[] = [];
  userExplicitlyClearedBins: boolean = false;
  userExplicitlyClearedRoseBins: boolean = false;
  binColors: { [bin: number]: string } = {};
  isVrs: boolean = false;
  showBinColorPalette: boolean = false;
  isProcessing: boolean = false;
  percentageFlow: number = 50;
  selectedPercentagePreset: string | number = 50;
  currentFileId: number | null = null;
  activeProcessBin: number = 1;
  private defaultBinPalette: string[] = [
    '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd',
    '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf',
    '#393b79', '#5254a3', '#6b6ecf', '#9c9ede', '#637939',
    '#8ca252', '#b5cf6b', '#cedb9c', '#8c6d31', '#bd9e39',
    '#e7ba52', '#e7cb94', '#843c39', '#ad494a', '#d6616b',
    '#e7969c', '#7b4173', '#a55194', '#ce6dbd', '#de9ed6',
    '#3182bd', '#e6550d', '#31a354', '#756bb1', '#08519c',
    '#a63603', '#006d2c', '#54278f'
  ];
  PolarSelectedInterVal: number | 'all' = 60;

  selectedPolarDateRange: Date[] = []; // Changed from single date to date range
  maxDate: Date = new Date(); // restrict future dates

  // Optional: disable unavailable dates
  disabledPolarDates: Date[] = []; // populate if needed

  plot: any;
  viewModes: any;

  // Spectrogram State
  spectrogramInstance?: EChartsType;
  availableSpectrogramParams: { label: string; value: string; unit: string }[] = [];
  selectedSpectrogramParam: string = 'speed';
  spectrogramDateRange: Date[] = [];
  selectedSpectrogramBins: number[] = [];
  spectrogramYAxisMode: 'bin' | 'depth' = 'bin';
  hasPhysicalDepth: boolean = false;
  binDepthsMap: Map<number, number> = new Map();
  spectrogramInvertY: boolean = false;
  spectrogramAutoColor: boolean = true;
  spectrogramMinColor: number | null = null;
  spectrogramMaxColor: number | null = null;
  spectrogramAppliedMinColor: number | null = null;
  spectrogramAppliedMaxColor: number | null = null;
  spectrogramStats: {
    timeCount: number;
    binCount: number;
    minVal: number | null;
    maxVal: number | null;
    unit: string;
    depthRange?: string;
  } | null = null;

  // Progressive Vector Diagram (PVD) State
  pvdChartInstance?: EChartsType;
  selectedPvdBin: number = 1;
  pvdDirectionConvention: 'TO' | 'FROM' = 'TO';
  pvdColorMode: 'speed' | 'uniform' = 'speed';
  pvdUnit: 'km' | 'm' = 'km';
  pvdShowArrows: boolean = true;
  pvdShowNetVector: boolean = true;
  pvdGapThresholdHours: number = 4;
  pvdDateRange: Date[] = [];
  pvdPrecomputedPoints: PvdDataPoint[] = [];
  pvdSummary: PvdSummary | null = null;
  pvdGapOptions = [
    { label: '1 Hour', value: 1 },
    { label: '2 Hours', value: 2 },
    { label: '4 Hours', value: 4 },
    { label: '6 Hours', value: 6 },
    { label: '12 Hours', value: 12 },
    { label: '24 Hours', value: 24 },
    { label: 'No Limit', value: 0 },
  ];

  // PVD Animation State
  pvdIsPlaying: boolean = false;
  pvdAnimIndex: number = 0;
  pvdAnimSpeed: number = 1; // 0.5, 1, 2, 5
  pvdAnimTimer: any = null;
  pvdCurrentPoint: PvdDataPoint | null = null;

  private readonly SPECTROGRAM_PARAM_CONFIG: Record<string, {
    name: string;
    defaultUnit: string;
    type: 'speed' | 'direction' | 'velocity' | 'amplitude' | 'correlation' | 'percent_good';
    palette: string[];
    defaultMin?: number;
    defaultMax?: number;
  }> = {
      speed: {
        name: 'Current Speed',
        defaultUnit: 'm/s',
        type: 'speed',
        palette: ['#03071e', '#0047ba', '#00b4d8', '#52b788', '#fee440', '#f77f00', '#d62828', '#6a040f'],
      },
      direction: {
        name: 'Current Direction',
        defaultUnit: '°',
        type: 'direction',
        palette: ['#dc2626', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#dc2626'],
        defaultMin: 0,
        defaultMax: 360,
      },
      u: {
        name: 'East Velocity (U)',
        defaultUnit: 'm/s',
        type: 'velocity',
        palette: ['#08306b', '#2171b5', '#6baed6', '#c6dbef', '#f8fafc', '#fed976', '#feb24c', '#f03b20', '#bd0026'],
      },
      v: {
        name: 'North Velocity (V)',
        defaultUnit: 'm/s',
        type: 'velocity',
        palette: ['#08306b', '#2171b5', '#6baed6', '#c6dbef', '#f8fafc', '#fed976', '#feb24c', '#f03b20', '#bd0026'],
      },
      w: {
        name: 'Vertical Velocity (W)',
        defaultUnit: 'm/s',
        type: 'velocity',
        palette: ['#08306b', '#2171b5', '#6baed6', '#c6dbef', '#f8fafc', '#fed976', '#feb24c', '#f03b20', '#bd0026'],
      },
      amplitude: {
        name: 'Amplitude / Echo Intensity',
        defaultUnit: 'counts',
        type: 'amplitude',
        palette: ['#0b0f19', '#1e3a8a', '#0d9488', '#ca8a04', '#dc2626', '#fef08a'],
      },
      correlation: {
        name: 'Correlation',
        defaultUnit: 'counts',
        type: 'correlation',
        palette: ['#1e1b4b', '#4338ca', '#6366f1', '#a5b4fc', '#e0e7ff'],
      },
      percent_good: {
        name: 'Percent Good',
        defaultUnit: '%',
        type: 'percent_good',
        palette: ['#450a0a', '#991b1b', '#d97706', '#ca8a04', '#65a30d', '#16a34a'],
        defaultMin: 0,
        defaultMax: 100,
      },
    };

  totalRecords: number = 0;
  lazyParams: any = {
    first: 0,
    rows: 20,
  };
  private fullData: ApiData[] = [];
  waveData: any[] = [];
  waveMeta: any = null;
  waveBurstOptions: { label: string; value: number }[] = [];
  selectedWaveBurstIndex: number = 0;

  tideChartColor: string = localStorage.getItem('tideChartColor') ?? '#39b5f7';
  currentSpeedColor: string =
    localStorage.getItem('currentSpeedColor') ?? '#de002c';
  currentDirectionColor: string =
    localStorage.getItem('currentDirectionColor') ?? '#02f557';

  units: UnitSettings = {
    waterLevel: '',
    currentSpeed: '',
    currentDirection: '',
    battery: '',
    depth: '',
    latandlong: '',
    datetime: '',
  };

  onColorChange(event: any, type: string): void {
    const color = event?.value ?? event ?? (this as any)[type];
    if (type === 'tideChartColor') {
      this.tideChartColor = color;
      this.Tide();
    } else if (type === 'currentSpeedColor') {
      this.currentSpeedColor = color;
      this.currentSpeed();
    } else if (type === 'currentDirectionColor') {
      this.currentDirectionColor = color;
      this.currentDirection();
    }

    localStorage.setItem(type, color);
  }

  onDataTypeChange(): void {
    localStorage.setItem('isProcessedData', this.isProcessedData.toString());
    this.open_file(this.selectedFiles[0].file_id);
    this.loadChart();
  }

  private themeSubscription: any;
  private themeChange$ = new BehaviorSubject<string>('light');
  private baseUrl: string;
  private convertValues;

  constructor(
    private http: HttpClient,
    private toast: ToastrService,
    private cdr: ChangeDetectorRef,
    private ngZone: NgZone,
    private base: BaseComponent,
    private themeService: ThemeService
  ) {
    this.baseUrl = new GlobalConfig().baseUrl;
    this.convertValues = new GlobalConfig().convertValue;
  }

  fileID!: number;
  ngOnInit(): void {
    this.isFilesLoading = true;
    // Load saved data type preference
    const savedDataType = localStorage.getItem('isProcessedData');

    if (savedDataType !== null) {
      this.isProcessedData = savedDataType === 'true';
    }

    this.files_list = [];
    this.http.get(`${this.baseUrl}files`).subscribe({
      next: (response: any) => {
        this.isFilesLoading = false;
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
        }
      },
      error: (err) => {
        console.error('Error fetching files:', err);
        this.isFilesLoading = false;
      },
    });
    this.viewModes = [
      {
        name: 'Line Plot',
        code: 'AU',
        states: [
          {
            cname: 'Single Axis',
            code: 'A-SY',
          },
          {
            cname: 'Dual Axis',
            code: 'A-BR',
          },
          {
            cname: 'Tri Axis',
            code: 'A-TO',
          },
        ],
      },
      {
        cname: 'Rose Plot',
        code: 'CA',
      },
      {
        cname: 'Spectrogram',
        code: 'SP',
      },
      {
        cname: 'Progressive Vector',
        code: 'PV',
      },
      {
        name: 'Wave Analysis',
        code: 'WV',
        states: [
          {
            cname: 'Wave Height & Period',
            code: 'WV-HP',
          },
          {
            cname: 'Wave Direction & Spread',
            code: 'WV-DS',
          },
          {
            cname: 'Wave Energy Spectrum',
            code: 'WV-SP',
          },
        ],
      },
    ];
    this.plot = this.viewModes[0].states[0];
    if (this.viewModes.length !== 0) {
      this.show = true;
    }
    this.subscribeToThemeChanges();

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
  }

  show: boolean = false;
  updateField(item: any, field: string, event: Event) {
    const value = (event.target as HTMLInputElement).value;
    setTimeout(() => {
      item[field] = value;
      this.changedRows.add(item.id);
      this.cdr.markForCheck();
    });
  }

  private chartInstances: EChartsType[] = [];
  private resizeObservers: ResizeObserver[] = [];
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

  /**
   * Computes a human-readable depth/height label for a bin based on
   * ADCP orientation (upward = seabed to top; downward = top to bottom),
   * deployment depth, blank space, and bin interval.
   */
  getBinDepthLabel(binNumber?: number): string {
    if (!binNumber) return '';
    const meta = this.getSelectedFileMeta();
    const orientation = (meta?.orientation || 'downward').toLowerCase();
    const blank = meta?.blank_space !== undefined && meta?.blank_space !== null && meta?.blank_space !== ''
      ? parseFloat(String(meta.blank_space))
      : NaN;
    const interval = meta?.bin_interval !== undefined && meta?.bin_interval !== null && meta?.bin_interval !== ''
      ? parseFloat(String(meta.bin_interval))
      : NaN;
    const metaDepth = meta?.depth !== undefined && meta?.depth !== null && meta?.depth !== ''
      ? parseFloat(String(meta.depth))
      : NaN;
    const rowDepthRaw = this.fullData?.[0]?.dept ?? this.fullData?.[0]?.['depth'];
    const rowDepth = rowDepthRaw !== undefined && rowDepthRaw !== null && rowDepthRaw !== ''
      ? parseFloat(String(rowDepthRaw))
      : NaN;
    const baseDepth = !isNaN(metaDepth) ? metaDepth : rowDepth;

    if (!isNaN(blank) && !isNaN(interval)) {
      const dist = blank + (binNumber - 0.5) * interval;
      if (orientation === 'upward') {
        if (!isNaN(baseDepth)) {
          const fromSurface = baseDepth - dist;
          if (fromSurface >= 0) {
            return `${fromSurface.toFixed(2)} m (${dist.toFixed(2)} m above seabed)`;
          }
        }
        return `${dist.toFixed(2)} m above seabed`;
      }
      const totalDepth = !isNaN(baseDepth) ? baseDepth + dist : dist;
      return `${totalDepth.toFixed(2)} m depth`;
    }

    if (!isNaN(baseDepth)) {
      return `${baseDepth.toFixed(2)} m depth`;
    }
    return '';
  }

  toggleFileSelection(
    fileName: string,
    event: MouseEvent,
    file_id: number,
    folder_name: string
  ) {
    this.base.fileId = file_id;
    this.fileID = file_id;
    this.opened_file = fileName;
    this.selected_folder_name = folder_name;
    this.isLive = true;
    this.isMulti = false;
    this.selectedFiles = [
      {
        file_name: fileName,
        file_id: file_id,
      },
    ];
    this.open_file(file_id);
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
  onSelectAllBinsChange(event: any): void {
    const checked = !!event?.checked;
    this.userExplicitlyClearedBins = !checked;
    this.selectedBins = checked ? [...this.availableBins] : [];
    this.onBinSelectionChange();
  }

  selectAllBins(): void {
    this.userExplicitlyClearedBins = false;
    this.selectedBins = [...this.availableBins];
    this.onBinSelectionChange();
  }

  clearAllBins(): void {
    this.userExplicitlyClearedBins = true;
    this.selectedBins = [];
    this.onBinSelectionChange();
  }

  onRoseSelectAllChange(event: any): void {
    const checked = !!event?.checked;
    this.userExplicitlyClearedRoseBins = !checked;
    this.selectedRoseBins = checked ? [...this.availableRoseBins] : [];
    this.validRoseBinsForRange = (this.selectedRoseBins || []).filter((b) =>
      this.availableRoseBins.includes(b)
    );
    if (this.selectedRoseBins.length === 0) {
      this.cleanupRoseCharts();
    } else {
      this.midpolar();
    }
  }

  getRoseGridClass(): string {
    const count = this.validRoseBinsForRange ? this.validRoseBinsForRange.length : 0;
    if (count === 1) return 'count-1';
    if (count === 2) return 'count-2';
    if (count === 3) return 'count-3';
    if (count === 4) return 'count-4';
    return 'count-many';
  }

  selectAllRoseBins(): void {
    this.userExplicitlyClearedRoseBins = false;
    this.selectedRoseBins = [...this.availableRoseBins];
    this.validRoseBinsForRange = [...this.availableRoseBins];
    this.midpolar();
  }

  clearAllRoseBins(): void {
    this.userExplicitlyClearedRoseBins = true;
    this.selectedRoseBins = [];
    this.validRoseBinsForRange = [];
    this.cleanupRoseCharts();
  }

  onRoseBinSelectionChange(): void {
    if (this.selectedRoseBins && this.selectedRoseBins.length > 0) {
      this.userExplicitlyClearedRoseBins = false;
      this.validRoseBinsForRange = (this.selectedRoseBins || []).filter((b) =>
        this.availableRoseBins.includes(b)
      );
      this.midpolar();
    } else {
      this.userExplicitlyClearedRoseBins = true;
      this.validRoseBinsForRange = [];
      this.cleanupRoseCharts();
    }
  }

  private cleanupRoseCharts(): void {
    this.chartInstances.forEach((chart) => {
      const dom = chart.getDom();
      if (dom && dom.id && dom.id.startsWith('midpolar')) {
        if (!chart.isDisposed()) {
          chart.dispose();
        }
      }
    });
    this.chartInstances = this.chartInstances.filter((c) => !c.isDisposed());
  }

  hasValidPolarData(bin: number, startDate?: string, endDate?: string): boolean {
    if (!this.fullData || this.fullData.length === 0) return false;
    const dateStart = startDate ? new Date(startDate) : null;
    const dateEnd = endDate ? new Date(endDate) : null;

    return this.fullData.some((entry) => {
      if (dateStart && dateEnd) {
        const localTime = this.toTimezoneDate(entry.date);
        if (localTime < dateStart || localTime > dateEnd) {
          return false;
        }
      }
      const spd = this.getBinValue(entry, bin, 'speed');
      const dir = this.getBinValue(entry, bin, 'direction');
      const validSpd =
        spd !== null && spd !== undefined && spd !== '' && !isNaN(parseFloat(spd));
      const validDir =
        dir !== null && dir !== undefined && dir !== '' && !isNaN(parseFloat(dir));
      return validSpd && validDir;
    });
  }

  updateAvailableRoseBins(): void {
    let startDate: string | undefined;
    let endDate: string | undefined;

    if (
      this.selectedPolarDateRange &&
      this.selectedPolarDateRange.length > 0 &&
      this.selectedPolarDateRange[0]
    ) {
      const start = this.selectedPolarDateRange[0];
      const end = this.selectedPolarDateRange[1] || this.selectedPolarDateRange[0];
      startDate = this.formatDateToYMD(start) + 'T00:00:00';
      endDate = this.formatDateToYMD(end) + 'T23:59:59';
    }

    const interval =
      typeof this.PolarSelectedInterVal === 'number'
        ? this.PolarSelectedInterVal
        : 60;

    this.availableRoseBins = this.availableBins.filter((b) => {
      if (startDate && endDate) {
        const grouped = this.groupByIntervalWithinDateRange(
          this.fullData,
          startDate,
          endDate,
          interval,
          b
        );
        const avg = this.computeAverages(grouped);
        return avg.length > 0;
      } else {
        return this.fullData.some((row) => {
          const spd = this.getBinValue(row, b, 'speed');
          const dir = this.getBinValue(row, b, 'direction');
          const spdNum = spd != null && spd !== '' ? parseFloat(spd) : NaN;
          const dirNum = dir != null && dir !== '' ? parseFloat(dir) : NaN;
          return !isNaN(spdNum) && !isNaN(dirNum);
        });
      }
    });

    this.availableRoseBinOptions = this.availableRoseBins.map((b) => ({
      label: `Bin ${b}`,
      value: b,
    }));

    if (this.selectedRoseBins && this.selectedRoseBins.length > 0) {
      this.selectedRoseBins = this.selectedRoseBins.filter((b) =>
        this.availableRoseBins.includes(b)
      );
    } else if (
      this.availableRoseBins.length > 0 &&
      !this.userExplicitlyClearedRoseBins
    ) {
      this.selectedRoseBins = [...this.availableRoseBins];
    }

    this.validRoseBinsForRange = (this.selectedRoseBins || []).filter((b) =>
      this.availableRoseBins.includes(b)
    );
  }

  onPercentagePresetChange(): void {
    if (this.selectedPercentagePreset !== 'custom') {
      this.percentageFlow = Number(this.selectedPercentagePreset);
    }
  }

  detectAvailableBins(): void {
    const binSet = new Set<number>();
    if (!this.fullData || this.fullData.length === 0) {
      this.availableBins = [];
      this.availableBinOptions = [];
      this.availableRoseBins = [];
      this.availableRoseBinOptions = [];
      this.selectedBins = [];
      this.selectedRoseBins = [];
      this.validRoseBinsForRange = [];
      return;
    }

    // 1. Inspect row-based bin columns (e.g., bin, bin_number, bin_no, bin_id, bin#)
    for (const row of this.fullData) {
      const rAny = row as any;
      const bVal =
        rAny["bin"] ??
        rAny["bin_number"] ??
        rAny["bin_no"] ??
        rAny["bin_id"] ??
        rAny["bin#"];
      if (bVal != null && bVal !== '') {
        const num = parseInt(bVal, 10);
        if (!isNaN(num) && num > 0) {
          binSet.add(num);
        }
      }
    }

    // 2. Inspect column-based bin patterns (e.g., bin_1_speed, speed_bin1, speed#1, etc.)
    const sampleRows = this.fullData.slice(0, Math.min(this.fullData.length, 100));
    for (const row of sampleRows) {
      Object.keys(row).forEach((key) => {
        const match = key.match(
          /^(?:bin_?(\d+)(?:_(?:speed|direction|spd|dir))?|(?:speed|direction|spd|dir)_?bin_?(\d+)|(?:speed|direction)#(\d+)|(?:speed|direction)_(\d+))$/i
        );
        if (match) {
          const num = parseInt(match[1] || match[2] || match[3] || match[4], 10);
          if (!isNaN(num) && num > 0) {
            binSet.add(num);
          }
        }
      });
    }

    // 3. Fallback for single-bin files (if no numbered bins found, check for speed/direction)
    if (binSet.size === 0) {
      const hasSpeedOrDir = this.fullData.some(
        (r: any) =>
          (r["speed"] != null && r["speed"] !== '') ||
          (r["direction"] != null && r["direction"] !== '')
      );
      if (hasSpeedOrDir) {
        binSet.add(1);
      }
    }

    // For line plots in analysis page, show ALL bins of the file even if they have null values
    this.availableBins = Array.from(binSet).sort((a, b) => a - b);
    this.availableBinOptions = this.availableBins.map((b) => ({
      label: `Bin ${b}`,
      value: b,
    }));

    this.updateAvailableRoseBins();

    // Auto-select all bins if switching files or first load
    const activeFileId = this.fullData[0]?.file_id;
    if (this.currentFileId !== activeFileId) {
      this.currentFileId = activeFileId;
      this.userExplicitlyClearedBins = false;
      this.userExplicitlyClearedRoseBins = false;
      this.selectedBins = [...this.availableBins];
      this.selectedRoseBins = [...this.availableRoseBins];
      this.validRoseBinsForRange = [...this.availableRoseBins];
    } else {
      // Retain previously selected bins that are still valid
      this.selectedBins = this.selectedBins.filter((b) =>
        this.availableBins.includes(b)
      );
      if (
        this.selectedBins.length === 0 &&
        this.availableBins.length > 0 &&
        !this.userExplicitlyClearedBins
      ) {
        this.selectedBins = [...this.availableBins];
      }
      this.selectedRoseBins = this.selectedRoseBins.filter((b) =>
        this.availableRoseBins.includes(b)
      );
      if (
        this.selectedRoseBins.length === 0 &&
        this.availableRoseBins.length > 0 &&
        !this.userExplicitlyClearedRoseBins
      ) {
        this.selectedRoseBins = [...this.availableRoseBins];
      }
      this.validRoseBinsForRange = (this.selectedRoseBins || []).filter((b) =>
        this.availableRoseBins.includes(b)
      );
    }

    this.initBinColors();
  }

  initBinColors(): void {
    this.availableBins.forEach((b, index) => {
      if (!this.binColors[b]) {
        this.binColors[b] = this.defaultBinPalette[index % this.defaultBinPalette.length];
      }
    });
  }

  getBinColor(bin: number): string {
    if (!this.binColors[bin]) {
      const idx = this.availableBins.indexOf(bin);
      const paletteIdx = idx >= 0 ? idx : bin - 1;
      this.binColors[bin] = this.defaultBinPalette[Math.abs(paletteIdx) % this.defaultBinPalette.length];
    }
    return this.binColors[bin];
  }

  onBinColorChange(bin: number, event: any): void {
    const color = event?.value ?? event;
    if (color && typeof color === 'string') {
      this.binColors[bin] = color;
    }
    this.loadChart();
  }

  detectVrsFile(): void {
    const currentFileId = this.selectedFiles?.[0]?.file_id || this.fileID;
    let currentFileName = '';
    let currentFileType = '';

    if (this.files_list && this.files_list.length > 0) {
      for (const folder of this.files_list) {
        const match = (folder.files || []).find((f: any) => f.file_id === currentFileId);
        if (match) {
          currentFileName = match.file_name || '';
          currentFileType = ((match as any).type || '').toLowerCase();
          break;
        }
      }
    }

    if (!currentFileName) {
      currentFileName =
        this.selectedFiles?.[0]?.file_name ||
        this.fullData?.[0]?.file_name ||
        this.opened_file ||
        '';
    }

    const rowType = (
      (this.fullData?.[0] as any)?.type ||
      currentFileType ||
      ''
    ).toLowerCase();

    const sampleRow = this.fullData?.[0] || {};
    const keys = Object.keys(sampleRow);
    const hasAnalog = keys.some((k) => k.toLowerCase().includes('analog'));
    const hasVrsBin = keys.some((k) => /^bin_\d+_speed$/i.test(k) || /^speed#\d+/i.test(k));
    const hasManyBins = Boolean(this.availableBins && this.availableBins.length > 10);

    this.isVrs =
      rowType === 'vrs' ||
      currentFileName.toLowerCase().includes('vrs') ||
      hasAnalog ||
      (hasVrsBin && keys.length > 30) ||
      hasManyBins;

    this.cdr.detectChanges();
  }

  toggleBinColorPalette(event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.showBinColorPalette = !this.showBinColorPalette;
  }

  closeBinColorPalette(): void {
    this.showBinColorPalette = false;
  }

  resetBinColors(): void {
    this.availableBins.forEach((b, index) => {
      this.binColors[b] = this.defaultBinPalette[index % this.defaultBinPalette.length];
    });
    this.loadChart();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.showBinColorPalette) return;
    const target = event.target as HTMLElement;
    if (!target) return;
    const path = event.composedPath ? event.composedPath() : [];
    const isInside =
      (target.closest && (
        target.closest('.bin-palette-container') ||
        target.closest('.p-colorpicker-panel') ||
        target.closest('.p-colorpicker') ||
        target.closest('.p-colorpicker-overlay')
      )) ||
      path.some((el: any) =>
        el?.classList?.contains?.('p-colorpicker-panel') ||
        el?.classList?.contains?.('p-colorpicker') ||
        el?.classList?.contains?.('p-colorpicker-overlay') ||
        el?.classList?.contains?.('bin-palette-container')
      );
    if (!isInside) {
      this.showBinColorPalette = false;
    }
  }

  onBinSelectionChange(): void {
    if (this.selectedBins && this.selectedBins.length > 0) {
      this.userExplicitlyClearedBins = false;
      if (!this.selectedBins.includes(this.activeProcessBin)) {
        this.activeProcessBin = this.selectedBins[0];
      }
    } else {
      this.userExplicitlyClearedBins = true;
    }
    this.loadChart();
  }

  onProcessBinChange(newBin: any): void {
    const b = parseInt(newBin, 10);
    if (!isNaN(b)) {
      this.activeProcessBin = b;
      this.filterTableForActiveBin();
      this.cdr.detectChanges();
    }
  }

  getBinValue(row: any, bin: number, type: 'speed' | 'direction'): any {
    if (!row) return null;
    const r = row as any;

    // 1. If row-based bins
    const rBin = r['bin'] ?? r['bin_number'] ?? r['bin_no'] ?? r['bin_id'] ?? r['bin#'];
    if (rBin != null && parseInt(rBin, 10) === bin) {
      return type === 'speed' ? r['speed'] : r['direction'];
    }

    // 2. Column-based bins
    if (type === 'speed') {
      const candidates = [
        `bin_${bin}_speed`,
        `bin${bin}_speed`,
        `speed_bin_${bin}`,
        `speed_bin${bin}`,
        `speed#${bin}`,
        `speed_${bin}`,
        `bin_${bin}_spd`,
        `bin${bin}_spd`,
        `spd_bin_${bin}`,
        `spd_bin${bin}`,
        `spd#${bin}`,
        `spd_${bin}`
      ];
      for (const k of candidates) {
        if (r[k] !== undefined && r[k] !== null && r[k] !== '') {
          return r[k];
        }
      }
      const foundKey = Object.keys(r).find((k) => {
        const lk = k.toLowerCase().replace(/[\s_-]+/g, '');
        return lk === `bin${bin}speed` || lk === `speedbin${bin}` || lk === `bin${bin}spd` || lk === `spdbin${bin}`;
      });
      if (foundKey && r[foundKey] !== undefined && r[foundKey] !== null && r[foundKey] !== '') {
        return r[foundKey];
      }
      if (bin === 1 && r['speed'] !== undefined && r['speed'] !== null && r['speed'] !== '') {
        return r['speed'];
      }
    } else {
      const candidates = [
        `bin_${bin}_direction`,
        `bin${bin}_direction`,
        `direction_bin_${bin}`,
        `direction_bin${bin}`,
        `direction#${bin}`,
        `direction_${bin}`,
        `bin_${bin}_dir`,
        `bin${bin}_dir`,
        `dir_bin_${bin}`,
        `dir_bin${bin}`,
        `dir#${bin}`,
        `dir_${bin}`
      ];
      for (const k of candidates) {
        if (r[k] !== undefined && r[k] !== null && r[k] !== '') {
          return r[k];
        }
      }
      const foundKey = Object.keys(r).find((k) => {
        const lk = k.toLowerCase().replace(/[\s_-]+/g, '');
        return lk === `bin${bin}direction` || lk === `directionbin${bin}` || lk === `bin${bin}dir` || lk === `dirbin${bin}`;
      });
      if (foundKey && r[foundKey] !== undefined && r[foundKey] !== null && r[foundKey] !== '') {
        return r[foundKey];
      }
      if (bin === 1 && r['direction'] !== undefined && r['direction'] !== null && r['direction'] !== '') {
        return r['direction'];
      }
    }
    return null;
  }

  formatChartTooltip(params: any): string {
    if (!params || !params.length) return '';
    const first = params[0];
    const rawDate = first.data?.value ? first.data.value[0] : (Array.isArray(first.data) ? first.data[0] : '');
    let formattedDate = rawDate;
    try {
      if (rawDate) {
        formattedDate = formatDate(new Date(rawDate), this.dateFormat || 'yyyy-MM-dd HH:mm:ss', 'en-US', this.timezone);
      }
    } catch (e) {
      formattedDate = rawDate;
    }

    let tooltip = `<div style="padding: 2px 4px; font-size: 12px; line-height: 1.5;">`;
    tooltip += `<div><b>Timestamp:</b> ${formattedDate}</div>`;

    params.forEach((item: any) => {
      const dataObj = item.data;
      const binNum = dataObj?.binNumber;
      const val = dataObj?.value ? dataObj.value[1] : (Array.isArray(dataObj) ? dataObj[1] : item.value);
      if (val == null || isNaN(val)) return;

      const seriesName = item.seriesName || 'Value';
      let unit = '';
      if (seriesName.toLowerCase().includes('speed')) {
        unit = this.units?.currentSpeed || this.fullData?.[0]?.current_speed_unit_to || 'm/s';
      } else if (seriesName.toLowerCase().includes('direction')) {
        unit = this.units?.currentDirection || this.fullData?.[0]?.current_direction_unit_to || '°';
      } else if (seriesName.toLowerCase().includes('water level') || seriesName.toLowerCase().includes('tide') || seriesName.toLowerCase().includes('pressure')) {
        unit = this.units?.waterLevel || this.fullData?.[0]?.water_level_unit_to || 'm';
      }

      tooltip += `<div style="margin-top: 4px; border-top: 1px solid rgba(128,128,128,0.2); padding-top: 2px;">`;
      if (binNum != null) {
        tooltip += `<div><b>Bin:</b> ${binNum}</div>`;
      }
      tooltip += `<div><span style="display:inline-block;margin-right:5px;border-radius:10px;width:9px;height:9px;background-color:${item.color};"></span><b>Parameter:</b> ${seriesName}</div>`;
      tooltip += `<div><b>Value:</b> ${val} ${unit}</div>`;
      tooltip += `</div>`;
    });

    tooltip += `</div>`;
    return tooltip;
  }

  processSelectedBins(): void {
    if (!this.selectedBins || this.selectedBins.length === 0) {
      this.toast.warning('Please select at least one bin to process.', 'Warning');
      return;
    }
    const fileId = this.fullData?.[0]?.file_id;
    if (!fileId) {
      this.toast.warning('No file loaded to process.', 'Warning');
      return;
    }

    const payload = {
      file_id: fileId,
      percentage_flow: this.percentageFlow || 50,
      selected_bins: this.selectedBins,
    };

    this.isProcessing = true;
    this.http.post(`${this.baseUrl}/process_file`, payload).subscribe({
      next: (res: any) => {
        this.isProcessing = false;
        this.toast.success(
          `Processed ${this.percentageFlow}% flow for bins: ${this.selectedBins.join(', ')}`,
          'Success'
        );
        this.open_file(fileId);
      },
      error: (err: any) => {
        this.isProcessing = false;
        console.error('Error processing bins:', err);
        this.toast.error('Failed to process flow for selected bins.', 'Error');
      },
    });
  }

  open_file(file_id: number) {
    this.loading = true;
    this.fileID = file_id;
    this.isVrs = false;
    this.showBinColorPalette = false;
    this.availableBins = [];
    this.availableBinOptions = [];
    this.selectedBins = [];
    this.selectedRoseBins = [];
    this.spectrogramDateRange = [];
    this.selectedSpectrogramBins = [];
    this.spectrogramStats = null;
    this.spectrogramMinColor = null;
    this.spectrogramMaxColor = null;
    this.spectrogramAppliedMinColor = null;
    this.spectrogramAppliedMaxColor = null;
    this.spectrogramAutoColor = true;

    // Reset Progressive Vector State
    this.stopPvdAnimTimer();
    this.pvdIsPlaying = false;
    this.pvdDateRange = [];
    this.pvdPrecomputedPoints = [];
    this.pvdSummary = null;
    this.pvdAnimIndex = 0;
    this.pvdCurrentPoint = null;

    // Clear all data and state before fetching
    this.fullData = [];
    this.waveData = [];
    this.waveMeta = null;
    this.waveBurstOptions = [];
    this.selectedWaveBurstIndex = 0;
    this.main_table = [];
    this.totalRecords = 0;
    this.selectedPointId = null;
    this.changedRows.clear();
    this.units = {
      waterLevel: '',
      currentSpeed: '',
      currentDirection: '',
      battery: '',
      depth: '',
      latandlong: '',
      datetime: '',
    };
    // Reset virtual scroller position if available
    if (this.table?.resetScrollTop) {
      this.table.resetScrollTop();
    }
    // Update the view to reflect cleared state
    this.cdr.detectChanges();

    this.cleanupCharts();

    // Reset chart instances
    this.tideChartInstance = undefined;
    this.midChartInstance = undefined;

    const selectedMeta = this.getSelectedFileMeta();
    if (selectedMeta?.has_wave_data) {
      this.http.get(`${this.baseUrl}get_wave_data/${file_id}`).subscribe({
        next: (waveRes: any) => {
          this.waveMeta = waveRes?.meta || null;
          this.waveData = Array.isArray(waveRes?.data) ? waveRes.data : [];
          this.waveBurstOptions = this.waveData
            .map((w, idx) => ({ w, idx }))
            .filter(({ w }) => Array.isArray(w?.frequency_bins) && w.frequency_bins.length > 0)
            .map(({ w, idx }) => {
              let dtLabel = String(w.datetime || `Burst #${idx + 1}`);
              try {
                dtLabel = formatDate(
                  new Date(w.datetime),
                  this.dateFormat || 'yyyy-MM-dd HH:mm:ss',
                  'en-US',
                  this.timezone,
                );
              } catch {}
              return {
                label: `${dtLabel} (Hm0: ${w.hm0 ?? '—'})`,
                value: idx,
              };
            });
          if (this.waveBurstOptions.length > 0) {
            this.selectedWaveBurstIndex = this.waveBurstOptions[0].value;
          }
          if (
            this.plot?.cname === 'Wave Height & Period' ||
            this.plot?.cname === 'Wave Direction & Spread' ||
            this.plot?.cname === 'Wave Energy Spectrum'
          ) {
            this.loadChart();
          }
        },
        error: () => {
          this.waveData = [];
          this.waveBurstOptions = [];
        },
      });
    }

    this.http
      .get(
        `${this.baseUrl}${this.isProcessedData ? 'get_processed_data' : 'fetch_data_by_file'
        }/${file_id}`
      )
      .subscribe({
        next: (response: any) => {
          this.fullData = [];
          setTimeout(() => {
            this.fullData = response;
            this.detectAvailableBins();
            this.detectVrsFile();
            // Fast sort verification (data is pre-sorted ORDER BY date ASC from backend)
            if (
              this.fullData.length > 1 &&
              this.fullData[0].date > this.fullData[this.fullData.length - 1].date
            ) {
              this.fullData.sort((a, b) =>
                a.date < b.date ? -1 : a.date > b.date ? 1 : 0
              );
            }
            this.totalRecords = this.fullData.length;

            if (this.fullData.length > 0) {
              // Set Units FIRST before detectSpectrogramParams so dropdown labels have user-configured units
              this.units.battery = this.fullData[0].battery_unit_to;
              this.units.currentDirection =
                this.fullData[0].current_direction_unit_to;
              this.units.currentSpeed = this.fullData[0].current_speed_unit_to;
              this.units.depth = this.fullData[0].depth_unit_to;
              this.units.waterLevel = this.fullData[0].water_level_unit_to;
              this.units.latandlong = this.fullData[0].coord_unit_to;
            }

            // Detect Spectrogram params and date range with correct units
            this.detectSpectrogramParams();

            // Load initial page of data
            this.loadData({ first: 0, rows: 20 });
            if (this.fullData.length > 0) {
              // Set default date range to 1 day from the first data point
              const firstDate = new Date(this.fullData[0].date);
              const endDate = new Date(firstDate);
              endDate.setDate(endDate.getDate() + 1);
              this.selectedPolarDateRange = [firstDate, endDate];
              this.ngZone.runOutsideAngular(() => {
                this.loadChart();
              });
            }
          }, 100);
        },
        error: (error) => {
          console.error('Error fetching data:', error);
          this.toast.error('Failed to load data');
          this.loading = false;
        },
      });
  }

  getFileClass(fileName: string, file_id: number): string {
    // Check if file is selected based on both file_name and file_id
    const isSelected = this.selectedFiles.some(
      (file) => file.file_name === fileName && file.file_id === file_id
    );
    return isSelected ? 'file-item_active' : 'file-item';
    // }
  }

  ngAfterViewInit(): void {
    this.loadChart();
  }

  loadChart() {
    // Ensure cleanup of existing charts
    this.cleanupCharts();
    // Wait for DOM to be ready
    setTimeout(() => {
      switch (this.plot.cname) {
        case 'Single Axis':
          this.Tide();
          this.currentSpeed();
          this.currentDirection();
          break;
        case 'Dual Axis':
          this.currentSpeedAndDirection();
          break;
        case 'Tri Axis':
          this.midSpeedDirection();
          break;
        case 'Rose Plot':
          this.updateAvailableRoseBins();
          if (
            !this.userExplicitlyClearedRoseBins &&
            (!this.selectedRoseBins || this.selectedRoseBins.length === 0)
          ) {
            this.selectedRoseBins = [...this.availableRoseBins];
            this.validRoseBinsForRange = [...this.availableRoseBins];
          }
          this.midpolar();
          break;
        case 'Spectrogram':
          this.detectSpectrogramParams();
          this.renderSpectrogram();
          break;
        case 'Progressive Vector':
          this.initProgressiveVector();
          this.renderProgressiveVector();
          break;
        case 'Wave Height & Period':
          this.renderWaveHeightPeriodChart();
          break;
        case 'Wave Direction & Spread':
          this.renderWaveDirectionChart();
          break;
        case 'Wave Energy Spectrum':
          this.renderWaveSpectrumChart();
          break;
      }
      this.loading = false;
    }, 100);
  }

  subscribeToThemeChanges(): void {
    this.themeService.currentTheme$.subscribe(() => {
      this.Tide();
      this.currentSpeed();
      this.currentDirection();
      this.currentSpeedAndDirection();
      this.midSpeedDirection();
      this.midpolar();
      if (this.plot?.cname === 'Spectrogram') {
        this.renderSpectrogram();
      }
      if (this.plot?.cname === 'Progressive Vector') {
        this.renderProgressiveVector();
      }
    });
  }

  private cleanupCharts() {
    this.stopPvdAnimTimer();
    this.pvdIsPlaying = false;
    if (this.pvdChartInstance && !this.pvdChartInstance.isDisposed()) {
      this.pvdChartInstance.dispose();
      this.pvdChartInstance = undefined;
    }

    // Dispose of all chart instances
    this.chartInstances.forEach((chart) => {
      if (chart && !chart.isDisposed()) {
        chart.dispose();
      }
    });
    this.chartInstances = [];

    // Dispose of specific chart instances
    if (this.tideChartInstance && !this.tideChartInstance.isDisposed()) {
      this.tideChartInstance.dispose();
    }
    if (this.midChartInstance && !this.midChartInstance.isDisposed()) {
      this.midChartInstance.dispose();
    }
    if (this.spectrogramInstance && !this.spectrogramInstance.isDisposed()) {
      this.spectrogramInstance.dispose();
      this.spectrogramInstance = undefined;
    }

    // Disconnect all resize observers
    this.resizeObservers.forEach((observer) => observer.disconnect());
    this.resizeObservers = [];
  }

  private setupResizeObserver(element: HTMLElement, chart: EChartsType) {
    const observer = new ResizeObserver(() => {
      if (!chart.isDisposed()) {
        chart.resize();
      }
    });
    observer.observe(element);
    this.resizeObservers.push(observer);
  }

  private addChartInstance(chart: EChartsType, element: HTMLElement) {
    this.chartInstances.push(chart);
    this.setupResizeObserver(element, chart);
    return chart;
  }

  updateValue(item: any, field: string, value: string) {
    item[field] = value;
  }

  formatValue(value: any): string {
    const num = parseFloat(value);
    return isNaN(num) ? '' : num.toFixed(4);
  }

  onUpdateClick() {
    // Find all newly added rows and edited rows
    const newRows = this.main_table.filter((row) => row.isNewRow);
    const changedRows = this.main_table.filter(
      (row) => this.changedRows.has(row.id) && !row.isNewRow
    );

    if (newRows.length === 0 && changedRows.length === 0) {
      this.toast.info('No changes to update');
      return;
    }

    // Only validate the rows that are being added or updated
    const rowsToValidate = [...newRows, ...changedRows];
    const invalidRows = rowsToValidate.filter((row) => {
      const spd = this.getBinValue(row, this.activeProcessBin, 'speed') ?? row.speed;
      const dir = this.getBinValue(row, this.activeProcessBin, 'direction') ?? row.direction;
      const prs = this.getWaterLevelValue(row);

      const isSpdEmpty = spd === '' || spd == null || isNaN(parseFloat(spd));
      const isDirEmpty = dir === '' || dir == null || isNaN(parseFloat(dir));
      const isPrsEmpty = prs === '' || prs == null || isNaN(parseFloat(prs));

      return isSpdEmpty || isDirEmpty || isPrsEmpty;
    });

    if (invalidRows.length > 0) {
      this.toast.error('Please fill all fields before updating');
      return;
    }

    this.loading = true;

    const sourceUnits: { [key: string]: string } = {
      waterLevel: this.main_table[0].water_level_unit,
      currentSpeed: this.main_table[0].current_speed_unit,
      currentDirection: this.main_table[0].current_direction_unit,
      battery: this.main_table[0].battery_unit,
      depth: this.main_table[0].depth_unit,
    };

    // Create the payload
    let promises: Promise<any>[] = [];

    // Handle new rows
    if (newRows.length > 0) {
      // Check for units conversion
      const unitsMatch = Object.keys(this.units)
        .filter(
          (key) => !['datetime', 'battery', 'latandlong', 'depth'].includes(key)
        )
        .every((key) => this.units[key] === sourceUnits[key]);

      const newRowsPromises = newRows.map((newRow) => {
        const date = this.parseDateValue(newRow.date) || new Date(newRow.date);
        let timeString = '';
        try {
          timeString = formatDate(date, 'HH:mm:ss', 'en-US', this.timezone);
        } catch {
          const hours = date.getHours().toString().padStart(2, '0');
          const minutes = date.getMinutes().toString().padStart(2, '0');
          const seconds = date.getSeconds().toString().padStart(2, '0');
          timeString = `${hours}:${minutes}:${seconds}`;
        }

        const spdRaw = this.getBinValue(newRow, this.activeProcessBin, 'speed') ?? newRow.speed;
        const dirRaw = this.getBinValue(newRow, this.activeProcessBin, 'direction') ?? newRow.direction;
        const prsRaw = newRow.pressure;

        let spdVal = parseFloat(spdRaw);
        let dirVal = parseFloat(dirRaw);
        let prsVal = parseFloat(prsRaw);

        if (sourceUnits['currentSpeed'] !== this.units['currentSpeed'] && !isNaN(spdVal)) {
          spdVal = this.convertValues(spdVal, sourceUnits['currentSpeed'], this.units['currentSpeed']);
        }
        if (sourceUnits['currentDirection'] !== this.units['currentDirection'] && !isNaN(dirVal)) {
          dirVal = this.convertValues(dirVal, sourceUnits['currentDirection'], this.units['currentDirection']);
        }
        if (sourceUnits['waterLevel'] !== this.units['waterLevel'] && !isNaN(prsVal)) {
          prsVal = this.convertValues(prsVal, sourceUnits['waterLevel'], this.units['waterLevel']);
        }

        const existingType =
          (newRow as any)['type'] ||
          (this.fullData?.find((r: any) => r['type']) as any)?.['type'] ||
          (this.main_table?.find((r: any) => r['type']) as any)?.['type'] ||
          '';

        const hasMultipleBins = this.availableBins && this.availableBins.length > 1;
        const newRowPayload: any = {
          id: newRow.id,
          file_id: newRow.file_id,
          date: newRow.date,
          datetime: newRow.date,
          timestamp: newRow.date,
          time: timeString,
          bin_number: this.activeProcessBin,
          tide: prsVal,
          pressure: prsVal,
          type: existingType,
        };

        if (hasMultipleBins) {
          newRowPayload[`bin_${this.activeProcessBin}_speed`] = spdVal;
          newRowPayload[`bin_${this.activeProcessBin}_direction`] = dirVal;
        } else {
          newRowPayload.speed = spdVal;
          newRowPayload.direction = dirVal;
        }

        return this.http
          .post(`${this.baseUrl}addNewRow`, newRowPayload)
          .toPromise();
      });
      promises.push(...newRowsPromises);
    }

    // Handle updated rows
    if (changedRows.length > 0) {
      // Check for units conversion
      const unitsMatch = Object.keys(this.units)
        .filter(
          (key) => !['datetime', 'battery', 'latandlong', 'depth'].includes(key)
        )
        .every((key) => this.units[key] === sourceUnits[key]);

      const updatePayload = changedRows.map((row) => {
        const spdRaw = this.getBinValue(row, this.activeProcessBin, 'speed') ?? row.speed;
        const dirRaw = this.getBinValue(row, this.activeProcessBin, 'direction') ?? row.direction;
        const prsRaw = row.pressure;

        let spdVal = parseFloat(spdRaw);
        let dirVal = parseFloat(dirRaw);
        let prsVal = parseFloat(prsRaw);

        if (sourceUnits['currentSpeed'] !== this.units['currentSpeed'] && !isNaN(spdVal)) {
          spdVal = this.convertValues(spdVal, sourceUnits['currentSpeed'], this.units['currentSpeed']);
        }
        if (sourceUnits['currentDirection'] !== this.units['currentDirection'] && !isNaN(dirVal)) {
          dirVal = this.convertValues(dirVal, sourceUnits['currentDirection'], this.units['currentDirection']);
        }
        if (sourceUnits['waterLevel'] !== this.units['waterLevel'] && !isNaN(prsVal)) {
          prsVal = this.convertValues(prsVal, sourceUnits['waterLevel'], this.units['waterLevel']);
        }

        const hasMultipleBins = this.availableBins && this.availableBins.length > 1;
        const rowPayload: any = {
          id: row.id,
          file_id: row.file_id,
          bin_number: this.activeProcessBin,
          pressure: prsVal,
          tide: prsVal,
        };

        if (hasMultipleBins) {
          rowPayload[`bin_${this.activeProcessBin}_speed`] = spdVal;
          rowPayload[`bin_${this.activeProcessBin}_direction`] = dirVal;
        } else {
          rowPayload.speed = spdVal;
          rowPayload.direction = dirVal;
        }

        return rowPayload;
      });

      const updatePromise = this.http
        .put(`${this.baseUrl}updateData`, updatePayload)
        .toPromise()
        .catch((error) => {
          console.error('Failed to update rows:', error);
          throw error;
        });

      promises.push(updatePromise);
    }

    // Process all promises
    if (promises.length > 0) {
      Promise.all(promises)
        .then(() => {
          this.toast.success('Data updated successfully');
          this.changedRows.clear(); // Reset tracked changes
          // Refresh the data
          this.open_file(this.selectedFiles[0].file_id);
          this.visible = false;
        })
        .catch((error) => {
          console.error('Error updating data:', error);
          this.toast.error('Failed to update data');
        })
        .finally(() => {
          this.loading = false;
        });
    } else {
      this.toast.info('No changes to update');
      this.loading = false;
    }
  }

  parseDateValue(val: any): Date | null {
    if (!val) return null;
    if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
    if (typeof val === 'number') return new Date(val);
    const str = String(val).trim();
    if (!str) return null;

    // 1. dd MMM yyyy (e.g. 03 Jan 2024 21:03:50 or 3 Jan 2024 21:03)
    const ddMmmPattern = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
    let m = str.match(ddMmmPattern);
    if (m) {
      const d = new Date(str);
      if (!isNaN(d.getTime())) return d;
    }

    // 2. ISO or standard YYYY-MM-DD
    const ymdPattern = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d+))?)?)?(Z|[+-]\d{2}:?\d{2})?$/;
    m = str.match(ymdPattern);
    if (m) {
      const d = new Date(str);
      if (!isNaN(d.getTime())) return d;
    }

    // 3. DD-MM-YYYY or DD/MM/YYYY
    const dmyPattern = /^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/;
    m = str.match(dmyPattern);
    if (m) {
      const day = parseInt(m[1], 10);
      const month = parseInt(m[2], 10) - 1;
      const year = parseInt(m[3], 10);
      const h = m[4] ? parseInt(m[4], 10) : 0;
      const min = m[5] ? parseInt(m[5], 10) : 0;
      const s = m[6] ? parseInt(m[6], 10) : 0;
      const d = new Date(year, month, day, h, min, s);
      if (!isNaN(d.getTime())) return d;
    }

    const fallback = new Date(str);
    return isNaN(fallback.getTime()) ? null : fallback;
  }

  interpolateNum(v1: any, v2: any, decimals: number = 3): string {
    const n1 = v1 !== null && v1 !== undefined && v1 !== '' ? parseFloat(v1) : NaN;
    const n2 = v2 !== null && v2 !== undefined && v2 !== '' ? parseFloat(v2) : NaN;
    if (!isNaN(n1) && !isNaN(n2)) {
      return ((n1 + n2) / 2).toFixed(decimals);
    } else if (!isNaN(n1)) {
      return n1.toFixed(decimals);
    } else if (!isNaN(n2)) {
      return n2.toFixed(decimals);
    }
    return '0';
  }

  interpolateDirection(d1Raw: any, d2Raw: any): string {
    const d1 = d1Raw !== null && d1Raw !== undefined && d1Raw !== '' ? parseFloat(d1Raw) : NaN;
    const d2 = d2Raw !== null && d2Raw !== undefined && d2Raw !== '' ? parseFloat(d2Raw) : NaN;
    if (!isNaN(d1) && !isNaN(d2)) {
      const diff = ((d2 - d1 + 540) % 360) - 180;
      let mid = d1 + diff * 0.5;
      mid = ((mid % 360) + 360) % 360;
      return mid.toFixed(2);
    } else if (!isNaN(d1)) {
      return ((d1 % 360 + 360) % 360).toFixed(2);
    } else if (!isNaN(d2)) {
      return ((d2 % 360 + 360) % 360).toFixed(2);
    }
    return '0';
  }

  addRowBelow(item: any) {
    const currentIndex = this.main_table.findIndex((row) => row.id === item.id);
    if (currentIndex !== -1) {
      // 1. Parse current row timestamp
      const currentDate = this.parseDateValue(item.date) || new Date();
      const currentTime = currentDate.getTime();

      // 2. Find the next row strictly after this row in the timeline
      let nextTime: number | null = null;
      let nextRow: any = null;
      for (let i = currentIndex + 1; i < this.main_table.length; i++) {
        const d = this.parseDateValue(this.main_table[i].date);
        if (d && d.getTime() > currentTime) {
          nextTime = d.getTime();
          nextRow = this.main_table[i];
          break;
        }
      }

      // 3. Calculate in-between timestamp considering all date/time components (year, month, day, hour, min, sec)
      let newDate: Date;
      if (nextTime !== null && nextTime > currentTime) {
        // Calculate exact in-between midpoint
        const midMs = Math.round(currentTime + (nextTime - currentTime) / 2);
        newDate = new Date(midMs);
      } else {
        // Last row or no strictly greater subsequent row: determine interval from previous rows
        let prevInterval: number | null = null;
        for (let i = currentIndex - 1; i >= 0; i--) {
          const d = this.parseDateValue(this.main_table[i].date);
          if (d && currentTime > d.getTime()) {
            prevInterval = currentTime - d.getTime();
            break;
          }
        }
        const step = prevInterval && prevInterval > 0 ? prevInterval : (60 * 1000); // default to 1 min
        newDate = new Date(currentTime + step);
      }

      // Keep ISO timestamp with UTC
      const formattedDate = newDate.toISOString();

      let timeString = '';
      try {
        timeString = formatDate(newDate, 'HH:mm:ss', 'en-US', this.timezone);
      } catch {
        timeString = formattedDate.split('T')[1]?.split('.')[0] || '';
      }

      // Generate a unique ID for the new row
      const maxId = Math.max(
        0,
        ...this.fullData.map((row) => row.id || 0),
        ...this.main_table.map((row) => row.id || 0)
      );
      const newId = maxId + 1;

      // 4. Calculate interpolated speed, direction, and water level from adjacent rows
      const spd1 = this.getBinValue(item, this.activeProcessBin, 'speed') ?? item.speed;
      const spd2 = nextRow ? (this.getBinValue(nextRow, this.activeProcessBin, 'speed') ?? nextRow.speed) : null;
      const newSpeed = this.interpolateNum(spd1, spd2, 3);

      const dir1 = this.getBinValue(item, this.activeProcessBin, 'direction') ?? item.direction;
      const dir2 = nextRow ? (this.getBinValue(nextRow, this.activeProcessBin, 'direction') ?? nextRow.direction) : null;
      const newDirection = this.interpolateDirection(dir1, dir2);

      const prs1 = this.getWaterLevelValue(item);
      const prs2 = nextRow ? this.getWaterLevelValue(nextRow) : null;
      const newPressure = this.interpolateNum(prs1, prs2, 4);

      const newRow: ApiData = {
        id: newId,
        date: formattedDate,
        speed: newSpeed,
        direction: newDirection,
        pressure: newPressure,
        file_id: item.file_id,
        file_name: item.file_name,
        battery: item.battery ?? '',
        dept: item.dept ?? item.depth ?? '',
        high_water_level: 0,
        lat: item.lat ?? '',
        lon: item.lon ?? '',
        station_id: item.station_id || item.station || '',
        time: timeString,
        isNewRow: true,
        water_level_unit: item.water_level_unit,
        current_speed_unit: item.current_speed_unit,
        current_direction_unit: item.current_direction_unit,
        battery_unit: item.battery_unit,
        depth_unit: item.depth_unit,
        coord_unit: '',
        water_level_unit_to: '',
        current_speed_unit_to: '',
        current_direction_unit_to: '',
        battery_unit_to: '',
        depth_unit_to: '',
        coord_unit_to: '',
      };
      const existingRowType =
        item['type'] ||
        (this.fullData?.find((r: any) => r['type']) as any)?.['type'] ||
        (this.main_table?.find((r: any) => r['type']) as any)?.['type'] ||
        '';
      (newRow as any).type = existingRowType;
      (newRow as any).bin = this.activeProcessBin;
      (newRow as any).bin_number = this.activeProcessBin;
      (newRow as any).water_level = newPressure;
      (newRow as any).tide = newPressure;
      (newRow as any)[`bin_${this.activeProcessBin}_speed`] = newSpeed;
      (newRow as any)[`bin${this.activeProcessBin}_speed`] = newSpeed;
      (newRow as any)[`speed_bin_${this.activeProcessBin}`] = newSpeed;
      (newRow as any)[`speed_bin${this.activeProcessBin}`] = newSpeed;
      (newRow as any)[`bin_${this.activeProcessBin}_direction`] = newDirection;
      (newRow as any)[`bin${this.activeProcessBin}_direction`] = newDirection;
      (newRow as any)[`direction_bin_${this.activeProcessBin}`] = newDirection;
      (newRow as any)[`direction_bin${this.activeProcessBin}`] = newDirection;

      if (this.availableBins && this.availableBins.length > 0) {
        this.availableBins.forEach((b) => {
          if (b === this.activeProcessBin) {
            (newRow as any)[`bin_${b}_speed`] = newSpeed;
            (newRow as any)[`bin${b}_speed`] = newSpeed;
            (newRow as any)[`speed_bin_${b}`] = newSpeed;
            (newRow as any)[`speed_bin${b}`] = newSpeed;
            (newRow as any)[`bin_${b}_direction`] = newDirection;
            (newRow as any)[`bin${b}_direction`] = newDirection;
            (newRow as any)[`direction_bin_${b}`] = newDirection;
            (newRow as any)[`direction_bin${b}`] = newDirection;
          } else {
            const bSpd1 = this.getBinValue(item, b, 'speed');
            const bSpd2 = nextRow ? this.getBinValue(nextRow, b, 'speed') : null;
            const bSpd = this.interpolateNum(bSpd1, bSpd2, 3);

            const bDir1 = this.getBinValue(item, b, 'direction');
            const bDir2 = nextRow ? this.getBinValue(nextRow, b, 'direction') : null;
            const bDir = this.interpolateDirection(bDir1, bDir2);

            (newRow as any)[`bin_${b}_speed`] = bSpd;
            (newRow as any)[`bin${b}_speed`] = bSpd;
            (newRow as any)[`speed_bin_${b}`] = bSpd;
            (newRow as any)[`speed_bin${b}`] = bSpd;
            (newRow as any)[`bin_${b}_direction`] = bDir;
            (newRow as any)[`bin${b}_direction`] = bDir;
            (newRow as any)[`direction_bin_${b}`] = bDir;
            (newRow as any)[`direction_bin${b}`] = bDir;
          }
        });
      }
      this.changedRows.add(newRow.id);
      this.main_table.splice(currentIndex + 1, 0, newRow);
      if (!this.fullData.includes(newRow)) {
        this.fullData.push(newRow);
      }

      // Sort safely by date in ascending order
      const sortByDate = (a: any, b: any) => {
        const ta = this.parseDateValue(a.date)?.getTime() || 0;
        const tb = this.parseDateValue(b.date)?.getTime() || 0;
        return ta - tb;
      };
      this.main_table.sort(sortByDate);
      this.fullData.sort(sortByDate);

      this.cdr.detectChanges();
    }
  }

  removeRow(item: ApiData) {
    if (this.main_table.length > 1) {
      const index = this.main_table.findIndex((row) => row.id === item.id);
      if (index !== -1) {
        this.main_table.splice(index, 1);
        const fullIndex = this.fullData.findIndex((row) => row.id === item.id);
        if (fullIndex !== -1) {
          this.fullData.splice(fullIndex, 1);
        }
        this.changedRows.delete(item.id);

        const sortByDate = (a: any, b: any) => {
          const ta = this.parseDateValue(a.date)?.getTime() || 0;
          const tb = this.parseDateValue(b.date)?.getTime() || 0;
          return ta - tb;
        };
        this.main_table.sort(sortByDate);
        this.fullData.sort(sortByDate);
        this.cdr.detectChanges();
      }
    } else {
      this.toast.warning('Cannot remove the last row');
    }
  }

  ngOnDestroy() {
    this.cleanupCharts();
    if (this.themeSubscription) {
      this.themeSubscription.disconnect();
    }
    this.themeChange$.complete();
  }

  filterTableForActiveBin(): void {
    if (!this.fullData || this.fullData.length === 0) {
      this.main_table = [];
      return;
    }
    const isRowBased = this.fullData.some(
      (r: any) => r['bin'] != null || r['bin_number'] != null
    );
    if (isRowBased) {
      this.main_table = this.fullData.filter((r: any) => {
        const b = parseInt(r['bin'] ?? r['bin_number'], 10);
        return isNaN(b) || b === this.activeProcessBin;
      });
    } else {
      this.main_table = [...this.fullData];
    }
  }

  updateBinField(item: any, bin: number, type: 'speed' | 'direction', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    const candidates =
      type === 'speed'
        ? [
          `bin_${bin}_speed`,
          `bin${bin}_speed`,
          `speed_bin_${bin}`,
          `speed_bin${bin}`,
          `speed#${bin}`,
          `speed_${bin}`,
          `bin_${bin}_spd`,
          `bin${bin}_spd`,
          `speed`,
        ]
        : [
          `bin_${bin}_direction`,
          `bin${bin}_direction`,
          `direction_bin_${bin}`,
          `direction_bin${bin}`,
          `direction#${bin}`,
          `direction_${bin}`,
          `bin_${bin}_dir`,
          `bin${bin}_dir`,
          `direction`,
        ];

    let foundCol = candidates.find((c) => item[c] !== undefined);
    if (!foundCol) {
      foundCol = `bin_${bin}_${type}`;
    }
    item[foundCol] = value;
    item[type] = value;

    item.bin_number = bin;
    this.changedRows.add(item.id);
  }

  updateWaterLevelField(item: any, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    item.pressure = value;
    item.water_level = value;
    item.tide = value;
    this.changedRows.add(item.id);
  }

  getWaterLevelValue(row: any): any {
    if (!row) return null;
    return row.pressure ?? row.water_level ?? row.tide ?? null;
  }

  getDisplayBinValue(item: any, bin: number, type: 'speed' | 'direction'): string {
    const val = this.getBinValue(item, bin, type);
    if (val === null || val === undefined || val === '') return '';
    const str = String(val);
    const num = parseFloat(str);
    if (!isNaN(num) && str.includes('.') && str.split('.')[1].length > 4) {
      return num.toFixed(4);
    }
    return str;
  }

  getDisplayWaterLevel(item: any): string {
    const val = this.getWaterLevelValue(item);
    if (val === null || val === undefined || val === '') return '';
    const str = String(val);
    const num = parseFloat(str);
    if (!isNaN(num) && str.includes('.') && str.split('.')[1].length > 4) {
      return num.toFixed(4);
    }
    return str;
  }

  getDisplayDate(item: any): string {
    if (!item?.date) return '';
    try {
      const d = this.parseDateValue(item.date);
      if (!d || isNaN(d.getTime())) return String(item.date);
      return formatDate(d, this.dateFormat || 'dd MMM yyyy HH:mm:ss', 'en-US', this.timezone);
    } catch {
      return String(item.date);
    }
  }

  updateDateField(item: any, event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    if (!val || !val.trim()) return;
    const str = val.trim();
    const d = this.parseDateValue(str);
    if (d && !isNaN(d.getTime())) {
      item.date = d.toISOString();
      try {
        item.time = formatDate(d, 'HH:mm:ss', 'en-US', this.timezone);
      } catch {
        item.time = d.toISOString().split('T')[1]?.split('.')[0] || '';
      }
      this.changedRows.add(item.id);
    } else {
      item.date = str;
      this.changedRows.add(item.id);
    }
  }

  onDialogShow() {
    this.filterTableForActiveBin();

    // defer the scroll & highlight logic to avoid recursive detection
    setTimeout(() => {
      const indexToHighlight = this.main_table.findIndex(
        (item) => item.id === this.selectedPointId
      );

      if (indexToHighlight >= 0) {
        this.selectedPointId = this.main_table[indexToHighlight].id;
        const rowHeight = 46;
        const tableWrapper = this.tableWrapper?.nativeElement;

        if (this.table?.scrollToVirtualIndex) {
          this.table.scrollToVirtualIndex(indexToHighlight);
        } else if (tableWrapper) {
          const visibleHeight = tableWrapper.clientHeight;
          const targetScrollTop =
            indexToHighlight * rowHeight - visibleHeight / 2 + rowHeight / 2;
          const maxScroll = tableWrapper.scrollHeight - visibleHeight;
          const scrollTop = Math.min(Math.max(targetScrollTop, 0), maxScroll);

          tableWrapper.scrollTo({
            top: scrollTop,
            behavior: 'smooth',
          });
        }

        // highlight the row safely after rendering
        setTimeout(() => {
          const tableWrapper = this.tableWrapper?.nativeElement;
          if (!tableWrapper) return;

          const selectedRow = tableWrapper.querySelector(
            `tr[data-id="${this.selectedPointId}"]`
          ) as HTMLElement;

          if (selectedRow) {
            selectedRow.classList.add('temp-highlight');
            setTimeout(
              () => selectedRow.classList.remove('temp-highlight'),
              1500
            );
          }
        }, 400);

        // resize charts safely
        setTimeout(() => {
          this.chartInstances.forEach((chart) => {
            if (!chart.isDisposed()) chart.resize();
          });
        }, 500);
      }
    });
  }

  closeDialog() {
    this.visible = false;
    this.selectedPointId = null;
  }

  // onDialogHide() {
  //   this.selectedPointId = null;
  //   this.changedRows.clear();
  //   // Remove any temporary new rows and restore from cached fullData
  //   if (this.fullData && this.fullData.length > 0) {
  //     this.main_table = this.fullData.filter((row) => !row.isNewRow);
  //   } else {
  //     this.main_table = [];
  //   }
  //   this.loading = false;
  // }

  loadData(event: any) {
    this.loading = true;

    if (this.fullData.length === 0) {
      this.main_table = [];
      this.loading = false;
      return;
    }

    const sourceUnits: { [key: string]: string } = {
      waterLevel: this.fullData[0].water_level_unit,
      currentSpeed: this.fullData[0].current_speed_unit,
      currentDirection: this.fullData[0].current_direction_unit,
      battery: this.fullData[0].battery_unit,
      depth: this.fullData[0].depth_unit,
      latandlong: this.fullData[0].coord_unit,
    };

    const unitsMatch = Object.keys(this.units).every((key) => {
      if (key == 'datetime') {
        return true;
      }
      return this.units[key] == sourceUnits[key];
    });

    if (unitsMatch) {
      this.main_table = this.fullData;
      // this.main_table = this.fullData.map((item, index) => {
      //   const newItem = { ...item } as ApiData;
      //   // Date Format conversion
      //   if (
      //     this.fullData[index].date.match(
      //       /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/
      //     )
      //   ) {
      //     this.fullData[index].date = formatDate(
      //       newItem.date,
      //       this.dateFormat,
      //       'en-US'
      //     );
      //   }
      //   return newItem;
      // });
    } else {
      this.main_table = this.fullData.map((item, index) => {
        const newItem = { ...item } as ApiData;

        // Date Format conversion
        // if (
        //   this.fullData[index].date.match(
        //     /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/
        //   )
        // ) {
        //   this.fullData[index].date = formatDate(
        //     newItem.date,
        //     this.dateFormat,
        //     'en-US'
        //   );
        // }

        // if waterLevel unit mismatches → convert pressure
        if (sourceUnits['waterLevel'] !== this.units['waterLevel']) {
          if (newItem.pressure !== null && newItem.pressure !== undefined) {
            const converted = this.convertValues(
              +item.pressure,
              sourceUnits['waterLevel'],
              this.units['waterLevel']
            );
            newItem.pressure = converted.toString();
            this.fullData[index].pressure = converted.toString();
          }
        }

        // if currentSpeed unit mismatches → convert speed
        if (sourceUnits['currentSpeed'] !== this.units['currentSpeed']) {
          if (newItem.speed !== null && newItem.speed !== undefined) {
            const converted = this.convertValues(
              +item.speed,
              sourceUnits['currentSpeed'],
              this.units['currentSpeed']
            );
            newItem.speed = converted.toString();
            this.fullData[index].speed = converted.toString();
          }
        }

        // if currentDirection unit mismatches → convert direction
        if (
          sourceUnits['currentDirection'] !== this.units['currentDirection']
        ) {
          if (newItem.direction !== null && newItem.direction !== undefined) {
            const converted = this.convertValues(
              +item.direction,
              sourceUnits['currentDirection'],
              this.units['currentDirection']
            );
            newItem.direction = converted.toString();
            this.fullData[index].direction = converted.toString();
          }
        }

        return newItem;
      });
    }

    this.loading = false;
    this.cdr.detectChanges();
  }

  private updateXAxisLabel(
    chart: EChartsType,
    startValue: number,
    endValue: number
  ) {
    const option = chart.getOption() as EChartsOption;

    const startDate = new Date(startValue);
    const endDate = new Date(endValue);
    const diffTime = Math.abs(endDate.getTime() - startDate.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    let xAxisLabel = 'Hour';
    let formatter: any = null;

    if (diffDays <= 1) {
      xAxisLabel = 'Hour';
      formatter = (value: number) => {
        const d = new Date(value);
        // Use formatDate with timezone
        const formatted = formatDate(d, 'MMM dd HH:00', 'en-US', this.timezone);
        return formatted;
      };
    } else if (diffDays <= 31) {
      xAxisLabel = 'Day';
      formatter = (value: number) => {
        const d = new Date(value);
        // Use formatDate with timezone
        const formatted = formatDate(d, 'dd MMM', 'en-US', this.timezone);
        return formatted;
      };
    } else if (diffDays <= 365) {
      xAxisLabel = 'Month';
      formatter = (value: number) => {
        const d = new Date(value);
        // Use formatDate with timezone
        const formatted = formatDate(d, 'MMM yyyy', 'en-US', this.timezone);
        return formatted;
      };
    } else {
      xAxisLabel = 'Year';
      formatter = (value: number) => {
        const d = new Date(value);
        // Use formatDate with timezone
        const formatted = formatDate(d, 'yyyy', 'en-US', this.timezone);
        return formatted;
      };
    }

    // Apply Name
    (option.xAxis as any[])[0].name = xAxisLabel;

    // Apply Formatter
    (option.xAxis as any[])[0].axisLabel = {
      ...((option.xAxis as any[])[0].axisLabel || {}),
      formatter,
    };

    chart.setOption(option);
  }

  Tide(): void {
    const chartType = this.selectedChart;
    this.loading = true;
    const tide = document.getElementById('tide');

    const computedStyle = getComputedStyle(document.body);
    const bgColor = computedStyle.getPropertyValue('--background-color').trim();
    const mainText = computedStyle.getPropertyValue('--text-color').trim();
    const subText = computedStyle
      .getPropertyValue('--font-tertiary-color')
      .trim();
    // const text = computedStyle.getPropertyValue('--circuit-color-pulse').trim();

    // Load saved color from localStorage or use default
    // const savedColor = localStorage.getItem('tideChartColor');
    // if (savedColor) {
    //   this.tideChartColor = savedColor;
    // }

    if (tide) {
      const existingInstance = echarts.getInstanceByDom(tide);
      if (existingInstance) {
        existingInstance.dispose();
      }
      const tideLevel = echarts.init(tide);

      // Compute dynamic y-axis bounds from data
      const pressureValues = (this.fullData || [])
        .map((item) => parseFloat(item.pressure))
        .filter((v) => !isNaN(v));
      let yMin: number | undefined = undefined;
      let yMax: number | undefined = undefined;
      if (pressureValues.length > 0) {
        const minVal = Math.min(...pressureValues);
        const maxVal = Math.max(...pressureValues);
        const range = maxVal - minVal;
        const padding =
          range === 0 ? Math.max(1e-3, Math.abs(minVal) * 0.1) : range * 0.1;
        yMin = +(minVal - padding).toFixed(3);
        yMax = +(maxVal + padding).toFixed(3);
      }

      const option = {
        title: {
          text: 'Water Level',
          left: this.isVrs ? 20 : 54,
          top: 12,
          textStyle: {
            color: this.isVrs ? mainText : this.tideChartColor,
            fontSize: 18,
            fontWeight: 'bold',
          },
        },
        grid: {
          top: 65,
          left: '7%',
          right: '5%',
          bottom: 75,
        },
        tooltip: {
          trigger: 'axis',
          formatter: (params: any) => {
            // params[0] is the main series point
            if (params && params.length > 0) {
              const date = params[0].data[0];
              let formattedDate = date;
              try {
                formattedDate = formatDate(
                  date,
                  this.dateFormat,
                  'en-US',
                  this.timezone
                );
              } catch (e) {
                // fallback to original date string
              }
              let tooltip = `<b>Date:</b> ${formattedDate}`;
              params.forEach((item: any) => {
                tooltip += `<br/><b>${item.seriesName}:</b> ${item.data[1]}`;
              });
              return tooltip;
            }
            return '';
          },
        },
        xAxis: [
          {
            type: 'time',
            name: 'Day',
            nameLocation: 'middle',
            nameGap: 12,
            nameTextStyle: {
              color: mainText,
              padding: [44, 0, 0, 0],
              fontSize: 14,
              fontWeight: 'bold',
            },
            axisLabel: {
              color: mainText,
              rotate: 0,
            },
            axisLine: {
              show: true,
            },
          },
          {
            type: 'time',
            position: 'top',
            axisTick: {
              show: false,
            },
            axisLabel: {
              show: false,
            },
            splitLine: {
              show: false,
            },
          },
        ],
        yAxis: [
          {
            type: 'value',
            name: `Water Level (${this.units.waterLevel})`,
            nameLocation: 'middle',
            nameTextStyle: {
              color: this.tideChartColor, // Use selected color
              padding: [0, 0, 30, 0],
              fontSize: 16,
            },
            min: yMin,
            max: yMax,
            scale: true,
            axisLabel: {
              color: mainText,
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            splitLine: {
              show: true,
              lineStyle: {
                color: subText,
                type: 'dashed',
              },
            },
          },
          {
            type: 'value',
            position: 'right',
            axisLine: {
              show: true,
            },
            axisTick: {
              show: false,
            },
            axisLabel: {
              show: false,
            },
            splitLine: {
              show: false,
            },
          },
        ],
        legend: {
          orient: 'vertical',
          right: '15%',
          textStyle: {
            color: this.tideChartColor, // Use selected color
            fontSize: 14,
          },
        },
        toolbox: {
          right: 20,
          top: 10,
          itemSize: 18,
          itemGap: 14,
          feature: {
            restore: {
              title: 'Restore',
            },
            saveAsImage: {
              title: 'Save as Image',
              backgroundColor: bgColor,
              pixelRatio: 2,
            },
          },
          iconStyle: {
            borderColor: mainText,
            borderWidth: 1.5,
          },
          emphasis: {
            iconStyle: {
              borderColor: '#0284c7',
              borderWidth: 2,
            },
          },
        },
        dataZoom: [
          {
            type: 'slider',
            bottom: 20,
            height: 15,
            start: 80,
            end: 100,
          },
          {
            type: 'inside',
            start: 80,
            end: 100,
            zoomOnMouseWheel: true,
            moveOnMouseMove: true,
          },
        ],
        series: [
          {
            name: 'Water Level',
            data: this.fullData.map((item) => {
              return [item.date, this.formatValue(item.pressure)];
            }),
            type: chartType === 'bar' ? 'bar' : chartType,
            barWidth: chartType === 'bar' ? '50%' : undefined,
            itemStyle: {
              color: this.tideChartColor, // Use selected color
            },
            lineStyle: {
              color: this.tideChartColor,
            },
            showSymbol: false,
            symbolSize: 10,
            label: {
              show: false,
              fontSize: 12,
            },
          },
          {
            name: 'High Water Time',
            data: this.fullData
              .filter((item) => item.high_water_level === 1)
              .map((item) => [item.date, this.formatValue(item.pressure)]),
            type: 'scatter',
            symbolSize: 16,
            itemStyle: {
              color: '#ff0000',
              borderColor: this.base.chartFont === 'light' ? 'black' : 'white',
              // borderWidth: 2,
            },
            label: {
              show: true,
              position: 'top',
              formatter: 'High Water Time',
              fontSize: 12,
              color: '#ff0000',
            },
          },
          {
            type: 'line',
            xAxisIndex: 1,
            data: [],
            lineStyle: {
              opacity: 0,
            },
            showSymbol: true,
            tooltip: {
              show: false,
            },
          },
        ],
      };

      tideLevel.setOption(option);

      tideLevel.on('dataZoom', (params) => {
        const option = tideLevel.getOption() as EChartsOption;
        const startValue = (option.dataZoom as any[])[0].startValue;
        const endValue = (option.dataZoom as any[])[0].endValue;
        this.updateXAxisLabel(tideLevel, startValue, endValue);
      });

      tideLevel.off('click');
      tideLevel.on('click', (params: any) => {
        if (params.data && params.data[0] && this.isProcessedData) {
          const clickedDate = params.data[0];
          const clickedItem = this.fullData.find(
            (item) => item.date === clickedDate
          );
          if (clickedItem) {
            this.ngZone.run(() => {
              this.activeProcessBin = this.selectedBins?.[0] || this.activeProcessBin || 1;
              this.selectedPointId = clickedItem.id;
              this.visible = true;
              this.filterTableForActiveBin();
              this.cdr.detectChanges();
            });
          }
        }
      });
      window.addEventListener('resize', () => {
        tideLevel.resize();
      });
    }
  }

  currentSpeed(): void {
    const chartType = this.selectedChart;
    // this.loading = true;
    const speed = document.getElementById('currentSpeed');

    const computedStyle = getComputedStyle(document.body);
    const bgColor = computedStyle.getPropertyValue('--background-color').trim();
    const mainText = computedStyle.getPropertyValue('--text-color').trim();
    const subText = computedStyle
      .getPropertyValue('--font-tertiary-color')
      .trim();

    if (speed) {
      const existingInstance = echarts.getInstanceByDom(speed);
      if (existingInstance) {
        existingInstance.dispose();
      }
      const currentSpeed = echarts.init(speed);

      const option = {
        title: {
          text: 'Current Speed',
          left: this.isVrs ? 20 : 54,
          top: 12,
          textStyle: {
            color: this.isVrs ? mainText : this.currentSpeedColor,
            fontSize: 18,
            fontWeight: 'bold',
          },
        },
        grid: {
          top: 65,
          left: '7%',
          right: '5%',
          bottom: 75,
        },
        tooltip: {
          trigger: 'axis',
          formatter: (params: any) => this.formatChartTooltip(params),
        },
        xAxis: [
          {
            type: 'time',
            name: 'Day',
            nameLocation: 'middle',
            nameGap: 12,
            nameTextStyle: {
              color: mainText,
              padding: [44, 0, 0, 0],
              fontSize: 14,
              fontWeight: 'bold',
            },
            axisLabel: {
              color: mainText,
              rotate: 0,
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            // splitLine: {
            //   show: true,
            // },
          },
          {
            type: 'time',
            position: 'top',
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            axisTick: {
              show: false,
            },
            axisLabel: {
              show: false,
            },
            splitLine: {
              show: false,
            },
          },
        ],

        yAxis: [
          {
            type: 'value',
            name: `Current speed (${this.units.currentSpeed})`,
            nameLocation: 'middle',
            nameTextStyle: {
              color: this.isVrs ? mainText : this.currentSpeedColor,
              padding: [0, 0, 30, 0],
              fontSize: 16,
            },
            axisLabel: {
              color: mainText,
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            splitLine: {
              show: true,
              lineStyle: {
                color: subText,
                type: 'dashed',
              },
            },
          },
          {
            type: 'value',
            position: 'right',
            axisLine: {
              show: true,
            },
            axisTick: {
              show: false,
            },
            axisLabel: {
              show: false,
            },
            splitLine: {
              show: false,
            },
          },
        ],

        legend: {
          type: 'scroll',
          orient: 'horizontal',
          top: 12,
          left: this.isVrs ? 180 : 205,
          width: this.isVrs ? '65%' : '60%',
          data: (this.selectedBins || []).map((b) => `Bin ${b} Speed`),
          pageButtonPosition: 'end',
          pageIconSize: 14,
          pageButtonGap: 8,
          pageButtonItemGap: 6,
          pageIconColor: mainText,
          pageIconInactiveColor: subText,
          pageTextStyle: {
            color: mainText,
            fontSize: 12,
            fontWeight: '600',
          },
          textStyle: {
            color: mainText,
            fontSize: 12,
          },
        },
        toolbox: {
          right: 20,
          top: 10,
          itemSize: 18,
          itemGap: 14,
          feature: {
            restore: {
              title: 'Restore',
            },
            saveAsImage: {
              title: 'Save as Image',
              backgroundColor: bgColor,
              pixelRatio: 2,
            },
          },
          iconStyle: {
            borderColor: mainText,
            borderWidth: 1.5,
          },
          emphasis: {
            iconStyle: {
              borderColor: '#0284c7',
              borderWidth: 2,
            },
          },
        },

        dataZoom: [
          {
            type: 'slider',
            bottom: 20,
            height: 15,
            start: 80, // You can adjust to define how much of the chart is visible initially
            end: 100, // Set the percentage of the range initially visible
          },
          {
            type: 'inside',
            start: 80,
            end: 100, // Can be modified based on your dataset's initial view preference
            zoomOnMouseWheel: true,
            moveOnMouseMove: true,
          },
        ],

        series: (this.selectedBins || []).map((b) => {
          const color = this.isVrs ? this.getBinColor(b) : this.currentSpeedColor;
          return {
            name: `Bin ${b} Speed`,
            data: this.fullData.map((item) => {
              const val = this.getBinValue(item, b, 'speed');
              return {
                value: [item.date, val != null ? this.formatValue(val) : null],
                binNumber: b,
                parameter: `Bin ${b} Speed`,
                id: item.id,
              };
            }),
            type: chartType,
            itemStyle: { color: color },
            lineStyle: { color: color },
            showSymbol: false,
            symbolSize: 8,
          };
        }),
      };

      currentSpeed.setOption(option);
      currentSpeed.off('click');
      currentSpeed.on('click', (params: any) => {
        if (params.data && this.isProcessedData) {
          const clickedId = params.data.id;
          const clickedDate = params.data.value ? params.data.value[0] : (Array.isArray(params.data) ? params.data[0] : params.data);
          const clickedBin = params.data.binNumber || (this.selectedBins?.[0] || 1);
          const clickedItem = clickedId
            ? this.fullData.find((item) => item.id === clickedId)
            : this.fullData.find((item) => item.date === clickedDate);
          if (clickedItem) {
            this.ngZone.run(() => {
              this.activeProcessBin = clickedBin;
              this.selectedPointId = clickedItem.id;
              this.visible = true;
              this.filterTableForActiveBin();
              this.cdr.detectChanges();
            });
          }
        }
      });
      // this.loading = false;
      window.addEventListener('resize', () => {
        currentSpeed.resize();
      });
      currentSpeed.on('dataZoom', (params) => {
        const option = currentSpeed.getOption() as EChartsOption;
        const startValue = (option.dataZoom as any[])[0].startValue;
        const endValue = (option.dataZoom as any[])[0].endValue;
        this.updateXAxisLabel(currentSpeed, startValue, endValue);
      });
    } else {
      this.loading = false;
    }
  }

  currentDirection(): void {
    const chartType = this.selectedChart;
    const direction = document.getElementById('currentDirection');

    const computedStyle = getComputedStyle(document.body);
    const bgColor = computedStyle.getPropertyValue('--background-color').trim();
    const mainText = computedStyle.getPropertyValue('--text-color').trim();
    const subText = computedStyle
      .getPropertyValue('--font-tertiary-color')
      .trim();

    if (direction) {
      const existingInstance = echarts.getInstanceByDom(direction);
      if (existingInstance) {
        existingInstance.dispose();
      }
      const currentDirection = echarts.init(direction);

      const option = {
        title: {
          text: 'Current Direction',
          left: this.isVrs ? 20 : 54,
          top: 12,
          textStyle: {
            color: this.isVrs ? mainText : this.currentDirectionColor,
            fontSize: 18,
            fontWeight: 'bold',
          },
        },
        grid: {
          top: 65,
          left: '7%',
          right: '5%',
          bottom: 75,
        },
        tooltip: {
          trigger: 'axis',
          formatter: (params: any) => this.formatChartTooltip(params),
        },

        xAxis: [
          {
            type: 'time',
            name: 'Day',
            nameLocation: 'middle',
            nameGap: 12,
            nameTextStyle: {
              color: mainText,
              padding: [44, 0, 0, 0],
              fontSize: 14,
              fontWeight: 'bold',
            },
            axisLabel: {
              color: mainText,
              rotate: 0,
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            // splitLine: {
            //   show: true,
            // },
          },
          {
            type: 'time',
            position: 'top',
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            axisTick: {
              show: false,
            },
            axisLabel: {
              show: false,
            },
            splitLine: {
              show: false,
            },
          },
        ],

        yAxis: [
          {
            type: 'value',
            name: `Current Direction (${this.units.currentDirection})`,
            nameLocation: 'middle',
            nameTextStyle: {
              color: this.isVrs ? mainText : this.currentDirectionColor,
              padding: [0, 0, 30, 0],
              fontSize: 16,
            },
            axisLabel: {
              color: this.base.chartFont === 'light' ? 'black' : 'white',
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            splitLine: {
              show: true,
              lineStyle: {
                color: subText,
                type: 'dashed',
              },
            },
            min: 0,
            max: 360,
            interval: 90,
          },
          {
            type: 'value',
            position: 'right',
            axisLine: {
              show: true,
            },
            axisTick: {
              show: false,
            },
            axisLabel: {
              show: false,
            },
            splitLine: {
              show: false,
            },
          },
        ],

        legend: {
          type: 'scroll',
          orient: 'horizontal',
          top: 12,
          left: this.isVrs ? 195 : 225,
          width: this.isVrs ? '65%' : '60%',
          data: (this.selectedBins || []).map((b) => `Bin ${b} Direction`),
          pageButtonPosition: 'end',
          pageIconSize: 14,
          pageButtonGap: 8,
          pageButtonItemGap: 6,
          pageIconColor: mainText,
          pageIconInactiveColor: subText,
          pageTextStyle: {
            color: mainText,
            fontSize: 12,
            fontWeight: '600',
          },
          textStyle: {
            color: mainText,
            fontSize: 12,
          },
        },
        toolbox: {
          right: 20,
          top: 10,
          itemSize: 18,
          itemGap: 14,
          feature: {
            restore: {
              title: 'Restore',
            },
            saveAsImage: {
              title: 'Save as Image',
              backgroundColor: bgColor,
              pixelRatio: 2,
            },
          },
          iconStyle: {
            borderColor: mainText,
            borderWidth: 1.5,
          },
          emphasis: {
            iconStyle: {
              borderColor: '#0284c7',
              borderWidth: 2,
            },
          },
        },

        dataZoom: [
          {
            type: 'slider',
            bottom: 20,
            height: 15,
            start: 80, // You can adjust to define how much of the chart is visible initially
            end: 100, // Set the percentage of the range initially visible
          },
          {
            type: 'inside',
            start: 80,
            end: 100, // Can be modified based on your dataset's initial view preference
            zoomOnMouseWheel: true,
            moveOnMouseMove: true,
          },
        ],

        series: (this.selectedBins || []).map((b) => {
          const color = this.isVrs ? this.getBinColor(b) : this.currentDirectionColor;
          return {
            name: `Bin ${b} Direction`,
            data: this.fullData.map((item) => {
              const val = this.getBinValue(item, b, 'direction');
              return {
                value: [item.date, val != null ? this.formatValue(val) : null],
                binNumber: b,
                parameter: `Bin ${b} Direction`,
                id: item.id,
              };
            }),
            type: chartType,
            itemStyle: { color: color },
            lineStyle: { color: color },
            showSymbol: false,
            symbolSize: 8,
            yAxisIndex: 0,
          };
        }),
      };

      currentDirection.setOption(option);
      currentDirection.off('click');
      currentDirection.on('click', (params: any) => {
        if (params.data && this.isProcessedData) {
          const clickedId = params.data.id;
          const clickedDate = params.data.value ? params.data.value[0] : (Array.isArray(params.data) ? params.data[0] : params.data);
          const clickedBin = params.data.binNumber || (this.selectedBins?.[0] || 1);
          const clickedItem = clickedId
            ? this.fullData.find((item) => item.id === clickedId)
            : this.fullData.find((item) => item.date === clickedDate);
          if (clickedItem) {
            this.ngZone.run(() => {
              this.activeProcessBin = clickedBin;
              this.selectedPointId = clickedItem.id;
              this.visible = true;
              this.filterTableForActiveBin();
              this.cdr.detectChanges();
            });
          }
        }
      });
      this.loading = false;
      window.addEventListener('resize', () => {
        currentDirection.resize();
      });
      currentDirection.on('dataZoom', (params) => {
        const option = currentDirection.getOption() as EChartsOption;
        const startValue = (option.dataZoom as any[])[0].startValue;
        const endValue = (option.dataZoom as any[])[0].endValue;
        this.updateXAxisLabel(currentDirection, startValue, endValue);
      });
    } else {
      this.loading = false;
    }
  }

  currentSpeedAndDirection(): void {
    const chartType = this.selectedChart === 'area' ? 'line' : this.selectedChart;
    const chartContainer = document.getElementById('currentSpeedDirection');

    const computedStyle = getComputedStyle(document.body);
    const bgColor = computedStyle.getPropertyValue('--background-color').trim();
    const mainText = computedStyle.getPropertyValue('--text-color').trim();
    const subText = computedStyle
      .getPropertyValue('--font-tertiary-color')
      .trim();

    if (chartContainer) {
      const existingInstance = echarts.getInstanceByDom(chartContainer);
      if (existingInstance) {
        existingInstance.dispose();
      }

      const chart = echarts.init(chartContainer);

      const option = {
        title: {
          text: 'Dual Axis',
          left: 20,
          top: 12,
          textStyle: {
            color: mainText,
            fontSize: 18,
            fontWeight: 'bold',
          },
        },
        grid: {
          top: 65,
          left: '7%',
          right: '5%',
          bottom: 75,
        },
        tooltip: {
          trigger: 'axis',
          axisPointer: {
            type: 'cross',
            label: {
              textStyle: {
                color: bgColor,
              },
              color: mainText,
              padding: [5, 10],
              borderColor: subText,
              borderWidth: 1,
            },
          },
          formatter: (params: any) => this.formatChartTooltip(params),
        },
        legend: {
          type: 'scroll',
          orient: 'horizontal',
          top: 12,
          left: 175,
          width: '62%',
          data: (this.selectedBins || []).flatMap((b) => [`Bin ${b} Speed`, `Bin ${b} Direction`]),
          pageButtonPosition: 'end',
          pageIconSize: 14,
          pageButtonGap: 8,
          pageButtonItemGap: 6,
          pageIconColor: mainText,
          pageIconInactiveColor: subText,
          pageTextStyle: {
            color: mainText,
            fontSize: 12,
            fontWeight: '600',
          },
          textStyle: {
            color: mainText,
            fontSize: 12,
          },
        },
        toolbox: {
          right: 20,
          top: 10,
          itemSize: 18,
          itemGap: 14,
          feature: {
            restore: {
              title: 'Restore',
            },
            saveAsImage: {
              title: 'Save as Image',
              backgroundColor: bgColor,
              pixelRatio: 2,
            },
          },
          iconStyle: {
            borderColor: mainText,
            borderWidth: 1.5,
          },
          emphasis: {
            iconStyle: {
              borderColor: '#0284c7',
              borderWidth: 2,
            },
          },
        },
        xAxis: {
          type: 'time',
          name: 'Day',
          nameLocation: 'middle',
          nameGap: 12,
          nameTextStyle: {
            color: mainText,
            padding: [44, 0, 0, 0],
            fontSize: 14,
            fontWeight: 'bold',
          },
          axisLabel: {
            color: mainText,
            rotate: 0,
          },
          axisLine: {
            show: true,
            lineStyle: {
              color: mainText,
            },
          },
        },
        yAxis: [
          {
            type: 'value',
            name: `Current Speed (${this.units.currentSpeed})`,
            nameLocation: 'middle',
            nameTextStyle: {
              color: this.isVrs ? mainText : this.currentSpeedColor,
              padding: [0, 0, 30, 0],
              fontSize: 16,
            },
            axisLabel: {
              color: mainText,
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            splitLine: {
              show: true,
              lineStyle: {
                color: subText,
                type: 'dashed',
              },
            },
          },
          {
            type: 'value',
            name: `Current Direction (${this.units.currentDirection})`,
            nameLocation: 'middle',
            nameTextStyle: {
              color: this.isVrs ? mainText : this.currentDirectionColor,
              padding: [30, 0, 0, 0],
              fontSize: 16,
            },
            axisLabel: {
              color: mainText,
            },
            axisLine: { show: true },
            splitLine: { show: false },
            min: 0,
            max: 360,
            interval: 90,
          },
        ],
        dataZoom: [
          {
            type: 'slider',
            bottom: 20,
            height: 15,
            start: 80,
            end: 100,
          },
          {
            type: 'inside',
            start: 80,
            end: 100,
            zoomOnMouseWheel: true,
            moveOnMouseMove: true,
          },
        ],
        series: (this.selectedBins || []).flatMap((b) => {
          const color = this.getBinColor(b);
          const speedName = `Bin ${b} Speed`;
          const dirName = `Bin ${b} Direction`;
          return [
            {
              name: speedName,
              data: this.fullData.map((item) => {
                const val = this.getBinValue(item, b, 'speed');
                const num = val != null && val !== '' ? parseFloat(val) : NaN;
                return {
                  value: [item.date, !isNaN(num) ? num.toFixed(4) : null],
                  binNumber: b,
                  parameter: speedName,
                  id: item.id,
                };
              }),
              type: chartType,
              itemStyle: { color: color },
              lineStyle: { color: color },
              showSymbol: false,
              symbolSize: 8,
              yAxisIndex: 0,
            },
            {
              name: dirName,
              data: this.fullData.map((item) => {
                const val = this.getBinValue(item, b, 'direction');
                const num = val != null && val !== '' ? parseFloat(val) : NaN;
                return {
                  value: [item.date, !isNaN(num) ? num.toFixed(4) : null],
                  binNumber: b,
                  parameter: dirName,
                  id: item.id,
                };
              }),
              type: 'line',
              itemStyle: { color: color },
              lineStyle: { color: color, type: 'dotted', width: 2 },
              showSymbol: true,
              symbol: 'circle',
              symbolSize: 6,
              yAxisIndex: 1,
            },
          ];
        }),
      };

      chart.setOption(option);
      chart.off('click');
      chart.on('click', (params: any) => {
        if (params.data && this.isProcessedData) {
          const clickedId = params.data.id;
          const clickedDate = params.data.value ? params.data.value[0] : (Array.isArray(params.data) ? params.data[0] : params.data);
          const clickedBin = params.data.binNumber || (this.selectedBins?.[0] || 1);
          const clickedItem = clickedId
            ? this.fullData.find((item) => item.id === clickedId)
            : this.fullData.find((item) => item.date === clickedDate);
          if (clickedItem) {
            this.ngZone.run(() => {
              this.activeProcessBin = clickedBin;
              this.selectedPointId = clickedItem.id;
              this.visible = true;
              this.filterTableForActiveBin();
              this.cdr.detectChanges();
            });
          }
        }
      });
      this.loading = false;

      window.addEventListener('resize', () => {
        chart.resize();
      });
      chart.on('dataZoom', (params: any) => {
        const opt = chart.getOption() as EChartsOption;
        const startValue = (opt.dataZoom as any[])[0].startValue;
        const endValue = (opt.dataZoom as any[])[0].endValue;
        this.updateXAxisLabel(chart, startValue, endValue);
      });
    } else {
      this.loading = false;
    }
  }

  midSpeedDirection(): void {
    const chartType = this.selectedChart;
    const mid = document.getElementById('midSpeedDirection');

    const computedStyle = getComputedStyle(document.body);
    const bgColor = computedStyle.getPropertyValue('--background-color').trim();
    const mainText = computedStyle.getPropertyValue('--text-color').trim();
    const subText = computedStyle
      .getPropertyValue('--font-tertiary-color')
      .trim();

    if (mid) {
      const existingInstance = echarts.getInstanceByDom(mid);
      if (existingInstance) {
        existingInstance.dispose();
      }
      const midspeedanddirection = echarts.init(mid);
      this.midChartInstance = midspeedanddirection; // Store the instance before setting options

      const option = {
        title: {
          text: 'Tri-axis',
          left: 20,
          top: 12,
          textStyle: {
            color: mainText,
            fontSize: 18,
            fontWeight: 'bold',
          },
        },
        grid: {
          top: 65,
          left: '9%',
          right: '5%',
          bottom: 75,
        },
        tooltip: {
          trigger: 'axis',
          formatter: (params: any) => this.formatChartTooltip(params),
        },
        xAxis: [
          {
            type: 'time',
            name: 'Day',
            nameLocation: 'middle',
            nameGap: 12,
            nameTextStyle: {
              color: mainText,
              padding: [44, 0, 0, 0],
              fontSize: 14,
              fontWeight: 'bold',
            },
            axisLabel: {
              color: mainText,
              rotate: 0,
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
          },
          {
            type: 'time',
            position: 'top',
            axisLine: {
              show: true,
              lineStyle: {
                color: mainText,
              },
            },
            axisTick: {
              show: false,
            },
            axisLabel: {
              show: false,
            },
            splitLine: {
              show: false,
            },
          },
        ],
        yAxis: [
          {
            type: 'value',
            name: `Current Speed (${this.units.currentSpeed})`,
            nameLocation: 'middle',
            nameTextStyle: {
              color: this.isVrs ? mainText : this.currentSpeedColor,
              padding: [0, 0, 15, 0],
              fontSize: 16,
            },
            axisLabel: {
              color: this.base.chartFont === 'light' ? 'black' : 'white',
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: this.isVrs ? mainText : this.currentSpeedColor,
              },
            },
            splitLine: {
              show: false,
              // lineStyle: {
              //   type: 'solid',
              //   color: '#00ff00',
              // },
            },
          },
          {
            type: 'value',
            name: `Water Level (${this.units.waterLevel})`,
            nameLocation: 'middle',
            nameTextStyle: {
              color: this.tideChartColor,
              padding: [0, 0, 15, 0],
              fontSize: 16,
            },
            axisLabel: {
              color: mainText,
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: this.tideChartColor,
              },
            },
            splitLine: {
              show: false,
              lineStyle: {
                color: subText,
                type: 'dashed',
              },
            },
            position: 'left',
            offset: 70, // to avoid overlap with third y-axis
          },
          {
            type: 'value',
            name: `Current Direction (${this.units.currentDirection})`,
            nameLocation: 'middle',
            nameTextStyle: {
              color: this.isVrs ? mainText : this.currentDirectionColor,
              padding: [30, 0, 0, 0],
              fontSize: 16,
            },
            axisLabel: {
              color: mainText,
            },
            axisLine: {
              show: true,
              lineStyle: {
                color: this.currentDirectionColor,
              },
            },
            splitLine: {
              show: false,
              // lineStyle: {
              //   type: 'solid',
              //   color: '#00ff00',
              // },
            },
            position: 'right',
            min: 0,
            max: 360,
            interval: 90,
          },
        ],
        legend: {
          type: 'scroll',
          orient: 'horizontal',
          top: 12,
          left: 140,
          width: '65%',
          data: ['Water Level', ...(this.selectedBins || []).flatMap((b) => [`Bin ${b} Speed`, `Bin ${b} Direction`])],
          pageButtonPosition: 'end',
          pageIconSize: 14,
          pageButtonGap: 8,
          pageButtonItemGap: 6,
          pageIconColor: mainText,
          pageIconInactiveColor: subText,
          pageTextStyle: {
            color: mainText,
            fontSize: 12,
            fontWeight: '600',
          },
          textStyle: {
            color: mainText,
            fontSize: 12,
          },
        },
        toolbox: {
          right: 20,
          top: 10,
          itemSize: 18,
          itemGap: 14,
          feature: {
            restore: {
              title: 'Restore',
            },
            saveAsImage: {
              title: 'Save as Image',
              backgroundColor: bgColor,
              pixelRatio: 2,
            },
          },
          iconStyle: {
            borderColor: mainText,
            borderWidth: 1.5,
          },
          emphasis: {
            iconStyle: {
              borderColor: '#0284c7',
              borderWidth: 2,
            },
          },
        },
        dataZoom: [
          {
            type: 'slider',
            bottom: 20,
            height: 15,
            start: 80,
            end: 100,
          },
          {
            type: 'inside',
            start: 80,
            end: 100,
            zoomOnMouseWheel: true,
            moveOnMouseMove: true,
          },
        ],
        series: [
          {
            name: 'Water Level',
            data: this.fullData.map((item) => ({
              value: [item.date, this.formatValue(item.pressure)],
              parameter: 'Water Level',
              id: item.id,
            })),
            type: chartType,
            itemStyle: {
              color: this.tideChartColor,
            },
            lineStyle: {
              color: this.tideChartColor,
            },
            showSymbol: false,
            symbolSize: 8,
            label: { show: false },
            yAxisIndex: 1,
          },
          ...(this.selectedBins || []).flatMap((b) => {
            const color = this.getBinColor(b);
            const speedName = `Bin ${b} Speed`;
            const dirName = `Bin ${b} Direction`;
            return [
              {
                name: speedName,
                data: this.fullData.map((item) => {
                  const val = this.getBinValue(item, b, 'speed');
                  const num = val != null && val !== '' ? parseFloat(val) : NaN;
                  return {
                    value: [item.date, !isNaN(num) ? num.toFixed(4) : null],
                    binNumber: b,
                    parameter: speedName,
                    id: item.id,
                  };
                }),
                type: chartType,
                itemStyle: { color: color },
                lineStyle: { color: color },
                showSymbol: false,
                symbolSize: 8,
                label: { show: false },
                yAxisIndex: 0,
              },
              {
                name: dirName,
                data: this.fullData.map((item) => {
                  const val = this.getBinValue(item, b, 'direction');
                  const num = val != null && val !== '' ? parseFloat(val) : NaN;
                  return {
                    value: [item.date, !isNaN(num) ? num.toFixed(4) : null],
                    binNumber: b,
                    parameter: dirName,
                    id: item.id,
                  };
                }),
                type: 'line',
                itemStyle: { color: color },
                lineStyle: { color: color, type: 'dotted', width: 2 },
                showSymbol: true,
                symbol: 'circle',
                symbolSize: 6,
                label: { show: false },
                yAxisIndex: 2,
              },
            ];
          }),
        ],
      };

      midspeedanddirection.setOption(option);

      // Add click event after setting options
      midspeedanddirection.off('click');
      midspeedanddirection.on('click', (params: any) => {
        if (params.data && this.isProcessedData) {
          const clickedId = params.data.id;
          const clickedDate = params.data.value ? params.data.value[0] : (Array.isArray(params.data) ? params.data[0] : params.data);
          const clickedBin = params.data.binNumber || (this.selectedBins?.[0] || 1);
          const clickedItem = clickedId
            ? this.fullData.find((item) => item.id === clickedId)
            : this.fullData.find((item) => item.date === clickedDate);
          if (clickedItem) {
            this.ngZone.run(() => {
              this.activeProcessBin = clickedBin;
              this.selectedPointId = clickedItem.id;
              this.visible = true;
              this.filterTableForActiveBin();
              this.cdr.detectChanges();
            });
          }
        }
      });

      this.loading = false;
      window.addEventListener('resize', () => {
        midspeedanddirection.resize();
      });
      midspeedanddirection.on('dataZoom', (params: any) => {
        const option = midspeedanddirection.getOption() as EChartsOption;
        const startValue = (option.dataZoom as any[])[0].startValue;
        const endValue = (option.dataZoom as any[])[0].endValue;
        this.updateXAxisLabel(midspeedanddirection, startValue, endValue);
      });
    } else {
      this.loading = false;
    }
  }

  midpolar(): void {
    if (
      !this.selectedPolarDateRange ||
      this.selectedPolarDateRange.length === 0 ||
      !this.selectedPolarDateRange[0]
    ) {
      return;
    }

    const start = this.selectedPolarDateRange[0];
    const end = this.selectedPolarDateRange[1] || this.selectedPolarDateRange[0];
    const startDate = this.formatDateToYMD(start) + 'T00:00:00';
    const endDate = this.formatDateToYMD(end) + 'T23:59:59';

    this.updateAvailableRoseBins();

    const candidateBins = this.selectedRoseBins || [];
    if (candidateBins.length === 0) {
      this.validRoseBinsForRange = [];
      this.cleanupRoseCharts();
      return;
    }

    if (this.PolarSelectedInterVal === 'all') {
      const intervals = [30, 60, 360, 1440];
      const binDataMap = new Map<
        number,
        { interval: number; averagedData: { speed: number; direction: number }[] }[]
      >();
      const nonNullBins: number[] = [];

      candidateBins.forEach((b) => {
        const intvResults: {
          interval: number;
          averagedData: { speed: number; direction: number }[];
        }[] = [];
        let hasAnyData = false;

        intervals.forEach((interval) => {
          const groupedData = this.groupByIntervalWithinDateRange(
            this.fullData,
            startDate,
            endDate,
            interval,
            b
          );
          const averagedData = this.computeAverages(groupedData);
          if (averagedData.length > 0) {
            hasAnyData = true;
          }
          intvResults.push({ interval, averagedData });
        });

        if (hasAnyData) {
          nonNullBins.push(b);
          binDataMap.set(b, intvResults);
        }
      });

      this.validRoseBinsForRange = nonNullBins;
      this.cleanupRoseCharts();

      if (this.validRoseBinsForRange.length === 0) {
        return;
      }

      setTimeout(() => {
        this.validRoseBinsForRange.forEach((b) => {
          const intvResults = binDataMap.get(b);
          if (intvResults) {
            intvResults.forEach(({ interval, averagedData }) => {
              this.renderPolarChart(
                `midpolar_${b}_${interval}`,
                averagedData,
                startDate,
                endDate,
                interval,
                b
              );
            });
          }
        });
      }, 150);
    } else {
      const interval =
        typeof this.PolarSelectedInterVal === 'number'
          ? this.PolarSelectedInterVal
          : 60;

      const binDataMap = new Map<
        number,
        { speed: number; direction: number }[]
      >();
      const nonNullBins: number[] = [];

      candidateBins.forEach((b) => {
        const groupedData = this.groupByIntervalWithinDateRange(
          this.fullData,
          startDate,
          endDate,
          interval,
          b
        );
        const averagedData = this.computeAverages(groupedData);

        if (averagedData.length > 0) {
          nonNullBins.push(b);
          binDataMap.set(b, averagedData);
        }
      });

      this.validRoseBinsForRange = nonNullBins;
      this.cleanupRoseCharts();

      if (this.validRoseBinsForRange.length === 0) {
        return;
      }

      setTimeout(() => {
        this.validRoseBinsForRange.forEach((b) => {
          const averagedData = binDataMap.get(b) || [];
          this.renderPolarChart(
            `midpolar_bin_${b}`,
            averagedData,
            startDate,
            endDate,
            interval,
            b
          );
        });
      }, 150);
    }
  }

  private renderPolarChart(
    elementId: string,
    averagedPolarData: { speed: number; direction: number }[],
    startDate: string,
    endDate: string,
    interval: number,
    binNumber?: number
  ): void {
    const computedStyle = getComputedStyle(document.body);
    const bgColor = computedStyle.getPropertyValue('--background-color').trim();
    const mainText =
      computedStyle.getPropertyValue('--text-color').trim() || '#333333';
    const subText =
      computedStyle.getPropertyValue('--font-tertiary-color').trim() || 'rgba(128, 128, 128, 0.25)';

    const element = document.getElementById(elementId);

    const speedUnit = this.units?.currentSpeed || 'm/s';
    const directionUnit = this.units?.currentDirection || '°';
    if (!element) {
      return;
    }

    const existingInstance = echarts.getInstanceByDom(element);
    if (existingInstance) {
      existingInstance.dispose();
    }

    const chart = echarts.init(element);
    this.addChartInstance(chart, element);

    const directionLabels = Array.from({ length: 36 }, (_, i) => `${i * 10}°`);
    const speedLabelUnit = speedUnit === 'knots' ? 'knots' : 'm/s';

    // Sizing dynamics based on the number of selected bins
    const totalSelected = this.validRoseBinsForRange ? this.validRoseBinsForRange.length : 1;
    const isSingle = this.PolarSelectedInterVal !== 'all' && totalSelected === 1;
    const isDouble = this.PolarSelectedInterVal !== 'all' && totalSelected === 2;
    const isTriple = this.PolarSelectedInterVal !== 'all' && totalSelected === 3;

    const polarRadius = isSingle ? '68%' : (isDouble ? '62%' : (isTriple ? '58%' : '55%'));
    const polarCenter = isSingle ? ['42%', '50%'] : (isDouble ? ['39%', '50%'] : ['36%', '50%']);
    const axisFontSize = isSingle ? 12 : (isDouble ? 11 : 9.5);
    const legendFontSize = isSingle ? 12 : (isDouble ? 10.5 : 9.5);
    const legendItemWidth = isSingle ? 14 : (isDouble ? 12 : 10);
    const legendItemHeight = isSingle ? 12 : (isDouble ? 10 : 9);
    const legendItemGap = isSingle ? 8 : (isDouble ? 7 : 6);

    const speedColors = [
      '#0000FF',
      '#3399FF',
      '#66CCFF',
      '#FFFF66',
      '#FF9933',
      '#FF3300',
    ];

    const validSpeeds = averagedPolarData
      .filter((d) => d.speed != null && !isNaN(d.speed) && d.direction != null && !isNaN(d.direction))
      .map((d) => d.speed);

    const rawMinSpeed = validSpeeds.length > 0 ? Math.min(...validSpeeds) : 0;
    const rawMaxSpeed = validSpeeds.length > 0 ? Math.max(...validSpeeds) : 1;

    let speedCategories: string[] = [];
    let categorizeSpeed: (speed: number) => string;

    if (validSpeeds.length > 0 && rawMinSpeed === rawMaxSpeed) {
      const decimals = rawMinSpeed < 1 ? 3 : 2;
      const label = `${rawMinSpeed.toFixed(decimals)}`;
      speedCategories = [label];
      categorizeSpeed = () => label;
    } else {
      const numBins = speedColors.length;
      const minSpd = rawMinSpeed;
      const maxSpd = rawMaxSpeed > rawMinSpeed ? rawMaxSpeed : rawMinSpeed + 1;
      const step = (maxSpd - minSpd) / numBins;
      const decimals = step < 0.01 ? 3 : step < 1 ? 2 : 1;

      speedCategories = Array.from({ length: numBins }, (_, i) => {
        const low = minSpd + i * step;
        const high = i === numBins - 1 ? maxSpd : minSpd + (i + 1) * step;
        return `${low.toFixed(decimals)}-${high.toFixed(decimals)}`;
      });

      categorizeSpeed = (speed: number): string => {
        const idx = Math.min(numBins - 1, Math.max(0, Math.floor((speed - minSpd) / step)));
        return speedCategories[idx];
      };
    }

    type DirectionBin = Record<
      string,
      { count: number; averageSpeed: number; totalSpeed: number }
    >;

    const dataBins: DirectionBin[] = directionLabels.map(() => {
      const binObj: DirectionBin = {};
      for (const cat of speedCategories) {
        binObj[cat] = { count: 0, averageSpeed: 0, totalSpeed: 0 };
      }
      return binObj;
    });

    // Calculate Resultant Vector (u = East, v = North)
    let sumU = 0;
    let sumV = 0;
    let validCount = 0;

    averagedPolarData.forEach(({ speed, direction }) => {
      if (speed != null && !isNaN(speed) && direction != null && !isNaN(direction)) {
        const normalizedDirection =
          directionUnit === 'radians' ? direction * (180 / Math.PI) : direction;
        const normalizedDeg = ((normalizedDirection % 360) + 360) % 360;
        const directionIndex = Math.round(normalizedDeg / 10) % 36;
        const speedCategory = categorizeSpeed(speed);

        dataBins[directionIndex][speedCategory].count += 1;
        dataBins[directionIndex][speedCategory].totalSpeed += speed;
        dataBins[directionIndex][speedCategory].averageSpeed =
          dataBins[directionIndex][speedCategory].totalSpeed /
          dataBins[directionIndex][speedCategory].count;

        const rad = normalizedDeg * (Math.PI / 180);
        sumU += speed * Math.sin(rad);
        sumV += speed * Math.cos(rad);
        validCount++;
      }
    });

    let resMagnitude = 0;
    let resDirection = 0;
    let hasResultant = false;

    if (validCount > 0) {
      const meanU = sumU / validCount;
      const meanV = sumV / validCount;
      resMagnitude = Math.sqrt(meanU * meanU + meanV * meanV);
      resDirection = ((Math.atan2(meanU, meanV) * (180 / Math.PI)) % 360 + 360) % 360;
      hasResultant = true;
    }

    const graphicElements: any[] = [
      {
        type: 'text',
        right: '3%',
        top: isSingle ? '18%' : '16%',
        style: {
          text: `(${speedLabelUnit})`,
          fill: mainText,
          font: isSingle ? 'bold 12px sans-serif' : 'bold 10px sans-serif',
          textAlign: 'left',
        },
      },
    ];

    if (hasResultant) {
      graphicElements.push({
        type: 'text',
        left: '4%',
        bottom: '2.5%',
        style: {
          text: `Resultant: ${resMagnitude.toFixed(2)} ${speedUnit} @ ${resDirection.toFixed(1)}°`,
          fill: '#e11d48',
          font: isSingle ? 'bold 12px sans-serif' : 'bold 10px sans-serif',
          textAlign: 'left',
        },
      });
    }

    const seriesData: any[] = [
      ...speedCategories.map((speedCategory, index) => ({
        name: speedCategory,
        type: 'bar',
        stack: 'wind-speed',
        coordinateSystem: 'polar',
        z: 5,
        data: dataBins.map((bin) => ({
          value: bin[speedCategory].count,
          averageSpeed: bin[speedCategory].averageSpeed,
        })),
        itemStyle: {
          color: speedColors[index],
        },
      })),
    ];

    if (hasResultant) {
      seriesData.push({
        name: 'Resultant Vector',
        type: 'custom',
        coordinateSystem: 'polar',
        z: 20,
        renderItem: (params: any, api: any) => {
          const cx = params.coordSys.cx;
          const cy = params.coordSys.cy;
          const r = params.coordSys.r;

          // In this polar chart with startAngle: 95 and 36 categories, 0° (North) is at 12 o'clock (canvas angle 90°)
          // Compass heading increases clockwise, so canvas angle decreases from 90°
          const canvasAngleRad = (90 - resDirection) * (Math.PI / 180);
          const length = r * 0.84;
          const endX = cx + length * Math.cos(canvasAngleRad);
          const endY = cy - length * Math.sin(canvasAngleRad);

          // Perpendicular T-bar geometry (ends like a "T")
          const tBarHalfLen = isSingle ? 12 : 9;
          const screenAngle = Math.atan2(endY - cy, endX - cx);
          const perpAngle = screenAngle + Math.PI / 2;
          const t1x = endX + tBarHalfLen * Math.cos(perpAngle);
          const t1y = endY + tBarHalfLen * Math.sin(perpAngle);
          const t2x = endX - tBarHalfLen * Math.cos(perpAngle);
          const t2y = endY - tBarHalfLen * Math.sin(perpAngle);

          return {
            type: 'group',
            children: [
              // Main shaft line
              {
                type: 'line',
                shape: { x1: cx, y1: cy, x2: endX, y2: endY },
                style: {
                  stroke: '#e11d48',
                  lineWidth: isSingle ? 3.5 : 2.8,
                  lineCap: 'round',
                  shadowColor: 'rgba(225, 29, 72, 0.35)',
                  shadowBlur: 3,
                },
              },
              // T-bar crossbar (ends like a "T")
              {
                type: 'line',
                shape: { x1: t1x, y1: t1y, x2: t2x, y2: t2y },
                style: {
                  stroke: '#e11d48',
                  lineWidth: isSingle ? 4 : 3.2,
                  lineCap: 'round',
                  shadowColor: 'rgba(225, 29, 72, 0.35)',
                  shadowBlur: 3,
                },
              },
            ],
          };
        },
        data: [{
          value: [resMagnitude, resDirection],
          resMagnitude,
          resDirection,
        }],
        itemStyle: {
          color: '#e11d48',
        },
      });
    }

    const option: any = {
      polar: {
        center: polarCenter,
        radius: polarRadius,
      },
      legend: {
        show: true,
        data: hasResultant ? [...speedCategories, 'Resultant Vector'] : (speedCategories as unknown as string[]),
        orient: 'vertical',
        top: 'middle',
        right: '3%',
        itemWidth: legendItemWidth,
        itemHeight: legendItemHeight,
        itemGap: legendItemGap,
        textStyle: {
          color: mainText,
          fontSize: legendFontSize,
        },
      },
      graphic: { elements: graphicElements },
      angleAxis: {
        type: 'category',
        data: directionLabels,
        boundaryGap: true,
        startAngle: 95,
        splitLine: {
          show: true,
          lineStyle: {
            color: subText || 'rgba(128, 128, 128, 0.22)',
            width: 0.6,
          },
        },
        axisLine: {
          lineStyle: {
            color: subText || 'rgba(128, 128, 128, 0.3)',
          },
        },
        axisTick: {
          show: false,
        },
        axisLabel: {
          color: mainText,
          fontSize: axisFontSize,
          interval: 0,
          formatter: (val: string, idx: number) => {
            if (idx === 0) return 'N';
            if (idx === 4) return 'NE';
            if (idx === 9) return 'E';
            if (idx === 13) return 'SE';
            if (idx === 18) return 'S';
            if (idx === 22) return 'SW';
            if (idx === 27) return 'W';
            if (idx === 31) return 'NW';
            return '';
          },
        },
      },
      radiusAxis: {
        min: 0,
        axisLine: {
          show: false,
        },
        axisTick: {
          show: false,
        },
        axisLabel: {
          color: mainText,
          fontSize: Math.max(9, axisFontSize - 1),
          formatter: '{value}',
        },
      },
      toolbox: {
        feature: {
          saveAsImage: {
            title: 'Save Image',
            name: `Bin_${binNumber || 1}_Rose_Plot`,
            backgroundColor: bgColor || '#ffffff',
            pixelRatio: 2,
          },
        },
        itemSize: 18,
        iconStyle: {
          borderColor: mainText,
          borderWidth: 1.5,
        },
        emphasis: {
          iconStyle: {
            borderColor: '#0284c7',
            borderWidth: 2,
          },
        },
        top: 8,
        right: 10,
      },
      tooltip: {
        trigger: 'item',
        renderMode: 'html',
        formatter: (params: any) => {
          if (params.seriesName === 'Resultant Vector') {
            const binLabel =
              binNumber != null ? `<strong>Bin ${binNumber}</strong><br/>` : '';
            return `${binLabel}<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:#e11d48;margin-right:5px;"></span><strong>Resultant Vector</strong><br/>Mean Direction: <b>${resDirection.toFixed(1)}°</b><br/>Mean Speed: <b>${resMagnitude.toFixed(3)} ${speedUnit}</b>`;
          }
          const speedCategory = params.seriesName;
          const count = params.data.value;
          const avgSpd = params.data.averageSpeed;
          const binLabel =
            binNumber != null ? `<strong>Bin ${binNumber}</strong><br/>` : '';
          if (count === 0) {
            return `${binLabel}Direction: <strong>${params.name}</strong><br/>${speedCategory}: No data`;
          }
          return `${binLabel}Direction: <strong>${params.name}</strong><br/>Range: <b>${speedCategory} ${speedUnit}</b><br/>Samples: <b>${count}</b><br/>Average Speed: <b>${avgSpd ? avgSpd.toFixed(3) : '0.000'} ${speedUnit}</b>`;
        },
      },
      series: seriesData,
      animationDuration: 600,
    };

    chart.setOption(option);
  }

  formatInterval(interval: number | string): string {
    const num = typeof interval === 'string' ? parseInt(interval, 10) : interval;
    switch (num) {
      case 30:
        return '30 Min';
      case 60:
        return '1 Hour';
      case 360:
        return '6 Hours';
      case 1440:
        return '24 Hours';
      default:
        return typeof interval === 'string' && interval === 'all'
          ? 'All Intervals'
          : `${interval} Min`;
    }
  }

  private toTimezoneDate(dateStr: string): Date {
    const date = new Date(dateStr);
    // The timezone handling is now managed by formatDate with the timezone parameter
    return date;
  }

  private groupByIntervalWithinDateRange(
    data: ApiData[],
    startDate: string,
    endDate: string,
    intervalMinutes: number,
    targetBin?: number
  ): Record<string, { speed: number; direction: number }[]> {
    const grouped: Record<string, { speed: number; direction: number }[]> = {};

    const dateStart = new Date(startDate);
    const dateEnd = new Date(endDate);

    data.forEach((entry) => {
      const localTime = this.toTimezoneDate(entry.date);

      if (localTime >= dateStart && localTime <= dateEnd) {
        const roundedTime = new Date(
          Math.floor(localTime.getTime() / (intervalMinutes * 60 * 1000)) *
          intervalMinutes *
          60 *
          1000
        );

        const key = roundedTime.toISOString();

        if (targetBin != null) {
          const spd = this.getBinValue(entry, targetBin, 'speed');
          const dir = this.getBinValue(entry, targetBin, 'direction');
          const spdNum = spd != null && spd !== '' ? parseFloat(spd) : NaN;
          const dirNum = dir != null && dir !== '' ? parseFloat(dir) : NaN;

          if (!isNaN(spdNum) && !isNaN(dirNum)) {
            if (!grouped[key]) {
              grouped[key] = [];
            }
            grouped[key].push({
              speed: spdNum,
              direction: dirNum,
            });
          }
        } else {
          const binsToUse =
            this.selectedRoseBins && this.selectedRoseBins.length > 0
              ? this.selectedRoseBins
              : this.availableBins.length > 0
                ? [this.availableBins[0]]
                : [1];

          binsToUse.forEach((b) => {
            const spd = this.getBinValue(entry, b, 'speed');
            const dir = this.getBinValue(entry, b, 'direction');
            const spdNum = spd != null && spd !== '' ? parseFloat(spd) : NaN;
            const dirNum = dir != null && dir !== '' ? parseFloat(dir) : NaN;

            if (!isNaN(spdNum) && !isNaN(dirNum)) {
              if (!grouped[key]) {
                grouped[key] = [];
              }
              grouped[key].push({
                speed: spdNum,
                direction: dirNum,
              });
            }
          });
        }
      }
    });

    return grouped;
  }

  private toIST(dateStr: string): Date {
    const utcDate = new Date(dateStr);
    const istOffset = 5.5 * 60 * 60 * 1000; // IST offset in ms
    return new Date(utcDate.getTime() + istOffset);
  }

  private computeAverages(
    grouped: Record<string, { speed: number; direction: number }[]>
  ): { speed: number; direction: number }[] {
    return Object.values(grouped)
      .filter((group) => group && group.length > 0)
      .map((group) => {
        const avgSpeed =
          group.reduce((sum, item) => sum + item.speed, 0) / group.length;
        const avgDirection =
          group.reduce((sum, item) => sum + item.direction, 0) / group.length;
        return { speed: avgSpeed, direction: avgDirection };
      })
      .filter((avg) => !isNaN(avg.speed) && !isNaN(avg.direction));
  }

  private formatDateToYMD(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // =========================================================================
  // SPECTROGRAM (TIME-DEPTH HEATMAP) METHODS
  // =========================================================================

  getBinParamValue(row: any, bin: number, paramKey: string): number | null {
    if (!row) return null;
    const r = row as any;

    const getValFromCandidates = (candidates: string[]): number | null => {
      for (const k of candidates) {
        if (r[k] !== undefined && r[k] !== null && r[k] !== '') {
          const val = parseFloat(r[k]);
          if (!isNaN(val)) return val;
        }
      }
      return null;
    };

    const getValFromFuzzy = (prefixes: string[], suffixes: string[]): number | null => {
      const keys = Object.keys(r);
      for (const k of keys) {
        const lk = k.toLowerCase().replace(/[\s_-]+/g, '');
        for (const p of prefixes) {
          for (const s of suffixes) {
            if (lk === `${p}${bin}${s}` || lk === `${s}${bin}${p}`) {
              const val = parseFloat(r[k]);
              if (!isNaN(val)) return val;
            }
          }
        }
      }
      return null;
    };

    // If row-based bin check
    const rBin = r['bin'] ?? r['bin_number'] ?? r['bin_no'] ?? r['bin_id'] ?? r['bin#'];
    const isThisRowBin = rBin != null && parseInt(rBin, 10) === bin;

    switch (paramKey) {
      case 'speed': {
        if (isThisRowBin && r['speed'] != null && r['speed'] !== '') {
          const v = parseFloat(r['speed']);
          if (!isNaN(v)) return v;
        }
        const val =
          getValFromCandidates([
            `bin_${bin}_speed`,
            `bin${bin}_speed`,
            `speed_bin_${bin}`,
            `speed_bin${bin}`,
            `speed#${bin}`,
            `speed_${bin}`,
            `bin_${bin}_spd`,
            `bin${bin}_spd`,
            `spd_bin_${bin}`,
            `spd_bin${bin}`,
            `spd#${bin}`,
            `spd_${bin}`,
          ]) ?? getValFromFuzzy(['bin'], ['speed', 'spd']);
        if (val != null) return val;
        // Calculation fallback: sqrt(U^2 + V^2)
        const u = this.getBinParamValue(row, bin, 'u_raw');
        const v = this.getBinParamValue(row, bin, 'v_raw');
        if (u != null && v != null) {
          return Math.sqrt(u * u + v * v);
        }
        if (bin === 1 && r['speed'] != null && r['speed'] !== '') {
          const s = parseFloat(r['speed']);
          if (!isNaN(s)) return s;
        }
        return null;
      }

      case 'direction': {
        if (isThisRowBin && r['direction'] != null && r['direction'] !== '') {
          const v = parseFloat(r['direction']);
          if (!isNaN(v)) return v;
        }
        const val =
          getValFromCandidates([
            `bin_${bin}_direction`,
            `bin${bin}_direction`,
            `direction_bin_${bin}`,
            `direction_bin${bin}`,
            `direction#${bin}`,
            `direction_${bin}`,
            `bin_${bin}_dir`,
            `bin${bin}_dir`,
            `dir_bin_${bin}`,
            `dir_bin${bin}`,
            `dir#${bin}`,
            `dir_${bin}`,
          ]) ?? getValFromFuzzy(['bin'], ['direction', 'dir']);
        if (val != null) return val;
        // Calculation fallback: (atan2(U, V) * 180 / PI + 360) % 360
        const u = this.getBinParamValue(row, bin, 'u_raw');
        const v = this.getBinParamValue(row, bin, 'v_raw');
        if (u != null && v != null) {
          return ((Math.atan2(u, v) * (180 / Math.PI)) % 360 + 360) % 360;
        }
        if (bin === 1 && r['direction'] != null && r['direction'] !== '') {
          const d = parseFloat(r['direction']);
          if (!isNaN(d)) return d;
        }
        return null;
      }

      case 'u_raw':
      case 'u': {
        if (isThisRowBin) {
          const val = getValFromCandidates([
            'u',
            'u_velocity',
            'east_velocity',
            'u_vel',
            'east_vel',
          ]);
          if (val != null) return val;
        }
        const val =
          getValFromCandidates([
            `bin_${bin}_u`,
            `bin${bin}_u`,
            `u_bin_${bin}`,
            `u_bin${bin}`,
            `bin_${bin}_u_velocity`,
            `bin_${bin}_east_vel`,
            `u_velocity_bin_${bin}`,
            `east_vel_bin_${bin}`,
            `bin_${bin}_east_velocity`,
            `u#${bin}`,
            `u_${bin}`,
          ]) ?? getValFromFuzzy(['bin'], ['u', 'eastvel', 'uvel', 'uvelocity']);
        if (val != null) return val;
        if (paramKey === 'u') {
          // Decompose from speed & direction
          const spd = this.getBinParamValue(row, bin, 'speed');
          const dir = this.getBinParamValue(row, bin, 'direction');
          if (spd != null && dir != null) {
            return spd * Math.sin(dir * (Math.PI / 180));
          }
        }
        return null;
      }

      case 'v_raw':
      case 'v': {
        if (isThisRowBin) {
          const val = getValFromCandidates([
            'v',
            'v_velocity',
            'north_velocity',
            'v_vel',
            'north_vel',
          ]);
          if (val != null) return val;
        }
        const val =
          getValFromCandidates([
            `bin_${bin}_v`,
            `bin${bin}_v`,
            `v_bin_${bin}`,
            `v_bin${bin}`,
            `bin_${bin}_v_velocity`,
            `bin_${bin}_north_vel`,
            `v_velocity_bin_${bin}`,
            `north_vel_bin_${bin}`,
            `bin_${bin}_north_velocity`,
            `v#${bin}`,
            `v_${bin}`,
          ]) ?? getValFromFuzzy(['bin'], ['v', 'northvel', 'vvel', 'vvelocity']);
        if (val != null) return val;
        if (paramKey === 'v') {
          // Decompose from speed & direction
          const spd = this.getBinParamValue(row, bin, 'speed');
          const dir = this.getBinParamValue(row, bin, 'direction');
          if (spd != null && dir != null) {
            return spd * Math.cos(dir * (Math.PI / 180));
          }
        }
        return null;
      }

      case 'w': {
        if (isThisRowBin) {
          const val = getValFromCandidates([
            'w',
            'w_velocity',
            'vert_velocity',
            'vertical_velocity',
            'w_vel',
          ]);
          if (val != null) return val;
        }
        return (
          getValFromCandidates([
            `bin_${bin}_w`,
            `bin${bin}_w`,
            `w_bin_${bin}`,
            `w_bin${bin}`,
            `bin_${bin}_w_velocity`,
            `bin_${bin}_vert_vel`,
            `w_velocity_bin_${bin}`,
            `vert_vel_bin_${bin}`,
            `bin_${bin}_vertical_velocity`,
            `w#${bin}`,
            `w_${bin}`,
          ]) ?? getValFromFuzzy(['bin'], ['w', 'vertvel', 'wvel', 'wvelocity'])
        );
      }

      case 'amplitude': {
        if (isThisRowBin) {
          const val = getValFromCandidates([
            'amplitude',
            'amp',
            'echo',
            'echo_intensity',
            'intensity',
          ]);
          if (val != null) return val;
        }
        return (
          getValFromCandidates([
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
          ]) ?? getValFromFuzzy(['bin'], ['amp', 'amplitude', 'echo', 'intensity'])
        );
      }

      case 'correlation': {
        if (isThisRowBin) {
          const val = getValFromCandidates(['correlation', 'corr']);
          if (val != null) return val;
        }
        return (
          getValFromCandidates([
            `bin_${bin}_correlation`,
            `bin${bin}_correlation`,
            `bin_${bin}_corr`,
            `bin${bin}_corr`,
            `corr_bin_${bin}`,
            `corr_bin${bin}`,
            `corr#${bin}`,
            `corr_${bin}`,
          ]) ?? getValFromFuzzy(['bin'], ['corr', 'correlation'])
        );
      }

      case 'percent_good': {
        if (isThisRowBin) {
          const val = getValFromCandidates([
            'percent_good',
            'pg',
            'percent',
            'pct_good',
          ]);
          if (val != null) return val;
        }
        return (
          getValFromCandidates([
            `bin_${bin}_percent_good`,
            `bin${bin}_percent_good`,
            `bin_${bin}_pg`,
            `bin${bin}_pg`,
            `pg_bin_${bin}`,
            `pg_bin${bin}`,
            `bin_${bin}_percent`,
            `pg#${bin}`,
            `pg_${bin}`,
          ]) ?? getValFromFuzzy(['bin'], ['pg', 'percentgood', 'pctgood'])
        );
      }

      default:
        return null;
    }
  }

  getBinDepth(bin: number): number | null {
    if (!this.fullData || this.fullData.length === 0) return null;
    const cand = [
      `bin_${bin}_depth`,
      `bin${bin}_depth`,
      `depth_bin_${bin}`,
      `depth_bin${bin}`,
      `depth#${bin}`,
      `depth_${bin}`,
      `bin_${bin}_dist`,
      `bin${bin}_dist`,
    ];
    for (const row of this.fullData.slice(0, 50)) {
      const r = row as any;
      for (const k of cand) {
        if (r[k] !== undefined && r[k] !== null && r[k] !== '') {
          const v = parseFloat(r[k]);
          if (!isNaN(v) && v > 0) return v;
        }
      }
      const rBin = r['bin'] ?? r['bin_number'] ?? r['bin_no'] ?? r['bin_id'] ?? r['bin#'];
      if (rBin != null && parseInt(rBin, 10) === bin) {
        if (r['depth'] != null && r['depth'] !== '') {
          const v = parseFloat(r['depth']);
          if (!isNaN(v) && v > 0) return v;
        }
      }
    }
    return null;
  }

  detectSpectrogramParams(): void {
    if (!this.fullData || this.fullData.length === 0) {
      this.availableSpectrogramParams = [];
      return;
    }

    if (this.selectedSpectrogramBins.length === 0 && this.availableBins.length > 0) {
      this.selectedSpectrogramBins = [...this.availableBins];
    }

    // Physical depth per bin check
    this.binDepthsMap.clear();
    let foundDepth = false;
    for (const b of this.availableBins) {
      const d = this.getBinDepth(b);
      if (d != null) {
        this.binDepthsMap.set(b, d);
        foundDepth = true;
      }
    }
    this.hasPhysicalDepth = foundDepth;
    if (this.hasPhysicalDepth && this.spectrogramYAxisMode === 'bin') {
      this.spectrogramYAxisMode = 'depth';
    } else if (!this.hasPhysicalDepth) {
      this.spectrogramYAxisMode = 'bin';
    }

    // Sample rows to check parameter availability
    const sample = this.fullData.slice(0, Math.min(this.fullData.length, 100));
    const testBins = this.availableBins.length > 0 ? this.availableBins.slice(0, 5) : [1];

    let hasExplicitSpeed = false;
    let hasExplicitDir = false;
    let hasExplicitU = false;
    let hasExplicitV = false;
    let hasExplicitW = false;
    let hasExplicitAmp = false;
    let hasExplicitCorr = false;
    let hasExplicitPG = false;

    for (const row of sample) {
      for (const b of testBins) {
        if (!hasExplicitSpeed && this.getBinParamValue(row, b, 'speed') != null) hasExplicitSpeed = true;
        if (!hasExplicitDir && this.getBinParamValue(row, b, 'direction') != null) hasExplicitDir = true;
        if (!hasExplicitU && this.getBinParamValue(row, b, 'u') != null) hasExplicitU = true;
        if (!hasExplicitV && this.getBinParamValue(row, b, 'v') != null) hasExplicitV = true;
        if (!hasExplicitW && this.getBinParamValue(row, b, 'w') != null) hasExplicitW = true;
        if (!hasExplicitAmp && this.getBinParamValue(row, b, 'amplitude') != null) hasExplicitAmp = true;
        if (!hasExplicitCorr && this.getBinParamValue(row, b, 'correlation') != null) hasExplicitCorr = true;
        if (!hasExplicitPG && this.getBinParamValue(row, b, 'percent_good') != null) hasExplicitPG = true;
      }
    }

    const speedAvail = hasExplicitSpeed || (hasExplicitU && hasExplicitV);
    const dirAvail = hasExplicitDir || (hasExplicitU && hasExplicitV);
    const uAvail = hasExplicitU || (hasExplicitSpeed && hasExplicitDir);
    const vAvail = hasExplicitV || (hasExplicitSpeed && hasExplicitDir);
    const wAvail = hasExplicitW;
    const ampAvail = hasExplicitAmp;
    const corrAvail = hasExplicitCorr;
    const pgAvail = hasExplicitPG;

    const list: { label: string; value: string; unit: string }[] = [];
    const speedUnit = this.units?.currentSpeed || 'm/s';
    const dirUnit = this.units?.currentDirection || '°';

    if (speedAvail) list.push({ label: `Current Speed (${speedUnit})`, value: 'speed', unit: speedUnit });
    if (dirAvail) list.push({ label: `Current Direction (${dirUnit})`, value: 'direction', unit: dirUnit });
    if (uAvail) list.push({ label: `East Velocity – U (${speedUnit})`, value: 'u', unit: speedUnit });
    if (vAvail) list.push({ label: `North Velocity – V (${speedUnit})`, value: 'v', unit: speedUnit });
    if (wAvail) list.push({ label: `Vertical Velocity – W (${speedUnit})`, value: 'w', unit: speedUnit });
    if (ampAvail) list.push({ label: `Amplitude / Echo Intensity (counts)`, value: 'amplitude', unit: 'counts' });
    if (corrAvail) list.push({ label: `Correlation (counts)`, value: 'correlation', unit: 'counts' });
    if (pgAvail) list.push({ label: `Percent Good (%)`, value: 'percent_good', unit: '%' });

    this.availableSpectrogramParams = list;

    if (!this.availableSpectrogramParams.some((p) => p.value === this.selectedSpectrogramParam)) {
      this.selectedSpectrogramParam = this.availableSpectrogramParams[0]?.value || 'speed';
    }

    if (!this.spectrogramDateRange || this.spectrogramDateRange.length === 0 || !this.spectrogramDateRange[0]) {
      const firstDate = new Date(this.fullData[0].date);
      const lastDate = new Date(this.fullData[this.fullData.length - 1].date);
      this.spectrogramDateRange = [firstDate, lastDate];
    }
  }

  onSpectrogramParamChange(): void {
    this.spectrogramMinColor = null;
    this.spectrogramMaxColor = null;
    this.spectrogramAppliedMinColor = null;
    this.spectrogramAppliedMaxColor = null;
    this.spectrogramAutoColor = true;
    this.renderSpectrogram();
  }

  onSpectrogramDateChange(): void {
    this.renderSpectrogram();
  }

  onSpectrogramDateReset(): void {
    if (this.fullData && this.fullData.length > 0) {
      this.spectrogramDateRange = [
        new Date(this.fullData[0].date),
        new Date(this.fullData[this.fullData.length - 1].date),
      ];
    } else {
      this.spectrogramDateRange = [];
    }
    this.renderSpectrogram();
  }

  onSpectrogramBinsChange(): void {
    this.renderSpectrogram();
  }

  selectAllSpectrogramBins(): void {
    this.selectedSpectrogramBins = [...this.availableBins];
    this.renderSpectrogram();
  }

  clearAllSpectrogramBins(): void {
    this.selectedSpectrogramBins = [];
    const element = document.getElementById('spectrogramChart');
    if (element) {
      const inst = echarts.getInstanceByDom(element);
      inst?.clear();
    }
  }

  setSpectrogramYAxisMode(mode: 'bin' | 'depth'): void {
    this.spectrogramYAxisMode = mode;
    this.renderSpectrogram();
  }

  toggleSpectrogramOrientation(): void {
    this.spectrogramInvertY = !this.spectrogramInvertY;
    this.renderSpectrogram();
  }

  applySpectrogramColorRange(): void {
    if (this.spectrogramMinColor != null && this.spectrogramMaxColor != null) {
      if (this.spectrogramMinColor < this.spectrogramMaxColor) {
        this.spectrogramAppliedMinColor = this.spectrogramMinColor;
        this.spectrogramAppliedMaxColor = this.spectrogramMaxColor;
        this.spectrogramAutoColor = false;
        this.renderSpectrogram();
      }
    }
  }

  resetSpectrogramColorRange(): void {
    this.spectrogramMinColor = null;
    this.spectrogramMaxColor = null;
    this.spectrogramAppliedMinColor = null;
    this.spectrogramAppliedMaxColor = null;
    this.spectrogramAutoColor = true;
    this.renderSpectrogram();
  }

  renderSpectrogram(): void {
    const element = document.getElementById('spectrogramChart');
    if (!element) return;

    if (!this.fullData || this.fullData.length === 0) {
      return;
    }

    const existingInstance = echarts.getInstanceByDom(element);
    if (existingInstance) {
      existingInstance.dispose();
    }

    const chart = echarts.init(element);
    this.spectrogramInstance = chart;
    this.addChartInstance(chart, element);

    const computedStyle = getComputedStyle(document.body);
    const bgColor = computedStyle.getPropertyValue('--background-color').trim() || '#ffffff';
    const mainText =
      computedStyle.getPropertyValue('--font-color').trim() ||
      computedStyle.getPropertyValue('--text-color').trim() ||
      '#333333';
    const subText =
      computedStyle.getPropertyValue('--font-tertiary-color').trim() ||
      'rgba(128, 128, 128, 0.25)';

    // Date filtering
    let filteredData = this.fullData;
    if (
      this.spectrogramDateRange &&
      this.spectrogramDateRange.length === 2 &&
      this.spectrogramDateRange[0] &&
      this.spectrogramDateRange[1]
    ) {
      const startMs = new Date(this.spectrogramDateRange[0]).setHours(0, 0, 0, 0);
      const endMs = new Date(this.spectrogramDateRange[1]).setHours(23, 59, 59, 999);
      filteredData = this.fullData.filter((r) => {
        const t = new Date(r.date).getTime();
        return t >= startMs && t <= endMs;
      });
    }

    if (filteredData.length === 0) {
      chart.clear();
      return;
    }

    const activeBins =
      this.selectedSpectrogramBins && this.selectedSpectrogramBins.length > 0
        ? this.selectedSpectrogramBins
          .filter((b) => this.availableBins.includes(b))
          .sort((a, b) => a - b)
        : [...this.availableBins].sort((a, b) => a - b);

    if (activeBins.length === 0) {
      chart.clear();
      return;
    }

    const yCategories: string[] = activeBins.map((b) => {
      if (this.spectrogramYAxisMode === 'depth') {
        const depth = this.binDepthsMap.get(b);
        if (depth != null) {
          return `${depth.toFixed(1)} m (Bin ${b})`;
        }
      }
      return `Bin ${b}`;
    });

    const isRowBased = filteredData.some(
      (r: any) =>
        r['bin'] != null || r['bin_number'] != null || r['bin_no'] != null
    );

    const timeCategories: string[] = [];
    const heatmapData: [number, number, number | null][] = [];
    const paramKey = this.selectedSpectrogramParam;
    const paramCfg =
      this.SPECTROGRAM_PARAM_CONFIG[paramKey] ||
      this.SPECTROGRAM_PARAM_CONFIG['speed'];
    const paramUnit =
      paramKey === 'speed' || paramKey === 'u' || paramKey === 'v' || paramKey === 'w'
        ? this.units?.currentSpeed || paramCfg.defaultUnit
        : paramKey === 'direction'
          ? this.units?.currentDirection || paramCfg.defaultUnit
          : paramCfg.defaultUnit;

    let minVal: any = null;
    let maxVal: any = null;

    const normalizeDateStr = (raw: any): string => {
      if (!raw) return '';
      const d = new Date(raw);
      return !isNaN(d.getTime()) ? d.toISOString() : String(raw);
    };

    if (isRowBased) {
      const dateMap = new Map<string, Map<number, any>>();
      filteredData.forEach((row) => {
        const d = normalizeDateStr(row.date);
        if (!dateMap.has(d)) dateMap.set(d, new Map());
        const b = parseInt(
          row['bin'] ?? row['bin_number'] ?? row['bin_no'] ?? row['bin_id'] ?? row['bin#'] ?? 1,
          10
        );
        dateMap.get(d)!.set(b, row);
      });

      const sortedDates = Array.from(dateMap.keys()).sort((a, b) => {
        const tA = new Date(a).getTime();
        const tB = new Date(b).getTime();
        return !isNaN(tA) && !isNaN(tB) ? tA - tB : a.localeCompare(b);
      });

      sortedDates.forEach((dStr, timeIdx) => {
        timeCategories.push(dStr);
        const binMap = dateMap.get(dStr)!;
        activeBins.forEach((b, binIdx) => {
          const row = binMap.get(b);
          const val = row ? this.getBinParamValue(row, b, paramKey) : null;
          if (val != null && !isNaN(val)) {
            const roundedVal = +(val.toFixed(3));
            heatmapData.push([timeIdx, binIdx, roundedVal]);
          } else {
            heatmapData.push([timeIdx, binIdx, null as any]);
          }
        });
      });
    } else {
      const sortedRows = [...filteredData].sort((a, b) => {
        const tA = new Date(a.date).getTime();
        const tB = new Date(b.date).getTime();
        return !isNaN(tA) && !isNaN(tB) ? tA - tB : 0;
      });

      sortedRows.forEach((row, timeIdx) => {
        timeCategories.push(normalizeDateStr(row.date));
        activeBins.forEach((b, binIdx) => {
          const val = this.getBinParamValue(row, b, paramKey);
          if (val != null && !isNaN(val)) {
            const roundedVal = +(val.toFixed(3));
            heatmapData.push([timeIdx, binIdx, roundedVal]);
          } else {
            heatmapData.push([timeIdx, binIdx, null as any]);
          }
        });
      });
    }

    for (let i = 0; i < heatmapData.length; i++) {
      const v = heatmapData[i][2];
      if (v != null && !isNaN(v)) {
        if (minVal === null || v < minVal) minVal = v;
        if (maxVal === null || v > maxVal) maxVal = v;
      }
    }

    let colorMin = 0;
    let colorMax = 1;

    if (
      !this.spectrogramAutoColor &&
      this.spectrogramAppliedMinColor != null &&
      this.spectrogramAppliedMaxColor != null
    ) {
      colorMin = this.spectrogramAppliedMinColor;
      colorMax = this.spectrogramAppliedMaxColor;
    } else if (minVal != null && maxVal != null) {
      colorMin = Math.floor((minVal as number) * 1000) / 1000;
      colorMax = Math.ceil((maxVal as number) * 1000) / 1000;
      if (colorMin === colorMax) {
        const delta = Math.abs(colorMin) > 0 ? +(Math.abs(colorMin) * 0.1).toFixed(3) || 0.01 : 1;
        colorMax = colorMin + delta;
      }
    } else if (paramCfg.defaultMin != null && paramCfg.defaultMax != null) {
      colorMin = paramCfg.defaultMin;
      colorMax = paramCfg.defaultMax;
    } else {
      colorMin = 0;
      colorMax = 1;
    }

    let depthRangeStr = '';
    const depths = activeBins
      .map((b) => this.binDepthsMap.get(b))
      .filter((d): d is number => d != null);
    if (depths.length > 0) {
      depthRangeStr = `${Math.min(...depths).toFixed(1)} m to ${Math.max(...depths).toFixed(1)} m`;
    }

    this.spectrogramStats = {
      timeCount: timeCategories.length,
      binCount: activeBins.length,
      minVal,
      maxVal,
      unit: paramUnit,
      depthRange: depthRangeStr,
    };
    this.cdr.detectChanges();

    const speedUnit = this.units?.currentSpeed || 'm/s';
    const showUV = paramKey === 'speed' || paramKey === 'direction';

    const option: any = {
      backgroundColor: 'transparent',
      tooltip: {
        position: 'top',
        renderMode: 'html',
        formatter: (params: any) => {
          if (!params.data) return '';
          const [tIdx, bIdx, val] = params.data;
          const timeRaw = timeCategories[tIdx];
          let formattedTime = timeRaw;
          try {
            const d = new Date(timeRaw);
            if (!isNaN(d.getTime())) {
              formattedTime = formatDate(
                d,
                this.dateFormat || 'yyyy-MM-dd HH:mm:ss',
                'en-US',
                this.timezone
              );
            }
          } catch {
            formattedTime = timeRaw;
          }

          const binNum = activeBins[bIdx];
          const depthVal = this.binDepthsMap.get(binNum);
          const depthLabel =
            depthVal != null ? ` (Depth: <b>${depthVal.toFixed(2)} m</b>)` : '';

          if (val == null || isNaN(val)) {
            return `<div style="padding:4px 6px;font-family:inherit;min-width:180px;">
              <div style="font-size:11px;color:#94a3b8;margin-bottom:2px;"><i class="pi pi-clock" style="font-size:10px;"></i> ${formattedTime}</div>
              <div style="font-size:12px;font-weight:600;margin-bottom:4px;">Bin ${binNum}${depthLabel}</div>
              <div style="font-size:12px;color:#94a3b8;display:flex;align-items:center;gap:6px;">
                <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:rgba(128,128,128,0.25);"></span>
                <span>${paramCfg.name}: <i>No valid data</i></span>
              </div>
            </div>`;
          }

          let uvHtml = '';
          if (showUV) {
            let r: any = null;
            if (isRowBased) {
              r = filteredData.find(
                (row) =>
                  normalizeDateStr(row.date) === timeRaw &&
                  parseInt(
                    row['bin'] ?? row['bin_number'] ?? row['bin_no'] ?? 1,
                    10
                  ) === binNum
              );
            } else {
              r = filteredData[tIdx];
            }
            if (r) {
              const uVal = this.getBinParamValue(r, binNum, 'u');
              const vVal = this.getBinParamValue(r, binNum, 'v');
              if (uVal != null && vVal != null) {
                uvHtml = `<div style="font-size:11px;color:#94a3b8;margin-top:4px;border-top:1px solid rgba(128,128,128,0.2);padding-top:3px;">
                  U (East): <b>${uVal.toFixed(3)} ${speedUnit}</b> | V (North): <b>${vVal.toFixed(3)} ${speedUnit}</b>
                </div>`;
              }
            }
          }

          return `<div style="padding:4px 6px;font-family:inherit;min-width:180px;">
            <div style="font-size:11px;color:#94a3b8;margin-bottom:2px;"><i class="pi pi-clock" style="font-size:10px;"></i> ${formattedTime}</div>
            <div style="font-size:12px;font-weight:600;margin-bottom:4px;">Bin ${binNum}${depthLabel}</div>
            <div style="font-size:13px;display:flex;align-items:center;gap:6px;">
              <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${params.color};"></span>
              <span>${paramCfg.name}: <b>${val != null ? val.toFixed(3) : 'N/A'}</b> ${paramUnit}</span>
            </div>
            ${uvHtml}
          </div>`;
        },
      },
      grid: {
        left: '6%',
        right: '105px',
        top: '35px',
        bottom: '65px',
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: timeCategories,
        boundaryGap: true,
        splitArea: { show: false },
        axisLine: {
          lineStyle: {
            color: subText || 'rgba(128, 128, 128, 0.3)',
          },
        },
        axisLabel: {
          color: mainText,
          fontSize: 10,
          formatter: (val: string) => {
            try {
              const d = new Date(val);
              if (isNaN(d.getTime())) return val;
              return formatDate(d, 'dd MMM\nHH:mm', 'en-US', this.timezone);
            } catch {
              return val;
            }
          },
        },
        splitLine: {
          show: true,
          lineStyle: {
            color: subText ? subText + '18' : 'rgba(128, 128, 128, 0.12)',
            width: 0.5,
          },
        },
      },
      yAxis: {
        type: 'category',
        data: yCategories,
        boundaryGap: true,
        inverse: this.spectrogramInvertY,
        axisLine: {
          lineStyle: {
            color: subText || 'rgba(128, 128, 128, 0.3)',
          },
        },
        axisLabel: {
          color: mainText,
          fontSize: 10,
        },
        splitLine: {
          show: true,
          lineStyle: {
            color: subText ? subText + '25' : 'rgba(128, 128, 128, 0.18)',
            width: 0.6,
          },
        },
      },
      visualMap: {
        min: colorMin,
        max: colorMax,
        precision: Math.abs(colorMax - colorMin) < 0.1 ? 3 : 2,
        calculable: true,
        orient: 'vertical',
        right: 15,
        top: 'center',
        inRange: {
          color: paramCfg.palette,
        },
        outOfRange: {
          color: ['rgba(128, 128, 128, 0.14)'],
        },
        text: [`${paramCfg.name}\n(${paramUnit})`, ''],
        textGap: 10,
        textStyle: {
          color: mainText,
          fontSize: 10,
        },
      },
      dataZoom: [
        {
          type: 'slider',
          xAxisIndex: 0,
          filterMode: 'filter',
          bottom: 8,
          height: 22,
          borderColor: 'transparent',
          backgroundColor: 'rgba(128, 128, 128, 0.08)',
          fillerColor: 'rgba(59, 130, 246, 0.25)',
          handleStyle: {
            color: '#3b82f6',
            borderColor: '#2563eb',
          },
          textStyle: {
            color: mainText,
            fontSize: 9.5,
          },
        },
        {
          type: 'inside',
          xAxisIndex: 0,
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
        },
        {
          type: 'slider',
          yAxisIndex: 0,
          filterMode: 'filter',
          right: 76,
          width: 16,
          borderColor: 'transparent',
          backgroundColor: 'rgba(128, 128, 128, 0.08)',
          fillerColor: 'rgba(59, 130, 246, 0.25)',
          handleStyle: {
            color: '#3b82f6',
            borderColor: '#2563eb',
          },
          textStyle: {
            color: mainText,
            fontSize: 9.5,
          },
        },
        {
          type: 'inside',
          yAxisIndex: 0,
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
        },
      ],
      toolbox: {
        feature: {
          saveAsImage: {
            title: 'Save Image',
            name: `Spectrogram_${this.selectedFiles[0]?.file_name || 'ADCP'}_${paramCfg.name}`,
            backgroundColor: bgColor || '#ffffff',
            pixelRatio: 2,
          },
          dataZoom: {
            title: {
              zoom: 'Box Zoom',
              back: 'Reset Zoom',
            },
          },
          restore: {
            title: 'Reset',
          },
        },
        itemSize: 16,
        iconStyle: {
          borderColor: mainText,
        },
        emphasis: {
          iconStyle: {
            borderColor: '#0284c7',
          },
        },
        top: 6,
        right: 15,
      },
      series: [
        {
          name: paramCfg.name,
          type: 'heatmap',
          data: heatmapData,
          progressive: 4000,
          progressiveThreshold: 6000,
          animation: heatmapData.length < 5000,
          itemStyle: {
            borderColor: 'rgba(128, 128, 128, 0.08)',
            borderWidth: 0.5,
          },
          emphasis: {
            itemStyle: {
              shadowBlur: 6,
              shadowColor: 'rgba(0, 0, 0, 0.5)',
              borderColor: '#ffffff',
              borderWidth: 1,
            },
          },
        },
      ],
    };

    chart.setOption(option, true);
  }

  // ==========================================
  // PROGRESSIVE VECTOR DIAGRAM (PVD) ENGINE
  // ==========================================

  initProgressiveVector(): void {
    if (this.availableBins.length > 0 && !this.availableBins.includes(this.selectedPvdBin)) {
      this.selectedPvdBin = this.availableBins[0];
    }
    if (!this.pvdDateRange || this.pvdDateRange.length === 0 || !this.pvdDateRange[0]) {
      if (this.fullData && this.fullData.length > 0) {
        const firstDate = new Date(this.fullData[0].date);
        const lastDate = new Date(this.fullData[this.fullData.length - 1].date);
        this.pvdDateRange = [firstDate, lastDate];
      }
    }
  }

  computePvdTrajectory(): void {
    let filteredData = this.fullData || [];
    if (
      this.pvdDateRange &&
      this.pvdDateRange.length === 2 &&
      this.pvdDateRange[0] &&
      this.pvdDateRange[1]
    ) {
      const startMs = new Date(this.pvdDateRange[0]).setHours(0, 0, 0, 0);
      const endMs = new Date(this.pvdDateRange[1]).setHours(23, 59, 59, 999);
      filteredData = filteredData.filter((r) => {
        const t = new Date(r.date).getTime();
        return !isNaN(t) && t >= startMs && t <= endMs;
      });
    }

    if (filteredData.length === 0) {
      this.pvdPrecomputedPoints = [];
      this.pvdSummary = null;
      this.pvdCurrentPoint = null;
      this.pvdAnimIndex = 0;
      return;
    }

    const isRowBased = filteredData.some(
      (r) => r['bin'] != null || r['bin_number'] != null || r['bin_no'] != null
    );

    let binRows: any[] = [];
    if (isRowBased) {
      binRows = filteredData.filter((r) => {
        const b = parseInt(
          r['bin'] ?? r['bin_number'] ?? r['bin_no'] ?? r['bin_id'] ?? r['bin#'] ?? 1,
          10
        );
        return b === this.selectedPvdBin;
      });
    } else {
      binRows = [...filteredData];
    }

    // Sort chronologically
    binRows.sort((a, b) => {
      const tA = new Date(a.date).getTime();
      const tB = new Date(b.date).getTime();
      return !isNaN(tA) && !isNaN(tB) ? tA - tB : 0;
    });

    const points: PvdDataPoint[] = [];
    let prevTimeMs = 0;
    let cumX_m = 0;
    let cumY_m = 0;
    const gapThresholdSec =
      this.pvdGapThresholdHours > 0 ? this.pvdGapThresholdHours * 3600 : Infinity;
    const scale = this.pvdUnit === 'km' ? 0.001 : 1;

    for (let i = 0; i < binRows.length; i++) {
      const row = binRows[i];
      const d = new Date(row.date);
      const timeMs = d.getTime();
      if (isNaN(timeMs)) continue;

      let spd = this.getBinParamValue(row, this.selectedPvdBin, 'speed');
      let dir = this.getBinParamValue(row, this.selectedPvdBin, 'direction');
      const rawU = this.getBinParamValue(row, this.selectedPvdBin, 'u_raw');
      const rawV = this.getBinParamValue(row, this.selectedPvdBin, 'v_raw');

      // Calculation fallback from U & V if speed or direction is missing
      if (
        (spd == null || isNaN(spd)) &&
        rawU != null &&
        rawV != null &&
        !isNaN(rawU) &&
        !isNaN(rawV)
      ) {
        spd = Math.sqrt(rawU * rawU + rawV * rawV);
        dir = ((Math.atan2(rawU, rawV) * (180 / Math.PI)) % 360 + 360) % 360;
      }

      if (spd == null || isNaN(spd) || spd < 0) continue;
      if (dir == null || isNaN(dir)) continue;

      const normDir = (dir % 360 + 360) % 360;
      const dirTo =
        this.pvdDirectionConvention === 'FROM'
          ? (normDir + 180) % 360
          : normDir;
      const rad = dirTo * (Math.PI / 180);
      const u = spd * Math.sin(rad);
      const v = spd * Math.cos(rad);
      const spdKnots = spd * 1.94384;
      const compassTo = this.getCompassHeading(dirTo);

      let deltaT = 0;
      let deltaX = 0;
      let deltaY = 0;
      let isGap = false;

      if (points.length === 0) {
        deltaT = 0;
        deltaX = 0;
        deltaY = 0;
        cumX_m = 0;
        cumY_m = 0;
      } else {
        deltaT = (timeMs - prevTimeMs) / 1000;
        if (deltaT <= 0) continue; // Skip duplicate or non-advancing timestamps

        if (deltaT > gapThresholdSec) {
          isGap = true;
          deltaX = 0;
          deltaY = 0; // Do not integrate across large gap
        } else {
          deltaX = u * deltaT;
          deltaY = v * deltaT;
          cumX_m += deltaX;
          cumY_m += deltaY;
        }
      }

      prevTimeMs = timeMs;
      const cumX = cumX_m * scale;
      const cumY = cumY_m * scale;
      const netDist = Math.sqrt(cumX * cumX + cumY * cumY);
      const netBearing =
        ((Math.atan2(cumX, cumY) * (180 / Math.PI)) % 360 + 360) % 360;

      points.push({
        index: points.length,
        dateStr: String(row.date),
        timeMs,
        speed: +(spd.toFixed(3)),
        speedKnots: +(spdKnots.toFixed(3)),
        directionOrig: +(normDir.toFixed(1)),
        directionTo: +(dirTo.toFixed(1)),
        compassTo,
        u: +(u.toFixed(4)),
        v: +(v.toFixed(4)),
        deltaT: Math.round(deltaT),
        deltaX: +(deltaX.toFixed(2)),
        deltaY: +(deltaY.toFixed(2)),
        cumX_m: +(cumX_m.toFixed(2)),
        cumY_m: +(cumY_m.toFixed(2)),
        cumX: +(cumX.toFixed(3)),
        cumY: +(cumY.toFixed(3)),
        netDist: +(netDist.toFixed(3)),
        netBearing: +(netBearing.toFixed(1)),
        isGap,
      });
    }

    this.pvdPrecomputedPoints = points;
    if (points.length > 0) {
      const first = points[0];
      const last = points[points.length - 1];
      const speeds = points.map((p) => p.speed);
      const sumSpeed = speeds.reduce((acc, s) => acc + s, 0);
      const minSpeed = Math.min(...speeds);
      const meanSpeed = sumSpeed / speeds.length;
      const maxSpeed = Math.max(...speeds);

      this.pvdSummary = {
        totalObs: points.length,
        startTime: first.dateStr,
        endTime: last.dateStr,
        durationStr: this.formatPvdDuration(last.timeMs - first.timeMs),
        minSpeed: +(minSpeed.toFixed(3)),
        meanSpeed: +(meanSpeed.toFixed(3)),
        maxSpeed: +(maxSpeed.toFixed(3)),
        netX: +(last.cumX.toFixed(3)),
        netY: +(last.cumY.toFixed(3)),
        netMagnitude: +(last.netDist.toFixed(3)),
        netBearing: +(last.netBearing.toFixed(1)),
        compassBearing: this.getCompassHeading(last.netBearing),
        unit: this.pvdUnit,
      };

      if (this.pvdAnimIndex >= points.length || this.pvdAnimIndex === 0) {
        this.pvdAnimIndex = points.length - 1;
      }
      this.pvdCurrentPoint = points[this.pvdAnimIndex];
    } else {
      this.pvdSummary = null;
      this.pvdCurrentPoint = null;
      this.pvdAnimIndex = 0;
    }
  }

  samplePvdArrows(points: PvdDataPoint[]): any[] {
    if (!this.pvdShowArrows || points.length === 0) return [];
    const total = points.length;
    const targetArrows = Math.min(30, Math.max(8, Math.floor(total / 10)));
    const stride = Math.max(1, Math.floor(total / targetArrows));
    const result: any[] = [];

    for (let i = 0; i < total; i += stride) {
      const p = points[i];
      result.push([p.cumX, p.cumY, p.u, p.v, p.speed]);
    }
    if (total > 1 && (total - 1) % stride !== 0) {
      const p = points[total - 1];
      result.push([p.cumX, p.cumY, p.u, p.v, p.speed]);
    }
    return result;
  }

  private buildPvdTrajectoryData(points: PvdDataPoint[]): number[][] {
    return points.map((p, idx) => {
      const prev = idx > 0 ? points[idx - 1] : p;
      return [p.cumX, p.cumY, p.speed, p.index, prev.cumX, prev.cumY];
    });
  }

  private interpolatePaletteColor(
    value: number,
    min: number,
    max: number,
    palette: string[]
  ): string {
    if (!palette || palette.length === 0) return '#0ea5e9';
    if (palette.length === 1 || max <= min) return palette[0];

    const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
    const scaled = t * (palette.length - 1);
    const idx = Math.floor(scaled);
    if (idx >= palette.length - 1) return palette[palette.length - 1];

    const frac = scaled - idx;
    const parseHex = (hex: string) => {
      const clean = hex.replace('#', '');
      return [
        parseInt(clean.substring(0, 2), 16),
        parseInt(clean.substring(2, 4), 16),
        parseInt(clean.substring(4, 6), 16),
      ];
    };

    const [r1, g1, b1] = parseHex(palette[idx]);
    const [r2, g2, b2] = parseHex(palette[idx + 1]);
    const r = Math.round(r1 + (r2 - r1) * frac);
    const g = Math.round(g1 + (g2 - g1) * frac);
    const b = Math.round(b1 + (b2 - b1) * frac);
    return `rgb(${r}, ${g}, ${b})`;
  }

  renderProgressiveVector(): void {
    const dom = document.getElementById('pvdChart');
    if (!dom) return;

    if (this.pvdChartInstance && !this.pvdChartInstance.isDisposed()) {
      this.pvdChartInstance.dispose();
    }
    const chart = echarts.init(dom);
    this.pvdChartInstance = chart;
    this.addChartInstance(chart, dom);

    this.computePvdTrajectory();

    const points = this.pvdPrecomputedPoints;
    if (points.length === 0) {
      chart.clear();
      this.cdr.detectChanges();
      return;
    }

    const computedStyle = getComputedStyle(document.documentElement);
    const mainText =
      computedStyle.getPropertyValue('--font-color').trim() || '#334155';
    const subText =
      computedStyle.getPropertyValue('--secondary-font-color').trim() ||
      '#64748b';
    const bgColor =
      computedStyle.getPropertyValue('--background-color').trim() || '#ffffff';

    // Aspect ratio preservation (1:1 spatial distance)
    const allX = points.map((p) => p.cumX);
    const allY = points.map((p) => p.cumY);
    allX.push(0);
    allY.push(0);
    const minX = Math.min(...allX);
    const maxX = Math.max(...allX);
    const minY = Math.min(...allY);
    const maxY = Math.max(...allY);

    const spanX = Math.max(maxX - minX, 0.1);
    const spanY = Math.max(maxY - minY, 0.1);
    const maxSpan = Math.max(spanX, spanY) * 1.15;
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    const xBoundMin = +(midX - maxSpan / 2).toFixed(2);
    const xBoundMax = +(midX + maxSpan / 2).toFixed(2);
    const yBoundMin = +(midY - maxSpan / 2).toFixed(2);
    const yBoundMax = +(midY + maxSpan / 2).toFixed(2);

    const currentSlice = points.slice(0, this.pvdAnimIndex + 1);
    const trajectoryData = this.buildPvdTrajectoryData(currentSlice);
    const arrowData = this.samplePvdArrows(currentSlice);
    const headPoint = this.pvdCurrentPoint;
    const headData = headPoint
      ? [[headPoint.cumX, headPoint.cumY, headPoint.speed]]
      : [];
    const endPoint = currentSlice[currentSlice.length - 1];
    const endData = endPoint ? [[endPoint.cumX, endPoint.cumY]] : [];
    const netLineData =
      this.pvdShowNetVector && endPoint
        ? [
          {
            coords: [
              [0, 0],
              [endPoint.cumX, endPoint.cumY],
            ],
          },
        ]
        : [];

    const minSpd = this.pvdSummary
      ? Math.floor(this.pvdSummary.minSpeed * 1000) / 1000
      : 0;
    let maxSpd = this.pvdSummary
      ? Math.ceil(this.pvdSummary.maxSpeed * 1000) / 1000
      : 1;
    if (minSpd >= maxSpd) {
      const delta = minSpd > 0 ? +(minSpd * 0.1).toFixed(3) || 0.01 : 0.1;
      maxSpd = minSpd + delta;
    }
    const speedUnit = this.units?.currentSpeed || 'm/s';
    const pvdPalette = [
      '#059669',
      '#65a30d',
      '#eab308',
      '#f97316',
      '#dc2626',
      '#db2777',
      '#7e22ce',
    ];

    const option: any = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        position: 'top',
        renderMode: 'html',
        formatter: (params: any) => {
          if (!params.data) return '';

          let ptIndex = -1;
          if (
            params.seriesId === 'pvd-trajectory' ||
            params.seriesId === 'pvd-head'
          ) {
            ptIndex = Array.isArray(params.data) ? params.data[3] : -1;
          } else if (params.seriesId === 'pvd-arrows') {
            const cx = params.data[0];
            const cy = params.data[1];
            const found = this.pvdPrecomputedPoints.find(
              (p) =>
                Math.abs(p.cumX - cx) < 0.0001 && Math.abs(p.cumY - cy) < 0.0001
            );
            if (found) ptIndex = found.index;
          } else if (params.seriesId === 'pvd-end') {
            ptIndex = this.pvdAnimIndex;
          } else if (params.seriesId === 'pvd-start') {
            ptIndex = 0;
          }

          if (ptIndex < 0 || ptIndex >= this.pvdPrecomputedPoints.length) {
            if (params.seriesName === 'Net Displacement Vector') {
              const s = this.pvdSummary;
              if (!s) return '';
              return `<div style="padding:4px 8px;font-family:inherit;">
                <div style="font-size:12px;font-weight:700;color:#ef4444;margin-bottom:3px;">Net Displacement Vector</div>
                <div style="font-size:11px;">Magnitude: <b>${s.netMagnitude.toFixed(2)} ${s.unit}</b></div>
                <div style="font-size:11px;">Bearing: <b>${s.netBearing.toFixed(1)}° (${s.compassBearing})</b></div>
                <div style="font-size:11px;color:#94a3b8;">East: <b>${s.netX.toFixed(2)} ${s.unit}</b> | North: <b>${s.netY.toFixed(2)} ${s.unit}</b></div>
              </div>`;
            }
            return '';
          }

          const p = this.pvdPrecomputedPoints[ptIndex];
          let formattedTime = p.dateStr;
          try {
            const d = new Date(p.dateStr);
            if (!isNaN(d.getTime())) {
              formattedTime = formatDate(
                d,
                this.dateFormat || 'yyyy-MM-dd HH:mm:ss',
                'en-US',
                this.timezone
              );
            }
          } catch { }

          const gapBadge = p.isGap
            ? `<div style="font-size:10.5px;color:#f59e0b;font-weight:600;margin-top:3px;background:rgba(245,158,11,0.12);padding:2px 4px;border-radius:3px;">
                ⚠️ Data Gap (&gt;${this.pvdGapThresholdHours}h) - Displacement paused
              </div>`
            : '';

          return `<div style="padding:5px 8px;font-family:inherit;min-width:210px;line-height:1.45;">
            <div style="font-size:11px;color:#94a3b8;margin-bottom:2px;"><i class="pi pi-clock" style="font-size:10px;"></i> ${formattedTime} (Obs #${p.index + 1})</div>
            <div style="font-size:12px;font-weight:700;border-bottom:1px solid rgba(128,128,128,0.2);padding-bottom:3px;margin-bottom:4px;">
              Bin ${this.selectedPvdBin} Progressive Vector
            </div>
            <div style="font-size:11.5px;display:flex;justify-content:space-between;">
              <span>Current Speed:</span> <b>${p.speed.toFixed(3)} m/s (${p.speedKnots.toFixed(2)} kn)</b>
            </div>
            <div style="font-size:11.5px;display:flex;justify-content:space-between;">
              <span>Direction (${this.pvdDirectionConvention}):</span> <b>${p.directionTo.toFixed(1)}° (${p.compassTo})</b>
            </div>
            <div style="font-size:11px;color:#94a3b8;margin-top:2px;">
              East Velocity (U): <b>${p.u.toFixed(3)} m/s</b> | North (V): <b>${p.v.toFixed(3)} m/s</b>
            </div>
            <div style="font-size:11px;border-top:1px solid rgba(128,128,128,0.15);margin-top:4px;padding-top:3px;">
              Interval &Delta;t: <b>${this.formatPvdDuration(p.deltaT * 1000)}</b> | Step: &Delta;E <b>${p.deltaX.toFixed(1)}m</b>, &Delta;N <b>${p.deltaY.toFixed(1)}m</b>
            </div>
            <div style="font-size:11.5px;font-weight:600;color:#0284c7;margin-top:3px;">
              Cumul. East (X): <b>${p.cumX.toFixed(3)} ${this.pvdUnit}</b>
            </div>
            <div style="font-size:11.5px;font-weight:600;color:#0284c7;">
              Cumul. North (Y): <b>${p.cumY.toFixed(3)} ${this.pvdUnit}</b>
            </div>
            <div style="font-size:11px;color:#64748b;margin-top:2px;">
              Net Drift: <b>${p.netDist.toFixed(3)} ${this.pvdUnit}</b> @ <b>${p.netBearing.toFixed(1)}°</b>
            </div>
            ${gapBadge}
          </div>`;
        },
      },
      grid: {
        left: '7%',
        right: this.pvdColorMode === 'speed' ? '110px' : '6%',
        top: '40px',
        bottom: '65px',
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        name: `East (+) / West (-) Displacement (${this.pvdUnit})`,
        nameLocation: 'middle',
        nameGap: 30,
        nameTextStyle: {
          color: mainText,
          fontSize: 11,
          fontWeight: 600,
        },
        min: xBoundMin,
        max: xBoundMax,
        axisLine: {
          onZero: true,
          lineStyle: {
            color: mainText,
            width: 1.5,
          },
        },
        axisLabel: {
          color: mainText,
          fontSize: 10,
        },
        splitLine: {
          show: true,
          lineStyle: {
            color: subText ? subText + '25' : 'rgba(128, 128, 128, 0.18)',
            width: 0.6,
          },
        },
      },
      yAxis: {
        type: 'value',
        name: `North (+) / South (-) Displacement (${this.pvdUnit})`,
        nameLocation: 'middle',
        nameGap: 38,
        nameTextStyle: {
          color: mainText,
          fontSize: 11,
          fontWeight: 600,
        },
        min: yBoundMin,
        max: yBoundMax,
        axisLine: {
          onZero: true,
          lineStyle: {
            color: mainText,
            width: 1.5,
          },
        },
        axisLabel: {
          color: mainText,
          fontSize: 10,
        },
        splitLine: {
          show: true,
          lineStyle: {
            color: subText ? subText + '25' : 'rgba(128, 128, 128, 0.18)',
            width: 0.6,
          },
        },
      },
      visualMap:
        this.pvdColorMode === 'speed'
          ? {
            show: true,
            seriesIndex: [0],
            min: minSpd,
            max: maxSpd,
            precision: (maxSpd - minSpd) < 0.1 ? 3 : 2,
            dimension: 2,
            orient: 'vertical',
            right: 15,
            top: 'center',
            calculable: true,
            inRange: {
              color: pvdPalette,
            },
            text: [`Speed\n(${speedUnit})`, ''],
            textGap: 10,
            textStyle: {
              color: mainText,
              fontSize: 10,
            },
          }
          : null,
      dataZoom: [
        {
          type: 'slider',
          xAxisIndex: 0,
          filterMode: 'none',
          bottom: 8,
          height: 20,
          borderColor: 'transparent',
          backgroundColor: 'rgba(128, 128, 128, 0.08)',
          fillerColor: 'rgba(59, 130, 246, 0.25)',
          handleStyle: {
            color: '#3b82f6',
            borderColor: '#2563eb',
          },
          textStyle: {
            color: mainText,
            fontSize: 9.5,
          },
        },
        {
          type: 'slider',
          yAxisIndex: 0,
          filterMode: 'none',
          right: this.pvdColorMode === 'speed' ? 82 : 20,
          width: 16,
          borderColor: 'transparent',
          backgroundColor: 'rgba(128, 128, 128, 0.08)',
          fillerColor: 'rgba(59, 130, 246, 0.25)',
          handleStyle: {
            color: '#3b82f6',
            borderColor: '#2563eb',
          },
          textStyle: {
            color: mainText,
            fontSize: 9.5,
          },
        },
        {
          type: 'inside',
          xAxisIndex: 0,
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
        },
        {
          type: 'inside',
          yAxisIndex: 0,
          zoomOnMouseWheel: true,
          moveOnMouseMove: true,
        },
      ],
      toolbox: {
        feature: {
          saveAsImage: {
            title: 'Save Image',
            name: `PVD_${this.selectedFiles[0]?.file_name || 'ADCP'}_Bin${this.selectedPvdBin}`,
            backgroundColor: bgColor || '#ffffff',
            pixelRatio: 2,
          },
          dataZoom: {
            title: {
              zoom: 'Box Zoom',
              back: 'Reset Zoom',
            },
          },
          restore: {
            title: 'Reset',
          },
        },
        itemSize: 16,
        iconStyle: {
          borderColor: mainText,
        },
        emphasis: {
          iconStyle: {
            borderColor: '#0284c7',
          },
        },
        top: 6,
        right: 15,
      },
      series: [
        {
          id: 'pvd-trajectory',
          name: 'Progressive Trajectory',
          type: 'custom',
          renderItem: (params: any, api: any) => {
            const pt = api.coord([api.value(0), api.value(1)]);
            const prevPt = api.coord([api.value(4), api.value(5)]);
            const spd = api.value(2);
            const idx = api.value(3);
            const segColor =
              this.pvdColorMode === 'uniform'
                ? '#9333ea'
                : this.interpolatePaletteColor(spd, minSpd, maxSpd, pvdPalette);

            if (idx === 0) {
              return {
                type: 'circle',
                shape: { cx: pt[0], cy: pt[1], r: 2 },
                style: { fill: segColor },
              };
            }

            return {
              type: 'line',
              shape: {
                x1: prevPt[0],
                y1: prevPt[1],
                x2: pt[0],
                y2: pt[1],
              },
              style: {
                stroke: segColor,
                lineWidth: 2.8,
                lineCap: 'round',
              },
            };
          },
          data: trajectoryData,
          z: 5,
        },
        {
          id: 'pvd-arrows',
          name: 'Flow Direction',
          type: 'custom',
          renderItem: (params: any, api: any) => {
            const pt = api.coord([api.value(0), api.value(1)]);
            const u = api.value(2);
            const v = api.value(3);
            const arrowSpeed = api.value(4);
            const spd = Math.sqrt(u * u + v * v);
            if (spd < 0.005) return null;

            // In screen pixels: +u is right (+X), +v is up (-Y)
            const angle = Math.atan2(-v, u);
            const arrowLen = 13;
            const wingLen = 5.5;

            const tipX = pt[0] + arrowLen * 0.5 * Math.cos(angle);
            const tipY = pt[1] + arrowLen * 0.5 * Math.sin(angle);
            const tailX = pt[0] - arrowLen * 0.5 * Math.cos(angle);
            const tailY = pt[1] - arrowLen * 0.5 * Math.sin(angle);

            const leftWingX = tipX - wingLen * Math.cos(angle - Math.PI / 6);
            const leftWingY = tipY - wingLen * Math.sin(angle - Math.PI / 6);
            const rightWingX = tipX - wingLen * Math.cos(angle + Math.PI / 6);
            const rightWingY = tipY - wingLen * Math.sin(angle + Math.PI / 6);

            const arrowColor =
              this.pvdColorMode === 'uniform'
                ? '#f59e0b'
                : this.interpolatePaletteColor(
                  arrowSpeed,
                  minSpd,
                  maxSpd,
                  pvdPalette
                );
            const arrowStroke = 'rgba(0, 0, 0, 0.55)';

            return {
              type: 'group',
              children: [
                {
                  type: 'line',
                  shape: { x1: tailX, y1: tailY, x2: tipX, y2: tipY },
                  style: {
                    stroke: arrowColor,
                    lineWidth: 2,
                    lineCap: 'round',
                  },
                },
                {
                  type: 'polygon',
                  shape: {
                    points: [
                      [tipX, tipY],
                      [leftWingX, leftWingY],
                      [rightWingX, rightWingY],
                    ],
                  },
                  style: {
                    fill: arrowColor,
                    stroke: arrowStroke,
                    lineWidth: 0.5,
                  },
                },
              ],
            };
          },
          data: arrowData,
          z: 12,
        },
        {
          id: 'pvd-start',
          name: 'Start Point',
          type: 'scatter',
          data: [[0, 0]],
          symbol: 'circle',
          symbolSize: 13,
          itemStyle: {
            color: '#10b981',
            borderColor: '#ffffff',
            borderWidth: 2,
          },
          label: {
            show: true,
            formatter: 'Start (0,0)',
            position: 'top',
            color: mainText,
            fontWeight: 700,
            fontSize: 11,
          },
          z: 15,
        },
        {
          id: 'pvd-end',
          name: 'Current End',
          type: 'scatter',
          data: endData,
          symbol: 'circle',
          symbolSize: 14,
          itemStyle: {
            color: '#ef4444',
            borderColor: '#ffffff',
            borderWidth: 2,
          },
          label: {
            show: true,
            formatter: 'End',
            position: 'top',
            color: '#ef4444',
            fontWeight: 700,
            fontSize: 11,
          },
          z: 15,
        },
        {
          id: 'pvd-head',
          name: 'Active Observation',
          type: 'effectScatter',
          data: headData,
          rippleEffect: {
            brushType: 'stroke',
            scale: 3,
          },
          itemStyle: {
            color: '#f59e0b',
            shadowBlur: 8,
            shadowColor: '#f59e0b',
          },
          z: 16,
        },
        {
          id: 'pvd-net-vector',
          name: 'Net Displacement Vector',
          type: 'lines',
          coordinateSystem: 'cartesian2d',
          polyline: true,
          data: netLineData,
          lineStyle: {
            type: 'dashed',
            color: 'rgba(239, 68, 68, 0.7)',
            width: 2,
          },
          z: 6,
        },
      ],
    };

    chart.setOption(option, true);
    this.cdr.detectChanges();
  }

  updatePvdAnimationView(): void {
    if (this.pvdPrecomputedPoints.length === 0) return;
    const currentSlice = this.pvdPrecomputedPoints.slice(
      0,
      this.pvdAnimIndex + 1
    );
    this.pvdCurrentPoint = this.pvdPrecomputedPoints[this.pvdAnimIndex] || null;

    if (this.pvdChartInstance && !this.pvdChartInstance.isDisposed()) {
      const trajectoryData = this.buildPvdTrajectoryData(currentSlice);
      const arrowData = this.samplePvdArrows(currentSlice);
      const headData = this.pvdCurrentPoint
        ? [
          [
            this.pvdCurrentPoint.cumX,
            this.pvdCurrentPoint.cumY,
            this.pvdCurrentPoint.speed,
          ],
        ]
        : [];
      const endPoint = currentSlice[currentSlice.length - 1];
      const endData = endPoint ? [[endPoint.cumX, endPoint.cumY]] : [];
      const netLineData =
        this.pvdShowNetVector && endPoint
          ? [
            {
              coords: [
                [0, 0],
                [endPoint.cumX, endPoint.cumY],
              ],
            },
          ]
          : [];

      this.pvdChartInstance.setOption(
        {
          series: [
            {
              id: 'pvd-trajectory',
              data: trajectoryData,
            },
            {
              id: 'pvd-arrows',
              data: arrowData,
            },
            {
              id: 'pvd-head',
              data: headData,
            },
            {
              id: 'pvd-end',
              data: endData,
            },
            {
              id: 'pvd-net-vector',
              data: netLineData,
            },
          ],
        },
        false
      );
    }
    this.cdr.detectChanges();
  }

  togglePvdAnimation(): void {
    if (this.pvdIsPlaying) {
      this.pausePvdAnimation();
    } else {
      this.playPvdAnimation();
    }
  }

  playPvdAnimation(): void {
    if (this.pvdPrecomputedPoints.length === 0) return;
    if (this.pvdAnimIndex >= this.pvdPrecomputedPoints.length - 1) {
      this.pvdAnimIndex = 0;
    }
    this.pvdIsPlaying = true;
    this.stopPvdAnimTimer();

    const total = this.pvdPrecomputedPoints.length;
    const fps = 25;
    const targetDurationSec = 12;
    const totalFrames = fps * targetDurationSec;
    const baseStep = Math.max(1, Math.round(total / totalFrames));

    this.pvdAnimTimer = setInterval(() => {
      const step = Math.max(1, Math.round(baseStep * this.pvdAnimSpeed));
      this.pvdAnimIndex += step;
      if (this.pvdAnimIndex >= total - 1) {
        this.pvdAnimIndex = total - 1;
        this.pausePvdAnimation();
      }
      this.updatePvdAnimationView();
    }, 1000 / fps);
  }

  pausePvdAnimation(): void {
    this.pvdIsPlaying = false;
    this.stopPvdAnimTimer();
  }

  stopPvdAnimTimer(): void {
    if (this.pvdAnimTimer) {
      clearInterval(this.pvdAnimTimer);
      this.pvdAnimTimer = null;
    }
  }

  resetPvdAnimation(): void {
    this.pausePvdAnimation();
    this.pvdAnimIndex = 0;
    this.updatePvdAnimationView();
  }

  showFullPvdAnimation(): void {
    this.pausePvdAnimation();
    this.pvdAnimIndex = Math.max(0, this.pvdPrecomputedPoints.length - 1);
    this.updatePvdAnimationView();
  }

  onPvdScrubberChange(event: any): void {
    const val = parseInt(event.target.value, 10);
    if (!isNaN(val) && val >= 0 && val < this.pvdPrecomputedPoints.length) {
      this.pvdAnimIndex = val;
      this.updatePvdAnimationView();
    }
  }

  setPvdAnimSpeed(speed: number): void {
    this.pvdAnimSpeed = speed;
    if (this.pvdIsPlaying) {
      this.playPvdAnimation();
    }
  }

  onPvdBinChange(): void {
    this.pausePvdAnimation();
    this.pvdAnimIndex = 0;
    this.renderProgressiveVector();
  }

  onPvdDateChange(): void {
    this.pausePvdAnimation();
    this.pvdAnimIndex = 0;
    this.renderProgressiveVector();
  }

  onPvdDateReset(): void {
    if (this.fullData && this.fullData.length > 0) {
      this.pvdDateRange = [
        new Date(this.fullData[0].date),
        new Date(this.fullData[this.fullData.length - 1].date),
      ];
    } else {
      this.pvdDateRange = [];
    }
    this.pausePvdAnimation();
    this.pvdAnimIndex = 0;
    this.renderProgressiveVector();
  }

  setPvdPresetRange(preset: 'all' | '12h' | '24h' | '48h'): void {
    if (!this.fullData || this.fullData.length === 0) return;
    const start = new Date(this.fullData[0].date);
    if (preset === 'all') {
      const end = new Date(this.fullData[this.fullData.length - 1].date);
      this.pvdDateRange = [start, end];
    } else {
      const hours = preset === '12h' ? 12.4 : preset === '24h' ? 24.8 : 48;
      const end = new Date(start.getTime() + hours * 3600 * 1000);
      this.pvdDateRange = [start, end];
    }
    this.pausePvdAnimation();
    this.pvdAnimIndex = 0;
    this.renderProgressiveVector();
  }

  setPvdDirectionConvention(conv: 'TO' | 'FROM'): void {
    if (this.pvdDirectionConvention === conv) return;
    this.pvdDirectionConvention = conv;
    this.renderProgressiveVector();
  }

  setPvdColorMode(mode: 'speed' | 'uniform'): void {
    if (this.pvdColorMode === mode) return;
    this.pvdColorMode = mode;
    this.renderProgressiveVector();
  }

  setPvdUnit(unit: 'km' | 'm'): void {
    if (this.pvdUnit === unit) return;
    this.pvdUnit = unit;
    this.renderProgressiveVector();
  }

  togglePvdArrows(): void {
    this.pvdShowArrows = !this.pvdShowArrows;
    this.renderProgressiveVector();
  }

  togglePvdNetVector(): void {
    this.pvdShowNetVector = !this.pvdShowNetVector;
    this.renderProgressiveVector();
  }

  onPvdGapThresholdChange(): void {
    this.renderProgressiveVector();
  }

  exportPvdCsv(): void {
    if (!this.pvdPrecomputedPoints || this.pvdPrecomputedPoints.length === 0) {
      this.toast.error('No progressive vector data available to export');
      return;
    }

    const headers = [
      'Timestamp',
      'Current_Speed_m_s',
      'Current_Speed_knots',
      'Current_Direction_deg',
      'Direction_Convention',
      'East_Velocity_U_m_s',
      'North_Velocity_V_m_s',
      'Time_Interval_sec',
      'Incremental_East_m',
      'Incremental_North_m',
      'Cumulative_East_m',
      'Cumulative_North_m',
      'Cumulative_East_km',
      'Cumulative_North_km',
      'Net_Distance_km',
      'Net_Bearing_deg',
      'Data_Gap_Flag',
    ];

    const rows = this.pvdPrecomputedPoints.map((p) => [
      `"${p.dateStr}"`,
      p.speed.toFixed(3),
      p.speedKnots.toFixed(3),
      p.directionOrig.toFixed(1),
      `"${this.pvdDirectionConvention}"`,
      p.u.toFixed(4),
      p.v.toFixed(4),
      p.deltaT,
      p.deltaX.toFixed(2),
      p.deltaY.toFixed(2),
      p.cumX_m.toFixed(2),
      p.cumY_m.toFixed(2),
      (p.cumX_m / 1000).toFixed(4),
      (p.cumY_m / 1000).toFixed(4),
      (p.netDist * (this.pvdUnit === 'km' ? 1 : 0.001)).toFixed(4),
      p.netBearing.toFixed(1),
      p.isGap ? 'YES' : 'NO',
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join(
      '\r\n'
    );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const fileName = `PVD_${this.selectedFiles[0]?.file_name || 'ADCP'}_Bin${this.selectedPvdBin
      }_${this.pvdDirectionConvention}.csv`;

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    this.toast.success('Progressive Vector CSV exported successfully');
  }

  formatPvdDuration(ms: number): string {
    const totalSec = Math.floor(Math.abs(ms) / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    if (days > 0) return `${days}d ${hours}h ${mins}m`;
    if (hours > 0) return `${hours}h ${mins}m`;
    return `${mins}m`;
  }

  getCompassHeading(deg: number): string {
    if (deg == null || isNaN(deg)) return '';
    const directions = [
      'N',
      'NNE',
      'NE',
      'ENE',
      'E',
      'ESE',
      'SE',
      'SSE',
      'S',
      'SSW',
      'SW',
      'WSW',
      'W',
      'WNW',
      'NW',
      'NNW',
    ];
    const index = Math.round(((deg % 360 + 360) % 360) / 22.5) % 16;
    return directions[index];
  }

  onWaveBurstChange(): void {
    this.renderWaveSpectrumChart();
  }

  renderWaveHeightPeriodChart(): void {
    const el = document.getElementById('waveHeightPeriodChart');
    if (!el || this.waveData.length === 0) return;

    const existing = echarts.getInstanceByDom(el);
    if (existing) existing.dispose();
    const chart = echarts.init(el);
    this.addChartInstance(chart, el);

    const style = getComputedStyle(document.body);
    const mainText = style.getPropertyValue('--text-color').trim() || '#334155';
    const hUnit = this.waveMeta?.wave_height_unit_to || 'm';
    const pUnit = this.waveMeta?.wave_period_unit_to || 's';

    const valid = this.waveData.filter((w) => w && w.is_valid !== false);
    const hm0Data = valid.map((w) => [w.datetime, w.hm0]);
    const hmaxData = valid.map((w) => [w.datetime, w.hmax]);
    const tpData = valid.map((w) => [w.datetime, w.tp]);
    const tm02Data = valid.map((w) => [w.datetime, w.tm02]);

    chart.setOption({
      tooltip: { trigger: 'axis' },
      legend: {
        data: [`Hm0 (${hUnit})`, `Hmax (${hUnit})`, `Tp (${pUnit})`, `Tm02 (${pUnit})`],
        textStyle: { color: mainText },
      },
      grid: { left: '6%', right: '6%', top: '14%', bottom: '15%', containLabel: true },
      dataZoom: [{ type: 'inside' }, { type: 'slider' }],
      xAxis: { type: 'time', axisLabel: { color: mainText } },
      yAxis: [
        { type: 'value', name: `Height (${hUnit})`, axisLabel: { color: mainText }, nameTextStyle: { color: mainText } },
        { type: 'value', name: `Period (${pUnit})`, axisLabel: { color: mainText }, nameTextStyle: { color: mainText } },
      ],
      series: [
        { name: `Hm0 (${hUnit})`, type: 'line', yAxisIndex: 0, data: hm0Data, smooth: true, itemStyle: { color: '#0284c7' } },
        { name: `Hmax (${hUnit})`, type: 'line', yAxisIndex: 0, data: hmaxData, smooth: true, itemStyle: { color: '#0ea5e9' }, lineStyle: { type: 'dashed' } },
        { name: `Tp (${pUnit})`, type: 'line', yAxisIndex: 1, data: tpData, smooth: true, itemStyle: { color: '#f97316' } },
        { name: `Tm02 (${pUnit})`, type: 'line', yAxisIndex: 1, data: tm02Data, smooth: true, itemStyle: { color: '#eab308' } },
      ],
    });
  }

  renderWaveDirectionChart(): void {
    const el = document.getElementById('waveDirectionChart');
    if (!el || this.waveData.length === 0) return;

    const existing = echarts.getInstanceByDom(el);
    if (existing) existing.dispose();
    const chart = echarts.init(el);
    this.addChartInstance(chart, el);

    const style = getComputedStyle(document.body);
    const mainText = style.getPropertyValue('--text-color').trim() || '#334155';
    const dUnit = this.waveMeta?.wave_direction_unit_to || '°';

    const valid = this.waveData.filter((w) => w && w.is_valid !== false);
    const peakDir = valid.map((w) => [w.datetime, w.peak_direction]);
    const meanDir = valid.map((w) => [w.datetime, w.mean_direction]);
    const spread = valid.map((w) => [w.datetime, w.directional_spread]);

    chart.setOption({
      tooltip: { trigger: 'axis' },
      legend: {
        data: [`Peak Dir (${dUnit})`, `Mean Dir (${dUnit})`, `Spread (${dUnit})`],
        textStyle: { color: mainText },
      },
      grid: { left: '6%', right: '6%', top: '14%', bottom: '15%', containLabel: true },
      dataZoom: [{ type: 'inside' }, { type: 'slider' }],
      xAxis: { type: 'time', axisLabel: { color: mainText } },
      yAxis: [
        { type: 'value', name: `Direction (${dUnit})`, min: 0, max: dUnit === '°' ? 360 : undefined, axisLabel: { color: mainText }, nameTextStyle: { color: mainText } },
        { type: 'value', name: `Spread (${dUnit})`, axisLabel: { color: mainText }, nameTextStyle: { color: mainText } },
      ],
      series: [
        { name: `Peak Dir (${dUnit})`, type: 'scatter', yAxisIndex: 0, data: peakDir, itemStyle: { color: '#10b981' } },
        { name: `Mean Dir (${dUnit})`, type: 'line', yAxisIndex: 0, data: meanDir, smooth: true, itemStyle: { color: '#3b82f6' } },
        { name: `Spread (${dUnit})`, type: 'line', yAxisIndex: 1, data: spread, smooth: true, itemStyle: { color: '#a855f7' }, lineStyle: { type: 'dashed' } },
      ],
    });
  }

  renderWaveSpectrumChart(): void {
    const el = document.getElementById('waveSpectrumChart');
    if (!el || this.waveData.length === 0) return;

    const burst =
      this.waveData[this.selectedWaveBurstIndex] ||
      this.waveData.find((w) => Array.isArray(w?.frequency_bins) && w.frequency_bins.length > 0);
    if (!burst || !Array.isArray(burst.frequency_bins)) return;

    const existing = echarts.getInstanceByDom(el);
    if (existing) existing.dispose();
    const chart = echarts.init(el);
    this.addChartInstance(chart, el);

    const style = getComputedStyle(document.body);
    const mainText = style.getPropertyValue('--text-color').trim() || '#334155';

    const pairs = burst.frequency_bins.map((f: number, idx: number) => [
      f,
      burst.energy_spectrum?.[idx] ?? 0,
    ]);

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        formatter: (params: any) => {
          const pt = params?.[0];
          if (!pt?.data) return '';
          return `Freq: <b>${pt.data[0]} Hz</b><br/>Energy: <b>${Number(pt.data[1]).toFixed(4)} m²/Hz</b>`;
        },
      },
      grid: { left: '7%', right: '5%', top: '12%', bottom: '14%', containLabel: true },
      xAxis: { type: 'value', name: 'Frequency (Hz)', axisLabel: { color: mainText }, nameTextStyle: { color: mainText } },
      yAxis: { type: 'value', name: 'Energy Density (m²/Hz)', axisLabel: { color: mainText }, nameTextStyle: { color: mainText } },
      series: [
        {
          name: 'Wave Energy Spectrum',
          type: 'line',
          smooth: true,
          areaStyle: { opacity: 0.25 },
          data: pairs,
          itemStyle: { color: '#0284c7' },
        },
      ],
    });
  }
}
