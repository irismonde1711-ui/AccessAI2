"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { LogoMark } from "@/components/ui/Logo";

type Lang = "en" | "fr";
type Platform = "ios" | "android" | "desktop";

// Chrome, Edge and Android browsers fire this when the app can be installed;
// holding on to it lets our own button open the browser's install prompt.
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const TEXT = {
  en: {
    title: "Install AccessAI2",
    intro: "Add AccessAI2 to your home screen. It opens full-screen like a normal app — no app store needed.",
    installed: "AccessAI2 is already installed on this device. Open it from your home screen.",
    installButton: "Install AccessAI2",
    installedNow: "Installed. You'll find AccessAI2 on your home screen.",
    yourDevice: "Your device",
    otherDevices: "Other devices",
    open: "Open AccessAI2",
    plans: "See plans",
    free: "Ten messages free, no card required.",
    platforms: { ios: "iPhone or iPad", android: "Android", desktop: "Computer" },
    steps: {
      ios: [
        "Open this page in Safari.",
        "Tap the Share button (the square with an arrow pointing up).",
        "Scroll down and tap “Add to Home Screen”.",
        "Tap “Add”. AccessAI2 now has its own icon on your home screen.",
      ],
      android: [
        "Open this page in Chrome.",
        "Tap “Install AccessAI2” above, or the ⋮ menu then “Install app” (or “Add to Home screen”).",
        "Tap “Install”. AccessAI2 now has its own icon on your home screen.",
      ],
      desktop: [
        "Open this page in Chrome or Edge.",
        "Click “Install AccessAI2” above, or the install icon at the right of the address bar.",
        "Click “Install”. AccessAI2 opens in its own window and appears with your apps.",
      ],
    },
    iosNotSafari: "On iPhone and iPad, installing works best from Safari. Copy this page's address and open it there.",
  },
  fr: {
    title: "Installer AccessAI2",
    intro: "Ajoutez AccessAI2 à votre écran d'accueil. L'application s'ouvre en plein écran comme une application classique — sans passer par un store.",
    installed: "AccessAI2 est déjà installée sur cet appareil. Ouvrez-la depuis votre écran d'accueil.",
    installButton: "Installer AccessAI2",
    installedNow: "Installée. AccessAI2 se trouve sur votre écran d'accueil.",
    yourDevice: "Votre appareil",
    otherDevices: "Autres appareils",
    open: "Ouvrir AccessAI2",
    plans: "Voir les offres",
    free: "Dix messages gratuits, sans carte bancaire.",
    platforms: { ios: "iPhone ou iPad", android: "Android", desktop: "Ordinateur" },
    steps: {
      ios: [
        "Ouvrez cette page dans Safari.",
        "Touchez le bouton Partager (le carré avec une flèche vers le haut).",
        "Faites défiler et touchez « Sur l'écran d'accueil ».",
        "Touchez « Ajouter ». AccessAI2 a maintenant son icône sur votre écran d'accueil.",
      ],
      android: [
        "Ouvrez cette page dans Chrome.",
        "Touchez « Installer AccessAI2 » ci-dessus, ou le menu ⋮ puis « Installer l'application » (ou « Ajouter à l'écran d'accueil »).",
        "Touchez « Installer ». AccessAI2 a maintenant son icône sur votre écran d'accueil.",
      ],
      desktop: [
        "Ouvrez cette page dans Chrome ou Edge.",
        "Cliquez sur « Installer AccessAI2 » ci-dessus, ou sur l'icône d'installation à droite de la barre d'adresse.",
        "Cliquez sur « Installer ». AccessAI2 s'ouvre dans sa propre fenêtre et rejoint vos applications.",
      ],
    },
    iosNotSafari: "Sur iPhone et iPad, l'installation fonctionne mieux depuis Safari. Copiez l'adresse de cette page et ouvrez-la dans Safari.",
  },
} as const;

type DeviceInfo = { platform: Platform; standalone: boolean; iosOtherBrowser: boolean; lang: Lang };

const detect = (): DeviceInfo => {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const platform: Platform = ios ? "ios" : /Android/i.test(ua) ? "android" : "desktop";
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const asked = new URLSearchParams(window.location.search).get("lang");
  const lang: Lang = asked === "fr" || asked === "en" ? asked : navigator.language?.toLowerCase().startsWith("fr") ? "fr" : "en";
  return { platform, standalone, iosOtherBrowser: ios && /CriOS|FxiOS|EdgiOS/i.test(ua), lang };
};

