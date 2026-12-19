"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useAtlas } from "@/lib/atlas/runtime";
import { createLiveNavigation } from "@/lib/atlas/voice-pilot/live-destinations";

const ProjectVoice = dynamic(() =>
  import("./AtlasProjectVoice").then((m) => m.AtlasProjectVoice),
);
type Navigation = Pick<
  ReturnType<typeof createLiveNavigation>,
  "navigate" | "current"
>;
type LivePanel = {
  active: boolean;
  launch: () => void;
  navigation: Navigation;
};
const LiveContext = createContext<LivePanel | null>(null);
const unavailable: Navigation = {
  navigate: async () => false,
  current: () => ({ view: "unknown" }),
};

export function useLivePanel() {
  return useContext(LiveContext);
}

export function useLiveNavigation(): Navigation {
  return useLivePanel()?.navigation ?? unavailable;
}

// Unmount the independent browser narration while the Live microphone is in use.
export function HideDuringAtlasLive({ children }: { children: ReactNode }) {
  return useLivePanel()?.active ? null : <>{children}</>;
}

// This host belongs to the authenticated platform layout. Only the Atlas Home
// launcher has a route lifetime. The microphone, dialog and socket stay mounted.
export function AtlasLiveHost({
  children,
  projectSlugs,
}: {
  children: ReactNode;
  projectSlugs: string[] | null;
}) {
  const pathname = usePathname();
  const { openWorkspace, deactivate } = useAtlas();
  const [active, setActive] = useState(false);
  const [navigation] = useState(createLiveNavigation);
  useEffect(() => {
    if (active && projectSlugs)
      navigation.sync(pathname, projectSlugs, openWorkspace);
    else navigation.dispose();
  }, [active, navigation, pathname, projectSlugs, openWorkspace]);
  useEffect(() => () => navigation.dispose(), [navigation]);

  if (!projectSlugs) return <>{children}</>;
  function launch() {
    if (active) return;
    deactivate();
    setActive(true);
  }
  return (
    <LiveContext.Provider value={{ active, launch, navigation }}>
      {children}
      {active && (
        <ProjectVoice
          hosted
          gemini
          onActive={setActive}
          onOpenProject={(slug) => navigation.navigate("project", slug)}
        />
      )}
    </LiveContext.Provider>
  );
}
