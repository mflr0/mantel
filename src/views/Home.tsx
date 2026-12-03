import { motion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { Cover } from "../components/Cover";
import { useHints } from "../components/Hints";
import { useSwipe } from "../hooks";
import { Layer, useInput } from "../input";
import { spring, useRem } from "../motion";
import { sound } from "../sound";
import { isGame, rescan, useStore } from "../store";
import type { Game } from "../types";
import { HomeShelves } from "./HomeShelves";
import { activate, EmptyHome, HeroLayer, hubHints, hubInput, LIBRARY_KEY, LibraryCard, openLibrary, useFollowInstall, useHub, useInstalledCount, useOnItsWay, useShowGame } from "./HomeParts";

const SHELF_SIZE = 18;
/** Card geometry in rem; mirrors .shelf .cover in CSS. */
const CARD_W = 10.2;
const GAP = 1.25;
const FOCUS_SCALE = 1.32;

/** What Mantel just installed, then recently played, favorites, and the newest installs. */
function shelf(games: Game[], justInstalled: string[]): Game[] {
  const visible = games.filter((g) => !g.hidden && g.installed && isGame(g));
  const installed = justInstalled.flatMap((id) => visible.filter((g) => g.id === id && !g.lastPlayed));
  const recent = visible.filter((g) => g.lastPlayed).sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0));
  const favs = visible.filter((g) => g.favorite);
  const fresh = [...visible].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0));
  return [...new Set([...installed, ...recent, ...favs, ...fresh])].slice(0, SHELF_SIZE);
}

/** Home, arranged the way the player picked in Settings. */
export function Home({ active }: { active: boolean }) {
  const layout = useStore((s) => s.settings?.layout);
  // A layout this version doesn't know, saved by a newer one, shows as the default.
  return layout === "shelves" ? <HomeShelves active={active} /> : <Stage active={active} />;
}

/** The big art with the focused game's logo, stats and buttons, over one shelf of games. */
function Stage({ active }: { active: boolean }) {
  const games = useStore((s) => s.games);
  const loaded = useStore((s) => s.loaded);
  const running = useStore((s) => s.running);
  const justInstalled = useStore((s) => s.justInstalled);
  const onItsWay = useOnItsWay();
  // Games on their way open the shelf.
  const list = useMemo(() => [...onItsWay.list, ...shelf(games, justInstalled).filter((g) => !onItsWay.busy.has(g.id))], [onItsWay, games, justInstalled]);
  const total = useInstalledCount();
  const rem = useRem();

  // Focus follows a game, not a slot: the shelf reorders when something gets played.
  const [wantKey, setFocusKey] = useState<string | null>(null);
  const focusKey = useFollowInstall(wantKey, list);
  const [dir, setDir] = useState(1);
  const [zone, setZone] = useState<"rail" | "hub">("rail");

  const keyAt = (i: number) => (i >= list.length ? LIBRARY_KEY : list[i].id);
  const found = focusKey === LIBRARY_KEY ? list.length : list.findIndex((g) => g.id === focusKey);
  const c = found >= 0 ? found : 0; // list.length = the library card
  const game: Game | undefined = list[c];
  const hub = useHub(game);
  useShowGame(active, game);

  // The card in focus as of the last move, ahead of the render: one drag can move several.
  const at = useRef(c);
  at.current = c;
  const move = (d: number) => {
    const next = at.current + d;
    if (next < 0 || next > list.length) return "edge" as const;
    at.current = next;
    setDir(d);
    setFocusKey(keyAt(next));
  };
  // A finger or a mouse moves the shelf too: dragging it, or the wheel over it.
  const swipe = useSwipe((d) => {
    setZone("rail");
    const moved = move(d) !== "edge";
    if (moved) sound.move();
    else sound.edge();
    return moved;
  }, (CARD_W + GAP) * rem * 0.6);

  useInput(
    (a) => {
      if (!list.length) {
        if (a === "a") return void rescan();
        return false;
      }
      if (zone === "hub") return hubInput(a, hub, () => setZone("rail"));
      switch (a) {
        case "left":
          return move(-1);
        case "right":
          return move(1);
        case "up":
          if (!game) return "edge";
          hub.setBtn(0);
          return setZone("hub");
        case "down":
          return "edge";
        case "a":
          if (!game) return openLibrary();
          activate(game);
          return hub.onItsWay ? undefined : "silent";
        case "y":
          return game ? hub.press("details") : "edge";
        case "x":
          return game && !hub.onItsWay ? hub.press("fav") : "edge";
        default:
          return false;
      }
    },
    Layer.view,
    active,
  );
  useHints(hubHints(!list.length, hub, zone === "hub"), Layer.view, active);

  if (loaded && !list.length) return <EmptyHome />;

  // The focused card sits first, under the hero; the edge of the previous one peeks in from the left.
  const step = (CARD_W + GAP) * rem;
  const extra = CARD_W * (FOCUS_SCALE - 1) * rem;
  const xOf = (i: number) => (i - c) * step + (i > c ? extra : 0);

  return (
    <main className={`home zone-${zone}`} data-layout="stage">
      <HeroLayer
        hub={hub}
        inHub={zone === "hub"}
        onPress={(b) => {
          setZone("hub");
          hub.setBtn(hub.buttons.indexOf(b));
          hub.press(b);
        }}
      />

      <div className="shelf" data-dir={dir > 0 ? "r" : "l"} {...swipe}>
        <motion.div className="shelf-glow" animate={{ x: 0 }} transition={spring.rail} />
        {[...list, null].map((g, i) => {
          const focused = i === c;
          // Only the edge of the previous card shows, dimmed, so the shelf shows it goes on that way.
          const peek = i === c - 1;
          const hidden = i < c - 1 || xOf(i) > 125 * rem;
          const opacity = hidden ? 0 : peek ? (zone === "hub" ? 0.2 : 0.4) : zone === "hub" && !focused ? 0.45 : 1;
          return (
            <motion.div
              key={g?.id ?? "library"}
              className="shelf-slot"
              initial={false}
              animate={{ x: xOf(i), scale: focused ? FOCUS_SCALE : 1, opacity }}
              transition={spring.rail}
            >
              {g ? (
                <Cover
                  game={g}
                  focused={focused && zone === "rail"}
                  running={running.some((r) => r.id === g.id)}
                  className={focused ? "is-current" : ""}
                  lazy={i > 10}
                  onClick={() => {
                    setZone("rail");
                    if (focused) activate(g);
                    else {
                      setDir(i > c ? 1 : -1);
                      setFocusKey(keyAt(i));
                    }
                  }}
                />
              ) : (
                <LibraryCard count={total} focused={focused && zone === "rail"} onClick={openLibrary} />
              )}
            </motion.div>
          );
        })}
      </div>
    </main>
  );
}