// Read once in the browser; the server render shows the generic page.
let cached: DeviceInfo | null = null;
const getDevice = () => (cached ??= detect());
const subscribe = () => () => {};

export function InstallGuide() {
  const device = useSyncExternalStore(subscribe, getDevice, () => null);
  const [langChoice, setLangChoice] = useState<Lang | null>(null);
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [justInstalled, setJustInstalled] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setJustInstalled(true);
      setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const lang: Lang = langChoice ?? device?.lang ?? "en";
  const t = TEXT[lang];
  const mine: Platform = device?.platform ?? "ios";
  const others = (["ios", "android", "desktop"] as Platform[]).filter((p) => p !== mine);

  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === "accepted") setJustInstalled(true);
    setPrompt(null);
  };

  return (
    <div className="min-h-screen bg-panel-grey dark:bg-navy-deeper">
      <header className="border-b border-black/5 bg-white dark:border-white/10 dark:bg-navy-deeper">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-5 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <LogoMark size={28} />
            <span className="font-display text-lg font-semibold text-navy-deeper dark:text-white">AccessAI2</span>
          </Link>
          <div role="group" aria-label="Language" className="flex rounded-lg border border-black/10 p-0.5 text-xs font-semibold dark:border-white/15">
            {(["en", "fr"] as Lang[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLangChoice(l)}
                aria-pressed={lang === l}
                className={`rounded-md px-2.5 py-1 ${lang === l ? "bg-navy-deeper text-white dark:bg-white dark:text-navy-deeper" : "text-muted-grey dark:text-white/60"}`}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-5 py-10">
        <h1 className="font-display text-3xl font-semibold text-navy-deeper dark:text-white">{t.title}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-navy-deeper/80 dark:text-white/70">{t.intro}</p>

        {device?.standalone || justInstalled ? (
          <p className="mt-6 rounded-xl bg-teal-light px-4 py-3 text-sm font-medium text-navy-deeper dark:bg-teal/15 dark:text-white">
            {justInstalled ? t.installedNow : t.installed}
          </p>
        ) : (
          prompt && (
            <button
              type="button"
              onClick={install}
              className="mt-6 w-full rounded-xl bg-teal px-5 py-3.5 text-base font-semibold text-white shadow-sm hover:brightness-95 sm:w-auto"
            >
              {t.installButton}
            </button>
          )
        )}

        <section className="mt-8 rounded-2xl border border-black/5 bg-white p-5 dark:border-white/10 dark:bg-white/5">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal">
            {device ? `${t.yourDevice} · ${t.platforms[mine]}` : t.platforms[mine]}
          </p>
          {mine === "ios" && device?.iosOtherBrowser && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{t.iosNotSafari}</p>
          )}
          <Steps steps={t.steps[mine]} />
        </section>

        <details className="mt-4 rounded-2xl border border-black/5 bg-white p-5 dark:border-white/10 dark:bg-white/5">
          <summary className="cursor-pointer text-sm font-semibold text-navy-deeper dark:text-white">{t.otherDevices}</summary>
          {others.map((p) => (
            <div key={p} className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-grey dark:text-white/50">{t.platforms[p]}</p>
              <Steps steps={t.steps[p]} />
            </div>
          ))}
        </details>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link href="/" className="rounded-xl bg-navy-deeper px-5 py-3 text-center text-sm font-semibold text-white hover:bg-navy-dark dark:bg-white dark:text-navy-deeper">
            {t.open}
          </Link>
          <Link href="/pricing" className="rounded-xl border border-navy-deeper/15 bg-white px-5 py-3 text-center text-sm font-semibold text-navy-deeper hover:bg-panel-grey dark:border-white/20 dark:bg-transparent dark:text-white">
            {t.plans}
          </Link>
        </div>
        <p className="mt-3 text-sm text-muted-grey dark:text-white/50">{t.free}</p>
      </main>
    </div>
  );
}

function Steps({ steps }: { steps: readonly string[] }) {
  return (
    <ol className="mt-4 space-y-3">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-3 text-[15px] leading-relaxed text-navy-deeper dark:text-white/80">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-deeper text-sm font-semibold text-white dark:bg-white dark:text-navy-deeper">
            {i + 1}
          </span>
          <span className="pt-0.5">{step}</span>
        </li>
      ))}
    </ol>
  );
}
