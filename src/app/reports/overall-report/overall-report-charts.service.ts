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
      if (idx === 0) {
        const sp = loc.samples.find((s) => s.timeMs >= loc.springStartMs) || loc.samples[0];
        const np = loc.samples.find((s) => s.timeMs >= loc.neapStartMs) || loc.samples[0];
        extra.markPoint = {
          symbolSize: 42,
          data: [
            { name: 'Spring Tide', coord: [sp.isoDate, loc.maxWaterLevel], value: `Spring\n${loc.springPeakDate}`, itemStyle: { color: '#dc2626' } },
            { name: 'Neap Tide', coord: [np.isoDate, np.waterLevelM], value: `Neap\n${loc.neapMinDate}`, itemStyle: { color: '#0ea5e9' } },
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

  renderSpringMidTimeSeries(loc: LocationProcessedData): string {
    const win = loc.samples.filter((s) => s.timeMs >= loc.springStartMs && s.timeMs <= loc.springEndMs);
    const pts = win.length > 0 ? win : loc.samples.slice(0, 144);

    return this.renderOffscreen(840, 320, {
      title: {
        text: `${loc.locationName} — Spring Tide Water Level vs Mid-Cell Speed & Direction (${loc.springPeakDate})`,
        left: 'center',
        top: 6,
        textStyle: { fontSize: 12.5 },
      },
      legend: { top: 28, data: ['Water Level', 'Mid Speed (kts)', 'Mid Direction (°)'] },
      grid: { top: 64, left: 56, right: 64, bottom: 42 },
      xAxis: { type: 'time', axisLabel: { fontSize: 10 } },
      yAxis: [
        { type: 'value', name: 'WL / Speed (kts)', scale: true },
        { type: 'value', name: 'Direction (°)', min: 0, max: 360 },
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
          yAxisIndex: 0,
          data: pts.map((s) => [s.isoDate, s.midSpeedKnots]),
          showSymbol: false,
          lineStyle: { width: 2, color: '#16a34a' },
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
}
