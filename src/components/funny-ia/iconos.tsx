import type { ReactNode } from "react";

export const ico = (d: string, size = 18, sw = 1.9): ReactNode => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
