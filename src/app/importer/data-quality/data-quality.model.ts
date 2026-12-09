export type IssueType =
  | 'all'
  | 'spike'
  | 'drop'
  | 'trend'
  | 'gap'
  | 'missing_role'
  | 'invalid_role'
  | 'tilt'
  | 'invalid_profile';

export type IssueSeverity = 'low' | 'medium' | 'high';

export type UserAction = 'pending' | 'keep' | 'remove' | 'correct' | 'acknowledged';

export type ParameterCategory =
  | 'all'
  | 'speed'
  | 'direction'
  | 'water_level'
  | 'gap'
  | 'role'
  | 'tilt';

export interface BinIssueDetail {
  binKey: string;
  binName: string;
  previousValue: number | null;
  currentValue: number;
  nextValue: number | null;
  difference: number;
  percentageChange: number;
  issueType: 'spike' | 'drop' | 'trend';
  severity: IssueSeverity;
  reason: string;
  correctedValue?: number;
  paramCategory?: 'speed' | 'direction' | 'water_level' | 'other';
}

export interface TimestampGapDetail {
  previousRow: number;
  previousTimestamp: string;
  nextRow: number;
  nextTimestamp: string;
  expectedIntervalSeconds: number;
  actualGapSeconds: number;
  missingRecordsEstimate: number;
  severity: IssueSeverity;
  acknowledged?: boolean;
  exactGapFormatted?: string;
  expectedIntervalFormatted?: string;
}

export interface RoleIssueDetail {
  roleKey: string;
  originalRole: any;
  issueType: 'missing_role' | 'invalid_role';
  severity: IssueSeverity;
  reason: string;
  correctedRole?: string;
}

export interface QualityIssue {
  id: string;
  fileName: string;
  rowIndex: number; // 1-based original row index
  rawRowRef: any; // direct reference to the row object
  timestamp: string;
  primaryType: 'spike' | 'drop' | 'trend' | 'gap' | 'missing_role' | 'invalid_role' | 'tilt' | 'invalid_profile';
  severity: IssueSeverity;
  description: string;
  paramCategory?: 'speed' | 'direction' | 'water_level' | 'gap' | 'role' | 'tilt' | 'other';
  binIssues?: BinIssueDetail[];
  gapIssue?: TimestampGapDetail;
  roleIssue?: RoleIssueDetail;
  userDecision: UserAction;
  selected?: boolean;
}

export interface QualitySummary {
  totalRecordsAnalyzed: number;
  validRecordsCount: number;
  flaggedRecordsCount: number;
  suddenSpikesCount: number;
  suddenDropsCount: number;
  trendAnomaliesCount: number;
  timestampGapsCount: number;
  missingRolesCount: number;
  invalidRolesCount: number;
  speedIssuesCount: number;
  directionIssuesCount: number;
  waterLevelIssuesCount: number;
  tiltIssuesCount: number;
  otherIssuesCount: number;
  recordsToKeep: number;
  recordsToRemove: number;
  correctedRecords: number;
  acknowledgedGaps: number;
}

export interface QualityConfig {
  spikeDropThreshold: number; // minimum absolute difference to consider spike/drop (e.g. 2.0)
  percentageThreshold: number; // minimum relative % change (e.g. 50% = 0.5)
  trendThreshold: number; // minimum jump for trend anomaly
  directionSpikeThreshold: number; // minimum angular difference in degrees (e.g. 60)
  waterLevelSpikeThreshold: number; // minimum meters jump (e.g. 0.5m)
  gapMultiplier: number; // e.g. 2.5x expected interval to flag gap
  tiltWarningThreshold: number; // degrees (e.g. 15°)
  tiltBadThreshold: number; // degrees (e.g. 20°)
  invalidRolePlaceholders: string[];
}

export const DEFAULT_QUALITY_CONFIG: QualityConfig = {
  spikeDropThreshold: 2.0,
  percentageThreshold: 50,
  trendThreshold: 5.0,
  directionSpikeThreshold: 60.0,
  waterLevelSpikeThreshold: 0.5,
  gapMultiplier: 2.5,
  tiltWarningThreshold: 15.0,
  tiltBadThreshold: 20.0,
  invalidRolePlaceholders: [
    'null',
    'nil',
    '0',
    'undefined',
    'na',
    'n/a',
    'none',
    '',
    '""',
    "''",
    'empty',
  ],
};

