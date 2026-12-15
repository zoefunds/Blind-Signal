import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/session";
import { Shell } from "@/components/shell";
export const metadata: Metadata = {
  metadataBase: new URL("https://blind-signal.vercel.app"),
  title: {
    default: "BlindSignal — Buy answers. Not data.",
    template: "%s · BlindSignal",
  },
  description:
    "Purchase cryptographically verified answers from private datasets. Real proof-conditioned USDC settlement on Stellar Testnet.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
