import { loadBoard } from "@/lib/leaderboard";
import { readSessionAccount } from "@/lib/auth";
import HomeClient from "@/components/HomeClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const account = await readSessionAccount();
  const board = await loadBoard(account?.handle ?? null);
  return (
    <HomeClient
      board={board}
      account={
        account
          ? {
              displayName: account.displayName,
              handle: account.handle,
              avatarUrl: account.avatarUrl,
            }
          : null
      }
    />
  );
}
