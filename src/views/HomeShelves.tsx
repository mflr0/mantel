import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Cover } from "../components/Cover";
import { useHints } from "../components/Hints";
import { useHandler, useScrollFocus } from "../hooks";
import { t } from "../i18n";
import { Layer, useInput } from "../input";
import { isGame, rescan, useStore } from "../store";
import type { Game, Source } from "../types";
import { SOURCE_NAME } from "../util";
import { activate, EmptyHome, HeroLayer, hubHints, hubInput, LIBRARY_KEY, LibraryCard, openLibrary, useFollowInstall, useHub, useInstalledCount, useOnItsWay, useShowGame } from "./HomeParts";

/** Games on a row; the rest are in the library. */
const ROW_SIZE = 18;
const RECENT = "recent";
/** Room in rem above the focused row's title, clear of the fade at the top of the rows; mirrors .home-rows. */
const ROW_TOP = 1.2;

interface Row {
  id: string;
  /** English source, shown through t(). */
  title: string;
  games: Game[];
  /** Ends with the library card. */
  library: boolean;
  /** Every game on it comes from one store, so the covers don't need to say which. */
  store: boolean;
}

/** Played most recently first, then the newest installs. */
const byPlay = (a: Game, b: Game) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || (b.addedAt ?? 0) - (a.addedAt ?? 0);

/**
 * Recent games (on their way, just installed, then played), favorites, then each store's games.
 * A game shows in every row it belongs to. Recent is always there, as the library card ends it;
 * other rows with nothing on them are left out.
 */
function homeRows(games: Game[], onItsWay: { list: Game[]; busy: Set<string> }, justInstalled: string[]): Row[] {
  const visible = games.filter((g) => !g.hidden && g.installed && isGame(g));
  const fresh = justInstalled.flatMap((id) => visible.filter((g) => g.id === id && !g.lastPlayed));
  const played = visible.filter((g) => g.lastPlayed).sort(byPlay);
  const recent = [...onItsWay.list, ...[...new Set([...fresh, ...played])].filter((g) => !onItsWay.busy.has(g.id))];
  const rows: Row[] = [{ id: RECENT, title: "Recent", games: recent.slice(0, ROW_SIZE), library: true, store: false }];
  const favorites = visible.filter((g) => g.favorite).sort(byPlay);
  if (favorites.length) rows.push({ id: "fav", title: "Favorites", games: favorites.slice(0, ROW_SIZE), library: false, store: false });
  for (const s of Object.keys(SOURCE_NAME) as Source[]) {
    const own = visible.filter((g) => g.source === s).sort(byPlay);
    if (own.length) rows.push({ id: s, title: SOURCE_NAME[s], games: own.slice(0, ROW_SIZE), library: false, store: true });
  }
  return rows;
}

/** Where focus is on a row: the game it was on, or the same place when that game left the row. */
type Spot = { key: string; at: number };
const tilesOf = (row: Row) => row.games.length + (row.library ? 1 : 0);
const keyAt = (row: Row, n: number) => (n >= row.games.length ? LIBRARY_KEY : row.games[n].id);
function colOf(row: Row, spot: Spot | undefined, key = spot?.key) {
  const found = key === LIBRARY_KEY ? (row.library ? row.games.length : -1) : row.games.findIndex((g) => g.id === key);
  return found >= 0 ? found : Math.min(spot?.at ?? 0, tilesOf(row) - 1);
}

const ShelfRow = memo(function ShelfRow({
  row,
  focused,
  current,
  col,
  total,
  runningIds,
  onPick,
}: {
  row: Row;
  /** The controller is on this row. */
  focused: boolean;
  /** The hero shows this row's game. */
  current: boolean;
  col: number;
  total: number;
  runningIds: string;
  onPick: (row: string, n: number) => void;
}) {
  const rail = useRef<HTMLDivElement>(null);
  useScrollFocus(rail, `${focused}:${col}`, { axis: "x" });
  const pickCover = useHandler((g: Game) => onPick(row.id, row.games.indexOf(g)));
  const running = runningIds.split(",");
  return (
    <section className={`home-row ${current ? "is-current" : ""}`}>
      <h2 className="home-row-title">{t(row.title)}</h2>
      <div className="home-rail" ref={rail}>
        {row.games.map((g, n) => (
          <Cover
            key={g.id}
            game={g}
            focused={focused && n === col}
            running={running.includes(g.id)}
            storeMark={!row.store}
            className={current && n === col ? "is-current" : ""}
            lazy={n > 8}
            onClick={pickCover}
          />
        ))}
        {row.library && <LibraryCard count={total} focused={focused && col === row.games.length} onClick={() => onPick(row.id, row.games.length)} />}
      </div>
    </section>
  );
});

