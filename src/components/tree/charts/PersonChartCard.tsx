'use client';

import type { Person } from '@/lib/types';

const STRIPE: Record<Person['gender'], string> = {
  male: 'fill-blue-500',
  female: 'fill-pink-500',
  other: 'fill-purple-500',
  unknown: 'fill-gray-400',
};

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

interface PersonChartCardProps {
  person: Person;
  width: number;
  height: number;
  lifespan: string;
  selected: boolean;
  isFocus: boolean;
  subtitle?: string;
  /** Show an arrow for people with more generations beyond the chart edge. */
  more?: 'right' | 'down';
  onSelect: (id: string) => void;
  onExpand?: (id: string) => void;
}

/** A person card drawn in SVG for the pedigree and descendant charts. */
export function PersonChartCard({
  person,
  width,
  height,
  lifespan,
  selected,
  isFocus,
  subtitle,
  more,
  onSelect,
  onExpand,
}: PersonChartCardProps) {
  const name = [person.firstName, person.middleName, person.lastName].filter(Boolean).join(' ');
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`${name}${lifespan ? `, ${lifespan}` : ''}`}
      className="cursor-pointer focus:outline-none"
      onClick={(e) => {
        e.stopPropagation();
        onSelect(person.id);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect(person.id);
      }}
    >
      <rect
        width={width}
        height={height}
        rx={10}
        className={`fill-white dark:fill-gray-800 ${
          selected
            ? 'stroke-emerald-500'
            : isFocus
              ? 'stroke-emerald-300 dark:stroke-emerald-700'
              : 'stroke-gray-200 dark:stroke-gray-700'
        }`}
        strokeWidth={selected ? 2.5 : 1.5}
      />
      <rect width={6} height={height} rx={3} className={STRIPE[person.gender]} />
      <text x={18} y={24} className="fill-gray-900 text-[13px] font-semibold dark:fill-gray-100">
        {truncate(name, 26)}
      </text>
      {lifespan && (
        <text x={18} y={42} className="fill-gray-500 text-[11px] dark:fill-gray-400">
          {lifespan}
        </text>
      )}
      {subtitle && (
        <text x={18} y={height - 12} className="fill-gray-500 text-[11px] dark:fill-gray-400">
          {truncate(subtitle, 32)}
        </text>
      )}
      {more && onExpand && (
        <g
          transform={more === 'right' ? `translate(${width - 22}, ${height / 2 - 9})` : `translate(${width / 2 - 9}, ${height - 20})`}
          onClick={(e) => {
            e.stopPropagation();
            onExpand(person.id);
          }}
        >
          <title>Show more generations</title>
          <rect width={18} height={18} rx={9} className="fill-emerald-50 stroke-emerald-300 dark:fill-emerald-900/40 dark:stroke-emerald-700" />
          <path
            d={more === 'right' ? 'M7 5l4 4-4 4' : 'M5 7l4 4 4-4'}
            className="stroke-emerald-600 dark:stroke-emerald-400"
            strokeWidth={1.8}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}
    </g>
  );
}
