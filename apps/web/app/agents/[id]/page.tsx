import { notFound } from "next/navigation";
import { VaultDetail } from "@/components/agents";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[1-9][0-9]{0,19}$/.test(id)) notFound();
  return <VaultDetail id={id} />;
}
