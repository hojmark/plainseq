import type { Doc } from "../core/outline";
import type { Parser } from "../core/graph";

/** Parses batches of files on other cores. A batch that fails comes back empty, for the caller to parse. */
export function parsePool(size = Math.min(4, Math.max(1, (navigator.hardwareConcurrency ?? 2) - 1))): Parser {
  interface Job {
    texts: string[];
    done: (docs: (Doc | null)[]) => void;
  }
  const queue: Job[] = [];
  const workers = new Set<Worker>();
  const idle: Worker[] = [];
  const running = new Map<Worker, Job>();

  const next = () => {
    if (!workers.size) return queue.splice(0).forEach((job) => job.done([]));
    while (idle.length && queue.length) {
      const worker = idle.pop()!;
      const job = queue.shift()!;
      running.set(worker, job);
      worker.postMessage(job.texts);
    }
  };

  for (let i = 0; i < size; i++) {
    try {
      const worker = new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }) => {
        running.get(worker)?.done(data);
        running.delete(worker);
        idle.push(worker);
        next();
      };
      worker.onerror = () => {
        running.get(worker)?.done([]);
        running.delete(worker);
        workers.delete(worker);
        worker.terminate();
        next();
      };
      workers.add(worker);
      idle.push(worker);
    } catch (error) {
      console.warn("Could not start a parse worker", error);
    }
  }

  return {
    parse: (texts) =>
      new Promise((done) => {
        queue.push({ texts, done });
        next();
      }),
    close: () => workers.forEach((worker) => worker.terminate()),
  };
}
