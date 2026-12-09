import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  QualityIssue,
  QualitySummary,
  UserAction,
  BinIssueDetail,
} from './data-quality.model';
import { DataQualityService } from './data-quality.service';

@Component({
  selector: 'app-data-quality-report',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './data-quality-report.component.html',
  styleUrl: './data-quality-report.component.css',
})
export class DataQualityReportComponent implements OnChanges {
  @Input() visible: boolean = false;
  @Input() issues: QualityIssue[] = [];
  @Input() summary: QualitySummary | null = null;
  @Input() originalFileWiseData: { [fileName: string]: any[] } = {};

  @Output() onContinue = new EventEmitter<{
    reviewedData: { [fileName: string]: any[] };
    summary: QualitySummary;
  }>();
  @Output() onCancel = new EventEmitter<void>();

  // Filter & Search State
  activeTab: 'all' | 'speed' | 'direction' | 'water_level' | 'tilt' | 'other' | 'gap' | 'role' = 'all';
  searchQuery: string = '';
  selectedDecision: 'all' | UserAction = 'all';

  // Pagination State
  pageSize: number = 25;
  currentPage: number = 1;

  // Expanded rows map: issueId -> boolean
  expandedRows: { [issueId: string]: boolean } = {};

  // Selection
  selectAllFiltered: boolean = false;

  // Local live summary
  liveSummary: QualitySummary | null = null;

  Math = Math;

