/**
 * 100 Reverend Insanity & Fang Yuan quotes, ASCII-only and tuned for high-speed
 * typing sprints. A Fisher-Yates shuffled deck ensures every race draws a fresh
 * random quote without repeats until all 100 have been cycled.
 */
export type Tier = "rookie" | "street" | "pro";

export type RaceText = { id: string; tier: Tier; text: string };

const RAW_QUOTES: string[] = [
  "I had once screamed, gradually, I lost my voice. I had once cried, gradually, I lost my tears. I had once grieved, gradually, I became able to withstand everything. All I have left is an expressionless face, my gaze as tough as a monolith, only perseverance remains in my heart.",
  "He was still Fang Yuan, and because he was still Fang Yuan, he would never give up. Even if the Reverse Flow River froze his bones and crushed his soul, he would take one more step forward.",
  "In my youth I knew the hardships of the world, yet I still aspired to soar above the clouds. A journey of cold winds and uncertainty, a lone traveler examines a life of unyielding will.",
  "There are no eternal enemies, nor eternal friends, only eternal benefits. Understand the flow of gain and loss, and every move in this world becomes crystal clear.",
  "What is the difference between a demonic path and a righteous path? When you are weak, rules bind your neck; when you are strong, your own will becomes the rule.",
  "If I fail in pursuing eternal life and die along the way, so be it. Even if I perish before reaching the summit, I will die with a smile and zero regrets.",
  "Humans live for a single breath, while a tree lives for its bark. Strip away vanity and empty pride, and only true strength remains standing in the storm.",
  "Because hardships strengthen resolve, the strong-minded will not be lured by worldly affairs. Today I step on grass; later I shall step on mountains and rivers.",
  "A man who relies on the mercy of others has already handed over his throat. Only power grasped inside your own two hands will never betray you.",
  "Fate is a chain forged by heaven to herd mortals like cattle. If destiny tries to dictate my path, I will shatter fate itself and carve a road through the ruins.",
  "Five hundred years of memory taught me one simple truth: sentiment fades like morning mist, while cold calculation endures through every calamity.",
  "Why fear failure when failure is merely the stone that sharpens a blade? Stand up, wipe the blood from your jaw, and strike twice as hard.",
  "In this cruel world, kindness without strength is an invitation to be devoured. Acquire strength first, and only then speak of ideals.",
  "The legends of Ren Zu say that hope is a tiny Gu worm glowing in the darkest abyss. As long as hope burns inside the chest, no predicament is truly hopeless.",
  "When the wind blows across the plains, weak reeds bend and snap. A true demon rides the tempest and lets the storm carry him straight toward the heavens.",
  "Do not blame the world for being unfair. The sky does not pity the ant crushed beneath a wheel, nor does the river pause for a drowning man.",
  "Every obstacle placed before me is simply fuel for my ascent. The taller the mountain blocking the horizon, the higher my vantage once I climb over its peak.",
  "A shallow fool celebrates a single victory and lowers his guard. A seasoned schemer plans three steps beyond the triumph before the battle even begins.",
  "What is pain? Merely a signal from flesh warning you to stop. Ignore the warning, endure the fire, and your spirit will temper into unbreakable steel.",
  "Society praises selflessness only because the rulers want obedient sheep. See through the honeyed words, guard your core interests, and walk your own road.",
  "Perseverance is not a grand speech shouted before a crowd. Perseverance is taking one quiet step forward when every bone screams at you to collapse.",
  "If heaven blocks my path, I shall pierce the sky. If earth traps my feet, I shall split the ground. Nothing in the five regions will halt my stride.",
  "Regret is the most useless emotion a cultivator can harbor. Learn the lesson, pay the price without flinching, and invest every ounce of energy into the next move.",
  "Even if the entire world stands against me as an enemy, I will remain calm and unmoved. Solitude is the natural throne of one who seeks the peak.",
  "Wealth, reputation, and beauty are all fleeting illusions like flowers reflected in water. Only eternal life is worthy of my obsession and total devotion.",
  "A wolf does not lose sleep over the moral lectures of sheep. Judge every action by its outcome, not by the applause of onlookers.",
  "When you are cornered with no exit in sight, panic is your deadliest foe. Keep your mind as still as an ancient well and find the hairline crack in the wall.",
  "Talent is merely a starting advantage, never a guarantee of the finish line. Relentless effort and ruthless clarity overtake lazy geniuses every single time.",
  "The Spring Autumn Cicada can carry me back through the river of time, yet without a steel heart, even ten thousand rebirths would end in mediocrity.",
  "Never underestimate a quiet opponent who endures humiliation without a word. The deepest water runs silent right before it swallows the entire riverbank.",
  "Promises made under the sun dissolve the instant night falls. Trust contracts backed by power, never words spoken out of convenience.",
  "To reach a height no one has ever stood upon, you must be willing to walk a road no one dares to tread. Lonely footsteps echo the loudest in history.",
  "Every era produces heroes who dazzle for a moment and vanish into dust. I do not want a fleeting spark of glory; I want permanence beyond time itself.",
  "Fear shrinks the mind and blinds the eyes. Look straight into the jaws of disaster, measure its teeth calmly, and turn the crisis into a stepping stone.",
  "Ren Zu once lost his heart to despair, yet self-Gu reminded him that the only person who can truly save you is yourself.",
  "A true master adapts like water, shifting form to match the vessel yet never losing its essence. Rigid pride breaks at the first serious collision.",
  "Do not waste breath arguing with those who refuse to see reality. Let results speak in thunder while they choke on their own excuses.",
  "Sacrifice is inevitable on the path to greatness. Cut away dead weight decisively before hesitation drags you down into the mire.",
  "Even a lone spark can burn a boundless prairie if the wind is right. Wait in silence, accumulate your strength, and ignite the blaze at the decisive second.",
  "Most people spend their entire lives chasing approval from strangers who will forget their names by tomorrow. Live solely for your own grand ambition.",
  "A sharp mind sees opportunity hiding inside every catastrophe. While others flee the collapsing hall, the bold hunter claims the treasure left behind.",
  "Strength is not merely raw force; it is patience, timing, deception, and iron discipline woven together into a single lethal strike.",
  "If a mountain stands in the way, do not pray for it to move. Pick up the chisel, carve a tunnel through its heart, and march out the other side.",
  "Pride is a luxury for those who have already won everything. Until the final victory is sealed, bow your head when necessary and sharpen your fangs in secret.",
  "Time erodes empires, turns legends to ash, and buries kings beneath nameless soil. Only by transcending mortality can a life escape becoming a footnote.",
  "When fortune smiles upon you, remain vigilant; when calamity strikes, stay composed. Both triumph and ruin are merely passing weather on a long road.",
  "Look at the ants scurrying across the earth, busy yet blind to the sky above. Raise your eyes beyond small comforts and dare to challenge the heavens.",
  "A blade forged without hammering remains brittle iron. Welcome every trial, every betrayal, and every storm that strips away your weakness.",
  "There is no absolute safety anywhere under heaven. True security comes only from growing stronger faster than every threat hunting you.",
  "The heart of a demon is not reckless cruelty; it is absolute clarity, unclouded by false illusions, marching straight toward its goal without wavering.",
  "If I must burn every bridge behind me to cross the chasm ahead, I will strike the match myself without looking back once.",
  "People call ambition madness until it succeeds, and then they call it genius. Never let small minds measure the size of your horizon.",
  "In the Reverse Flow River, no Gu worm can be used and no trick can save a coward. Only raw, unadorned perseverance carries a man against the roaring current.",
  "A single misstep at the peak can send a giant tumbling into the abyss. Stay paranoid in victory and fearless in defeat.",
  "Do not beg heaven for mercy when your own hands can forge a weapon. Prayers echo into emptiness, while action reshapes the world.",
  "Every alliance is a temporary bridge built over mutual greed. Cross it swiftly, take what you need, and be ready the moment the planks begin to crack.",
  "To control others, first learn absolute control over your own emotions. Anger is a handle your enemies will gladly grab to swing you around.",
  "The road of cultivation is paved with the bones of those who stopped one step too early. Outlast the pain and you outlast ninety-nine percent of the world.",
  "A wise traveler travels light, shedding attachments that slow his stride. Carry only what sharpens your edge and fuels your ascent.",
  "Even if the sky collapses and the seas boil dry, my goal remains unchanged. One life, one pursuit, zero hesitation until the very end.",
  "Knowledge is a blade sharper than steel when wielded in silence. Study your enemies until you understand their habits better than they know themselves.",
  "When the crowd runs left in blind panic, pause and look right. Extraordinary rewards rarely sit along the crowded path of comfort.",
  "Weakness is not a sin, but choosing to remain weak after seeing the truth of the world is unforgivable.",
  "No storm lasts forever, and no fortress is truly impregnable. Study the foundation patiently and strike where the mortar has already rotted.",
  "True freedom is not doing whatever impulse whispers; true freedom is possessing the power to reject every chain the world tries to place upon you.",
  "My past self was naive, and my future self will look back at today with even sharper eyes. Constant evolution is the only way to survive the tide.",
  "In a game of high stakes, revealing your hand too early is suicide. Wear a plain mask, speak softly, and strike only when the kill is certain.",
  "Why mourn a broken tool when you can forge a superior one from its scraps? Turn every loss into capital for the next campaign.",
  "The heavens take from the surplus to replenish the deficit, yet the human path takes from the deficit to build an unstoppable peak.",
  "When you stand alone on a freezing ridge with nothing left to lose, your vision becomes terrifyingly clear.",
  "Courage is not the absence of danger; it is calculating the odds, seeing a sliver of survival, and lunging forward without blinking.",
  "Greatness demands a ruthless focus that ordinary hearts cannot stomach. Choose one ultimate summit and burn every distraction to ashes.",
  "If a rule benefits me, I will uphold it louder than any saint. If a rule restrains me, I will tear it to shreds without a second thought.",
  "Every scar across my skin is a receipt for wisdom already paid in full. I will never pay twice for the same mistake.",
  "Do not wait for a savior to descend from the clouds. The heavens are indifferent, and the only miracle you can rely on is your own unyielding will.",
  "A tiny crack in a dam seems harmless until the whole reservoir bursts through. Guard your details with obsessive precision.",
  "Speed without direction only carries you faster into a trap. Know the destination, map every ambush, and then unleash full throttle.",
  "Those who cling to past glory rot in place while the river rushes on. Abandon yesterday's trophies and hunt tomorrow's breakthroughs.",
  "Laughter in the face of mortal peril breaks the enemy's spirit faster than any sword. Stay calm when they expect you to kneel.",
  "Even a beggar can dream of touching the moon, yet only the madman who builds a ladder stone by stone has a chance to reach it.",
  "A true schemer uses the enemy's own greed as bait and their own pride as the snare. Let them defeat themselves while you collect the spoils.",
  "Do not mistake temporary calm for permanent peace. Sharpen your blades during sunny days so you are ready when the thunder rolls in.",
  "There is a quiet beauty in relentless pursuit: no complaints, no excuses, just pure forward momentum carving through every barrier.",
  "When everyone tells you a goal is impossible, smile quietly. That simply means you will have almost no competition on the climb.",
  "Memory is a treasure vault if you review your blunders honestly, and a prison if you drown in nostalgia.",
  "Every giant once began as a nameless spark fighting not to be extinguished. Protect your flame until it grows into a wildfire.",
  "Hold no illusions about luck. Fortune is a fickle wind; build strong sails and sturdy oars so you advance even when the air goes dead.",
  "The world respects only results written in iron and blood. Save your explanations and let your shadow loom over the finish line.",
  "A calm breath before a decisive move is worth more than a thousand frantic swings. Master your tempo and you master the battlefield.",
  "If I must cross a sea of blades to grasp immortality, then let the blades sharpen my soles with every step I take.",
  "People fear solitude because silence forces them to face their own hollowness. In solitude, a strong mind hears the heartbeat of the world.",
  "Never hand an opponent the luxury of predictability. Shift your rhythm, mask your intent, and strike from the blind spot they forgot to guard.",
  "To rise above the mundane herd, you must endure winters that freeze lesser hearts solid and still bloom when spring arrives.",
  "What others call ruthlessness is simply refusing to lie to oneself about how the world truly turns.",
  "When your back is against the cliff, there is no more room to retreat. Step forward, break through the siege, and claim the horizon.",
  "Even if a million waves crash down to drown my resolve, I will swim upstream like a carp leaping the dragon gate.",
  "Victory belongs to the one who stays lucid five seconds longer than everyone else when chaos erupts.",
  "Do not measure your worth by the applause of a crowd that changes sides with every breeze. Measure yourself against the peak you swore to conquer.",
  "A single drop of water looks powerless, yet persistent drops split solid granite across the years. Never underestimate steady, unbroken momentum.",
  "Look ahead without fear, leave behind all hesitation, and march forward with an unshakable heart. As long as I still breathe, the chase for the pinnacle never ends.",
];

