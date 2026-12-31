"use client";

import { useState, type ReactElement } from "react";
import { cn } from "@/lib/utils";
import { Reveal } from "@/components/sections/Reveal";

type Unit = "cm" | "in";

/** Convert a centimetre value to inches, rounded to one decimal. */
const toIn = (cm: number) => (cm / 2.54).toFixed(1);

/** Render a single measurement: a gold double-arrow line with a label badge. */
function Measure({
  x1,
  y1,
  x2,
  y2,
  label,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
}) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return (
    <g>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#D4AF37"
        strokeWidth={1.5}
        markerStart="url(#sg-ms)"
        markerEnd="url(#sg-me)"
      />
      <circle cx={mx} cy={my} r={9} fill="#D4AF37" />
      <text
        x={mx}
        y={my}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={11}
        fontWeight={700}
        fill="#050816"
      >
        {label}
      </text>
    </g>
  );
}

/** Shared arrowhead markers, used by every diagram on the page. */
function Markers() {
  return (
    <defs>
      <marker
        id="sg-ms"
        markerWidth={10}
        markerHeight={10}
        refX={0}
        refY={4.5}
        orient="auto"
        markerUnits="userSpaceOnUse"
      >
        <path d="M7 1 L0 4.5 L7 8 Z" fill="#D4AF37" />
      </marker>
      <marker
        id="sg-me"
        markerWidth={10}
        markerHeight={10}
        refX={7}
        refY={4.5}
        orient="auto"
        markerUnits="userSpaceOnUse"
      >
        <path d="M0 1 L7 4.5 L0 8 Z" fill="#D4AF37" />
      </marker>
    </defs>
  );
}

const GARMENT = "rgba(255,255,255,0.55)";
const GARMENT_FILL = "rgba(212,175,55,0.05)";

function PoloSvg() {
  return (
    <svg viewBox="0 0 220 270" role="img" aria-hidden="true" className="h-auto w-full">
      <Markers />
      <path
        d="M92 40 C100 48 120 48 128 40 L150 52 L176 96 L162 114 L150 98 L150 222 L132 236 L88 236 L70 222 L70 98 L58 114 L44 96 L70 52 Z"
        fill={GARMENT_FILL}
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Measure x1={74} y1={140} x2={146} y2={140} label="A" />
      <Measure x1={110} y1={52} x2={110} y2={236} label="B" />
      <Measure x1={74} y1={58} x2={146} y2={58} label="C" />
      <Measure x1={160} y1={52} x2={160} y2={112} label="D" />
    </svg>
  );
}

function ShirtSvg() {
  return (
    <svg viewBox="0 0 220 320" role="img" aria-hidden="true" className="h-auto w-full">
      <Markers />
      <path
        d="M92 40 C100 48 120 48 128 40 L150 52 L180 60 L176 240 L168 244 L166 60 L150 98 L150 262 L130 276 L90 276 L70 262 L70 98 L54 60 L44 244 L36 240 L40 60 L70 52 Z"
        fill={GARMENT_FILL}
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Collar band */}
      <path
        d="M94 38 L126 38 L122 48 L98 48 Z"
        fill="none"
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <Measure x1={74} y1={150} x2={146} y2={150} label="A" />
      <Measure x1={110} y1={52} x2={110} y2={276} label="B" />
      <Measure x1={74} y1={58} x2={146} y2={58} label="C" />
      <Measure x1={172} y1={60} x2={172} y2={240} label="D" />
      <Measure x1={96} y1={44} x2={124} y2={44} label="E" />
    </svg>
  );
}

function SleevelessSvg() {
  return (
    <svg viewBox="0 0 220 260" role="img" aria-hidden="true" className="h-auto w-full">
      <Markers />
      <path
        d="M92 34 L100 34 C104 44 116 44 120 34 L128 34 L128 64 L150 82 L164 222 L56 222 L70 82 L92 64 Z"
        fill={GARMENT_FILL}
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Measure x1={72} y1={150} x2={148} y2={150} label="A" />
      <Measure x1={110} y1={64} x2={110} y2={222} label="B" />
      <Measure x1={72} y1={78} x2={148} y2={78} label="C" />
    </svg>
  );
}

function PantSvg() {
  return (
    <svg viewBox="0 0 220 300" role="img" aria-hidden="true" className="h-auto w-full">
      <Markers />
      <path
        d="M70 40 L150 40 L150 58 L156 280 L126 280 L110 132 L94 280 L64 280 L70 58 Z"
        fill={GARMENT_FILL}
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Waistband */}
      <path
        d="M70 40 L150 40 L150 58 L70 58 Z"
        fill="none"
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <Measure x1={72} y1={48} x2={148} y2={48} label="A" />
      <Measure x1={68} y1={108} x2={152} y2={108} label="B" />
      <Measure x1={152} y1={58} x2={152} y2={280} label="C" />
      <Measure x1={110} y1={132} x2={110} y2={280} label="D" />
    </svg>
  );
}

