import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from "next/font/google";
import "./globals.css";

// Chosen because 0/O and 1/l/I stay distinct in bitstrings and passwords.
const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  display: "swap",
  adjustFontFallback: false, // Next has no override metrics for this family.
  variable: "--font-atkinson",
});
const atkinsonMono = Atkinson_Hyperlegible_Mono({
  subsets: ["latin"],
  display: "swap",
  adjustFontFallback: false, // Next has no override metrics for this family.
  variable: "--font-atkinson-mono",
});

export const metadata: Metadata = {
  title: "Quantum Cracker (q-cracker) | Grover vs. Classical Search (toy oracle)",
  description:
    "Interactive quantum computing & cybersecurity simulator racing Grover search against classical search for the preimage of a toy permutation, counted in hash queries. Not SHA-256.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${atkinson.variable} ${atkinsonMono.variable}`}>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
