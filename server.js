const express = require("express");
const mongoose = require("mongoose");
const path = require("path");
const Book = require("./models/Book");

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI;
let mongoConnection;

async function connectToDatabase() {
  if (mongoose.connection.readyState === 1) return;
  if (!MONGO_URI) throw new Error("MONGO_URI n'est pas configurée.");
  if (!mongoConnection) {
    mongoConnection = mongoose.connect(MONGO_URI).catch((error) => {
      mongoConnection = null;
      throw error;
    });
  }
  await mongoConnection;
}

app.use(express.json({ limit: "5mb" }));

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.use(express.static(path.join(__dirname, "public")));

app.use("/api", async (req, res, next) => {
  try {
    await connectToDatabase();
    next();
  } catch (error) {
    console.error("Erreur de connexion MongoDB :", error.message);
    res
      .status(503)
      .json({ message: "Base de données indisponible ou mal configurée." });
  }
});

function bookFields(body = {}) {
  const allowed = [
    "title",
    "author",
    "genre",
    "rating",
    "status",
    "review",
    "coverUrl",
    "coverImage",
    "finishedDate",
  ];
  return Object.fromEntries(
    allowed
      .filter((key) => body[key] !== undefined)
      .map((key) => [key, body[key]]),
  );
}

app.get("/api/books", async (req, res) => {
  try {
    res.json(await Book.find().sort({ createdAt: -1 }));
  } catch (error) {
    res.status(500).json({ message: "Erreur serveur." });
  }
});

app.post("/api/books", async (req, res) => {
  try {
    const book = await new Book(bookFields(req.body)).save();
    res.status(201).json(book);
  } catch (error) {
    res.status(400).json({ message: "Données invalides." });
  }
});

app.put("/api/books/:id", async (req, res) => {
  try {
    const updated = await Book.findByIdAndUpdate(
      req.params.id,
      bookFields(req.body),
      { new: true, runValidators: true },
    );
    if (!updated) return res.status(404).json({ message: "Livre non trouvé." });
    res.json(updated);
  } catch (error) {
    res.status(400).json({ message: "Données de mise à jour invalides." });
  }
});

app.delete("/api/books/:id", async (req, res) => {
  try {
    const deleted = await Book.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: "Livre non trouvé." });
    res.json({ message: "Livre supprimé." });
  } catch (error) {
    res.status(400).json({ message: "Identifiant invalide." });
  }
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Serveur démarré sur le port ${PORT}`));
}

module.exports = app;
