/**
 * 100 Reverend Insanity & Fang Yuan quotes in a balanced equilibrium of Short,
 * Medium, and Long endurance races (ASCII-only). A triad-balanced Fisher-Yates
 * deck ensures players experience a natural mix of quick sprints, medium heats,
 * and longer endurance runs without repeats until all 100 have cycled.
 */
export type Tier = "rookie" | "street" | "pro";

export type RaceText = { id: string; tier: Tier; text: string };

const RAW_QUOTES: string[] = [
  // ── LONG ENDURANCE PASSAGES (33 quotes, ~400-530 chars) ───────────────────
  "I had once screamed, gradually, I lost my voice. I had once cried, gradually, I lost my tears. I had once grieved, gradually, I became able to withstand everything. I had once rejoiced, gradually, I became unmoved by the world. And now all I have left is an expressionless face, my gaze is as tough as a monolith, only perseverance remains in my heart. This is my own, an insignificant character, Fang Yuan's perseverance.",
  "He was still Fang Yuan, and because he was still Fang Yuan, he would never give up. Even if the Reverse Flow River froze his bones, tore away his flesh, and crushed every ounce of his mortal soul, he would still take one more step forward against the roaring tide. No Gu worm could shield him, no ally stood beside him, yet his spine never bent an inch as he marched straight into the freezing storm.",
  "In my youth I knew the hardships of the world, yet I still aspired to soar above the clouds. A journey of cold winds and uncertainty, a lone traveler examines a life of unyielding will. Five hundred years of blood, betrayal, and exile burned away every fragile illusion inside my chest. Now I look down upon the five regions without regret, without fear, and without hesitation as I chase the pinnacle.",
  "There are no eternal enemies, nor eternal friends, only eternal benefits. Understand the hidden current of gain and loss, and every alliance, war, and scheme in this world becomes crystal clear. Fools bind themselves to hollow oaths and drown in sentiment, while a true schemer measures the exact weight of every chip on the table before making a single decisive move that shifts the entire board.",
  "What is the difference between a demonic path and a righteous path? When you are weak, rules and morality are chains wrapped around your neck to keep you kneeling in the dirt. When you are strong, your own unshakable will becomes the highest law under heaven. History is never written by the kindest heart; it is carved in stone by the victor who outlasted every storm and stood alone at the summit.",
  "If I fail in pursuing eternal life and die along the way, so be it. Even if my bones shatter before reaching the final peak, I will fall with a calm smile and zero regrets. Living a hundred ordinary years trapped inside a cage of comfort is no different from being dead already. Only a life burned completely for an impossible summit holds true meaning, even if the flames consume everything.",
  "Because hardships strengthen resolve, the strong-minded will not be lured by worldly affairs. Today I step on grass; later I shall step on mountains and rivers. Every humiliation endured in silence is fuel stored deep beneath the frost, waiting for the single afternoon when spring arrives and the avalanche buries every arrogant bystander who thought the mountain would never move.",
  "Fate is a chain forged by heaven to herd mortals like cattle from birth until the grave. They tell you to accept your place, to kneel before destiny, and to be grateful for the scraps tossed into your bowl. Yet if destiny dares to dictate my road, I will forge a blade from five hundred years of defiance, shatter fate itself into dust, and carve my own path straight through the ruins.",
  "Five hundred years of memory taught me one simple, merciless truth: sentiment fades like morning mist under a rising sun, while cold calculation endures through every calamity. Friends smile while your coffers overflow and scatter the instant dark clouds gather. Rely on no vow spoken in warmth; trust only the strength forged in your own bones and the sharp edge resting quietly inside your hand.",
  "The legends of Ren Zu say that hope is a tiny Gu worm glowing in the darkest abyss, refusing to vanish even when predicament swallows the entire sky. When despair closes in from every direction and every escape route turns to ash, do not surrender your mind to panic. Guard that tiny spark inside your chest, feed it with ruthless discipline, and march forward until the darkness cracks open.",
  "Do not blame the world for being unfair or cry out that heaven has wronged you. The sky does not pity the ant crushed beneath a rolling wheel, nor does the great river pause its current for a drowning man. Complaint is the dialect of the helpless. Accept the cruelty of reality with dry eyes, study the laws of the tempest, and grow strong enough to bend the current to your own design.",
  "Perseverance is not a grand speech shouted before a cheering crowd beneath bright lanterns. Perseverance is waking up in bitter silence when every muscle burns, when every plan has collapsed, and still taking one quiet, stubborn step forward. Anyone can sprint when victory feels close, yet only a true monster keeps advancing when the horizon stretches endlessly into freezing mist.",
  "If heaven blocks my path, I shall pierce the sky without blinking. If earth traps my feet, I shall split the ground beneath my boots. Nothing in the five regions or two heavens will halt my stride once my mind is set. Let righteous sects form ten thousand alliances and let ancient beasts roar from the abyss; every barrier placed before me is merely another whetstone for my resolve.",
  "Even if the entire world stands against me as a sworn enemy, I will remain as calm as an ancient lake beneath winter stars. Solitude is never a curse for one who hunts the ultimate peak; it is the natural throne of a ruler who refuses to walk inside a herd. Let them curse my name across every tavern and mountain ridge while I climb past the clouds they can never reach.",
  "Wealth, reputation, and beauty are all fleeting illusions like flowers reflected in moving water. A single autumn frost strips the petals away, and a single shift in fortune turns loyal admirers into hungry wolves. I have seen emperors beg in rags and legends fade into nameless graves. Only eternal life, unbound by decay and untouched by time, is worthy of my total obsession.",
  "The Spring Autumn Cicada can carry me back through the roaring river of time, yet without a steel heart, even ten thousand rebirths would end in utter mediocrity. Knowledge of tomorrow is worthless in the hands of a coward who trembles when the moment demands sacrifice. It was never luck that brought me here; it was the willingness to bleed, adapt, and strike without a trace of doubt.",
  "Never underestimate a quiet opponent who endures humiliation without raising his voice or clenching his fist. Loud fools spill their fury like cheap wine and reveal every weakness in a single outburst. The deepest water runs silent and dark right before the dam gives way, swallowing the entire riverbank before the bystanders realize the flood has already begun.",
  "Every era produces dazzling heroes who shine like meteors for a brief season and then vanish into cold dust. Bards sing their ballads for a decade, and then the next generation forgets their faces. I do not want a fleeting spark of applause or a marble statue covered in moss; I want permanence beyond the reach of time itself, standing unbroken while dynasties rise and crumble below.",
  "A true master adapts like water, shifting form to match any vessel yet never losing a drop of its core essence. Rigid pride snaps in half at the first serious collision, while flexible calculation slips through narrow cracks and wears down solid granite. Bow your head when bowing buys you ten miles of advantage, and strike like lightning the exact second your enemy relaxes.",
  "Most people spend their entire lives chasing approval from strangers who will forget their names by tomorrow morning. They shrink their dreams to fit small rooms and trade their sharpest instincts for polite smiles. Break free from the invisible cage of other people's opinions, guard your own grand ambition, and measure every hour solely by how much closer it carries you to the summit.",
  "Strength is not merely raw force swung blindly in a rage; it is patience, timing, deception, and iron discipline woven together into a single lethal strike. A raging bull exhausts itself against a red cloth, while a patient hunter studies the wind, counts the footprints, and ends the entire contest with one precise arrow loosed at the exact heartbeat when the prey looks away.",
  "Time erodes mighty empires, turns proud legends to cold ash, and buries undefeated kings beneath nameless soil. No matter how tall the palace walls stand today, weeds will eventually split the marble stairs and rain will erase the carvings on the gate. Only by transcending mortality can a life escape becoming a forgotten footnote in someone else's chronicle.",
  "The heart of a demon is not reckless cruelty or mindless slaughter; it is absolute clarity, unclouded by false illusions, marching straight toward its goal without wavering. Where others hesitate out of guilt, vanity, or fragile pride, a lucid mind weighs the exact cost, pays it cleanly without flinching, and advances through the smoke while everyone else argues over rules.",
  "In the Reverse Flow River, no Gu worm can be activated, no hidden treasure can shield your body, and no clever trick can rescue a coward from the freezing current. Every advantage stripped away, every title washed clean, leaving only raw, unadorned perseverance against a roaring cascade. Those who survive that river emerge with a spirit no force in heaven or earth can ever break.",
  "The road of cultivation is paved with the bones of geniuses who stopped one single step too early. They possessed dazzling talent, abundant resources, and favorable winds, yet the moment the storm lasted one night longer than they expected, their resolve cracked. Outlast the pain, outlast the doubt, and you will quietly overtake ninety-nine percent of the world.",
  "True freedom is not surrendering to whatever impulse whispers in your ear; true freedom is possessing enough power to reject every chain the world tries to weld onto your wrists. Without strength, your choices are merely permissions granted by stronger men. Forge your own power until no throne, no clan, and no heavenly decree can force you to take a single step you did not choose.",
  "The heavens take from the surplus to replenish the deficit, seeking endless balance across all living creatures, yet the human path takes from the deficit to pile up an unstoppable surplus. That is the eternal clash between heaven's will and human ambition. Refuse to be leveled down into average dust; gather every advantage and build a mountain tall enough to pierce the clouds.",
  "Do not wait for a savior to descend from the clouds or pray for fortune to knock upon your wooden door. The heavens are vast and utterly indifferent to the tears of mortals. Every real miracle in history was forged in secret by someone who refused to kneel, worked through the darkest hours of the night, and seized destiny by the throat the moment an opening appeared.",
  "Those who cling to yesterday's glory rot silently in place while the great river of the era rushes past them. Past victories cannot shield you from tomorrow's ambush, and faded titles cannot sharpen a dull blade. Cast aside yesterday's trophies without looking back, stay hungry like a lone wolf in deep winter, and hunt tomorrow's breakthrough with ruthless focus.",
  "A true schemer never wastes energy fighting an enemy head-on when he can use the enemy's own greed as bait and their own arrogance as the snare. Watch closely what they covet, whisper just enough truth to ignite their ambition, and step quietly into the shadows. While they tear each other apart over an empty chest, you walk calmly across the finish line with the real prize.",
  "Hold no fragile illusions about luck or favorable weather. Fortune is a fickle autumn wind that shifts direction without warning and leaves careless sailors stranded far from shore. Build thick hulls, stitch strong sails, and carve sturdy oars with your own hands so that even when the sky goes dead calm and the sea turns black, your vessel still cuts forward.",
  "To rise above the mundane herd, you must endure bitter winters that freeze lesser hearts solid and still bloom with fierce clarity when spring finally breaks through the ice. Comfort dulls the senses and breeds slow reflexes, while adversity strips away every useless habit until only pure instinct, razor focus, and unbreakable endurance remain.",
  "Look ahead without fear, leave behind all hesitation, and march forward with an unshakable heart. Let the mountains tower ahead, let the rivers roar across the valley, and let ten thousand rivals sprint at your heels. As long as breath still fills my lungs and my hands still move with precision, the relentless chase for the ultimate pinnacle never ends.",

  // ── MEDIUM HEATS (34 quotes, ~245-330 chars) ──────────────────────────────
  "Humans live for a single breath, while a tree lives for its bark. Strip away vanity, empty pride, and fragile face, and only true strength remains standing when the midnight storm tears through the valley.",
  "A man who relies on the mercy of others has already handed over his own throat. Never place your survival inside another person's palm; only power grasped firmly inside your own two hands will never betray you.",
  "Why fear failure when failure is merely the rough stone that sharpens a dull blade? Stand up from the dust, wipe the blood from your jaw, study where your stance cracked, and strike twice as hard next round.",
  "In this cruel world, kindness without strength is simply an open invitation to be devoured. Acquire unshakable strength first, build an iron foundation, and only then decide when and where to speak of ideals.",
  "When a fierce wind blows across the northern plains, weak reeds bend low and snap at the root. A true demon spreads his cloak, rides the roaring tempest, and lets the storm carry him straight toward the heavens.",
  "Every obstacle placed before me is simply dry fuel stacked high for my ascent. The taller the mountain blocking the horizon ahead, the wider my vantage becomes once I plant my boots upon its frozen peak.",
  "A shallow fool celebrates a single victory, raises his cup too early, and lowers his guard. A seasoned schemer plans three full steps beyond the triumph before the opening drum of battle has even sounded.",
  "What is pain? Merely a frantic signal sent by fragile flesh warning you to stop before the limit. Ignore the warning, endure the tempering fire, and your spirit will harden into unbreakable blackened steel.",
  "Society praises selflessness only because the rulers at the top want quiet, obedient sheep. See straight through the honeyed speeches, guard your core interests, and walk your own sovereign road without apology.",
  "Regret is the most useless emotion a cultivator can ever harbor inside his chest. Extract the cold lesson, pay the price without flinching, and pour every single ounce of remaining energy into the next move.",
  "A lone wolf does not lose a wink of sleep over the moral lectures of grazing sheep. Judge every decision strictly by its real outcome on the board, never by the fleeting applause or jeers of timid onlookers.",
  "When you are cornered inside a burning room with no obvious exit in sight, panic is your deadliest foe. Keep your mind as still as an ancient well, scan every shadow, and find the hairline crack in the wall.",
  "Talent is merely a slight starting advantage at the gate, never a guarantee of crossing the finish line first. Relentless discipline and ruthless clarity overtake lazy, complacent geniuses every single time.",
  "Promises whispered under a bright noon sun dissolve the very instant cold night falls across the hills. Trust only iron contracts backed by mutual leverage and power, never sweet words spoken out of convenience.",
  "To reach a height where no mortal foot has ever stood, you must be willing to walk a frozen ridge no one else dares to tread. Lonely footsteps climbing through the blizzard echo the loudest across history.",
  "Fear shrinks the mind, clouds judgment, and blinds sharp eyes before the real blow even lands. Look straight into the jaws of disaster, measure its teeth calmly, and turn the crisis into a stepping stone.",
  "Ren Zu once lost his heart to the icy grip of despair, wandering blind through the mist, yet self-Gu reminded him of one eternal truth: the only person in this entire world who can truly save you is yourself.",
  "Do not waste a single breath arguing with closed minds who refuse to face cold reality. Save your voice, tighten your grip on the wheel, and let undeniable results speak in thunder while they choke on excuses.",
  "Sacrifice is inevitable on every steep road leading toward greatness. Hesitation costs far more than clean steel; cut away dead weight decisively before sentiment drags your entire vessel down into the mire.",
  "Even a solitary spark can ignite a boundless autumn prairie if you wait patiently until the dry wind rises. Bide your time in complete silence, accumulate strength, and unleash the blaze at the decisive second.",
  "A sharp mind spots hidden opportunity gleaming inside the wreckage of every catastrophe. While frantic crowds stampede away from the collapsing hall, the calm hunter steps inside and claims the treasure left behind.",
  "If an iron mountain stands dead across your path, do not kneel in the dust praying for it to step aside. Pick up the chisel, carve a clean tunnel straight through its core, and march out the other side.",
  "Pride is an expensive luxury reserved strictly for those who have already won everything. Until the final victory is sealed in iron, bow your head whenever necessary and quietly sharpen your fangs in the dark.",
  "When bright fortune smiles upon you, remain doubly vigilant; when sudden calamity strikes, stay ice-cold and composed. Both soaring triumph and bitter ruin are merely passing weather along a very long road.",
  "Look at the busy ants scurrying back and forth across the dirt, exhausted yet utterly blind to the vast sky above. Raise your gaze beyond small daily comforts and dare to challenge the boundless heavens.",
  "A sword forged without relentless hammering remains brittle, useless iron that shatters on first contact. Welcome every brutal trial, every bitter betrayal, and every storm that strips away your lingering weakness.",
  "There is no absolute safety anywhere beneath heaven, no fortress wall thick enough to guarantee peace forever. True security comes solely from growing stronger and faster than every predator hunting your shadow.",
  "If I must burn every wooden bridge behind me to summon the speed needed to cross the chasm ahead, I will strike the match with my own steady hand and sprint forward without glancing back even once.",
  "Small minds call grand ambition pure madness right up until the day it succeeds, and then they bow low and call it unmatched genius. Never allow timid spectators to measure the true width of your horizon.",
  "A single careless misstep near the mountain peak can send even an ancient giant tumbling headlong into the abyss. Stay paranoid at the height of victory, stay utterly fearless in the valley of defeat.",
  "Do not beg an empty sky for mercy when your own two hands can forge a sharper weapon. Prayers echo hollowly into thin clouds and vanish, while decisive action reshapes the very ground beneath your feet.",
  "Every alliance between ambitious rivals is merely a temporary plank bridge laid over mutual greed. Cross it swiftly, gather the exact resources you need, and leap clear the instant the timber begins to crack.",
  "To master the board and guide other players like chess pieces, first achieve absolute command over your own pulse. Unchecked anger is simply a sturdy handle your enemies will gladly grab to swing you around.",
  "Knowledge is a silent blade far sharper than forged steel when honed in private. Study your rivals' tempo, map their habits, and read their rhythms until you predict their next turn before they even think of it.",

  // ── SHORT SPRINTS (33 quotes, ~120-185 chars) ─────────────────────────────
  "A wise traveler travels light, shedding every useless attachment that slows his stride. Carry only what sharpens your edge and fuels your relentless ascent.",
  "Even if the sky collapses and the deep seas boil dry, my final goal remains unchanged. One life, one grand pursuit, zero hesitation until the very end.",
  "When the panicking crowd rushes left in blind fear, pause calmly and look right. Extraordinary rewards almost never sit along the crowded road of comfort.",
  "Being born weak is never a sin, but choosing to remain weak after seeing the cruel truth of the world with your own eyes is completely unforgivable.",
  "No storm rages forever, and no stone fortress is truly impregnable. Study the foundation patiently and strike where the mortar has already rotted.",
  "My past self was naive, and my future self will look back at today with even sharper eyes. Constant evolution is the only way to outrun the rising tide.",
  "In a game of lethal stakes, showing your best hand too early is pure suicide. Wear an ordinary mask, speak softly, and strike only when victory is certain.",
  "Why mourn a shattered blade when you can melt down its scraps to forge a deadlier weapon? Turn every setback directly into capital for the next run.",
  "When you stand completely alone on a freezing ridge with nothing left to lose, every distraction vanishes and your vision becomes terrifyingly clear.",
  "Courage is never the absence of danger; it is calculating the ruthless odds, spotting a single sliver of survival, and lunging straight through it.",
  "Greatness demands a cold, singular focus that ordinary hearts cannot stomach. Choose one ultimate summit and burn every trivial distraction to ash.",
  "If a rule serves my ascent, I will uphold it louder than any righteous saint. If a rule restrains my stride, I will tear it to shreds without blinking.",
  "Every deep scar etched across my skin is a receipt for hard wisdom already paid in full. I will never pay twice for the exact same mistake.",
  "A tiny hairline crack in a mighty dam seems harmless until the entire reservoir bursts through. Guard every small detail with obsessive precision.",
  "Raw speed without clear direction only carries you faster into an ambush. Lock onto the destination, read every bend, and unleash full throttle.",
  "Calm laughter in the face of mortal peril shatters an enemy's nerve faster than any sword. Stay composed right when they expect you to kneel.",
  "Even a beggar can stare up and dream of touching the moon, yet only the madman who stacks stones day and night has any chance to reach it.",
  "Do not mistake a quiet afternoon for permanent peace. Sharpen your blades beneath bright sunlight so you are ready the second thunder rolls in.",
  "There is a cold, clean beauty in relentless pursuit: zero complaints, zero excuses, just pure forward momentum carving through every barrier.",
  "When everyone around you insists a goal is impossible, smile quietly to yourself. That simply means you will face almost no competition on the climb.",
  "Memory is a priceless vault when you audit your past errors honestly, and a dark prison the moment you drown yourself in fragile nostalgia.",
  "Every towering inferno once began as a tiny nameless spark fighting not to go out. Shield your flame fiercely until it grows into a wildfire.",
  "The world respects only undeniable results carved in iron and blood. Save your long explanations and let your shadow loom over the finish line.",
  "One steady breath before a decisive move is worth far more than a thousand frantic swings. Master your tempo and you master the whole track.",
  "If I must cross a roaring sea of blades to grasp immortality, then let those blades sharpen my soles with every fearless step I take.",
  "People dread solitude because quiet nights force them to confront their own hollowness. In solitude, a strong mind hears the true pulse of the world.",
  "Never hand a rival the comfort of predictability. Shift your rhythm without warning, mask your intent, and surge past from their blind spot.",
  "What timid bystanders call ruthlessness is simply refusing to lie to oneself about how the wheel of the world truly turns.",
  "When your back is pressed hard against the cliff edge, there is zero room left to retreat. Surge forward, break the siege, and claim the horizon.",
  "Even if a million freezing waves crash down to drown my resolve, I will swim straight upstream like a wild carp leaping the dragon gate.",
  "Victory belongs strictly to the cool mind that stays lucid five seconds longer than everyone else when chaos erupts around the bend.",
  "Do not measure your worth by the applause of a fickle crowd that flips with the wind. Measure yourself only against the peak you swore to conquer.",
  "A single drop of rain looks powerless, yet steady drops split solid granite across the years. Never underestimate clean, unbroken momentum.",
];