  constructor(private qualityService: DataQualityService) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['issues'] || changes['summary']) {
      this.recalculateLiveSummary();
      this.currentPage = 1;
    }
  }

  setTab(tab: 'all' | 'speed' | 'direction' | 'water_level' | 'tilt' | 'other' | 'gap' | 'role'): void {
    this.activeTab = tab;
    this.currentPage = 1;
  }

  // --- Filtering & Sorting ---

  get filteredIssues(): QualityIssue[] {
    if (!this.issues) return [];

    let result = this.issues;

    // Tab filter: groups spikes and drops by parameter category
    if (this.activeTab === 'speed') {
      result = result.filter(
        (i) =>
          i.paramCategory === 'speed' ||
          i.binIssues?.some((b) => b.paramCategory === 'speed')
      );
    } else if (this.activeTab === 'direction') {
      result = result.filter(
        (i) =>
          i.paramCategory === 'direction' ||
          i.binIssues?.some((b) => b.paramCategory === 'direction')
      );
    } else if (this.activeTab === 'water_level') {
      result = result.filter(
        (i) =>
          i.paramCategory === 'water_level' ||
          i.binIssues?.some((b) => b.paramCategory === 'water_level')
      );
    } else if (this.activeTab === 'tilt') {
      result = result.filter((i) => i.primaryType === 'tilt' || i.paramCategory === 'tilt');
    } else if (this.activeTab === 'other') {
      result = result.filter(
        (i) =>
          i.paramCategory === 'other' ||
          i.binIssues?.some((b) => b.paramCategory === 'other')
      );
    } else if (this.activeTab === 'gap') {
      result = result.filter((i) => i.primaryType === 'gap' || !!i.gapIssue);
    } else if (this.activeTab === 'role') {
      result = result.filter(
        (i) =>
          i.primaryType === 'missing_role' ||
          i.primaryType === 'invalid_role' ||
          !!i.roleIssue
      );
    }

    // Decision filter
    if (this.selectedDecision !== 'all') {
      result = result.filter((i) => i.userDecision === this.selectedDecision);
    }

    // Search query
    if (this.searchQuery && this.searchQuery.trim() !== '') {
      const q = this.searchQuery.toLowerCase().trim();
      result = result.filter(
        (i) =>
          String(i.rowIndex).includes(q) ||
          i.timestamp.toLowerCase().includes(q) ||
          i.description.toLowerCase().includes(q) ||
          i.binIssues?.some(
            (b) =>
              b.binName.toLowerCase().includes(q) ||
              b.binKey.toLowerCase().includes(q)
          ) ||
          (i.roleIssue && String(i.roleIssue.originalRole).toLowerCase().includes(q))
      );
    }

    return result;
  }

  get paginatedIssues(): QualityIssue[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredIssues.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredIssues.length / this.pageSize));
  }

  // --- Selection & Bulk Actions ---

  toggleSelectAll(): void {
    const list = this.filteredIssues;
    for (const item of list) {
      item.selected = this.selectAllFiltered;
    }
  }

  getSelectedCount(): number {
    return this.issues.filter((i) => i.selected).length;
  }

  isBulkActive(decision: UserAction): boolean {
    const selected = this.issues.filter((i) => i.selected);
    const targets = selected.length > 0 ? selected : this.filteredIssues;
    if (targets.length === 0) return false;

    if (decision === 'acknowledged') {
      const gapTargets = targets.filter((t) => t.primaryType === 'gap' || !!t.gapIssue);
      return gapTargets.length > 0 && gapTargets.every((t) => t.userDecision === 'acknowledged');
    }

    if (decision === 'remove') {
      return targets.every((t) =>
        t.primaryType === 'gap' ? t.userDecision === 'acknowledged' : t.userDecision === 'remove'
      );
    }

    return targets.every((t) => t.userDecision === decision);
  }

  bulkSetDecision(decision: UserAction): void {
    const selected = this.issues.filter((i) => i.selected);
    const targets = selected.length > 0 ? selected : this.filteredIssues;
    if (targets.length === 0) return;

    if (decision === 'pending') {
      for (const item of targets) {
        item.userDecision = 'pending';
      }
      this.recalculateLiveSummary();
      return;
    }

    const isCurrentlyActive = this.isBulkActive(decision);
    const targetDecision: UserAction = isCurrentlyActive ? 'pending' : decision;

    for (const item of targets) {
      if (item.primaryType === 'gap') {
        if (targetDecision === 'remove') {
          item.userDecision = 'acknowledged';
        } else if (targetDecision === 'pending') {
          item.userDecision = 'pending';
        } else {
          item.userDecision = targetDecision;
        }
      } else {
        item.userDecision = targetDecision;
      }
    }
    this.recalculateLiveSummary();
  }

  setIndividualDecision(issue: QualityIssue, decision: UserAction): void {
    if (issue.userDecision === decision) {
      // Toggle off / unselect back to pending (which keeps the row)
      issue.userDecision = 'pending';
    } else {
      issue.userDecision = decision;
      if (decision === 'correct' && !this.expandedRows[issue.id]) {
        this.expandedRows[issue.id] = true;
      }
    }
    this.recalculateLiveSummary();
  }

  // --- Row Expansion & Correction ---

  toggleRowExpand(issueId: string): void {
    this.expandedRows[issueId] = !this.expandedRows[issueId];
  }

  isRowExpanded(issueId: string): boolean {
    return !!this.expandedRows[issueId];
  }

  onBinCorrectionChange(bin: BinIssueDetail, issue: QualityIssue): void {
    issue.userDecision = 'correct';
    this.recalculateLiveSummary();
  }

  onRoleCorrectionChange(issue: QualityIssue): void {
    issue.userDecision = 'correct';
    this.recalculateLiveSummary();
  }

  // --- Summary Calculations ---

  recalculateLiveSummary(): void {
    const total = this.summary ? this.summary.totalRecordsAnalyzed : this.issues.length;
    this.liveSummary = this.qualityService.computeSummary(total, this.issues);
  }

  // --- Page Navigation ---

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
    }
  }

  // --- Duration Formatting Helpers ---

  formatExactDuration(totalSeconds: number | null | undefined): string {
    return this.qualityService.formatExactDuration(totalSeconds);
  }

  formatTimeDigital(totalSeconds: number | null | undefined): string {
    return this.qualityService.formatTimeDigital(totalSeconds);
  }

  // --- Final Actions ---

  handleReviewAgain(): void {
    this.searchQuery = '';
    this.selectedDecision = 'all';
    this.activeTab = 'all';
    this.currentPage = 1;
    this.expandedRows = {};
  }

  handleCancel(): void {
    this.onCancel.emit();
  }

  handleContinueImport(): void {
    // If the user selects continue import without selecting keep, remove, or acknowledge,
    // proceed all pending issues as 'keep' (or 'acknowledged' for gaps) and move to next step
    for (const issue of this.issues) {
      if (issue.userDecision === 'pending') {
        if (issue.primaryType === 'gap' || !!issue.gapIssue) {
          issue.userDecision = 'acknowledged';
        } else {
          issue.userDecision = 'keep';
        }
      }
    }
    this.recalculateLiveSummary();

    // Generate cleaned dataset according to user decisions
    const reviewedData = this.qualityService.generateReviewedDataset(
      this.originalFileWiseData,
      this.issues
    );
    this.onContinue.emit({
      reviewedData,
      summary: this.liveSummary!,
    });
  }
}
