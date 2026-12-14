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
    // PAGE 1: COVER PAGE (matching sample report 100%)
    // =========================================================================
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageW, pageH, 'F');

    // Top-right blue year badge (matching sample report)
    doc.setFillColor(91, 155, 213);
    doc.rect(pageW - margin - 18, 12, 18, 25, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text(data.overallYear || String(new Date().getFullYear()), pageW - margin - 9, 34, { align: 'center' });

    let y = 44;
    if (logoDataUrl) {
      const logoW = 82;
      const logoH = 52;
      doc.addImage(logoDataUrl, 'PNG', (pageW - logoW) / 2, y, logoW, logoH);
      y += logoH + 34;
    } else {
      y += 40;
    }

    const coverLeft = margin + 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(28);
    doc.setTextColor(91, 155, 213);
    doc.text(data.config.reportTitle || 'Current Meter\nObservation Report', coverLeft, y, {
      align: 'left',
      maxWidth: contentW - 20,
      lineHeightFactor: 1.15,
    });
    y += 28;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(31, 56, 100);
    doc.text(
      `${data.config.projectName || 'Survey Area'} observation dates from ${data.overallStartStr} to ${data.overallEndStr}`,
      coverLeft,
      y,
      { align: 'left', maxWidth: contentW - 20 }
    );
    y += 18;

    // Export Date & Report Metadata footer block on Cover Page
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(`Export Date: ${data.generatedDateStr}`, coverLeft, y);
    y += 6;
    doc.text(
      `Locations: ${String(data.locations.length).padStart(2, '0')}  |  Duration: ${data.totalDurationDays} Days  |  Prepared By: ${data.config.preparedBy || 'Survey & Land Registration Bureau / TERRA Neo'}`,
      coverLeft,
      y,
      { maxWidth: contentW - 20 }
    );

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
      doc.setFontSize(indent === 0 ? 13 : 12);
      doc.setTextColor(0, 0, 0);
      doc.text(title, margin, y);
      y += indent === 0 ? 6.5 : 5.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);
    };

    const addParagraph = (text: string) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);
      const lines = doc.splitTextToSize(text, contentW);
      if (y + lines.length * 5.2 > pageH - 20) {
        doc.addPage();
        y = 24;
      }
      doc.text(lines, margin, y);
      y += lines.length * 5.2 + 4;
    };

    const addCaption = (caption: string) => {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(0, 0, 0);
      doc.text(caption, pageW / 2, y, { align: 'center', maxWidth: contentW });
      y += 6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(0, 0, 0);
    };

    const addUnderlinedHeading = (text: string, fontSize = 11, centered = false) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      doc.setTextColor(0, 0, 0);
      const tx = centered ? pageW / 2 : margin;
      doc.text(text, tx, y, centered ? { align: 'center' } : undefined);
      const w = doc.getTextWidth(text);
      const lx = centered ? pageW / 2 - w / 2 : margin;
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.3);
      doc.line(lx, y + 1, lx + w, y + 1);
      y += 6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
    };

    const locCountPad = String(data.locations.length).padStart(2, '0');
    const repLoc = data.locations[0];
    const samplingSec = repLoc?.samplingIntervalSec || 600;
    const samplingMin = Math.max(1, Math.round(samplingSec / 60));
    const models = Array.from(new Set(data.locations.map((l) => l.instrumentModel))).join(', ');
    const sec = {
      introduction: data.config.sections?.introduction !== false,
      scopeOfWork: data.config.sections?.scopeOfWork !== false,
      equipmentDetails: data.config.sections?.equipmentDetails !== false,
      waterLevelObservation: data.config.sections?.waterLevelObservation !== false,
      speedVsDirection: data.config.sections?.speedVsDirection !== false,
      tidalStreamHW: data.config.sections?.tidalStreamHW !== false,
      deliverables: data.config.sections?.deliverables !== false,
      annexure1: data.config.sections?.annexure1 !== false,
    };

    // =========================================================================
    // 1. INTRODUCTION & 2. SCOPE OF WORK
    // =========================================================================
    if (sec.introduction) {
      addSectionHeading('1   Introduction', 0, true);
      addParagraph(
        `The Hydrographic Survey Directorate carried out ${data.totalDurationDays} days of tidal stream observations at the ${data.config.projectName || 'survey'} area in ${locCountPad} locations to understand the tidal stream pattern prevailing in the area.`
      );
    }

    if (sec.scopeOfWork) {
      addSectionHeading('2   Scope of work', 0);
      addParagraph(
        `To determine the effect of current as accurately as possible, the observation duration was planned to cover the lunar cycle as the moon cycle affects the current to the maximum. The client provided ${data.locations.length} deployment locations to have an overall picture of the prevailing currents and their patterns. Subsequent analysis of the collected data was conducted at the office and the following practices were compiled to achieve the initial deployment:`
      );
      addParagraph(
        `    1. Mobilize ${data.locations.length} ${models || 'SonTek Argonaut XR Current Meters'}.\n` +
        `    2. Collect data for at least one Lunar Cycle.\n` +
        `    3. Analyze the data and produce report.`
      );
    }

    // =========================================================================
    // 3. EQUIPMENT DETAILS
    // =========================================================================
    if (sec.equipmentDetails) {
      addSectionHeading('3   Equipment Details', 0);
    addSectionHeading('3.1   Equipment', 1);
    addParagraph(
      `Argonaut-XR / ADCP current meters (${models || 'SonTek'}) were deployed at ${locCountPad} locations for current measurement. The basic autonomous system includes an Argonaut sensor, batteries, an internal recorder, a compass/tilt sensor, pressure and temperature sensor. The sensor consists of acoustic transducers permanently mounted in the transducer head. The processor sends and receives signals from the sensor, performs Doppler calculations to compute velocity, controls the operation of all other sensors, and records data to its internal recorder.`
    );

    addSectionHeading('3.2   Deployment Location', 1);
    addParagraph(
      `On ${data.overallStartStr}, ${data.locations.length} current meters were safely deployed. The locations of the current meter deployed are as follows (WGS84):`
    );
    autoTable(doc, {
      startY: y,
      head: [['Location', 'File Name', 'Deployment Date', 'Recovery Date', 'Latitude', 'Longitude']],
      body: data.locations.map((l) => [
        l.locationName,
        l.fileName,
        l.deploymentDate,
        l.recoveryDate,
        l.latitude,
        l.longitude,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [47, 85, 151], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
      styles: { fontSize: 9.5, cellPadding: 3, halign: 'center', textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.25 },
      columnStyles: { 0: { fontStyle: 'bolditalic' } },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 5;
    addCaption('Current Meter Deployment locations');

    const mapImg = this.charts.renderDeploymentMap(data.locations);
    if (mapImg) {
      if (y + 74 > pageH - 20) { doc.addPage(); y = 24; }
      doc.addImage(mapImg, 'PNG', margin, y, contentW, 66);
      y += 70;
      addCaption('Current meter deployment area');
    }

    addSectionHeading('3.3   Measurement Cells & Bins', 1);
    addParagraph(
      `Current meters were programmed to measure currents every ${samplingMin} minutes and the water column was divided into bins equally as shown in the figure below:`
    );
    if (repLoc) {
      const binDiagramImg = this.charts.renderSensorBinDiagram(repLoc);
      if (y + 74 > pageH - 20) { doc.addPage(); y = 24; }
      doc.addImage(binDiagramImg, 'PNG', (pageW - 56) / 2, y, 56, 66);
      y += 70;
      addCaption('Cells distribution');
    }
    addParagraph(
      `The data retrieval and subsequent processing were carried out using the software supplied by SonTek / TERRA Neo for further analysis to derive, relevant charts pertaining to the analysis of the current meter data.`
    );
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
      headStyles: { fillColor: [47, 85, 151], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
      styles: { fontSize: 9, cellPadding: 2.5, halign: 'center', textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.25 },
      margin: { left: margin, right: margin },
    });
    y = (doc as any).lastAutoTable.finalY + 6;

    addSectionHeading('3.4   Equipment Recovery & Data Result', 1);
    addParagraph(
      `The data collected during the period from ${data.overallStartStr} to ${data.overallEndStr} has been compiled and presented for all ${data.locations.length} deployed locations. All deployed sensors functioned satisfactorily, and the data recorded are verified to be as per the deployment configuration parameters and have produced good results.`
    );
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
      headStyles: { fillColor: [47, 85, 151], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'center' },
      styles: { fontSize: 9, cellPadding: 2.5, halign: 'center', textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.25 },
      margin: { left: margin, right: margin },
    });
      y = (doc as any).lastAutoTable.finalY + 8;
    }

    // =========================================================================
    // 4. WATER LEVEL OBSERVATION
    // =========================================================================
    if (sec.waterLevelObservation) {
      addSectionHeading('4   Water level observation', 0, true);
      addParagraph(
        `The water level data were internally recorded for the entire deployment duration at ${samplingMin}-minute intervals by the pressure sensor of current meters. As per the water level observation data, the spring tide was observed on ${data.globalSpringDate} and the neap tide was observed on ${data.globalNeapDate}. The water level observation graph for the entire duration of deployment is as follows: -`
      );
      const wlImg = this.charts.renderWaterLevelOverview(data);
      doc.addImage(wlImg, 'PNG', margin, y, contentW, 74);
      y += 78;
      addCaption(`Water level observation (${data.overallStartStr} to ${data.overallEndStr})`);
    }

    // =========================================================================
    // 5. SPEED VS. DIRECTION DATA ANALYSIS & PLOTS
    // =========================================================================
    if (sec.speedVsDirection) {
      addSectionHeading('5   Speed vs Direction Data Analysis & Plots', 0, true);
    addParagraph(
      `The current speed and direction of all ${locCountPad} locations were recorded at ${samplingMin}-minute intervals from ${data.overallStartStr} to ${data.overallEndStr}. Multicell data at ${repLoc?.binSizeM ?? '—'} m bin size were collected by the deployed current meter across the water column, however, for ease of calculation only three layers viz. surface (Cell ${repLoc?.surfaceBin ?? 1}), mid-depth (Cell ${repLoc?.midBin ?? 1}) and above sea floor (Bottom Cell ${repLoc?.bottomBin ?? 1}) were chosen to analyze the current pattern over the area.`
    );
    addParagraph(
      `The water flow is influenced by the tide from the open sea, and it contributes to the flow pattern of the deployment locations. The flow in the locations is not only influenced by tides but also topography has a good influence in contributing to the flow pattern. It is observed that the current directional pattern at near-surface cells has a higher magnitude in current speed and the surface cell directions are predominantly affected by the topography, constructions water depth, etc. The table showing the distribution pattern (speed w.r.t direction) is placed on Annexure 1.`
    );
    addParagraph(
      `The flooding and ebbing currents of the deployment locations during spring are as below: -`
    );
    const combImg = this.charts.renderCombinedWaterLevelAndSurfaceSpeed(data);
    if (y + 78 > pageH - 20) { doc.addPage(); y = 24; }
    doc.addImage(combImg, 'PNG', margin, y, contentW, 72);
    y += 76;
    addCaption(`Water level & surface speed for the observation duration (${data.overallStartStr} to ${data.overallEndStr})`);

    for (let i = 0; i < data.locations.length; i++) {
      const loc = data.locations[i];
      onProgress?.(`Generating plots for ${loc.locationName} (${i + 1}/${data.locations.length})...`);
      if (i === 0) {
        doc.addPage();
        y = 24;
        addUnderlinedHeading(`Spring Tides (${loc.springPeakDate})`, 11.5, false);
      } else {
        doc.addPage();
        y = 24;
      }
      addSectionHeading(`5.${i + 1}   ${loc.locationName}`, 1, false);
      addParagraph(
        `The near-surface current shows a comparatively higher magnitude with a maximum speed of ${loc.surfaceStats.maxSpeedKnots} knots and the surface cell direction pattern varies from mid & bottom cells due to several factors such as topography, Construction, Water Depth, etc.`
      );
      addParagraph(
        `Flooding Currents - When flooding starts from the open sea, the current flows mainly towards the ${loc.surfaceStats.floodDominantCompass} (${loc.surfaceStats.floodDominantDirDeg}°) direction during the flooding tide. The maximum surface speed observed during the flood current is ${loc.surfaceStats.floodMaxSpeedKnots} knots along the ${loc.surfaceStats.floodDominantCompass} direction.`
      );
      addParagraph(
        `Ebbing Currents - When ebbing starts, the current flows mainly towards the ${loc.surfaceStats.ebbDominantCompass} (${loc.surfaceStats.ebbDominantDirDeg}°) direction during the ebbing tide. The maximum surface speed observed during the ebb current is ${loc.surfaceStats.ebbMaxSpeedKnots} knots along the ${loc.surfaceStats.ebbDominantCompass} direction.`
      );
      addParagraph(`Please refer to the graphs below for more details:`);

      // Spring Tides 3-Panel Rose Plots
      const panelW = (contentW - 6) / 3;
      const panelH = 52;
      doc.addImage(this.charts.renderFloodEbbRosePlot(loc, 'spring', 'Bottom'), 'PNG', margin, y, panelW, panelH);
      doc.addImage(this.charts.renderFloodEbbRosePlot(loc, 'spring', 'Mid'), 'PNG', margin + panelW + 3, y, panelW, panelH);
      doc.addImage(this.charts.renderFloodEbbRosePlot(loc, 'spring', 'Surface'), 'PNG', margin + (panelW + 3) * 2, y, panelW, panelH);
      y += panelH + 4;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(0, 0, 0);
      doc.text(`${loc.locationName} Flooding/Ebbing current (Bottom)`, margin + panelW / 2, y, { align: 'center' });
      doc.text(`${loc.locationName} Flooding/Ebbing current (Mid)`, margin + panelW + 3 + panelW / 2, y, { align: 'center' });
      doc.text(`${loc.locationName} Flooding/Ebbing current (Surface)`, margin + (panelW + 3) * 2 + panelW / 2, y, { align: 'center' });
      y += 5;
      addCaption(`Spring Tides - Speed & Direction during Flooding & Ebbing tides at ${loc.locationName}`);

      // Neap Tides 3-Panel Rose Plots
      if (y + panelH + 22 > pageH - 20) { doc.addPage(); y = 24; }
      doc.addImage(this.charts.renderFloodEbbRosePlot(loc, 'neap', 'Bottom'), 'PNG', margin, y, panelW, panelH);
      doc.addImage(this.charts.renderFloodEbbRosePlot(loc, 'neap', 'Mid'), 'PNG', margin + panelW + 3, y, panelW, panelH);
      doc.addImage(this.charts.renderFloodEbbRosePlot(loc, 'neap', 'Surface'), 'PNG', margin + (panelW + 3) * 2, y, panelW, panelH);
      y += panelH + 4;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(0, 0, 0);
      doc.text(`${loc.locationName} Flooding/Ebbing current (Bottom)`, margin + panelW / 2, y, { align: 'center' });
      doc.text(`${loc.locationName} Flooding/Ebbing current (Mid)`, margin + panelW + 3 + panelW / 2, y, { align: 'center' });
      doc.text(`${loc.locationName} Flooding/Ebbing current (Surface)`, margin + (panelW + 3) * 2 + panelW / 2, y, { align: 'center' });
      y += 5;
      addCaption(`Neap Tides - Speed & Direction during Flooding & Ebbing tides at ${loc.locationName}`);

      // Spring Tide Mid-Cell Time-Series
      if (y + 74 > pageH - 20) { doc.addPage(); y = 24; }
      const spTsImg = this.charts.renderSpringMidTimeSeries(loc);
      doc.addImage(spTsImg, 'PNG', margin, y, contentW, 66);
      y += 70;
      addCaption(`Water Level vs Surface speed & direction during springs – ${loc.locationName} (Mid Cells)`);
    }
    }

    // =========================================================================
    // 6. TIDAL STREAM REFERRED TO HIGH WATER
    // =========================================================================
    if (sec.tidalStreamHW) {
      addSectionHeading('6   Tidal Stream referred to High Water', 0, true);
    addParagraph(
      'The mid-cell tidal streams referred to Highwater during spring & neap tides are as tabulated below:'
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
      if (y + 185 > pageH - 20) {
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
    }

    // =========================================================================
    // 7. DELIVERABLES
    // =========================================================================
    if (sec.deliverables) {
      addSectionHeading('7   Deliverables:', 0, true);
      addParagraph(
        'The details of current speed & direction measured at the surface, mid and above seabed at the deployed locations:'
      );
      autoTable(doc, {
        startY: y,
        head: [['#', 'Description']],
        body: [
          ['01', 'Raw Data'],
          ['02', 'Current meter Report'],
        ],
        theme: 'grid',
        headStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center' },
        styles: { fontSize: 10.5, cellPadding: 3, textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.25 },
        columnStyles: { 0: { cellWidth: 20, halign: 'center' }, 1: { cellWidth: 90 } },
        margin: { left: margin, right: margin },
      });
      y = (doc as any).lastAutoTable.finalY + 10;
    }

    // =========================================================================
    // 8. ANNEXURE - 1 (JOINT SPEED & DIRECTION FREQUENCY TABLES + PLOTS)
    // =========================================================================
    if (sec.annexure1) {
      addSectionHeading('8   Annexure -1', 0, true);
    addUnderlinedHeading('TABLE SHOWING DISTRIBUTION PATTERN FOR OBSERVED SPEED & DIRECTION', 10.5, true);
    addUnderlinedHeading('Speed & Direction distribution table', 11, false);
    addParagraph(
      `The distribution pattern for observed speed (Knots) and direction (Deg) at deployed locations are analyzed for the entire duration of deployment (${samplingMin}-minute intervals) and the distribution tables & plots for each location are as tabulated below: -`
    );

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
    }

    // =========================================================================
    // FILL TABLE OF CONTENTS ON PAGE 2 + HEADERS/FOOTERS ON ALL CONTENT PAGES
    // =========================================================================
    const totalPages = doc.getNumberOfPages();
    doc.setPage(tocPageNum);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(0, 0, 0);
    doc.text('Table of Contents', pageW / 2, 26, { align: 'center' });

    let ty = 40;
    doc.setFontSize(11);
    for (const entry of tocEntries) {
      if (ty > pageH - 24) break;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(0, 0, 0);
      const xOff = margin + entry.indent * 8;
      const pageStr = String(entry.page);
      doc.text(entry.title, xOff, ty);
      doc.text(pageStr, pageW - margin, ty, { align: 'right' });

      // Dotted leader between title and page number
      const titleW = doc.getTextWidth(entry.title);
      const pageNumW = doc.getTextWidth(pageStr);
      const dotsStart = xOff + titleW + 2;
      const dotsEnd = pageW - margin - pageNumW - 2;
      if (dotsEnd > dotsStart + 4) {
        const dotUnit = '.';
        const dotW = doc.getTextWidth(dotUnit);
        const count = Math.floor((dotsEnd - dotsStart) / dotW);
        doc.text(dotUnit.repeat(Math.max(0, count)), dotsStart, ty);
      }
      ty += 7.5;
    }

    for (let p = 2; p <= totalPages; p++) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);

      const rightHeader = `Export Date: ${data.generatedDateStr}  |  ${data.overallStartStr} – ${data.overallEndStr}`;
      const rightW = doc.getTextWidth(rightHeader);
      const maxLeftW = Math.max(40, contentW - rightW - 8);
      let leftHeader = `${data.config.reportTitle || 'Current Meter Observation Report'} — ${data.config.projectName || 'Survey Area'}`;
      if (doc.getTextWidth(leftHeader) > maxLeftW) {
        while (leftHeader.length > 3 && doc.getTextWidth(`${leftHeader}...`) > maxLeftW) {
          leftHeader = leftHeader.slice(0, -1);
        }
        leftHeader = `${leftHeader.trimEnd()}...`;
      }

      doc.text(leftHeader, margin, 10);
      doc.text(rightHeader, pageW - margin, 10, { align: 'right' });
      doc.setDrawColor(203, 213, 225);
      doc.line(margin, 13, pageW - margin, 13);
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(9);
      doc.text(`Export Date: ${data.generatedDateStr}`, margin, pageH - 10);
      doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 10, { align: 'right' });
    }

    const fileName = `Overall_ADCP_Observation_Report_${data.generatedDateStr}.pdf`;
    doc.save(fileName);
    return fileName;
  }
}