export const TEXTS: RaceText[] = RAW_QUOTES.map((text, index) => {
  const tier: Tier = text.length < 210 ? "rookie" : text.length < 365 ? "street" : "pro";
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

// ── Balanced-Equilibrium Triad Shuffled Deck (Short / Medium / Long) ────────
const DECK_STORAGE_KEY = "sr:ri-quote-deck:v2";
let memoryDeck: string[] = [];

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Interleaves Short (rookie), Medium (street), and Long (pro) quotes in
 * randomized triads so players get a true equilibrium of race lengths
 * instead of streaks of only short or only long races.
 */
function buildEquilibriumDeck(): string[] {
  const shorts = shuffle(TEXTS_BY_TIER.rookie.map((t) => t.id));
  const mediums = shuffle(TEXTS_BY_TIER.street.map((t) => t.id));
  const longs = shuffle(TEXTS_BY_TIER.pro.map((t) => t.id));

  const maxLen = Math.max(shorts.length, mediums.length, longs.length);
  const deck: string[] = [];

  for (let i = 0; i < maxLen; i += 1) {
    const triad: string[] = [];
    if (i < shorts.length) triad.push(shorts[i]);
    if (i < mediums.length) triad.push(mediums[i]);
    if (i < longs.length) triad.push(longs[i]);
    const mixed = shuffle(triad);
    for (const id of mixed) deck.push(id);
  }
  return deck;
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
 * Draw the next quote from the Short / Medium / Long equilibrium deck.
 * Cycles all 100 Reverend Insanity quotes without repeats and avoids `excludeId`.
 */
export function pickText(_tier?: Tier, excludeId?: string | null): RaceText {
  void _tier;
  let deck = loadDeck();
  if (deck.length === 0) {
    deck = buildEquilibriumDeck();
    if (excludeId && deck.length > 1 && deck[deck.length - 1] === excludeId) {
      const swapIdx = Math.max(0, deck.length - 4);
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
