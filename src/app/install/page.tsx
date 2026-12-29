import type { Metadata } from "next";
import { InstallGuide } from "@/components/pwa/InstallGuide";

// The page a printed QR code opens: it shows the person holding the phone the
// exact taps to put AccessAI2 on their home screen, in English or French.
export const metadata: Metadata = {
  title: "Install the app",
  description:
    "Put AccessAI2 on your iPhone, iPad, Android phone or computer in a few taps — no app store needed.",
};

export default function InstallPage() {
  return <InstallGuide />;
}
