const { Schema, model } = require("mongoose");

const linkedUserSchema = new Schema({
    discordId: { type: String, required: true, unique: true },
    ign: { type: String, required: true },
    uuid: { type: String, required: true },
});

linkedUserSchema.index({ ign: 1 }, { collation: { locale: "en", strength: 2 } });
linkedUserSchema.index({ uuid: 1 });

module.exports = model("LinkedUser", linkedUserSchema);
