import { parseDoc } from "../core/outline";

self.onmessage = ({ data }: MessageEvent<string[]>) =>
  self.postMessage(
    data.map((text) => {
      try {
        return parseDoc(text);
      } catch {
        return null;
      }
    }),
  );
