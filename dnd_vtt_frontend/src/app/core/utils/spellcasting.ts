import {
  abilityModifier,
  proficiencyBonus,
  type Ability,
  type AbilityScores,
} from '../models/character.model';
import type {
  ClassLevel,
  DndBackground,
  DndClass,
  DndFeat,
  DndRace,
  DndSpell,
  SpellcastingAbility,
  SpellcastingDefinition,
  Subclass,
  TraitGrant,
} from '../services/content.service';

export type SpellSelectionKind = 'cantrips' | 'known' | 'spellbook' | 'prepared' | 'bonus';
export type ResolvedSpellCategory = 'known' | 'spellbook' | 'prepared' | 'always_prepared';

export interface SpellcastingClassSelection {
  cls: DndClass;
  level: number;
  subclass?: string;
  choices?: Record<string, string[]>;
}

export interface SpellcastingRaceSelection {
  race: DndRace;
  subrace?: DndRace['subraces'][number] | null;
  choices?: Record<string, string[]>;
}

export interface SpellcastingBackgroundSelection {
  background: DndBackground;
  choices?: Record<string, string[]>;
}

export interface SpellcastingFeatSelection {
  feat: DndFeat;
  scope: string;
  choices?: Record<string, string[]>;
  ability?: string;
}

// A spell handed to the character outside class/race/feat progression (DM grant — see
// CharacterService.grantSpell). Resolved as an always-available, at-will "known" spell, using
// the character's primary caster ability (if any) so attack/DC still compute when relevant.
export interface SpellcastingGrantedSpell {
  spellIndex: string;
  sourceName: string;
}

export interface SpellcastingResolverInput {
  characterLevel: number;
  abilityScores: AbilityScores;
  spells: DndSpell[];
  spellLists: Record<string, string[]>;
  classes: SpellcastingClassSelection[];
  race?: SpellcastingRaceSelection | null;
  background?: SpellcastingBackgroundSelection | null;
  feats?: SpellcastingFeatSelection[];
  spellChoices?: Record<string, string[]>;
  grantedSpells?: SpellcastingGrantedSpell[];
  // Extra slots from equipped magic items (e.g. Spellwell Tattoo), keyed by slot level.
  bonusSpellSlots?: Record<string, number>;
}

export interface SpellValidationError {
  code:
    | 'unknown_spell'
    | 'ineligible_spell'
    | 'duplicate_spell'
    | 'too_many_selections'
    | 'insufficient_eligible_spells'
    | 'missing_casting_ability';
  message: string;
  requirementKey?: string;
  spellIndex?: string;
}

export interface ResolvedSpellcastingSource {
  key: string;
  name: string;
  subclassName?: string;
  origin: 'class' | 'subclass' | 'race' | 'background' | 'feat' | 'grant';
  list: string | null;
  mode: SpellcastingDefinition['mode'] | 'granted';
  progression: SpellcastingDefinition['progression'] | 'none';
  castingAbility: Ability | null;
  spellAttackBonus: number | null;
  spellSaveDc: number | null;
  maxSpellLevel: number;
}

export interface SpellSelectionRequirement {
  key: string;
  sourceKey: string;
  sourceName: string;
  name: string;
  subclassName?: string;
  kind: SpellSelectionKind;
  destination: ResolvedSpellCategory;
  required: number;
  selectedSpellIndices: string[];
  validSelectedSpellIndices: string[];
  invalidSelectedSpellIndices: string[];
  eligibleSpellIndices: string[];
  unavailableSpellIndices: string[];
  unavailableSpellSources: Record<string, string>;
  remaining: number;
  countsAgainstLimit: boolean;
  errors: SpellValidationError[];
}

export interface ResolvedSpellOrigin {
  spellIndex: string;
  sourceKey: string;
  sourceName: string;
  subclassName?: string;
  category: ResolvedSpellCategory;
  castingAbility: Ability | null;
  spellAttackBonus: number | null;
  spellSaveDc: number | null;
  granted: boolean;
  countsAgainstLimit: boolean;
  providedBy?: string;
  freeCast?: ResolvedFreeCast;
}

export interface ResolvedFreeCast {
  key: string;
  maxUses: number;
  recovery: 'short_rest' | 'long_rest' | null;
  atWill: boolean;
  slotLevel?: number;
}

export interface SpellUpcastEffect {
  slotLevel: number;
  levelsAbove: number;
  summary: string;
  rule: string;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};

function pluralize(noun: string, count: number): string {
  if (/^(?:foot|feet)$/i.test(noun)) return count === 1 ? 'foot' : 'feet';
  if (count === 1 || /(?:s|Undead)$/i.test(noun)) return noun;
  if (/[^aeiou]y$/i.test(noun)) return `${noun.slice(0, -1)}ies`;
  return `${noun}s`;
}

/** Returns null at the spell's base level or when its rules define no upcast benefit. */
export function describeSpellUpcast(spell: DndSpell, slotLevel: number): SpellUpcastEffect | null {
  const rule = spell.higher_levels?.trim();
  const levelsAbove = slotLevel - spell.level;
  if (!rule || levelsAbove <= 0) return null;

  if (spell.index === 'scorching-ray') {
    return {
      slotLevel,
      levelsAbove,
      summary: `Creates ${3 + levelsAbove} rays total (+${levelsAbove}).`,
      rule,
    };
  }

  const dice = rule.match(/\b(damage|healing)(?:[^.]{0,100}?)increases? by (\d+)d(\d+)/i);
  if (dice) {
    return {
      slotLevel,
      levelsAbove,
      summary: `Adds ${Number(dice[2]) * levelsAbove}d${dice[3]} ${dice[1].toLowerCase()}.`,
      rule,
    };
  }

  const additional = rule.match(
    /\b(one|two|three|four|five|six|\d+) additional ([\w'-]+(?: [\w'-]+){0,2}?) for each spell slot level/i,
  );
  if (additional) {
    const perLevel = NUMBER_WORDS[additional[1].toLowerCase()] ?? Number(additional[1]);
    const total = perLevel * levelsAbove;
    const noun = additional[2].trim();
    return {
      slotLevel,
      levelsAbove,
      summary: `Adds ${total} additional ${pluralize(noun, total)}.`,
      rule,
    };
  }

  const measurement = rule.match(
    /\b(duration|radius|size|Cube)(?:[^.]{0,100}?)increases? by (\d+) (feet|foot|hours?|days?|gallons?)/i,
  );
  if (measurement) {
    const total = Number(measurement[2]) * levelsAbove;
    return {
      slotLevel,
      levelsAbove,
      summary: `Adds ${total} ${pluralize(measurement[3].toLowerCase(), total)} to the ${measurement[1].toLowerCase()}.`,
      rule,
    };
  }

  return {
    slotLevel,
    levelsAbove,
    summary:
      levelsAbove === 1
        ? 'Applies the spell’s higher-level benefit once.'
        : `Applies the spell’s higher-level benefit across ${levelsAbove} additional slot levels.`,
    rule,
  };
}

