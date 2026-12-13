import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SyncDrive - Files",
  description: "Distributed one-direction file sync, backup, and archival storage",
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,300..500,0..1,0"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