type Row = Record<string, number | string>;

interface Category {
  id: string;
  label: string;
  Svg: () => ReactElement;
  legend: { letter: string; name: string; text: string }[];
  columns: string[];
  rows: Row[];
}

const TOP_ROWS: Row[] = [
  { age: "0-1Y", height: 68, chest: 48, length: 38 },
  { age: "1-2Y", height: 80, chest: 52, length: 42 },
  { age: "2-3Y", height: 92, chest: 56, length: 46 },
  { age: "3-4Y", height: 102, chest: 60, length: 50 },
  { age: "4-5Y", height: 110, chest: 64, length: 54 },
  { age: "5-6Y", height: 118, chest: 68, length: 58 },
  { age: "6-8Y", height: 128, chest: 72, length: 62 },
  { age: "8-10Y", height: 138, chest: 78, length: 66 },
  { age: "10-12Y", height: 148, chest: 84, length: 70 },
  { age: "12-14Y", height: 158, chest: 90, length: 74 },
];

const SHIRT_ROWS: Row[] = [
  { age: "0-1Y", height: 68, chest: 48, length: 38, sleeve: 12 },
  { age: "1-2Y", height: 80, chest: 52, length: 42, sleeve: 14 },
  { age: "2-3Y", height: 92, chest: 56, length: 46, sleeve: 16 },
  { age: "3-4Y", height: 102, chest: 60, length: 50, sleeve: 18 },
  { age: "4-5Y", height: 110, chest: 64, length: 54, sleeve: 20 },
  { age: "5-6Y", height: 118, chest: 68, length: 58, sleeve: 22 },
  { age: "6-8Y", height: 128, chest: 72, length: 62, sleeve: 24 },
  { age: "8-10Y", height: 138, chest: 78, length: 66, sleeve: 26 },
  { age: "10-12Y", height: 148, chest: 84, length: 70, sleeve: 28 },
  { age: "12-14Y", height: 158, chest: 90, length: 74, sleeve: 30 },
];

const PANT_ROWS: Row[] = [
  { age: "0-1Y", height: 68, waist: 44, hip: 50, outseam: 34 },
  { age: "1-2Y", height: 80, waist: 48, hip: 54, outseam: 42 },
  { age: "2-3Y", height: 92, waist: 52, hip: 58, outseam: 50 },
  { age: "3-4Y", height: 102, waist: 56, hip: 62, outseam: 56 },
  { age: "4-5Y", height: 110, waist: 58, hip: 66, outseam: 62 },
  { age: "5-6Y", height: 118, waist: 62, hip: 70, outseam: 68 },
  { age: "6-8Y", height: 128, waist: 66, hip: 74, outseam: 74 },
  { age: "8-10Y", height: 138, waist: 70, hip: 80, outseam: 82 },
  { age: "10-12Y", height: 148, waist: 74, hip: 88, outseam: 90 },
  { age: "12-14Y", height: 158, waist: 80, hip: 94, outseam: 98 },
];

const CATEGORIES: Category[] = [
  {
    id: "polo",
    label: "Polo / T-Shirt",
    Svg: PoloSvg,
    legend: [
      { letter: "A", name: "Chest", text: "Measure around the fullest part of the chest, under the arms." },
      { letter: "B", name: "Length", text: "Measure from the top of the shoulder down to the hem." },
      { letter: "C", name: "Shoulder", text: "Measure straight across from one shoulder seam to the other." },
      { letter: "D", name: "Sleeve", text: "Measure from the shoulder seam down to the sleeve hem." },
    ],
    columns: ["Age", "Height", "Chest", "Length"],
    rows: TOP_ROWS,
  },
  {
    id: "shirt",
    label: "Shirt",
    Svg: ShirtSvg,
    legend: [
      { letter: "A", name: "Chest", text: "Measure around the fullest part of the chest, under the arms." },
      { letter: "B", name: "Length", text: "Measure from the top of the shoulder down to the hem." },
      { letter: "C", name: "Shoulder", text: "Measure straight across from one shoulder seam to the other." },
      { letter: "D", name: "Sleeve", text: "Measure from the shoulder seam down to the cuff." },
      { letter: "E", name: "Collar", text: "Measure around the base of the neck where the collar sits." },
    ],
    columns: ["Age", "Height", "Chest", "Length", "Sleeve"],
    rows: SHIRT_ROWS,
  },
  {
    id: "sleeveless",
    label: "Sleeveless / Genji",
    Svg: SleevelessSvg,
    legend: [
      { letter: "A", name: "Chest", text: "Measure around the fullest part of the chest, under the arms." },
      { letter: "B", name: "Length", text: "Measure from the shoulder down to the hem." },
      { letter: "C", name: "Armhole / Shoulder Strap", text: "Measure across the armhole, or the width of a shoulder strap." },
    ],
    columns: ["Age", "Height", "Chest", "Length"],
    rows: TOP_ROWS,
  },
  {
    id: "pant",
    label: "Pant / Joggers",
    Svg: PantSvg,
    legend: [
      { letter: "A", name: "Waist", text: "Measure around the natural waist, the narrowest part." },
      { letter: "B", name: "Hip", text: "Measure around the fullest part of the hips and seat." },
      { letter: "C", name: "Length (Outseam)", text: "Measure from the top of the waistband down the outer side to the hem." },
      { letter: "D", name: "Thigh / Inseam", text: "Measure from the crotch down to the hem, or across the thigh." },
    ],
    columns: ["Age", "Height", "Waist", "Hip", "Outseam"],
    rows: PANT_ROWS,
  },
];

