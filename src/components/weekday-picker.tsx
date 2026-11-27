import { WEEKDAY_SHORT } from "@/lib/schedule-engine";

/** Botões Seg…Dom para marcar os dias trabalhados. */
export function WeekdayPicker({ value, onChange, label = "Dias trabalhados" }: { value: number[]; onChange: (v: number[]) => void; label?: string }) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="field col-span-full">
      <label>{label}</label>
      <div className="weekday-picker" role="group" aria-label={label}>
        {order.map((d) => {
          const on = value.includes(d);
          return <button type="button" key={d} aria-pressed={on} className={on ? "on" : ""}
            onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())}>{WEEKDAY_SHORT[d]}</button>;
        })}
      </div>
    </div>
  );
}
