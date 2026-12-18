import { createContext, useContext } from 'react';

export const JalrakshakContext = createContext(null);

export function useJalrakshakData() {
  const ctx = useContext(JalrakshakContext);
  if (!ctx) {
    throw new Error('useJalrakshakData must be used inside JalrakshakProvider');
  }
  return ctx;
}
