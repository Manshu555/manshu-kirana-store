import { createContext, useContext, useEffect, useState } from 'react';

const KEY = 'mks_visual_mode';

function readVisualMode() {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

const VisualModeContext = createContext({ visualMode: false, toggleVisualMode: () => {}, setVisualMode: () => {} });

export function VisualModeProvider({ children }) {
  const [visualMode, setVisualMode] = useState(readVisualMode);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, String(visualMode));
    } catch {
      /* ignore */
    }
  }, [visualMode]);

  const toggleVisualMode = () => setVisualMode((v) => !v);

  return (
    <VisualModeContext.Provider value={{ visualMode, setVisualMode, toggleVisualMode }}>
      {children}
    </VisualModeContext.Provider>
  );
}

export function useVisualMode() {
  return useContext(VisualModeContext);
}