export function isSpellAttack(spell: DndSpell): boolean {
  return !!spell.mechanics?.spell_attacks?.length;
}

export function isSavingThrowSpell(spell: DndSpell): boolean {
  return !!spell.mechanics?.saving_throws?.length;
}

// The Actions tab is a quick attack reference, not a second spell list. Attack-roll spells
// belong there even when they also have a secondary save. Save-only spells stay in Spells,
// including damaging ones such as Dissonant Whispers. A no-save spell may still qualify when
// it deals rolled damage (for example, Magic Missile).
export function isSpellAttackAction(spell: DndSpell): boolean {
  if (isSpellAttack(spell)) return true;
  if (isSavingThrowSpell(spell) || !spell.mechanics?.damage_types?.length) return false;
  return resolveSpellAttackDamage(spell, 20) !== null;
}

export function resolveSpellAttackDamage(
  spell: DndSpell,
  characterLevel: number,
  abilityDamageModifier = 0,
): string | null {
  let formula = '';
  const scaling = spell.mechanics?.scaling?.values;
  if (scaling) {
    const threshold = Object.keys(scaling)
      .map(Number)
      .filter((level) => level <= characterLevel)
      .sort((a, b) => b - a)[0];
    formula = scaling[String(threshold)] ?? '';
  }
  if (!formula) {
    formula =
      spell.description.match(/\b(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+(?:\w+\s+)?damage\b/i)?.[1] ??
      spell.description.match(/\b\d+d\d+(?:\s*[+-]\s*\d+)?\b/i)?.[0] ??
      '';
  }
  if (!formula) return null;
  if (abilityDamageModifier)
    formula +=
      abilityDamageModifier > 0 ? `+${abilityDamageModifier}` : String(abilityDamageModifier);
  return formula.replace(/\s+/g, '');
}

export function resolveSpellAttackNote(spell: DndSpell, characterLevel: number): string {
  if (spell.index !== 'eldritch-blast') return '';
  const beams = characterLevel >= 17 ? 4 : characterLevel >= 11 ? 3 : characterLevel >= 5 ? 2 : 1;
  return beams === 1 ? '1 beam' : `${beams} beams · separate attack for each`;
}

export interface ResolvedSpellSlotPool {
  key: string;
  name: string;
  type: 'normal' | 'pact' | 'restricted';
  slots: Record<string, number>;
  pactSlotLevel?: number;
  allowedSpellIndices?: string[];
  recovery?: 'short_rest' | 'long_rest';
}

export interface SpellcastingResolution {
  sources: ResolvedSpellcastingSource[];
  requirements: SpellSelectionRequirement[];
  known: ResolvedSpellOrigin[];
  spellbook: ResolvedSpellOrigin[];
  prepared: ResolvedSpellOrigin[];
  alwaysPrepared: ResolvedSpellOrigin[];
  slotPools: ResolvedSpellSlotPool[];
  validationErrors: SpellValidationError[];
  isComplete: boolean;
}

interface ActiveSource extends ResolvedSpellcastingSource {
  definition?: SpellcastingDefinition;
  level: number;
  levelContent?: ClassLevel | Subclass['levels'][number];
  choices: Record<string, string[]>;
  spellSlots: Record<string, number>;
  pactMagic?: { slots: number; slot_level: number };
  cantripLimit: number;
  spellLimit: number;
  preparedLimit: number;
}

interface GrantContext {
  grant: Extract<TraitGrant, { type: 'spell_grant' }>;
  scope: string;
  origin: ResolvedSpellcastingSource['origin'];
  sourceName: string;
  subclassName?: string;
  choices: Record<string, string[]>;
  inheritedSourceKey?: string;
  sourceLevel?: number;
}

interface SpellListExpansionContext {
  grant: Extract<TraitGrant, { type: 'spell_list_expansion' }>;
  sourceKey?: string;
}

interface FeatSpellListExpansionContext {
  grant: Extract<TraitGrant, { type: 'spell_list_expansion' }>;
  scope: string;
  sourceName: string;
  choices: Record<string, string[]>;
}

interface PendingRequirement {
  key: string;
  source: ActiveSource;
  name: string;
  subclassName?: string;
  kind: SpellSelectionKind;
  destination: ResolvedSpellCategory;
  required: number;
  eligible: DndSpell[];
  countsAgainstLimit: boolean;
  granted: boolean;
  providedBy?: string;
  usesGlobalUniqueness: boolean;
  freeCast?: Extract<TraitGrant, { type: 'spell_grant' }>['freeCast'];
  freeCastKeyBase?: string;
}

interface SpellAcquisitionOwner {
  requirementKey?: string;
  sourceName: string;
}

function spellGrantProvider(context: GrantContext): string {
  if (context.subclassName) return context.subclassName;

  const provider =
    context.grant.sourceName ??
    (context.origin === 'class' ? context.grant.name : context.sourceName);
  if (context.origin === 'race') return /\btrait$/i.test(provider) ? provider : `${provider} trait`;
  if (context.origin === 'background')
    return /\bbackground$/i.test(provider) ? provider : `${provider} background`;
  if (context.origin === 'feat') return /\bfeat$/i.test(provider) ? provider : `${provider} feat`;
  return provider;
}

const MULTICLASS_SLOTS: Record<number, Record<string, number>> = {
  1: { '1': 2 },
  2: { '1': 3 },
  3: { '1': 4, '2': 2 },
  4: { '1': 4, '2': 3 },
  5: { '1': 4, '2': 3, '3': 2 },
  6: { '1': 4, '2': 3, '3': 3 },
  7: { '1': 4, '2': 3, '3': 3, '4': 1 },
  8: { '1': 4, '2': 3, '3': 3, '4': 2 },
  9: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 1 },
  10: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2 },
  11: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1 },
  12: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1 },
  13: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1 },
  14: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1 },
  15: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1, '8': 1 },
  16: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1, '8': 1 },
  17: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 2, '6': 1, '7': 1, '8': 1, '9': 1 },
  18: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3, '6': 1, '7': 1, '8': 1, '9': 1 },
  19: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3, '6': 2, '7': 1, '8': 1, '9': 1 },
  20: { '1': 4, '2': 3, '3': 3, '4': 3, '5': 3, '6': 2, '7': 2, '8': 1, '9': 1 },
};

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function maxSlotLevel(slots: Record<string, number>, pactLevel?: number): number {
  return Math.max(0, pactLevel ?? 0, ...Object.keys(slots).map(Number));
}

