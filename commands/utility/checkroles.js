const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { SLOTS, RANK_SLOTS, getGuildConfig, fetchConfiguredGuild } = require("../../functions/guildConfig.js");
const { refreshGuildInfo, refreshLinkedUsers } = require("../../functions/databaseRefresh.js");
const config = require("../../config.json");
const LinkedUser = require("../../schemas/LinkedUser.js");

function parseGuildMembers(guildData) {
    const playerRankByUuid = {};
    for (const [rank, players] of Object.entries(guildData.members)) {
        if (rank === "total") continue;
        for (const [uuid, data] of Object.entries(players)) {
            playerRankByUuid[uuid.toLowerCase()] = { rank: rank, username: data.username };
        }
    }
    return playerRankByUuid;
}

async function fetchDatabaseUsers() {
    const dbUsers = await LinkedUser.find({});
    const dbUserMap = {};
    for (const user of dbUsers) {
        dbUserMap[user.discordId] = { uuid: user.uuid.toLowerCase(), ign: user.ign };
    }
    return dbUserMap;
}

function analyzeDiscrepancies(members, playerRankByUuid, dbUserMap, cfg, guild) {
    const discrepancies = [];
    const actionsToTake = [];

    const rolesOf = (group, key) => cfg[group][key]?.filter((id) => guild.roles.cache.has(id)) ?? [];
    const rankRoleIds = RANK_SLOTS.flatMap((slot) => rolesOf("ranks", slot.key));
    const managedRoleIds = new Set(SLOTS.flatMap((slot) => rolesOf(slot.group, slot.key)));

    members.forEach((member) => {
        if (member.user.bot) return;

        let uuid = null;
        let ign = null;
        let apiRank = undefined;
        let inDatabase = !!dbUserMap[member.id];

        if (inDatabase) {
            uuid = dbUserMap[member.id].uuid;
            ign = dbUserMap[member.id].ign;
        }

        if (uuid && playerRankByUuid[uuid]) {
            apiRank = playerRankByUuid[uuid].rank;
        }

        const hasAny = (ids) => ids.some((id) => member.roles.cache.has(id));

        const hasLeft = !apiRank && (hasAny(rolesOf("rules", "on_guild_leave")) || (inDatabase && hasAny(rankRoleIds)));

        const desiredRoleIds = new Set();
        if (apiRank) {
            rolesOf("ranks", apiRank).forEach((id) => desiredRoleIds.add(id));
            rolesOf("rules", "in_guild").forEach((id) => desiredRoleIds.add(id));
        } else {
            rolesOf("rules", "not_in_guild").forEach((id) => desiredRoleIds.add(id));
            if (hasLeft) rolesOf("rules", "on_guild_leave").forEach((id) => desiredRoleIds.add(id));
        }

        const rolesToAdd = [...desiredRoleIds].filter((id) => !member.roles.cache.has(id));
        const rolesToRemove = [...managedRoleIds].filter((id) => member.roles.cache.has(id) && !desiredRoleIds.has(id));

        if (rolesToAdd.length > 0 || rolesToRemove.length > 0) {
            const currentManagedRoles = member.roles.cache.filter((r) => managedRoleIds.has(r.id));
            const currentRolesDisplay =
                currentManagedRoles.size > 0 ? currentManagedRoles.map((r) => `<@&${r.id}>`).join(", ") : "No relevant roles.";
            const displayName = ign ? `**${ign}**` : `*Unlinked*`;
            const expectedDisplay = desiredRoleIds.size > 0 ? [...desiredRoleIds].map((id) => `<@&${id}>`).join(", ") : "No roles.";

            discrepancies.push(`👤 ${displayName} (<@${member.id}>)\nExpected: ${expectedDisplay}\nActual: ${currentRolesDisplay}\n`);
            actionsToTake.push({ member, rolesToAdd, rolesToRemove });
        }
    });

    return { discrepancies, actionsToTake };
}

module.exports = {
    async execute(interaction) {
        const guild = interaction.guild;
        if (!guild) {
            return await interaction.editReply("Could not find Discord server.");
        }

        const cfg = await getGuildConfig(guild.id);
        if (SLOTS.every((slot) => cfg[slot.group][slot.key].length === 0)) {
            return interaction.editReply("No roles are set up yet. Run `/setup` first.");
        }

        const result = await fetchConfiguredGuild(cfg);
        if (!result.success) {
            return await interaction.editReply(result.error);
        }

        await refreshGuildInfo(cfg, result.data);
        await refreshLinkedUsers(result.data);

        const playerRankByUuid = parseGuildMembers(result.data);
        const dbUserMap = await fetchDatabaseUsers();
        const members = await guild.members.fetch();

        const analysis = analyzeDiscrepancies(members, playerRankByUuid, dbUserMap, cfg, guild);

        const embed = new EmbedBuilder()
            .setTitle(`Role sync check: ${result.data.prefix}`)
            .setColor(analysis.discrepancies.length === 0 ? config.colors.success : config.colors.error)
            .setTimestamp();

        if (analysis.discrepancies.length === 0) {
            embed.setDescription(`✅ All Discord roles are synced with the Wynncraft API.`);
            return await interaction.editReply({ embeds: [embed] });
        }

        let description = `Found **${analysis.discrepancies.length}** role mismatches:\n\n`;
        let itemsShown = 0;

        for (const mismatch of analysis.discrepancies) {
            if (description.length + mismatch.length + 75 > 4096) {
                break;
            }
            description += mismatch + "\n";
            itemsShown++;
        }

        if (analysis.discrepancies.length > itemsShown) {
            description += `*...and ${analysis.discrepancies.length - itemsShown} more.*`;
        }

        embed.setDescription(description);

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId("sync_roles").setLabel("Sync roles now").setStyle(ButtonStyle.Primary).setEmoji("🛠️"),
        );

        const botMessage = await interaction.editReply({ embeds: [embed], components: [row] });

        try {
            const confirmation = await botMessage.awaitMessageComponent({
                filter: (i) => i.user.id === interaction.user.id,
                time: 300_000,
            });

            if (confirmation.customId === "sync_roles") {
                await confirmation.deferUpdate();

                let successCount = 0;
                let failCount = 0;

                for (const action of analysis.actionsToTake) {
                    try {
                        if (action.rolesToAdd.length > 0) {
                            await action.member.roles.add(action.rolesToAdd);
                        }
                        if (action.rolesToRemove.length > 0) {
                            await action.member.roles.remove(action.rolesToRemove);
                        }
                        successCount++;
                    } catch (error) {
                        console.error(`Failed to sync ${action.member.user.username}:`, error);
                        failCount++;
                    }
                }

                embed.setColor(config.colors.success);
                embed.setDescription(
                    `✅ **Sync Complete!**\nSuccessfully updated **${successCount}** users.\nFailed to update: **${failCount}** users.`,
                );

                await interaction.editReply({ embeds: [embed], components: [] });
            }
        } catch (e) {
            await interaction.editReply({ components: [] });
        }
    },
};
