import { Injectable } from '@angular/core';
import * as echarts from 'echarts';
import {
  JointDistributionTable,
  LocationProcessedData,
  OverallReportData,
} from './overall-report.model';

@Injectable({
  providedIn: 'root',
})
export class OverallReportChartsService {
  private renderOffscreen(width: number, height: number, option: echarts.EChartsOption): string {
    const div = document.createElement('div');
    div.style.position = 'fixed';
    div.style.left = '-99999px';
    div.style.top = '-99999px';
    div.style.width = `${width}px`;
    div.style.height = `${height}px`;
    document.body.appendChild(div);

    const chart = echarts.init(div, undefined, { renderer: 'canvas' });
    chart.setOption({ animation: false, backgroundColor: '#ffffff', ...option });
    const dataUrl = chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#ffffff' });
    chart.dispose();
    document.body.removeChild(div);
    return dataUrl;
  }

  renderDeploymentMap(locations: LocationProcessedData[]): string | null {
    const pts = locations
      .map((l) => ({
        name: l.locationName,
        lat: parseFloat(l.latitude),
        lon: parseFloat(l.longitude),
      }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));

    if (pts.length === 0) return null;

    return this.renderOffscreen(720, 320, {
      title: { text: 'Deployment Locations (WGS84)', left: 'center', top: 6, textStyle: { fontSize: 13 } },
      grid: { top: 45, left: 68, right: 32, bottom: 45 },
      xAxis: { type: 'value', name: 'Longitude (°E)', scale: true, nameLocation: 'middle', nameGap: 26 },
      yAxis: { type: 'value', name: 'Latitude (°N)', scale: true, nameLocation: 'middle', nameGap: 48 },
      series: [
        {
          type: 'scatter',
          symbolSize: 14,
          data: pts.map((p) => ({ name: p.name, value: [p.lon, p.lat] })),
          itemStyle: { color: '#dc2626' },
          label: { show: true, position: 'top', formatter: '{b}', fontSize: 11, fontWeight: 'bold' },
        },
      ],
    });
  }

  renderWaterLevelOverview(data: OverallReportData): string {
    const colors = ['#0284c7', '#16a34a', '#ea580c', '#7c3aed', '#db2777'];
    const refLoc = data.locations[0];

    const series: any[] = data.locations.map((loc, idx) => {
      const stride = Math.max(1, Math.floor(loc.samples.length / 800));
      const pts = loc.samples
        .filter((_, i) => i % stride === 0)
        .map((s) => [s.isoDate, s.waterLevelM]);
      const extra: any = {};
      if (idx === 0 && loc.samples.length > 0) {
        const oneDayMs = 24 * 3600 * 1000;
        const spFromMs = Math.max(loc.startMs, loc.springStartMs - oneDayMs);
        const spToMs = Math.min(loc.endMs, loc.springEndMs + oneDayMs);
        const npFromMs = Math.max(loc.startMs, loc.neapStartMs - oneDayMs);
        const npToMs = Math.min(loc.endMs, loc.neapEndMs + oneDayMs);

        const spStartSample = loc.samples.find((s) => s.timeMs >= spFromMs) || loc.samples[0];
        const spEndSample = [...loc.samples].reverse().find((s) => s.timeMs <= spToMs) || loc.samples[loc.samples.length - 1];
        const npStartSample = loc.samples.find((s) => s.timeMs >= npFromMs) || loc.samples[0];
        const npEndSample = [...loc.samples].reverse().find((s) => s.timeMs <= npToMs) || loc.samples[loc.samples.length - 1];

        extra.markArea = {
          silent: true,
          label: {
            show: true,
            position: 'insideTop',
            fontSize: 10,
            fontWeight: 'bold',
            color: '#0f172a',
            backgroundColor: 'rgba(255, 255, 255, 0.85)',
            padding: [3, 6],
            borderRadius: 4,
          },
          data: [
            [
              {
                name: `Spring Tide\n(${loc.springPeakDate} ±1d)`,
                xAxis: spStartSample.isoDate,
                itemStyle: {
                  color: 'rgba(249, 115, 22, 0.22)',
                  borderColor: 'rgba(234, 88, 12, 0.55)',
                  borderWidth: 1,
                },
              },
              { xAxis: spEndSample.isoDate },
            ],
            [
              {
                name: `Neap Tide\n(${loc.neapMinDate} ±1d)`,
                xAxis: npStartSample.isoDate,
                itemStyle: {
                  color: 'rgba(14, 165, 233, 0.20)',
                  borderColor: 'rgba(2, 132, 199, 0.55)',
                  borderWidth: 1,
                },
              },
              { xAxis: npEndSample.isoDate },
            ],
          ],
        };
      }
      return {
        name: loc.locationName,
        type: 'line',
        data: pts,
        showSymbol: false,
        lineStyle: { width: 1.5, color: colors[idx % colors.length] },
        itemStyle: { color: colors[idx % colors.length] },
        ...extra,
      };
    });

    return this.renderOffscreen(860, 340, {
      title: {
        text: `Water Level Observation (${data.overallStartStr} to ${data.overallEndStr})`,
        left: 'center',
        top: 6,
        textStyle: { fontSize: 13 },
      },
      legend: { top: 30, data: data.locations.map((l) => l.locationName) },
      grid: { top: 64, left: 60, right: 24, bottom: 48 },
      xAxis: { type: 'time', axisLabel: { fontSize: 10 } },
      yAxis: { type: 'value', name: 'Water Level (m / dbar)', nameLocation: 'middle', nameGap: 42, scale: !!refLoc },
      series,
    });
  }

