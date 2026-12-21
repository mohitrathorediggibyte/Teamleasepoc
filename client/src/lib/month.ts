import { useOutletContext } from "react-router";

export interface MonthContext {
  /** Selected pay month, "YYYY-MM-DD" (first of month). */
  month: string;
  setMonth: (month: string) => void;
  /** Available pay months, newest first. */
  months: string[];
}

export function useMonth(): MonthContext {
  return useOutletContext<MonthContext>();
}
