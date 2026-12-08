"use client";

import { useEffect, useRef } from "react";

// Receives the documents the operating system opened AccessAI2 with — the
// right-click "Open with" route declared by file_handlers in the manifest.
//
// Only an installed Chromium app ever has launchQueue, so on every other
// browser this hook does nothing at all and costs one property read.

/** What the launch queue hands over. Only getFile() is needed here. */
type LaunchedFileHandle = { getFile: () => Promise<File> };
type LaunchParams = { files?: readonly LaunchedFileHandle[] };
type LaunchQueue = { setConsumer: (consumer: (params: LaunchParams) => void) => void };

export function useLaunchedFiles(onFiles: (files: File[]) => void) {
  // The consumer is registered once, but the callback it closes over is a new
  // function on every render. Keeping the latest in a ref means the launch
  // already sitting in the queue is not lost to a re-registration.
  const handler = useRef(onFiles);

  useEffect(() => {
    handler.current = onFiles;
  }, [onFiles]);

  useEffect(() => {
    const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
    if (!queue) return;

    queue.setConsumer((params) => {
      const handles = params.files ?? [];
      // The app is also launched with no file at all, from the Start menu.
      if (handles.length === 0) return;

      Promise.all(handles.map((handle) => handle.getFile()))
        .then((files) => handler.current(files))
        .catch((err) => {
          // The file was moved or deleted between the click and the handover.
          // The window is open and empty, which the person can see; there is
          // nothing to say about a file that is no longer there.
          console.error("[launch] could not read the opened file:", err);
        });
    });
  }, []);
}
