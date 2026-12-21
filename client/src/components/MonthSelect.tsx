import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@databricks/appkit-ui/react";
import { fmt } from "../lib/format";
import { useMonth } from "../lib/month";

export function MonthSelect() {
  const { month, setMonth, months } = useMonth();
  return (
    <Select value={month} onValueChange={setMonth}>
      <SelectTrigger className="w-44" aria-label="Pay month">
        <SelectValue placeholder="Pay month" />
      </SelectTrigger>
      <SelectContent>
        {months.map((m) => (
          <SelectItem key={m} value={m}>
            {fmt.month(m)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
