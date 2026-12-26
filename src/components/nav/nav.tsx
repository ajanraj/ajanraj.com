import { useEffect, useState, type ComponentType, type CSSProperties } from "react";
import { Link, ScriptOnce, useLocation } from "@tanstack/react-router";
import { useFullViewOpen } from "@/components/painting/page-painting";
import { pageReady } from "@/components/painting/painting";
import { lightOf, useSceneSettings } from "@/components/painting/scene-settings";
import { PICK_BAR, pickedBar, type Bar } from "./bars";
import type { SceneProps } from "./scene";
import "./nav.css";

const tabs = [
  { name: "Home", href: "/" },
  { name: "Writing", href: "/writing" },
  { name: "Projects", href: "/projects" },
  { name: "Photos", href: "/photos" },
  { name: "Gear", href: "/gear" },
] as const;

const scenes = {
  meadow: () => import("./meadow"),
  sea: () => import("./sea"),
  train: () => import("./train"),
} satisfies Record<Bar, () => Promise<{ default: ComponentType<SceneProps> }>>;

/** The scene of the picked bar, once the page itself is there. */
function useScenery() {
  const [scenery, setScenery] = useState<{ Scene: ComponentType<SceneProps> } | null>(null);
  useEffect(() => {
    const bar = pickedBar();
    if (!bar) return;
    let gone = false;
    pageReady()
      .then(scenes[bar])
      .then((module) => {
        if (!gone) setScenery({ Scene: module.default });
      })
      // The names also work on a plain bar.
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);
  return scenery;
}

export default function Nav() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const active = tabs.findIndex(
    ({ href }) => pathname === href || (href !== "/" && pathname.startsWith(`${href}/`)),
  );
  const settings = useSceneSettings();
  const light = lightOf(settings.light);
  const fullView = useFullViewOpen();
  const scenery = useScenery();
  const place: CSSProperties & Record<"--active", number> = { "--active": active };
  return (
    <>
      <ScriptOnce>{PICK_BAR}</ScriptOnce>
      <div className="nav-shade pointer-events-none fixed inset-x-0 bottom-0 z-30 transition-opacity delay-100 duration-200 ease-out in-data-full-view:opacity-0 in-data-full-view:delay-0" />
      {/* w-screen includes the scrollbar, so the bar stays centered when one appears. */}
      <nav
        aria-label="Main"
        className="nav pointer-events-none fixed left-0 z-40 flex w-screen justify-center transition-opacity delay-100 duration-200 ease-out in-data-full-view:opacity-0 in-data-full-view:delay-0"
      >
        <div
          className="nav-bar pointer-events-auto"
          data-light={scenery ? light : undefined}
          data-weather={scenery ? settings.weather : undefined}
        >
          {scenery && (
            <scenery.Scene
              active={active}
              light={light}
              weather={settings.weather}
              paused={fullView}
            />
          )}
          <div className="nav-names" style={place}>
            {active >= 0 && <div className="nav-mark" />}
            <ul>
              {tabs.map(({ name, href }) => (
                <li key={href}>
                  <Link to={href} activeOptions={{ exact: href === "/", includeSearch: false }}>
                    <span>{name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </nav>
    </>
  );
}
