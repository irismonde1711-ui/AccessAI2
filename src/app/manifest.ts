import type { MetadataRoute } from "next";

// What the browser needs to install AccessAI2 as a desktop or phone app, and —
// through file_handlers — what lets Windows offer "Open with AccessAI2" on the
// documents people actually bring here. Without that, a contract has to be
// saved, the app opened, and the file found again through a picker.
//
// Every type listed here must also pass ALLOWED_TYPES in the composer, or the
// operating system will hand over a file the app then refuses.
export default function manifest(): MetadataRoute.Manifest {
  return {
    // A stable id keeps an already-installed copy updating in place rather
    // than appearing a second time in the Start menu.
    id: "/",
    name: "AccessAI2",
    short_name: "AccessAI2",
    description:
      "A professional assistant for governance, HR, finance, tax and ESG compliance work.",
    lang: "en",
    categories: ["business", "productivity", "utilities"],
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    background_color: "#00124A",
    theme_color: "#00124A",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Opening a second document should drop it into the window already open,
    // with its conversation and its signed-in session, not start a new one.
    launch_handler: { client_mode: "focus-existing" },
    file_handlers: [
      {
        action: "/",
        accept: {
          "application/pdf": [".pdf"],
          "application/msword": [".doc"],
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
          "application/vnd.ms-excel": [".xls"],
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
          "text/csv": [".csv"],
          "text/plain": [".txt"],
          "image/png": [".png"],
          "image/jpeg": [".jpg", ".jpeg"],
        },
      },
    ],
    shortcuts: [
      {
        name: "New conversation",
        short_name: "New chat",
        description: "Start a fresh conversation",
        url: "/",
      },
      {
        name: "Plans and pricing",
        short_name: "Pricing",
        description: "Compare the Guest, Free, Pro and Team plans",
        url: "/pricing",
      },
    ],
  };
}
