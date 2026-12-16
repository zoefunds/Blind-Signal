import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/session";
import { Shell } from "@/components/shell";
import { connection } from "next/server";
import { Inter } from "next/font/google";
const inter = Inter({subsets:["latin"],display:"swap",variable:"--font-inter"});
export const metadata: Metadata = {
  metadataBase: new URL("https://blind-signal.vercel.app"),
  title: {
    default: "BlindSignal — Buy answers. Not data.",
    template: "%s · BlindSignal",
  },
  description:
    "Purchase cryptographically verified answers from private datasets. Real proof-conditioned USDC settlement on Stellar Testnet.",
};
export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  await connection();
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
