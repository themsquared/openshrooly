/**
 * Mushroom grow symptom diagnoser. Pure data and resolvers, shared by the page script
 * (js/tools.js), the build (scripts/tools/index.js), and unit tests.
 *
 * URL state is ?stage=&see=&check=. Unknown values are dropped, never interpolated into HTML.
 */

export const URGENCY = {
  normal: { id: "normal", label: "Normal" },
  easy: { id: "easy", label: "Easy fix" },
  act: { id: "act", label: "Act now" },
  toss: { id: "toss", label: "Toss it safely" },
};

export const STAGES = [
  { id: "colonizing", label: "Colonizing", hint: "White growth is spreading through the bag or block" },
  { id: "pinning", label: "Pinning", hint: "You are waiting for pins, or tiny pins just showed up" },
  { id: "fruiting", label: "Fruiting", hint: "Mushrooms are growing out of the block" },
  { id: "harvest", label: "Harvest and storage", hint: "Picking, storing, or a kit that already fruited" },
  { id: "unsure", label: "Not sure", hint: "Skip this and pick what you see" },
];

const ALL = ["colonizing", "pinning", "fruiting", "harvest", "unsure"];

export const SYMPTOMS = [
  {
    id: "spots",
    label: "Green, blue, or black spots",
    hint: "Colored patches or powder on the block or mushrooms",
    stages: ALL,
    defaultOutcome: "spots-mold",
    check: {
      id: "wipe",
      question: "Does the color wipe off onto a dry cotton swab?",
      hint: "Press a dry cotton swab on the patch. Do not sniff the block.",
      options: [
        { id: "wipes", label: "Yes, color comes off on the swab", outcome: "spots-mold" },
        { id: "stays", label: "No, the color stays put", outcome: "spots-color" },
        { id: "skip", label: "Not sure", outcome: "spots-mold" },
      ],
    },
  },
  {
    id: "yellow-liquid",
    label: "Yellow or amber liquid on white mycelium",
    hint: "Clear or cloudy droplets on the white growth",
    stages: ["colonizing", "pinning", "fruiting", "unsure"],
    defaultOutcome: "metabolites",
    check: {
      id: "smell",
      question: "How does the block smell?",
      hint: "Trust your nose over your eyes. Do not put your face in the bag.",
      options: [
        { id: "earthy", label: "Clean and earthy, like mushrooms or forest soil", outcome: "metabolites" },
        { id: "sour", label: "Sour, sweet, rotten, or fishy", outcome: "bacteria-liquid" },
        { id: "skip", label: "Not sure", outcome: "metabolites" },
      ],
    },
  },
  {
    id: "gnats",
    label: "Tiny dark flies or gnats",
    hint: "Small black flies around the kit, or white larvae in the block",
    stages: ALL,
    defaultOutcome: "gnats-adults",
    check: {
      id: "larvae",
      question: "Do you see white larvae with black heads in the block?",
      hint: "Pull a little substrate from a damp corner and look closely.",
      options: [
        { id: "adults", label: "Just a few flies, no larvae", outcome: "gnats-adults" },
        { id: "larvae", label: "Yes, larvae, or the white growth looks thin and patchy", outcome: "gnats-loss" },
        { id: "skip", label: "Not sure", outcome: "gnats-adults" },
      ],
    },
  },
  {
    id: "stalled",
    label: "Nothing pinning, or a stalled grow kit",
    hint: "Days or weeks with no pins and no mushrooms",
    stages: ["colonizing", "pinning", "fruiting", "unsure"],
    defaultOutcome: "stalled-trigger",
    check: {
      id: "white",
      question: "Is the block white all the way through?",
      hint: "Look for brown sawdust or straw still showing. That means it is still eating.",
      options: [
        { id: "not-white", label: "No, I can still see the substrate", outcome: "stalled-colonizing" },
        { id: "white", label: "Yes, it is firm and white", outcome: "stalled-trigger" },
        { id: "skip", label: "Not sure", outcome: "stalled-trigger" },
      ],
    },
  },
  {
    id: "leggy",
    label: "Long skinny stems with tiny caps",
    hint: "Stems stretch, caps stay small, or oysters look like coral",
    stages: ["pinning", "fruiting", "unsure"],
    defaultOutcome: "leggy-air",
    check: {
      id: "light",
      question: "Are the caps pale, and do the stems bend toward a window or lamp?",
      hint: "Normal color with long stems is stale air. Pale and leaning is light.",
      options: [
        { id: "air", label: "Normal color, just long and skinny", outcome: "leggy-air" },
        { id: "light", label: "Pale caps, stems leaning toward light", outcome: "leggy-light" },
        { id: "skip", label: "Not sure", outcome: "leggy-air" },
      ],
    },
  },
  {
    id: "cracked",
    label: "Dry, cracked, or yellowing caps",
    hint: "Caps look leathery, split, or curl up at the edges",
    stages: ["pinning", "fruiting", "harvest", "unsure"],
    defaultOutcome: "cracked-dry",
    check: {
      id: "draft",
      question: "Is a fan, heater, or vent blowing straight on them?",
      hint: "Direct air dries caps even when the room feels fine.",
      options: [
        { id: "draft", label: "Yes, air is blowing on them", outcome: "cracked-draft" },
        { id: "dry", label: "No, they just look dry", outcome: "cracked-dry" },
        { id: "skip", label: "Not sure", outcome: "cracked-dry" },
      ],
    },
  },
  {
    id: "fuzzy-feet",
    label: "Fuzzy white fuzz at the base",
    hint: "White fuzz on stems, sometimes called fuzzy feet",
    stages: ["pinning", "fruiting", "unsure"],
    defaultOutcome: "fuzzy-air",
    check: {
      id: "color",
      question: "Is the fuzz white, or does it look green, gray, or powdery?",
      hint: "White fuzz on stems is usually mycelium reaching for air, not mold.",
      options: [
        { id: "white", label: "White fuzz on the stems", outcome: "fuzzy-air" },
        { id: "color", label: "Green, gray, or powdery", outcome: "spots-mold" },
        { id: "skip", label: "Not sure", outcome: "fuzzy-air" },
      ],
    },
  },
  {
    id: "lions-mane-color",
    label: "Lion's mane turning pink, yellow, or brown",
    hint: "A lion's mane head that is no longer bright white",
    stages: ["fruiting", "harvest", "unsure"],
    defaultOutcome: "lions-mane-quality",
    check: {
      id: "firm",
      question: "Is the head firm and fresh smelling, or slimy and off?",
      hint: "Color alone is usually a quality issue. Slimy or sour means toss it.",
      options: [
        { id: "firm", label: "Firm, dry to the touch, mild smell", outcome: "lions-mane-quality" },
        { id: "slimy", label: "Slimy, wet patches, or a sour smell", outcome: "slimy-toss" },
        { id: "skip", label: "Not sure", outcome: "lions-mane-quality" },
      ],
    },
  },
  {
    id: "slimy",
    label: "Slimy or sour-smelling substrate",
    hint: "Wet slime, a sour smell, or mushrooms that feel slimy",
    stages: ALL,
    defaultOutcome: "slimy-toss",
    check: {
      id: "sour",
      question: "Does it smell sour, rotten, or fermented?",
      hint: "A clean block smells earthy. A bad smell means bacteria.",
      options: [
        { id: "sour", label: "Yes, it smells off", outcome: "slimy-toss" },
        { id: "wet", label: "No, it is just wet or sticky on the caps", outcome: "slimy-blotch" },
        { id: "skip", label: "Not sure", outcome: "slimy-toss" },
      ],
    },
  },
];

