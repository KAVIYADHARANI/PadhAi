/**
 * Paper 2: one simple drawing for each task, so nobody has to guess what an instruction means.
 * Left and right are drawn from above, facing the laptop: the picture's left is the person's left.
 */

import React from "react";

// Fixed colours on a white card, so the drawings look the same in the light and the dark theme.
const INK = "#20243a";
const SHIRT = "#4a5a94";
const SKIN = { fill: "#f6cfae", stroke: INK };
const MOVE = "#b9501a";

const Arrow: React.FC<{ d: string }> = ({ d }) => (
  <path d={d} stroke={MOVE} fill="none" strokeWidth={5} strokeLinecap="round" markerEnd="url(#task-arrow)" />
);

/** Seen from above. 0 degrees faces the laptop, negative is the person's left. */
const FromAbove: React.FC<{ angle: number }> = ({ angle }) => {
  const at = (deg: number, r: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(120 + r * Math.cos(a)).toFixed(1)} ${(128 + r * Math.sin(a)).toFixed(1)}`;
  };
  return (
    <>
      <rect x={72} y={12} width={96} height={9} rx={3} fill={INK} />
      <rect x={66} y={23} width={108} height={26} rx={5} fill="#d9deee" stroke={INK} strokeWidth={2} />
      <text x={120} y={192} textAnchor="middle" fontSize={14} fill={INK}>seen from above</text>
      <ellipse cx={120} cy={136} rx={66} ry={23} fill={SHIRT} />
      <line x1={120} y1={94} x2={120} y2={58} stroke="#7c86a0" strokeWidth={2.5} strokeDasharray="3 6" />
      <g transform={`rotate(${angle} 120 128)`} strokeWidth={2.5}>
        <path d="M110 101 L120 84 L130 101 Z" {...SKIN} strokeLinejoin="round" />
        <circle cx={120} cy={128} r={30} {...SKIN} />
        <path d="M90 131 A30 30 0 0 0 150 131 A34 34 0 0 1 90 131" fill={INK} />
        <circle cx={109} cy={108} r={3.2} fill={INK} />
        <circle cx={131} cy={108} r={3.2} fill={INK} />
      </g>
      <Arrow d={`M${at(Math.sign(angle) * 10, 62)} A62 62 0 0 ${angle < 0 ? 0 : 1} ${at(angle, 62)}`} />
    </>
  );
};

/** Seen from the side. Positive tilts the head down. */
const FromTheSide: React.FC<{ tilt?: number; lean?: number; arrow?: string; hand?: boolean }> = ({
  tilt = 0, lean = 0, arrow, hand,
}) => (
  <>
    <line x1={118} y1={172} x2={234} y2={172} stroke={INK} strokeWidth={4} strokeLinecap="round" />
    <path d="M168 168 L214 168 L228 106" stroke={INK} fill="none" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
    <path d={`M34 196 Q36 126 ${74 + lean} 122 Q${104 + lean} 126 104 196 Z`} fill={SHIRT} />
    {hand && (
      <path d="M92 150 L128 168 L107 104" stroke={SHIRT} fill="none" strokeWidth={15} strokeLinecap="round" strokeLinejoin="round" />
    )}
    <g transform={`translate(${lean} 0) rotate(${tilt} 76 112)`} strokeWidth={2.5}>
      <rect x={66} y={98} width={20} height={28} rx={8} {...SKIN} />
      <path d="M80 34 Q112 34 112 62 L122 78 L112 82 Q112 104 90 106 L70 106 Q46 100 46 68 Q48 34 80 34 Z" {...SKIN} strokeLinejoin="round" />
      <path d="M100 38 Q84 24 60 34 Q36 48 46 86 Q52 98 62 100 Q58 74 72 62 Q92 62 100 38 Z" fill={INK} />
      <circle cx={102} cy={66} r={3.6} fill={INK} />
      <path d="M100 92 L110 91" stroke={INK} strokeLinecap="round" />
    </g>
    {hand && <ellipse cx={106} cy={106} rx={11} ry={8} {...SKIN} strokeWidth={2.5} />}
    {arrow && <Arrow d={arrow} />}
  </>
);

/** Seen from the front, close: only the eyes move. */
const EyesOnly: React.FC<{ dx: number; dy: number; arrow: string }> = ({ dx, dy, arrow }) => (
  <g strokeWidth={2.5}>
    <path d="M62 198 Q66 172 100 168 L140 168 Q174 172 178 198 Z" fill={SHIRT} />
    <rect x={104} y={148} width={32} height={28} {...SKIN} />
    <path d="M62 78 Q62 22 120 22 Q178 22 178 78 Q178 162 120 164 Q62 162 62 78 Z" {...SKIN} />
    <path d="M60 80 Q56 14 120 14 Q184 14 180 80 Q170 50 144 48 Q100 52 78 46 Q66 56 60 80 Z" fill={INK} />
    {[94, 146].map((x) => (
      <g key={x}>
        <ellipse cx={x} cy={88} rx={18} ry={12} fill="#ffffff" stroke={INK} />
        <circle cx={x + dx} cy={88 + dy} r={6.5} fill={INK} />
      </g>
    ))}
    <path d="M118 96 L114 116 L123 117" fill="none" stroke={INK} strokeLinecap="round" strokeLinejoin="round" />
    <path d="M104 138 Q120 146 136 138" fill="none" stroke={INK} strokeLinecap="round" />
    <Arrow d={arrow} />
  </g>
);

export const TASK_PICTURES: Record<string, React.ReactElement> = {
  head_left: <FromAbove angle={-80} />,
  head_right: <FromAbove angle={80} />,
  head_up: <FromTheSide tilt={-38} arrow="M136 70 Q134 36 108 14" />,
  head_down: <FromTheSide tilt={48} arrow="M132 22 Q166 40 164 84" />,
  far_shoulder: <FromAbove angle={-130} />,
  eyes_side: <EyesOnly dx={-10} dy={0} arrow="M58 118 L22 118" />,
  eyes_down: <EyesOnly dx={0} dy={5} arrow="M202 84 L202 128" />,
  glance_left: <FromAbove angle={-45} />,
  glance_right: <FromAbove angle={45} />,
  glance_down: <FromTheSide tilt={24} arrow="M130 26 Q154 42 154 74" />,
  reading: <FromTheSide />,
  lean_closer: <FromTheSide lean={34} tilt={6} arrow="M62 18 L104 18" />,
  chin_on_hand: <FromTheSide tilt={8} hand />,
};

export const TaskPicture: React.FC<{ type: string; label: string; className?: string }> = ({ type, label, className }) => (
  <svg viewBox="0 0 240 200" role="img" aria-label={label} className={`rounded-lg bg-white ${className ?? ""}`}>
    <defs>
      <marker id="task-arrow" viewBox="0 0 10 10" refX={5} refY={5} markerWidth={3.6} markerHeight={3.6} orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 Z" fill={MOVE} />
      </marker>
    </defs>
    {TASK_PICTURES[type]}
  </svg>
);