export const TEXTS: RaceText[] = RAW_QUOTES.map((text, index) => {
  const tier: Tier = text.length < 155 ? "rookie" : text.length < 195 ? "street" : "pro";
  return {
    id: `ri${String(index + 1).padStart(3, "0")}`,
    tier,
    text,
  };
});

export const TEXTS_BY_TIER: Record<Tier, RaceText[]> = {
  rookie: TEXTS.filter((t) => t.tier === "rookie"),
  street: TEXTS.filter((t) => t.tier === "street"),
  pro: TEXTS.filter((t) => t.tier === "pro"),
};

export const TIERS: Tier[] = ["rookie", "street", "pro"];

export function isTier(value: unknown): value is Tier {
  return value === "rookie" || value === "street" || value === "pro";
}

// ── Fisher-Yates Shuffled Deck (Cycles All 100 Quotes Without Repeats) ──────
const DECK_STORAGE_KEY = "sr:ri-quote-deck:v1";
let memoryDeck: string[] = [];

function shuffleIds(ids: string[]): string[] {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function loadDeck(): string[] {
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(DECK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((id): id is string => typeof id === "string");
        }
      }
    } catch {
      // ignore storage failure
    }
  }
  return memoryDeck;
}

function saveDeck(deck: string[]): void {
  memoryDeck = deck;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(DECK_STORAGE_KEY, JSON.stringify(deck));
    } catch {
      // ignore storage failure
    }
  }
}

/**
 * Draw the next randomly shuffled Reverend Insanity / Fang Yuan quote across
 * all 100 quotes. Never repeats a quote until the entire 100-quote deck has
 * been played, and avoids `excludeId` even across deck reshuffles.
 */
export function pickText(_tier?: Tier, excludeId?: string | null): RaceText {
  void _tier;
  let deck = loadDeck();
  if (deck.length === 0) {
    deck = shuffleIds(TEXTS.map((t) => t.id));
    if (excludeId && deck.length > 1 && deck[deck.length - 1] === excludeId) {
      const swapIdx = Math.floor(Math.random() * (deck.length - 1));
      const tmp = deck[deck.length - 1];
      deck[deck.length - 1] = deck[swapIdx];
      deck[swapIdx] = tmp;
    }
  }

  let nextId = deck.pop();
  if (nextId === excludeId && deck.length > 0) {
    const alt = deck.pop();
    if (nextId) deck.unshift(nextId);
    nextId = alt;
  }
  saveDeck(deck);

  const found = TEXTS.find((t) => t.id === nextId);
  if (found) return found;
  return TEXTS[Math.floor(Math.random() * TEXTS.length)];
}
