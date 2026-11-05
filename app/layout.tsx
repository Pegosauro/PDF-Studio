import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://pdf-studio-local.pegosauro.chatgpt.site"),
  title: "PDF Studio",
  description: "Editor PDF locale e installabile, utilizzabile anche offline.",
  manifest: "/editor/manifest.webmanifest",
  openGraph: {
    title: "PDF Studio",
    description: "Editor PDF locale e installabile, utilizzabile anche offline.",
    url: "https://pdf-studio-local.pegosauro.chatgpt.site",
    siteName: "PDF Studio",
    locale: "it_IT",
    type: "website",
    images: [
      {
        url: "https://pdf-studio-local.pegosauro.chatgpt.site/og.png",
        width: 1200,
        height: 630,
        alt: "PDF Studio — Editor PDF locale e offline",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "PDF Studio",
    description: "Editor PDF locale e installabile, utilizzabile anche offline.",
    images: ["https://pdf-studio-local.pegosauro.chatgpt.site/og.png"],
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="it">
      <body className="antialiased">{children}</body>
    </html>
  );
}
