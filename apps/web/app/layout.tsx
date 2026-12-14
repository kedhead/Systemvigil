import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "System Vigil", template: "%s · System Vigil" },
  description: "Modern status pages with built-in uptime monitoring and alerts that fit your team.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
