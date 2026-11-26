const GuildConfig = require("../schemas/GuildConfig.js");
const { fetchWynncraft } = require("./apiCalls.js");

const MAX_ROLES_PER_SLOT = 3;

const SLOTS = Object.keys(GuildConfig.schema.paths)
    .filter((path) => path.startsWith("ranks.") || path.startsWith("rules."))
    .map((path) => {
        const [group, key] = path.split(".");
        const { label, description } = GuildConfig.schema.path(path).options;
        return { group, key, label, description };
    });

const RANK_SLOTS = SLOTS.filter((slot) => slot.group === "ranks");
const RULE_SLOTS = SLOTS.filter((slot) => slot.group === "rules");

async function getGuildConfig(guildId) {
    return (await GuildConfig.findOne({ guildId })) ?? new GuildConfig({ guildId });
}

async function fetchConfiguredGuild(cfg) {
    const { uuid } = cfg.wynnGuild;
    if (!uuid) return { success: false, error: "No Wynncraft guild is set up yet. Run `/setup` first." };

    return await fetchWynncraft(`/guild/uuid/${uuid}?identifier=uuid`);
}

module.exports = { MAX_ROLES_PER_SLOT, SLOTS, RANK_SLOTS, RULE_SLOTS, getGuildConfig, fetchConfiguredGuild };