function resolveAbility(
  ability: SpellcastingAbility | undefined,
  choices: Record<string, string[]>,
): Ability | null {
  const value =
    typeof ability === 'string' ? ability : ability ? choices[ability.choiceKey]?.[0] : undefined;
  if (!value) return null;
  const normalized = normalize(value) as Ability;
  return ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].includes(
    normalized,
  )
    ? normalized
    : null;
}

function publicSource(source: ActiveSource): ResolvedSpellcastingSource {
  const {
    key,
    name,
    subclassName,
    origin,
    list,
    mode,
    progression,
    castingAbility,
    spellAttackBonus,
    spellSaveDc,
    maxSpellLevel,
  } = source;
  return {
    key,
    name,
    subclassName,
    origin,
    list,
    mode,
    progression,
    castingAbility,
    spellAttackBonus,
    spellSaveDc,
    maxSpellLevel,
  };
}

function createSource(
  key: string,
  name: string,
  origin: ResolvedSpellcastingSource['origin'],
  definition: SpellcastingDefinition | undefined,
  level: number,
  levelContent: ActiveSource['levelContent'],
  choices: Record<string, string[]>,
  abilityScores: AbilityScores,
  characterLevel: number,
): ActiveSource {
  const spellSlots = (levelContent?.spell_slots ?? {}) as Record<string, number>;
  const pactMagic = levelContent?.pact_magic;
  const castingAbility = resolveAbility(definition?.ability, choices);
  const modifier = castingAbility ? abilityModifier(abilityScores[castingAbility]) : null;
  const prof = proficiencyBonus(characterLevel);
  return {
    key,
    name,
    origin,
    definition,
    level,
    levelContent,
    choices,
    list: definition?.list ?? null,
    mode: definition?.mode ?? 'granted',
    progression: definition?.progression ?? 'none',
    castingAbility,
    spellAttackBonus: modifier === null ? null : prof + modifier,
    spellSaveDc: modifier === null ? null : 8 + prof + modifier,
    spellSlots,
    pactMagic,
    cantripLimit: levelContent?.cantrips_known ?? 0,
    spellLimit:
      definition?.mode === 'spellbook'
        ? (levelContent?.spells_known ?? 0)
        : definition?.mode === 'known'
          ? (levelContent?.spells_known ?? 0)
          : (levelContent?.prepared_spells ?? 0),
    preparedLimit: definition?.mode === 'spellbook' ? (levelContent?.prepared_spells ?? 0) : 0,
    maxSpellLevel: maxSlotLevel(spellSlots, pactMagic?.slot_level),
  };
}

function activeClassSources(input: SpellcastingResolverInput): ActiveSource[] {
  const sources: ActiveSource[] = [];
  for (const selection of input.classes) {
    const choices = selection.choices ?? {};
    const classLevel = selection.cls.levels.find((level) => level.level === selection.level);
    if (selection.cls.spellcasting && classLevel) {
      sources.push(
        createSource(
          selection.cls.spellcasting.key,
          selection.cls.spellcasting.name ?? selection.cls.name,
          'class',
          selection.cls.spellcasting,
          selection.level,
          classLevel,
          choices,
          input.abilityScores,
          input.characterLevel,
        ),
      );
    }

    const subclass = selection.cls.subclasses.find(
      (candidate) => candidate.name === selection.subclass,
    );
    const subclassLevel = subclass?.levels.find((level) => level.level === selection.level);
    if (subclass?.spellcasting && subclassLevel) {
      const source = createSource(
        subclass.spellcasting.key,
        subclass.spellcasting.name ?? `${selection.cls.name} (${subclass.name})`,
        'subclass',
        subclass.spellcasting,
        selection.level,
        subclassLevel,
        choices,
        input.abilityScores,
        input.characterLevel,
      );
      source.subclassName = subclass.name;
      sources.push(source);
    }
  }
  return sources;
}

function optionSpellGrants(
  grants: TraitGrant[],
  choices: Record<string, string[]>,
  context: Omit<GrantContext, 'grant'>,
): GrantContext[] {
  const out: GrantContext[] = [];
  for (const grant of grants) {
    if (grant.type === 'spell_grant') out.push({ ...context, grant });
    if (grant.type !== 'choice') continue;
    const selected = new Set(choices[grant.key] ?? []);
    for (const option of grant.options) {
      if (!selected.has(option.name)) continue;
      out.push(
        ...optionSpellGrants(option.grants ?? [], choices, {
          ...context,
          scope: `${context.scope}:option:${grant.key}:${normalize(option.name).replace(/\s+/g, '-')}`,
          sourceName: option.name,
        }),
      );
    }
  }
  return out;
}

function optionSpellListExpansions(
  grants: TraitGrant[],
  choices: Record<string, string[]>,
  sourceKey?: string,
): SpellListExpansionContext[] {
  const out: SpellListExpansionContext[] = [];
  for (const grant of grants) {
    if (grant.type === 'spell_list_expansion') out.push({ grant, sourceKey });
    if (grant.type !== 'choice') continue;
    const selected = new Set(choices[grant.key] ?? []);
    for (const option of grant.options) {
      if (selected.has(option.name)) {
        out.push(...optionSpellListExpansions(option.grants ?? [], choices, sourceKey));
      }
    }
  }
  return out;
}

function activeSpellListExpansions(
  input: SpellcastingResolverInput,
  sources: ActiveSource[],
): SpellListExpansionContext[] {
  const out: SpellListExpansionContext[] = [];
  for (const selection of input.classes) {
    const choices = selection.choices ?? {};
    const classSource = sources.find((source) => source.definition === selection.cls.spellcasting);
    for (const level of selection.cls.levels.filter((level) => level.level <= selection.level)) {
      out.push(...optionSpellListExpansions(level.grants ?? [], choices, classSource?.key));
    }
    const subclass = selection.cls.subclasses.find(
      (candidate) => candidate.name === selection.subclass,
    );
    const subclassSource =
      sources.find((source) => source.definition === subclass?.spellcasting) ?? classSource;
    for (const level of subclass?.levels.filter((level) => level.level <= selection.level) ?? []) {
      out.push(...optionSpellListExpansions(level.grants ?? [], choices, subclassSource?.key));
    }
  }
  return out;
}

