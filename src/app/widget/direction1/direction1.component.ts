import { Component, AfterViewInit, OnChanges, OnDestroy, SimpleChanges, ElementRef, Input } from '@angular/core';
import * as am5 from '@amcharts/amcharts5';
import * as am5xy from '@amcharts/amcharts5/xy';
import * as am5radar from '@amcharts/amcharts5/radar';
import am5themes_Animated from '@amcharts/amcharts5/themes/Animated';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-direction1',
  imports: [CommonModule],
  standalone: true,
  templateUrl: './direction1.component.html',
  styleUrl: './direction1.component.css'
})
export class Direction1Component implements AfterViewInit, OnChanges, OnDestroy {
  private root!: am5.Root;
  private axisDataItemN: any;
  @Input() direction!: string;
  @Input() ID!: string;

  constructor(private elRef: ElementRef) { }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['direction'] && !changes['direction'].firstChange && this.axisDataItemN) {
      const targetVal = parseFloat(this.direction);
      if (!isNaN(targetVal)) {
        this.axisDataItemN.animate({
          key: 'value',
          to: targetVal,
          duration: 450,
          easing: am5.ease.out(am5.ease.cubic)
        });
      }
    }
  }

  ngOnDestroy(): void {
    if (this.root && !this.root.isDisposed()) {
      this.root.dispose();
    }
  }

  ngAfterViewInit(): void {
    const chartDiv = this.elRef.nativeElement.querySelector(`#${this.ID}`);

    // Dispose of any existing chart to avoid duplicates
    if (this.root) {
      this.root.dispose();
    }  // Initialize new chart instance
    this.root = am5.Root.new(chartDiv);
    this.root.setThemes([am5themes_Animated.new(this.root)]);

    // Remove amCharts watermark (logo)
    this.root._logo?.dispose();

    let chart = this.root.container.children.push(
      am5radar.RadarChart.new(this.root, { panX: false, panY: false, startAngle: -90, endAngle: 270 })
    );

    // Debugging: Check elements
    // chart.children.each((child) => console.log(child));

    let axisRenderer = am5radar.AxisRendererCircular.new(this.root, {
      strokeOpacity: 1,
      strokeWidth: 5,
      minGridDistance: 10
    });

    axisRenderer.ticks.template.setAll({ forceHidden: true, visible: false });
    axisRenderer.grid.template.setAll({ forceHidden: true, visible: true });
    axisRenderer.labels.template.setAll({ forceHidden: true, visible: true });

    let xAxis = chart.xAxes.push(
      am5xy.ValueAxis.new(this.root, { min: 0, max: 360, strictMinMax: true, renderer: axisRenderer })
    );

    let createClockHand = (value: number, rotation: number, color?: number) => {
      let axisDataItem = xAxis.makeDataItem({ value });
      let clockHand = am5radar.ClockHand.new(this.root, { pinRadius: 0, radius: am5.percent(90), bottomWidth: 10 });

      if (color) clockHand.hand.set('fill', am5.color(color));

      // clockHand.adapters.add('rotation', () => rotation);
      axisDataItem.set('bullet', am5xy.AxisBullet.new(this.root, { sprite: clockHand }));
      xAxis.createAxisRange(axisDataItem);
      return axisDataItem;
    };

    this.axisDataItemN = createClockHand(0, -90, 0xff0000);
    const cssColor = getComputedStyle(document.documentElement).getPropertyValue('--font-color').trim() || '#334155';
    axisRenderer.setAll({
      stroke: am5.color(cssColor),
      strokeOpacity: 1,
      strokeWidth: 2,
      minGridDistance: 5,
    });

    let createLabel = (text: string, value: number, tickOpacity: number) => {
      let axisDataItem = xAxis.makeDataItem({ value });
      xAxis.createAxisRange(axisDataItem);
      let label = axisDataItem.get('label');
      if (label) {
        label.setAll({ text, fill: am5.color(cssColor), forceHidden: false, inside: true, fontSize: 8 });
      }

      let axis = axisDataItem.get('tick');
      if (axis) {
        axis.setAll({
          forceHidden: false,
          fill: am5.color(cssColor),
          strokeOpacity: tickOpacity,
          length: 12 * tickOpacity,
          visible: true,
          inside: true
        });
      }
    };

    // Add Direction Labels (N, NE, E, etc.)
    ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].forEach((dir, i) => createLabel(dir, i * 45, 1));
    for (let i = 0; i < 360; i += 5) createLabel('', i, 0.5);

    this.axisDataItemN.animate({
      key: 'value',
      to: parseFloat(this.direction) || 0,
      duration: 600,
      easing: am5.ease.out(am5.ease.cubic)
    });
    // const direction = parseFloat(this.direction)
    // axisDataItemS.animate({
    //   key: 'value',
    //   to: (parseFloat(this.direction) + 180) % 360, // Opposite direction
    //   duration: 1000,
    //   easing: am5.ease.out(am5.ease.cubic)
    // });

    // }, 2000);
  }


}