  renderCombinedWaterLevelAndSurfaceSpeed(data: OverallReportData): string {
    const colors = ['#16a34a', '#ea580c', '#7c3aed', '#0d9488'];
    const primary = data.locations[0];
    const pStride = Math.max(1, Math.floor(primary.samples.length / 700));

    const series: any[] = [
      {
        name: `${primary.locationName} Water Level`,
        type: 'line',
        yAxisIndex: 0,
        data: primary.samples.filter((_, i) => i % pStride === 0).map((s) => [s.isoDate, s.waterLevelM]),
        showSymbol: false,
        lineStyle: { width: 1.4, color: '#0284c7', opacity: 0.7 },
      },
      ...data.locations.map((loc, idx) => {
        const stride = Math.max(1, Math.floor(loc.samples.length / 700));
        return {
          name: `${loc.locationName} Surface Speed (kts)`,
          type: 'line',
          yAxisIndex: 1,
          data: loc.samples
            .filter((_, i) => i % stride === 0)
            .map((s) => [s.isoDate, s.surfaceSpeedKnots]),
          showSymbol: false,
          lineStyle: { width: 1.4, color: colors[idx % colors.length] },
        };
      }),
    ];

    return this.renderOffscreen(860, 340, {
      title: { text: 'Combined Water Level & Surface Current Speed', left: 'center', top: 6, textStyle: { fontSize: 13 } },
      legend: { top: 30, type: 'scroll' },
      grid: { top: 66, left: 60, right: 60, bottom: 44 },
      xAxis: { type: 'time', axisLabel: { fontSize: 10 } },
      yAxis: [
        { type: 'value', name: 'Water Level', scale: true },
        { type: 'value', name: 'Speed (Knots)' },
      ],
      series,
    });
  }

  renderRosePlotFromDistribution(dist: JointDistributionTable, title: string): string {
    const speedLabels = ['0.0-0.2', '0.2-0.4', '0.4-0.6', '0.6-0.8', '>0.8'];
    const speedColors = ['#1d4ed8', '#0ea5e9', '#10b981', '#f59e0b', '#dc2626'];
    const angles = Array.from({ length: 24 }, (_, i) => `${i * 15}°`);

    return this.renderOffscreen(360, 320, {
      title: { text: title, left: 'center', top: 4, textStyle: { fontSize: 11.5 } },
      legend: { bottom: 2, itemWidth: 10, itemHeight: 8, textStyle: { fontSize: 9 }, data: speedLabels },
      polar: { center: ['50%', '50%'], radius: '62%' },
      angleAxis: { type: 'category', data: angles, startAngle: 90, clockwise: true, axisLabel: { fontSize: 8 } },
      radiusAxis: { axisLabel: { fontSize: 8, formatter: '{value}%' } },
      series: speedLabels.map((lbl, sIdx) => ({
        name: lbl,
        type: 'bar',
        coordinateSystem: 'polar',
        stack: 'rose',
        itemStyle: { color: speedColors[sIdx] },
        data: dist.rows.map((r) => r.binsPct[sIdx] ?? 0),
      })),
    });
  }