function activeSpellGrants(
  input: SpellcastingResolverInput,
  sources: ActiveSource[],
): GrantContext[] {
  const contexts: GrantContext[] = [];
  if (input.race) {
    const choices = input.race.choices ?? {};
    contexts.push(
      ...optionSpellGrants(input.race.race.grants ?? [], choices, {
        scope: `race:${input.race.race.index}`,
        origin: 'race',
        sourceName: input.race.race.name,
        choices,
      }),
    );
    if (input.race.subrace) {
      contexts.push(
        ...optionSpellGrants(input.race.subrace.grants ?? [], choices, {
          scope: `race:${input.race.race.index}:subrace:${input.race.subrace.index}`,
          origin: 'race',
          sourceName: input.race.subrace.name,
          choices,
        }),
      );
    }
  }
  if (input.background) {
    const choices = input.background.choices ?? {};
    contexts.push(
      ...optionSpellGrants(input.background.background.grants ?? [], choices, {
        scope: `background:${input.background.background.index}`,
        origin: 'background',
        sourceName: input.background.background.name,
        choices,
      }),
    );
  }
  for (const selection of input.classes) {
    const choices = selection.choices ?? {};
    const classSource = sources.find((source) => source.definition === selection.cls.spellcasting);
    const classLevels = selection.cls.levels.filter((level) => level.level <= selection.level);
    for (const level of classLevels) {
      contexts.push(
        ...optionSpellGrants(level.grants ?? [], choices, {
          scope: `class:${selection.cls.index}:level:${level.level}`,
          origin: 'class',
          sourceName: selection.cls.name,
          choices,
          sourceLevel: selection.level,
          inheritedSourceKey: classSource?.key,
        }),
      );
    }
    const subclass = selection.cls.subclasses.find(
      (candidate) => candidate.name === selection.subclass,
    );
    const subclassSource =
      sources.find((source) => source.definition === subclass?.spellcasting) ?? classSource;
    for (const level of subclass?.levels.filter(
      (candidate) => candidate.level <= selection.level,
    ) ?? []) {
      contexts.push(
        ...optionSpellGrants(level.grants ?? [], choices, {
          scope: `class:${selection.cls.index}:subclass:${subclass!.index}:level:${level.level}`,
          origin: 'subclass',
          sourceName: subclass!.name,
          subclassName: subclass!.name,
          choices,
          sourceLevel: selection.level,
          inheritedSourceKey: subclassSource?.key,
        }),
      );
    }
  }
  for (const selection of input.feats ?? []) {
    const choices = {
      ...(selection.choices ?? {}),
      ...(selection.ability ? { __feat_ability__: [selection.ability] } : {}),
    };
    contexts.push(
      ...optionSpellGrants(selection.feat.grants ?? [], choices, {
        scope: `feat:${selection.scope}:${selection.feat.index}`,
        origin: 'feat',
        sourceName: selection.feat.name,
        choices,
      }),
    );
  }
  return contexts.filter(
    (context) =>
      (!context.grant.characterLevel || input.characterLevel >= context.grant.characterLevel) &&
      (!context.grant.classLevel || (context.sourceLevel ?? 0) >= context.grant.classLevel),
  );
}

function activeFeatSpellListExpansions(
  input: SpellcastingResolverInput,
): FeatSpellListExpansionContext[] {
  const expansions: FeatSpellListExpansionContext[] = [];
  const visit = (
    grants: TraitGrant[],
    choices: Record<string, string[]>,
    scope: string,
    sourceName: string,
  ) => {
    for (const grant of grants) {
      if (grant.type === 'spell_list_expansion')
        expansions.push({ grant, scope, sourceName, choices });
      if (grant.type !== 'choice') continue;
      const selected = new Set(choices[grant.key] ?? []);
      for (const option of grant.options) {
        if (selected.has(option.name))
          visit(
            option.grants ?? [],
            choices,
            `${scope}:option:${grant.key}:${normalize(option.name)}`,
            sourceName,
          );
      }
    }
  };
  for (const selection of input.feats ?? []) {
    const choices = {
      ...(selection.choices ?? {}),
      ...(selection.ability ? { __feat_ability__: [selection.ability] } : {}),
    };
    visit(
      selection.feat.grants ?? [],
      choices,
      `feat:${selection.scope}:${selection.feat.index}`,
      selection.feat.name,
    );
  }
  return expansions;
}

function spellOnList(spell: DndSpell, list: string, spellLists: Record<string, string[]>): boolean {
  const match = Object.entries(spellLists).find(
    ([candidate]) => normalize(candidate) === normalize(list),
  );
  return match?.[1].includes(spell.index) ?? false;
}

function eligibleForGrant(
  spell: DndSpell,
  grant: GrantContext['grant'],
  source: ActiveSource,
  spellLists: Record<string, string[]>,
): boolean {
  const lists =
    grant.filter?.lists ?? (grant.list ? [grant.list] : source.list ? [source.list] : []);
  if (lists.length && !lists.some((list) => spellOnList(spell, list, spellLists))) return false;
  if (
    grant.filter?.schools?.length &&
    !grant.filter.schools.some((school) => normalize(school) === normalize(spell.school))
  )
    return false;
  if (grant.filter?.minLevel !== undefined && spell.level < grant.filter.minLevel) return false;
  if (grant.filter?.maxLevel !== undefined && spell.level > grant.filter.maxLevel) return false;
  if (grant.filter?.exactLevels?.length && !grant.filter.exactLevels.includes(spell.level))
    return false;
  if (grant.filter?.ritual !== undefined && spell.ritual !== grant.filter.ritual) return false;
  if (grant.filter?.spellAttack && !spell.mechanics?.spell_attacks?.length) return false;
  if (grant.filter?.castingTimes?.length) {
    const castingTime = normalize(spell.casting_time).replace(/^1\s+/, '');
    if (
      !grant.filter.castingTimes.some(
        (time) => castingTime === normalize(time).replace(/^1\s+/, ''),
      )
    )
      return false;
  }
  return true;
}

