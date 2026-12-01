import type { Metadata } from "next";
import "./globals.css";
import { themeScript } from "./theme-script";
export const metadata: Metadata = {
  title: "Cutlist — Find your story. Make the cut.",
  description: "Find moments worth editing and build your story with a local drag-and-drop video editor.",
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }}/></head><body>{children}</body></html>;
}
