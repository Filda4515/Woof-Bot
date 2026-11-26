const { getGuildConfig } = require("./guildConfig.js");

const settingsByGuild = new Map();

function toEntry(woofing) {
    return { mode: woofing.mode, channels: new Set(woofing.channels) };
}

async function getEntry(guildId) {
    let entry = settingsByGuild.get(guildId);
    if (!entry) {
        const cfg = await getGuildConfig(guildId);
        entry = toEntry(cfg.woofing);
        settingsByGuild.set(guildId, entry);
    }
    return entry;
}

function setWoofSettings(guildId, woofing) {
    settingsByGuild.set(guildId, toEntry(woofing));
}

async function isWoofChannelAllowed(channel) {
    const { mode, channels } = await getEntry(channel.guildId);
    if (channels.size === 0) return true;

    const ids = [channel.id, channel.parentId];
    if (channel.isThread()) ids.push(channel.parent?.parentId);
    const listed = ids.some((id) => id && channels.has(id));

    return mode === "whitelist" ? listed : !listed;
}

module.exports = { isWoofChannelAllowed, setWoofSettings };
