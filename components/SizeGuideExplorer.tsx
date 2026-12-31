"use client";

import { useState, type ReactElement } from "react";
import { cn } from "@/lib/utils";
import { Reveal } from "@/components/sections/Reveal";

type Unit = "cm" | "in";

/** Convert centimetres to inches, one decimal. Used for garment measurements. */
const toIn = (cm: number) => (cm / 2.54).toFixed(1);
/** Convert kilograms to pounds, one decimal. Used for weight. */
const kgToLbs = (kg: number) => (kg * 2.20462).toFixed(1);
/** Convert centimetres to a compact feet / inches string. Used for height. */
const cmToFtIn = (cm: number) => {
  const total = cm / 2.54;
  const ft = Math.floor(total / 12);
  const inch = Math.round(total - ft * 12);
  return `${ft}'${inch}"`;
};

/**
 * Render a single measurement: a gold double-arrow line with a label badge.
 * `lx` / `ly` place the badge at a chosen point on the line so neighbouring
 * labels never overlap (e.g. chest and length both pass near the centre).
 */
function Measure({
  x1,
  y1,
  x2,
  y2,
  label,
  lx,
  ly,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  lx?: number;
  ly?: number;
}) {
  const mx = lx ?? (x1 + x2) / 2;
  const my = ly ?? (y1 + y2) / 2;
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

/** Polo / T-Shirt: wide, short kids proportions with a clean crew neckline. */
function PoloSvg() {
  return (
    <svg viewBox="0 0 240 210" role="img" aria-hidden="true" className="h-auto w-full">
      <Markers />
      <path
        d="M100 40 C108 35 132 35 140 40 L152 45 L192 92 L176 100 L168 90 L152 48 L152 155 L88 155 L88 48 L72 90 L58 100 L40 92 L80 45 Z"
        fill={GARMENT_FILL}
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* A Chest: horizontal across the underarms */}
      <Measure x1={92} y1={110} x2={148} y2={110} label="A" lx={100} ly={110} />
      {/* B Length: vertical from shoulder top to hem */}
      <Measure x1={120} y1={45} x2={120} y2={155} label="B" lx={120} ly={140} />
      {/* C Shoulder: horizontal across the shoulder seams */}
      <Measure x1={88} y1={45} x2={152} y2={45} label="C" lx={120} ly={45} />
      {/* D Sleeve: along the sleeve */}
      <Measure x1={152} y1={45} x2={192} y2={92} label="D" lx={172} ly={68} />
    </svg>
  );
}

/** Shirt: same kids body, plus a collar band and a button line. */
function ShirtSvg() {
  return (
    <svg viewBox="0 0 240 210" role="img" aria-hidden="true" className="h-auto w-full">
      <Markers />
      <path
        d="M100 40 C108 35 132 35 140 40 L152 45 L192 92 L176 100 L168 90 L152 48 L152 155 L88 155 L88 48 L72 90 L58 100 L40 92 L80 45 Z"
        fill={GARMENT_FILL}
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Collar band */}
      <path
        d="M104 36 L136 36 L132 44 L108 44 Z"
        fill="none"
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      {/* Button line */}
      <line
        x1={120}
        y1={50}
        x2={120}
        y2={150}
        stroke="rgba(255,255,255,0.25)"
        strokeWidth={1.5}
        strokeDasharray="3 4"
      />
      <Measure x1={92} y1={110} x2={148} y2={110} label="A" lx={100} ly={110} />
      <Measure x1={120} y1={45} x2={120} y2={155} label="B" lx={120} ly={140} />
      <Measure x1={88} y1={45} x2={152} y2={45} label="C" lx={110} ly={45} />
      <Measure x1={152} y1={45} x2={192} y2={92} label="D" lx={172} ly={68} />
      <Measure x1={102} y1={40} x2={138} y2={40} label="E" lx={136} ly={40} />
    </svg>
  );
}

