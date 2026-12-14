import { isDevMode } from '@angular/core';

export class GlobalConfig {
  baseUrl: string = isDevMode()
    ? 'http://localhost:3500/api/'
    : 'https://neo.trideltechnologiesindia.com/api/';

  convertValue(value: number | string, fromUnit: string, toUnit: string): any {
    if (fromUnit === toUnit) return value;

    const maxVolt = 32; // for battery conversion
    const dbarToMeters = (p: number) => (Number(p) * 10000) / (1025.0 * 9.81);
    const metersToDbar = (h: number) => (Number(h) * 1025.0 * 9.81) / 10000;

    const conversions: { [key: string]: (v: any) => number | string } = {
      'm-ft': (v) => v * 3.28084,
      'ft-m': (v) => v / 3.28084,
      'm-cm': (v) => v * 100,
      'cm-m': (v) => v / 100,
      'ft-cm': (v) => (v / 3.28084) * 100,
      'cm-ft': (v) => (v / 100) * 3.28084,
      'dbar-m': (v) => dbarToMeters(v),
      'm-dbar': (v) => metersToDbar(v),
      'dbar-ft': (v) => dbarToMeters(v) * 3.28084,
      'ft-dbar': (v) => metersToDbar(Number(v) / 3.28084),
      'dbar-cm': (v) => dbarToMeters(v) * 100,
      'cm-dbar': (v) => metersToDbar(Number(v) / 100),
      'm/s-knots': (v) => v * 1.94384,
      'knots-m/s': (v) => v / 1.94384,
      'radians-°': (v) => v * (180 / Math.PI),
      '°-radians': (v) => v * (Math.PI / 180),
      's-Hz': (v) => (Number(v) > 0 ? 1 / Number(v) : 0),
      'Hz-s': (v) => (Number(v) > 0 ? 1 / Number(v) : 0),
      's-ms': (v) => Number(v) * 1000,
      'ms-s': (v) => Number(v) / 1000,
      'volts-%': (v) => (v / maxVolt) * 100,
      '%-volts': (v) => (v * maxVolt) / 100,
      'dd-dms': (v) => {
        const deg = Math.floor(v);
        const minFloat = (v - deg) * 60;
        const min = Math.floor(minFloat);
        const sec = (minFloat - min) * 60;
        return `${deg}°${min}'${sec.toFixed(2)}"`;
      },
      'dms-dd': (v) => {
        const regex = /(\d+)°(\d+)'([\d.]+)(?:'|")/;
        const match = v.match(regex);
        if (!match) return 0;
        const deg = parseInt(match[1]);
        const min = parseInt(match[2]);
        const sec = parseFloat(match[3]);
        return parseFloat((deg + min / 60 + sec / 3600).toFixed(6));
      },
    };

    const key = `${fromUnit}-${toUnit}`;
    let result = conversions[key] ? conversions[key](value) : value;

    // Decimal conversion
    if (typeof result === 'number') {
      result = parseFloat(result.toFixed(4));
    }

    return result;
  }
}
