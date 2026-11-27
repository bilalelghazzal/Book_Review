const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, "Le nom d'utilisateur est obligatoire"],
      unique: true,
      trim: true,
      minlength: [2, "Le nom d'utilisateur doit contenir au moins 2 caractères"],
    },
    // `passwordSalt` absent identifie les anciens comptes à migrer à leur prochain login.
    password: { type: String, required: true, select: false },
    passwordSalt: { type: String, select: false },
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