  /**
   * Renders the Section 5 Spring/Neap Flooding & Ebbing Rose Plot matching the sample report
   * (bordered box, Speed v/s Direction title, top-left Ebbing/Flooding legend,
   * 0/45/90/135/180/225/270/315 angle labels, radial speed in knots,
   * Cyan/Blue Ebbing bars and Red/Orange Flooding bars).
   */
  renderFloodEbbRosePlot(
    loc: LocationProcessedData,
    phase: 'spring' | 'neap',
    layer: 'Bottom' | 'Mid' | 'Surface'
  ): string {
    const startMs = phase === 'spring' ? loc.springStartMs : loc.neapStartMs;
    const endMs = phase === 'spring' ? loc.springEndMs : loc.neapEndMs;
    const dateStr = phase === 'spring' ? loc.springPeakDate : loc.neapMinDate;
    const phaseTitle = phase === 'spring' ? `Springs (${dateStr})` : `Neaps (${dateStr})`;

    const winSamples = loc.samples.filter((s) => s.timeMs >= startMs && s.timeMs <= endMs);
    const pts = winSamples.length > 0 ? winSamples : loc.samples;

    const sectorCount = 24; // 15° increments -> exact 0, 45, 90, 135, 180, 225, 270, 315 ticks
    const floodMaxByDir = new Array(sectorCount).fill(0);
    const ebbMaxByDir = new Array(sectorCount).fill(0);

    for (let i = 0; i < pts.length; i++) {
      const s = pts[i];
      const spd =
        layer === 'Bottom'
          ? s.bottomSpeedKnots
          : layer === 'Mid'
            ? s.midSpeedKnots
            : s.surfaceSpeedKnots;
      const dir =
        layer === 'Bottom'
          ? s.bottomDirDeg
          : layer === 'Mid'
            ? s.midDirDeg
            : s.surfaceDirDeg;
      if (spd === null || dir === null || !Number.isFinite(spd) || !Number.isFinite(dir)) {
        continue;
      }

      const prevWl = i > 0 ? pts[i - 1].waterLevelM : s.waterLevelM;
      const nextWl = i < pts.length - 1 ? pts[i + 1].waterLevelM : s.waterLevelM;
      const isFlood = nextWl - prevWl >= 0;

      const idx = Math.min(sectorCount - 1, Math.max(0, Math.floor((((dir % 360) + 360) % 360) / 15)));
      if (isFlood) {
        if (spd > floodMaxByDir[idx]) floodMaxByDir[idx] = Number(spd.toFixed(3));
      } else {
        if (spd > ebbMaxByDir[idx]) ebbMaxByDir[idx] = Number(spd.toFixed(3));
      }
    }

    const angles = Array.from({ length: sectorCount }, (_, i) => String(i * 15));
    const ebbLegend = `Ebbing- ${loc.locationName}( ${layer})`;
    const floodLegend = `Flooding- ${loc.locationName}( ${layer})`;

    return this.renderOffscreen(440, 420, {
      title: {
        text: 'Speed v/s Direction',
        subtext: phaseTitle,
        left: 'center',
        top: 6,
        itemGap: 2,
        textStyle: { fontSize: 12, fontWeight: 'bold', color: '#000000' },
        subtextStyle: { fontSize: 11, fontWeight: 'bold', color: '#000000' },
      },
      legend: {
        show: true,
        orient: 'vertical',
        left: 8,
        top: 22,
        padding: [4, 6],
        backgroundColor: 'rgba(255,255,255,0.95)',
        borderColor: '#94a3b8',
        borderWidth: 1,
        itemWidth: 14,
        itemHeight: 8,
        itemGap: 4,
        textStyle: { fontSize: 8.5, color: '#000000' },
        data: [ebbLegend, floodLegend],
      },
      graphic: [
        {
          type: 'rect',
          left: 2,
          top: 2,
          shape: { width: 436, height: 416 },
          style: { fill: 'none', stroke: '#0f172a', lineWidth: 2 },
          silent: true,
        },
        {
          type: 'text',
          left: 48,
          top: 8,
          style: { text: 'Legend', font: 'bold 9px Arial, sans-serif', fill: '#000000' },
          silent: true,
        },
      ],
      polar: { center: ['52%', '56%'], radius: '66%' },
      angleAxis: {
        type: 'category',
        data: angles,
        startAngle: 97.5,
        clockwise: true,
        splitLine: { show: true, lineStyle: { color: '#94a3b8', width: 0.7 } },
        axisLine: { show: true, lineStyle: { color: '#334155', width: 1 } },
        axisTick: { show: false },
        axisLabel: {
          fontSize: 9.5,
          color: '#000000',
          margin: 6,
          interval: 0,
          formatter: (val: string) => {
            const deg = Number(val);
            return deg % 45 === 0 ? String(deg) : '';
          },
        },
      },
      radiusAxis: {
        min: 0,
        splitNumber: 6,
        splitLine: { show: true, lineStyle: { color: '#cbd5e1', width: 0.7 } },
        axisLine: { show: true, lineStyle: { color: '#64748b', width: 0.8 } },
        axisLabel: {
          fontSize: 8,
          color: '#000000',
          formatter: (v: number) => Number(v.toFixed(2)).toString(),
        },
      },
      series: [
        {
          name: ebbLegend,
          type: 'bar',
          coordinateSystem: 'polar',
          barWidth: '72%',
          barGap: '-100%',
          itemStyle: {
            color: new echarts.graphic.RadialGradient(0.52, 0.56, 0.45, [
              { offset: 0, color: '#67e8f9' },
              { offset: 0.55, color: '#06b6d4' },
              { offset: 1, color: '#0369a1' },
            ]),
          },
          data: ebbMaxByDir,
        },
        {
          name: floodLegend,
          type: 'bar',
          coordinateSystem: 'polar',
          barWidth: '72%',
          itemStyle: {
            color: new echarts.graphic.RadialGradient(0.52, 0.56, 0.45, [
              { offset: 0, color: '#fde047' },
              { offset: 0.55, color: '#f97316' },
              { offset: 1, color: '#dc2626' },
            ]),
          },
          data: floodMaxByDir,
        },
      ],
    });
  }