const TAB_BTN =
  "flex-1 rounded-full border px-4 py-2.5 text-sm font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const ACTIVE_TAB =
  "border-primary bg-primary/15 text-primary";
const IDLE_TAB =
  "border-glass-border bg-glass text-muted-foreground hover:border-primary/40 hover:text-foreground";

const TOGGLE_BTN =
  "min-w-[3rem] rounded-full px-4 py-1.5 text-sm font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const TH =
  "whitespace-nowrap px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground";
const TD_AGE =
  "whitespace-nowrap px-4 py-3 text-sm font-semibold text-foreground";
const TD = "whitespace-nowrap px-4 py-3 text-sm tabular-nums text-foreground";

function SizeChart({
  category,
  unit,
  onToggle,
}: {
  category: Category;
  unit: Unit;
  onToggle: (u: Unit) => void;
}) {
  return (
    <div className="glass-soft mt-8 overflow-hidden rounded-3xl">
      <div className="border-b border-glass-border px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {category.label} size chart
          </p>
          <div
            role="group"
            aria-label="Choose measurement unit"
            className="inline-flex items-center gap-2 rounded-full border border-glass-border bg-glass p-1"
          >
            <button
              type="button"
              onClick={() => onToggle("cm")}
              className={cn(TOGGLE_BTN, unit === "cm" ? "bg-primary text-[#050816]" : "text-muted-foreground hover:text-foreground")}
              aria-pressed={unit === "cm"}
            >
              cm
            </button>
            <button
              type="button"
              onClick={() => onToggle("in")}
              className={cn(TOGGLE_BTN, unit === "in" ? "bg-primary text-[#050816]" : "text-muted-foreground hover:text-foreground")}
              aria-pressed={unit === "in"}
            >
              in
            </button>
          </div>
        </div>
      </div>
      <p className="border-b border-glass-border bg-white/[0.02] px-5 py-3 text-xs leading-relaxed text-muted-foreground">
        These are standard reference measurements. Please allow a 0.5 to 1 inch
        difference depending on fabric and fit.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] border-collapse">
          <thead>
            <tr>
              {category.columns.map((col) => (
                <th key={col} className={TH}>
                  {col} ({unit})
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {category.rows.map((row) => (
              <tr
                key={String(row.age)}
                className="border-t border-glass-border/60 even:bg-white/[0.02]"
              >
                {category.columns.map((col) => {
                  const value = row[col];
                  const isText = typeof value === "string";
                  return (
                    <td key={col} className={isText ? TD_AGE : TD}>
                      {isText ? value : unit === "cm" ? value : toIn(value as number)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SizeGuideExplorer() {
  const [active, setActive] = useState(0);
  const [unit, setUnit] = useState<Unit>("cm");
  // `active` is always a valid index (0..3); assert for the strict index access.
  const category = CATEGORIES[active]!;
  const Svg = category.Svg;

  return (
    <div>
      {/* Category tabs */}
      <Reveal>
        <div
          role="tablist"
          aria-label="Garment categories"
          className="flex flex-wrap gap-2 rounded-full border border-glass-border bg-glass p-1.5"
        >
          {CATEGORIES.map((cat, index) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={index === active}
              onClick={() => setActive(index)}
              className={cn(TAB_BTN, index === active ? ACTIVE_TAB : IDLE_TAB)}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </Reveal>

      {/* Diagram + legend */}
      <Reveal delay={0.08}>
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div className="glass-soft flex items-center justify-center overflow-hidden rounded-3xl p-6 sm:p-8">
            <Svg />
          </div>
          <div className="flex flex-col justify-center">
            <h3 className="theme-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              How to measure
            </h3>
            <ul className="mt-5 space-y-4">
              {category.legend.map((item) => (
                <li key={item.letter} className="flex gap-3">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/40 bg-primary/15 text-sm font-bold text-primary">
                    {item.letter}
                  </span>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    <span className="font-semibold text-foreground">{item.name}.</span>{" "}
                    {item.text}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Reveal>

      {/* Size chart */}
      <Reveal delay={0.12}>
        <SizeChart
          category={category}
          unit={unit}
          onToggle={(u) => setUnit(u)}
        />
      </Reveal>
    </div>
  );
}
