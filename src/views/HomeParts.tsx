import { AnimatePresence, motion, type Variants } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DOWNLOAD, Glyph, SourceIcon } from "../components/Glyph";
import { GameName } from "../components/GameName";
import type { Hint } from "../components/Hints";
import { Img } from "../components/Img";
import { AchievementsStat, InstallStat, Stat } from "../components/Stat";
import { t } from "../i18n";
import type { Action, Result } from "../input";
import { ease, useSettled } from "../motion";
import { askCancel, closeRunning, gamePassGames, isCatalog, isGame, launch, setFocus, setSelected, sourceLabel, toggleFavorite, useStore } from "../store";
import type { Game } from "../types";
import { hours, installLabel, lastPlayed, pressAgain, size } from "../util";

/** What every Home layout shares: the hero and its buttons, games on their way, the empty state. */

export const LIBRARY_KEY = "library";

export type Button = "play" | "quit" | "details" | "fav" | "progress" | "cancel";

/** A running game gets a close button beside Resume, so it closes from its own card. */
const buttonsFor = (game: Game | undefined, running: boolean): Button[] =>
  game && !game.installed ? ["progress", "cancel"] : running ? ["play", "quit", "details", "fav"] : ["play", "details", "fav"];

export const openLibrary = () => useStore.setState({ view: "library" });
/** A game still installing opens its page: there's nothing to launch yet. */
export const activate = (g: Game) => (g.installed ? launch(g) : useStore.setState({ detailsId: g.id }));

const isShown = (g: Game) => !g.hidden && g.installed && isGame(g);

/** How many games the library card counts. */
export function useInstalledCount() {
  const games = useStore((s) => s.games);
  return useMemo(() => games.filter(isShown).length, [games]);
}

/**
 * Games on their way, as tiles that fill up, and every id they go by: once a scan finds one in
 * the library, that copy takes its place.
 */
export function useOnItsWay() {
  const games = useStore((s) => s.games);
  const catalog = useStore((s) => s.catalog);
  // Just the ids: the progress itself ticks every moment, and only the tile and the hero show it.
  const installing = useStore((s) => Object.keys(s.installs).join());
  return useMemo(() => {
    const busy = new Set(installing.split(","));
    const list = [...gamePassGames(games, catalog.filter((g) => busy.has(g.id))), ...games.filter((g) => !g.installed && busy.has(g.id))];
    for (const g of list) busy.add(g.id);
    return { list, busy };
  }, [catalog, installing, games]);
}

/** A finished install's tile hands focus to the library's copy. */
export function useFollowInstall(key: string | null, shown: Game[]): string | null {
  const catalog = useStore((s) => s.catalog);
  const games = useStore((s) => s.games);
  return useMemo(() => {
    const from = catalog.find((g) => g.id === key);
    return from && !shown.some((g) => g.id === from.id) ? gamePassGames(games, [from])[0].id : key;
  }, [key, catalog, shown, games]);
}

/** The focused game is the selected one, and its art fills the background. */
export function useShowGame(active: boolean, game: Game | undefined) {
  useEffect(() => {
    if (!active) return;
    setSelected(game?.id ?? null);
    if (game) setFocus(game);
  }, [active, game]);
}

/** The hero's buttons for the focused game, and what pressing them does. */
export function useHub(game: Game | undefined) {
  const isRunning = useStore((s) => !!game && s.running.some((r) => r.id === game.id));
  const buttons = buttonsFor(game, isRunning);
  const onItsWay = !!game && !game.installed;
  const [btn, setBtn] = useState(0);
  // Closing asks twice: the first press turns the button into "Press A again", the second
  // closes the game, and the button says so until it's gone.
  const [armed, setArmed] = useState(false);
  const closing = useStore((s) => !!game && s.closing.includes(game.id));
  useEffect(() => setArmed(false), [game?.id, isRunning]);
  // Once the game is gone its button goes too: focus goes back to Play.
  useEffect(() => {
    if (!isRunning) setBtn(0);
  }, [isRunning]);

  const press = (b: Button) => {
    if (!game) return;
    if (b !== "quit") setArmed(false);
    if (b === "play") launch(game);
    if (b === "details" || b === "progress") useStore.setState({ detailsId: game.id });
    if (b === "fav") toggleFavorite(game);
    if (b === "cancel") askCancel(game);
    if (b === "quit") {
      if (closing) return;
      if (!armed) return setArmed(true);
      setArmed(false);
      closeRunning(game.id);
    }
  };
  return { game, isRunning, buttons, onItsWay, btn, setBtn, armed, setArmed, closing, press };
}
export type Hub = ReturnType<typeof useHub>;