function grantSource(
  context: GrantContext,
  sourceByKey: Map<string, ActiveSource>,
  input: SpellcastingResolverInput,
): ActiveSource {
  if (context.inheritedSourceKey && !context.grant.sourceKey)
    return sourceByKey.get(context.inheritedSourceKey)!;
  const key = `grant:${context.scope}:${context.grant.sourceKey ?? context.grant.key}`;
  const existing = sourceByKey.get(key);
  if (existing) return existing;
  const definition: SpellcastingDefinition = {
    key,
    name: context.grant.sourceName ?? context.sourceName,
    list: context.grant.list ?? context.grant.filter?.lists?.[0] ?? '',
    spells: context.grant.spells ?? [],
    ability: context.grant.ability ?? { choiceKey: '__missing_spellcasting_ability__' },
    mode: 'known',
    progression: 'full',
  };
  const source = createSource(
    key,
    definition.name!,
    context.origin === 'class' || context.origin === 'subclass' ? context.origin : context.origin,
    definition,
    input.characterLevel,
    undefined,
    context.choices,
    input.abilityScores,
    input.characterLevel,
  );
  source.mode = 'granted';
  source.progression = 'none';
  source.maxSpellLevel =
    context.grant.filter?.maxLevel ??
    Math.max(
      0,
      ...(context.grant.spells ?? []).map(
        (index) => input.spells.find((spell) => spell.index === index)?.level ?? 0,
      ),
    );
  sourceByKey.set(key, source);
  return source;
}

function reasonIneligible(spell: DndSpell, pending: PendingRequirement): string {
  if (pending.kind === 'cantrips' && spell.level !== 0) return `${spell.name} is not a cantrip.`;
  if (pending.kind !== 'cantrips' && spell.level === 0)
    return `${spell.name} is a cantrip and belongs in the Cantrips section.`;
  if (
    pending.source.definition?.spells.length &&
    !pending.source.definition.spells.includes(spell.index)
  ) {
    return `${spell.name} is not on the ${pending.source.list} spell list.`;
  }
  if (spell.level > pending.source.maxSpellLevel && pending.kind !== 'bonus') {
    return `${spell.name} is level ${spell.level}, but ${pending.source.name} can select only level ${pending.source.maxSpellLevel} spells.`;
  }
  return `${spell.name} does not meet this selection's list, level, or school requirements.`;
}

function validateRequirement(
  pending: PendingRequirement,
  choices: Record<string, string[]>,
  spellByIndex: Map<string, DndSpell>,
  acquisitionOwners: Map<string, SpellAcquisitionOwner>,
): SpellSelectionRequirement {
  const selected = choices[pending.key] ?? [];
  const eligible = new Set(pending.eligible.map((spell) => spell.index));
  const valid: string[] = [];
  const invalid = new Set<string>();
  const errors: SpellValidationError[] = [];
  const local = new Set<string>();

  for (const index of selected) {
    const spell = spellByIndex.get(index);
    if (!spell) {
      invalid.add(index);
      errors.push({
        code: 'unknown_spell',
        requirementKey: pending.key,
        spellIndex: index,
        message: `Unknown spell "${index}" is selected.`,
      });
      continue;
    }
    if (local.has(index)) {
      invalid.add(index);
      errors.push({
        code: 'duplicate_spell',
        requirementKey: pending.key,
        spellIndex: index,
        message: `${spell.name} is selected more than once.`,
      });
      continue;
    }
    local.add(index);
    if (!eligible.has(index)) {
      invalid.add(index);
      errors.push({
        code: 'ineligible_spell',
        requirementKey: pending.key,
        spellIndex: index,
        message: reasonIneligible(spell, pending),
      });
      continue;
    }
    const owner = pending.usesGlobalUniqueness ? acquisitionOwners.get(index) : undefined;
    if (owner && owner.requirementKey !== pending.key) {
      invalid.add(index);
      errors.push({
        code: 'duplicate_spell',
        requirementKey: pending.key,
        spellIndex: index,
        message: `${spell.name} is already selected from ${owner.sourceName}. Remove it there before selecting it here.`,
      });
      continue;
    }
    if (valid.length >= pending.required) {
      invalid.add(index);
      errors.push({
        code: 'too_many_selections',
        requirementKey: pending.key,
        spellIndex: index,
        message: `${pending.name} allows ${pending.required} selection${pending.required === 1 ? '' : 's'}.`,
      });
      continue;
    }
    valid.push(index);
    if (pending.usesGlobalUniqueness) {
      acquisitionOwners.set(index, {
        requirementKey: pending.key,
        sourceName: pending.providedBy ?? pending.name,
      });
    }
  }

  if (pending.eligible.length < pending.required) {
    errors.push({
      code: 'insufficient_eligible_spells',
      requirementKey: pending.key,
      message: `${pending.name} requires ${pending.required} selections, but only ${pending.eligible.length} are currently eligible. Complete its prerequisite spell choices first.`,
    });
  }

  return {
    key: pending.key,
    sourceKey: pending.source.key,
    sourceName: pending.source.name,
    name: pending.name,
    subclassName: pending.subclassName,
    kind: pending.kind,
    destination: pending.destination,
    required: pending.required,
    selectedSpellIndices: [...selected],
    validSelectedSpellIndices: valid,
    invalidSelectedSpellIndices: [...invalid],
    eligibleSpellIndices: pending.eligible.map((spell) => spell.index),
    unavailableSpellIndices: [],
    unavailableSpellSources: {},
    remaining: Math.max(0, pending.required - valid.length),
    countsAgainstLimit: pending.countsAgainstLimit,
    errors,
  };
}

function addResolved(
  target: ResolvedSpellOrigin[],
  index: string,
  source: ActiveSource,
  category: ResolvedSpellCategory,
  granted: boolean,
  countsAgainstLimit: boolean,
  subclassName?: string,
  freeCast?: ResolvedFreeCast,
  providedBy?: string,
): void {
  const existing = target.find(
    (entry) =>
      entry.spellIndex === index && entry.sourceKey === source.key && entry.category === category,
  );
  if (existing) {
    existing.freeCast ??= freeCast;
    existing.providedBy ??= providedBy;
    return;
  }
  target.push({
    spellIndex: index,
    sourceKey: source.key,
    sourceName: source.name,
    subclassName: subclassName ?? source.subclassName,
    category,
    castingAbility: source.castingAbility,
    spellAttackBonus: source.spellAttackBonus,
    spellSaveDc: source.spellSaveDc,
    granted,
    countsAgainstLimit,
    providedBy,
    freeCast,
  });
}

