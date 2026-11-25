const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    InteractionContextType,
    MessageFlags,
    resolveColor,
    ContainerBuilder,
    SectionBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    LabelBuilder,
    TextDisplayBuilder,
    TextInputBuilder,
    TextInputStyle,
    RoleSelectMenuBuilder,
} = require("discord.js");
const { RANK_SLOTS, RULE_SLOTS, MAX_ROLES_PER_SLOT, getGuildConfig } = require("../functions/guildConfig.js");
const { fetchWynncraft } = require("../functions/apiCalls.js");
const config = require("../config.json");

const PANEL_TIMEOUT_MS = 10 * 60 * 1000;
const GUILD_NAME_INPUT_ID = "wynn_guild_name";

const GROUPS = [
    { id: "hr", label: "HR ranks", slots: RANK_SLOTS.slice(0, 3) },
    { id: "lower", label: "Lower ranks", slots: RANK_SLOTS.slice(3) },
    { id: "rules", label: "Rules", slots: RULE_SLOTS },
];

function describeRole(guild, roleId) {
    const role = guild.roles.cache.get(roleId);
    return role?.editable ? `${role}` : `<@&${roleId}> ⚠️`;
}

function describeSlot(guild, cfg, slot) {
    const ids = cfg[slot.group][slot.key];
    if (ids.length === 0) return "*not set*";
    return "\n" + ids.map((id) => `- ${describeRole(guild, id)}`).join("\n");
}

function describeGuild(cfg) {
    const { name, prefix } = cfg.wynnGuild;
    return name ? `${name} [${prefix}]` : "*not set*";
}

function hasRoleWarnings(guild, cfg) {
    return [...RANK_SLOTS, ...RULE_SLOTS].some((slot) =>
        cfg[slot.group][slot.key].some((id) => {
            const role = guild.roles.cache.get(id);
            return !role || !role.editable;
        }),
    );
}

function buildOverview(guild, cfg, locked = false) {
    const container = new ContainerBuilder().setAccentColor(resolveColor(config.colors.info));

    container.addTextDisplayComponents(new TextDisplayBuilder().setContent("## Setup"));

    container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    const guildSection = new SectionBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `### Wynncraft guild\n**Guild**: ${describeGuild(cfg)}\n-# Members of this guild get the roles below.`,
            ),
        )
        .setButtonAccessory(
            new ButtonBuilder().setCustomId("setup_open_guild").setLabel("Edit").setStyle(ButtonStyle.Secondary).setDisabled(locked),
        );
    container.addSectionComponents(guildSection);

    for (const group of GROUPS) {
        container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));

        const lines = [`### ${group.label}`];
        for (const slot of group.slots) {
            lines.push(`**${slot.label}**: ${describeSlot(guild, cfg, slot)}`);
            if (slot.description) lines.push(`-# ${slot.description}`);
        }

        const section = new SectionBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join("\n")))
            .setButtonAccessory(
                new ButtonBuilder()
                    .setCustomId(`setup_open_${group.id}`)
                    .setLabel("Edit")
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(locked),
            );

        container.addSectionComponents(section);
    }

    if (hasRoleWarnings(guild, cfg)) {
        container.addSeparatorComponents(new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small));
        container.addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                "-# ⚠️ Roles marked with ⚠️ are above my highest role (or deleted) and cannot be auto-assigned.",
            ),
        );
    }

    if (!locked) {
        container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
        container.addActionRowComponents((row) =>
            row.addComponents(new ButtonBuilder().setCustomId("setup_done").setLabel("Done").setStyle(ButtonStyle.Success)),
        );
    }

    return { components: [container] };
}

function buildModal(guild, cfg, group, modalId) {
    const modal = new ModalBuilder()
        .setCustomId(modalId)
        .setTitle(group.label)
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(`Pick up to ${MAX_ROLES_PER_SLOT} roles per field. Leave a field empty to clear it.`),
        );

    for (const slot of group.slots) {
        const current = cfg[slot.group][slot.key].filter((id) => guild.roles.cache.has(id)).slice(0, MAX_ROLES_PER_SLOT);
        const picker = new RoleSelectMenuBuilder()
            .setCustomId(slot.key)
            .setPlaceholder("No roles")
            .setMinValues(0)
            .setMaxValues(MAX_ROLES_PER_SLOT)
            .setRequired(false);
        if (current.length > 0) picker.setDefaultRoles(...current);

        const label = new LabelBuilder().setLabel(slot.label).setRoleSelectMenuComponent(picker);
        if (slot.description) label.setDescription(slot.description);
        modal.addLabelComponents(label);
    }

    return modal;
}

function buildGuildModal(cfg, modalId) {
    const input = new TextInputBuilder().setCustomId(GUILD_NAME_INPUT_ID).setStyle(TextInputStyle.Short).setMaxLength(50).setRequired(true);
    if (cfg.wynnGuild.name) input.setValue(cfg.wynnGuild.name);

    return new ModalBuilder()
        .setCustomId(modalId)
        .setTitle("Wynncraft guild")
        .addLabelComponents(
            new LabelBuilder().setLabel("Guild name").setDescription("The full guild name, not the prefix.").setTextInputComponent(input),
        );
}

