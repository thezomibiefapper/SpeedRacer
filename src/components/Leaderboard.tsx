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
  { id: "speed", label: "All-time speed", note: "Fastest verified finishes ever recorded" },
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
          <div className="flex items-center gap-3">
            {account.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-11 w-11 rounded-full border border-white/15 object-cover"
                width={44}
                height={44}
              />
            ) : (
              <span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-heat to-ember font-brand text-lg font-bold text-black">
                {account.displayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div>
              <p className="text-sm font-semibold text-white">
                {account.displayName} <span className="text-white/35">@{account.handle}</span>
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">
                World rank #{personal.rank} · {personal.races} run{personal.races === 1 ? "" : "s"} logged
              </p>
            </div>
          </div>
          <div className="grid flex-1 grid-cols-3 gap-2 sm:max-w-md">
            {[
              { label: "Best wpm", value: personal.bestWpm },
              { label: "Wins", value: personal.wins },
              { label: "Best acc", value: `${personal.bestAccuracy}%` },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2 text-center">
                <p className="font-brand text-xl font-bold leading-none text-white">{item.value}</p>
                <p className="mt-1 text-[8px] font-semibold uppercase tracking-[0.18em] text-white/40">{item.label}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            aria-pressed={tab === item.id}
            className={`rounded-full border px-4 py-2 text-[10px] font-bold uppercase tracking-[0.2em] transition ${
              tab === item.id
                ? "border-heat/60 bg-heat/12 text-white shadow-[0_0_26px_-10px_rgba(255,45,122,0.8)]"
                : "border-white/10 bg-black/25 text-white/50 hover:border-white/25 hover:text-white/80"
            }`}
          >
            {item.label}
          </button>
        ))}
        <span className="ml-auto hidden text-[9px] font-semibold uppercase tracking-[0.2em] text-white/35 lg:block">
          {activeTab.note}
        </span>
      </div>

      {tab === "winners" ? (
        rankers.length === 0 ? (
          <EmptyBoard onFirstRun={onFirstRun} stats={stats} />
        ) : (
          <div className="panel mt-4 overflow-hidden rounded-3xl">
            <div className="hidden grid-cols-[56px_minmax(0,1.5fr)_84px_84px_96px_96px] gap-3 border-b border-white/8 px-5 py-3 text-[9px] font-semibold uppercase tracking-[0.22em] text-white/35 sm:grid">
              <span>Rank</span>
              <span>Racer</span>
              <span className="text-right">Wins</span>
              <span className="text-right">Runs</span>
              <span className="text-right">Best wpm</span>
              <span className="text-right">Accuracy</span>
            </div>
            <ul>
              {rankers.map((row, index) => (
                <li
                  key={row.handle}
                  className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/5 px-5 py-3 last:border-b-0 sm:grid-cols-[56px_minmax(0,1.5fr)_84px_84px_96px_96px]"
                >
                  <span
                    className={`font-brand text-2xl font-bold leading-none ${
                      index === 0 ? "text-gold" : index === 1 ? "text-white/85" : index === 2 ? "text-ember" : "text-white/40"
                    }`}
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-white/12 bg-white/[0.04] font-brand text-sm font-bold text-white/70">
                      {row.avatarUrl ? (
                        <img src={row.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" width={32} height={32} />
                      ) : (
                        row.name.slice(0, 1).toUpperCase()
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-white">{row.name}</span>
                      <span className="block truncate text-[10px] uppercase tracking-[0.16em] text-white/35">@{row.handle}</span>
                    </span>
                  </span>
                  <span className="text-right font-brand text-2xl font-bold leading-none text-heat">{row.wins}</span>
                  <span className="hidden text-right font-brand text-xl font-bold leading-none text-white/70 sm:block">{row.races}</span>
                  <span className="hidden text-right font-brand text-xl font-bold leading-none text-white sm:block">{row.bestWpm}</span>
                  <span className="hidden text-right font-brand text-lg font-bold leading-none text-white/60 sm:block">{row.avgAccuracy}%</span>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : rows.length === 0 ? (
        <EmptyBoard onFirstRun={onFirstRun} stats={stats} />
      ) : (
        <div className="panel mt-4 overflow-hidden rounded-3xl">
          <div className="hidden grid-cols-[56px_minmax(0,1.6fr)_minmax(0,1fr)_88px_84px_84px] gap-3 border-b border-white/8 px-5 py-3 text-[9px] font-semibold uppercase tracking-[0.22em] text-white/35 sm:grid">
            <span>Pos</span>
            <span>Racer</span>
            <span>Grid</span>
            <span className="text-right">WPM</span>
            <span className="text-right">Accuracy</span>
            <span className="text-right">When</span>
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
    <div className="panel mt-4 flex flex-col items-center gap-4 rounded-3xl px-6 py-14 text-center">
      <span className="font-brand text-6xl font-bold leading-none text-white/12">P1</span>
      <p className="max-w-md text-sm leading-relaxed text-white/55">
        {stats.totalRaces === 0
          ? "Nobody has crossed the line yet. The first name on this board could be yours."
          : "Nothing here for that window yet. Run a race and it will show up."}
      </p>
      <button type="button" onClick={onFirstRun} className="btn btn-heat">
        Log the first run
      </button>
    </div>
  );
}

function SpeedRow({ row, rank }: { row: LeaderRow; rank: number }) {
  const car = CARS_BY_ID[row.carId];
  const colors = car?.colors ?? [];
  const accent = colors.length > 0 ? colors[clampColorIndex(row.carId, row.colorIndex)].accent : "#ff2d7a";
  const label = row.mode === "multiplayer" ? `PVP · P${row.place}/${row.racers}` : `Solo · ${(row.difficulty ?? row.tier).toUpperCase()}`;
  return (
    <li className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/5 px-5 py-3 last:border-b-0 sm:grid-cols-[56px_minmax(0,1.6fr)_minmax(0,1fr)_88px_84px_84px]">
      <span
        className={`font-brand text-2xl font-bold leading-none ${
          rank === 1 ? "text-gold" : rank <= 3 ? "text-white" : "text-white/45"
        }`}
      >
        {String(rank).padStart(2, "0")}
      </span>
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="h-7 w-1 shrink-0 rounded-full" style={{ backgroundColor: accent, boxShadow: `0 0 10px ${accent}` }} />
        <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-white/12 bg-white/[0.04] font-brand text-sm font-bold text-white/70">
          {row.avatarUrl ? (
            <img src={row.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" width={32} height={32} />
          ) : (
            row.name.slice(0, 1).toUpperCase()
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-white">{row.name}</span>
          <span className="block truncate text-[10px] uppercase tracking-[0.14em] text-white/35">
            {car ? `${car.brand} ${car.name}` : row.carId}
            {row.handle ? ` · @${row.handle}` : ""}
          </span>
        </span>
      </span>
      <span className="hidden sm:block">
        <span
          className={`inline-flex rounded-full border px-2.5 py-1 text-[8px] font-semibold uppercase tracking-[0.16em] ${
            row.mode === "multiplayer" ? "border-heat/35 bg-heat/10 text-heat" : "border-ice/30 bg-ice/8 text-ice"
          }`}
        >
          {label}
        </span>
      </span>
      <span className="text-right">
        <span className="block font-brand text-2xl font-bold leading-none text-white">{row.wpm}</span>
        <span className="text-[8px] font-semibold uppercase tracking-[0.16em] text-white/35">wpm</span>
      </span>
      <span className="hidden text-right font-brand text-lg font-bold leading-none text-white/70 sm:block">{row.accuracy}%</span>
      <span className="hidden text-right text-[10px] font-semibold uppercase tracking-[0.12em] text-white/35 sm:block">{row.when}</span>
    </li>
  );
}
