const { Schema, model } = require("mongoose");

const guildConfigSchema = new Schema({
    guildId: { type: String, required: true, unique: true },
    wynnGuild: {
        uuid: { type: String },
        name: { type: String },
        prefix: { type: String },
    },
    ranks: {
        owner: { type: [String], label: "Owner" },
        chief: { type: [String], label: "Chief" },
        strategist: { type: [String], label: "Strategist" },
        captain: { type: [String], label: "Captain" },
        recruiter: { type: [String], label: "Recruiter" },
        recruit: { type: [String], label: "Recruit" },
    },
    rules: {
        in_guild: {
            type: [String],
            label: "In guild",
            description: "Given to everyone who is in the Wynncraft guild.",
        },
        not_in_guild: {
            type: [String],
            label: "Not in guild",
            description: "Given to everyone who is not in the guild.",
        },
        on_guild_leave: {
            type: [String],
            label: "On guild leave",
            description: "Also given when someone who held a rank role is no longer in the guild. Kept until they rejoin.",
        },
    },
    woofing: {
        mode: { type: String, enum: ["blacklist", "whitelist"], default: "blacklist" },
        channels: { type: [String] },
    },
});

module.exports = model("GuildConfig", guildConfigSchema);