/** Sleeveless / Genji: a vest with wide armholes, no sleeves. */
function SleevelessSvg() {
  return (
    <svg viewBox="0 0 240 210" role="img" aria-hidden="true" className="h-auto w-full">
      <Markers />
      <path
        d="M100 40 C108 35 132 35 140 40 L150 45 L150 55 L170 95 L150 100 L150 155 L90 155 L90 100 L70 95 L90 55 L90 45 Z"
        fill={GARMENT_FILL}
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <Measure x1={92} y1={110} x2={148} y2={110} label="A" lx={100} ly={110} />
      <Measure x1={120} y1={45} x2={120} y2={155} label="B" lx={120} ly={140} />
      <Measure x1={90} y1={80} x2={150} y2={80} label="C" lx={110} ly={80} />
    </svg>
  );
}

/** Pant / Joggers: waistband with two legs and a crotch point. */
function PantSvg() {
  return (
    <svg viewBox="0 0 240 220" role="img" aria-hidden="true" className="h-auto w-full">
      <Markers />
      <path
        d="M88 40 L152 40 L152 50 L158 200 L130 200 L122 125 L118 125 L110 200 L82 200 L88 50 Z"
        fill={GARMENT_FILL}
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Waistband */}
      <path
        d="M88 40 L152 40 L152 50 L88 50 Z"
        fill="none"
        stroke={GARMENT}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      {/* A Waist */}
      <Measure x1={88} y1={45} x2={152} y2={45} label="A" lx={120} ly={45} />
      {/* B Hip */}
      <Measure x1={88} y1={110} x2={152} y2={110} label="B" lx={100} ly={110} />
      {/* C Length (Outseam) */}
      <Measure x1={158} y1={50} x2={158} y2={200} label="C" lx={158} ly={125} />
      {/* D Thigh / Inseam */}
      <Measure x1={120} y1={125} x2={120} y2={200} label="D" lx={120} ly={160} />
    </svg>
  );
}

type Row = Record<string, number | string>;

type ColKind = "age" | "height" | "weight" | "measure";

interface Column {
  key: string;
  label: string;
  kind: ColKind;
}

interface Category {
  id: string;
  label: string;
  Svg: () => ReactElement;
  legend: { letter: string; name: string; text: string }[];
  columns: Column[];
  rows: Row[];
}

/** Unit label shown in a column header, depending on the column kind. */
function unitSuffix(col: Column, unit: Unit): string {
  if (col.kind === "age") return "";
  if (col.kind === "height") return unit === "cm" ? "cm" : "ft/in";
  if (col.kind === "weight") return unit === "cm" ? "kg" : "lbs";
  return unit;
}

/** Render a cell value for the given unit system. */
function cellValue(col: Column, value: number | string | undefined, unit: Unit): string {
  if (col.kind === "age") return String(value);
  const n = value as number;
  if (col.kind === "height") return unit === "cm" ? String(n) : cmToFtIn(n);
  if (col.kind === "weight") return unit === "cm" ? String(n) : kgToLbs(n);
  return unit === "cm" ? String(n) : toIn(n);
}

const TOP_COLUMNS: Column[] = [
  { key: "age", label: "Age", kind: "age" },
  { key: "height", label: "Height", kind: "height" },
  { key: "weight", label: "Weight", kind: "weight" },
  { key: "chest", label: "Chest", kind: "measure" },
  { key: "length", label: "Length", kind: "measure" },
  { key: "shoulder", label: "Shoulder", kind: "measure" },
];

const PANT_COLUMNS: Column[] = [
  { key: "age", label: "Age", kind: "age" },
  { key: "height", label: "Height", kind: "height" },
  { key: "weight", label: "Weight", kind: "weight" },
  { key: "waist", label: "Waist", kind: "measure" },
  { key: "length", label: "Length", kind: "measure" },
  { key: "hip", label: "Hip", kind: "measure" },
];

