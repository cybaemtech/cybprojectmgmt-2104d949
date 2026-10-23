import type { WorkItem } from "@/types/schema";

/** Return a user-facing validation error when a scheduled item falls outside its parent. */
export function getWorkItemDateError(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  parent: WorkItem | undefined,
): string | null {
  if (startDate && endDate && endDate < startDate) {
    return "Scheduled end date must be on or after the start date.";
  }
  if (!parent) return null;
  const parentStart = parent.startDate ? String(parent.startDate).slice(0, 10) : null;
  const parentEnd = parent.endDate ? String(parent.endDate).slice(0, 10) : null;
  if (parentStart && startDate && startDate < parentStart) {
    return `Start date must be on or after the parent item start date (${parentStart}).`;
  }
  if (parentStart && endDate && endDate < parentStart) {
    return `End date must be on or after the parent item start date (${parentStart}).`;
  }
  if (parentEnd && endDate && endDate > parentEnd) {
    return `End date must be on or before the parent item end date (${parentEnd}).`;
  }
  if (parentEnd && startDate && startDate > parentEnd) {
    return `Start date must be on or before the parent item end date (${parentEnd}).`;
  }
  return null;
}