const COACH = { label: "Grow Coach, for chamber readings and a photo check", href: "/coach" };

export const OUTCOMES = {
  "spots-mold": {
    id: "spots-mold",
    urgency: "toss",
    cause: "This looks like mold, often green mold (Trichoderma). Colored powder that wipes off is spores, not the mushroom.",
    sure: "If a dry cotton swab picks up color, treat it as mold. Do not sniff or scrape it indoors.",
    steps: [
      "Do not open the bag indoors. Spores spread when you disturb them.",
      "Bag the block, seal it, and take it outside.",
      "Wipe the tent, tub, or chamber with soap and water, then 70% isopropyl alcohol, and let it dry.",
      "Wash your hands and anything that touched the block.",
      "Do not eat mushrooms from a moldy block. Start a new one.",
    ],
    links: [
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      { label: "Green mold on mushroom substrate", href: "/blog/green-mold-on-mushroom-substrate" },
      { label: "Mushroom grow kit not growing", href: "/guides/mushroom-grow-kit-not-growing" },
      COACH,
    ],
  },
  "spots-color": {
    id: "spots-color",
    urgency: "normal",
    cause: "If the color stays on the mushroom, it may be bruising, blue oyster pigment, or the brown skin shiitake grows on purpose. Mold is powdery and wipes off.",
    sure: "Watch the patch for a day. Mold often starts white, then turns green. Even brown on shiitake and blue-gray pins on blue oyster are normal.",
    steps: [
      "Photograph the patch now, then again in 24 hours.",
      "If it turns green, gray, or powdery, bag the block and remove it.",
      "On shiitake, even leathery brown is the browning stage. Fuzzy green on that brown is not.",
      "On blue oyster, blue-gray pins with a cap shape are the crop. Blue-green powder on flat substrate is mold.",
      "Keep growing if the rest of the block stays white, smells earthy, and the patch does not spread.",
    ],
    links: [
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      { label: "Green mold on mushroom substrate", href: "/blog/green-mold-on-mushroom-substrate" },
      { label: "Blue oyster grow profile", href: "/profiles/blue-oyster" },
      { label: "Shiitake grow profile", href: "/profiles/shiitake" },
      COACH,
    ],
  },
  metabolites: {
    id: "metabolites",
    urgency: "normal",
    cause: "Clear pale yellow or amber beads on healthy white mycelium are usually metabolites, liquid the fungus pushes out as it matures or warms up. They are not mold.",
    sure: "Trust your nose over your eyes. A few clear beads and an earthy smell are fine. Cloudy slime or a sour smell is not.",
    steps: [
      "Gently blot pooled liquid. Do not dump it in your grow space.",
      "If the block is fully white, move it into fruiting soon. Old sealed bags pool amber liquid while they wait.",
      "Drop the temperature toward the fruiting number on the species profile.",
      "Give a little more fresh air so surfaces dry between misting, without drying the block out.",
      "If green, gray, or black fuzz shows up next to the liquid, treat it as contamination.",
    ],
    links: [
      { label: "Yellow liquid on mycelium", href: "/blog/yellow-liquid-on-mycelium" },
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      { label: "Grow timeline calculator", href: "/tools/grow-timeline" },
      { label: "Lion's mane grow profile", href: "/profiles/lions-mane" },
      COACH,
    ],
  },
  "bacteria-liquid": {
    id: "bacteria-liquid",
    urgency: "toss",
    cause: "A sour, sweet, or rotten smell with yellow liquid is bacteria, not normal metabolites. Cloudy or milky pools are the same warning.",
    sure: "If it smells off, the grow is done. Clean mycelium smells like fresh mushrooms or damp forest soil.",
    steps: [
      "Do not spawn or fruit this bag.",
      "Seal it and throw it out. Do not open it in your grow room.",
      "Clean the area with soap and water, then 70% isopropyl alcohol.",
      "Next time, keep surfaces humid but not wet, and do not leave a colonized block sealed in a warm room.",
    ],
    links: [
      { label: "Yellow liquid on mycelium", href: "/blog/yellow-liquid-on-mycelium" },
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      { label: "Fresh air planner", href: "/tools/fresh-air-planner" },
      COACH,
    ],
  },
  "gnats-adults": {
    id: "gnats-adults",
    urgency: "act",
    cause: "Those small black flies are almost always fungus gnats. Adults do not eat mushrooms. Their larvae chew mycelium and pins, and adults carry mold from block to block.",
    sure: "Sciarid gnats are black, about 3 to 5 mm, with long antennae. Fruit flies have red eyes and usually mean old mushrooms sitting around.",
    steps: [
      "Hang yellow sticky traps near the kit, not touching it, so you can count flies each day.",
      "Cover every opening with dense filter material. Flies get through smaller holes than they look.",
      "Let nearby houseplant soil dry between waterings. That is a common source indoors.",
      "Harvest on time and get spent blocks out of the house.",
      "Keep air moving so the kit is humid, not soggy.",
    ],
    links: [
      { label: "Fungus gnats in a mushroom grow", href: "/blog/fungus-gnats-in-mushroom-grow" },
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      { label: "When to harvest mushrooms", href: "/blog/when-to-harvest-mushrooms" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      COACH,
    ],
  },
  "gnats-loss": {
    id: "gnats-loss",
    urgency: "toss",
    cause: "Larvae in the block, thin patchy mycelium, or gnats plus green mold mean the kit is a loss. A second generation of larvae does real damage.",
    sure: "Sciarid larvae are white, see-through, with a shiny black head. If you also see green mold, do not try to save it.",
    steps: [
      "Bag the block and take it outside. Do not shake it indoors.",
      "Throw out tunneled, soft, or discolored mushrooms. Do not eat them.",
      "Clean the area, and check other kits in the same room.",
      "Cover openings and hang sticky traps before you start the next kit.",
    ],
    links: [
      { label: "Fungus gnats in a mushroom grow", href: "/blog/fungus-gnats-in-mushroom-grow" },
      { label: "Green mold on mushroom substrate", href: "/blog/green-mold-on-mushroom-substrate" },
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      COACH,
    ],
  },
  "stalled-colonizing": {
    id: "stalled-colonizing",
    urgency: "normal",
    cause: "The block is still colonizing. Pins wait until the mycelium has claimed the food. Opening early is the usual reason a kit sits for weeks with nothing.",
    sure: "A ready block is white all the way through, firm, and you cannot see much substrate. Brown patches mean give it more time, closed.",
    steps: [
      "Leave the bag closed. Keep it warm and dark.",
      "Check the species colonization time on the grow timeline calculator.",
      "If the room is cool, move it somewhere a bit warmer, still out of sun.",
      "Wait until it is white all the way through, then open it the way the kit says.",
      "If you see green, black, or slime, stop and treat it as contamination.",
    ],
    links: [
      { label: "Mushroom grow kit not growing", href: "/guides/mushroom-grow-kit-not-growing" },
      { label: "Why are my mushrooms not pinning?", href: "/guides/mushrooms-not-pinning" },
      { label: "Grow timeline calculator", href: "/tools/grow-timeline" },
      { label: "How long does it take to grow mushrooms?", href: "/guides/how-long-to-grow-mushrooms" },
      { label: "Conditions for every species", href: "/grow" },
      COACH,
    ],
  },
  "stalled-trigger": {
    id: "stalled-trigger",
    urgency: "easy",
    cause: "A white block that will not pin usually has not been told to fruit. Pins form when a finished block gets cooler air, more fresh air, higher humidity, and light.",
    sure: "Give those four a week. Most blocks start. If it shrinks from the bag, smells sour, or shows colored patches, it may be old or contaminated.",
    steps: [
      "Open the bag where the kit says, or cut an X, so the block meets fresh air.",
      "Keep the cut surface damp, not wet. Mist the air and the walls, not a puddle on the block.",
      "Give about 12 hours a day of room light or indirect daylight. A dark closet stalls pins.",
      "Drop the temperature a few degrees from colonization, unless you are growing a warm species like pink oyster.",
      "If a fully white block still does nothing after a week, soak it in cold water for a few hours, drain it, and put it back.",
    ],
    links: [
      { label: "Why are my mushrooms not pinning?", href: "/guides/mushrooms-not-pinning" },
      { label: "Mushroom grow kit not growing", href: "/guides/mushroom-grow-kit-not-growing" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      { label: "Grow timeline calculator", href: "/tools/grow-timeline" },
      { label: "How to fruit an oyster mushroom kit", href: "/blog/how-to-fruit-an-oyster-mushroom-kit" },
      COACH,
    ],
  },
  "leggy-air": {
    id: "leggy-air",
    urgency: "easy",
    cause: "Long, thin stems with small caps almost always mean too much carbon dioxide from too little fresh air. The mushrooms are stretching to reach open air.",
    sure: "Normal color plus long stems is stale air. Oysters that look like coral or tubes are the classic sign.",
    steps: [
      "Add fresh air. Fan a tent four or more times a day, add holes, or prop the lid a little.",
      "In a chamber, check that the fan runs and the profile matches the species.",
      "Size the fan cycle with the fresh air planner.",
      "Keep humidity up while you add air. Mist the walls more often if the extra air dries things out.",
      "This flush may stay leggy. It is still safe to eat if it looks and smells normal. The next flush should look better.",
    ],
    links: [
      { label: "Long, leggy mushroom stems", href: "/guides/leggy-mushroom-stems" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      { label: "Fresh air planner", href: "/tools/fresh-air-planner" },
      { label: "Pearl oyster grow profile", href: "/profiles/pearl-oyster" },
      COACH,
    ],
  },
  "leggy-light": {
    id: "leggy-light",
    urgency: "easy",
    cause: "Pale caps and stems that lean toward a window mean the mushrooms are stretching for light. Fresh air is still worth checking, because both problems can stack.",
    sure: "Stems long and caps small but normal color: fresh air. Caps pale and stems bending toward one side: light.",
    steps: [
      "Give about 12 hours a day of indirect light, from above or in front of the opening.",
      "Face the cut toward the light and toward open air, not into a corner.",
      "Move the block out of a dark closet or cupboard.",
      "If stems are still skinny after the light is good, add more fresh air.",
    ],
    links: [
      { label: "Long, leggy mushroom stems", href: "/guides/leggy-mushroom-stems" },
      { label: "Do mushrooms need light?", href: "/blog/do-mushrooms-need-light" },
      { label: "Fresh air planner", href: "/tools/fresh-air-planner" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      COACH,
    ],
  },
  "cracked-dry": {
    id: "cracked-dry",
    urgency: "easy",
    cause: "Dry, cracked, or curled caps mean the mushrooms are losing water faster than the block can supply it. The air is usually drier than the species wants.",
    sure: "If the cut surface looks pale and dry, or pins yellow and stall, humidity is too low. Cracked shiitake caps can be normal in dry, cool air.",
    steps: [
      "Put the block in a humidity tent or chamber if it is sitting out in the room.",
      "Mist the tent walls two or three times a day. Mist the air above the mushrooms, not a puddle on the caps.",
      "Keep it away from heaters, the stove, and air vents.",
      "Soak a spent block in cold water for a few hours before the next flush.",
      "Harvest anything that is already cracking. It is safe to eat if it is firm and smells normal.",
    ],
    links: [
      { label: "Dry or cracked mushroom caps", href: "/guides/dry-cracked-mushroom-caps" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      { label: "Fresh air planner", href: "/tools/fresh-air-planner" },
      { label: "Growing mushrooms in winter", href: "/blog/growing-mushrooms-in-winter" },
      COACH,
    ],
  },
  "cracked-draft": {
    id: "cracked-draft",
    urgency: "easy",
    cause: "A fan, heater, or vent blowing straight on the block dries the caps even when room humidity is fine. You want gentle air changes, not a constant breeze.",
    sure: "Cracks on the side facing the draft, with the other side looking fine, point to direct airflow.",
    steps: [
      "Move the block out of the draft, or turn the fan so it does not hit the mushrooms.",
      "Keep regular fresh air. Cutting all airflow will make stems stretch.",
      "Raise humidity around the block with a tent, misted walls, or a humidifier.",
      "Harvest cracked mushrooms if they are otherwise firm and clean.",
    ],
    links: [
      { label: "Dry or cracked mushroom caps", href: "/guides/dry-cracked-mushroom-caps" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      { label: "Fresh air planner", href: "/tools/fresh-air-planner" },
      COACH,
    ],
  },
  "fuzzy-air": {
    id: "fuzzy-air",
    urgency: "easy",
    cause: "White fuzz on stems is usually mycelium reaching for fresh air, sometimes called fuzzy feet. It is not mold.",
    sure: "White cottony fuzz on stems goes away when you add air changes. Green, gray, or powdery growth is mold.",
    steps: [
      "Add more fresh air. Fan more often, open more holes, or check the chamber fan.",
      "Keep humidity up so the extra air does not dry the caps.",
      "Do not scrape the fuzz off. Let the next flush grow in better air.",
      "The mushrooms are still safe to eat if they look and smell normal.",
    ],
    links: [
      { label: "Long, leggy mushroom stems", href: "/guides/leggy-mushroom-stems" },
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      { label: "Fresh air planner", href: "/tools/fresh-air-planner" },
      COACH,
    ],
  },
  "lions-mane-quality": {
    id: "lions-mane-quality",
    urgency: "easy",
    cause: "Yellow usually means the head is aging or the air is too dry. Pink on a young head is often a light stress color. Brown is bruising or warm storage. A firm, fresh smelling head is a quality issue, not a safety one.",
    sure: "Pick yellowing lion's mane today. It can taste bitter if you wait. A slimy, sour, or moldy head goes in the compost.",
    steps: [
      "Harvest now if the spines are yellowing or the head is past bright white.",
      "Trim bruised or yellow bits and cook the rest soon.",
      "For the next flush, cut light to about 12 hours a day and keep the head out of a strong draft.",
      "Raise humidity and shorten the fan if spines yellow on the side facing a vent.",
      "Store picked lion's mane cold, in a paper bag, and eat it within a few days.",
    ],
    links: [
      { label: "Lion's mane turning pink, yellow, or brown", href: "/blog/lions-mane-turning-pink-yellow-or-brown" },
      { label: "Dry or cracked mushroom caps", href: "/guides/dry-cracked-mushroom-caps" },
      { label: "How to fruit a lion's mane kit", href: "/blog/how-to-fruit-a-lions-mane-kit" },
      { label: "Lion's mane grow profile", href: "/profiles/lions-mane" },
      { label: "When to harvest mushrooms", href: "/blog/when-to-harvest-mushrooms" },
      COACH,
    ],
  },
  "slimy-toss": {
    id: "slimy-toss",
    urgency: "toss",
    cause: "Wet slime and a sour smell are bacteria. The substrate is breaking down, and the mushrooms are not worth the risk.",
    sure: "If it smells sour, fermented, or foul, trust your nose. Bag it. Do not try to dry it out and keep going.",
    steps: [
      "Seal the block and take it outside. Do not open it in your grow room.",
      "Do not eat anything that grew on or near it.",
      "Clean the tent, tub, or chamber with soap and water, then 70% isopropyl alcohol.",
      "Next grow, avoid standing water on the block and keep gentle fresh air moving.",
    ],
    links: [
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      { label: "Yellow liquid on mycelium", href: "/blog/yellow-liquid-on-mycelium" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      COACH,
    ],
  },
  "slimy-blotch": {
    id: "slimy-blotch",
    urgency: "act",
    cause: "Yellow or brown sticky spots on wet caps are often bacterial blotch from water sitting on the mushrooms. The block can still be saved if it smells earthy and is not slimy through.",
    sure: "If the substrate itself is slimy or sour, toss it. If only the caps are sticky, harvest the clean ones and add air.",
    steps: [
      "Stop misting the mushrooms. Mist the walls and the air above.",
      "Add fresh air so surfaces can dry between misting cycles.",
      "Harvest clean, firm mushrooms. Toss any that are slimy or smell off.",
      "Do not let water pool on the block.",
    ],
    links: [
      { label: "Is my mushroom block contaminated?", href: "/guides/mushroom-contamination" },
      { label: "Humidity and fresh air", href: "/guides/humidity-and-fresh-air" },
      { label: "Fresh air planner", href: "/tools/fresh-air-planner" },
      { label: "When to harvest mushrooms", href: "/blog/when-to-harvest-mushrooms" },
      COACH,
    ],
  },
};

const byId = (list, id) => (id && list.some((item) => item.id === id) ? id : "");

export function stageById(id) {
  return STAGES.find((s) => s.id === id) || null;
}

export function symptomById(id) {
  return SYMPTOMS.find((s) => s.id === id) || null;
}

export function symptomsForStage(stageId) {
  if (!stageId || stageId === "unsure") return SYMPTOMS;
  return SYMPTOMS.filter((s) => s.stages.includes(stageId));
}

export function parseDiagnoseState(input) {
  let params;
  if (input instanceof URLSearchParams) {
    params = input;
  } else if (input && typeof input === "object") {
    params = new URLSearchParams();
    if (input.stage) params.set("stage", input.stage);
    if (input.see) params.set("see", input.see);
    if (input.check) params.set("check", input.check);
  } else {
    params = new URLSearchParams(String(input || "").replace(/^\?/, ""));
  }
  const stage = byId(STAGES, params.get("stage"));
  const allowed = symptomsForStage(stage);
  const see = byId(allowed, params.get("see"));
  const symptom = symptomById(see);
  const check = symptom?.check ? byId(symptom.check.options, params.get("check")) : "";
  return { stage, see, check };
}

export function serializeDiagnoseState(state, search = "") {
  const params = new URLSearchParams(search);
  for (const key of ["stage", "see", "check"]) params.delete(key);
  if (state.stage) params.set("stage", state.stage);
  if (state.see) params.set("see", state.see);
  if (state.check) params.set("check", state.check);
  const q = params.toString();
  return q ? `?${q}` : "";
}

export function diagnoseStep(state) {
  if (!state.stage) return "stage";
  if (!state.see) return "see";
  const symptom = symptomById(state.see);
  if (symptom?.check && !state.check) return "check";
  return "result";
}

export function resolveDiagnosis(state) {
  const parsed = parseDiagnoseState(state);
  const symptom = symptomById(parsed.see);
  if (!symptom) return null;
  if (symptom.check && !parsed.check) return null;
  const option = symptom.check?.options.find((o) => o.id === parsed.check);
  const outcomeId = option?.outcome || symptom.defaultOutcome;
  return OUTCOMES[outcomeId] || null;
}

/** Every internal href the diagnoser can emit. Used to catch 404s in tests. */
export function diagnoseHrefs() {
  const hrefs = new Set(["/tools/diagnose", "/tools", "/coach", "/grow"]);
  for (const outcome of Object.values(OUTCOMES)) {
    for (const link of outcome.links) hrefs.add(link.href);
  }
  return [...hrefs].sort();
}

export function diagnoseCopyStrings() {
  const out = [];
  for (const s of STAGES) out.push(s.label, s.hint);
  for (const s of SYMPTOMS) {
    out.push(s.label, s.hint);
    if (s.check) {
      out.push(s.check.question, s.check.hint);
      for (const o of s.check.options) out.push(o.label);
    }
  }
  for (const u of Object.values(URGENCY)) out.push(u.label);
  for (const o of Object.values(OUTCOMES)) {
    out.push(o.cause, o.sure, ...o.steps);
    for (const l of o.links) out.push(l.label);
  }
  return out;
}