/** A compact hero over rows of games: recent, favorites, then one per store. */
export function HomeShelves({ active }: { active: boolean }) {
  const games = useStore((s) => s.games);
  const loaded = useStore((s) => s.loaded);
  const runningIds = useStore((s) => s.running.map((r) => r.id).join());
  const justInstalled = useStore((s) => s.justInstalled);
  const onItsWay = useOnItsWay();
  const rows = useMemo(() => homeRows(games, onItsWay, justInstalled), [games, onItsWay, justInstalled]);
  const total = useInstalledCount();
  const empty = !total && !onItsWay.list.length;

  // Focus follows rows and games, not slots: rows come and go, and reorder when something gets played.
  const [at, setAt] = useState<Spot>({ key: RECENT, at: 0 });
  const [spots, setSpots] = useState<Record<string, Spot>>({});
  const [zone, setZone] = useState<"rows" | "hub">("rows");
  const [dir, setDir] = useState<"l" | "r" | "u" | "d">("r");

  const found = rows.findIndex((row) => row.id === at.key);
  const r = found >= 0 ? found : Math.min(at.at, rows.length - 1);
  const row = rows[r];
  const spot = spots[row.id];
  const followed = useFollowInstall(spot?.key ?? null, row.games);
  const c = colOf(row, spot, followed ?? undefined);
  const game: Game | undefined = row.games[c];
  const hub = useHub(game);
  useShowGame(active, game);

  // The row in focus comes up under the hero, title and all, with the next one below it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(".home-row.is-current");
    if (!box.current || !el) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    box.current.scrollTo({ top: Math.max(0, el.offsetTop - ROW_TOP * rem), behavior: "smooth" });
  }, [r, rows.length]);

  const toRow = (n: number) => setAt({ key: rows[n].id, at: n });
  const toCol = (target: Row, n: number) => setSpots((s) => ({ ...s, [target.id]: { key: keyAt(target, n), at: n } }));
  // Where focus is as of the last move, ahead of the render: presses can come faster than renders.
  const now = useRef({ r, c });
  now.current = { r, c };
  const moveCol = (d: number) => {
    const target = rows[now.current.r];
    const next = now.current.c + d;
    if (next < 0 || next >= tilesOf(target)) return "edge" as const;
    now.current = { r: now.current.r, c: next };
    setDir(d > 0 ? "r" : "l");
    toCol(target, next);
  };
  const moveRow = (n: number) => {
    if (n < 0 || n >= rows.length) return "edge" as const;
    setDir(n > now.current.r ? "d" : "u");
    now.current = { r: n, c: colOf(rows[n], spots[rows[n].id]) };
    toRow(n);
  };
  const pick = useHandler((id: string, n: number) => {
    const k = rows.findIndex((x) => x.id === id);
    if (k < 0 || n < 0) return;
    if (k === r && n === c && zone === "rows") return row.games[n] ? activate(row.games[n]) : openLibrary();
    setZone("rows");
    setDir(k === r ? (n > c ? "r" : "l") : k > r ? "d" : "u");
    toRow(k);
    toCol(rows[k], n);
  });

  useInput(
    (a) => {
      if (empty) {
        if (a === "a") return void rescan();
        return false;
      }
      if (zone === "hub") return hubInput(a, hub, () => setZone("rows"));
      switch (a) {
        case "left":
          return moveCol(-1);
        case "right":
          return moveCol(1);
        case "up":
          if (now.current.r > 0) return moveRow(now.current.r - 1);
          if (!rows[0].games[now.current.c]) return "edge";
          hub.setBtn(0);
          return setZone("hub");
        case "down":
          return moveRow(now.current.r + 1);
        case "b":
          // Back up to the top, where the newest games are.
          return now.current.r === 0 ? false : moveRow(0);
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
  useHints(hubHints(empty, hub, zone === "hub", zone === "rows" && r > 0), Layer.view, active);

  if (loaded && empty) return <EmptyHome />;

  return (
    <main className={`home zone-${zone}`} data-layout="shelves">
      <HeroLayer
        hub={hub}
        inHub={zone === "hub"}
        compact
        onPress={(b) => {
          setZone("hub");
          hub.setBtn(hub.buttons.indexOf(b));
          hub.press(b);
        }}
      />
      <div className="home-rows" ref={box} data-dir={dir}>
        {rows.map((x, n) => (
          <ShelfRow
            key={x.id}
            row={x}
            focused={n === r && zone === "rows"}
            current={n === r}
            col={n === r ? c : colOf(x, spots[x.id])}
            total={total}
            runningIds={runningIds}
            onPick={pick}
          />
        ))}
      </div>
    </main>
  );
}
