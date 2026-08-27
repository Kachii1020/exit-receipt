import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EXIT RECEIPT — Know the last safe moment",
  description:
    "Turn Japanese cancellation clauses into the last reachable action time before you buy.",
  icons: [{ rel: "icon", url: "/exit-mark.svg" }],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
