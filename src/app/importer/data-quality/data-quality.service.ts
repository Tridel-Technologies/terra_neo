import { Injectable } from '@angular/core';
import {
  QualityConfig,
  QualityIssue,
  QualitySummary,
  BinIssueDetail,
  TimestampGapDetail,
  RoleIssueDetail,
  DEFAULT_QUALITY_CONFIG,
  IssueSeverity,
} from './data-quality.model';

@Injectable({
  providedIn: 'root',
})
export class DataQualityService {
  private config: QualityConfig = { ...DEFAULT_QUALITY_CONFIG };

  public getConfig(): QualityConfig {
    return { ...this.config };
  }

  public updateConfig(newConfig: Partial<QualityConfig>): void {
    this.config = { ...this.config, ...newConfig };
  }

  /**
   * Analyzes an entire parsed dataset (file-wise or flat array).
   * Returns list of detected issues grouped by row, plus a statistical summary.
   */
  public analyzeDataset(
    fileWiseData: { [fileName: string]: any[] },
    customConfig?: Partial<QualityConfig>
  ): { issues: QualityIssue[]; summary: QualitySummary } {
    const config = { ...this.config, ...(customConfig || {}) };
    const allIssues: QualityIssue[] = [];
    let totalRecordsAnalyzed = 0;

    for (const [fileName, rawRows] of Object.entries(fileWiseData)) {
      if (!Array.isArray(rawRows) || rawRows.length === 0) continue;

      totalRecordsAnalyzed += rawRows.length;
      const fileIssues = this.analyzeSingleFile(fileName, rawRows, config);
      allIssues.push(...fileIssues);
    }

    const summary = this.computeSummary(totalRecordsAnalyzed, allIssues);
    return { issues: allIssues, summary };
  }

  /**
   * Analyzes records for a single file.
   */
  private analyzeSingleFile(
    fileName: string,
    rawRows: any[],
    config: QualityConfig
  ): QualityIssue[] {
    const fileIssues: QualityIssue[] = [];

    // 1. Prepare indexed rows with parsed timestamps and original 1-based index
    const indexedRows: Array<{
      originalRow: number;
      timestampMs: number | null;
      timestampStr: string;
      data: any;
    }> = [];

    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      const rawDt =
        row._formattedDate ||
        row.datetime ||
        row.date ||
        row.Date ||
        row.Time ||
        row.timestamp ||
        row.Timestamp;
      const parsedDate = this.parseDate(rawDt);
      const timestampMs = parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate.getTime() : null;

      let timestampStr: string;
      if (row._formattedDate) {
        timestampStr = String(row._formattedDate);
      } else if (typeof rawDt === 'string' && rawDt.trim().length > 0 && !rawDt.includes('T')) {
        timestampStr = rawDt.trim();
      } else if (parsedDate && !isNaN(parsedDate.getTime())) {
        const isUtc = typeof rawDt === 'string' && (rawDt.endsWith('Z') || rawDt.includes('+00'));
        const yr = isUtc ? parsedDate.getUTCFullYear() : parsedDate.getFullYear();
        const mo = String((isUtc ? parsedDate.getUTCMonth() : parsedDate.getMonth()) + 1).padStart(2, '0');
        const da = String(isUtc ? parsedDate.getUTCDate() : parsedDate.getDate()).padStart(2, '0');
        const hr = String(isUtc ? parsedDate.getUTCHours() : parsedDate.getHours()).padStart(2, '0');
        const mi = String(isUtc ? parsedDate.getUTCMinutes() : parsedDate.getMinutes()).padStart(2, '0');
        const sc = String(isUtc ? parsedDate.getUTCSeconds() : parsedDate.getSeconds()).padStart(2, '0');
        timestampStr = `${yr}-${mo}-${da} ${hr}:${mi}:${sc}`;
      } else if (rawDt !== null && rawDt !== undefined && rawDt !== '') {
        timestampStr = String(rawDt);
      } else {
        timestampStr = `Row ${i + 1}`;
      }

      indexedRows.push({
        originalRow: i + 1,
        timestampMs,
        timestampStr,
        data: row,
      });
    }

    // 2. Sort chronologically where timestamps are available, preserving originalRow
    const sortedRows = [...indexedRows].sort((a, b) => {
      if (a.timestampMs !== null && b.timestampMs !== null) {
        return a.timestampMs - b.timestampMs;
      }
      return a.originalRow - b.originalRow;
    });

    // 3. Identify all available Measurement columns (Speed, Bin Speeds, Water Level, Depth, Direction)
    const measurements = this.extractMeasurementKeys(rawRows);

    // 4. Identify Role column if present
    const roleKey = this.extractRoleKey(rawRows);

    // Map to collect row-level issues: key = originalRow
    const rowIssuesMap = new Map<number, QualityIssue>();

