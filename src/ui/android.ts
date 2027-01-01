declare global {
  interface Window {
    /** Provided by MainActivity on Android. */
    PlainseqAndroid?: {
      setBarColor(color: string, dark: boolean): void;
      canUpdate(): boolean;
      canInstall(): boolean;
      allowInstall(): void;
      checkForUpdate(): void;
      downloadUpdate(version: string): void;
      installUpdate(): void;
    };
  }
}

/** Matches the Android system bars to the page. */
export function paintSystemBars(dark: boolean) {
  // The computed color is always rgb(), whatever the palette is written in. Android needs hex.
  const channels = getComputedStyle(document.body).backgroundColor.match(/\d+/g)!.slice(0, 3);
  const hex = channels.map((c) => Number(c).toString(16).padStart(2, "0")).join("");
  window.PlainseqAndroid?.setBarColor(`#${hex}`, dark);
}
