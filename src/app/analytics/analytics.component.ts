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

  totalRecords: number = 0;
  lazyParams: any = {
    first: 0,
    rows: 20,
  };
  private fullData: ApiData[] = [];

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

    // Clear all data and state before fetching
    this.fullData = [];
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

            // Set Units
            this.units.battery = this.fullData[0].battery_unit_to;
            this.units.currentDirection =
              this.fullData[0].current_direction_unit_to;
            this.units.currentSpeed = this.fullData[0].current_speed_unit_to;
            this.units.depth = this.fullData[0].depth_unit_to;
            this.units.waterLevel = this.fullData[0].water_level_unit_to;
            this.units.latandlong = this.fullData[0].coord_unit_to;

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
    });
  }

  private cleanupCharts() {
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
              type: chartType,
              itemStyle: { color: color },
              lineStyle: { color: color, type: 'dashed' },
              showSymbol: false,
              symbolSize: 8,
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
                type: chartType,
                itemStyle: { color: color },
                lineStyle: { color: color, type: 'dashed' },
                showSymbol: false,
                symbolSize: 8,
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

    const directionLabels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const speedLabelUnit = speedUnit === 'knots' ? 'knots' : 'm/s';

    const binDepthText = this.getBinDepthLabel(binNumber);
    const graphicElements: any[] = [
      {
        type: 'text',
        right: '3%',
        top: '12%',
        style: {
          text: `(${speedLabelUnit})`,
          fill: mainText,
          font: 'bold 10px sans-serif',
          textAlign: 'left',
        },
      },
    ];
    if (binDepthText) {
      graphicElements.push({
        type: 'text',
        left: '3%',
        bottom: '3%',
        style: {
          text: `Depth: ${binDepthText}`,
          fill: mainText,
          font: '11px sans-serif',
          textAlign: 'left',
        },
      });
    }
    const graphic = {
      elements: graphicElements,
    };

    const speedCategories = [
      '<0.5',
      '0.5-2',
      '2-4',
      '4-6',
      '6-8',
      '>8',
    ] as const;
    const speedColors = [
      '#0000FF',
      '#3399FF',
      '#66CCFF',
      '#FFFF66',
      '#FF9933',
      '#FF3300',
    ];

    type SpeedCategory = (typeof speedCategories)[number];
    type DirectionBin = Record<
      SpeedCategory,
      { count: number; averageSpeed: number; totalSpeed: number }
    >;

    const categorizeSpeed = (speed: number): SpeedCategory => {
      if (speed < 0.5) return '<0.5';
      if (speed < 2) return '0.5-2';
      if (speed < 4) return '2-4';
      if (speed < 6) return '4-6';
      if (speed < 8) return '6-8';
      return '>8';
    };

    const dataBins: DirectionBin[] = directionLabels.map(() => ({
      '<0.5': { count: 0, averageSpeed: 0, totalSpeed: 0 },
      '0.5-2': { count: 0, averageSpeed: 0, totalSpeed: 0 },
      '2-4': { count: 0, averageSpeed: 0, totalSpeed: 0 },
      '4-6': { count: 0, averageSpeed: 0, totalSpeed: 0 },
      '6-8': { count: 0, averageSpeed: 0, totalSpeed: 0 },
      '>8': { count: 0, averageSpeed: 0, totalSpeed: 0 },
    }));

    averagedPolarData.forEach(({ speed, direction }) => {
      const normalizedDirection =
        directionUnit === 'radians' ? direction * (180 / Math.PI) : direction;
      const normalizedDeg = ((normalizedDirection % 360) + 360) % 360;
      const directionIndex = Math.round(normalizedDeg / 45) % 8;
      const speedCategory = categorizeSpeed(speed);

      dataBins[directionIndex][speedCategory].count += 1;
      dataBins[directionIndex][speedCategory].totalSpeed += speed;
      dataBins[directionIndex][speedCategory].averageSpeed =
        dataBins[directionIndex][speedCategory].totalSpeed /
        dataBins[directionIndex][speedCategory].count;
    });

    const seriesData = speedCategories.map((speedCategory, index) => ({
      name: speedCategory,
      type: 'bar',
      stack: 'wind-speed',
      coordinateSystem: 'polar',
      data: dataBins.map((bin) => ({
        value: bin[speedCategory].count,
        averageSpeed: bin[speedCategory].averageSpeed,
      })),
      itemStyle: {
        color: speedColors[index],
      },
    }));

    const option: any = {
      polar: {
        center: ['42%', '53%'],
        radius: '62%',
      },
      legend: {
        show: true,
        data: speedCategories,
        orient: 'vertical',
        top: 'middle',
        right: '2%',
        itemWidth: 12,
        itemHeight: 10,
        itemGap: 5,
        textStyle: {
          color: mainText,
          fontSize: 10,
        },
      },
      graphic,
      angleAxis: {
        type: 'category',
        data: directionLabels,
        boundaryGap: true,
        startAngle: 110,
        axisLabel: {
          color: mainText,
          fontSize: 10,
        },
      },
      radiusAxis: {
        min: 0,
        axisLabel: {
          color: mainText,
          fontSize: 9,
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
        top: 10,
        right: 15,
      },
      tooltip: {
        trigger: 'item',
        renderMode: 'html',
        formatter: (params: any) => {
          const speedCategory = params.seriesName;
          const count = params.data.value;
          const avgSpd = params.data.averageSpeed;
          const binLabel =
            binNumber != null ? `<strong>Bin ${binNumber}</strong><br/>` : '';
          if (count === 0) {
            return `${binLabel}${speedCategory}: No data`;
          }
          return `${binLabel}Range: ${speedCategory}<br/>Samples: ${count}<br/>Average Speed: ${avgSpd.toFixed(
            3
          )} ${speedUnit}`;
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
}