/** The controller on the hero's buttons; `back` returns to the games. */
export function hubInput(a: Action, hub: Hub, back: () => void): Result {
  if (a !== "a") hub.setArmed(false);
  switch (a) {
    case "left":
      return hub.btn > 0 ? hub.setBtn(hub.btn - 1) : "edge";
    case "right":
      return hub.btn < hub.buttons.length - 1 ? hub.setBtn(hub.btn + 1) : "edge";
    case "down":
    case "b":
      return back();
    case "up":
      return "edge";
    case "a":
      hub.press(hub.buttons[hub.btn]);
      return hub.buttons[hub.btn] === "play" ? "silent" : undefined;
    case "y":
      return hub.press("details");
    case "x":
      return hub.onItsWay ? "edge" : hub.press("fav");
    default:
      return false;
  }
}

/** The hints for what's in focus: a game, the library card, or nothing at all. */
export function hubHints(empty: boolean, hub: Hub, inHub: boolean, back = false): Hint[] {
  const { game } = hub;
  const b: Hint[] = back ? [["b", "Back"]] : [];
  if (empty) return [["a", "Scan again"], ["menu", "Control center"]];
  if (!game) return [["a", "Open library"], ...b, ["view", "Search"], ["menu", "Control center"]];
  if (hub.onItsWay) return [["a", "Details"], ...b, ["view", "Search"], ["menu", "Control center"]];
  if (inHub && hub.buttons[hub.btn] === "quit")
    return hub.closing ? [["y", "Details"], ["menu", "Control center"]] : [["a", hub.armed ? "Confirm" : "Close game"], ["y", "Details"], ["menu", "Control center"]];
  return [["a", hub.isRunning ? "Resume" : "Play"], ["y", "Details"], ["x", game.favorite ? "Unfavorite" : "Favorite"], ...b, ["view", "Search"], ["menu", "Control center"]];
}

const heroVariants: Variants = {
  enter: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.045 } },
  exit: { opacity: 0, transition: { duration: 0.16 } },
};
const item: Variants = {
  enter: { opacity: 0, x: 28, filter: "blur(6px)" },
  show: { opacity: 1, x: 0, filter: "blur(0px)", transition: { duration: 0.55, ease } },
  exit: { opacity: 0, x: -16, transition: { duration: 0.16 } },
};

