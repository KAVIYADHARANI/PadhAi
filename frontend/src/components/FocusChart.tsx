import React from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface FocusDay {
  date: string; // YYYY-MM-DD
  focus_pct: number | null;
  drowsy_minutes: number | null;
}

const ink = (name: string) => `rgb(var(--color-${name}))`;
const tooltip = { background: ink("surface"), border: `1px solid ${ink("line")}`, borderRadius: 8, color: ink("heading") };
const axis = { stroke: ink("line"), tick: { fill: ink("muted"), fontSize: 14 }, tickLine: false };

/** Focus and drowsy minutes are separate charts: they are different units. Missing days stay as gaps. */
export const FocusChart: React.FC<{ days: FocusDay[] }> = ({ days }) => {
  const data = days.map((d) => ({ ...d, day: d.date.slice(8) }));
  return (
    <>
      <div aria-hidden="true">
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
              <CartesianGrid stroke={ink("line")} vertical={false} />
              <XAxis dataKey="day" {...axis} />
              <YAxis domain={[0, 100]} unit="%" width={64} {...axis} />
              <Tooltip contentStyle={tooltip} />
              <Line type="linear" dataKey="focus_pct" name="Focus %" stroke={ink("secondary")} strokeWidth={3} dot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-3 text-sm text-muted">Drowsy minutes</p>
        <div className="h-20">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
              <XAxis dataKey="day" hide />
              <YAxis allowDecimals={false} width={64} {...axis} />
              <Tooltip contentStyle={tooltip} cursor={{ fill: ink("subtle") }} />
              <Bar dataKey="drowsy_minutes" name="Drowsy minutes" fill={ink("warning")} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <table className="sr-only">
        <caption>Focus and drowsy minutes by day</caption>
        <thead><tr><th>Date</th><th>Focus %</th><th>Drowsy minutes</th></tr></thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}><th>{d.date}</th><td>{d.focus_pct ?? "not recorded"}</td><td>{d.drowsy_minutes ?? "not recorded"}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
};
