import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import "./globals.css";

const grotesk = Schibsted_Grotesk({ variable: "--font-grotesk", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Music Expander",
  authors: [{ name: "Akshay Maru", url: "https://akshaymaru.xyz" }],
  description: "Split any song into vocals and instruments, hear it octave by octave, and get the chord sheet.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${grotesk.variable} antialiased`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