const TOP_DATA: Row[] = [
  { age: "0-1Y", height: 68, weight: 8, chest: 48, length: 38, shoulder: 28 },
  { age: "1-2Y", height: 80, weight: 11, chest: 52, length: 42, shoulder: 30 },
  { age: "2-3Y", height: 92, weight: 14, chest: 56, length: 46, shoulder: 32 },
  { age: "3-4Y", height: 102, weight: 16, chest: 60, length: 50, shoulder: 34 },
  { age: "4-5Y", height: 110, weight: 18, chest: 64, length: 54, shoulder: 36 },
  { age: "5-6Y", height: 118, weight: 21, chest: 68, length: 58, shoulder: 38 },
  { age: "6-8Y", height: 128, weight: 24, chest: 72, length: 62, shoulder: 41 },
  { age: "8-10Y", height: 138, weight: 29, chest: 78, length: 66, shoulder: 44 },
  { age: "10-12Y", height: 148, weight: 35, chest: 84, length: 70, shoulder: 47 },
  { age: "12-14Y", height: 158, weight: 45, chest: 90, length: 74, shoulder: 50 },
];

const PANT_DATA: Row[] = [
  { age: "0-1Y", height: 68, weight: 8, waist: 44, length: 34, hip: 50 },
  { age: "1-2Y", height: 80, weight: 11, waist: 48, length: 42, hip: 54 },
  { age: "2-3Y", height: 92, weight: 14, waist: 52, length: 50, hip: 58 },
  { age: "3-4Y", height: 102, weight: 16, waist: 56, length: 56, hip: 62 },
  { age: "4-5Y", height: 110, weight: 18, waist: 58, length: 62, hip: 66 },
  { age: "5-6Y", height: 118, weight: 21, waist: 62, length: 68, hip: 70 },
  { age: "6-8Y", height: 128, weight: 24, waist: 66, length: 74, hip: 74 },
  { age: "8-10Y", height: 138, weight: 29, waist: 70, length: 82, hip: 80 },
  { age: "10-12Y", height: 148, weight: 35, waist: 74, length: 90, hip: 88 },
  { age: "12-14Y", height: 158, weight: 45, waist: 80, length: 98, hip: 94 },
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
    columns: TOP_COLUMNS,
    rows: TOP_DATA,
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
      { letter: "E", name: "Collar", text: "Measure across the collar band at the neck." },
    ],
    columns: TOP_COLUMNS,
    rows: TOP_DATA,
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
    columns: TOP_COLUMNS,
    rows: TOP_DATA,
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
    columns: PANT_COLUMNS,
    rows: PANT_DATA,
  },
];

const TAB_BTN =
  "flex-1 rounded-full border px-4 py-2.5 text-sm font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const ACTIVE_TAB = "border-primary bg-primary/15 text-primary";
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
              className={cn(
                TOGGLE_BTN,
                unit === "cm" ? "bg-primary text-[#050816]" : "text-muted-foreground hover:text-foreground",
              )}
              aria-pressed={unit === "cm"}
            >
              cm
            </button>
            <button
              type="button"
              onClick={() => onToggle("in")}
              className={cn(
                TOGGLE_BTN,
                unit === "in" ? "bg-primary text-[#050816]" : "text-muted-foreground hover:text-foreground",
              )}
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
        <table className="w-full min-w-[640px] border-collapse">
          <thead>
            <tr>
              {category.columns.map((col) => {
                const suffix = unitSuffix(col, unit);
                return (
                  <th key={col.key} className={TH}>
                    {suffix ? `${col.label} (${suffix})` : col.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {category.rows.map((row) => (
              <tr
                key={String(row.age)}
                className="border-t border-glass-border/60 even:bg-white/[0.02]"
              >
                {category.columns.map((col) => {
                  const isText = col.kind === "age";
                  return (
                    <td key={col.key} className={isText ? TD_AGE : TD}>
                      {cellValue(col, row[col.key], unit)}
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
