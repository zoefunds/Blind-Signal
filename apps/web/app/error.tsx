"use client";
import { ErrorBox, PageTitle } from "@/components/ui";
export default function PageError({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <>
      <PageTitle
        eyebrow="Recoverable error"
        title="Let’s get you back on track"
        description="Your wallet and on-chain funds are unaffected by this page error."
      />
      <ErrorBox
        error={
          new Error(
            "The page could not load. Retry, or check network status in the explorer.",
          )
        }
        retry={reset}
      />
    </>
  );
}