async function saveGroup(guild, group, submit) {
    const picked = group.slots.map((slot) => ({
        slot,
        roles: (submit.fields.fields.get(slot.key)?.values ?? [])
            .filter((id) => id !== guild.id)
            .map((id) => guild.roles.cache.get(id))
            .filter(Boolean),
    }));

    const problems = [];
    const valid = [];
    for (const { slot, roles } of picked) {
        const slotProblems = roles
            .filter((role) => role.managed)
            .map((role) => `**${slot.label}**: ${role} is managed by an integration and can't be assigned.`);

        if (slotProblems.length > 0) problems.push(...slotProblems);
        else valid.push({ slot, roles });
    }

    if (valid.length > 0) {
        const cfg = await getGuildConfig(guild.id);
        for (const { slot, roles } of valid) {
            cfg[slot.group][slot.key] = roles.map((role) => role.id);
        }
        await cfg.save();
    }

    return problems;
}

async function saveWynnGuild(guild, submit) {
    const typed = submit.fields.getTextInputValue(GUILD_NAME_INPUT_ID).trim();

    let result = await fetchWynncraft(`/guild/${encodeURIComponent(typed)}`);
    if (!result.success) return [`**Guild name**: ${result.error}`];

    if (!result.data.uuid) {
        const matches = result.data.objects ?? result.data;
        const exact = Object.entries(matches).find(([, g]) => g.name === typed);
        if (!exact) return [`**Guild name**: Multiple guilds match **${typed}**. Type the name with exact capitalization.`];

        result = await fetchWynncraft(`/guild/uuid/${encodeURIComponent(exact[0])}`);
        if (!result.success) return [`**Guild name**: ${result.error}`];
    }

    const { uuid, name, prefix } = result.data;
    const cfg = await getGuildConfig(guild.id);
    cfg.wynnGuild = { uuid, name, prefix };
    await cfg.save();

    return [];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("setup")
        .setDescription("Configure which roles the bot manages in this server")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setContexts(InteractionContextType.Guild),
    async execute(interaction) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return await interaction.reply({
                content: "You need the **Manage Server** permission to use `/setup`.",
                flags: MessageFlags.Ephemeral,
            });
        }

        const guild = interaction.guild;

        await interaction.reply({
            ...buildOverview(guild, await getGuildConfig(guild.id)),
            flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
        });
        const message = await interaction.fetchReply();

        let lastWarningId = null;
        const clearWarning = async () => {
            if (!lastWarningId) return;
            const id = lastWarningId;
            lastWarningId = null;
            await interaction.webhook.deleteMessage(id).catch(() => {});
        };

        const collector = message.createMessageComponentCollector({
            filter: (i) => i.user.id === interaction.user.id,
            time: PANEL_TIMEOUT_MS,
        });

        collector.on("collect", async (i) => {
            let target = i;
            try {
                if (i.customId === "setup_done") {
                    collector.stop("done");
                    await i.deferUpdate();
                    await clearWarning();
                    return await interaction.deleteReply();
                }

                const isGuild = i.customId === "setup_open_guild";
                const group = GROUPS.find((g) => `setup_open_${g.id}` === i.customId);
                if (!isGuild && !group) return;

                const modalId = `setup_modal_${isGuild ? "guild" : group.id}_${i.id}`;
                const cfg = await getGuildConfig(guild.id);
                await i.showModal(isGuild ? buildGuildModal(cfg, modalId) : buildModal(guild, cfg, group, modalId));

                const submit = await i
                    .awaitModalSubmit({ filter: (m) => m.customId === modalId, time: PANEL_TIMEOUT_MS })
                    .catch(() => null);
                if (!submit) return;

                target = submit;
                await submit.deferUpdate();
                const problems = isGuild ? await saveWynnGuild(guild, submit) : await saveGroup(guild, group, submit);
                await clearWarning();
                await submit.editReply(buildOverview(guild, await getGuildConfig(guild.id)));

                if (problems.length > 0) {
                    const warning = await submit.followUp({
                        content: `⚠️ **Some fields were not saved (kept as before):**\n${problems.join("\n")}`,
                        flags: MessageFlags.Ephemeral,
                    });
                    lastWarningId = warning.id;
                }
            } catch (error) {
                console.error("Error in /setup:", error);
                const payload = { content: "❌ Something went wrong. Please try again.", flags: MessageFlags.Ephemeral };
                if (target.replied || target.deferred) await target.followUp(payload).catch(() => {});
                else await target.reply(payload).catch(() => {});
            }
        });

        collector.on("end", async (_, reason) => {
            if (reason !== "done") {
                await clearWarning();
                await interaction.editReply(buildOverview(guild, await getGuildConfig(guild.id), true)).catch(() => {});
            }
        });
    },
};
