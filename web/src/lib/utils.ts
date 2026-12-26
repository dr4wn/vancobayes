import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const fmt = (n: number | null | undefined, digits = 1) =>
  n == null || !Number.isFinite(n) ? '–' : n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const pct = (p: number) => `${Math.round(p * 100)}%`;

const fraction = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 });
export const probabilityText = (p: number) => fraction.format(p);

export const REPO = 'https://github.com/dr4wn/vancobayes';
