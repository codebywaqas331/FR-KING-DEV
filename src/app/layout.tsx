import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./../styles.css";
import "./../animations.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#001719",
};

export const metadata: Metadata = {
  title: "FR Jenu Bot — Trading Intelligence Terminal",
  description: "FR Jenu Bot — live signals, license activation and admin control.",
  applicationName: "FR Jenu Bot",
  icons: {
    icon: "/fr-jenu-bot.webp",
    apple: "/apple-touch-icon-180x180.png",
  },
  manifest: "/manifest.json",
  openGraph: {
    title: "FR Jenu Bot — Trading Intelligence Terminal",
    description: "FR Jenu Bot — live signals, license activation and admin control.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <meta name="theme-color" content="#020912" />
        <meta name="color-scheme" content="dark" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;600&family=Inter:wght@400;500;600;700&family=Oxanium:wght@700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
