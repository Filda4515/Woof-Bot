const LinkedUser = require("../schemas/LinkedUser.js");

async function refreshGuildInfo(cfg, guildData) {
    if (cfg.wynnGuild.name !== guildData.name || cfg.wynnGuild.prefix !== guildData.prefix) {
        cfg.wynnGuild.name = guildData.name;
        cfg.wynnGuild.prefix = guildData.prefix;
        await cfg.save();
    }
}

async function refreshLinkedUsers(guildData) {
    const usernameByUuid = new Map();
    for (const [rank, players] of Object.entries(guildData.members)) {
        if (rank === "total") continue;
        for (const [uuid, data] of Object.entries(players)) {
            if (data.username) usernameByUuid.set(uuid.toLowerCase(), data.username);
        }
    }

    if (usernameByUuid.size === 0) return;

    const linkedUsers = await LinkedUser.find({ uuid: { $in: [...usernameByUuid.keys()] } });
    const bulkOps = [];

    for (const user of linkedUsers) {
        const liveIgn = usernameByUuid.get(user.uuid.toLowerCase());
        if (liveIgn && user.ign !== liveIgn) {
            console.log(`[DB] Updating changed IGN: ${user.ign} -> ${liveIgn} (${user.discordId})`);
            bulkOps.push({
                updateOne: {
                    filter: { _id: user._id },
                    update: { $set: { ign: liveIgn } },
                },
            });
        }
    }

    if (bulkOps.length > 0) {
        await LinkedUser.bulkWrite(bulkOps);
    }
}

async function refreshDatabase(cfg, guildData) {
    const tasks = {
        "guild info": refreshGuildInfo(cfg, guildData),
        "linked users": refreshLinkedUsers(guildData),
    };

    const results = await Promise.allSettled(Object.values(tasks));
    results.forEach((result, index) => {
        if (result.status === "rejected") {
            console.error(`Error while refreshing ${Object.keys(tasks)[index]} from Wynncraft data:`, result.reason);
        }
    });
}

module.exports = { refreshDatabase };
