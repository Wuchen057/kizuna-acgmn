export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface ThemePreset {
  id: string;
  name: string;
  rgb: RgbColor;
  hex: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'indigo', name: '星海靛蓝', rgb: { r: 99, g: 102, b: 241 }, hex: '#6366f1' },
  { id: 'sakura', name: '樱吹雪粉', rgb: { r: 236, g: 72, b: 153 }, hex: '#ec4899' },
  { id: 'miku', name: '苍翠葱绿', rgb: { r: 20, g: 184, b: 166 }, hex: '#14b8a6' },
  { id: 'cyber', name: '赛博霓虹紫', rgb: { r: 168, g: 85, b: 247 }, hex: '#a855f7' },
  { id: 'sunset', name: '落日琥珀橙', rgb: { r: 245, g: 158, b: 11 }, hex: '#f59e0b' },
  { id: 'crimson', name: '绯红月影', rgb: { r: 244, g: 63, b: 94 }, hex: '#f43f5e' },
];

export const BUILTIN_WALLPAPERS = [
  {
    id: 'none',
    name: '纯暗夜基地',
    css: '',
  },
  {
    id: 'aurora',
    name: '极光星云',
    css: 'radial-gradient(ellipse at 15% 15%, rgba(99,102,241,0.38), transparent 55%), radial-gradient(ellipse at 85% 25%, rgba(236,72,153,0.28), transparent 50%), radial-gradient(ellipse at 50% 90%, rgba(14,165,233,0.25), transparent 55%)',
  },
  {
    id: 'sakura-night',
    name: '夜樱微光',
    css: 'radial-gradient(ellipse at 20% 20%, rgba(244,114,182,0.34), transparent 52%), radial-gradient(ellipse at 80% 75%, rgba(139,92,246,0.32), transparent 55%)',
  },
  {
    id: 'cyber-grid',
    name: '赛博霓虹',
    css: 'radial-gradient(ellipse at 10% 80%, rgba(20,184,166,0.32), transparent 50%), radial-gradient(ellipse at 90% 15%, rgba(168,85,247,0.34), transparent 52%)',
  },
];

export function rgbToHex({ r, g, b }: RgbColor): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function applyAccentColor(rgb: RgbColor): void {
  const root = document.documentElement;
  root.style.setProperty('--accent-r', String(Math.round(rgb.r)));
  root.style.setProperty('--accent-g', String(Math.round(rgb.g)));
  root.style.setProperty('--accent-b', String(Math.round(rgb.b)));
  root.style.setProperty('--accent-hex', rgbToHex(rgb));
}

/**
 * Extract a vibrant accent color from a poster or album cover using an offscreen canvas.
 */
export function extractAccentFromImage(url: string): Promise<RgbColor | null> {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 36;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        let bestScore = -1;
        let bestRgb: RgbColor = { r: 99, g: 102, b: 241 };
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 200) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 510; // 0..1
          const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * lum - 1)) / 255;

          // Skip too dark or too white pixels
          if (lum < 0.18 || lum > 0.85) continue;

          sumR += r;
          sumG += g;
          sumB += b;
          count++;

          // Prefer vivid, mid-bright colors
          const vibrance = sat * (1 - Math.abs(lum - 0.52) * 1.4);
          if (vibrance > bestScore) {
            bestScore = vibrance;
            bestRgb = { r, g, b };
          }
        }

        if (bestScore > 0.25) {
          // Blend slightly with average for smoother harmony
          if (count > 0) {
            resolve({
              r: Math.round(bestRgb.r * 0.78 + (sumR / count) * 0.22),
              g: Math.round(bestRgb.g * 0.78 + (sumG / count) * 0.22),
              b: Math.round(bestRgb.b * 0.78 + (sumB / count) * 0.22),
            });
          } else {
            resolve(bestRgb);
          }
        } else if (count > 0) {
          resolve({
            r: Math.round(sumR / count),
            g: Math.round(sumG / count),
            b: Math.round(sumB / count),
          });
        } else {
          resolve(null);
        }
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
