export type SupportedOverallExt = 'csv' | 'xlsx' | 'xls' | 'nmea' | 'prf' | 'arg';

export interface OverallReportDbFileItem {
  id: string;
  file_id: number;
  fileName: string;
  folderName: string;
  format: string; // e.g., 'arg', 'awac', 'vrs', 'spc', 'csv', 'xlsx', 'prf'
  is_processed: boolean;
  blank_space?: number | string | null;
  bin_interval?: number | string | null;
  locationName: string;
  latitude?: string;
  longitude?: string;
  coordsLoading?: boolean;
}

export interface OverallReportFileItem {
  id: string;
  file: File;
  fileName: string;
  extension: SupportedOverallExt;
  locationName: string;
  latitude?: string;
  longitude?: string;
  sizeBytes: number;
}

export interface OverallReportSections {
  introduction: boolean;
  scopeOfWork: boolean;
  equipmentDetails: boolean;
  waterLevelObservation: boolean;
  speedVsDirection: boolean;
  tidalStreamHW: boolean;
  deliverables: boolean;
  annexure1: boolean;
}

export interface OverallReportConfig {
  projectName: string;
  reportTitle: string;
  preparedBy: string;
  sections?: OverallReportSections;
}

export interface NormalizedSamplePoint {
  timeMs: number;
  isoDate: string;
  waterLevelM: number;
  bottomSpeedKnots: number | null;
  bottomDirDeg: number | null;
  midSpeedKnots: number | null;
  midDirDeg: number | null;
  surfaceSpeedKnots: number | null;
  surfaceDirDeg: number | null;
}

export interface LayerFlowStats {
  layerName: 'Bottom' | 'Mid' | 'Surface';
  binNumber: number;
  maxSpeedKnots: number;
  meanSpeedKnots: number;
  floodMaxSpeedKnots: number;
  floodDominantDirDeg: number;
  floodDominantCompass: string;
  ebbMaxSpeedKnots: number;
  ebbDominantDirDeg: number;
  ebbDominantCompass: string;
}

export interface JointDistributionCell {
  dirLabel: string; // e.g., "0 - 15"
  binsPct: number[]; // 5 speed bins in knots: 0.0-0.2, 0.2-0.4, 0.4-0.6, 0.6-0.8, >0.8
  rowTotalPct: number;
}

export interface JointDistributionTable {
  locationName: string;
  layerName: 'Bottom' | 'Mid' | 'Surface';
  binNumber: number;
  rows: JointDistributionCell[]; // 24 rows (0-15 .. 345-360)
  colTotalsPct: number[]; // 5 speed bin totals
  grandTotalPct: number; // ~100.00
}

export interface TidalStreamHWRow {
  hourOffset: number; // -6 .. +6
  hourLabel: string; // "-6h", "HW", "+6h"
  springSpeedKnots: number | null;
  springDirDeg: number | null;
  neapSpeedKnots: number | null;
  neapDirDeg: number | null;
}

export interface LocationProcessedData {
  locationName: string;
  fileName: string;
  instrumentModel: string;
  deploymentDate: string; // DD-MMM-YY
  recoveryDate: string; // DD-MMM-YY
  startMs: number;
  endMs: number;
  durationDays: number;
  samplingIntervalSec: number;
  latitude: string;
  longitude: string;
  totalBins: number;
  binSizeM: number | null;
  blankSpaceM: number | null;
  bottomBin: number;
  midBin: number;
  surfaceBin: number;
  totalRecords: number;
  expectedRecords: number;
  completenessPct: number;
  springPeakDate: string; // DD-MMM-YY
  springStartMs: number;
  springEndMs: number;
  neapMinDate: string; // DD-MMM-YY
  neapStartMs: number;
  neapEndMs: number;
  minWaterLevel: number;
  maxWaterLevel: number;
  maxTidalRange: number;
  samples: NormalizedSamplePoint[];
  bottomStats: LayerFlowStats;
  midStats: LayerFlowStats;
  surfaceStats: LayerFlowStats;
  springDistributions: {
    bottom: JointDistributionTable;
    mid: JointDistributionTable;
    surface: JointDistributionTable;
  };
  neapDistributions: {
    bottom: JointDistributionTable;
    mid: JointDistributionTable;
    surface: JointDistributionTable;
  };
  fullDistributions: {
    bottom: JointDistributionTable;
    mid: JointDistributionTable;
    surface: JointDistributionTable;
  };
  tidalStreamHW: TidalStreamHWRow[];
}

export interface OverallReportData {
  config: OverallReportConfig;
  generatedDateStr: string; // DD-MMM-YY
  overallStartStr: string;
  overallEndStr: string;
  overallYear: string;
  totalDurationDays: number;
  globalSpringDate: string;
  globalNeapDate: string;
  locations: LocationProcessedData[];
}
