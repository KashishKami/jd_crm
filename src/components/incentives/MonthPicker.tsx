'use client';

import React from 'react';
import { MONTH_SHORT } from './format';

interface MonthPickerProps {
  year: number;
  month: number;
  /** Latest selectable month, 'YYYY-MM'. */
  maxMonthKey: string;
  minYear?: number;
  onChange: (year: number, month: number) => void;
}

export default function MonthPicker({ year, month, maxMonthKey, minYear = 2026, onChange }: MonthPickerProps) {
  const [maxYear, maxMonth] = maxMonthKey.split('-').map(Number);
  const key = year * 12 + (month - 1);
  const maxKey = maxYear * 12 + (maxMonth - 1);
  const minKey = minYear * 12;

  const go = (delta: number) => {
    const next = Math.min(Math.max(key + delta, minKey), maxKey);
    onChange(Math.floor(next / 12), (next % 12) + 1);
  };

  const years: number[] = [];
  for (let y = maxYear; y >= minYear; y--) years.push(y);

  return (
    <div className="inc-month-picker" role="group" aria-label="Choose month">
      <button type="button" className="inc-icon-btn" onClick={() => go(-1)} disabled={key <= minKey} aria-label="Previous month">
        ‹
      </button>
      <select
        className="filter-select-custom"
        aria-label="Month"
        value={month}
        onChange={(e) => {
          const m = Number(e.target.value);
          if (year * 12 + (m - 1) <= maxKey) onChange(year, m);
          else onChange(maxYear, maxMonth);
        }}
      >
        {MONTH_SHORT.map((label, i) => (
          <option key={label} value={i + 1} disabled={year * 12 + i > maxKey}>
            {label}
          </option>
        ))}
      </select>
      <select
        className="filter-select-custom"
        aria-label="Year"
        value={year}
        onChange={(e) => {
          const y = Number(e.target.value);
          const m = y * 12 + (month - 1) > maxKey ? maxMonth : month;
          onChange(y, m);
        }}
      >
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      <button type="button" className="inc-icon-btn" onClick={() => go(1)} disabled={key >= maxKey} aria-label="Next month">
        ›
      </button>
    </div>
  );
}
