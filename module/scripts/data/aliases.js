/**
 * Known external JSON (2024 / 2014) -> Foundry VTT dnd5e compendium naming aliases.
 * Evolved from vttes-to-foundry's `correspondances` option.
 *
 * Keys MUST be lowercase, normalized strings (straight apostrophes, single spaces).
 * Values are arrays of alternative canonical names to try (ordered by preference).
 */
export const ALIASES = {
  spell: {
    "blindness deafness": ["blindness/deafness"],
    "hideous laughter": ["tasha's hideous laughter", "hideous laughter"],
    "tashas hideous laughter": ["tasha's hideous laughter", "hideous laughter"],
    "antipathy sympathy": ["antipathy/sympathy"],
    "enlarge reduce": ["enlarge/reduce"],
    "arcane hand": ["bigby's hand", "arcane hand"],
    "black tentacles": ["evard's black tentacles", "black tentacles"],
    "floating disk": ["tenser's floating disk", "floating disk"],
    "tiny hut": ["leomund's tiny hut", "tiny hut"],
    "faithful hound": ["mordenkainen's faithful hound", "faithful hound"],
    "magnificent mansion": ["mordenkainen's magnificent mansion", "magnificent mansion"],
    "private sanctum": ["mordenkainen's private sanctum", "private sanctum"],
    "resilient sphere": ["otiluke's resilient sphere", "resilient sphere"],
    "freezing sphere": ["otiluke's freezing sphere", "freezing sphere"],
    "secret chest": ["leomund's secret chest", "secret chest"],
    "acid arrow": ["melf's acid arrow", "acid arrow"],
    "telepathic bond": ["rary's telepathic bond", "telepathic bond"],
    "irresistible dance": ["otto's irresistible dance", "irresistible dance"],
    "instant summons": ["drawmij's instant summons", "instant summons"],
    "arcanist's magic aura": ["nystul's magic aura", "arcanist's magic aura"]
  },
  item: {
    "wooden shield": ["shield"],
    "hempen rope": ["hempen rope (50 feet)", "rope"],
    "silk rope": ["silk rope (50 feet)", "rope"],
    "bullseye lantern": ["lantern, bullseye", "bullseye lantern"],
    "hooded lantern": ["lantern, hooded", "hooded lantern"],
    "emblem": ["holy symbol", "emblem"],
    "costume": ["costume clothes", "clothes, costume", "costume"],
    "robe": ["robes", "robe"],
    "thieves tools": ["thieves' tools"],
    "alchemists supplies": ["alchemist's supplies"],
    "calligraphers supplies": ["calligrapher's supplies"]
  },
  feat: {
    "magic initiate - cleric": ["magic initiate (cleric)", "magic initiate"],
    "magic initiate - druid": ["magic initiate (druid)", "magic initiate"],
    "magic initiate - wizard": ["magic initiate (wizard)", "magic initiate"],
    "high elf lineage": ["elven lineage", "high elf"],
    "wood elf lineage": ["elven lineage", "wood elf"],
    "drow lineage": ["elven lineage", "drow"]
  },
  species: {
    "high elf": ["elf"],
    "wood elf": ["elf"],
    "drow": ["elf"]
  },
  background: {},
  class: {},
  subclass: {}
};

/**
 * Look up alias candidates for a normalized lowercase name within a category.
 * @param {string} category - One of 'spell', 'item', 'feat', 'species', 'background', 'class', 'subclass'
 * @param {string} normalizedName - Lowercase normalized name
 * @returns {string[]}
 */
export function getAliasesFor(category, normalizedName) {
  const table = ALIASES[category];
  if (!table) return [];
  return table[normalizedName] ?? [];
}
