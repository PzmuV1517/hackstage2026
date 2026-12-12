import { createContext, useState, type ReactNode } from 'react';
import { demoTime } from '../../api';
import type { Point } from '../MapGeometry';
import { exampleStart } from './WalkingGraph';

// Only the simulated position and route are shared between the two tabs.
type Session = {
  at: string;
  position: Point;
  active?: { id: string; remaining: number };
};
const initial: Session = { at: demoTime ?? '', position: exampleStart };
export const DemoSession = createContext(initial);
export const UpdateDemoSession = createContext<(next: Session) => void>(() => {});

export function DemoSessionProvider({ children }: { children: ReactNode }) {
  const [session, update] = useState(initial);
  return <UpdateDemoSession.Provider value={update}>
    <DemoSession.Provider value={session}>{children}</DemoSession.Provider>
  </UpdateDemoSession.Provider>;
}
