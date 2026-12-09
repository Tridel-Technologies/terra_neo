import { Injectable } from '@angular/core';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  JointDistributionTable,
  LocationProcessedData,
  OverallReportData,
} from './overall-report.model';
import { OverallReportChartsService } from './overall-report-charts.service';

@Injectable({
  providedIn: 'root',
})
export class OverallReportPdfService {
  constructor(private charts: OverallReportChartsService) {}

  private async loadLogoDataUrl(): Promise<string | null> {
    for (const url of ['assets/slrb-logo.png', '/assets/slrb-logo.png']) {
      try {
        const resp = await fetch(url);
        if (!resp.ok) continue;
        const blob = await resp.blob();
        return await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      } catch {
        continue;
      }
    }
    return null;
  }

  private heatmapCellColor(pct: number, maxPct: number): [number, number, number] {
    if (pct <= 0) return [255, 255, 255];
    const ratio = Math.min(1, pct / Math.max(0.5, maxPct));
    if (ratio < 0.5) {
      // Green (#dcfce7) -> Yellow (#fef08a)
      const t = ratio * 2;
      return [
        Math.round(220 + (254 - 220) * t),
        Math.round(252 + (240 - 252) * t),
        Math.round(231 + (138 - 231) * t),
      ];
    }
    // Yellow (#fef08a) -> Red (#fca5a5)
    const t = (ratio - 0.5) * 2;
    return [
      Math.round(254 + (252 - 254) * t),
      Math.round(240 + (165 - 240) * t),
      Math.round(138 + (165 - 138) * t),
    ];
  }