/** `compact` leaves the stats out, for layouts that give the screen to more games. */
function Hero({ game, running, focus, armed, compact, onPress }: { game: Game; running: boolean; focus: number | null; armed: boolean; compact: boolean; onPress: (b: Button) => void }) {
  const played = game.playtimeMinutes;
  const install = useStore((s) => s.installs[game.id]);
  const closing = useStore((s) => s.closing.includes(game.id));
  const buttons = buttonsFor(game, running);
  return (
    <motion.section className={`hero ${compact ? "is-compact" : ""}`} variants={heroVariants} initial="enter" animate="show" exit="exit">
      <motion.div className="hero-eyebrow" variants={item}>
        <SourceIcon source={game.source} />
        <span>{isCatalog(game) ? "PC Game Pass" : sourceLabel(game)}</span>
        {running && <span className="live"><span className="live-dot" />{t("Running")}</span>}
      </motion.div>
      <motion.div className="hero-title" variants={item}>
        <Img srcs={game.art.logo} className="hero-logo" trim fallback={<GameName name={game.name} />} />
      </motion.div>
      {!compact && (
        <motion.div className="hero-stats" variants={item}>
          {install ? (
            <InstallStat install={install} total={game.sizeBytes} />
          ) : (
            <>
              <Stat value={played ? hours(played) : "—"} unit={played ? (played >= 60 ? t("h") : t("min")) : undefined} label={t("Played")} />
              <Stat value={lastPlayed(game.lastPlayed, game.playtimeMinutes > 0)} label={t("Last played")} />
              {game.achievements && <AchievementsStat a={game.achievements} />}
              <Stat value={size(game.sizeBytes)} label={t("On disk")} />
            </>
          )}
        </motion.div>
      )}
      <motion.div className="hero-actions" variants={item}>
        {buttons.map((b, n) => (
          <button
            key={b}
            className={`btn ${b === "play" || b === "progress" ? "btn-play" : b === "quit" && (armed || closing) ? "btn-pill" : "btn-round"} ${b === "progress" ? "has-progress" : ""} ${(b === "cancel" && install?.state === "canceling") || (b === "quit" && closing) ? "is-busy" : ""} ${n === focus ? "is-focused" : ""} ${b === "fav" && game.favorite ? "is-on" : ""} ${b === "quit" && armed ? "is-armed" : ""}`}
            aria-label={b === "quit" ? t("Close game") : undefined}
            style={b === "progress" ? ({ "--progress": (install?.percent ?? 100) / 100 } as React.CSSProperties) : undefined}
            onClick={() => onPress(b)}
          >
            {b === "play" ? (
              <>
                <svg viewBox="0 0 24 24"><path d="M8 5.2v13.6L19 12z" /></svg>
                {running ? t("Resume") : t("Play")}
              </>
            ) : b === "progress" ? (
              <>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{DOWNLOAD}</svg>
                {install ? installLabel(install) : t("Installed")}
              </>
            ) : b === "cancel" || b === "quit" ? (
              <>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
                {b === "quit" && closing ? t("Closing…") : b === "quit" && armed ? pressAgain() : null}
              </>
            ) : b === "details" ? (
              <svg viewBox="0 0 24 24"><circle cx="5.5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="18.5" cy="12" r="1.7" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" className="star"><path d="M12 3.5l2.5 5.4 5.9.6-4.4 4 1.3 5.8L12 16.4l-5.3 2.9L8 13.5l-4.4-4 5.9-.6z" /></svg>
            )}
          </button>
        ))}
      </motion.div>
    </motion.section>
  );
}

/** The focused game's hero, following it a beat behind so a fast scroll doesn't flicker through them. */
export function HeroLayer({ hub, inHub, compact = false, onPress }: { hub: Hub; inHub: boolean; compact?: boolean; onPress: (b: Button) => void }) {
  const heroGame = useSettled(hub.game, 70);
  const running = useStore((s) => !!heroGame && s.running.some((r) => r.id === heroGame.id));
  // A game focused again while its hero is still fading out would get that same element back,
  // with its logo, stats and buttons stuck faded: every showing gets a key of its own.
  const showing = useRef<{ id: string | null; n: number }>({ id: null, n: 0 });
  if (heroGame && heroGame.id !== showing.current.id) showing.current = { id: heroGame.id, n: showing.current.n + 1 };
  return (
    <div className="hero-layer">
      <AnimatePresence mode="popLayout" initial={false}>
        {heroGame && (
          <Hero
            key={`${heroGame.id}:${showing.current.n}`}
            game={heroGame}
            running={running}
            focus={inHub ? hub.btn : null}
            armed={hub.armed}
            compact={compact}
            onPress={onPress}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export function LibraryCard({ count, focused, onClick }: { count: number; focused: boolean; onClick: () => void }) {
  return (
    <div className={`cover library-card ${focused ? "is-focused" : ""}`} onClick={onClick}>
      <div className="cover-frame">
        <div className="library-card-inner">
          <svg viewBox="0 0 24 24">
            <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
            <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
            <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
            <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
          </svg>
          <span className="library-card-count">{count}</span>
          <span className="library-card-label">{t("Game Library")}</span>
        </div>
      </div>
    </div>
  );
}

export function EmptyHome() {
  const scanning = useStore((s) => s.scanning);
  return (
    <main className="home">
      <div className="empty-state">
        <div className="eyebrow">{scanning ? t("Looking for games…") : t("Nothing here yet")}</div>
        <h1>{t("No games found")}</h1>
        <p>
          {t("Mantel reads your Steam, Epic Games, GOG, Xbox / Game Pass and Ubisoft Connect libraries. Install something in any of them, or add your own in Settings.")}
        </p>
        <span className="btn btn-play is-focused"><Glyph b="a" />{t("Scan again")}</span>
      </div>
    </main>
  );
}