  renderSpringMidTimeSeries(loc: LocationProcessedData): string {
    const oneDayMs = 24 * 3600 * 1000;
    const win = loc.samples.filter(
      (s) => s.timeMs >= loc.springStartMs - oneDayMs && s.timeMs <= loc.springEndMs + oneDayMs
    );
    const pts = win.length > 0 ? win : loc.samples.slice(0, 288);

    return this.renderOffscreen(840, 320, {
      title: {
        text: `${loc.locationName} — Spring Tide Water Level vs Mid-Cell Speed & Direction (${loc.springPeakDate})`,
        left: 'center',
        top: 6,
        textStyle: { fontSize: 12.5 },
      },
      legend: { top: 28, data: ['Water Level', 'Mid Speed (kts)', 'Mid Direction (°)'] },
      grid: { top: 64, left: 56, right: 108, bottom: 42 },
      xAxis: { type: 'time', axisLabel: { fontSize: 10 } },
      yAxis: [
        {
          type: 'value',
          name: 'Water Level (m)',
          position: 'left',
          scale: true,
          axisLine: { show: true, lineStyle: { color: '#0284c7' } },
          axisLabel: { fontSize: 10 },
        },
        {
          type: 'value',
          name: 'Direction (°)',
          position: 'right',
          min: 0,
          max: 360,
          interval: 60,
          axisLine: { show: true, lineStyle: { color: '#f97316' } },
          axisLabel: { fontSize: 10 },
        },
        {
          type: 'value',
          name: 'Speed (kts)',
          position: 'right',
          offset: 48,
          min: 0,
          scale: true,
          axisLine: { show: true, lineStyle: { color: '#16a34a' } },
          axisLabel: { fontSize: 10 },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: 'Water Level',
          type: 'line',
          yAxisIndex: 0,
          data: pts.map((s) => [s.isoDate, s.waterLevelM]),
          showSymbol: false,
          lineStyle: { width: 1.8, color: '#0284c7' },
        },
        {
          name: 'Mid Speed (kts)',
          type: 'line',
          yAxisIndex: 2,
          data: pts.map((s) => [s.isoDate, s.midSpeedKnots]),
          showSymbol: false,
          lineStyle: { width: 2, color: '#16a34a' },
          areaStyle: { opacity: 0.16, color: '#16a34a' },
        },
        {
          name: 'Mid Direction (°)',
          type: 'scatter',
          yAxisIndex: 1,
          symbolSize: 4,
          data: pts.map((s) => [s.isoDate, s.midDirDeg]),
          itemStyle: { color: '#f97316' },
        },
      ],
    });
  }

  /**
   * Renders a vertical water-column Sensor + Measurement Cells/Bins diagram
   * (matching the sample report's "Cells distribution" illustration).
   */
  renderSensorBinDiagram(loc: LocationProcessedData): string {
    const w = 440;
    const h = 520;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // White background & crisp outer border
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, w - 20, h - 20);

