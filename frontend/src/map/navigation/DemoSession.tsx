import type { ReactNode } from 'react';

// Keep the shared tab layout compatible without storing a walk or changing mission state.
export function DemoSessionProvider({ children }: { children: ReactNode }) {
  return children;
}
