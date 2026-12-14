import { Injectable } from '@angular/core';
import { saveAs } from 'file-saver';
import {
  JointDistributionTable,
  LocationProcessedData,
  OverallReportData,
} from './overall-report.model';
import { OverallReportChartsService } from './overall-report-charts.service';

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

@Injectable({
  providedIn: 'root',
})
export class OverallReportDocxService {
  constructor(private charts: OverallReportChartsService) {}

  private esc(val: unknown): string {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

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

  private dataUrlToBytes(dataUrl: string): Uint8Array {
    const base64 = dataUrl.split(',')[1] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  private heatmapHexColor(pct: number, maxPct: number): string {
    if (pct <= 0) return 'FFFFFF';
    const ratio = Math.min(1, pct / Math.max(0.5, maxPct));
    let r: number;
    let g: number;
    let b: number;
    if (ratio < 0.5) {
      const t = ratio * 2;
      r = Math.round(220 + (254 - 220) * t);
      g = Math.round(252 + (240 - 252) * t);
      b = Math.round(231 + (138 - 231) * t);
    } else {
      const t = (ratio - 0.5) * 2;
      r = Math.round(254 + (252 - 254) * t);
      g = Math.round(240 + (165 - 240) * t);
      b = Math.round(138 + (165 - 138) * t);
    }
    return [r, g, b].map((c) => c.toString(16).padStart(2, '0').toUpperCase()).join('');
  }

  private crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  private buildZip(entries: ZipEntry[]): Blob {
    const encoder = new TextEncoder();
    const localParts: Uint8Array[] = [];
    const centralParts: Uint8Array[] = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const data = entry.data;
      const crc = this.crc32(data);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true); // Store
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const blobParts: BlobPart[] = [...localParts, ...centralParts, eocd].map(
      (u) => new Uint8Array(u.buffer, u.byteOffset, u.byteLength) as unknown as BlobPart
    );
    return new Blob(blobParts, {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
  }

  async generateAndDownloadDocx(
    data: OverallReportData,
    onProgress?: (msg: string) => void
  ): Promise<string> {
    onProgress?.('Building Word document (.docx)...');
    const logoDataUrl = await this.loadLogoDataUrl();

    const mediaFiles: { rId: string; fileName: string; bytes: Uint8Array }[] = [];
    let nextRId = 4; // rId1=styles, rId2=header1, rId3=footer1
    let nextDocPrId = 1;

    const registerImage = (dataUrl: string): string => {
      const idx = mediaFiles.length + 1;
      const rId = `rId${nextRId++}`;
      const fileName = `image${idx}.png`;
      mediaFiles.push({ rId, fileName, bytes: this.dataUrlToBytes(dataUrl) });
      return rId;
    };

    const imageRunXml = (rId: string, widthMm: number, heightMm: number, alt: string): string => {
      const cx = Math.round(widthMm * 36000);
      const cy = Math.round(heightMm * 36000);
      const id = nextDocPrId++;
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
        `<wp:extent cx="${cx}" cy="${cy}"/>` +
        `<wp:docPr id="${id}" name="${this.esc(alt)}"/>` +
        `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
        `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
        `<pic:nvPicPr><pic:cNvPr id="${id}" name="${this.esc(alt)}"/><pic:cNvPicPr/></pic:nvPicPr>` +
        `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
        `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
        `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
        `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    };

    const pXml = (
      text: string,
      opts?: {
        bold?: boolean;
        italic?: boolean;
        underline?: boolean;
        sizePt?: number;
        colorHex?: string;
        align?: 'left' | 'center' | 'right' | 'both';
        spaceBefore?: number;
        spaceAfter?: number;
        pageBreakBefore?: boolean;
      }
    ): string => {
      const sz = Math.round((opts?.sizePt ?? 11) * 2);
      const col = opts?.colorHex ?? '000000';
      const jc = opts?.align ? `<w:jc w:val="${opts.align}"/>` : '';
      const pb = opts?.pageBreakBefore ? '<w:pageBreakBefore/>' : '';
      const sp = `<w:spacing w:before="${opts?.spaceBefore ?? 0}" w:after="${opts?.spaceAfter ?? 120}"/>`;
      const b = opts?.bold ? '<w:b/>' : '';
      const i = opts?.italic ? '<w:i/>' : '';
      const u = opts?.underline ? '<w:u w:val="single"/>' : '';
      return `<w:p><w:pPr>${pb}${sp}${jc}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="${col}"/><w:sz w:val="${sz}"/>${b}${i}${u}</w:rPr><w:t xml:space="preserve">${this.esc(text)}</w:t></w:r></w:p>`;
    };

    const pageBreakXml = (): string => `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;

    const imageParagraphXml = (
      dataUrl: string,
      widthMm: number,
      heightMm: number,
      alt: string,
      caption?: string
    ): string => {
      const rId = registerImage(dataUrl);
      let out = `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="60"/></w:pPr>${imageRunXml(rId, widthMm, heightMm, alt)}</w:p>`;
      if (caption) {
        out += pXml(caption, { italic: true, sizePt: 8.5, align: 'center', spaceAfter: 160 });
      }
      return out;
    };

    const tableXml = (
      rows: Array<
        Array<{
          text: string;
          bgHex?: string;
          textHex?: string;
          bold?: boolean;
          italic?: boolean;
          sizePt?: number;
          align?: 'left' | 'center' | 'right';
          colSpan?: number;
          widthDxa?: number;
        }>
      >,
      totalWidthDxa = 10200
    ): string => {
      const colCount = rows[0]?.reduce((s, c) => s + (c.colSpan ?? 1), 0) || 1;
      const defaultColW = Math.floor(totalWidthDxa / colCount);
      const trs = rows
        .map((row) => {
          const tcs = row
            .map((cell) => {
              const w = cell.widthDxa ?? defaultColW * (cell.colSpan ?? 1);
              const span = cell.colSpan && cell.colSpan > 1 ? `<w:gridSpan w:val="${cell.colSpan}"/>` : '';
              const shd = cell.bgHex ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.bgHex}"/>` : '';
              const sz = Math.round((cell.sizePt ?? 9.5) * 2);
              const col = cell.textHex ?? '000000';
              const b = cell.bold ? '<w:b/>' : '';
              const i = cell.italic ? '<w:i/>' : '';
              const jc = cell.align ?? 'center';
              const lines = String(cell.text ?? '').split('\n');
              const pContent = lines
                .map(
                  (ln) =>
                    `<w:p><w:pPr><w:jc w:val="${jc}"/><w:spacing w:before="20" w:after="20"/></w:pPr>` +
                    `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="${col}"/><w:sz w:val="${sz}"/>${b}${i}</w:rPr>` +
                    `<w:t xml:space="preserve">${this.esc(ln)}</w:t></w:r></w:p>`
                )
                .join('');
              return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span}${shd}<w:vAlign w:val="center"/></w:tcPr>${pContent}</w:tc>`;
            })
            .join('');
          return `<w:tr>${trs_wrap(trs_inner(tcs))}</w:tr>`;
        })
        .join('');
      return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidthDxa}" w:type="dxa"/><w:jc w:val="center"/>` +
        `<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/>` +
        `<w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/>` +
        `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>` +
        `<w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/>` +
        `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/>` +
        `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/></w:tblBorders>` +
        `</w:tblPr>${trs}</w:tbl>`;
    };

    function trs_inner(s: string): string {
      return s;
    }
    function trs_wrap(s: string): string {
      return s;
    }

    const parts: string[] = [];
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
    // PAGE 1: COVER PAGE
    // =========================================================================
    parts.push(
      pXml(data.overallYear || String(new Date().getFullYear()), {
        bold: true,
        sizePt: 11,
        colorHex: '5B9BD5',
        align: 'right',
        spaceAfter: 240,
      })
    );
    if (logoDataUrl) {
      parts.push(imageParagraphXml(logoDataUrl, 76, 48, 'SLRB Logo'));
    }
    parts.push(
      pXml(data.config.reportTitle || 'Current Meter Observation Report', {
        sizePt: 26,
        colorHex: '5B9BD5',
        align: 'left',
        spaceBefore: 360,
        spaceAfter: 160,
      })
    );
    parts.push(
      pXml(
        `${data.config.projectName || 'Survey Area'} observation dates from ${data.overallStartStr} to ${data.overallEndStr}`,
        { sizePt: 12, colorHex: '1F3864', align: 'left', spaceAfter: 240 }
      )
    );
    parts.push(
      pXml(`Export Date: ${data.generatedDateStr}`, {
        sizePt: 10,
        colorHex: '475569',
        spaceAfter: 80,
      })
    );
    parts.push(
      pXml(
        `Locations: ${locCountPad}  |  Duration: ${data.totalDurationDays} Days  |  Prepared By: ${data.config.preparedBy || 'Survey & Land Registration Bureau / TERRA Neo'}`,
        { sizePt: 10, colorHex: '475569', spaceAfter: 160 }
      )
    );

    // =========================================================================
    // PAGE 2: TABLE OF CONTENTS
    // =========================================================================
    parts.push(pageBreakXml());
    parts.push(pXml('Table of Contents', { bold: true, sizePt: 16, align: 'center', spaceAfter: 240 }));
    const tocList: string[] = [];
    if (sec.introduction) tocList.push('1   Introduction');
    if (sec.scopeOfWork) tocList.push('2   Scope of work');
    if (sec.equipmentDetails) {
      tocList.push(
        '3   Equipment Details',
        '    3.1   Equipment',
        '    3.2   Deployment Location',
        '    3.3   Measurement Cells & Bins',
        '    3.4   Equipment Recovery & Data Result'
      );
    }
    if (sec.waterLevelObservation) tocList.push('4   Water level observation');
    if (sec.speedVsDirection) {
      tocList.push(
        '5   Speed vs Direction Data Analysis & Plots',
        ...data.locations.map((l, idx) => `    5.${idx + 1}   ${l.locationName}`)
      );
    }
    if (sec.tidalStreamHW) tocList.push('6   Tidal Stream referred to High Water');
    if (sec.deliverables) tocList.push('7   Deliverables:');
    if (sec.annexure1) tocList.push('8   Annexure -1');
    for (const item of tocList) {
      parts.push(pXml(item, { sizePt: 11, spaceAfter: 80 }));
    }

    // =========================================================================
    // 1. INTRODUCTION & 2. SCOPE OF WORK
    // =========================================================================
    if (sec.introduction || sec.scopeOfWork) {
      parts.push(pageBreakXml());
    }
    if (sec.introduction) {
      parts.push(pXml('1   Introduction', { bold: true, sizePt: 13, spaceAfter: 100 }));
      parts.push(
        pXml(
          `The Hydrographic Survey Directorate carried out ${data.totalDurationDays} days of tidal stream observations at the ${data.config.projectName || 'survey'} area in ${locCountPad} locations to understand the tidal stream pattern prevailing in the area.`
        )
      );
    }

    if (sec.scopeOfWork) {
      parts.push(pXml('2   Scope of work', { bold: true, sizePt: 13, spaceBefore: 140, spaceAfter: 100 }));
      parts.push(
        pXml(
          `To determine the effect of current as accurately as possible, the observation duration was planned to cover the lunar cycle as the moon cycle affects the current to the maximum. The client provided ${data.locations.length} deployment locations to have an overall picture of the prevailing currents and their patterns. Subsequent analysis of the collected data was conducted at the office and the following practices were compiled to achieve the initial deployment:`
        )
      );
      parts.push(pXml(`    1. Mobilize ${data.locations.length} ${models || 'SonTek Argonaut XR Current Meters'}.`, { spaceAfter: 40 }));
      parts.push(pXml('    2. Collect data for at least one Lunar Cycle.', { spaceAfter: 40 }));
      parts.push(pXml('    3. Analyze the data and produce report.', { spaceAfter: 160 }));
    }

    // =========================================================================
    // 3. EQUIPMENT DETAILS
    // =========================================================================
    if (sec.equipmentDetails) {
      if (!sec.introduction && !sec.scopeOfWork) {
        parts.push(pageBreakXml());
      }
      parts.push(pXml('3   Equipment Details', { bold: true, sizePt: 13, spaceBefore: 120, spaceAfter: 80 }));
    parts.push(pXml('3.1   Equipment', { bold: true, sizePt: 12, spaceAfter: 80 }));
    parts.push(
      pXml(
        `Argonaut-XR / ADCP current meters (${models || 'SonTek'}) were deployed at ${locCountPad} locations for current measurement. The basic autonomous system includes an Argonaut sensor, batteries, an internal recorder, a compass/tilt sensor, pressure and temperature sensor. The sensor consists of acoustic transducers permanently mounted in the transducer head. The processor sends and receives signals from the sensor, performs Doppler calculations to compute velocity, controls the operation of all other sensors, and records data to its internal recorder.`
      )
    );

    parts.push(pXml('3.2   Deployment Location', { bold: true, sizePt: 12, spaceBefore: 100, spaceAfter: 80 }));
    parts.push(
      pXml(
        `On ${data.overallStartStr}, ${data.locations.length} current meters were safely deployed. The locations of the current meter deployed are as follows (WGS84):`
      )
    );
    parts.push(
      tableXml([
        [
          { text: 'Location', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'File Name', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Deployment Date', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Recovery Date', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Latitude', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Longitude', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
        ],
        ...data.locations.map((l) => [
          { text: l.locationName, bold: true, italic: true },
          { text: l.fileName },
          { text: l.deploymentDate },
          { text: l.recoveryDate },
          { text: l.latitude },
          { text: l.longitude },
        ]),
      ])
    );
    parts.push(pXml('Current Meter Deployment locations', { italic: true, sizePt: 8.5, align: 'center', spaceBefore: 60, spaceAfter: 120 }));

    const mapImg = this.charts.renderDeploymentMap(data.locations);
    if (mapImg) {
      parts.push(imageParagraphXml(mapImg, 165, 65, 'Deployment Map', 'Current meter deployment area'));
    }

    parts.push(pXml('3.3   Measurement Cells & Bins', { bold: true, sizePt: 12, spaceBefore: 100, spaceAfter: 80 }));
    parts.push(
      pXml(
        `Current meters were programmed to measure currents every ${samplingMin} minutes and the water column was divided into bins equally as shown in the figure below:`
      )
    );
    if (repLoc) {
      parts.push(
        imageParagraphXml(
          this.charts.renderSensorBinDiagram(repLoc),
          62,
          72,
          'Cells distribution',
          'Cells distribution'
        )
      );
    }
    parts.push(
      pXml(
        'The data retrieval and subsequent processing were carried out using the software supplied by SonTek / TERRA Neo for further analysis to derive, relevant charts pertaining to the analysis of the current meter data.'
      )
    );
    parts.push(
      tableXml([
        [
          { text: 'Location', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Sampling Interval', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Total Bins', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Bin Size (m)', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Blank (m)', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Bottom / Mid / Surface', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
        ],
        ...data.locations.map((l) => [
          { text: l.locationName, bold: true },
          { text: `${l.samplingIntervalSec} s` },
          { text: String(l.totalBins) },
          { text: l.binSizeM != null ? String(l.binSizeM) : 'N/A' },
          { text: l.blankSpaceM != null ? String(l.blankSpaceM) : 'N/A' },
          { text: `Bin ${l.bottomBin} / Bin ${l.midBin} / Bin ${l.surfaceBin}` },
        ]),
      ])
    );

    parts.push(pXml('3.4   Equipment Recovery & Data Result', { bold: true, sizePt: 12, spaceBefore: 140, spaceAfter: 80 }));
    parts.push(
      pXml(
        `The data collected during the period from ${data.overallStartStr} to ${data.overallEndStr} has been compiled and presented for all ${data.locations.length} deployed locations. All deployed sensors functioned satisfactorily, and the data recorded are verified to be as per the deployment configuration parameters and have produced good results.`
      )
    );
    parts.push(
      tableXml([
        [
          { text: 'Location', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Source File', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Recorded Samples', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Expected Samples', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
          { text: 'Data Recovery (%)', bgHex: '2F5597', textHex: 'FFFFFF', bold: true },
        ],
        ...data.locations.map((l) => [
          { text: l.locationName, bold: true },
          { text: l.fileName },
          { text: String(l.totalRecords) },
          { text: String(l.expectedRecords) },
          { text: `${l.completenessPct.toFixed(2)}%` },
        ]),
      ])
    );
    }

    // =========================================================================
    // 4. WATER LEVEL OBSERVATION
    // =========================================================================
    if (sec.waterLevelObservation) {
    parts.push(pageBreakXml());
    parts.push(pXml('4   Water level observation', { bold: true, sizePt: 13, spaceAfter: 100 }));
    parts.push(
      pXml(
        `The water level data were internally recorded for the entire deployment duration at ${samplingMin}-minute intervals by the pressure sensor of current meters. As per the water level observation data, the spring tide was observed on ${data.globalSpringDate} and the neap tide was observed on ${data.globalNeapDate}. The water level observation graph for the entire duration of deployment is as follows: -`
      )
    );
    parts.push(
      imageParagraphXml(
        this.charts.renderWaterLevelOverview(data),
        170,
        74,
        'Water Level Observation',
        `Water level observation (${data.overallStartStr} to ${data.overallEndStr})`
      )
    );
    }

    // =========================================================================
    // 5. SPEED VS DIRECTION DATA ANALYSIS & PLOTS
    // =========================================================================
    if (sec.speedVsDirection) {
    parts.push(pageBreakXml());
    parts.push(pXml('5   Speed vs Direction Data Analysis & Plots', { bold: true, sizePt: 13, spaceAfter: 100 }));
    parts.push(
      pXml(
        `The current speed and direction of all ${locCountPad} locations were recorded at ${samplingMin}-minute intervals from ${data.overallStartStr} to ${data.overallEndStr}. Multicell data at ${repLoc?.binSizeM ?? '—'} m bin size were collected by the deployed current meter across the water column, however, for ease of calculation only three layers viz. surface (Cell ${repLoc?.surfaceBin ?? 1}), mid-depth (Cell ${repLoc?.midBin ?? 1}) and above sea floor (Bottom Cell ${repLoc?.bottomBin ?? 1}) were chosen to analyze the current pattern over the area.`
      )
    );
    parts.push(
      pXml(
        'The water flow is influenced by the tide from the open sea, and it contributes to the flow pattern of the deployment locations. The flow in the locations is not only influenced by tides but also topography has a good influence in contributing to the flow pattern. It is observed that the current directional pattern at near-surface cells has a higher magnitude in current speed and the surface cell directions are predominantly affected by the topography, constructions water depth, etc. The table showing the distribution pattern (speed w.r.t direction) is placed on Annexure 1.'
      )
    );
    parts.push(pXml('The flooding and ebbing currents of the deployment locations during spring are as below: -'));
    parts.push(
      imageParagraphXml(
        this.charts.renderCombinedWaterLevelAndSurfaceSpeed(data),
        170,
        72,
        'Combined Water Level and Surface Speed',
        `Water level & surface speed for the observation duration (${data.overallStartStr} to ${data.overallEndStr})`
      )
    );

    for (let i = 0; i < data.locations.length; i++) {
      const loc = data.locations[i];
      onProgress?.(`Rendering Word plots for ${loc.locationName} (${i + 1}/${data.locations.length})...`);
      parts.push(pageBreakXml());
      if (i === 0) {
        parts.push(pXml(`Spring Tides (${loc.springPeakDate})`, { bold: true, underline: true, sizePt: 11.5, spaceAfter: 80 }));
      }
      parts.push(pXml(`5.${i + 1}   ${loc.locationName}`, { bold: true, sizePt: 12, spaceAfter: 80 }));
      parts.push(
        pXml(
          `The near-surface current shows a comparatively higher magnitude with a maximum speed of ${loc.surfaceStats.maxSpeedKnots} knots and the surface cell direction pattern varies from mid & bottom cells due to several factors such as topography, Construction, Water Depth, etc.`
        )
      );
      parts.push(
        pXml(
          `Flooding Currents - When flooding starts from the open sea, the current flows mainly towards the ${loc.surfaceStats.floodDominantCompass} (${loc.surfaceStats.floodDominantDirDeg}°) direction during the flooding tide. The maximum surface speed observed during the flood current is ${loc.surfaceStats.floodMaxSpeedKnots} knots along the ${loc.surfaceStats.floodDominantCompass} direction.`
        )
      );
      parts.push(
        pXml(
          `Ebbing Currents - When ebbing starts, the current flows mainly towards the ${loc.surfaceStats.ebbDominantCompass} (${loc.surfaceStats.ebbDominantDirDeg}°) direction during the ebbing tide. The maximum surface speed observed during the ebb current is ${loc.surfaceStats.ebbMaxSpeedKnots} knots along the ${loc.surfaceStats.ebbDominantCompass} direction.`
        )
      );
      parts.push(pXml('Please refer to the graphs below for more details:'));

      // 3-panel Spring Rose Plots in a clean borderless 3-col table row
      const spBot = registerImage(this.charts.renderFloodEbbRosePlot(loc, 'spring', 'Bottom'));
      const spMid = registerImage(this.charts.renderFloodEbbRosePlot(loc, 'spring', 'Mid'));
      const spSur = registerImage(this.charts.renderFloodEbbRosePlot(loc, 'spring', 'Surface'));
      parts.push(
        `<w:tbl><w:tblPr><w:tblW w:w="10200" w:type="dxa"/><w:jc w:val="center"/></w:tblPr><w:tr>` +
        `<w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${imageRunXml(spBot, 54, 48, 'Spring Bottom')}</w:p>${pXml(`${loc.locationName} Flooding/Ebbing current (Bottom)`, { italic: true, sizePt: 8, align: 'center', spaceAfter: 40 })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${imageRunXml(spMid, 54, 48, 'Spring Mid')}</w:p>${pXml(`${loc.locationName} Flooding/Ebbing current (Mid)`, { italic: true, sizePt: 8, align: 'center', spaceAfter: 40 })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${imageRunXml(spSur, 54, 48, 'Spring Surface')}</w:p>${pXml(`${loc.locationName} Flooding/Ebbing current (Surface)`, { italic: true, sizePt: 8, align: 'center', spaceAfter: 40 })}</w:tc>` +
        `</w:tr></w:tbl>`
      );
      parts.push(pXml(`Spring Tides - Speed & Direction during Flooding & Ebbing tides at ${loc.locationName}`, { italic: true, sizePt: 8.5, align: 'center', spaceAfter: 120 }));

      // 3-panel Neap Rose Plots
      const npBot = registerImage(this.charts.renderFloodEbbRosePlot(loc, 'neap', 'Bottom'));
      const npMid = registerImage(this.charts.renderFloodEbbRosePlot(loc, 'neap', 'Mid'));
      const npSur = registerImage(this.charts.renderFloodEbbRosePlot(loc, 'neap', 'Surface'));
      parts.push(
        `<w:tbl><w:tblPr><w:tblW w:w="10200" w:type="dxa"/><w:jc w:val="center"/></w:tblPr><w:tr>` +
        `<w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${imageRunXml(npBot, 54, 48, 'Neap Bottom')}</w:p>${pXml(`${loc.locationName} Flooding/Ebbing current (Bottom)`, { italic: true, sizePt: 8, align: 'center', spaceAfter: 40 })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${imageRunXml(npMid, 54, 48, 'Neap Mid')}</w:p>${pXml(`${loc.locationName} Flooding/Ebbing current (Mid)`, { italic: true, sizePt: 8, align: 'center', spaceAfter: 40 })}</w:tc>` +
        `<w:tc><w:tcPr><w:tcW w:w="3400" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${imageRunXml(npSur, 54, 48, 'Neap Surface')}</w:p>${pXml(`${loc.locationName} Flooding/Ebbing current (Surface)`, { italic: true, sizePt: 8, align: 'center', spaceAfter: 40 })}</w:tc>` +
        `</w:tr></w:tbl>`
      );
      parts.push(pXml(`Neap Tides - Speed & Direction during Flooding & Ebbing tides at ${loc.locationName}`, { italic: true, sizePt: 8.5, align: 'center', spaceAfter: 120 }));

      parts.push(
        imageParagraphXml(
          this.charts.renderSpringMidTimeSeries(loc),
          170,
          68,
          `Spring Mid Time-Series ${loc.locationName}`,
          `Water Level vs Surface speed & direction during springs – ${loc.locationName} (Mid Cells)`
        )
      );
    }
    }

    // =========================================================================
    // 6. TIDAL STREAM REFERRED TO HIGH WATER
    // =========================================================================
    if (sec.tidalStreamHW) {
    parts.push(pageBreakXml());
    parts.push(pXml('6   Tidal Stream referred to High Water', { bold: true, sizePt: 13, spaceAfter: 80 }));
    parts.push(pXml('The mid-cell tidal streams referred to Highwater during spring & neap tides are as tabulated below:'));

    const fmtDir3 = (deg: number | null | undefined): string => {
      if (deg === null || deg === undefined || !Number.isFinite(deg)) return '—';
      return String(((Math.round(deg) % 360) + 360) % 360).padStart(3, '0');
    };
    const fmtSpd = (spd: number | null | undefined): string =>
      spd === null || spd === undefined || !Number.isFinite(spd) ? '—' : spd.toFixed(2);
    const fmtHr = (h: number): string => (h === 0 ? 'HW' : h > 0 ? `+${h}` : `${h}`);

    for (let cStart = 0; cStart < data.locations.length; cStart += 3) {
      const chunk = data.locations.slice(cStart, cStart + 3);
      const hwRows: Array<Array<{ text: string; bgHex?: string; textHex?: string; bold?: boolean; italic?: boolean; sizePt?: number; colSpan?: number }>> = [];
      hwRows.push([
        { text: '', colSpan: 2 },
        ...chunk.map((loc) => ({
          text: `${loc.locationName}\n${loc.latitude || 'N/A'}\n${loc.longitude || 'N/A'}`,
          colSpan: 2,
          bold: true,
          sizePt: 8.5,
        })),
      ]);
      hwRows.push([
        { text: 'Tide', bgHex: '1D619E', textHex: 'FFFFFF', bold: true, sizePt: 8.5 },
        { text: 'Hours', bgHex: '1D619E', textHex: 'FFFFFF', bold: true, sizePt: 8.5 },
        ...chunk.flatMap(() => [
          { text: 'Dir. (Deg)', bgHex: '1D619E', textHex: 'FFFFFF', bold: true, italic: true, sizePt: 8.5 },
          { text: 'Spd. (knots)', bgHex: '1D619E', textHex: 'FFFFFF', bold: true, italic: true, sizePt: 8.5 },
        ]),
      ]);

      for (const phase of ['Spring', 'Neap'] as const) {
        for (let hIdx = 0; hIdx < 13; hIdx++) {
          const hOffset = hIdx - 6;
          const isHW = hOffset === 0;
          const bg = isHW ? '1D619E' : hIdx % 2 === 1 ? 'F1F5F9' : 'FFFFFF';
          const fg = isHW ? 'FFFFFF' : '000000';
          hwRows.push([
            { text: hIdx === 6 ? phase : '', bold: true, sizePt: 8.5, bgHex: 'FFFFFF', textHex: '000000' },
            { text: fmtHr(hOffset), bold: isHW, sizePt: 8.5, bgHex: bg, textHex: fg },
            ...chunk.flatMap((loc) => {
              const r = loc.tidalStreamHW.find((x) => x.hourOffset === hOffset);
              const dir = phase === 'Spring' ? r?.springDirDeg : r?.neapDirDeg;
              const spd = phase === 'Spring' ? r?.springSpeedKnots : r?.neapSpeedKnots;
              return [
                { text: fmtDir3(dir), bold: isHW, sizePt: 8.5, bgHex: bg, textHex: fg },
                { text: fmtSpd(spd), bold: isHW, sizePt: 8.5, bgHex: bg, textHex: fg },
              ];
            }),
          ]);
        }
      }
      parts.push(tableXml(hwRows));
      parts.push(pXml('Tidal stream during spring & neap tide.', { italic: true, sizePt: 8.5, align: 'center', spaceBefore: 60, spaceAfter: 140 }));
    }
    }

    // =========================================================================
    // 7. DELIVERABLES
    // =========================================================================
    if (sec.deliverables) {
    parts.push(pageBreakXml());
    parts.push(pXml('7   Deliverables:', { bold: true, sizePt: 13, spaceAfter: 80 }));
    parts.push(pXml('The details of current speed & direction measured at the surface, mid and above seabed at the deployed locations:'));
    parts.push(
      tableXml([
        [
          { text: '#', bold: true, sizePt: 10.5 },
          { text: 'Description', bold: true, sizePt: 10.5 },
        ],
        [
          { text: '01', sizePt: 10.5 },
          { text: 'Raw Data', sizePt: 10.5, align: 'left' },
        ],
        [
          { text: '02', sizePt: 10.5 },
          { text: 'Current meter Report', sizePt: 10.5, align: 'left' },
        ],
      ], 6800)
    );
    }

    // =========================================================================
    // 8. ANNEXURE - 1
    // =========================================================================
    if (sec.annexure1) {
    parts.push(pageBreakXml());
    parts.push(pXml('8   Annexure -1', { bold: true, sizePt: 13, spaceAfter: 80 }));
    parts.push(pXml('TABLE SHOWING DISTRIBUTION PATTERN FOR OBSERVED SPEED & DIRECTION', { bold: true, underline: true, sizePt: 10.5, align: 'center', spaceAfter: 80 }));
    parts.push(pXml('Speed & Direction distribution table', { bold: true, underline: true, sizePt: 11, spaceAfter: 80 }));
    parts.push(
      pXml(
        `The distribution pattern for observed speed (Knots) and direction (Deg) at deployed locations are analyzed for the entire duration of deployment (${samplingMin}-minute intervals) and the distribution tables & plots for each location are as tabulated below: -`
      )
    );

    const appendAnnexure = (dist: JointDistributionTable) => {
      parts.push(pXml(`${dist.locationName} — ${dist.layerName} Cell (Bin ${dist.binNumber})`, { bold: true, sizePt: 10.5, spaceBefore: 100, spaceAfter: 60 }));
      const maxPct = Math.max(0.5, ...dist.rows.flatMap((r) => r.binsPct));
      parts.push(
        tableXml([
          [
            { text: 'Direction (°)', bgHex: 'E0F2FE', bold: true, sizePt: 8 },
            { text: '0.0 - 0.2', bgHex: 'E0F2FE', bold: true, sizePt: 8 },
            { text: '0.2 - 0.4', bgHex: 'E0F2FE', bold: true, sizePt: 8 },
            { text: '0.4 - 0.6', bgHex: 'E0F2FE', bold: true, sizePt: 8 },
            { text: '0.6 - 0.8', bgHex: 'E0F2FE', bold: true, sizePt: 8 },
            { text: '> 0.8', bgHex: 'E0F2FE', bold: true, sizePt: 8 },
            { text: 'Percent (%)', bgHex: 'E0F2FE', bold: true, sizePt: 8 },
          ],
          ...dist.rows.map((r) => [
            { text: r.dirLabel, sizePt: 7.5 },
            ...r.binsPct.map((v) => ({
              text: v.toFixed(2),
              sizePt: 7.5,
              bgHex: v > 0 ? this.heatmapHexColor(v, maxPct) : 'FFFFFF',
            })),
            { text: r.rowTotalPct.toFixed(2), bold: true, sizePt: 7.5 },
          ]),
          [
            { text: 'Percent (%)', bgHex: 'F1F5F9', bold: true, sizePt: 7.5 },
            ...dist.colTotalsPct.map((c) => ({ text: c.toFixed(2), bgHex: 'F1F5F9', bold: true, sizePt: 7.5 })),
            { text: dist.grandTotalPct.toFixed(2), bgHex: 'F1F5F9', bold: true, sizePt: 7.5 },
          ],
        ])
      );
      parts.push(
        imageParagraphXml(
          this.charts.renderRosePlotFromDistribution(dist, `${dist.locationName} — ${dist.layerName} Distribution`),
          76,
          62,
          `${dist.locationName} ${dist.layerName} Distribution`
        )
      );
    };

    for (const loc of data.locations) {
      onProgress?.(`Building Word Annexure-1 for ${loc.locationName}...`);
      appendAnnexure(loc.fullDistributions.bottom);
      appendAnnexure(loc.fullDistributions.mid);
      appendAnnexure(loc.fullDistributions.surface);
    }
    }

    // =========================================================================
    // ASSEMBLE OOXML ZIP PACKAGE
    // =========================================================================
    const enc = new TextEncoder();
    const documentXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
      `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
      `<w:body>${parts.join('')}` +
      `<w:sectPr>` +
      `<w:headerReference w:type="default" r:id="rId2"/>` +
      `<w:footerReference w:type="default" r:id="rId3"/>` +
      `<w:pgSz w:w="11906" w:h="16838"/>` +
      `<w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="850" w:header="567" w:footer="567" w:gutter="0"/>` +
      `<w:titlePg/>` +
      `</w:sectPr></w:body></w:document>`;

    const headerXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
      `<w:tbl><w:tblPr><w:tblW w:w="10200" w:type="dxa"/>` +
      `<w:tblBorders><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders></w:tblPr>` +
      `<w:tr>` +
      `<w:tc><w:tcPr><w:tcW w:w="6200" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:before="0" w:after="40"/></w:pPr>` +
      `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="475569"/><w:sz w:val="16"/></w:rPr>` +
      `<w:t xml:space="preserve">${this.esc(data.config.reportTitle || 'Current Meter Observation Report')} — ${this.esc(data.config.projectName || '')}</w:t></w:r></w:p></w:tc>` +
      `<w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="right"/><w:spacing w:before="0" w:after="40"/></w:pPr>` +
      `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:color w:val="475569"/><w:sz w:val="16"/></w:rPr>` +
      `<w:t xml:space="preserve">Export Date: ${this.esc(data.generatedDateStr)} | ${this.esc(data.overallStartStr)} – ${this.esc(data.overallEndStr)}</w:t></w:r></w:p></w:tc>` +
      `</w:tr></w:tbl></w:hdr>`;

    const footerXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
      `<w:p><w:pPr><w:jc w:val="right"/></w:pPr>` +
      `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">Export Date: ${this.esc(data.generatedDateStr)}   |   Page </w:t></w:r>` +
      `<w:r><w:fldSimple w:instr="PAGE"/></w:r>` +
      `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve"> of </w:t></w:r>` +
      `<w:r><w:fldSimple w:instr="NUMPAGES"/></w:r></w:p></w:ftr>`;

    const stylesXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
      `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`;

    const contentTypesXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Default Extension="png" ContentType="image/png"/>` +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
      `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
      `<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>` +
      `<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>` +
      `</Types>`;

    const rootRelsXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
      `</Relationships>`;

    const docRelsXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>` +
      `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>` +
      mediaFiles
        .map(
          (m) =>
            `<Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.fileName}"/>`
        )
        .join('') +
      `</Relationships>`;

    const entries: ZipEntry[] = [
      { name: '[Content_Types].xml', data: enc.encode(contentTypesXml) },
      { name: '_rels/.rels', data: enc.encode(rootRelsXml) },
      { name: 'word/document.xml', data: enc.encode(documentXml) },
      { name: 'word/styles.xml', data: enc.encode(stylesXml) },
      { name: 'word/header1.xml', data: enc.encode(headerXml) },
      { name: 'word/footer1.xml', data: enc.encode(footerXml) },
      { name: 'word/_rels/document.xml.rels', data: enc.encode(docRelsXml) },
      ...mediaFiles.map((m) => ({ name: `word/media/${m.fileName}`, data: m.bytes })),
    ];

    const blob = this.buildZip(entries);
    const outFileName = `Overall_ADCP_Observation_Report_${data.generatedDateStr}.docx`;
    saveAs(blob, outFileName);
    return outFileName;
  }
}
