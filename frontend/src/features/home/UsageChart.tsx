import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { fmtDate } from "@/lib/utils";

/** The home page's usage chart. Its own file so the charts library loads after the page, not with it. */
export default function UsageChart({ data }: { data: { date: string; questions: number; tools: number; documents: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ left: -18, right: 8 }}>
        <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
        <XAxis dataKey="date" tickFormatter={(d) => fmtDate(d, "d MMM")} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
        <ChartTooltip cursor={{ fill: "hsl(var(--muted))" }} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 12, fontSize: 12 }} labelFormatter={(d) => fmtDate(String(d))} />
        <Bar dataKey="questions" name="Questions" stackId="a" fill="hsl(var(--strong))" />
        <Bar dataKey="tools" name="Tool runs" stackId="a" fill="hsl(var(--primary))" />
        <Bar dataKey="documents" name="Documents" stackId="a" fill="hsl(var(--primary) / 0.35)" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
