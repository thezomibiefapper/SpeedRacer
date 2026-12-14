"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CAR_IDS,
  CARS,
  clampColorIndex,
  getCarColor,
  type CarId,
} from "@/lib/cars";
import {
  sanitizeName,
  type Identity,
  type RoomPlayerDto,
  type RoomStateDto,
} from "@/lib/race-core";
import { readProfile, readRoomIdentity, saveRoomIdentityFor, writeProfile } from "@/lib/client-store";
import RaceClient, { type RaceSeatSeed } from "./RaceClient";
import AuthPanel from "./AuthPanel";
import Logo from "./Logo";

type JsonError = { error?: string };

function phaseLabel(phase: RoomStateDto["phase"]): string {
  switch (phase) {
    case "lobby":
      return "GRID OPEN";
    case "countdown":
      return "LIGHTS COMING ON";
    case "racing":
      return "RACE LIVE";
    default:
      return "FINISHED";
  }
}

export default function MultiplayerClient({ code }: { code: string }) {
  const roomCode = code.toUpperCase();
  const router = useRouter();

  const [room, setRoom] = useState<RoomStateDto | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [connError, setConnError] = useState<string | null>(null);
  const [goSignal, setGoSignal] = useState<{ key: string; at: number } | null>(null);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);

  const [joinName, setJoinName] = useState("");
  const [joinCarId, setJoinCarId] = useState<CarId>("aventador");
  const [joinColorIndex, setJoinColorIndex] = useState(0);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [starting, setStarting] = useState(false);
  const [rematchPending, setRematchPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const identityRef = useRef<Identity | null>(null);
  const roomRef = useRef<RoomStateDto | null>(null);
  const offsetRef = useRef(0);
  const joinInitRef = useRef(false);
  const linkInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    identityRef.current = identity;
    roomRef.current = room;
  }, [identity, room]);

  const applyRoomState = useCallback((data: RoomStateDto) => {
    setRoom(data);

    // Freeze the countdown start for each round: one absolute timestamp, shared
    // by every racer through the server clock offset.
    if (!data.goAt) {
      setGoSignal(null);
    } else {
      const key = `${data.round}:${data.goAt}`;
      setGoSignal((prev) => (prev && prev.key === key ? prev : { key, at: Date.parse(data.goAt!) + offsetRef.current }));
    }

    const taken = new Set(data.players.map((p) => p.carId));
    if (!joinInitRef.current) {
      joinInitRef.current = true;
      const profile = readProfile();
      if (profile) setJoinName(profile.name);
      if (profile && !taken.has(profile.carId)) {
        setJoinCarId(profile.carId);
        setJoinColorIndex(clampColorIndex(profile.carId, profile.colorIndex));
      } else {
        const free = CAR_IDS.find((id) => !taken.has(id)) ?? "aventador";
        setJoinCarId(free);
        setJoinColorIndex(0);
      }
    } else if (data.phase === "lobby") {
      // If someone else grabs our chosen car while we are still filling the form,
      // move the selection to a free machine instead of failing at submit.
      setJoinCarId((prev) => {
        if (!taken.has(prev)) return prev;
        const free = CAR_IDS.find((id) => !taken.has(id));
        if (free) {
          setJoinColorIndex(0);
          return free;
        }
        return prev;
      });
    }
  }, []);

  // ── stable bits ───────────────────────────────────────────────────────────
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setLink(`${window.location.origin}/race/${roomCode}`);
      const stored = readRoomIdentity(roomCode);
      if (stored) {
        identityRef.current = stored;
        setIdentity(stored);
      }
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, [roomCode]);

  // Poll the room. Faster once we are on the grid, slower for bystanders.
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    let stopped = false;

    const load = async () => {
      const t0 = Date.now();
      try {
        const response = await fetch(`/api/rooms/${roomCode}`, { cache: "no-store" });
        const t1 = Date.now();
        if (cancelled) return;
        if (response.status === 404) {
          stopped = true;
          setFatal("That room code does not exist. It may have expired, or the link got cut off.");
          return;
        }
        const data = (await response.json().catch(() => null)) as (RoomStateDto & JsonError) | null;
        if (!response.ok || !data || typeof data.phase !== "string" || typeof data.serverNow !== "number") {
          setConnError(data?.error ?? "The grid is not answering. Retrying...");
        } else {
          offsetRef.current = data.serverNow - (t0 + t1) / 2;
          applyRoomState(data);
          setConnError(null);
        }
      } catch {
        if (!cancelled) setConnError("Connection lost. Reconnecting...");
      }
      if (cancelled || stopped) return;
      const hasIdentity = Boolean(identityRef.current);
      const phaseNow = roomRef.current?.phase;
      const delay = hasIdentity ? (phaseNow === "finished" ? 600 : 240) : phaseNow === "lobby" ? 650 : 1400;
      timer = window.setTimeout(load, delay);
    };

    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [applyRoomState, roomCode]);

  const goAtKey = room && room.goAt ? `${room.round}:${room.goAt}` : "";

  // ── derived ───────────────────────────────────────────────────────────────
  const seatedPlayer: RoomPlayerDto | null =
    room && identity ? room.players.find((p) => p.id === identity.playerId) ?? null : null;
  const isHost = Boolean(seatedPlayer?.isHost);
  const activeIdentity = seatedPlayer ? identity : null;
  const phase = room?.phase;

  const seeds = useMemo<RaceSeatSeed[]>(() => {
    if (!room || !seatedPlayer) return [];
    return [seatedPlayer, ...room.players.filter((p) => p.id !== seatedPlayer.id)].map((p) => ({
      id: p.id,
      name: p.name,
      carId: p.carId,
      colorIndex: p.colorIndex,
      isBot: false,
    }));
  }, [room, seatedPlayer]);

  // ── handlers ──────────────────────────────────────────────────────────────
  const leave = useCallback(() => router.push("/"), [router]);

  const handleServerState = useCallback(
    (state: RoomStateDto) => {
      applyRoomState(state);
    },
    [applyRoomState],
  );

  const copyLink = useCallback(async () => {
    if (!link) return;
    setActionError(null);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1900);
    } catch {
      const input = linkInputRef.current;
      if (input) {
        input.focus();
        input.select();
        let ok = false;
        try {
          ok = document.execCommand("copy");
        } catch {
          ok = false;
        }
        if (ok) {
          setCopied(true);
          if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
          copyTimerRef.current = window.setTimeout(() => setCopied(false), 1900);
        } else {
          setActionError("Could not copy automatically. Select the link and copy it manually.");
        }
      }
    }
  }, [link]);

  const handleJoin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (joining) return;
    const clean = sanitizeName(joinName, "");
    if (!clean) {
      setJoinError("Give your racer a name first.");
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const t0 = Date.now();
      const response = await fetch(`/api/rooms/${roomCode}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clean, carId: joinCarId, colorIndex: joinColorIndex }),
      });
      const t1 = Date.now();
      const data = (await response.json().catch(() => null)) as
        | ({ playerId?: string; token?: string; state?: RoomStateDto } & JsonError)
        | null;
      if (!response.ok || !data || !data.playerId || !data.token || !data.state) {
        setJoinError(data?.error ?? "Could not join the grid. Try again.");
        return;
      }
      const next: Identity = {
        playerId: data.playerId,
        token: data.token,
        name: clean,
        carId: joinCarId,
        colorIndex: joinColorIndex,
      };
      saveRoomIdentityFor(roomCode, next);
      identityRef.current = next;
      setIdentity(next);
      writeProfile({ name: clean, carId: joinCarId, colorIndex: joinColorIndex });
      offsetRef.current = data.state.serverNow - (t0 + t1) / 2;
      applyRoomState(data.state);
    } catch {
      setJoinError("Connection problem. Give it another go.");
    } finally {
      setJoining(false);
    }
  };

  const handleStart = async () => {
    if (!identity || starting) return;
    setStarting(true);
    setActionError(null);
    try {
      const t0 = Date.now();
      const response = await fetch(`/api/rooms/${roomCode}/start`, {
        method: "POST",
        headers: { "x-player-token": identity.token },
      });
      const t1 = Date.now();
      const data = (await response.json().catch(() => null)) as ({ state?: RoomStateDto } & JsonError) | null;
      if (!response.ok || !data?.state) {
        setActionError(data?.error ?? "Could not start the race.");
        return;
      }
      offsetRef.current = data.state.serverNow - (t0 + t1) / 2;
      applyRoomState(data.state);
    } catch {
      setActionError("Network hiccup. Try again.");
    } finally {
      setStarting(false);
    }
  };

  const handleRematch = useCallback(async () => {
    if (!identityRef.current || rematchPending) return;
    setRematchPending(true);
    setActionError(null);
    try {
      const t0 = Date.now();
      const response = await fetch(`/api/rooms/${roomCode}/rematch`, {
        method: "POST",
        headers: { "x-player-token": identityRef.current.token },
      });
      const t1 = Date.now();
      const data = (await response.json().catch(() => null)) as ({ state?: RoomStateDto } & JsonError) | null;
      if (!response.ok || !data?.state) {
        setActionError(data?.error ?? "Could not call a rematch.");
        return;
      }
      offsetRef.current = data.state.serverNow - (t0 + t1) / 2;
      applyRoomState(data.state);
    } catch {
      setActionError("Network hiccup. Try again.");
    } finally {
      setRematchPending(false);
    }
  }, [applyRoomState, rematchPending, roomCode]);

  // ── screens ───────────────────────────────────────────────────────────────
  if (fatal) {
    return (
      <Shell>
        <TopBar label="Private grid" />
        <div className="flex flex-1 items-center justify-center py-10">
          <CenterCard
            kicker="Dead end"
            title="ROOM NOT FOUND"
            body={fatal}
            actionLabel="Back to the garage"
            onAction={leave}
          />
        </div>
      </Shell>
    );
  }

  if (!room) {
    return (
      <Shell>
        <TopBar label="Private grid" />
        <div className="flex flex-1 items-center justify-center py-16">
          <div className="text-center">
            <span className="mx-auto mb-5 block h-9 w-9 animate-spin-slow rounded-full border-2 border-ice/70 border-t-transparent" />
            <p className="font-brand text-2xl font-bold uppercase tracking-[0.06em] text-white sm:text-3xl">
              Tuning in<span className="text-heat">...</span>
            </p>
            <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.26em] text-white/40">
              {connError ?? "Finding your grid"}
            </p>
          </div>
        </div>
      </Shell>
    );
  }

  const hostName = room.players.find((p) => p.isHost)?.name ?? "The host";

  // On the grid, race phase: hand everything to the 3D race client.
  if (seatedPlayer && activeIdentity && phase !== "lobby") {
    if (goSignal && goSignal.key === goAtKey) {
      return (
        <>
          <RaceClient
            key={`${room.code}:${room.round}`}
            mode="multiplayer"
            text={room.text}
            tier={room.tier}
            seats={seeds}
            goAtLocal={goSignal.at}
            room={room}
            roomCode={room.code}
            playerToken={activeIdentity.token}
            isHost={isHost}
            rematchPending={rematchPending}
            onRematch={handleRematch}
            onServerState={handleServerState}
            onLeave={leave}
          />
          {actionError ? (
            <div
              role="alert"
              className="fixed bottom-5 left-1/2 z-50 max-w-[92vw] -translate-x-1/2 rounded-full border border-rose-400/40 bg-[#1a0810]/95 px-5 py-2.5 text-center text-xs font-semibold text-rose-200 shadow-2xl backdrop-blur"
            >
              {actionError}
            </div>
          ) : null}
        </>
      );
    }
    return (
      <Shell>
        <TopBar label={phaseLabel(phase ?? "lobby")} />
        <div className="flex flex-1 items-center justify-center py-16">
          <div className="text-center">
            <span className="mx-auto mb-5 block h-9 w-9 animate-spin-slow rounded-full border-2 border-heat/70 border-t-transparent" />
            <p className="font-brand text-2xl font-bold uppercase tracking-[0.06em] text-white sm:text-3xl">
              Lights coming on<span className="text-heat">...</span>
            </p>
          </div>
        </div>
      </Shell>
    );
  }

  // Lobby: waiting for the grid to fill.
  if (seatedPlayer && activeIdentity && phase === "lobby") {
    return (
      <Shell>
        <TopBar label="Private lobby" />
        <div className="mt-5 grid flex-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_318px] lg:gap-6">
          <section className="panel-solid animate-pop relative overflow-hidden rounded-3xl p-5 sm:p-7 lg:p-8">
            <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(255,45,122,0.28),transparent_65%)]" />
            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="kicker text-heat">Private grid · {room.tier} sprint</p>
                <span className="inline-flex items-center gap-2 rounded-full border border-ice/30 bg-ice/8 px-3 py-1 text-[9px] font-semibold uppercase tracking-[0.22em] text-ice">
                  <span className="h-1.5 w-1.5 rounded-full bg-ice" />
                  Grid open
                </span>
              </div>

              <h1 className="mt-3 font-brand text-[2.4rem] font-bold uppercase leading-[0.9] text-white sm:text-[3.4rem]">
                Your grid <span className="text-heat text-glow-heat">is open</span>
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/55">
                Send the link to your friends. The moment the last seat is taken the lights count down{" "}
                <span className="font-semibold text-white/85">three, two, one</span> on every screen at the same time.
              </p>

              <div className="mt-6">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label htmlFor="invite-link" className="text-[9px] font-semibold uppercase tracking-[0.26em] text-white/45">
                    Invite link
                  </label>
                  <span className="text-[9px] font-semibold uppercase tracking-[0.22em] text-white/40">
                    Grid code <span className="font-display text-sm tracking-[0.2em] text-white">{room.code}</span>
                  </span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="invite-link"
                    ref={linkInputRef}
                    readOnly
                    value={link || "Building your link..."}
                    onFocus={(event) => event.currentTarget.select()}
                    className="field flex-1"
                    style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "13px" }}
                  />
                  <button type="button" onClick={() => void copyLink()} className="btn btn-ice sm:w-40">
                    {copied ? "Copied" : "Copy link"}
                  </button>
                </div>
              </div>

              <div className="mt-6">
                <div className="mb-2.5 flex items-center justify-between">
                  <p className="text-[9px] font-semibold uppercase tracking-[0.26em] text-white/45">
                    Starting grid
                  </p>
                  <p className="text-[9px] font-semibold uppercase tracking-[0.22em] text-white/40">
                    {room.players.length} / {room.capacity} racers
                  </p>
                </div>
                <RoomSlots room={room} />
              </div>

              {actionError ? (
                <p role="alert" className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-200">
                  {actionError}
                </p>
              ) : null}

              <div className="mt-6 flex flex-col gap-3 border-t border-white/8 pt-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs leading-relaxed text-white/50">
                  {isHost ? (
                    room.players.length >= 2 ? (
                      <>
                        <span className="font-semibold text-white/80">Start now</span> or wait for the grid to fill. The race begins by itself when the last seat is taken.
                      </>
                    ) : (
                      <>
                        The countdown fires by itself as soon as{" "}
                        {room.capacity - room.players.length} more{" "}
                        {room.capacity - room.players.length === 1 ? "racer arrives" : "racers arrive"}.
                      </>
                    )
                  ) : (
                    <>
                      You are on the grid. <span className="text-white/80">{hostName}</span> can start as soon as the
                      minimum is met. Otherwise the lights go out by themselves when the grid fills.
                    </>
                  )}
                </div>
                <div className="flex shrink-0 gap-2.5">
                  <button type="button" onClick={leave} className="btn btn-ghost btn-sm">
                    Leave
                  </button>
                  {isHost ? (
                    <button
                      type="button"
                      onClick={() => void handleStart()}
                      disabled={room.players.length < 2 || starting}
                      className="btn btn-heat btn-sm sm:px-6"
                    >
                      {starting ? "Arming..." : room.players.length < 2 ? "Need 2 racers" : "Start race"}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/55">
                      <span className="h-1.5 w-1.5 rounded-full bg-gold pulse-dot" />
                      Waiting for host
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>

          <aside className="space-y-4">
            <StepsCard />
            <div className="panel rounded-2xl p-5">
              <p className="kicker text-ice">Race setup</p>
              <dl className="mt-3 space-y-2.5 text-sm">
                <InfoRow label="Track" value={`${room.tier} tier`} />
                <InfoRow label="Distance" value={`${room.text.length} characters`} />
                <InfoRow label="Grid size" value={`${room.capacity} racers`} />
                <InfoRow label="Countdown" value="3 · 2 · 1 · GO" />
              </dl>
              <p className="mt-4 text-xs leading-relaxed text-white/45">
                Every racer gets the exact same text. Correct letters move your car; mistakes hold you on the spot
                until you fix them.
              </p>
            </div>
          </aside>
        </div>
      </Shell>
    );
  }

  // No seat yet and the grid is still open: invitation + join form.
  if (!seatedPlayer && phase === "lobby") {
    const takenCars = room.players.map((p) => p.carId);
    const car = CARS.find((c) => c.id === joinCarId) ?? CARS[0];
    return (
      <Shell>
        <TopBar label="Invite link" />
        <div className="mt-5 grid flex-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_318px] lg:gap-6">
          <form onSubmit={handleJoin} className="panel-solid animate-pop relative overflow-hidden rounded-3xl p-5 sm:p-7 lg:p-8">
            <div className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(34,229,255,0.22),transparent_65%)]" />
            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="kicker text-ice">You have been invited</p>
                <span className="rounded-full border border-white/12 bg-black/30 px-3 py-1 text-[9px] font-semibold uppercase tracking-[0.22em] text-white/50">
                  Room {room.code}
                </span>
              </div>
              <h1 className="mt-3 font-brand text-[2.4rem] font-bold uppercase leading-[0.9] text-white sm:text-[3.4rem]">
                Join the <span className="text-heat text-glow-heat">grid</span>
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/55">
                <span className="font-semibold text-white/85">{hostName}</span> is holding a slot for you. Pick a car and
                lock in. The countdown starts on its own, so{" "}
                <span className="font-semibold text-white/85">nobody has to press start</span>.
              </p>

              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="racer-name" className="mb-2 block text-[9px] font-semibold uppercase tracking-[0.26em] text-white/45">
                    Racer name
                  </label>
                  <input
                    id="racer-name"
                    value={joinName}
                    onChange={(event) => setJoinName(event.target.value.slice(0, 16))}
                    maxLength={16}
                    placeholder="e.g. Nightshift"
                    autoComplete="off"
                    autoCapitalize="words"
                    className="field"
                    required
                  />
                </div>
                <div>
                  <p className="mb-2 text-[9px] font-semibold uppercase tracking-[0.26em] text-white/45">This run</p>
                  <div className="flex h-[50px] items-center gap-3 rounded-[0.85rem] border border-white/10 bg-black/25 px-4 text-sm text-white/70">
                    <span className="h-2 w-2 rounded-full bg-heat" />
                    {room.tier} tier · {room.text.length} characters
                  </div>
                </div>
              </div>

              <div className="mt-5">
                <p className="mb-2 text-[9px] font-semibold uppercase tracking-[0.26em] text-white/45">Choose your machine</p>
                <CarChooser
                  carId={joinCarId}
                  colorIndex={joinColorIndex}
                  takenCars={takenCars}
                  onChange={(nextCar, nextColor) => {
                    setJoinCarId(nextCar);
                    setJoinColorIndex(nextColor);
                  }}
                />
              </div>

              {joinError ? (
                <p role="alert" className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-200">
                  {joinError}
                </p>
              ) : null}

              <button type="submit" disabled={joining} className="btn btn-heat btn-lg btn-block mt-6">
                {joining ? "Locking in..." : `Lock in the ${car.name}`}
              </button>
              <p className="mt-3 text-center text-[10px] font-semibold uppercase tracking-[0.2em] text-white/35">
                Countdown starts by itself once you are on the grid
              </p>
            </div>
          </form>

          <aside className="space-y-4">
            <StepsCard />
            <div className="panel rounded-2xl p-5">
              <p className="kicker text-ice">On the grid</p>
              <div className="mt-3 space-y-2">
                <MiniPlayerRow player={room.players.find((p) => p.isHost) ?? null} fallback="Host" />
                {room.players
                  .filter((p) => !p.isHost)
                  .map((p) => (
                    <MiniPlayerRow key={p.id} player={p} fallback="Racer" />
                  ))}
                {room.players.length < room.capacity ? (
                  <div className="flex items-center gap-3 rounded-xl border border-dashed border-heat/35 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-heat/80">
                    <span className="h-7 w-1 rounded-full bg-heat/50" />
                    This one is yours
                  </div>
                ) : null}
              </div>
            </div>
          </aside>
        </div>
      </Shell>
    );
  }

  // Room is no longer in the lobby and this browser has no seat.
  return (
    <Shell>
      <TopBar label="Private grid" />
      <div className="flex flex-1 items-center justify-center py-10">
        <CenterCard
          kicker="Grid locked"
          title="THIS RACE IS ON"
          body="The grid closed before this browser took a seat. Ask the host for a fresh invite link, because private grids are single use."
          actionLabel="Back to the garage"
          onAction={leave}
        />
      </div>
    </Shell>
  );
}

// ── presentational pieces ───────────────────────────────────────────────────
function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-[#05060b] text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_18%_0%,rgba(255,45,122,0.22),transparent_55%),radial-gradient(ellipse_at_88%_12%,rgba(34,229,255,0.16),transparent_55%),linear-gradient(180deg,#070812_0%,#05060b_65%)]" />
      <div className="diag-lines pointer-events-none absolute inset-0 opacity-40" />
      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 py-4 sm:px-6 sm:py-6">
        {children}
      </div>
    </main>
  );
}

function TopBar({ label }: { label: string }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-4">
        <Link href="/" aria-label="SPEEDRACER home">
          <Logo size="md" />
        </Link>
        <span className="hidden rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-[9px] font-semibold uppercase tracking-[0.22em] text-white/50 backdrop-blur sm:inline-block">
          {label}
        </span>
      </div>
      <AuthPanel variant="compact" />
    </header>
  );
}

function StepsCard() {
  const steps = [
    { n: "01", title: "Share the link", text: "One link, one private grid. Send it to a friend." },
    { n: "02", title: "They lock in", text: "They pick a car and take the last open seat." },
    { n: "03", title: "Lights out", text: "Three, two, one fires on every screen together." },
  ];
  return (
    <div className="panel rounded-2xl p-5">
      <p className="kicker text-heat">How the grid works</p>
      <ol className="mt-4 space-y-4">
        {steps.map((step) => (
          <li key={step.n} className="flex gap-3">
            <span className="font-brand text-2xl font-bold leading-none text-white/20">{step.n}</span>
            <span>
              <span className="block text-sm font-semibold text-white">{step.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-white/45">{step.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">{label}</dt>
      <dd className="text-right text-xs font-semibold text-white/85">{value}</dd>
    </div>
  );
}

function CenterCard({
  kicker,
  title,
  body,
  actionLabel,
  onAction,
}: {
  kicker: string;
  title: string;
  body: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="panel-solid animate-pop w-full max-w-lg rounded-3xl p-7 text-center sm:p-9">
      <p className="kicker text-heat">{kicker}</p>
      <h1 className="mt-3 font-brand text-4xl font-bold leading-[0.9] text-white sm:text-5xl">{title}</h1>
      <p className="mx-auto mt-4 max-w-sm text-sm leading-relaxed text-white/55">{body}</p>
      <button type="button" onClick={onAction} className="btn btn-heat mt-7 sm:px-8">
        {actionLabel}
      </button>
    </div>
  );
}

function RoomSlots({ room }: { room: RoomStateDto }) {
  const slots = Array.from({ length: room.capacity }, (_, index) => room.players[index] ?? null);
  return (
    <div className={`grid gap-2.5 ${room.capacity === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-4"}`}>
      {slots.map((player, index) => {
        if (!player) {
          return (
            <div
              key={`empty-${index}`}
              className="flex min-h-[86px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-white/14 bg-white/[0.015] px-3 py-4 text-center"
            >
              <span className="font-brand text-2xl font-bold leading-none text-white/14">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="text-[9px] font-semibold uppercase tracking-[0.2em] text-white/35">
                {index === 0 ? "Open seat" : "Waiting for a racer"}
              </span>
            </div>
          );
        }
        const car = CARS.find((c) => c.id === player.carId);
        const color = getCarColor(player.carId, player.colorIndex);
        return (
          <div
            key={player.id}
            className={`relative flex min-h-[86px] items-center gap-3 overflow-hidden rounded-2xl border px-3.5 py-3 ${
              player.isHost ? "border-heat/35 bg-heat/[0.07]" : "border-ice/25 bg-ice/[0.045]"
            }`}
          >
            <span
              className="absolute inset-y-0 left-0 w-1.5"
              style={{ backgroundColor: color.accent, boxShadow: `0 0 18px ${color.accent}` }}
            />
            <span
              className="ml-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/10"
              style={{ background: `linear-gradient(145deg, ${color.hex}, #05060b 115%)` }}
              aria-hidden="true"
            >
              <span className="font-display text-lg font-extrabold italic text-white mix-blend-screen">
                {car?.brand.slice(0, 1) ?? "R"}
              </span>
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-white">{player.name}</span>
              <span className="block truncate text-[11px] text-white/50">
                {car ? `${car.brand} ${car.name}` : player.carId}
              </span>
              <span className="mt-1 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color.accent }} />
                <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-white/35">
                  {player.isHost ? "Host" : "Challenger"} · {color.name}
                </span>
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function MiniPlayerRow({ player, fallback }: { player: RoomPlayerDto | null; fallback: string }) {
  if (!player) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2.5">
        <span className="h-7 w-1 rounded-full bg-white/15" />
        <span className="text-xs font-semibold text-white/45">{fallback}</span>
      </div>
    );
  }
  const color = getCarColor(player.carId, player.colorIndex);
  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2.5">
      <span className="h-7 w-1 rounded-full" style={{ backgroundColor: color.accent, boxShadow: `0 0 10px ${color.accent}` }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-white">{player.name}</span>
        <span className="block truncate text-[10px] uppercase tracking-[0.16em] text-white/40">
          {player.isHost ? "Host" : "Racer"} · {CARS.find((c) => c.id === player.carId)?.name ?? player.carId}
        </span>
      </span>
      <span className="rounded-full border border-white/10 px-2 py-0.5 text-[8px] font-semibold uppercase tracking-[0.18em] text-white/45">
        Ready
      </span>
    </div>
  );
}

function CarChooser({
  carId,
  colorIndex,
  takenCars,
  onChange,
}: {
  carId: CarId;
  colorIndex: number;
  takenCars: string[];
  onChange: (carId: CarId, colorIndex: number) => void;
}) {
  const car = CARS.find((c) => c.id === carId) ?? CARS[0];
  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {CARS.map((option) => {
          const taken = takenCars.includes(option.id);
          const active = option.id === carId;
          const swatch = option.colors[clampColorIndex(option.id, colorIndex)];
          return (
            <button
              key={option.id}
              type="button"
              disabled={taken}
              aria-pressed={active}
              onClick={() => onChange(option.id, clampColorIndex(option.id, colorIndex))}
              className={`group relative overflow-hidden rounded-xl border px-3 py-2.5 text-left transition ${
                taken
                  ? "cursor-not-allowed border-white/6 bg-white/[0.015] opacity-45"
                  : active
                    ? "border-heat/70 bg-heat/10 shadow-[0_0_30px_-12px_rgba(255,45,122,0.8)]"
                    : "border-white/10 bg-black/25 hover:border-white/25 hover:bg-white/[0.04]"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-[8px] font-semibold uppercase tracking-[0.2em] text-white/40">{option.brand}</span>
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: taken ? "#444" : swatch.hex, boxShadow: taken ? "none" : `0 0 10px ${swatch.hex}` }}
                />
              </span>
              <span className="mt-0.5 block truncate font-display text-lg font-bold italic leading-tight text-white">
                {option.name}
              </span>
              <span className="block text-[9px] font-semibold uppercase tracking-[0.16em] text-white/35">
                {taken ? "Taken" : option.classLabel} · {option.specs.power}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-[9px] font-semibold uppercase tracking-[0.22em] text-white/40">Livery</span>
        {car.colors.map((color, index) => (
          <button
            key={color.name}
            type="button"
            aria-label={color.name}
            aria-pressed={index === clampColorIndex(carId, colorIndex)}
            title={color.name}
            onClick={() => onChange(carId, index)}
            className={`relative h-7 w-7 rounded-full border-2 transition ${
              index === clampColorIndex(carId, colorIndex) ? "scale-110 border-white" : "border-white/15 hover:border-white/45"
            }`}
            style={{ backgroundColor: color.hex }}
          >
            <span
              className="absolute -bottom-1 left-1/2 h-1 w-1.5 -translate-x-1/2 rounded-full"
              style={{ backgroundColor: color.accent }}
            />
          </button>
        ))}
        <span className="text-[11px] font-medium text-white/50">
          {car.colors[clampColorIndex(carId, colorIndex)].name}
        </span>
      </div>
    </div>
  );
}