    // Top-left water column depth / bin range label
    const totalDepthM =
      loc.binSizeM != null && loc.blankSpaceM != null
        ? `${(loc.blankSpaceM + loc.totalBins * loc.binSizeM).toFixed(1)} m`
        : `${loc.totalBins} Cells`;
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(totalDepthM, 24, 38);

    // Vertical scale bar on left of cells
    const barX = 112;
    const topY = 26;
    const bottomBarY = 430;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(barX, topY, 6, bottomBarY - topY);

    // Determine cell labels to display from top (Surface) to bottom (Cell 1)
    const total = Math.max(1, loc.totalBins);
    type Slot = { kind: 'cell'; bin: number; tag?: string } | { kind: 'dots' };
    const slots: Slot[] = [];
    if (total <= 6) {
      for (let b = total; b >= 1; b--) {
        const tag =
          b === loc.surfaceBin
            ? 'Surface'
            : b === loc.midBin
              ? 'Mid'
              : b === loc.bottomBin
                ? 'Bottom'
                : undefined;
        slots.push({ kind: 'cell', bin: b, tag });
      }
    } else {
      slots.push({ kind: 'cell', bin: total, tag: 'Surface' });
      slots.push({ kind: 'cell', bin: total - 1 });
      if (loc.midBin < total - 1 && loc.midBin > 2) {
        slots.push({ kind: 'dots' });
        slots.push({ kind: 'cell', bin: loc.midBin, tag: 'Mid' });
        slots.push({ kind: 'dots' });
      } else {
        slots.push({ kind: 'dots' });
      }
      slots.push({ kind: 'cell', bin: 2 });
      slots.push({ kind: 'cell', bin: 1, tag: 'Bottom' });
    }

    // Draw cells stacked vertically above the sensor
    const cellX = 152;
    const cellW = 76;
    const cellAreaTop = 26;
    const cellAreaBottom = 415;
    const totalSlots = slots.length;
    const slotStep = (cellAreaBottom - cellAreaTop) / totalSlots;
    const cellH = Math.min(48, slotStep - 10);

    slots.forEach((slot, idx) => {
      const sy = cellAreaTop + idx * slotStep;
      if (slot.kind === 'dots') {
        const cx = cellX + cellW / 2;
        ctx.fillStyle = '#0f172a';
        for (let d = -1; d <= 1; d++) {
          ctx.fillRect(cx - 5, sy + slotStep / 2 + d * 12 - 4, 10, 8);
        }
        return;
      }

      // Highlight Surface / Mid / Bottom cells subtly
      if (slot.tag === 'Surface') {
        ctx.fillStyle = '#e0f2fe';
      } else if (slot.tag === 'Mid') {
        ctx.fillStyle = '#dcfce7';
      } else if (slot.tag === 'Bottom') {
        ctx.fillStyle = '#fef9c3';
      } else {
        ctx.fillStyle = '#f8fafc';
      }
      ctx.fillRect(cellX, sy, cellW, cellH);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(cellX, sy, cellW, cellH);

      // Cell label on the right
      ctx.fillStyle = '#0f172a';
      ctx.font = slot.tag ? 'bold 15px Arial, sans-serif' : '15px Arial, sans-serif';
      ctx.textAlign = 'left';
      const label = slot.tag ? `Cell ${slot.bin} (${slot.tag})` : `Cell ${slot.bin}`;
      ctx.fillText(label, cellX + cellW + 16, sy + cellH / 2 + 5);
    });

    // Draw ADCP / Argonaut cylindrical sensor unit at bottom
    const sx = cellX + cellW / 2;
    const sy = 456;

    // Yellow sensor head cap
    ctx.fillStyle = '#eab308';
    ctx.beginPath();
    ctx.ellipse(sx, sy - 16, 30, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#854d0e';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 3 Acoustic transducer domes on top
    for (const dx of [-14, 0, 14]) {
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.ellipse(sx + dx, sy - 18 + (dx === 0 ? 3 : -1), 7, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Black cylindrical body
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(sx - 28, sy - 14, 56, 38);
    ctx.beginPath();
    ctx.ellipse(sx, sy + 24, 28, 8, 0, 0, Math.PI);
    ctx.fill();

    // White instrument band
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(sx - 28, sy + 2, 56, 10);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 8px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ADCP', sx, sy + 10);

    return canvas.toDataURL('image/png');
  }
}
