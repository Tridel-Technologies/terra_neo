import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { InputTextModule } from 'primeng/inputtext';
import { ToastrService } from 'ngx-toastr';
import { GlobalConfig } from '../../global/app.global';
import {
  OverallReportConfig,
  OverallReportDbFileItem,
  OverallReportSections,
} from './overall-report.model';
import { OverallReportService } from './overall-report.service';
import { OverallReportChartsService } from './overall-report-charts.service';
import { OverallReportPdfService } from './overall-report-pdf.service';
import { OverallReportDocxService } from './overall-report-docx.service';

@Component({
  selector: 'app-overall-report',
  standalone: true,
  imports: [CommonModule, FormsModule, HttpClientModule, InputTextModule],
  providers: [OverallReportService, OverallReportChartsService, OverallReportPdfService, OverallReportDocxService],
  templateUrl: './overall-report.component.html',
  styleUrl: './overall-report.component.css',
})
export class OverallReportComponent implements OnInit, OnChanges {
  @Input() folders: any[] = [];
  @Input() useProcessed: boolean = false;
  @Output() reportGenerated = new EventEmitter<void>();

  internalFolders: any[] = [];
  selectedFolderKey: string = '';
  isLoadingFiles: boolean = false;
  selectedFiles: OverallReportDbFileItem[] = [];
  searchQuery: string = '';
  isGenerating: boolean = false;
  exportFormat: 'both' | 'pdf' | 'docx' = 'both';
  progressMessage: string = '';
  errorMessage: string = '';
  private baseUrl: string = new GlobalConfig().baseUrl;

  readonly sectionOptions: Array<{ key: keyof OverallReportSections; label: string }> = [
    { key: 'introduction', label: '1. Introduction' },
    { key: 'scopeOfWork', label: '2. Scope of work' },
    { key: 'equipmentDetails', label: '3. Equipment Details' },
    { key: 'waterLevelObservation', label: '4. Water level observation' },
    { key: 'speedVsDirection', label: '5. Speed vs Direction Data Analysis & Plots' },
    { key: 'tidalStreamHW', label: '6. Tidal Stream referred to High Water' },
    { key: 'deliverables', label: '7. Deliverables' },
    { key: 'annexure1', label: '8. Annexure -1 (Distribution Tables & Plots)' },
  ];

  private defaultSections(): OverallReportSections {
    return {
      introduction: true,
      scopeOfWork: true,
      equipmentDetails: true,
      waterLevelObservation: true,
      speedVsDirection: true,
      tidalStreamHW: true,
      deliverables: true,
      annexure1: true,
    };
  }

  config: OverallReportConfig = {
    projectName: 'Marine Current & Tidal Observation Survey',
    reportTitle: 'Current Meter / ADCP Observation Report',
    preparedBy: 'Survey & Land Registration Bureau / TERRA Neo',
    sections: this.defaultSections(),
  };

  get selectedSectionsCount(): number {
    const s = this.config.sections;
    if (!s) return 0;
    return this.sectionOptions.filter((opt) => s[opt.key]).length;
  }

  setAllSections(checked: boolean): void {
    if (!this.config.sections) {
      this.config.sections = this.defaultSections();
    }
    for (const opt of this.sectionOptions) {
      this.config.sections[opt.key] = checked;
    }
  }

  constructor(
    private overallService: OverallReportService,
    private pdfService: OverallReportPdfService,
    private docxService: OverallReportDocxService,
    private toast: ToastrService,
    private http: HttpClient
  ) { }

  ngOnInit(): void {
    if (Array.isArray(this.folders) && this.folders.length > 0) {
      this.internalFolders = this.folders;
    } else {
      this.loadDbFiles();
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['folders'] && Array.isArray(this.folders) && this.folders.length > 0) {
      this.internalFolders = this.folders;
    }
  }

  loadDbFiles(): void {
    this.isLoadingFiles = true;
    this.http.get<any>(`${this.baseUrl}files`).subscribe({
      next: (res) => {
        this.internalFolders = res?.data || (Array.isArray(res) ? res : []);
        this.isLoadingFiles = false;
      },
      error: () => {
        this.isLoadingFiles = false;
      },
    });
  }

  get activeFormat(): string | null {
    return this.selectedFiles.length > 0 ? this.selectedFiles[0].format : null;
  }

  private get sourceFolders(): any[] {
    return Array.isArray(this.internalFolders) && this.internalFolders.length > 0
      ? this.internalFolders
      : this.folders || [];
  }

  get availableFolders(): Array<{ key: string; folder_name: string; fileCount: number }> {
    return this.sourceFolders.map((folder, index) => ({
      key: String(folder?.folder_id ?? folder?.folder_name ?? index),
      folder_name: folder?.folder_name || `Folder ${index + 1}`,
      fileCount: Array.isArray(folder?.files) ? folder.files.length : 0,
    }));
  }

  onFolderChange(): void {
    this.searchQuery = '';
  }

  get allDbFiles(): Array<{
    file_id: number;
    file_name: string;
    folder_name: string;
    format: string;
    is_processed: boolean;
    blank_space?: any;
    bin_interval?: any;
    instrument_meta?: any;
  }> {
    if (!this.selectedFolderKey) {
      return [];
    }

    const folderIndex = this.sourceFolders.findIndex(
      (folder, index) => String(folder?.folder_id ?? folder?.folder_name ?? index) === this.selectedFolderKey
    );
    if (folderIndex < 0) return [];

    const folder = this.sourceFolders[folderIndex];
    const fName = folder?.folder_name || 'Folder';
    const out: any[] = [];
    for (const f of folder?.files || []) {
      const fmt = this.overallService.resolveDbFileFormat(f);
      out.push({
        file_id: f.file_id,
        file_name: f.file_name,
        folder_name: fName,
        format: fmt,
        is_processed: Boolean(f.is_processed),
        blank_space: f.blank_space,
        bin_interval: f.bin_interval,
        instrument_meta: f.instrument_meta,
      });
    }

    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return out;
    return out.filter(
      (f) =>
        f.file_name.toLowerCase().includes(q) ||
        f.format.toLowerCase().includes(q)
    );
  }

