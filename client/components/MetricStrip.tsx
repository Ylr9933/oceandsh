export interface MetricItem {
  label: string;
  value: string | number;
  unit?: string;
}

export function MetricStrip({ items }: { items: MetricItem[] }) {
  return (
    <div className="ocean-kpi-strip">
      {items.map(item => (
        <div className="ocean-kpi" key={item.label}>
          <div className="ocean-kpi-label">{item.label}</div>
          <div className="ocean-kpi-value">
            {item.value}
            {item.unit ? <span style={{ fontSize: 11, fontWeight: 400, marginLeft: 3, opacity: 0.75 }}>{item.unit}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}
