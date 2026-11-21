import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export default function ComplaintChart({
  series,
  label,
}: {
  series: { day: string; count: number }[]
  label: string
}) {
  return (
    <div
      className="chart"
      role="img"
      aria-label={label + ' by day. ' + series.map((row) => row.day + ' ' + row.count).join(', ')}
    >
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 213 }}>
        <AreaChart data={series} margin={{ left: -28, right: 10, top: 4 }}>
          <defs>
            <linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10a978" stopOpacity={0.4} />
              <stop offset="100%" stopColor="#10a978" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="day"
            tick={{ fontSize: 11, fill: 'var(--muted)' }}
            tickLine={false}
            axisLine={false}
            minTickGap={28}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fontSize: 11, fill: 'var(--muted)' }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip contentStyle={{ background: 'var(--surface)', borderColor: 'var(--border)' }} />
          <Area
            dataKey="count"
            name={label}
            type="monotone"
            stroke="#10a978"
            strokeWidth={2}
            fill="url(#chart-fill)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