  async generateAndDownloadPdf(
    data: OverallReportData,
    onProgress?: (msg: string) => void
  ): Promise<string> {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 15;
    const contentW = pageW - margin * 2;

    onProgress?.('Loading cover emblem & rendering charts...');
    const logoDataUrl = await this.loadLogoDataUrl();

    // =========================================================================
    // PAGE 1: COVER PAGE (with SLRB Logo)
    // =========================================================================
    doc.setFillColor(248, 250, 252);
    doc.rect(0, 0, pageW, pageH, 'F');
    doc.setFillColor(12, 74, 110);
    doc.rect(0, 0, pageW, 10, 'F');
    doc.rect(0, pageH - 10, pageW, 10, 'F');

    let y = 32;
    if (logoDataUrl) {
      const logoW = 68;
      const logoH = 44;
      doc.addImage(logoDataUrl, 'PNG', (pageW - logoW) / 2, y, logoW, logoH);
      y += logoH + 18;
    } else {
      y += 24;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(15, 23, 42);
    doc.text(data.config.reportTitle || 'Current Meter / ADCP Observation Report', pageW / 2, y, {
      align: 'center',
      maxWidth: contentW,
    });
    y += 18;

    doc.setFontSize(14);
    doc.setTextColor(2, 132, 199);
    doc.text(data.config.projectName || 'Marine Current & Tidal Stream Survey', pageW / 2, y, {
      align: 'center',
      maxWidth: contentW,
    });
    y += 22;

    // Metadata summary box on Cover Page
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin + 12, y, contentW - 24, 58, 3, 3, 'FD');

    doc.setFontSize(11);
    doc.setTextColor(51, 65, 85);
    const metaLines = [
      ['Observation Period:', `${data.overallStartStr} to ${data.overallEndStr} (${data.totalDurationDays} Days)`],
      ['Locations Covered:', `${data.locations.length} Deployment Location(s)`],
      ['Report Year:', data.overallYear],
      ['Generated Date:', data.generatedDateStr],
      ['Prepared By:', data.config.preparedBy || 'TERRA Neo Hydrographic Analytics'],
    ];
    let my = y + 12;
    for (const [k, v] of metaLines) {
      doc.setFont('helvetica', 'bold');
      doc.text(k, margin + 20, my);
      doc.setFont('helvetica', 'normal');
      doc.text(v, margin + 68, my);
      my += 9.5;
    }

    // =========================================================================
    // PAGE 2: TABLE OF CONTENTS (placeholder page filled after rendering)
    // =========================================================================
    doc.addPage();
    const tocPageNum = doc.getNumberOfPages();
    const tocEntries: { title: string; page: number; indent: number }[] = [];

    const addSectionHeading = (title: string, indent = 0, forceNewPage = false) => {
      if (forceNewPage || doc.getNumberOfPages() === tocPageNum || y > pageH - 40) {
        doc.addPage();
        y = 24;
      }
      tocEntries.push({ title, page: doc.getNumberOfPages(), indent });
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(indent === 0 ? 14 : 11.5);
      doc.setTextColor(12, 74, 110);
      doc.text(title, margin, y);
      y += indent === 0 ? 7 : 5.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(30, 41, 59);
    };

    const addParagraph = (text: string) => {
      const lines = doc.splitTextToSize(text, contentW);
      if (y + lines.length * 5 > pageH - 20) {
        doc.addPage();
        y = 24;
      }
      doc.text(lines, margin, y);
      y += lines.length * 5 + 4;
    };

    // =========================================================================
    // 1. INTRODUCTION & 2. SCOPE OF WORK
    // =========================================================================
    addSectionHeading('1. Introduction', 0, true);
    addParagraph(
      `This report presents the results of the marine current and water level observation campaign conducted across ${data.locations.length} deployment location(s) from ${data.overallStartStr} to ${data.overallEndStr} (total observation duration: ${data.totalDurationDays} days). Acoustic Doppler Current Profiler (ADCP) measurements were collected to characterize tidal stream dynamics, vertical current structure (Bottom, Mid-Depth, and Surface layers), and spring/neap tidal variations for ${data.config.projectName || 'the survey area'}.`
    );

    addSectionHeading('2. Scope of Work', 0);
    addParagraph(
      `The deployment covered ${data.totalDurationDays} days spanning both Spring Tide (${data.globalSpringDate}) and Neap Tide (${data.globalNeapDate}) cycles. Key execution phases included:`
    );
    addParagraph(
      `• Mobilization & seabed/mooring deployment at ${data.locations.length} survey location(s).\n` +
      `• Continuous multi-cell acoustic current profiling and pressure/water level logging.\n` +
      `• Instrument recovery, QA/QC validation, tidal phase classification (Flooding vs. Ebbing), and reporting.`
    );

    // =========================================================================
    // 3. EQUIPMENT DETAILS
    // =========================================================================
    addSectionHeading('3. Equipment Details', 0);
    addSectionHeading('3.1 Equipment', 1);
    const models = Array.from(new Set(data.locations.map((l) => l.instrumentModel))).join(', ');
    addParagraph(
      `Measurements were acquired using Acoustic Doppler Current Profiler / Current Meter system(s): ${models}. Velocity measurements were normalized to Knots (kts) with compass directions referenced to 0°–360° True/Magnetic North.`
    );

    addSectionHeading('3.2 Deployment Location', 1);
    autoTable(doc, {
      startY: y,
      head: [['Location', 'File Name', 'Deployment Date', 'Recovery Date', 'Latitude (WGS84)', 'Longitude (WGS84)']],
      body: data.locations.map((l) => [
        l.locationName,
        l.fileName,
        l.deploymentDate,
        l.recoveryDate,
        l.latitude,
        l.longitude,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [224, 242, 254], textColor: [15, 23, 42], fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 6;

    const mapImg = this.charts.renderDeploymentMap(data.locations);
    if (mapImg) {
      if (y + 72 > pageH - 20) { doc.addPage(); y = 24; }
      doc.addImage(mapImg, 'PNG', margin, y, contentW, 68);
      y += 74;
    }

    addSectionHeading('3.3 Measurement Cells & Bins', 1);
    autoTable(doc, {
      startY: y,
      head: [['Location', 'Sampling Interval', 'Total Bins', 'Bin Size (m)', 'Blank (m)', 'Bottom / Mid / Surface']],
      body: data.locations.map((l) => [
        l.locationName,
        `${l.samplingIntervalSec} s`,
        String(l.totalBins),
        l.binSizeM != null ? String(l.binSizeM) : 'N/A',
        l.blankSpaceM != null ? String(l.blankSpaceM) : 'N/A',
        `Bin ${l.bottomBin} / Bin ${l.midBin} / Bin ${l.surfaceBin}`,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [224, 242, 254], textColor: [15, 23, 42], fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 6;

    addSectionHeading('3.4 Equipment Recovery & Data Result', 1);
    autoTable(doc, {
      startY: y,
      head: [['Location', 'Source File', 'Recorded Samples', 'Expected Samples', 'Data Recovery (%)']],
      body: data.locations.map((l) => [
        l.locationName,
        l.fileName,
        String(l.totalRecords),
        String(l.expectedRecords),
        `${l.completenessPct.toFixed(2)}%`,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [224, 242, 254], textColor: [15, 23, 42], fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 8;

    // =========================================================================
    // 4. WATER LEVEL OBSERVATION
    // =========================================================================
    addSectionHeading('4. Water Level Observation', 0, true);
    addParagraph(
      `Water level observations across the survey window captured peak Spring Tide conditions around ${data.globalSpringDate} and minimum Neap Tide conditions around ${data.globalNeapDate}.`
    );
    const wlImg = this.charts.renderWaterLevelOverview(data);
    doc.addImage(wlImg, 'PNG', margin, y, contentW, 74);
    y += 80;

    // =========================================================================
    // 5. SPEED VS. DIRECTION DATA ANALYSIS & PLOTS
    // =========================================================================
    addSectionHeading('5. Speed vs. Direction Data Analysis & Plots', 0, true);
    addParagraph(
      `Current velocities were analyzed across Bottom, Mid-Depth, and Surface cells. Flooding and Ebbing phases were classified from the temporal water-level slope (dWL/dt).`
    );
    const combImg = this.charts.renderCombinedWaterLevelAndSurfaceSpeed(data);
    doc.addImage(combImg, 'PNG', margin, y, contentW, 74);
    y += 80;

    for (let i = 0; i < data.locations.length; i++) {
      const loc = data.locations[i];
      onProgress?.(`Generating plots for ${loc.locationName} (${i + 1}/${data.locations.length})...`);
      addSectionHeading(`5.${i + 1} ${loc.locationName}`, 1, true);
      addParagraph(
        `At ${loc.locationName}, maximum near-surface current speed reached ${loc.surfaceStats.maxSpeedKnots} knots (mean ${loc.surfaceStats.meanSpeedKnots} knots). During Flooding tide, peak surface speed reached ${loc.surfaceStats.floodMaxSpeedKnots} knots toward ${loc.surfaceStats.floodDominantDirDeg}° (${loc.surfaceStats.floodDominantCompass}). During Ebbing tide, peak surface speed reached ${loc.surfaceStats.ebbMaxSpeedKnots} knots toward ${loc.surfaceStats.ebbDominantDirDeg}° (${loc.surfaceStats.ebbDominantCompass}).`
      );

      // Spring Tides 3-Panel Rose Plots
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(`Spring Tides (${loc.springPeakDate}) — Bottom, Mid & Surface Current Rose Plots`, margin, y);
      y += 4;
      const panelW = (contentW - 6) / 3;
      const panelH = 54;
      doc.addImage(this.charts.renderRosePlotFromDistribution(loc.springDistributions.bottom, `Bottom (Bin ${loc.bottomBin})`), 'PNG', margin, y, panelW, panelH);
      doc.addImage(this.charts.renderRosePlotFromDistribution(loc.springDistributions.mid, `Mid (Bin ${loc.midBin})`), 'PNG', margin + panelW + 3, y, panelW, panelH);
      doc.addImage(this.charts.renderRosePlotFromDistribution(loc.springDistributions.surface, `Surface (Bin ${loc.surfaceBin})`), 'PNG', margin + (panelW + 3) * 2, y, panelW, panelH);
      y += panelH + 8;

      // Neap Tides 3-Panel Rose Plots
      doc.text(`Neap Tides (${loc.neapMinDate}) — Bottom, Mid & Surface Current Rose Plots`, margin, y);
      y += 4;
      doc.addImage(this.charts.renderRosePlotFromDistribution(loc.neapDistributions.bottom, `Bottom (Bin ${loc.bottomBin})`), 'PNG', margin, y, panelW, panelH);
      doc.addImage(this.charts.renderRosePlotFromDistribution(loc.neapDistributions.mid, `Mid (Bin ${loc.midBin})`), 'PNG', margin + panelW + 3, y, panelW, panelH);
      doc.addImage(this.charts.renderRosePlotFromDistribution(loc.neapDistributions.surface, `Surface (Bin ${loc.surfaceBin})`), 'PNG', margin + (panelW + 3) * 2, y, panelW, panelH);
      y += panelH + 8;

      // Spring Tide Mid-Cell Time-Series
      if (y + 72 > pageH - 20) { doc.addPage(); y = 24; }
      const spTsImg = this.charts.renderSpringMidTimeSeries(loc);
      doc.addImage(spTsImg, 'PNG', margin, y, contentW, 68);
      y += 74;
    }

    // =========================================================================
    // 6. TIDAL STREAM REFERRED TO HIGH WATER
    // =========================================================================
    addSectionHeading('6. Tidal Stream Referred to High Water', 0, true);
    addParagraph(
      'The mid-cell tidal streams referred to High Water (HW) and ±6 hours during Spring & Neap tides are as tabulated below:'
    );

    const fmtDir3 = (deg: number | null | undefined): string => {
      if (deg === null || deg === undefined || !Number.isFinite(deg)) return '—';
      const norm = ((Math.round(deg) % 360) + 360) % 360;
      return String(norm).padStart(3, '0');
    };
    const fmtSpd = (spd: number | null | undefined): string => {
      if (spd === null || spd === undefined || !Number.isFinite(spd)) return '—';
      return spd.toFixed(2);
    };
    const fmtHourOffset = (h: number): string => {
      if (h === 0) return 'HW';
      return h > 0 ? `+${h}` : `${h}`;
    };

    const chunkSize = 3;
    for (let cStart = 0; cStart < data.locations.length; cStart += chunkSize) {
      const chunk = data.locations.slice(cStart, cStart + chunkSize);
      if (y + 150 > pageH - 20) {
        doc.addPage();
        y = 24;
      }

      const headRow1: any[] = [
        { content: '', colSpan: 2, styles: { fillColor: [255, 255, 255], lineWidth: 0.2 } },
        ...chunk.map((loc) => ({
          content: `${loc.locationName}\n${loc.latitude || 'N/A'}\n${loc.longitude || 'N/A'}`,
          colSpan: 2,
          styles: {
            fillColor: [255, 255, 255],
            textColor: [15, 23, 42],
            fontStyle: 'bold',
            halign: 'center',
            valign: 'middle',
            fontSize: 8,
          },
        })),
      ];

      const headRow2: any[] = [
        { content: '', styles: { fillColor: [255, 255, 255] } },
        {
          content: 'Hours',
          styles: {
            fillColor: [29, 97, 158],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            halign: 'center',
          },
        },
        ...chunk.flatMap(() => [
          {
            content: 'Dir. (Deg)',
            styles: {
              fillColor: [29, 97, 158],
              textColor: [255, 255, 255],
              fontStyle: 'bolditalic',
              halign: 'center',
            },
          },
          {
            content: 'Spd. (knots)',
            styles: {
              fillColor: [29, 97, 158],
              textColor: [255, 255, 255],
              fontStyle: 'bolditalic',
              halign: 'center',
            },
          },
        ]),
      ];

      const bodyRows: any[] = [];
      const hwRowIndices = new Set<number>();

      // Spring section (-6 to +6)
      for (let hIdx = 0; hIdx < 13; hIdx++) {
        const hOffset = hIdx - 6;
        const isHW = hOffset === 0;
        if (isHW) hwRowIndices.add(bodyRows.length);

        const row: any[] = [];
        if (hIdx === 0) {
          row.push({
            content: '',
            rowSpan: 13,
            styles: {
              fillColor: [255, 255, 255],
              textColor: [15, 23, 42],
              fontStyle: 'bold',
              halign: 'center',
              valign: 'middle',
            },
          });
        }
        row.push(fmtHourOffset(hOffset));
        for (const loc of chunk) {
          const hwRow = loc.tidalStreamHW.find((r) => r.hourOffset === hOffset);
          row.push(fmtDir3(hwRow?.springDirDeg));
          row.push(fmtSpd(hwRow?.springSpeedKnots));
        }
        bodyRows.push(row);
      }

      // Neap section (-6 to +6)
      for (let hIdx = 0; hIdx < 13; hIdx++) {
        const hOffset = hIdx - 6;
        const isHW = hOffset === 0;
        if (isHW) hwRowIndices.add(bodyRows.length);

        const row: any[] = [];
        if (hIdx === 0) {
          row.push({
            content: '',
            rowSpan: 13,
            styles: {
              fillColor: [255, 255, 255],
              textColor: [15, 23, 42],
              fontStyle: 'bold',
              halign: 'center',
              valign: 'middle',
            },
          });
        }
        row.push(fmtHourOffset(hOffset));
        for (const loc of chunk) {
          const hwRow = loc.tidalStreamHW.find((r) => r.hourOffset === hOffset);
          row.push(fmtDir3(hwRow?.neapDirDeg));
          row.push(fmtSpd(hwRow?.neapSpeedKnots));
        }
        bodyRows.push(row);
      }

      autoTable(doc, {
        startY: y,
        head: [headRow1, headRow2],
        body: bodyRows,
        theme: 'grid',
        styles: {
          fontSize: 8,
          cellPadding: 1.6,
          halign: 'center',
          valign: 'middle',
          lineColor: [30, 41, 59],
          lineWidth: 0.25,
          textColor: [15, 23, 42],
        },
        columnStyles: {
          0: { cellWidth: 10 },
          1: { cellWidth: 16 },
        },
        margin: { left: margin, right: margin },
        didParseCell: (hookData) => {
          if (hookData.section === 'body') {
            const rIdx = hookData.row.index;
            // Skip the merged Spring/Neap label column (col 0 on rows 0 and 13)
            if (hookData.column.index === 0 && (rIdx === 0 || rIdx === 13)) {
              return;
            }
            if (hwRowIndices.has(rIdx)) {
              hookData.cell.styles.fillColor = [29, 97, 158];
              hookData.cell.styles.textColor = [255, 255, 255];
              hookData.cell.styles.fontStyle = 'bold';
            } else if (rIdx % 2 === 1) {
              hookData.cell.styles.fillColor = [241, 245, 249];
            }
          }
        },
        didDrawCell: (hookData) => {
          if (hookData.section === 'body' && hookData.column.index === 0) {
            if (hookData.row.index === 0 || hookData.row.index === 13) {
              const label = hookData.row.index === 0 ? 'Spring' : 'Neap';
              const cx = hookData.cell.x + hookData.cell.width / 2 + 1.2;
              const cy = hookData.cell.y + hookData.cell.height / 2;
              doc.saveGraphicsState();
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(9.5);
              doc.setTextColor(15, 23, 42);
              doc.text(label, cx, cy, { angle: 90, align: 'center', baseline: 'middle' });
              doc.restoreGraphicsState();
            }
          }
        },
      });
      y = (doc as any).lastAutoTable.finalY + 8;
    }

    // =========================================================================
    // 7. DELIVERABLES
    // =========================================================================
    addSectionHeading('7. Deliverables', 0);
    autoTable(doc, {
      startY: y,
      head: [['#', 'Description']],
      body: [
        ['01', 'Raw Data (Native ADCP Deployment Files)'],
        ['02', 'Current Meter / ADCP Observation Report (PDF)'],
      ],
      theme: 'grid',
      headStyles: { fillColor: [224, 242, 254], textColor: [15, 23, 42], fontStyle: 'bold' },
      styles: { fontSize: 9.5, cellPadding: 3 },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 10;

    // =========================================================================
    // 8. ANNEXURE - 1 (JOINT SPEED & DIRECTION FREQUENCY TABLES + PLOTS)
    // =========================================================================
    addSectionHeading('8. Annexure - 1 (Speed & Direction Distribution Tables & Plots)', 0, true);

    const renderAnnexureTable = (dist: JointDistributionTable) => {
      if (y + 125 > pageH - 20) { doc.addPage(); y = 24; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text(`${dist.locationName} — ${dist.layerName} Cell (Bin ${dist.binNumber})`, margin, y);
      y += 4;

      const allVals = dist.rows.flatMap((r) => r.binsPct);
      const maxPct = Math.max(0.5, ...allVals);

      const bodyRows = [
        ...dist.rows.map((r) => [
          r.dirLabel,
          ...r.binsPct.map((v) => v.toFixed(2)),
          r.rowTotalPct.toFixed(2),
        ]),
        ['Percent (%)', ...dist.colTotalsPct.map((c) => c.toFixed(2)), dist.grandTotalPct.toFixed(2)],
      ];

      autoTable(doc, {
        startY: y,
        head: [['Direction (°)', '0.0 - 0.2', '0.2 - 0.4', '0.4 - 0.6', '0.6 - 0.8', '> 0.8', 'Percent (%)']],
        body: bodyRows,
        theme: 'grid',
        headStyles: { fillColor: [224, 242, 254], textColor: [15, 23, 42], fontStyle: 'bold', halign: 'center' },
        styles: { fontSize: 7.5, cellPadding: 1.5, halign: 'center' },
        margin: { left: margin, right: margin },
        didParseCell: (hookData) => {
          if (hookData.section === 'body') {
            const isTotalRow = hookData.row.index === dist.rows.length;
            if (isTotalRow) {
              hookData.cell.styles.fontStyle = 'bold';
              hookData.cell.styles.fillColor = [241, 245, 249];
              return;
            }
            if (hookData.column.index >= 1 && hookData.column.index <= 5) {
              const val = parseFloat(String(hookData.cell.raw || '0'));
              if (val > 0) {
                hookData.cell.styles.fillColor = this.heatmapCellColor(val, maxPct);
              }
            }
            if (hookData.column.index === 6) {
              hookData.cell.styles.fontStyle = 'bold';
            }
          }
        },
      });
      y = (doc as any).lastAutoTable.finalY + 5;

      const roseImg = this.charts.renderRosePlotFromDistribution(
        dist,
        `${dist.locationName} — ${dist.layerName} Distribution`
      );
      if (y + 62 > pageH - 20) { doc.addPage(); y = 24; }
      doc.addImage(roseImg, 'PNG', (pageW - 76) / 2, y, 76, 62);
      y += 68;
    };

    for (const loc of data.locations) {
      onProgress?.(`Building Annexure-1 heatmaps for ${loc.locationName}...`);
      renderAnnexureTable(loc.fullDistributions.bottom);
      renderAnnexureTable(loc.fullDistributions.mid);
      renderAnnexureTable(loc.fullDistributions.surface);
    }

    // =========================================================================
    // FILL TABLE OF CONTENTS ON PAGE 2 + HEADERS/FOOTERS ON ALL CONTENT PAGES
    // =========================================================================
    const totalPages = doc.getNumberOfPages();
    doc.setPage(tocPageNum);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(12, 74, 110);
    doc.text('Table of Contents', margin, 26);

    let ty = 40;
    doc.setFontSize(10.5);
    for (const entry of tocEntries) {
      if (ty > pageH - 24) break;
      doc.setFont('helvetica', entry.indent === 0 ? 'bold' : 'normal');
      doc.setTextColor(30, 41, 59);
      const xOff = margin + entry.indent * 6;
      doc.text(entry.title, xOff, ty);
      doc.text(String(entry.page), pageW - margin, ty, { align: 'right' });
      ty += 7.5;
    }

    for (let p = 2; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(data.config.reportTitle || 'Current Meter / ADCP Observation Report', margin, 11);
      doc.text(data.config.projectName || '', pageW - margin, 11, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, 13, pageW - margin, 13);
      doc.line(margin, pageH - 13, pageW - margin, pageH - 13);
      doc.text(`Generated: ${data.generatedDateStr}`, margin, pageH - 8);
      doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 8, { align: 'right' });
    }

    const fileName = `Overall_ADCP_Observation_Report_${data.generatedDateStr}.pdf`;
    doc.save(fileName);
    return fileName;
  }
}
