"use client";

import React, { createContext, useContext, useMemo, useState, useCallback } from "react";
import { DEFAULT_SECTION_VISIBILITY, type SectionVisibility } from "@/lib/storeSettings";

interface StoreSettingsContextValue {
  sections: SectionVisibility;
  setSections: (next: SectionVisibility) => void;
}

const StoreSettingsContext = createContext<StoreSettingsContextValue>({
  sections: DEFAULT_SECTION_VISIBILITY,
  setSections: () => {},
});

export function StoreSettingsProvider({
  initialSections,
  children,
}: {
  initialSections: SectionVisibility;
  children: React.ReactNode;
}) {
  const [sections, setSectionsState] = useState<SectionVisibility>(initialSections);

  const setSections = useCallback((next: SectionVisibility) => {
    setSectionsState(next);
  }, []);

  const value = useMemo(() => ({ sections, setSections }), [sections, setSections]);

  return <StoreSettingsContext.Provider value={value}>{children}</StoreSettingsContext.Provider>;
}

export function useStoreSettings() {
  return useContext(StoreSettingsContext);
}