function resolveFreeCast(
  definition: Extract<TraitGrant, { type: 'spell_grant' }>['freeCast'],
  keyBase: string,
  spellIndex: string,
  source: ActiveSource,
  characterLevel: number,
): ResolvedFreeCast | undefined {
  if (!definition) return undefined;
  const atWill = definition.atWill === true;
  let maxUses = typeof definition.uses === 'number' ? definition.uses : 1;
  if (definition.uses === 'proficiency_bonus') maxUses = proficiencyBonus(characterLevel);
  if (definition.uses === 'spellcasting_ability_modifier') {
    maxUses =
      source.spellAttackBonus === null
        ? 1
        : source.spellAttackBonus - proficiencyBonus(characterLevel);
  }
  if (definition.usesByClassLevel) {
    for (const [level, uses] of Object.entries(definition.usesByClassLevel)
      .map(([level, uses]) => [Number(level), uses] as const)
      .sort((a, b) => a[0] - b[0])) {
      if (source.level >= level) maxUses = uses;
    }
  }
  maxUses = Math.max(definition.minimum ?? 1, maxUses);
  return {
    key: `free:${keyBase}:${spellIndex}`,
    maxUses,
    recovery: atWill ? null : (definition.recovery ?? 'long_rest'),
    atWill,
    slotLevel: definition.slotLevel,
  };
}

function dragonmarkSlotPool(input: SpellcastingResolverInput): ResolvedSpellSlotPool | null {
  const potent = (input.feats ?? []).find(
    (selection) => selection.feat.index === 'potent-dragonmark',
  );
  if (!potent) return null;
  const definition = (potent.feat.grants ?? []).find(
    (grant): grant is Extract<TraitGrant, { type: 'dragonmark_slot' }> =>
      grant.type === 'dragonmark_slot',
  );
  if (!definition) return null;

  const allowed = new Set<string>();
  for (const selection of input.feats ?? []) {
    if (!selection.feat.tags?.includes('dragonmark')) continue;
    for (const grant of selection.feat.grants ?? []) {
      if (grant.type === 'spell_list_expansion') {
        (grant.spells ?? []).forEach((spell) => allowed.add(spell));
      }
      if (grant.type === 'spell_grant') (grant.spells ?? []).forEach((spell) => allowed.add(spell));
    }
  }
  if (!allowed.size) return null;
  const level = Math.min(definition.maxLevel, Math.ceil(input.characterLevel / 2));
  return {
    key: `restricted:${definition.key}`,
    name: definition.name,
    type: 'restricted',
    slots: { [String(level)]: 1 },
    allowedSpellIndices: [...allowed],
    recovery: definition.recovery,
  };
}

function slotPools(
  input: SpellcastingResolverInput,
  sources: ActiveSource[],
): ResolvedSpellSlotPool[] {
  const pools: ResolvedSpellSlotPool[] = [];
  const normal = sources.filter(
    (source) => source.progression !== 'pact' && Object.keys(source.spellSlots).length,
  );
  if (normal.length === 1) {
    pools.push({
      key: 'spellcasting',
      name: 'Spell Slots',
      type: 'normal',
      slots: { ...normal[0].spellSlots },
    });
  } else if (normal.length > 1) {
    const casterLevel = Math.min(
      20,
      normal.reduce((total, source) => {
        if (source.progression === 'full') return total + source.level;
        if (source.progression === 'half') return total + Math.ceil(source.level / 2);
        if (source.progression === 'third') return total + Math.floor(source.level / 3);
        return total;
      }, 0),
    );
    if (casterLevel > 0)
      pools.push({
        key: 'spellcasting',
        name: 'Spell Slots',
        type: 'normal',
        slots: { ...MULTICLASS_SLOTS[casterLevel] },
      });
  }
  for (const source of sources.filter(
    (candidate) => candidate.progression === 'pact' && candidate.pactMagic,
  )) {
    pools.push({
      key: `pact:${source.key}`,
      name: `${source.name} Pact Magic`,
      type: 'pact',
      slots: { [String(source.pactMagic!.slot_level)]: source.pactMagic!.slots },
      pactSlotLevel: source.pactMagic!.slot_level,
    });
  }
  const dragonmark = dragonmarkSlotPool(input);
  if (dragonmark) pools.push(dragonmark);
  const bonus = Object.entries(input.bonusSpellSlots ?? {}).filter(([, count]) => count > 0);
  if (bonus.length) {
    const normalPool = pools.find((pool) => pool.type === 'normal');
    if (normalPool) {
      for (const [level, count] of bonus)
        normalPool.slots[level] = (normalPool.slots[level] ?? 0) + count;
    } else {
      pools.push({
        key: 'spellcasting',
        name: 'Spell Slots',
        type: 'normal',
        slots: Object.fromEntries(bonus),
      });
    }
  }
  return pools;
}

