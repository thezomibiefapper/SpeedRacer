"use client";

import { useState } from "react";
import { CARS_BY_ID, clampColorIndex } from "@/lib/cars";
import type { LeaderRow, PersonalStats, RankRow, SiteStats } from "@/lib/leaderboard";

type Props = {
  allTime: LeaderRow[];
  weekly: LeaderRow[];
  rankers: RankRow[];
  stats: SiteStats;
  account: { displayName: string; handle: string; avatarUrl: string | null } | null;
  personal: PersonalStats | null;
  onFirstRun: () => void;
};

type Tab = "speed" | "weekly" | "winners";

const TABS: { id: Tab; label: string; note: string }[] = [
  { id: "speed", label: "All-time speed", note: "Fastest verified finishes recorded" },
  { id: "weekly", label: "This week", note: "Last 7 days of racing" },
  { id: "winners", label: "Top winners", note: "Ranked by first-place finishes" },
];

export default function Leaderboard({ allTime, weekly, rankers, stats, account, personal, onFirstRun }: Props) {
  const [tab, setTab] = useState<Tab>("speed");
  const activeTab = TABS.find((t) => t.id === tab) ?? TABS[0];
  const rows = tab === "speed" ? allTime : weekly;

  return (
    <div>
      {account && personal ? (
        <div className="panel mt-8 flex flex-col gap-4 rounded-2xl px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            {account.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-11 w-11 rounded-xl border border-white/15 object-cover"
                width={44}
                height={44}
              />
            ) : (
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-heat to-ember font-brand text-lg font-bold text-black">
                {account.displayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div>
              <p className="text-base font-semibold text-white">
                {account.displayName} <span className="text-sm font-normal text-white/45">@{account.handle}</span>
              </p>
              <p className="text-xs font-medium text-white/55 tabular-nums">
                World Rank #{personal.rank} · {personal.races} run{personal.races === 1 ? "" : "s"} logged
              </p>
            </div>
          </div>
          <div className="grid flex-1 grid-cols-3 gap-3 sm:max-w-md">
            {[
              { label: "Best WPM", value: personal.bestWpm },
              { label: "Wins", value: personal.wins },
              { label: "Best Acc", value: `${personal.bestAccuracy}%` },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-center">
                <p className="font-brand text-xl font-bold leading-none text-white tabular-nums">{item.value}</p>
                <p className="mt-1 text-xs text-white/50">{item.label}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Clean segmented filter tabs */}
      <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-pressed={tab === item.id}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold transition ${
                tab === item.id
                  ? "bg-heat text-black shadow-[0_6px_22px_-6px_rgba(255,45,122,0.85)]"
                  : "text-white/65 hover:bg-white/[0.05] hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="hidden text-xs font-medium text-white/45 lg:block">{activeTab.note}</span>
      </div>

      {tab === "winners" ? (
        rankers.length === 0 ? (
          <EmptyBoard onFirstRun={onFirstRun} stats={stats} />
        ) : (
          <div className="panel mt-4 overflow-hidden rounded-2xl">
            <div className="hidden grid-cols-[64px_minmax(0,1.5fr)_90px_90px_104px_100px] gap-3 border-b border-white/10 px-5 py-3.5 text-xs font-semibold text-white/50 sm:grid">
              <span>Rank</span>
              <span>Driver</span>
              <span className="text-right">Wins</span>
              <span className="text-right">Runs</span>
              <span className="text-right">Best WPM</span>
              <span className="text-right">Accuracy</span>
            </div>
            <ul>
              {rankers.map((row, index) => (
                <li
                  key={row.handle}
                  className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/6 px-5 py-3.5 transition hover:bg-white/[0.02] last:border-b-0 sm:grid-cols-[64px_minmax(0,1.5fr)_90px_90px_104px_100px]"
                >
                  <span
                    className={`font-brand text-xl font-bold leading-none tabular-nums ${
                      index === 0 ? "text-gold" : index === 1 ? "text-white/90" : index === 2 ? "text-ember" : "text-white/45"
                    }`}
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-white/12 bg-white/[0.04] font-brand text-sm font-bold text-white/75">
                      {row.avatarUrl ? (
                        <img
                          src={row.avatarUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                          width={36}
                          height={36}
                        />
                      ) : (
                        row.name.slice(0, 1).toUpperCase()
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-white">{row.name}</span>
                      <span className="block truncate text-xs text-white/45">@{row.handle}</span>
                    </span>
                  </span>
                  <span className="text-right font-brand text-xl font-bold leading-none text-heat tabular-nums">{row.wins}</span>
                  <span className="hidden text-right font-brand text-lg font-semibold leading-none text-white/75 tabular-nums sm:block">
                    {row.races}
                  </span>
                  <span className="hidden text-right font-brand text-lg font-bold leading-none text-white tabular-nums sm:block">
                    {row.bestWpm}
                  </span>
                  <span className="hidden text-right font-brand text-base font-semibold leading-none text-white/65 tabular-nums sm:block">
                    {row.avgAccuracy}%
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : rows.length === 0 ? (
        <EmptyBoard onFirstRun={onFirstRun} stats={stats} />
      ) : (
        <div className="panel mt-4 overflow-hidden rounded-2xl">
          <div className="hidden grid-cols-[64px_minmax(0,1.6fr)_minmax(0,1fr)_96px_96px_96px] gap-3 border-b border-white/10 px-5 py-3.5 text-xs font-semibold text-white/50 sm:grid">
            <span>Pos</span>
            <span>Driver</span>
            <span>Mode</span>
            <span className="text-right">Speed</span>
            <span className="text-right">Accuracy</span>
            <span className="text-right">Recorded</span>
          </div>
          <ul>
            {rows.map((row, index) => (
              <SpeedRow key={row.id} row={row} rank={index + 1} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function EmptyBoard({ onFirstRun, stats }: { onFirstRun: () => void; stats: SiteStats }) {
  return (
    <div className="panel mt-4 flex flex-col items-center gap-4 rounded-2xl px-6 py-14 text-center">
      <span className="font-brand text-5xl font-bold leading-none text-white/15">P1</span>
      <p className="max-w-md text-sm leading-relaxed text-white/65">
        {stats.totalRaces === 0
          ? "Nobody has crossed the finish line yet. Take a run and claim the first spot on the board."
          : "No runs recorded in this window yet. Complete a sprint to post your time."}
      </p>
      <span className="neon-aura-heat">
        <button type="button" onClick={onFirstRun} className="btn btn-heat">
          Log First Run
        </button>
      </span>
    </div>
  );
}

function SpeedRow({ row, rank }: { row: LeaderRow; rank: number }) {
  const car = CARS_BY_ID[row.carId];
  const colors = car?.colors ?? [];
  const accent = colors.length > 0 ? colors[clampColorIndex(row.carId, row.colorIndex)].accent : "#ff2d7a";
  const label = row.mode === "multiplayer" ? `PvP · P${row.place}/${row.racers}` : `Solo · ${row.difficulty ?? row.tier}`;

  return (
    <li className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/6 px-5 py-3.5 transition hover:bg-white/[0.02] last:border-b-0 sm:grid-cols-[64px_minmax(0,1.6fr)_minmax(0,1fr)_96px_96px_96px]">
      <span
        className={`font-brand text-xl font-bold leading-none tabular-nums ${
          rank === 1 ? "text-gold" : rank <= 3 ? "text-white" : "text-white/45"
        }`}
      >
        {String(rank).padStart(2, "0")}
      </span>
      <span className="flex min-w-0 items-center gap-3">
        <span className="h-7 w-1 shrink-0 rounded-full" style={{ backgroundColor: accent, boxShadow: `0 0 10px ${accent}` }} />
        <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-white/12 bg-white/[0.04] font-brand text-sm font-bold text-white/75">
          {row.avatarUrl ? (
            <img
              src={row.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              width={36}
              height={36}
            />
          ) : (
            row.name.slice(0, 1).toUpperCase()
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-white">{row.name}</span>
          <span className="block truncate text-xs text-white/50">
            {car ? `${car.brand} ${car.name}` : row.carId}
            {row.handle ? ` · @${row.handle}` : ""}
          </span>
        </span>
      </span>
      <span className={`hidden text-xs font-semibold capitalize sm:block ${row.mode === "multiplayer" ? "text-heat" : "text-ice"}`}>
        {label}
      </span>
      <span className="text-right tabular-nums">
        <span className="font-brand text-xl font-bold leading-none text-white">{row.wpm}</span>
        <span className="ml-1 text-xs font-medium text-white/45">WPM</span>
      </span>
      <span className="hidden text-right font-brand text-base font-semibold leading-none text-white/75 tabular-nums sm:block">
        {row.accuracy}%
      </span>
      <span className="hidden text-right text-xs text-white/45 sm:block">{row.when}</span>
    </li>
  );
}
