import type { ThemePreset } from '../types/index.ts';

export interface ThemeMeta {
  id: ThemePreset;
  name: string;
  mode: 'dark' | 'light';
  canvasHex: string;
  surfaceHex: string;
  accentHex: string;
  tagline: string;
}

export const THEME_CATALOG: ThemeMeta[] = [
  {
    id: 'obsidian',
    name: 'Obsidian Graphite',
    mode: 'dark',
    canvasHex: '#090b0f',
    surfaceHex: '#12161f',
    accentHex: '#38bdf8',
    tagline: 'Cool obsidian slate & ice silver',
  },
  {
    id: 'carbon',
    name: 'Carbon Stealth',
    mode: 'dark',
    canvasHex: '#050506',
    surfaceHex: '#0f1012',
    accentHex: '#e4e4e7',
    tagline: 'Matte OLED black & tungsten',
  },
  {
    id: 'cobalt',
    name: 'Midnight Cobalt',
    mode: 'dark',
    canvasHex: '#070b14',
    surfaceHex: '#10182b',
    accentHex: '#60a5fa',
    tagline: 'Deep marine steel & sapphire',
  },
  {
    id: 'emerald',
    name: 'Emerald Terminal',
    mode: 'dark',
    canvasHex: '#070c0a',
    surfaceHex: '#101915',
    accentHex: '#34d399',
    tagline: 'Instrument black & phosphor green',
  },
  {
    id: 'amber',
    name: 'Amber Telemetry',
    mode: 'dark',
    canvasHex: '#0c0a08',
    surfaceHex: '#181410',
    accentHex: '#f59e0b',
    tagline: 'Avionics charcoal & tungsten amber',
  },
  {
    id: 'crimson',
    name: 'Crimson Ops',
    mode: 'dark',
    canvasHex: '#0c0809',
    surfaceHex: '#191012',
    accentHex: '#f87171',
    tagline: 'Basalt dark & signal crimson',
  },
  {
    id: 'nordic',
    name: 'Nordic Frost',
    mode: 'dark',
    canvasHex: '#0f141c',
    surfaceHex: '#19212e',
    accentHex: '#7dd3fc',
    tagline: 'Glacial slate & frosted blue',
  },
  {
    id: 'bronze',
    name: 'Bronze Monolith',
    mode: 'dark',
    canvasHex: '#0b0908',
    surfaceHex: '#181411',
    accentHex: '#d6b48c',
    tagline: 'Matte espresso & brushed bronze',
  },
  {
    id: 'titanium',
    name: 'Arctic Titanium',
    mode: 'light',
    canvasHex: '#f3f5f8',
    surfaceHex: '#ffffff',
    accentHex: '#0284c7',
    tagline: 'Machined light silver & deep ink',
  },
  {
    id: 'sandstone',
    name: 'Sandstone Studio',
    mode: 'light',
    canvasHex: '#f5f2ec',
    surfaceHex: '#fdfcf9',
    accentHex: '#b45309',
    tagline: 'Warm architectural stone light',
  },
];

export function isLightTheme(theme: ThemePreset): boolean {
  return theme === 'titanium' || theme === 'sandstone';
}