export function resolveSpellcasting(input: SpellcastingResolverInput): SpellcastingResolution {
  const choices = input.spellChoices ?? {};
  const spellByIndex = new Map(input.spells.map((spell) => [spell.index, spell]));
  const sources = activeClassSources(input);
  const sourceByKey = new Map(sources.map((source) => [source.key, source]));
  // Used to give DM-granted spells (below) the character's own spell attack/DC when they're
  // already a caster — a bonus spell should use the same maths as everything else they cast.
  const primaryCasterSource = sources.find((source) => source.castingAbility) ?? null;
  const grants = activeSpellGrants(input, sources);
  const listExpansions = activeSpellListExpansions(input, sources);
  const featExpansions = activeFeatSpellListExpansions(input);
  const activeFeatIndexes = new Set((input.feats ?? []).map((selection) => selection.feat.index));
  for (const context of featExpansions) {
    if (
      !context.grant.alwaysPreparedIfFeat ||
      !activeFeatIndexes.has(context.grant.alwaysPreparedIfFeat)
    )
      continue;
    grants.push({
      grant: {
        type: 'spell_grant',
        key: `${context.grant.key}:always-prepared`,
        name: context.grant.name,
        destination: 'always_prepared',
        spells: context.grant.spells ?? [],
        countsAgainstLimit: false,
        sourceKey: context.grant.sourceKey,
        sourceName: context.grant.sourceName,
        ability: context.grant.ability,
      },
      scope: `${context.scope}:potent`,
      origin: 'feat',
      sourceName: context.sourceName,
      choices: context.choices,
    });
  }
  const featExpandedSpellIndexes = new Set(
    featExpansions.flatMap((context) => context.grant.spells ?? []),
  );
  const pending: PendingRequirement[] = [];
  const known: ResolvedSpellOrigin[] = [];
  const spellbook: ResolvedSpellOrigin[] = [];
  const prepared: ResolvedSpellOrigin[] = [];
  const alwaysPrepared: ResolvedSpellOrigin[] = [];
  const validationErrors: SpellValidationError[] = [];
  const fixedCount = new Map<string, number>();
  const acquisitionOwners = new Map<string, SpellAcquisitionOwner>();
  const dependentGrants: { context: GrantContext; source: ActiveSource }[] = [];

  for (const context of grants) {
    const grant = context.grant;
    const source = grantSource(context, sourceByKey, input);
    if (!sources.includes(source)) sources.push(source);
    if (!source.castingAbility) {
      validationErrors.push({
        code: 'missing_casting_ability',
        message: `${source.name} needs a spellcasting ability choice.`,
      });
    }
    const destination = grant.destination;
    const providedBy = spellGrantProvider(context);
    const target =
      destination === 'known' ? known : destination === 'spellbook' ? spellbook : alwaysPrepared;
    for (const index of grant.spells ?? []) {
      if (!spellByIndex.has(index)) {
        validationErrors.push({
          code: 'unknown_spell',
          spellIndex: index,
          message: `${grant.name} references unknown spell "${index}".`,
        });
        continue;
      }
      addResolved(
        target,
        index,
        source,
        destination,
        true,
        grant.countsAgainstLimit ?? false,
        context.subclassName,
        resolveFreeCast(
          grant.freeCast,
          `${context.scope}:${grant.key}`,
          index,
          source,
          input.characterLevel,
        ),
        providedBy,
      );
      acquisitionOwners.set(index, { sourceName: providedBy });
      if (grant.countsAgainstLimit) {
        const key = `${source.key}:${destination}`;
        fixedCount.set(key, (fixedCount.get(key) ?? 0) + 1);
      }
    }
    if ((grant.choose ?? 0) > 0) {
      if (grant.fromDestination) {
        dependentGrants.push({ context, source });
        continue;
      }
      if (grant.countsAgainstLimit) {
        const key = `${source.key}:${destination}`;
        fixedCount.set(key, (fixedCount.get(key) ?? 0) + grant.choose!);
      }
      pending.push({
        key: `${context.scope}:grant:${grant.key}`,
        source,
        name: grant.name,
        subclassName: context.subclassName,
        kind: 'bonus',
        destination,
        required: grant.choose!,
        eligible: input.spells.filter((spell) =>
          eligibleForGrant(spell, grant, source, input.spellLists),
        ),
        countsAgainstLimit: grant.countsAgainstLimit ?? false,
        granted: true,
        providedBy,
        usesGlobalUniqueness: true,
        freeCast: grant.freeCast,
        freeCastKeyBase: `${context.scope}:${grant.key}`,
      });
    }
  }

  for (const source of sources.filter(
    (candidate) => candidate.definition && candidate.progression !== 'none',
  )) {
    const sourceSpellIndexes = new Set(source.definition?.spells ?? []);
    for (const expansion of listExpansions.filter(
      (candidate) => !candidate.sourceKey || candidate.sourceKey === source.key,
    )) {
      for (const spell of expansion.grant.spells ?? []) sourceSpellIndexes.add(spell);
      if (expansion.grant.list) {
        const list =
          Object.entries(input.spellLists).find(
            ([name]) => normalize(name) === normalize(expansion.grant.list!),
          )?.[1] ?? [];
        for (const spell of list) sourceSpellIndexes.add(spell);
      }
    }
    const listSpells = input.spells.filter(
      (spell) => sourceSpellIndexes.has(spell.index) || featExpandedSpellIndexes.has(spell.index),
    );
    if (source.cantripLimit > 0) {
      pending.push({
        key: `${source.key}:cantrips`,
        source,
        name: `${source.name} Cantrips`,
        kind: 'cantrips',
        destination: 'known',
        subclassName: source.subclassName,
        required: Math.max(0, source.cantripLimit - (fixedCount.get(`${source.key}:known`) ?? 0)),
        eligible: listSpells.filter((spell) => spell.level === 0),
        countsAgainstLimit: true,
        granted: false,
        usesGlobalUniqueness: true,
      });
    }
    if (source.spellLimit > 0) {
      const destination =
        source.mode === 'spellbook' ? 'spellbook' : source.mode === 'known' ? 'known' : 'prepared';
      pending.push({
        key: `${source.key}:${destination}`,
        source,
        name:
          source.mode === 'spellbook'
            ? `${source.name} Spellbook`
            : source.mode === 'known'
              ? `${source.name} Known Spells`
              : `${source.name} Prepared Spells`,
        subclassName: source.subclassName,
        kind: destination,
        destination,
        required: Math.max(
          0,
          source.spellLimit - (fixedCount.get(`${source.key}:${destination}`) ?? 0),
        ),
        eligible: listSpells.filter(
          (spell) => spell.level > 0 && spell.level <= source.maxSpellLevel,
        ),
        countsAgainstLimit: true,
        granted: false,
        usesGlobalUniqueness: true,
      });
    }
  }

  // Narrative/DM grants participate in the same uniqueness rules as content grants, but stay
  // out of `sources` because they do not need their own spellcasting ability.
  for (const grantedSpell of input.grantedSpells ?? []) {
    const spell = spellByIndex.get(grantedSpell.spellIndex);
    if (!spell) {
      validationErrors.push({
        code: 'unknown_spell',
        spellIndex: grantedSpell.spellIndex,
        message: `${grantedSpell.sourceName} references unknown spell "${grantedSpell.spellIndex}".`,
      });
      continue;
    }
    const key = `granted:dm:${grantedSpell.spellIndex}`;
    const source: ActiveSource = {
      key,
      name: grantedSpell.sourceName,
      origin: 'grant',
      level: input.characterLevel,
      choices: {},
      list: null,
      mode: 'granted',
      progression: 'none',
      castingAbility: primaryCasterSource?.castingAbility ?? null,
      spellAttackBonus: primaryCasterSource?.spellAttackBonus ?? null,
      spellSaveDc: primaryCasterSource?.spellSaveDc ?? null,
      spellSlots: {},
      cantripLimit: 0,
      spellLimit: 0,
      preparedLimit: 0,
      maxSpellLevel: spell.level,
    };
    addResolved(
      known,
      grantedSpell.spellIndex,
      source,
      'known',
      true,
      false,
      undefined,
      {
        key: `free:${key}`,
        maxUses: 0,
        recovery: null,
        atWill: true,
      },
      grantedSpell.sourceName,
    );
    acquisitionOwners.set(grantedSpell.spellIndex, { sourceName: grantedSpell.sourceName });
  }

  const requirements: SpellSelectionRequirement[] = [];
  for (const item of pending) {
    const requirement = validateRequirement(item, choices, spellByIndex, acquisitionOwners);
    requirements.push(requirement);
    validationErrors.push(...requirement.errors);
    const target =
      item.destination === 'known'
        ? known
        : item.destination === 'spellbook'
          ? spellbook
          : item.destination === 'prepared'
            ? prepared
            : alwaysPrepared;
    for (const index of requirement.validSelectedSpellIndices) {
      addResolved(
        target,
        index,
        item.source,
        item.destination,
        item.granted,
        item.countsAgainstLimit,
        item.subclassName,
        resolveFreeCast(
          item.freeCast,
          item.freeCastKeyBase ?? item.key,
          index,
          item.source,
          input.characterLevel,
        ),
        item.providedBy,
      );
    }
  }

  for (const { context, source } of dependentGrants) {
    const grant = context.grant;
    const acquired =
      grant.fromDestination === 'known'
        ? known
        : grant.fromDestination === 'spellbook'
          ? spellbook
          : prepared;
    const acquiredIndexes = new Set(
      acquired.filter((entry) => entry.sourceKey === source.key).map((entry) => entry.spellIndex),
    );
    const item: PendingRequirement = {
      key: `${context.scope}:grant:${grant.key}`,
      source,
      name: grant.name,
      subclassName: context.subclassName,
      kind: 'bonus',
      destination: grant.destination,
      required: grant.choose!,
      eligible: input.spells.filter(
        (spell) =>
          acquiredIndexes.has(spell.index) &&
          eligibleForGrant(spell, grant, source, input.spellLists),
      ),
      countsAgainstLimit: grant.countsAgainstLimit ?? false,
      granted: true,
      providedBy: spellGrantProvider(context),
      usesGlobalUniqueness: false,
      freeCast: grant.freeCast,
      freeCastKeyBase: `${context.scope}:${grant.key}`,
    };
    const requirement = validateRequirement(item, choices, spellByIndex, acquisitionOwners);
    requirements.push(requirement);
    validationErrors.push(...requirement.errors);
    const target =
      grant.destination === 'known'
        ? known
        : grant.destination === 'spellbook'
          ? spellbook
          : alwaysPrepared;
    for (const index of requirement.validSelectedSpellIndices) {
      addResolved(
        target,
        index,
        source,
        grant.destination,
        true,
        grant.countsAgainstLimit ?? false,
        context.subclassName,
        resolveFreeCast(
          grant.freeCast,
          `${context.scope}:${grant.key}`,
          index,
          source,
          input.characterLevel,
        ),
        spellGrantProvider(context),
      );
    }
  }

  for (const source of sources.filter(
    (candidate) => candidate.mode === 'spellbook' && candidate.preparedLimit > 0,
  )) {
    const eligibleIndexes = new Set(
      spellbook.filter((entry) => entry.sourceKey === source.key).map((entry) => entry.spellIndex),
    );
    for (const entry of alwaysPrepared.filter((candidate) => candidate.sourceKey === source.key)) {
      eligibleIndexes.delete(entry.spellIndex);
    }
    const item: PendingRequirement = {
      key: `${source.key}:prepared`,
      source,
      name: `${source.name} Prepared Spells`,
      subclassName: source.subclassName,
      kind: 'prepared',
      destination: 'prepared',
      required: Math.max(
        0,
        source.preparedLimit -
          alwaysPrepared.filter(
            (entry) => entry.sourceKey === source.key && entry.countsAgainstLimit,
          ).length,
      ),
      eligible: input.spells.filter((spell) => eligibleIndexes.has(spell.index)),
      countsAgainstLimit: true,
      granted: false,
      usesGlobalUniqueness: false,
    };
    const requirement = validateRequirement(item, choices, spellByIndex, acquisitionOwners);
    requirements.push(requirement);
    validationErrors.push(...requirement.errors);
    for (const index of requirement.validSelectedSpellIndices)
      addResolved(prepared, index, source, 'prepared', false, true);
  }

  const uniquenessByRequirement = new Map(
    pending.map((item) => [item.key, item.usesGlobalUniqueness]),
  );
  for (const requirement of requirements) {
    if (!uniquenessByRequirement.get(requirement.key)) continue;
    for (const index of requirement.eligibleSpellIndices) {
      const owner = acquisitionOwners.get(index);
      if (!owner || owner.requirementKey === requirement.key) continue;
      requirement.unavailableSpellIndices.push(index);
      requirement.unavailableSpellSources[index] = owner.sourceName;
    }
  }

  for (const source of sources) {
    if (
      source.castingAbility ||
      (source.mode === 'granted' &&
        ![...known, ...spellbook, ...alwaysPrepared].some(
          (entry) => entry.sourceKey === source.key,
        ))
    )
      continue;
    if (
      !validationErrors.some(
        (error) =>
          error.code === 'missing_casting_ability' && error.message.startsWith(source.name),
      )
    ) {
      validationErrors.push({
        code: 'missing_casting_ability',
        message: `${source.name} needs a spellcasting ability choice.`,
      });
    }
  }

  const activeRequirementKeys = new Set(requirements.map((requirement) => requirement.key));
  for (const [key, selected] of Object.entries(choices)) {
    if (activeRequirementKeys.has(key) || selected.length === 0) continue;
    const errors = selected.map<SpellValidationError>((index) => ({
      code: 'ineligible_spell',
      requirementKey: key,
      spellIndex: index,
      message: `${spellByIndex.get(index)?.name ?? index} no longer belongs to an active spellcasting source. Remove it or restore the class, subclass, or grant that provided it.`,
    }));
    requirements.push({
      key,
      sourceKey: 'unassigned',
      sourceName: 'Unassigned Spells',
      name: 'Selections from an inactive source',
      kind: 'bonus',
      destination: 'known',
      required: 0,
      selectedSpellIndices: [...selected],
      validSelectedSpellIndices: [],
      invalidSelectedSpellIndices: [...selected],
      eligibleSpellIndices: [],
      unavailableSpellIndices: [],
      unavailableSpellSources: {},
      remaining: 0,
      countsAgainstLimit: false,
      errors,
    });
    validationErrors.push(...errors);
  }

  const isComplete =
    requirements.every(
      (requirement) => requirement.remaining === 0 && requirement.errors.length === 0,
    ) && validationErrors.length === 0;
  return {
    sources: sources.map(publicSource),
    requirements,
    known,
    spellbook,
    prepared,
    alwaysPrepared,
    slotPools: slotPools(input, sources),
    validationErrors,
    isComplete,
  };
}
