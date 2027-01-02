import { useEffect, useLayoutEffect, useRef, useState } from "react";

interface Entry<View> {
  view: View;
  scroll: number;
  /** Shows something that no longer exists, and is passed over. */
  gone?: boolean;
}

interface Options<View> {
  /** Whether going from one to the other is not worth an entry of its own. */
  same: (a: View, b: View) => boolean;
  /** The view as it is returned to, without what should only happen the first time. */
  again: (view: View) => View;
  fallback: View;
  /** Another entry is about to be shown. */
  leave: () => void;
}

/**
 * The views shown so far, kept in step with the web view's history, which is also what Android's back
 * button moves through.
 */
export function useViewHistory<View>(options: Options<View>) {
  const [view, setView] = useState(options.fallback);
  // Tells these entries from those left behind by a graph that was open before.
  const [session] = useState(() => Math.random().toString(36).slice(2));
  const entries = useRef<Entry<View>[]>([{ view: options.fallback, scroll: 0 }]);
  const index = useRef(0);
  const scroll = useRef<number | null>(null);
  const latest = useRef(options);
  latest.current = options;

  useLayoutEffect(() => {
    if (scroll.current !== null) window.scrollTo(0, scroll.current);
    scroll.current = null;
  }, [view]);

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    window.history.replaceState({ session, index: 0 }, "");
    const pop = ({ state }: PopStateEvent) => {
      if (state?.session !== session) return window.history.back();
      const by = Math.sign(state.index - index.current);
      const entry = entries.current[state.index];
      if (!by || !entry) return;
      const { leave, again, fallback } = latest.current;
      // Not when passing over an entry, as the view on screen is then not the one at `index`.
      if (!entries.current[index.current].gone) entries.current[index.current].scroll = window.scrollY;
      index.current = state.index;
      if (entry.gone && entries.current[state.index + by]) return window.history.go(by);
      leave();
      scroll.current = entry.gone ? 0 : entry.scroll;
      setView(again(entry.gone ? fallback : entry.view));
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [session]);

  const go = (next: View) => {
    const entry = entries.current[index.current];
    if (entry.gone || latest.current.same(entry.view, next)) {
      entries.current[index.current] = { view: next, scroll: 0 };
    } else {
      entry.scroll = window.scrollY;
      entries.current.splice(++index.current, Infinity, { view: next, scroll: 0 });
      window.history.pushState({ session, index: index.current }, "");
    }
    setView(next);
    window.scrollTo(0, 0);
  };

  return {
    view,
    go,
    canGoBack: index.current > 0,
    canGoForward: index.current < entries.current.length - 1,
    back: () => window.history.back(),
    forward: () => window.history.forward(),
    /** Passes over the entries that match from now on. */
    forget: (gone: (view: View) => boolean) => {
      for (const entry of entries.current) if (gone(entry.view)) entry.gone = true;
    },
    rewrite: (change: (view: View) => View) => {
      for (const entry of entries.current) entry.view = change(entry.view);
    },
  };
}