  isSelected(fileId: number): boolean {
    return this.selectedFiles.some((f) => f.file_id === fileId);
  }

  isFormatCompatible(format: string): boolean {
    return !this.activeFormat || this.activeFormat === format;
  }

  toggleDbFile(f: {
    file_id: number;
    file_name: string;
    folder_name: string;
    format: string;
    is_processed: boolean;
    blank_space?: any;
    bin_interval?: any;
    instrument_meta?: any;
  }): void {
    this.errorMessage = '';
    const existingIdx = this.selectedFiles.findIndex((s) => s.file_id === f.file_id);
    if (existingIdx >= 0) {
      this.selectedFiles.splice(existingIdx, 1);
      return;
    }

    if (this.activeFormat && f.format !== this.activeFormat) {
      const msg = `Cannot mix formats: "${f.file_name}" is .${f.format}, but selected files are .${this.activeFormat}. All files for the Overall Report must have the same format.`;
      this.errorMessage = msg;
      this.toast.warning(msg, 'Same Format Required', { timeOut: 4500 });
      return;
    }

    const baseName = f.file_name.replace(/\.[^/.]+$/, '').trim() || f.file_name;
    const metaCoords = this.overallService.extractLatLonFromRows([], f.instrument_meta);
    const newItem: OverallReportDbFileItem = {
      id: `${f.file_id}`,
      file_id: f.file_id,
      fileName: f.file_name,
      folderName: f.folder_name,
      format: f.format,
      is_processed: f.is_processed,
      blank_space: f.blank_space,
      bin_interval: f.bin_interval,
      locationName: baseName,
      latitude: metaCoords.lat,
      longitude: metaCoords.lon,
      coordsLoading: !metaCoords.lat || !metaCoords.lon,
    };

    this.selectedFiles.push(newItem);

    if (!metaCoords.lat || !metaCoords.lon) {
      void this.populateCoordinatesFromFile(newItem, f.instrument_meta);
    }
  }

  private async populateCoordinatesFromFile(
    item: OverallReportDbFileItem,
    instrumentMeta?: any
  ): Promise<void> {
    try {
      const rows = await this.overallService.fetchDbFileRows(
        item.file_id,
        item.is_processed,
        this.useProcessed,
        this.baseUrl
      );
      const coords = this.overallService.extractLatLonFromRows(rows, instrumentMeta);
      if (!item.latitude?.trim() && coords.lat) {
        item.latitude = coords.lat;
      }
      if (!item.longitude?.trim() && coords.lon) {
        item.longitude = coords.lon;
      }
    } catch {
      // Keep user-editable fields empty if coordinate fetch fails
    } finally {
      item.coordsLoading = false;
    }
  }

  moveFile(index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= this.selectedFiles.length) return;
    const copy = [...this.selectedFiles];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    this.selectedFiles = copy;
  }

  removeFile(index: number): void {
    this.selectedFiles.splice(index, 1);
    if (this.selectedFiles.length === 0) {
      this.errorMessage = '';
    }
  }

  resetForm(): void {
    this.selectedFolderKey = '';
    this.searchQuery = '';
    this.selectedFiles = [];
    this.exportFormat = 'both';
    this.errorMessage = '';
    this.progressMessage = '';
    this.config = {
      projectName: 'Marine Current & Tidal Observation Survey',
      reportTitle: 'Current Meter / ADCP Observation Report',
      preparedBy: 'Survey & Land Registration Bureau / TERRA Neo',
      sections: this.defaultSections(),
    };
  }

  async generateReport(): Promise<void> {
    if (this.selectedFiles.length === 0 || this.isGenerating) return;
    if (this.selectedSectionsCount === 0) {
      this.toast.warning('Please select at least one report section to export.', 'No Sections Selected');
      return;
    }
    this.isGenerating = true;
    this.errorMessage = '';
    this.progressMessage = 'Fetching database records...';

    try {
      const aggregated = await this.overallService.aggregateDatabaseFiles(
        this.selectedFiles,
        this.useProcessed,
        this.baseUrl,
        this.config,
        (msg) => {
          this.progressMessage = msg;
        }
      );

      const downloaded: string[] = [];
      if (this.exportFormat === 'both' || this.exportFormat === 'pdf') {
        this.progressMessage = 'Compiling PDF report & rendering Annexure-1 heatmaps...';
        const pdfName = await this.pdfService.generateAndDownloadPdf(aggregated, (msg) => {
          this.progressMessage = msg;
        });
        downloaded.push(pdfName);
      }

      if (this.exportFormat === 'both' || this.exportFormat === 'docx') {
        this.progressMessage = 'Compiling Word (.docx) report & embedding charts...';
        const docxName = await this.docxService.generateAndDownloadDocx(aggregated, (msg) => {
          this.progressMessage = msg;
        });
        downloaded.push(docxName);
      }

      this.toast.success(`Downloaded ${downloaded.join(' & ')}`, 'Overall Report Ready');
      this.resetForm();
      this.reportGenerated.emit();
    } catch (err: any) {
      const msg = err?.message || 'Failed to generate Overall Report.';
      this.errorMessage = msg;
      this.toast.error(msg, 'Overall Report Error');
    } finally {
      this.isGenerating = false;
      this.progressMessage = '';
    }
  }
}