    const getOrCreateRowIssue = (
      rowIndex: number,
      timestamp: string,
      rawRowRef: any,
      primaryType: QualityIssue['primaryType'],
      severity: IssueSeverity,
      description: string,
      paramCategory?: QualityIssue['paramCategory']
    ): QualityIssue => {
      if (!rowIssuesMap.has(rowIndex)) {
        rowIssuesMap.set(rowIndex, {
          id: `${fileName}_row_${rowIndex}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          fileName,
          rowIndex,
          rawRowRef,
          timestamp,
          primaryType,
          severity,
          description,
          paramCategory: paramCategory || 'other',
          binIssues: [],
          userDecision: 'pending',
          selected: false,
        });
      }
      const existing = rowIssuesMap.get(rowIndex)!;
      if (paramCategory && (!existing.paramCategory || existing.paramCategory === 'other')) {
        existing.paramCategory = paramCategory;
      }
      // Upgrade severity if new issue has higher severity
      if (this.severityWeight(severity) > this.severityWeight(existing.severity)) {
        existing.severity = severity;
        existing.primaryType = primaryType;
        existing.description = description;
        if (paramCategory) existing.paramCategory = paramCategory;
      }
      return existing;
    };

    // =========================================================================
    // 5. MEASUREMENT VALUE ANALYSIS (Speed, Bin Speeds & Water Level)
    //    (Previous, Current, Next Comparison)
    // =========================================================================
    for (const meas of measurements) {
      const paramName = meas.displayName;
      const binKey = meas.key;

      for (let i = 0; i < sortedRows.length; i++) {
        const curr = sortedRows[i];
        const valC = this.getNumericValue(curr.data[binKey]);
        if (valC === null) continue; // Skip non-numeric or missing

        // Find previous valid numeric value in chronological sequence
        let prev: typeof curr | null = null;
        let valP: number | null = null;
        for (let p = i - 1; p >= 0; p--) {
          const candidateVal = this.getNumericValue(sortedRows[p].data[binKey]);
          if (candidateVal !== null) {
            prev = sortedRows[p];
            valP = candidateVal;
            break;
          }
        }

        // Find next valid numeric value in chronological sequence
        let next: typeof curr | null = null;
        let valN: number | null = null;
        for (let n = i + 1; n < sortedRows.length; n++) {
          const candidateVal = this.getNumericValue(sortedRows[n].data[binKey]);
          if (candidateVal !== null) {
            next = sortedRows[n];
            valN = candidateVal;
            break;
          }
        }

        // Direction evaluation:
        // Compass direction values are strictly valid between 0° and 360°.
        // Direction spikes are flagged ONLY when values are out of range:
        // under 0 (negative / minus) or above 360 degrees.
        // Normal direction variations between 0° and 360° are NOT flagged,
        // keeping the primary focus on Speed and Water Level.
        if (meas.type === 'direction') {
          if (valC < 0 || valC > 360) {
            const isNegative = valC < 0;
            const diff = isNegative ? valC : valC - 360;
            const severity: IssueSeverity = 'high';
            const reason = isNegative
              ? `Direction value ${valC}° is invalid (negative / below 0°)`
              : `Direction value ${valC}° exceeds valid 360° compass range`;

            const issue = getOrCreateRowIssue(
              curr.originalRow,
              curr.timestampStr,
              curr.data,
              'spike',
              severity,
              `Direction spike detected in ${paramName} (Value: ${valC}°, Valid range: 0° to 360°)`,
              'direction'
            );

            issue.binIssues = issue.binIssues || [];
            issue.binIssues.push({
              binKey,
              binName: paramName,
              previousValue: valP,
              currentValue: valC,
              nextValue: valN,
              difference: parseFloat(diff.toFixed(2)),
              percentageChange: 100,
              issueType: 'spike',
              severity,
              paramCategory: 'direction',
              reason,
            });
          }
          continue; // End of direction evaluation - skip relative P-C-N spike/drop math
        }

        // When both Previous and Next exist, evaluate P-C-N triplet for Speed, Water Level & other bins
        if (valP !== null && valN !== null) {
          const paramCategory: 'speed' | 'water_level' | 'other' =
            meas.type === 'speed' || meas.type === 'bin_speed'
              ? 'speed'
              : meas.type === 'water_level' || meas.type === 'depth'
                ? 'water_level'
                : 'other';

          const diffP = valC - valP; // positive if C > P
          const diffN = valC - valN; // positive if C > N
          const baseline = Math.max(0.1, (Math.abs(valP) + Math.abs(valN)) / 2);
          const baselineDiff = Math.abs(valP - valN);

          // A. Sudden Spike: Current is significantly higher than BOTH Previous and Next
          if (diffP > 0 && diffN > 0) {
            const minDiff = Math.min(diffP, diffN);
            const pctChange = (minDiff / baseline) * 100;

            let isSignificant = false;
            let severity: IssueSeverity = 'low';

            if (meas.type === 'speed' || meas.type === 'bin_speed') {
              if (baseline < 15.0) {
                // m/s scale:
                isSignificant =
                  (minDiff >= 0.5 && pctChange >= 50) ||
                  minDiff >= 1.2 ||
                  (minDiff >= 0.35 && pctChange >= 100);
                severity =
                  minDiff >= 2.0 || pctChange >= 200
                    ? 'high'
                    : minDiff >= 1.0 || pctChange >= 100
                      ? 'medium'
                      : 'low';
              } else {
                // cm/s scale:
                isSignificant =
                  (minDiff >= 30.0 && pctChange >= 50) || minDiff >= 80.0;
                severity =
                  minDiff >= 150.0 || pctChange >= 200
                    ? 'high'
                    : minDiff >= 70.0 || pctChange >= 100
                      ? 'medium'
                      : 'low';
              }
            } else if (meas.type === 'water_level' || meas.type === 'depth') {
              // Water level / pressure / depth (typically in meters)
              // Sudden spike jump >= 0.4m with >= 15% deviation, or jump >= 0.8m
              const threshold = config.waterLevelSpikeThreshold || 0.5;
              isSignificant =
                (minDiff >= threshold && (pctChange >= 15 || minDiff > baselineDiff * 1.3)) ||
                minDiff >= 0.8 ||
                (pctChange >= 25 && minDiff >= 0.3);
              severity =
                minDiff >= 1.5 || pctChange >= 30
                  ? 'high'
                  : minDiff >= 0.8 || pctChange >= 15
                    ? 'medium'
                    : 'low';
            } else {
              isSignificant =
                (minDiff >= config.spikeDropThreshold && pctChange >= config.percentageThreshold) ||
                minDiff >= 5.0;
              severity =
                minDiff >= 10.0 || pctChange >= 200
                  ? 'high'
                  : minDiff >= 5.0 || pctChange >= 100
                    ? 'medium'
                    : 'low';
            }

            if (isSignificant && (minDiff > baselineDiff * 1.2 || baselineDiff < 1.0)) {
              const issue = getOrCreateRowIssue(
                curr.originalRow,
                curr.timestampStr,
                curr.data,
                'spike',
                severity,
                `Sudden spike detected in ${paramName} (Value: ${valC}, Previous: ${valP}, Next: ${valN})`,
                paramCategory
              );

              issue.binIssues = issue.binIssues || [];
              issue.binIssues.push({
                binKey,
                binName: paramName,
                previousValue: valP,
                currentValue: valC,
                nextValue: valN,
                difference: parseFloat(minDiff.toFixed(3)),
                percentageChange: parseFloat(pctChange.toFixed(1)),
                issueType: 'spike',
                severity,
                paramCategory,
                reason: `Value ${valC} is +${minDiff.toFixed(2)} (+${pctChange.toFixed(0)}%) higher than neighboring values (${valP} and ${valN})`,
              });
              continue;
            }
          }

          // B. Sudden Drop: Current is significantly lower than BOTH Previous and Next
          if (diffP < 0 && diffN < 0) {
            const dropP = -diffP;
            const dropN = -diffN;
            const minDrop = Math.min(dropP, dropN);
            const pctChange = (minDrop / baseline) * 100;

            let isSignificantDrop = false;
            let severity: IssueSeverity = 'low';

            if (meas.type === 'speed' || meas.type === 'bin_speed') {
              if (baseline < 15.0) {
                isSignificantDrop =
                  (minDrop >= 0.5 && pctChange >= 50) ||
                  minDrop >= 1.2 ||
                  (minDrop >= 0.35 && pctChange >= 75);
                severity =
                  minDrop >= 2.0 || pctChange >= 200
                    ? 'high'
                    : minDrop >= 1.0 || pctChange >= 100
                      ? 'medium'
                      : 'low';
              } else {
                isSignificantDrop =
                  (minDrop >= 30.0 && pctChange >= 50) || minDrop >= 80.0;
                severity =
                  minDrop >= 150.0 || pctChange >= 200
                    ? 'high'
                    : minDrop >= 70.0 || pctChange >= 100
                      ? 'medium'
                      : 'low';
              }
            } else if (meas.type === 'water_level' || meas.type === 'depth') {
              const threshold = config.waterLevelSpikeThreshold || 0.5;
              isSignificantDrop =
                (minDrop >= threshold && (pctChange >= 15 || minDrop > baselineDiff * 1.3)) ||
                minDrop >= 0.8 ||
                (pctChange >= 25 && minDrop >= 0.3);
              severity =
                minDrop >= 1.5 || pctChange >= 30
                  ? 'high'
                  : minDrop >= 0.8 || pctChange >= 15
                    ? 'medium'
                    : 'low';
            } else {
              isSignificantDrop =
                (minDrop >= config.spikeDropThreshold && pctChange >= config.percentageThreshold) ||
                minDrop >= 5.0;
              severity =
                minDrop >= 10.0 || pctChange >= 200
                  ? 'high'
                  : minDrop >= 5.0 || pctChange >= 100
                    ? 'medium'
                    : 'low';
            }

            if (isSignificantDrop && (minDrop > baselineDiff * 1.2 || baselineDiff < 1.0)) {
              const issue = getOrCreateRowIssue(
                curr.originalRow,
                curr.timestampStr,
                curr.data,
                'drop',
                severity,
                `Sudden drop detected in ${paramName} (Value: ${valC}, Previous: ${valP}, Next: ${valN})`,
                paramCategory
              );

              issue.binIssues = issue.binIssues || [];
              issue.binIssues.push({
                binKey,
                binName: paramName,
                previousValue: valP,
                currentValue: valC,
                nextValue: valN,
                difference: parseFloat((-minDrop).toFixed(3)),
                percentageChange: parseFloat(pctChange.toFixed(1)),
                issueType: 'drop',
                severity,
                paramCategory,
                reason: `Value ${valC} dropped by ${minDrop.toFixed(2)} (-${pctChange.toFixed(0)}%) below neighboring values (${valP} and ${valN})`,
              });
              continue;
            }
          }

          // C. Trend Anomaly (Sudden extreme level shift not returning)
          const absDiffP = Math.abs(diffP);
          const trendLimit =
            meas.type === 'speed' || meas.type === 'bin_speed'
              ? baseline < 15
                ? 1.5
                : 80
              : meas.type === 'water_level' || meas.type === 'depth'
                ? 1.2
                : config.trendThreshold;

          if (
            absDiffP >= trendLimit &&
            absDiffP / baseline >= 1.5 &&
            Math.abs(diffN) < absDiffP * 0.25
          ) {
            const severity: IssueSeverity =
              absDiffP >= trendLimit * 2 ? 'high' : 'medium';
            const issue = getOrCreateRowIssue(
              curr.originalRow,
              curr.timestampStr,
              curr.data,
              'trend',
              severity,
              `Abrupt trend shift in ${paramName} (from ${valP} to ${valC})`,
              paramCategory
            );

            issue.binIssues = issue.binIssues || [];
            issue.binIssues.push({
              binKey,
              binName: paramName,
              previousValue: valP,
              currentValue: valC,
              nextValue: valN,
              difference: parseFloat(diffP.toFixed(3)),
              percentageChange: parseFloat(((absDiffP / baseline) * 100).toFixed(1)),
              issueType: 'trend',
              severity,
              paramCategory,
              reason: `Unusual jump of ${diffP.toFixed(2)} from previous record with sustained shift`,
            });
          }
        }
      }
    }

    // =========================================================================
    // 6. TIMESTAMP GAP DETECTION
    // =========================================================================
    const validTimeRows = sortedRows.filter((r) => r.timestampMs !== null);
    if (validTimeRows.length > 2) {
      const intervalsSeconds: number[] = [];
      for (let i = 1; i < validTimeRows.length; i++) {
        const gapSec = (validTimeRows[i].timestampMs! - validTimeRows[i - 1].timestampMs!) / 1000;
        if (gapSec > 0 && gapSec < 86400) {
          intervalsSeconds.push(gapSec);
        }
      }

      const expectedIntervalSeconds = this.computeModeOrMedian(intervalsSeconds);

      if (expectedIntervalSeconds > 0) {
        for (let i = 1; i < validTimeRows.length; i++) {
          const prev = validTimeRows[i - 1];
          const curr = validTimeRows[i];
          const actualGapSec = (curr.timestampMs! - prev.timestampMs!) / 1000;

          if (
            actualGapSec >= expectedIntervalSeconds * config.gapMultiplier &&
            actualGapSec - expectedIntervalSeconds >= 60
          ) {
            const missingEstimate = Math.max(
              1,
              Math.round(actualGapSec / expectedIntervalSeconds) - 1
            );

            const severity: IssueSeverity =
              actualGapSec >= expectedIntervalSeconds * 10 || actualGapSec >= 7200
                ? 'high'
                : actualGapSec >= expectedIntervalSeconds * 4 || actualGapSec >= 1800
                  ? 'medium'
                  : 'low';

            const gapIssue: TimestampGapDetail = {
              previousRow: prev.originalRow,
              previousTimestamp: prev.timestampStr,
              nextRow: curr.originalRow,
              nextTimestamp: curr.timestampStr,
              expectedIntervalSeconds,
              actualGapSeconds: actualGapSec,
              missingRecordsEstimate: missingEstimate,
              severity,
              acknowledged: false,
              exactGapFormatted: this.formatExactDuration(actualGapSec),
              expectedIntervalFormatted: this.formatExactDuration(expectedIntervalSeconds),
            };

            const issue = getOrCreateRowIssue(
              curr.originalRow,
              curr.timestampStr,
              curr.data,
              'gap',
              severity,
              `Exact time gap of ${this.formatExactDuration(actualGapSec)} (${this.formatTimeDigital(actualGapSec)}) | Prev: ${prev.timestampStr} -> Present: ${curr.timestampStr}`,
              'gap'
            );

            issue.gapIssue = gapIssue;
          }
        }
      }
    }

    // =========================================================================
    // 7. MISSING & INVALID ROLE DETECTION
    // =========================================================================
    if (roleKey) {
      for (const item of sortedRows) {
        const rawRoleVal = item.data[roleKey];
        const trimmedStr =
          rawRoleVal === null || rawRoleVal === undefined ? '' : String(rawRoleVal).trim();
        const lower = trimmedStr.toLowerCase();

        const isMissing =
          trimmedStr === '' ||
          lower === 'null' ||
          lower === 'empty' ||
          lower === 'undefined';

        const isInvalid =
          !isMissing &&
          (lower === 'nil' ||
            lower === '0' ||
            trimmedStr === '0' ||
            lower === 'na' ||
            lower === 'n/a' ||
            lower === 'none' ||
            config.invalidRolePlaceholders.includes(lower));

        if (isMissing || isInvalid) {
          const issueType: 'missing_role' | 'invalid_role' = isMissing
            ? 'missing_role'
            : 'invalid_role';
          const severity: IssueSeverity = isMissing ? 'medium' : 'high';
          const desc = isMissing
            ? `Role column '${roleKey}' is empty or NULL`
            : `Role column '${roleKey}' has invalid value '${trimmedStr}'`;

          const roleIssue: RoleIssueDetail = {
            roleKey,
            originalRole: rawRoleVal,
            issueType,
            severity,
            reason: desc,
          };

          const issue = getOrCreateRowIssue(
            item.originalRow,
            item.timestampStr,
            item.data,
            issueType,
            severity,
            desc,
            'role'
          );

          issue.roleIssue = roleIssue;
        }
      }
    }

    // =========================================================================
    // 8. TILT CHECKS (PITCH / ROLL OPERATIONAL LIMITS)
    // =========================================================================
    const warnLimit = config.tiltWarningThreshold ?? 15.0;
    const badLimit = config.tiltBadThreshold ?? 20.0;
    for (const item of sortedRows) {
      const pitchVal = this.getNumericValue(item.data.pitch ?? item.data.Pitch);
      const rollVal = this.getNumericValue(item.data.roll ?? item.data.Roll);
      if (pitchVal === null && rollVal === null) continue;

      const absPitch = Math.abs(pitchVal ?? 0);
      const absRoll = Math.abs(rollVal ?? 0);
      const pRad = ((pitchVal ?? 0) * Math.PI) / 180;
      const rRad = ((rollVal ?? 0) * Math.PI) / 180;
      const cosTilt = Math.min(1, Math.max(-1, Math.cos(pRad) * Math.cos(rRad)));
      const totalTiltDeg = (Math.acos(cosTilt) * 180) / Math.PI;

      if (absPitch >= badLimit || absRoll >= badLimit || totalTiltDeg >= badLimit) {
        getOrCreateRowIssue(
          item.originalRow,
          item.timestampStr,
          item.data,
          'tilt',
          'high',
          `Excessive instrument tilt: Pitch=${(pitchVal ?? 0).toFixed(2)}°, Roll=${(rollVal ?? 0).toFixed(2)}°, Combined=${totalTiltDeg.toFixed(2)}° (Limit: ${badLimit}°)`,
          'tilt'
        );
      } else if (absPitch >= warnLimit || absRoll >= warnLimit || totalTiltDeg >= warnLimit) {
        getOrCreateRowIssue(
          item.originalRow,
          item.timestampStr,
          item.data,
          'tilt',
          'medium',
          `High instrument tilt warning: Pitch=${(pitchVal ?? 0).toFixed(2)}°, Roll=${(rollVal ?? 0).toFixed(2)}°, Combined=${totalTiltDeg.toFixed(2)}° (Warning: ${warnLimit}°)`,
          'tilt'
        );
      }
    }

    // =========================================================================
    // 9. ADCP PROFILE VALIDITY CHECKS (ZERO PROFILING SPAN / OUT-OF-WATER)
    // =========================================================================
    for (const item of sortedRows) {
      const cellBegin = this.getNumericValue(item.data.cell_begin);
      const cellEnd = this.getNumericValue(item.data.cell_end);
      if (cellBegin !== null && cellEnd !== null && cellEnd <= cellBegin) {
        const pressureVal = this.getNumericValue(item.data.pressure);
        const speedVal = this.getNumericValue(item.data.speed ?? item.data.current_speed);
        const pressureNote = pressureVal !== null ? `, Pressure=${pressureVal} dbar` : '';
        const speedNote = speedVal !== null ? `, Overall Speed=${speedVal} m/s` : '';
        getOrCreateRowIssue(
          item.originalRow,
          item.timestampStr,
          item.data,
          'invalid_profile',
          'high',
          `Invalid / out-of-water ADCP profile (zero profiling span: CellBegin=${cellBegin} m, CellEnd=${cellEnd} m${pressureNote}${speedNote}). Bin velocities may contain acoustic noise.`,
          'other'
        );
      }
    }

    // Sort issues by row number
    return Array.from(rowIssuesMap.values()).sort((a, b) => a.rowIndex - b.rowIndex);
  }

  /**
   * Applies user decisions (Keep, Remove, Correct, Acknowledge) to the dataset
   * and returns the final cleaned fileWiseData.
   */
  public generateReviewedDataset(
    fileWiseData: { [fileName: string]: any[] },
    issues: QualityIssue[]
  ): { [fileName: string]: any[] } {
    // 1. Map removals by fileName -> Set of original row references to exclude
    const rowsToRemoveByFile = new Map<string, Set<any>>();
    const correctedRowsMap = new Map<any, { [field: string]: any }>();
    const removedIndicesByFile = new Map<string, Set<number>>();
    const correctedIndicesByFile = new Map<string, Map<number, { [field: string]: any }>>();

    for (const issue of issues) {
      const fileName = issue.fileName;
      if (!rowsToRemoveByFile.has(fileName)) {
        rowsToRemoveByFile.set(fileName, new Set<any>());
        removedIndicesByFile.set(fileName, new Set<number>());
        correctedIndicesByFile.set(fileName, new Map<number, { [field: string]: any }>());
      }

      if (issue.userDecision === 'remove') {
        rowsToRemoveByFile.get(fileName)!.add(issue.rawRowRef);
        removedIndicesByFile.get(fileName)!.add(issue.rowIndex);
      } else if (issue.userDecision === 'correct') {
        const updates: { [field: string]: any } = {};

        // Apply bin corrections
        if (issue.binIssues && issue.binIssues.length > 0) {
          for (const b of issue.binIssues) {
            if (b.correctedValue !== undefined && !isNaN(b.correctedValue)) {
              updates[b.binKey] = b.correctedValue;
            }
          }
        }

        // Apply role corrections
        if (issue.roleIssue && issue.roleIssue.correctedRole !== undefined) {
          updates[issue.roleIssue.roleKey] = issue.roleIssue.correctedRole.trim();
        }

        if (Object.keys(updates).length > 0) {
          correctedRowsMap.set(issue.rawRowRef, updates);
          correctedIndicesByFile.get(fileName)!.set(issue.rowIndex, updates);
        }
      }
    }

    // 2. Build final cleaned fileWiseData
    const finalData: { [fileName: string]: any[] } = {};

    for (const [fileName, rows] of Object.entries(fileWiseData)) {
      const removeSet = rowsToRemoveByFile.get(fileName);
      const removeIdxSet = removedIndicesByFile.get(fileName);
      const correctedIdxMap = correctedIndicesByFile.get(fileName);
      const cleanedRows: any[] = [];

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx];
        const rowNum = idx + 1; // 1-based original index matching issue.rowIndex

        // A row is excluded ONLY if the user currently decided 'remove'
        const isRemoved =
          (removeSet && removeSet.has(row)) ||
          (removeIdxSet && removeIdxSet.has(rowNum));

        if (isRemoved) {
          continue; // Exclude removed row
        }

        // Check if any corrected values exist for this row
        const updates =
          correctedRowsMap.get(row) ||
          (correctedIdxMap && correctedIdxMap.get(rowNum));

        if (updates) {
          cleanedRows.push({ ...row, ...updates, fileName: row.fileName || fileName });
        } else {
          cleanedRows.push({ ...row, fileName: row.fileName || fileName });
        }
      }

      finalData[fileName] = cleanedRows;
    }

    return finalData;
  }

  /**
   * Computes statistical summary across all analyzed records and issues.
   */
  public computeSummary(totalRecords: number, issues: QualityIssue[]): QualitySummary {
    let suddenSpikesCount = 0;
    let suddenDropsCount = 0;
    let trendAnomaliesCount = 0;
    let timestampGapsCount = 0;
    let missingRolesCount = 0;
    let invalidRolesCount = 0;
    let speedIssuesCount = 0;
    let directionIssuesCount = 0;
    let waterLevelIssuesCount = 0;
    let tiltIssuesCount = 0;
    let otherIssuesCount = 0;
    let recordsToKeep = 0;
    let recordsToRemove = 0;
    let correctedRecords = 0;
    let acknowledgedGaps = 0;

    for (const issue of issues) {
      let hasSpeed = false;
      let hasDirection = false;
      let hasWaterLevel = false;
      let hasOther = false;

      if (issue.paramCategory === 'speed') hasSpeed = true;
      else if (issue.paramCategory === 'direction') hasDirection = true;
      else if (issue.paramCategory === 'water_level') hasWaterLevel = true;
      else if (issue.paramCategory === 'tilt' || issue.primaryType === 'tilt') tiltIssuesCount++;
      else if (issue.paramCategory === 'other') hasOther = true;

      if (issue.binIssues && issue.binIssues.length > 0) {
        for (const b of issue.binIssues) {
          if (b.issueType === 'spike') suddenSpikesCount++;
          else if (b.issueType === 'drop') suddenDropsCount++;
          else if (b.issueType === 'trend') trendAnomaliesCount++;

          if (b.paramCategory === 'speed') hasSpeed = true;
          else if (b.paramCategory === 'direction') hasDirection = true;
          else if (b.paramCategory === 'water_level') hasWaterLevel = true;
          else if (b.paramCategory === 'other') hasOther = true;
        }
      }

      if (hasSpeed) speedIssuesCount++;
      if (hasDirection) directionIssuesCount++;
      if (hasWaterLevel) waterLevelIssuesCount++;
      if (hasOther) otherIssuesCount++;

      if (issue.gapIssue) {
        timestampGapsCount++;
        if (issue.userDecision === 'acknowledged') {
          acknowledgedGaps++;
        }
      }

      if (issue.roleIssue) {
        if (issue.roleIssue.issueType === 'missing_role') missingRolesCount++;
        else invalidRolesCount++;
      }

      if (issue.userDecision === 'remove') {
        recordsToRemove++;
      } else if (issue.userDecision === 'keep') {
        recordsToKeep++;
      } else if (issue.userDecision === 'correct') {
        correctedRecords++;
      }
    }

    const flaggedRecordsCount = issues.length;
    // Default remaining unflagged records are kept
    const unflaggedCount = Math.max(0, totalRecords - flaggedRecordsCount);
    recordsToKeep = recordsToKeep + unflaggedCount;

    return {
      totalRecordsAnalyzed: totalRecords,
      validRecordsCount: totalRecords - flaggedRecordsCount,
      flaggedRecordsCount,
      suddenSpikesCount,
      suddenDropsCount,
      trendAnomaliesCount,
      timestampGapsCount,
      missingRolesCount,
      invalidRolesCount,
      speedIssuesCount,
      directionIssuesCount,
      waterLevelIssuesCount,
      tiltIssuesCount,
      otherIssuesCount,
      recordsToKeep,
      recordsToRemove,
      correctedRecords,
      acknowledgedGaps,
    };
  }

  // --- Helper Methods ---

  /**
   * Extracts all target measurement columns (Speed, Bin Speeds, Water Level / Pressure, Depth, Direction).
   */
  private extractMeasurementKeys(rows: any[]): Array<{
    key: string;
    displayName: string;
    type: 'speed' | 'bin_speed' | 'water_level' | 'depth' | 'direction' | 'other';
  }> {
    const measMap = new Map<
      string,
      {
        key: string;
        displayName: string;
        type: 'speed' | 'bin_speed' | 'water_level' | 'depth' | 'direction' | 'other';
      }
    >();

    const sampleRows = rows.slice(0, 100);

    for (const row of sampleRows) {
      if (!row || typeof row !== 'object') continue;

      for (const k of Object.keys(row)) {
        if (!k || k.startsWith('_') || k.endsWith('_unit') || k.endsWith('_unit_to')) continue;
        if (measMap.has(k)) continue;

        // Skip non-telemetry fields
        const lower = k.toLowerCase().trim();
        if (
          lower === 'filename' ||
          lower === 'file_id' ||
          lower === 'id' ||
          lower === 'type' ||
          lower === 'station' ||
          lower === 'station_id' ||
          lower === 'date' ||
          lower === 'datetime' ||
          lower === 'time' ||
          lower === 'high_water_level' || // high_water_level is a marker/date in this system
          lower === 'role' ||
          lower === 'user_role' ||
          lower === 'role_name' ||
          lower === 'battery'
        ) {
          continue;
        }

        const val = row[k];
        if (val === null || val === undefined || val === '') continue;
        if (this.getNumericValue(val) === null) continue;

        // 1. Bin Speeds (e.g. bin_1_speed, bin_2_speed, bin_1)
        const binSpeedMatch = k.match(/^bin_(\d+)_(speed|spd)$/i);
        if (binSpeedMatch) {
          measMap.set(k, {
            key: k,
            displayName: `Bin ${binSpeedMatch[1]} Speed`,
            type: 'bin_speed',
          });
          continue;
        }

        // 2. Bin Direction (e.g. bin_1_direction)
        const binDirMatch = k.match(/^bin_(\d+)_(direction|dir)$/i);
        if (binDirMatch) {
          measMap.set(k, {
            key: k,
            displayName: `Bin ${binDirMatch[1]} Direction`,
            type: 'direction',
          });
          continue;
        }

        // 3. Generic Bin (e.g. bin_1, bin_2)
        const binGenericMatch = k.match(/^bin_(\d+)$/i);
        if (binGenericMatch) {
          measMap.set(k, {
            key: k,
            displayName: `Bin ${binGenericMatch[1]} Speed`,
            type: 'bin_speed',
          });
          continue;
        }

        // 4. Primary Speed
        if (
          lower === 'speed' ||
          lower === 'current_speed' ||
          lower === 'currentspeed' ||
          lower === 'spd'
        ) {
          measMap.set(k, {
            key: k,
            displayName: 'Speed',
            type: 'speed',
          });
          continue;
        }

        // 5. Water Level / Pressure
        if (
          lower === 'water_level' ||
          lower === 'waterlevel' ||
          lower === 'water_level_m' ||
          lower === 'waterlevel_m' ||
          lower === 'water_level_ft'
        ) {
          measMap.set(k, {
            key: k,
            displayName: 'Water Level',
            type: 'water_level',
          });
          continue;
        }

        if (lower === 'pressure' || lower === 'press') {
          measMap.set(k, {
            key: k,
            displayName: 'Water Level (Pressure)',
            type: 'water_level',
          });
          continue;
        }

        // 6. Depth
        if (lower === 'depth' || lower === 'bdepth') {
          measMap.set(k, {
            key: k,
            displayName: 'Depth',
            type: 'depth',
          });
          continue;
        }


        // 7. Primary Direction (Compass Angles)
        if (
          lower === 'direction' ||
          lower === 'current_direction' ||
          lower === 'currentdirection' ||
          lower === 'dir'
        ) {
          measMap.set(k, {
            key: k,
            displayName: 'Direction',
            type: 'direction',
          });
          continue;
        }
      }
    }

    return Array.from(measMap.values());
  }

  /**
   * Calculates the shortest angular distance between two degree headings (0 - 360).
   * Result is always between 0 and 180 degrees.
   */
  public angularDistance(a: number, b: number): number {
    const diff = Math.abs(a - b) % 360;
    return diff > 180 ? 360 - diff : diff;
  }

  private extractRoleKey(rows: any[]): string | null {
    for (const row of rows.slice(0, 30)) {
      if (!row || typeof row !== 'object') continue;
      for (const k of Object.keys(row)) {
        if (/^role$/i.test(k) || /^user_role$/i.test(k) || /^role_name$/i.test(k)) {
          return k;
        }
      }
    }
    return null;
  }

  private formatBinName(binKey: string): string {
    const match = binKey.match(/^bin_(\d+)_(speed|direction)$/i);
    if (match) {
      const type = match[2].charAt(0).toUpperCase() + match[2].slice(1).toLowerCase();
      return `${type} (Bin ${match[1]})`;
    }
    const lower = binKey.toLowerCase().replace(/[\s_-]+/g, '');
    if (lower === 'speed' || lower === 'currentspeed') return 'Speed';
    if (lower === 'waterlevel' || lower === 'pressure') return 'Water Level';
    if (lower === 'depth') return 'Depth';
    if (lower === 'direction' || lower === 'currentdirection') return 'Direction';
    return binKey.replace(/_/g, ' ').toUpperCase();
  }

  private getNumericValue(val: any): number | null {
    if (val === null || val === undefined || val === '') return null;
    const num = Number(val);
    return isNaN(num) || !isFinite(num) ? null : num;
  }

  private parseDate(val: any): Date | null {
    if (!val) return null;
    if (val instanceof Date && !isNaN(val.getTime())) return val;
    const str = String(val).trim();
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d;
    return null;
  }

  private computeModeOrMedian(arr: number[]): number {
    if (arr.length === 0) return 0;
    // Frequency map to find mode
    const freq = new Map<number, number>();
    for (const val of arr) {
      const rounded = Math.round(val);
      freq.set(rounded, (freq.get(rounded) || 0) + 1);
    }
    let bestVal = arr[0];
    let maxCount = 0;
    for (const [v, c] of freq.entries()) {
      if (c > maxCount) {
        maxCount = c;
        bestVal = v;
      }
    }
    // If mode has enough frequency (at least 20% of records), use it
    if (maxCount >= arr.length * 0.15) {
      return bestVal;
    }
    // Otherwise return median
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  public formatExactDuration(seconds: number | null | undefined): string {
    if (seconds === null || seconds === undefined || isNaN(seconds)) return '0 sec';
    const totalSec = Math.max(0, Math.round(seconds));
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const remainingSeconds = totalSec % 60;

    const parts: string[] = [];
    if (days > 0) parts.push(`${days} day${days > 1 ? 's' : ''}`);
    if (hours > 0) parts.push(`${hours} hr${hours > 1 ? 's' : ''}`);
    if (minutes > 0) parts.push(`${minutes} min${minutes > 1 ? 's' : ''}`);
    if (remainingSeconds > 0 || parts.length === 0) {
      parts.push(`${remainingSeconds} sec${remainingSeconds !== 1 ? 's' : ''}`);
    }
    return parts.join(' ');
  }

  public formatTimeDigital(seconds: number | null | undefined): string {
    if (seconds === null || seconds === undefined || isNaN(seconds)) return '00:00:00';
    const totalSec = Math.max(0, Math.round(seconds));
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const remainingSeconds = totalSec % 60;
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${pad(hours)}:${pad(minutes)}:${pad(remainingSeconds)}`;
  }

  private formatDuration(seconds: number): string {
    return this.formatExactDuration(seconds);
  }

  private severityWeight(s: IssueSeverity): number {
    return s === 'high' ? 3 : s === 'medium' ? 2 : 1;
  }
}

