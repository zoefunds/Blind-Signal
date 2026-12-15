import { Empty } from "@/components/ui";
export default function NotFound() {
  return (
    <Empty
      title="This signal isn’t here"
      href="/marketplace"
      label="Explore marketplace"
    >
      The page may have moved, or the address is incorrect.
    </Empty>
  );
}
